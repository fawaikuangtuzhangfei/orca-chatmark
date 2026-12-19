import assert from 'node:assert/strict'
import test from 'node:test'
import { createBridge } from '../src/worker.mjs'
import { requestSource } from '../panel/source.js'
import { createStore } from '../panel/storage.js'
import { draft, merge, findMatches, markdown, select, contextText, parseTags, emptyLibrary, validateLibrary } from '../panel/model.js'

function harness(reader) {
  const db = new Map(), handlers = new Map(), listeners = new Set()
  const storage = {
    async get(key) { return structuredClone(db.get(key) ?? null) },
    async set(key, value) {
      if (this.fail?.(key)) throw new Error('not stored')
      db.set(key,structuredClone(value))
      for (const fn of listeners) fn({key})
      if (this.loseAck?.(key)) throw new Error('lost acknowledgement')
    },
    async delete(key) { db.delete(key) },
    onDidChange(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) } }
  }
  createBridge({ storage, panels: {handle:(name, fn) => handlers.set(name,fn)} }, reader)
  const plugin = {
    async request(name,input) {
      assert.ok(Buffer.byteLength(JSON.stringify(input)) < 64*1024)
      const result = await handlers.get(name)(input)
      assert.ok(Buffer.byteLength(JSON.stringify(result)) < 64*1024)
      return result
    }
  }
  return { db, storage, plugin, open:() => createStore(storage,plugin) }
}
const session = { id:'01010101-0000-4000-8000-000000000001', repo:'平台', agent:'Codex', title:'索引' }
const msg = text => ({role:'assistant',text})
const one = s => draft(msg(s),session)
const add = m => lib => merge(lib,[m])
test('worker streams UTF-8 across boundaries without storing a conversation', async () => {
  const content = {entries:[msg('a'.repeat(30680)+'📘问答'.repeat(36000))],limited:true}
  const {db,plugin} = harness({listSessions:async()=>[session], readSession:async()=>content})
  assert.deepEqual(await requestSource(plugin),[session])
  assert.deepEqual(await requestSource(plugin,session.id),content)
  assert.equal(db.size,0)
})
test('two writers publishing from the same revision preserve both messages and update observers',async () => {
  const {open,db} = harness()
  const a = open(), b = open(), observer = open()
  let notified = 0
  const stop = observer.watch(() => notified++)
  await Promise.all([a.update(add(one('A'))), b.update(add(one('B')))])
  await observer.read()
  await new Promise(r => setImmediate(r))
  assert.equal((await a.read()).items.length,2)
  assert.equal(db.size,1)
  assert.ok(notified)
  stop()
})
test('partial writes are rolled back, a lost acknowledgement is reconciled, and obsolete chunks are cleaned',async () => {
  const {open,storage,db} = harness()
  const store = open()
  const saved = await store.update(add(one('先保存')))
  const long = one('边界🐳'.repeat(30000))
  storage.fail = k => k.startsWith('part-') && k.endsWith('-2')
  await assert.rejects(store.update(add(long)),/写入/)
  assert.deepEqual(await open().read(), saved)
  assert.equal(db.size,1)
  storage.fail = null
  storage.loseAck = k => k === 'library'
  const after = await store.update(add(long))
  assert.deepEqual(await open().read(),after)
  storage.loseAck = null
  await store.update(() => saved)
  assert.equal(db.size,1)
  assert.deepEqual(await store.read(),saved)
})
test('oversize input and corrupt data cannot overwrite a saved library',async () => {
  const {open,db} = harness()
  const store = open()
  const saved = await store.update(add(one('original')))
  await assert.rejects(store.update(add(one('长'.repeat(400000)))), /1 MiB/)
  assert.deepEqual(await store.read(),saved)
  db.set('library',{revision:'1-2-3-4',data:{oops:1}})
  await assert.rejects(store.update(add(one('overwrite'))),/无法读取/)
  assert.deepEqual(db.get('library').data,{oops:1})
})
test('match exact original with correct speaker, do not fabricate unique matches or match shortened entries',() => {
  const m = one('same')
  assert.deepEqual(findMatches([msg('same'),{role:'user',text:'same'},msg('same')],m),[0,2])
  assert.deepEqual(findMatches([{...msg('same'),shortened:true}],m),[])
  assert.deepEqual(findMatches([msg('same')],{...m,shortened:true}),[])
  assert.deepEqual(findMatches([msg('same!')],m),[])
})
test('backup validation, deduplication, collision recovery, filters and copy/export content',() => {
  const m = {...one('## 索引\nEXPLAIN'),note:'面试',tags:parseTags('Java，#数据库，Java')}
  const b = {...m,text:'other', project:'另一组',pinned:true}
  const lib = merge(emptyLibrary(),[m,m,b])
  assert.equal(lib.items.length,2)
  assert.notEqual(lib.items[0].id,lib.items[1].id)
  assert.deepEqual(select(lib.items,'java 面试 Explain','平台','数据库'),[m])
  assert.equal(select(lib.items,'','','')[0].text,'other')
  assert.match(contextText(m),/> EXPLAIN/)
  assert.ok(markdown([m]).includes(m.text))
  assert.throws(()=>validateLibrary({version:1,items:[m,{...b,role:'system'}]}))
  assert.throws(()=>validateLibrary({version:1,items:[{...m,sessionId:'--flag'}]}))
})

test('the answer list, transcript and search retain source indices', async () => {
  const {visibleEntries} = await import('../panel/source.js')
  const entries = [{ role:'user', text:'How?' }, msg('Step One'), msg('Step Two')]
  assert.deepEqual(visibleEntries(entries,[],false,false).map(x=>x.i),[2,1])
  assert.deepEqual(visibleEntries(entries,[],true,true).map(x=>x.i),[0,1,2])
  assert.deepEqual(visibleEntries(entries,['two','step'],true,true).map(x=>x.i),[2])
})

test('finds terms in the middle of a long answer even with a note', async () => {
  const {excerpt,keywords} = await import('../panel/model.js')
  const note = 'Start with the failure path'
  const item = {...one('Intro\n'+'x'.repeat(300)+'\nNeedle {}'),note}
  assert.deepEqual(keywords(' A a  B '),['a','b'])
  assert.equal(excerpt(item,[]),note)
  assert.match(excerpt(item,['needle']),/Needle/)
  assert.match(excerpt({text:item.text},['needle']),/Needle/)
})

test('importing a duplicate backup preserves existing note and handles id collisions in bulk', () => {
  const seed = {...one('answer'),note:'keep this note'}
  const candidates = Array.from({length:500},(_,i)=>({...seed,text:'answer-'+i}))
  const imported = merge({version:1,items:[seed]},[{...seed,note:'changed'},...candidates,...candidates])
  assert.equal(imported.items.length,501)
  assert.equal(imported.items[0].note,'keep this note')
  assert.equal(new Set(imported.items.map(m=>m.id)).size,501)
})

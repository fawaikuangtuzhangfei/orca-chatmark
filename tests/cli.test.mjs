import test from 'node:test'
import assert from 'node:assert/strict'
import { createReader } from '../src/cli.mjs'

const id = '12345678-1234-1234-1234-123456789abc'
const reply = result => ({ stdout: JSON.stringify({ ok: true, result }) })

test('list returns only local, unique, identified sessions, newest first and without previews', async () => {
  const other = id.replace('1234', 'abcd')
  const session = { orcaSessionId: id, agent: 'codex', repo: '项目', title: '测试', workspace: 'main', kind: 'chat', updatedAt: 7, lastAssistantMessage: 'secret' }
  const reader = createReader(args => {
    assert.deepEqual(args, ['agent', 'list', '--environment', 'local', '--json'])
    return reply({ agents: [
      null, {}, { ...session, orcaSessionId: 'bad' },
      { ...session, orcaSessionId: other, updatedAt: 1 },
      session, { ...session, updatedAt: 11, hostId: 'ssh:1' }, { ...session, updatedAt: 5 }
    ] })
  })
  const list = await reader.listSessions()
  assert.deepEqual(list.map(x => x.id), [id, other])
  assert.deepEqual(list[0], { id, agent: 'codex', repo: '项目', title: '测试', workspace: 'main', kind: 'chat', updatedAt: 7 })
})

test('messages preserve ordering, original text and disclosure of partial results', async () => {
  const reader = createReader(args => {
    assert.deepEqual(args, ['agent', 'read', 'orca_session_id:' + id, '--limit', '100', '--environment', 'local', '--json'])
    return reply({ orcaSessionId: id, limited: true, entries: [
      { kind: 'tool', text: 'hidden', role: 'assistant' }, { kind: 'message', role: 'system', text: 'hidden' },
      { kind: 'message', role: 'user', text: ' hi ' }, null,
      { kind: 'message', role: 'assistant', text: '处理中' },
      { kind: 'message', role: 'assistant', text: '   ' },
      { kind: 'message', role: 'assistant', text: '内容', shortened: true }
    ] })
  })
  assert.deepEqual(await reader.readSession(id), { limited: true, entries: [
    { role: 'user', text: ' hi ', shortened: false }, { role: 'assistant', text: '处理中', shortened: false },
    { role: 'assistant', text: '内容', shortened: true }
  ] })
})

test('invalid IDs never reach the CLI; cross-session output is rejected', async () => {
  let calls = 0
  const reader = createReader(() => { calls++; return reply({ orcaSessionId: 'other', entries: [] }) })
  for (const bad of [id + ' --help', null, {}, [id], '']) await assert.rejects(reader.readSession(bad), /无效/)
  assert.equal(calls, 0)
  await assert.rejects(reader.readSession(id), /格式/)
})

test('CLI failures cannot leak stderr, partial messages, or parse errors', async () => {
  for (const error of [
    Object.assign(new Error('secret'), { stderr: 'secret' }),
    { stdout: 'secret' }, { stdout: '{"ok":false,"error":{"message":"secret"}}' },
    { stdout: 'secret', killed: true }, reply({ agents: 'secret' })
  ]) {
    const reader = createReader(() => Promise.reject(error))
    await assert.rejects(reader.listSessions(), err => !String(err).includes('secret'))
  }
})

test('overlong answers are bounded and marked as incomplete', async () => {
  const reader = createReader(() => reply({orcaSessionId:id,entries:[
    {kind:'message',role:'assistant',text:'x'.repeat(500001)}
  ]}))
  const {entries} = await reader.readSession(id)
  assert.equal(entries[0].text.length,500000)
  assert.equal(entries[0].shortened,true)
})

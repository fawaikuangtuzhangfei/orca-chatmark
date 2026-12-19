import { createStore, MAX_LIBRARY_BYTES } from './storage.js'
import { requestSource, visibleEntries } from './source.js'
import { renderText } from './reading.js'
import { copyPlain } from './clipboard.js'
import { $, el, icon, button, stamp, highlight } from './ui.js'
import { emptyLibrary, validateLibrary, select, merge, same, draft, headline, findMatches, contextText, markdown, parseTags, excerpt, keywords } from './model.js'

const api = window.orca
const store = createStore(api.storage, api.plugin)
const top = $('#top'), tools = $('#tools'), main = $('#content'), dialog = $('#dialog')
const lib = { name: 'library', term: '', project: '', tag: '' }
let library = emptyLibrary(), view = lib, ready = false, busy = false
let toastTimer, requestId = 0
const items = () => select(library.items, lib.term, lib.project, lib.tag)
const get = id => library.items.find(m => m.id === id)
const source = (m) => [m.project || m.repo, m.workspace, m.agent].filter(Boolean).join(' / ')
const unique = values => [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b,'zh'))
const textButton = (title, fn, glyph, cls='') => button(title,fn,glyph,cls,true)
const row = (...children) => el('div','row',...children)

for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon))

function notice(text, label='', action, duration=3500) {
  clearTimeout(toastTimer)
  $('#notice span').textContent = text
  $('#notice').hidden = !text
  $('#action').hidden = !label
  $('#action').textContent = label
  $('#action').onclick = () => { notice(''); action() }
  toastTimer = setTimeout(() => { $('#notice').hidden = true },duration)
}
function ask(title, text, ok, value=null) {
  $('#dialog h2').textContent = title
  $('#dialog p').textContent = text
  $('#ok').textContent = ok || '知道了'
  $('#cancel').hidden = !ok
  const field = $('#dialog textarea')
  field.hidden = value === null
  field.value = value || ''
  dialog.returnValue = ''
  dialog.showModal()
  if (!field.hidden) { field.focus(); field.select() }
  return new Promise(resolve => {
    $('#cancel').onclick = () => dialog.close()
    $('#ok').onclick = () => dialog.close('ok')
    dialog.onclose = () => { field.value = ''; resolve(dialog.returnValue === 'ok') }
  })
}
function copy(text) {
  if (copyPlain(text)) notice('已复制')
  else ask('手动复制','已选中内容，请按 Ctrl+C 或 ⌘C。',null,text)
}
function sync() {
  $('#count').textContent = library.items.length
  if (!library.items.some(m => m.project === lib.project)) lib.project = ''
  if (!library.items.some(m => m.tags.includes(lib.tag))) lib.tag = ''
}
async function readStore() {
  try {
    library = await store.read()
    ready = true
    sync()
    if (view.name !== 'edit') draw(true)
  } catch (err) {
    ready = false
    if (view.name !== 'edit') draw()
    notice(err.message,'重试',readStore,10000)
  }
}
async function save(transform) {
  if (busy || !ready) return false
  busy = true
  document.body.setAttribute('aria-busy','true')
  try {
    library = await store.update(transform)
    sync()
    return true
  } catch(err) {
    notice(err.message || '保存失败，请重试。','重新读取',readStore,8000)
    return false
  } finally {
    document.body.removeAttribute('aria-busy')
    busy = false
  }
}
function go(next) {
  if (busy) return
  view.scroll = main.scrollTop
  requestId++
  view = next
  notice('')
  draw()
}
function back() { go(view.prev || lib) }
function home() {
  lib.term = lib.project = lib.tag = ''
  lib.scroll = 0
  go(lib)
  main.scrollTop = 0
}
function heading(title, action, onBack=back) {
  const toLibrary = view.name !== 'edit' && view.prev !== lib &&
    button('回到收藏夹',home,'mark')
  tools.append(el('div','bar inner',button('返回',onBack,'back'),el('strong','grow line',title), toLibrary, action))
}
function search(state, placeholder, apply, extra) {
  const control = el('input','grow')
  control.type = 'search'
  control.maxLength = 160
  control.value = state.term
  control.placeholder = placeholder
  control.autocomplete = 'off'
  control.setAttribute('aria-label',placeholder)
  const clear = button('清空搜索',() => {
    control.value = ''
    control.oninput()
    control.focus()
  },'close')
  clear.hidden = !state.term
  control.oninput = () => {
    state.term = control.value
    clear.hidden = !state.term
    apply()
    main.scrollTop = 0
  }
  control.onkeydown = event => {
    if (event.isComposing) return
    const first = main.querySelector('.open, .session, .messageText')
    if (first && ['ArrowDown','Enter'].includes(event.key)) {
      event.preventDefault()
      if (event.key === 'Enter') first.click()
      else first.focus()
    }
  }
  tools.append(el('div','row searchrow',el('div','search grow',icon('search'), control,clear), extra))
}
function filter(values, name, key) {
  const select = el('select','grow')
  select.setAttribute('aria-label',name)
  select.append(new Option(name,''))
  for (const v of values) select.append(new Option(v,v))
  select.value = lib[key]
  select.onchange = () => { lib[key] = select.value; main.scrollTop = 0; savedList() }
  return select
}
function empty(title, text, actions, glyph='mark') {
  main.replaceChildren(el('section','empty',el('div','symbol',icon(glyph)),
    el('h2','',title),el('p','',text),actions))
}
function libraryView() {
  if (library.items.length) {
    search(lib,'搜索正文、标题、备注…',savedList)
    const projects = unique(library.items.map(m => m.project))
    const tags = unique(library.items.flatMap(m => m.tags))
    if (projects.length || tags.length) tools.append(el('div','filters',
      projects.length ? filter(projects,'全部项目','project') : null, tags.length ? filter(tags,'全部标签','tag') : null))
  }
  savedList()
}
function savedList() {
  if (!library.items.length) return empty('留住值得再读的回答','从本机会话挑选一条消息，或粘贴想保留的段落。收藏只存在本机。',
    textButton('选择会话',sessions,'inbox','primary'))
  const list = items()
  if (!list.length) return empty('没有匹配的收藏','试试其他关键词，或清空筛选条件。',button('清空筛选',home,null,'sub'),'search')
  main.replaceChildren()
  if (lib.term || lib.project || lib.tag) main.append(el('div','summary',list.length + ' 条匹配',button('清空筛选',home,null,'link')))
  const terms = keywords(lib.term)
  for (const m of list) {
    const open = button(m.title,() => detail(m),null,'open')
    const preview = excerpt(m,terms)
    open.replaceChildren(el('strong','twolines',highlight(m.title,terms)),
      preview !== m.title && preview ? el('span','preview',highlight(preview,terms)) : '')
    const card = el('article','saved',el('div','meta',
      m.pinned && el('span','pin',icon('pin'),'置顶'),el('span','grow line',highlight(m.project || m.agent || '手动收藏',terms)),
      m.role === 'user' && el('span','','提问'),
      m.shortened && el('span','warn','片段'),el('time','',stamp(m.created))),open)
    const tags = el('div','tags grow')
    for (const t of m.tags.slice(0,3)) tags.append(button('#'+t,() => { lib.tag=t; draw() },null,'tag line'))
    card.append(el('div','bar small',tags,button('复制正文',() => copy(m.text),'copy'),button('编辑收藏',() => edit(m),'edit')))
    main.append(card)
  }
}

function sessions() {
  const state = { name:'sessions', term:'', prev:lib }
  go(state)
  load(state)
}
async function load(state) {
  if (view !== state) return
  const token = ++requestId
  state.loading = true
  state.error = ''
  draw()
  try {
    const data = await requestSource(api.plugin,state.session?.id)
    if (token !== requestId) return
    state.data = data
  } catch(err) {
    if (token !== requestId) return
    state.error = err.message || '读取失败，请重试。'
  }
  if (token === requestId) {
    state.loading = false
    state.scroll = 0
    draw()
  }
}
function openSession(session, mark=null) {
  const state = {name:'chat',term:'',prev:view,session,mark,all:!!mark}
  go(state)
  load(state)
}
function sourceView() {
  const s = view
  const chat = s.name === 'chat'
  const refresh = button('刷新',() => load(s),'refresh')
  refresh.disabled = !!s.loading
  if (chat) heading(s.session.title,refresh)
  if (s.loading || s.error || !s.data) {
    if (s.error) empty('无法读取',s.error,row(button('重试',() => load(s),null,'sub'),button('粘贴收藏',() => edit(),null,'primary')),'inbox')
    else main.append(el('p','quiet','正在读取本机会话…'))
    return
  }
  if (chat) {
    const toggle = button(s.all ? '全部消息' : '仅回答', () => {
      s.all = !s.all
      s.mark = null
      s.scroll = s.all && !s.term ? Number.MAX_SAFE_INTEGER : 0
      draw()
    },null,'sub')
    toggle.title = '切换全部消息与仅回答'
    toggle.setAttribute('aria-pressed',String(s.all))
    search(s,'在当前会话内搜索',sourceList,toggle)
    tools.append(el('div','hint',source(s.session) + (s.data.limited ? ' · 仅最近 100 条记录，含工具调用' : ''),
      button('粘贴更早的消息',() => edit(null,s.session),null,'link')))
  } else {
    search(s,'搜索项目、会话或 Agent',sourceList,refresh)
    tools.append(el('div','hint','按最近活动排序 · 选择后才读取会话正文'))
  }
  sourceList()
}
function sourceList() {
  const s = view
  const term = s.term.trim().toLowerCase()
  const terms = keywords(term)
  main.replaceChildren()
  if (s.name === 'sessions') {
    for (const item of s.data) {
      const labels = (item.title + ' ' + source(item) + ' ' + item.id).toLowerCase()
      if (!terms.every(word => labels.includes(word))) continue
      const open = button(item.title,() => openSession(item),null,'session')
      open.replaceChildren(el('span','grow',el('strong','twolines',highlight(item.title,terms)),el('small','line',highlight(source(item),terms))),
        el('time','',stamp(item.updatedAt)),icon('next'))
      main.append(open)
    }
    if (!main.childElementCount) empty(term?'没有找到会话':'暂无可读取的会话','可读取本机 Orca 列出的聊天和终端会话。也可以手动粘贴文字。',
      button('粘贴收藏',() => edit(),null,'sub'),'inbox')
    return
  }
  const { entries } = s.data
  const hits = s.mark && !term ? findMatches(entries,s.mark) : []
  if (s.mark && !term && hits.length !== 1) main.append(el('p','warning',hits.length
    ? '发现多条相同原文，无法区分具体位置。已标记全部匹配。'
    : '在可读范围内未匹配到完整原文，返回仍可查看已存快照。'))
  let target = null
  // A list of answers is newest first. A dialogue reads from question to answer.
  const indexed = visibleEntries(entries,terms,s.all,s.all)
  for (const {entry:e,i} of indexed) {
    const match = { ...e, sessionId:s.session.id, shortened:!!e.shortened }
    const found = library.items.find(m => same(m,match))
    const open = () => detail(found || draft(e,s.session))
    const action = found ? button('已收藏，查看详情',open,'save','marked') :
      button(e.shortened ? '查看截短内容' : '收藏这条消息',e.shortened ? open : () => add(draft(e,s.session)),'save')
    const hit = hits.includes(i)
    const card = el('article','message' + (hit ? ' match' : '') + (e.role === 'user' ? ' question' : ''),
      el('div','meta',el('strong','grow',e.role === 'assistant' ? s.session.agent || '助手' : '我'),
        hit && el('span','pin','原文匹配'),e.shortened && el('span','warn','片段'),action))
    if (hit) card.append(el('div','prose',renderText(e.text)))
    else {
      const preview = excerpt(e,terms) || '查看原文'
      const read = button(preview,open,null,'messageText')
      read.replaceChildren(highlight(preview,terms))
      card.append(read)
    }
    main.append(card)
    if (hit && hits.length === 1) target = card
  }
  if (!indexed.length && !s.mark) empty('没有可展示的消息','试试切换到全部消息，或手动粘贴更早的内容。',button('粘贴收藏',() => edit(null,s.session),null,'sub'),'inbox')
  if (target) {
    const match = target
    requestAnimationFrame(() => {
      if (view === s && match.isConnected) main.scrollTop = Math.max(0,match.offsetTop - 18)
    })
  }
}

async function add(item) {
  const ok = await save(lib => merge(lib,[item]))
  if (!ok) return
  const stored = library.items.find(m => same(m,item))
  if (view.name === 'detail' && stored) view.item = stored
  draw(true)
  notice(stored?.id === item.id ? '已加入收藏夹' : '这条消息已收藏','加标签',() => edit(stored),6000)
}
function detail(item) { go({name:'detail', item, prev:view}) }
async function remove(m) {
  if (!await save(data => {
    const current = data.items.find(item => item.id === m.id)
    if (JSON.stringify(m) !== JSON.stringify(current)) throw new Error('其他窗口刚更新了这条收藏，请重新查看后再移除。')
    return {...data,items:data.items.filter(item => item.id !== m.id)}
  })) return
  back()
  notice('已移除收藏','撤销',async () => {
    if (await save(data => merge(data,[m]))) { draw(true); notice('已恢复') }
  },8000)
}
async function change(m, fn) {
  return save(lib => {
    const old = lib.items.find(v => v.id === m.id)
    if (!old || JSON.stringify(old) !== JSON.stringify(m)) throw new Error('这条收藏已有更新，请返回查看最新内容。')
    return {...lib,items:lib.items.map(item => item.id === m.id ? fn(item) : item)}
  })
}
function detailView() {
  const stored = get(view.item.id)
  const m = stored || view.item
  const toggle = async () => {
    if (await change(m, item => ({...item,pinned:!m.pinned}))) draw(true)
  }
  heading(stored?'收藏详情':'消息预览',stored ?
    row(button(m.pinned?'取消置顶':'置顶',toggle,'pin',m.pinned?'marked':''),button('编辑收藏',() => edit(m),'edit')) :
    textButton(m.shortened?'收藏片段':'收藏',() => add(m),'save','primary'))
  const body = el('section','reader')
  if (stored) body.append(el('h2','',m.title))
  if (m.shortened) body.append(el('p','warning','Orca 只返回了这段内容。可粘贴完整原文另存。'))
  body.append(el('p','meta', [m.role==='user'?'我':m.agent||'助手',m.project,m.workspace].filter(Boolean).join(' / ')))
  if (m.tags.length) body.append(el('div','tags wrap',...m.tags.map(t => button('#'+t,() => {
    lib.term=lib.project=''; lib.tag=t; lib.scroll=0; go(lib)
  },null,'tag'))))
  if (m.note) body.append(el('blockquote','note',m.note))
  body.append(el('div','row wrap actions',textButton('复制正文',() => copy(m.text),'copy','sub'),
    button('复制为上下文',() => copy(contextText(m)),null,'sub'),
    button('导出 Markdown',() => download(markdown([m]),'md'),'download','sub')))
  if (m.sessionId && stored) {
    const session = {id:m.sessionId,repo:m.project,workspace:m.workspace,agent:m.agent,title:m.sessionTitle}
    body.append(el('div','origin',el('span','twolines',m.sessionTitle || '原会话'),
      el('div','row',textButton('回看上下文',() => openSession(session,m),'inbox','link'),button('复制会话 ID',() => copy('orca_session_id:'+m.sessionId),null,'link'))))
  }
  const prose = el('div','prose',renderText(m.text))
  const first = prose.firstElementChild
  if (stored && first?.matches('h2,h3,h4,p') && first.textContent.trim() === m.title &&
      prose.childElementCount > 1) first.remove()
  body.append(prose)
  if (stored) body.append(el('div','bar bottom',el('small','grow','收藏于 ' + new Date(m.created).toLocaleString('zh-CN')),
    textButton('移除',() => remove(m),'trash','danger')))
  main.append(body)
}
function edit(item=null, session) { go({ name:'edit',item,session,prev:view }) }
async function leaveEdit() {
  if (!view.dirty || await ask('放弃未保存的修改？','已保存的收藏不受影响。','放弃修改')) back()
}
function editView() {
  const m = view.item
  const form = el('form','edit')
  const submit = button('保存',() => form.requestSubmit(),null,'primary')
  heading(m?'编辑收藏':'粘贴收藏',submit,leaveEdit)
  function field(name, value, hint, length, rows) {
    const input = el(rows?'textarea':'input','field')
    input.value = value || ''
    input.maxLength = length
    input.placeholder = hint
    if (rows) input.rows = rows
    form.append(el('label','',name,input))
    return input
  }
  if (view.session) form.append(el('p','origin','关联会话 · ' + view.session.title))
  const content = !m && field('正文',view.pasted,'在此粘贴要收藏的消息',500000,7)
  if (content && view.pasted) view.dirty = true
  const title = field('标题',m?.title,'留空时自动提取首行',120)
  const tags = field('标签',m?.tags.join('，'),'用逗号分隔，例如 面试，Java',420)
  const project = field('项目',m?.project ?? view.session?.repo,'可选',160)
  const note = field('备注',m?.note,'为什么值得留着？',3000,3)
  form.append(el('p','hint','仅保存在本机。原文和备份均为明文，请勿保存密钥。'))
  form.oninput = () => { view.dirty = true }
  form.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing) {
    e.preventDefault(); form.requestSubmit()
  }}
  form.onsubmit = async e => {
    e.preventDefault()
    if (!ready) return notice('请先重新加载收藏夹','重试',readStore)
    if (content && !content.value.trim()) {content.focus(); return notice('请先粘贴正文')}
    let next
    try {
      const base = m || draft({text:content.value,role:'assistant'},view.session)
      next = {...base,title:title.value.trim() || headline(base.text),tags:parseTags(tags.value),note:note.value.trim(),project:project.value.trim()}
    } catch (e) { return notice(e.message) }
    const ok = m ? await change(m,() => next) : await save(data => merge(data,[next]))
    if (!ok) return
    const saved = library.items.find(item => same(item,next))
    if (!m && saved?.id !== next.id) {
      return notice('相同正文已收藏，未覆盖原备注','查看',() => {
        if (saved) go({name:'detail',item:saved,prev:view.prev})
      })
    }
    if (m) back()
    else home()
    notice('已保存','查看',() => detail(next))
  }
  main.append(form)
  const focus = content && !view.pasted ? content : title
  focus.focus()
}
function draw(keep=false) {
  const offset = keep ? main.scrollTop : view.scroll || 0
  tools.replaceChildren()
  main.replaceChildren()
  top.hidden = !['library','sessions'].includes(view.name)
  $('#library').setAttribute('aria-pressed', String(view.name==='library'))
  $('#sessions').setAttribute('aria-pressed', String(view.name==='sessions'))
  $('#paste').disabled = $('#more').disabled = $('#sessions').disabled = !ready
  if (!ready) return empty('暂时无法读取收藏夹','为保护已有内容，保存功能已暂停。',button('重新读取',readStore,null,'sub'))
  const render = {library:libraryView,sessions:sourceView,chat:sourceView,detail:detailView,edit:editView}
  render[view.name]()
  main.scrollTop = offset
}

async function download(data, ext) {
  try {
    const filename = 'ChatMark-' + new Date().toISOString().slice(0,10) + '.' + ext
    const result = await api.files.saveAs({ suggestedName:filename, data,
      mimeType: ext === 'json'?'application/json':'text/markdown' })
    if (result.status === 'saved') notice('已导出')
  } catch {
    ask('请手动复制','当前窗口无法另存文件，请复制下方内容保存。',null,data)
  }
}
function menu(visible) {
  $('#menu').hidden = !visible
  $('#more').setAttribute('aria-expanded',String(visible))
}
$('#more').onclick = () => menu($('#menu').hidden)
document.addEventListener('click',event => {
  if (!event.target.closest('#more')) menu(false)
  const b = event.target.closest('button[data-code]')
  if (b) copy(b.previousElementSibling.textContent)
})
$('#backup').onclick = () => download(JSON.stringify(library),'json')
$('#export-md').onclick = () => {
  const list = items()
  if (!list.length) return notice('没有匹配的收藏')
  download(markdown(list),'md')
}
$('#restore').onclick = () => $('#file').click()
$('#file').onchange = async e => {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    if (file.size > MAX_LIBRARY_BYTES * 2) throw new Error('备份文件超过 2 MiB。')
    const incoming = validateLibrary(JSON.parse(await file.text()))
    const delta = merge(library,incoming.items).items.length-library.items.length
    if (!delta) return notice('没有新收藏可导入')
    if (!await ask('合并备份？','将新增 '+delta+' 条，跳过 '+(incoming.items.length-delta)+' 条重复收藏。已有内容保持原样。','合并')) return
    if (await save(data => merge(data,incoming.items))) { home(); notice('导入完成') }
  } catch (err) { notice(err instanceof SyntaxError?'无法解析 JSON 文件。':err.message) }
}
$('#help').onclick = () => ask('关于 ChatMark',
  '点「从会话收藏」选择会话。点书签直接保存，点正文预览。Orca 仅提供最近 100 条记录，含工具调用。可粘贴更早的消息。\n\n回看时按会话和原文匹配。删除原会话不会删除收藏。\n\n/ 搜索，↑ ↓ 选取，Enter 打开，Esc 返回。Ctrl+Enter 或 ⌘Enter 保存。备份为明文，卸载前请导出 JSON。\n\n本机已用 ' +
  Math.ceil(new TextEncoder().encode(JSON.stringify(library)).length / 1024) + ' / 1024 KiB')
$('#paste').onclick = () => edit()
$('#library').onclick = home
$('#sessions').onclick = sessions
// Only explicit pastes delivered to the focused panel can create a draft.
document.addEventListener('paste',event => {
  if (!ready || busy || dialog.open || view.name !== 'library' ||
      event.target.closest('input,textarea,select,[contenteditable]')) return
  const pasted = event.clipboardData?.getData('text/plain')
  if (!pasted?.trim()) return
  event.preventDefault()
  if (pasted.length > 500000) return notice('内容超过 50 万字，请先选取需要的片段。')
  go({name:'edit',prev:lib,pasted})
})
document.addEventListener('keydown', e => {
  if (dialog.open || e.isComposing || busy) return
  const field = e.target.matches('input,textarea,select')
  if (e.target.matches('.open,.session,.messageText') && ['ArrowDown','ArrowUp'].includes(e.key)) {
    e.preventDefault()
    const results = [...main.querySelectorAll('.open,.session,.messageText')]
    const next = results.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) $('input[type="search"]')?.focus()
    else results[next]?.focus()
    return
  }
  if (e.key === '/' && !field && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const input = $('input[type="search"]')
    if (input) { e.preventDefault(); input.focus(); input.select() }
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    if (!$('#menu').hidden) menu(false)
    else if (view.name === 'edit') leaveEdit()
    else if (e.target.type === 'search' && e.target.value) {e.target.value='';e.target.oninput()}
    else if (view.prev) back()
    else home()
  }
})
store.watch(readStore)
readStore()

export function emptyLibrary() { return { version: 1, items: [] } }
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const string = (s, max) => typeof s === 'string' && s.length <= max
function check(pass) {
  if (!pass) throw new Error('收藏格式不正确或版本不匹配，未写入任何数据。')
}
function cleanItem(m) {
  check(m && typeof m === 'object' && uuid.test(m.id) && typeof m.id === 'string')
  const { id, title, text, role, tags, note, pinned, created, project, workspace,
    sessionId, sessionTitle, agent, shortened } = m
  check(string(text, 500000) && text.trim() && string(title, 120) && title.trim())
  check(['user','assistant'].includes(role) && typeof pinned === 'boolean' && typeof shortened === 'boolean')
  check(Number.isSafeInteger(created) && created > 0 && created < 8640000000000000)
  check(string(note, 3000) && string(project, 160) && string(workspace, 160))
  check(string(sessionTitle, 320) && string(agent, 64) && string(sessionId, 36) && (!sessionId || uuid.test(sessionId)))
  check(Array.isArray(tags) && tags.length <= 12 && tags.every(tag => string(tag, 32) && tag.trim()))
  return { id, title, text, role, tags: [...new Set(tags)], note, pinned, created, project,
    workspace, sessionId, sessionTitle, agent, shortened }
}

export function validateLibrary(lib) {
  check(lib?.version === 1 && Array.isArray(lib.items) && lib.items.length <= 4000)
  const items = lib.items.map(cleanItem)
  check(new Set(items.map(m => m.id)).size === items.length)
  return { version: 1, items }
}
export function parseTags(input) {
  const tags = [...new Set(input.split(/[,，、\n]/).map(s => s.trim().replace(/^#/, '')).filter(Boolean))]
  if (tags.length > 12 || tags.some(t => t.length > 32)) throw new Error('最多 12 个标签，每个最多 32 字。')
  return tags
}
export function plain(text) {
  return text.replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/[*'~\x60]/g,'').replace(/\s+/g,' ').trim()
}
export function headline(text) {
  const first = text.split(/\r?\n/, 6).map(plain).find(s => /[\p{L}\p{N}]/u.test(s)) || '未命名收藏'
  return Array.from(first).slice(0, 38).join('')
}
function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (v,i) => ([4,6,8,10].includes(i) ? '-' : '') +
    v.toString(16).padStart(2,'0')).join('')
}
export function draft(entry, session = {}) {
  return cleanItem({
    id: newId(), title: headline(entry.text), text: entry.text, role: entry.role,
    tags: [], note: '', pinned: false, created: Date.now(), project: (session.repo || '').slice(0,160),
    workspace: (session.workspace || '').slice(0,160), sessionId: session.id || '',
    sessionTitle: (session.title || '').slice(0,320), agent: (session.agent || '').slice(0,64),
    shortened: !!entry.shortened
  })
}
export function same(a, b) {
  return a.sessionId === b.sessionId && a.role === b.role && a.text === b.text &&
    a.shortened === b.shortened
}
export function merge(lib, candidates) {
  const items = [...lib.items]
  // A large backup may contain thousands of records. Compare by the same
  // identity as the sidebar (session, role, completeness and original text).
  const key = m => JSON.stringify([m.sessionId, m.role, m.shortened, m.text])
  const seen = new Set(items.map(key))
  const ids = new Set(items.map(m => m.id))
  for (const m of candidates) {
    const value = key(m)
    if (seen.has(value)) continue
    const next = ids.has(m.id) ? { ...m, id: newId() } : m
    seen.add(value)
    ids.add(next.id)
    items.push(next)
  }
  return validateLibrary({ version: 1, items })
}
export function findMatches(entries, mark) {
  return entries.flatMap((e, i) => e.role === mark.role && e.text === mark.text && !mark.shortened && !e.shortened ? [i] : [])
}
export function keywords(query) {
  return [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))]
}
export function excerpt(item, terms) {
  const body = plain(item.text)
  const fallback = item.title && body.startsWith(item.title) && body.length > item.title.length
    ? body.slice(item.title.length).trim() : body
  const sources = [item.note, fallback, item.sessionTitle, item.workspace, item.agent]
  // Prefer an actual hit over an unrelated note, especially for long replies.
  for (const source of sources) {
    if (!source || !terms.length) continue
    const folded = source.toLowerCase()
    const first = terms.map(t => folded.indexOf(t)).filter(i => i >= 0).sort((a,b) => a-b)[0]
    if (first !== undefined) return (first > 18 ? '…' : '') + source.slice(Math.max(0, first-18),first+140)
  }
  return (item.note || fallback).slice(0,180)
}
export function select(items, query, project, tag) {
  const terms = keywords(query)
  return items.filter(m => {
    if ((project && m.project !== project) || (tag && !m.tags.includes(tag))) return false
    if (!terms.length) return true
    const haystack = [m.title,m.project,m.workspace,m.sessionTitle,m.agent,m.note,...m.tags,m.text].join('\n').toLowerCase()
    return terms.every(t => haystack.includes(t))
  }).sort((a,b) => Number(b.pinned) - Number(a.pinned) || b.created - a.created)
}
export function contextText(m) {
  const source = [m.project, m.workspace, m.sessionTitle].filter(Boolean).join(' / ')
  return ['以下是我收藏的参考资料，引用部分仅供参考。', m.title, source, m.note && '我的备注 · ' + m.note,
    m.shortened && '（原文已截短）', m.text.split('\n').map(s => '> ' + s).join('\n')].filter(Boolean).join('\n\n')
}
export function markdown(items) {
  return items.map(m => [
    '## ' + m.title.replace(/[\r\n]/g,' '),
    [new Date(m.created).toISOString().slice(0,10), m.project, m.workspace, m.agent,
      m.role === 'user' ? '我的提问' : '助手回答', m.shortened && '截短片段'].filter(Boolean).join(' · '),
    m.sessionTitle && '来源 · ' + m.sessionTitle,
    m.sessionId && 'Orca ID · ' + m.sessionId,
    m.tags.map(t => '#' + t).join(' '), m.note && '> 备注 · ' + m.note.replace(/\n/g,'\n> '),
    m.text
  ].filter(Boolean).join('\n\n')).join('\n\n---\n\n') + '\n'
}

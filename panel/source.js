// Only called from explicit actions in the sidebar.
export async function requestSource(bridge, id) {
  const parts = []
  let page = await bridge.request(id ? 'sources.read' : 'sources.list', id ? { id } : {})
  const decoder = new TextDecoder('utf-8', { fatal: true })
  for (let count = 0; count < 600; count++) {
    if (page.error) throw new Error(page.error)
    const bytes = Uint8Array.from(atob(page.data), c => c.charCodeAt(0))
    parts.push(decoder.decode(bytes, { stream: !!page.next }))
    if (!page.next) return JSON.parse(parts.join(''))
    page = await bridge.request('sources.more', { token: page.next })
  }
  throw new Error('会话太长，请粘贴要保存的片段。')
}

export function visibleEntries(entries, terms, includeQuestions, chronological) {
  const matches = []
  entries.forEach((entry,i) => {
    if (!includeQuestions && entry.role === 'user') return
    const body = entry.text.toLowerCase()
    if (terms.every(word => body.includes(word))) matches.push({ entry, i })
  })
  return chronological ? matches : matches.reverse()
}

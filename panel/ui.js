const paths = {
  mark:'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1ZM9 8h6M9 12h4',
  save:'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
  back:'m14 6-6 6 6 6', plus:'M12 5v14M5 12h14',
  more:'M4 12h1m6.5 0h1m6.5 0h1', search:'M17 10.5A6.5 6.5 0 1 1 4 10.5a6.5 6.5 0 1 1 13 0ZM15 15l5 5',
  close:'m6 6 12 12M6 18 18 6', copy:'M9 9h11v12H9zM5 16H3V3h12v2',
  inbox:'M4 5h16v13H9l-5 3zM8 10h8m-8 4h5',
  refresh:'M20 11a8 8 0 1 0-2 6m2-12v6h-6',
  edit:'M15 5l4 4M4 20l5-1L21 7l-4-4L5 15z',
  pin:'M8 3h8m-7 0v7l-4 4v1h14v-1l-4-4V3m-3 12v6',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  upload:'M12 15V3M7 8l5-5 5 5M4 16v5h16v-5',
  out:'M13 4h7v7m0-7-10 10m0-9H4v15h15v-6',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9a3 3 0 1 1 5 2l-2 2v1m0 3h.1',
  next:'m9 6 6 6-6 6', filter:'M4 6h16M7 12h10m-7 6h4'
}
export const $ = selector => document.querySelector(selector)
export function el(tag, cls, ...children) {
  const node = document.createElement(tag)
  node.className = cls
  node.append(...children.filter(x => x !== null && x !== undefined && x !== false))
  return node
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d',paths[name])
  if (name === 'more') path.setAttribute('stroke-width','3.4')
  svg.append(path)
  return svg
}
export function button(label, fn, glyph, cls='', text=false) {
  const b = el('button', cls)
  b.type = 'button'
  b.title = label
  b.setAttribute('aria-label', label)
  if (glyph) b.append(icon(glyph))
  if (!glyph || text) b.append(label)
  b.onclick = fn
  return b
}
export function stamp(ms) {
  if (!ms) return ''
  const date = new Date(ms)
  if (!Number.isFinite(date.getTime())) return ''
  return date.toDateString() === new Date().toDateString()
    ? date.toTimeString().slice(0,5)
    : (date.getMonth()+1) + '月' + date.getDate() + '日'
}

// Treat user queries as literals. Do not interpolate messages or searches as HTML.
export function highlight(text, terms) {
  if (!terms.length) return text
  const content = document.createDocumentFragment()
  const lower = text.toLowerCase()
  let offset = 0
  while (offset < text.length) {
    let begin = text.length, end = text.length
    for (const term of terms) {
      const at = lower.indexOf(term, offset)
      if (at >= 0 && (at < begin || (at === begin && at + term.length > end))) {
        begin = at
        end = at + term.length
      }
    }
    content.append(text.slice(offset,begin))
    if (begin < text.length) content.append(el('mark','',text.slice(begin,end)))
    offset = end
  }
  return content
}

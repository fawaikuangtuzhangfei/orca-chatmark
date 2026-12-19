// Small, deliberately inert Markdown subset. No user text becomes a tag, HTML or URL.
function element(tag, value) {
  const node = document.createElement(tag)
  if (value !== undefined) node.textContent = value
  return node
}

function cells(line) {
  if (!line.includes('|') || line.length > 4096) return null
  const row = line.trim().replace(/^\||\|$/g, '').split('|')
  return row.length > 1 && row.length <= 24 ? row.map(cell => cell.trim()) : null
}

export function renderText(text) {
  const body = document.createDocumentFragment()
  const plain = () => {
    body.replaceChildren(element('pre', text))
    return body
  }
  // Bound the amount of DOM produced by pasted or machine-generated documents.
  if (text.length > 300000) return plain()
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length > 6000) return plain()
  let budget = 8000
  function rich(tag, value) {
    budget--
    const node = element(tag)
    let previous = 0
    for (const part of value.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*/g)) {
      if (--budget < 0) break
      if (part.index > previous) node.append(value.slice(previous, part.index))
      node.append(part[1] ? element('code', part[1]) : element('strong', part[2]))
      previous = part.index + part[0].length
    }
    if (previous < value.length) node.append(value.slice(previous))
    return node
  }

  let list, quote
  let paragraph = []
  function flush() {
    if (paragraph.length) body.append(rich('p', paragraph.join('\n')))
    paragraph = []
  }

  for (let i = 0; i < lines.length; i++) {
    if (budget < 0) return plain()
    const line = lines[i]
    const item = /^\s*(?:[-+*]|(\d{1,9})[.)])\s+(.+)$/.exec(line)
    const quotation = /^\s*> ?(.*)$/.exec(line)
    if (!item) list = null
    if (!quotation) quote = null
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    const heading = /^ {0,3}(#{1,6})\s+(.+)$/.exec(line)
    if (!line.trim()) {
      flush()
    } else if (fence) {
      flush()
      const start = ++i
      for (; i < lines.length; i++) {
        const end = lines[i].trim()
        if (end.startsWith(fence[1]) && /^(`+|~+)$/.test(end)) break
      }
      const pre = element('pre')
      const copy = element('button', '复制代码')
      copy.type = 'button'
      copy.dataset.code = ''
      pre.append(element('code', lines.slice(start, i).join('\n')), copy)
      body.append(pre)
    } else if (heading) {
      flush()
      body.append(rich('h' + Math.min(4, heading[1].length + 1), heading[2]))
    } else if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      flush()
      body.append(element('hr'))
    } else if (item) {
      flush()
      const type = item[1] ? 'ol' : 'ul'
      if (list?.localName !== type) {
        list = element(type)
        if (item[1]) list.start = Number(item[1])
        body.append(list)
      }
      list.append(rich('li', item[2]))
    } else if (quotation) {
      flush()
      if (!quote) {
        quote = element('blockquote')
        body.append(quote)
      }
      quote.append(rich('p', quotation[1]))
    } else {
      const head = cells(line)
      const rule = head && cells(lines[i + 1] || '')
      if (rule && rule.length === head.length && rule.every(cell => /^:?-{2,}:?$/.test(cell))) {
        flush()
        const wrap = element('div')
        wrap.className = 'table-wrap'
        const table = element('table')
        function addRow(values, tag) {
          const row = element('tr')
          for (const value of values) row.append(rich(tag, value))
          table.append(row)
        }
        addRow(head, 'th')
        i++
        while (i + 1 < lines.length) {
          if (budget < 0) return plain()
          const values = cells(lines[i + 1])
          if (values?.length !== head.length) break
          addRow(values, 'td')
          i++
        }
        wrap.append(table)
        body.append(wrap)
      } else paragraph.push(line)
    }
  }
  flush()
  return budget < 0 ? plain() : body
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { renderText } from '../panel/reading.js'

function node(localName) {
  return {
    localName, dataset: {}, children: [],
    append(...values) { this.children.push(...values) },
    replaceChildren(...values) { this.children = values },
    set textContent(value) { this.children = [value] },
    get textContent() { return this.children.map(v => v.textContent ?? v).join('') }
  }
}
globalThis.document = { createElement: node, createDocumentFragment: () => node('#fragment') }
const tags = n => n.children.map(c => c.localName).filter(Boolean)

test('Markdown blocks and inline code', () => {
  const body = renderText('# 问答\n**重点** 和 `code`\n- one\n- two\n3. three\n> quote\n---\na|b\n---|---\n1|2')
  assert.deepEqual(tags(body), ['h2','p','ul','ol','blockquote','hr','div'])
  assert.deepEqual(tags(body.children[1]), ['strong','code'])
  assert.equal(body.children[3].start, 3)
  assert.equal(body.children[6].className, 'table-wrap')
  assert.equal(body.children[6].textContent, 'ab12')
})

test('No active markup or links and no formatting in code', () => {
  const value = '<img src=x> ![x](https://invalid/) <script>run()</script>'
  const body = renderText(value + '\r\n~~~js\r\n**x**\r\n~~~')
  assert.deepEqual(tags(body.children[0]), [])
  assert.equal(body.children[0].textContent, value)
  assert.deepEqual(tags(body.children[1]), ['code','button'])
  assert.equal(body.children[1].children[0].textContent, '**x**')
})

test('Unclosed fences and oversized inputs preserve content', () => {
  assert.equal(renderText('```\n# h').children[0].children[0].textContent, '# h')
  const long = '**a** '.repeat(9000)
  assert.equal(renderText(long).textContent, long)
})

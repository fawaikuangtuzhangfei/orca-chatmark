import { randomUUID } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { listSessions, readSession } from './cli.mjs'

// HTML panel messages are bounded. Keep only the undelivered tail, briefly,
// in this process. No conversation history is written by the worker.
const BLOCK = 30 * 1024
export function createBridge(api, reader = { listSessions, readSession }) {
  // All windows share one worker. Serialize publication of the new library
  // head so two panels can never both replace the same revision.
  let queue = Promise.resolve()
  api.panels.handle('library.commit', ({ expected, next }) => {
    const result = queue.then(async () => {
      const head = await api.storage.get('library')
      if ((head?.revision ?? null) !== expected) return { conflict: true }
      await api.storage.set('library', next)
      return { conflict: false }
    })
    queue = result.catch(() => {})
    return result
  })
  const pending = new Map()
  function forget(token) {
    clearTimeout(pending.get(token)?.timer)
    pending.delete(token)
  }
  function page(buffer) {
    const data = buffer.subarray(0, BLOCK).toString('base64')
    if (buffer.length <= BLOCK) return { data, next: null }
    if (pending.size >= 4) forget(pending.keys().next().value)
    const next = randomUUID()
    const timer = setTimeout(() => forget(next), 30000)
    timer.unref?.()
    pending.set(next, { timer, rest: buffer.subarray(BLOCK) })
    return { data, next }
  }
  function start(load) {
    return async input => {
      try { return page(Buffer.from(JSON.stringify(await load(input)))) }
      catch (error) { return { error: error.message } }
    }
  }
  api.panels.handle('sources.list', start(() => reader.listSessions()))
  api.panels.handle('sources.read', start(input => reader.readSession(input?.id)))
  api.panels.handle('sources.more', ({ token }) => {
    const entry = pending.get(token)
    if (!entry) return { error: '读取已过期，请刷新后重试。' }
    forget(token)
    return page(entry.rest)
  })
}
export default function activate(orca) { createBridge(orca) }

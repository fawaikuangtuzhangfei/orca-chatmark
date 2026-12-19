import { emptyLibrary, validateLibrary } from './model.js'

/** @typedef {ReturnType<typeof emptyLibrary>} Library */
/** @typedef {{revision: string, count?: number}} Head */
/**
 * @typedef {object} StorageBridge
 * @property {(key: string) => Promise<unknown>} get
 * @property {(key: string, value: unknown) => Promise<void>} set
 * @property {(key: string) => Promise<void>} delete
 * @property {(fn: (event: {key: string}) => void) => {dispose(): void}} onDidChange
 */

// Leave space for two generations in the 5 MiB store, and for the envelope
// around each 64 KiB frame message. 42 KiB of bytes becomes 56 KiB of base64.
export const MAX_LIBRARY_BYTES = 1024 * 1024
const INLINE_BYTES = 56 * 1024
const PART_BYTES = 42 * 1024
const HEAD = 'library'

/** @param {Head | null} head */
function partKeys(head) {
  if (!head?.count) return []
  return Array.from({ length: head.count }, (_, i) => `part-${head.revision}-${i}`)
}

/** @param {StorageBridge} storage */
async function readHead(storage) {
  const head = await storage.get(HEAD)
  if (head === null) return null
  if (typeof head !== 'object' || !('revision' in head) ||
      typeof head.revision !== 'string' || !/^\d+(-\d+){3}$/.test(head.revision)) throw new Error()
  const { revision } = head
  if ('data' in head && !('count' in head)) return { revision, data: head.data }
  if (!('bytes' in head) || typeof head.bytes !== 'number' || !Number.isInteger(head.bytes) ||
      head.bytes <= INLINE_BYTES || head.bytes > MAX_LIBRARY_BYTES ||
      !('count' in head) || head.count !== Math.ceil(head.bytes / PART_BYTES)) throw new Error()
  return { revision, bytes: head.bytes, count: head.count }
}

/** @param {StorageBridge} storage */
async function load(storage) {
  try {
    const head = await readHead(storage)
    if (head === null) return { head, library: emptyLibrary() }
    if (head.bytes === undefined) return { head, library: validateLibrary(head.data) }
    const bytes = new Uint8Array(head.bytes)
    const parts = await Promise.all(partKeys(head).map(key => storage.get(key)))
    parts.forEach((part, i) => {
      if (typeof part !== 'string') throw new Error()
      const chunk = atob(part)
      const offset = i * PART_BYTES
      if (chunk.length !== Math.min(PART_BYTES, bytes.length - offset)) throw new Error()
      for (let j = 0; j < chunk.length; j++) bytes[offset + j] = chunk.charCodeAt(j)
    })
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { head, library: validateLibrary(JSON.parse(text)) }
  } catch {
    throw new Error('无法读取收藏夹，请重试。已有数据不会被覆盖。')
  }
}

/** @param {StorageBridge} storage @param {string[]} keys */
async function discard(storage, keys) {
  // Housekeeping errors must not turn a committed save into a failed save.
  await Promise.allSettled(keys.map(async key => storage.delete(key)))
}

/** @param {StorageBridge} storage @param {Head | null} previous @param {Library} library @param {Uint8Array} bytes */
async function commit(storage, previous, library, bytes, publish) {
  const revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
  const next = bytes.length <= INLINE_BYTES
    ? { revision, data: library }
    : { revision, bytes: bytes.length, count: Math.ceil(bytes.length / PART_BYTES) }
  /** @type {string[]} */
  const staged = []
  try {
    for (const key of partKeys(next)) {
      const start = staged.length * PART_BYTES
      const chunk = bytes.subarray(start, start + PART_BYTES)
      // A write may finish on the host and still lose its acknowledgement.
      // Until the head is published all keys in this generation are disposable.
      staged.push(key)
      await storage.set(key, btoa(String.fromCharCode(...chunk)))
    }
  } catch {
    await discard(storage, staged)
    throw new Error('写入收藏数据失败，请稍后重试。')
  }
  try {
    const response = await publish({ expected: previous?.revision ?? null, next })
    if (response?.conflict) {
      await discard(storage, staged)
      return null
    }
    if (response?.conflict !== false) throw new Error()
  } catch {
    // If the acknowledgement was lost, never remove potentially live parts.
    const actual = await readHead(storage).catch(() => undefined)
    if (actual === undefined) throw new Error('无法确认保存结果，请重新加载收藏夹。')
    if (actual?.revision !== revision) {
      await discard(storage, staged)
      throw new Error('保存收藏夹失败，请稍后重试。')
    }
  }
  await discard(storage, partKeys(previous))
  return revision
}

/** @param {StorageBridge} storage */
export function createStore(storage, plugin) {
  let queue = Promise.resolve()
  /** @type {string | undefined} */
  let seen

  // Re-read inside the queue so rapid actions never replace each other's edits.
  /** @template T @param {() => Promise<T>} operation */
  function enqueue(operation) {
    const result = queue.then(operation)
    queue = result.then(() => {}, () => {})
    return result
  }

  function read() {
    return enqueue(async () => {
      const { head, library } = await load(storage)
      seen = head?.revision
      return library
    })
  }

  /** @param {(library: Library) => Library} transform */
  function update(transform) {
    async function attempt(remaining) {
      const { head, library } = await load(storage)
      const before = JSON.stringify(library)
      const next = validateLibrary(transform(library))
      const text = JSON.stringify(next)
      if (text !== before) {
        const bytes = new TextEncoder().encode(text)
        if (bytes.length > MAX_LIBRARY_BYTES) {
          throw new Error('收藏夹超过 1 MiB，请减少内容后重试。')
        }
        const revision = await commit(storage, head, next, bytes, payload => plugin.request('library.commit', payload))
        if (!revision) {
          if (remaining > 0) return attempt(remaining - 1)
          throw new Error('收藏夹正在其他窗口更新，请稍后重试。')
        }
        seen = revision
      } else {
        seen = head?.revision
      }
      return next
    }
    return enqueue(() => attempt(2))
  }

  /** @param {() => void} onChange */
  function watch(onChange) {
    let active = true
    const subscription = storage.onDidChange(({ key }) => {
      if (key !== HEAD) return
      // Orca reports only the key, and can notify before set() resolves.
      enqueue(async () => (await readHead(storage))?.revision !== seen)
        .catch(() => true)
        .then(changed => { if (active && changed) onChange() })
    })
    return () => {
      active = false
      subscription.dispose()
    }
  }

  return { read, update, watch }
}

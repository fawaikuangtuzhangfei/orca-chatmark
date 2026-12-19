import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker.mjs'

test('only accepts Orca identifiers and refuses stale continuation tokens', async () => {
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('sources.read', { id: 'bad-id' }), { error: '无效的 Orca 会话 ID，请重新选择会话。' })
  assert.deepEqual(await worker.request('sources.more', { token: 'expired' }), { error: '读取已过期，请刷新后重试。' })
  assert.deepEqual(host.data().storage, {})
  await worker.deactivate()
})

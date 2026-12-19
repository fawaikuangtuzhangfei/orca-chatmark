import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const validId = id => typeof id === 'string' && uuid.test(id)
const label = value => typeof value === 'string' ? value.trim() : ''
const invalid = 'Orca 返回的数据格式有变，请检查应用和 CLI 版本。'

// Never resolve an executable from the selected workspace or let a panel supply one.
function executable() {
  const { ORCA_CLI_COMMAND, LOCALAPPDATA } = process.env
  const win = process.platform === 'win32'
  const names = win ? ['orca.exe'] : ['orca', 'orca-ide']
  const candidates = [
    ORCA_CLI_COMMAND,
    win && LOCALAPPDATA && join(LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe'),
    process.resourcesPath && join(process.resourcesPath, 'bin', names[0]),
    join(dirname(process.execPath), 'resources', 'bin', names[0]),
    ...(!win ? ['/Applications/Orca.app/Contents/Resources/bin/orca', '/usr/local/bin/orca-ide', '/usr/bin/orca-ide'] : [])
  ]
  return candidates.find(p => p && isAbsolute(p) && names.includes(basename(p).toLowerCase()) && existsSync(p))
}

async function run(args) {
  const cli = executable()
  if (!cli) throw new Error('未找到 Orca CLI，请检查桌面版的安装路径，或手动粘贴消息。')
  // A paired shell may inherit a remote target. Always select this host explicitly.
  return execute(cli, args, {
    encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024,
    windowsHide: true, shell: false
  })
}

// Only stdout from a valid Orca envelope may cross the worker boundary. Never forward
// a child-process exception: its message, command or stderr can contain private text.
async function request(invoke, args) {
  let response
  try {
    response = await invoke(['agent', ...args, '--environment', 'local', '--json'])
  } catch (error) {
    if (error?.killed || error?.code === 'ETIMEDOUT') throw new Error('读取超时，请稍后重试。')
    if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('会话数据过大，请手动粘贴需要的消息。')
    response = error
  }
  if (!response?.stdout) throw new Error('无法运行 Orca CLI，请检查桌面端是否正在运行。')
  let data
  try { data = JSON.parse(response.stdout) } catch { throw new Error(invalid) }
  if (data?.ok !== true) {
    if (data?.error?.code === 'runtime_unavailable') throw new Error('Orca 暂时不可用，请稍后重试。')
    throw new Error(args[0] === 'read' ? '无法读取此会话，请刷新列表或重新打开原会话。' : '无法获取会话列表，请检查 Orca CLI 后重试。')
  }
  if (!data.result || typeof data.result !== 'object') throw new Error(invalid)
  return data.result
}

export function createReader(invoke) {
  return {
    async listSessions() {
      const { agents } = await request(invoke, ['list'])
      if (!Array.isArray(agents)) throw new Error(invalid)
      const sessions = new Map()
      for (const item of agents) {
        const id = item?.orcaSessionId
        if (!validId(id) || (item.hostId && item.hostId !== 'local')) continue
        const updatedAt = Number.isSafeInteger(item.updatedAt) ? item.updatedAt : 0
        if (sessions.has(id) && sessions.get(id).updatedAt >= updatedAt) continue
        sessions.set(id, {
          id, title: label(item.title) || '未命名会话', agent: label(item.agent),
          repo: label(item.repo), workspace: label(item.workspace), updatedAt, kind: label(item.kind)
        })
      }
      return [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt)
    },
    async readSession(id) {
      if (!validId(id)) throw new Error('无效的 Orca 会话 ID，请重新选择会话。')
      const result = await request(invoke, ['read', 'orca_session_id:' + id, '--limit', '100'])
      if (result.orcaSessionId !== id || !Array.isArray(result.entries)) throw new Error(invalid)
      const entries = result.entries
        .filter(e => e?.kind === 'message' && (e.role === 'assistant' || e.role === 'user') && label(e.text))
        .map(e => ({
          role: e.role, text: e.text.slice(0, 500000),
          shortened: e.shortened === true || e.truncated === true || e.text.length > 500000
        }))
      return { entries, limited: result.limited === true }
    }
  }
}

export const { listSessions, readSession } = createReader(run)

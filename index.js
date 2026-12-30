import path from 'node:path'
import { realpath, stat } from 'node:fs/promises'
import { discover, lookup, rootId, samePath } from './host/discovery.js'
import { Runner, RunError } from './host/runner.js'

export const name = 'dsh-quick-dev'
export const inject = ['webServer', 'sessions', 'workingDirectory', 'subprocess']

async function sessionDirectory(ctx, id) {
  const live = ctx.sessions.get(id)
  if (live) {
    if (ctx.workingDirectory.host?.(live)) throw new RunError('remote')
    const cwd = ctx.workingDirectory.get(live) || live.header?.cwd
    // A session without a project can fall back to the host installation folder.
    if (!live.header?.cwd && cwd === ctx.workingDirectory.defaultDirectory) throw new RunError('workspace')
    return cwd
  }
  // A detached session may have moved since it was created. Follow only
  // workspace changes, and release the read handle before scanning.
  const store = ctx.get?.('sessionPersistence')
  if (!store) throw new RunError('session')
  const handle = await store.open(id, 'read')
  try {
    let cwd = handle.header?.cwd, remote = false, from = 0
    for (;;) {
      const result = await handle.read(from, 256)
      const events = Array.isArray(result) ? result : result?.events
      if (!events?.length) break
      for (const event of events) {
        if (event.type !== 'workspace-root/change') continue
        cwd = event.data?.cwd
        remote = !!event.data?.host
      }
      const last = events.at(-1)
      const next = Number.isInteger(last?.seq) ? last.seq + 1 : from + events.length
      if (next <= from) throw new RunError('session')
      from = next
    }
    if (remote) throw new RunError('remote')
    return cwd
  } finally {
    if (handle[Symbol.asyncDispose]) await handle[Symbol.asyncDispose]()
    else await handle.close?.()
  }
}

export async function workspace(ctx, id) {
  try {
    const cwd = await sessionDirectory(ctx, id)
    if (!cwd || !path.isAbsolute(cwd) || (process.platform === 'win32' && /^[\\/]{2}/.test(cwd))) throw new RunError('workspace')
    const root = await realpath(cwd)
    if (samePath(root, path.parse(root).root) || !(await stat(root)).isDirectory()) throw new RunError('workspace')
    return root
  } catch (error) {
    if (error instanceof RunError) throw error
    throw new RunError('workspace')
  }
}

function owner(req, peer) {
  if (peer?.principal?.kind !== 'owner') return false
  const addr = req.socket?.remoteAddress
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr)) return false
  const { host, origin } = req.headers
  if (!host || req.headers['x-dsh-quick-dev'] !== '1') return false
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin') return false
  try {
    const target = new URL('http://' + host)
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)) return false
    if (origin && !['http://' + host, 'https://' + host].includes(origin)) return false
    return true
  } catch { return false }
}

async function bodyOf(req) {
  if (req.method !== 'POST') throw new RunError('method', 405)
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new RunError('format', 415)
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk)
    if (size > 4096) throw new RunError('format', 413)
    chunks.push(Buffer.from(chunk))
  }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString()) } catch { throw new RunError('format', 400) }
  if (typeof body?.session !== 'string' || !/^[\w:@-]{1,200}$/.test(body.session)) throw new RunError('session', 400)
  const fields = ['session', 'action', 'id', 'run', 'workspace', 'confirmed']
  if (body.action === 'logs') {
    fields.push('detail', 'cursor', 'after')
    if (body.detail !== undefined && typeof body.detail !== 'boolean') throw new RunError('format', 400)
    for (const value of [body.cursor, body.after]) {
      if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) throw new RunError('format', 400)
    }
  }
  if (Object.keys(body).some(k => !fields.includes(k))) throw new RunError('format', 400)
  return body
}

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(JSON.stringify(data))
}

export function apply(ctx) {
  const runner = new Runner(ctx.subprocess)
  const scans = new Map(), pending = new Map()

  async function scan(session) {
    const root = await workspace(ctx, session)
    const key = rootId(root)
    let promise = pending.get(key)
    if (!promise) {
      promise = discover(root).finally(() => pending.delete(key))
      pending.set(key, promise)
    }
    const { projects, errors, truncated } = await promise
    const dirs = new Map()
    const visible = projects.map(project => ({
      ...project, tasks: project.tasks.map(({ program, args, cwd, ...task }) => {
        dirs.set(task.id, project.dir)
        return task
      }),
    }))
    scans.delete(session)
    scans.set(session, { key, dirs })
    if (scans.size > 64) scans.delete(scans.keys().next().value)
    return { root, workspace: key, projects: visible, errors, truncated, jobs: runner.list(session) }
  }

  async function execute(body) {
    const { session, action, id, run } = body
    if (action === 'scan') return scan(session)
    if (action === 'status') return { jobs: runner.list(session) }
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw new RunError('format', 400)
    if (action === 'logs') return runner.logs(session, id, run, body)
    if (action === 'stop') await runner.stop(session, id, run)
    else if (action === 'start' || action === 'restart') {
      const catalog = scans.get(session)
      const dir = catalog?.dirs.get(id)
      if (!dir || body.workspace !== catalog.key) throw new RunError('changed')
      if (body.confirmed !== id || (action === 'restart' && !run)) throw new RunError('confirm', 400)
      const check = async () => {
        const root = await workspace(ctx, session)
        if (rootId(root) !== catalog.key) throw new RunError('changed')
        const item = await lookup(root, dir, id).catch(() => null)
        if (!item) throw new RunError('changed')
        return { ...item, root }
      }
      const { root, task, project } = await check()
      await runner.start(session, root, project, task, action === 'restart' ? run : null, check)
    } else throw new RunError('format', 400)
    return { jobs: runner.list(session) }
  }

  ctx.effect(() => {
    const unregister = ctx.webServer.register({
      kind: 'exact', path: '/api/quick-dev', auth: 'required',
      async handler(req, res, peer) {
        try {
          if (!owner(req, peer)) throw new RunError('forbidden', 403)
          send(res, 200, await execute(await bodyOf(req)))
        } catch (error) {
          if (error instanceof RunError) send(res, error.status, { error: error.message, detail: error.detail })
          else send(res, 500, { error: 'failed', detail: error.code || '' })
        }
      },
    })
    return async () => {
      unregister?.()
      scans.clear()
      await runner.close()
    }
  }, 'quick-dev: local services')
}

import path from 'node:path'
import { lstat, realpath } from 'node:fs/promises'
import { stripVTControlCharacters } from 'node:util'
import { randomUUID } from 'node:crypto'
import { redact, samePath } from './discovery.js'

export class RunError extends Error {
  constructor(code, status = 409, detail = '') {
    super(code)
    this.status = status
    this.detail = detail
  }
}

async function resolve(runtime, command) {
  try { return await runtime.resolveExecutable(command) }
  catch { throw new RunError('missing', 422, command) }
}

// A Windows batch shim is not a native executable. Pass only resolved file
// names and the scanner's restricted argument tokens, never a script body.
export async function launchArgs(runtime, task, win = process.platform === 'win32') {
  let program = task.program
  if (/^\.[\\/]/.test(program)) program = path.join(task.cwd, program)
  if (task.kind === 'Django') {
    for (const folder of ['.venv', 'venv']) {
      const local = path.join(task.cwd, folder, win ? 'Scripts/python.exe' : 'bin/python')
      if ((await lstat(local).catch(() => null))?.isFile()) { program = local; break }
    }
  }
  const binary = await resolve(runtime, program)
  if (!binary || !path.isAbsolute(binary)) throw new RunError('missing', 422, program)
  if (win && /\.(cmd|bat)$/i.test(binary)) {
    if (/[%\r\n"]/.test(binary) || !task.args.every(a => /^[a-zA-Z0-9_@./:+-]+$/.test(a))) throw new RunError('unsupported')
    const ps = await resolve(runtime, 'powershell.exe')
    const literal = value => "'" + value.replaceAll("'", "''") + "'"
    return [ps, '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference='Stop'; & " + [binary, ...task.args].map(literal).join(' ') + '; exit $LASTEXITCODE']
  }
  return [binary, ...task.args]
}

export function localLinks(text) {
  const links = new Set()
  for (const [candidate] of text.matchAll(/https?:\/\/[^\s<>"']+/ig)) {
    try {
      const url = new URL(candidate.replace(/[),.;]+$/, ''))
      if (!['localhost', '127.0.0.1', '[::1]', '0.0.0.0', '[::]'].includes(url.hostname) ||
          !url.port || url.username || url.password) continue
      if (['0.0.0.0', '[::]'].includes(url.hostname)) url.hostname = 'localhost'
      links.add(url.origin + url.pathname)
      if (links.size === 4) break
    } catch {}
  }
  return [...links]
}

const active = job => ['running', 'stopping', 'stopFailed'].includes(job.state)
const PREVIEW = 32 * 1024
const STARTUP = 64 * 1024
const RECENT = 256 * 1024

// The offsets refer to the original, ANSI-stripped stream. A view can clear its
// own output without dropping history from any other window.
class Output {
  start = ''
  recent = ''
  size = 0

  append(chunk) {
    this.size += chunk.length
    const take = Math.min(STARTUP - this.start.length, chunk.length)
    if (take) this.start += chunk.slice(0, take)
    if (take < chunk.length) this.recent = (this.recent + chunk.slice(take)).slice(-RECENT)
  }

  tail(limit) {
    if (this.recent.length >= limit) return this.recent.slice(-limit)
    return this.start.slice(this.recent.length - limit) + this.recent
  }

  read({ detail, cursor, after = 0 } = {}) {
    if (!detail) return { log: redact(this.tail(PREVIEW)), truncated: this.size > PREVIEW, cursor: this.size }
    if (cursor === this.size) return { unchanged: true }
    const offset = this.size - this.recent.length
    const truncated = offset > Math.max(after, this.start.length)
    // Redact before applying view offsets. A clear in the middle of TOKEN=...
    // must not turn the next part of the value into an unmasked string.
    const visible = (text, skip) => {
      if (skip >= text.length) return ''
      return redact(text).slice(skip > 0 ? redact(text.slice(0, skip)).length : 0)
    }
    const rotated = offset > this.start.length
    const log = rotated ? visible(this.recent, after - offset) : visible(this.start + this.recent, after)
    return { cursor: this.size, truncated, startup: this.recent.length ? visible(this.start, after) : log, log }
  }
}

const keyFor = (session, id) => session + ':' + id
const publicJob = job => ({
  id: job.task.id, run: job.run, name: job.name, dir: job.dir, root: job.root,
  command: job.task.command, label: job.task.label, state: job.state, started: job.started,
  ended: job.ended, code: job.code, links: job.links,
  last: redact(job.output.tail(1024)).trim().split('\n').at(-1)?.slice(-180),
})

export class Runner {
  constructor(runtime) {
    this.runtime = runtime
    this.jobs = new Map()
    this.locks = new Set()
    this.closed = false
  }

  list(session) {
    return [...this.jobs.values()].filter(job => job.session === session)
      .sort((a, b) => b.started - a.started).map(publicJob)
  }

  job(session, id, run) {
    const job = this.jobs.get(keyFor(session, id))
    if (!job || job.run !== run) throw new RunError('changed')
    return job
  }

  logs(session, id, run, options) {
    return this.job(session, id, run).output.read(options)
  }

  async stop(session, id, run) {
    const job = this.job(session, id, run)
    if (active(job)) await this.terminate(job)
  }

  async terminate(job) {
    if (!active(job)) return
    if (job.state === 'stopping') throw new RunError('busy')
    job.state = 'stopping'
    try {
      job.handle.terminate()
      if (!await job.handle.waitForExit(AbortSignal.timeout(6500))) throw new RunError('timeout')
    } catch (error) {
      if (job.state === 'stopping') job.state = 'stopFailed'
      throw error
    }
    job.state = 'stopped'
    job.ended ??= Date.now()
    job.links = []
  }

  async start(session, root, project, task, restart, check) {
    if (this.closed) throw new RunError('closed')
    const key = keyFor(session, task.id)
    const lock = JSON.stringify([task.cwd, task.kind, task.label])
    if (this.locks.has(lock)) throw new RunError('busy')
    this.locks.add(lock)
    try {
      const existing = this.jobs.get(key)
      if (restart) this.job(session, task.id, restart)
      if (existing && active(existing) && !restart) return
      for (const job of this.jobs.values()) {
        if (active(job) && job !== existing && samePath(task.cwd, job.task.cwd) &&
            job.task.kind === task.kind && job.task.label === task.label) throw new RunError('busy')
      }
      const argv = await launchArgs(this.runtime, task)
      if (restart && active(existing)) await this.terminate(existing)
      await check()
      if (!samePath(await realpath(task.cwd), task.cwd)) throw new RunError('changed')
      if (this.closed) throw new RunError('closed')
      if ([...this.jobs.values()].filter(active).length >= 20) throw new RunError('limit')
      const handle = this.runtime.spawn({
        argv, cwd: task.cwd, stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' },
        graceMs: 2000, env: { NO_COLOR: '1', FORCE_COLOR: '0', PYTHONUNBUFFERED: '1' },
      })
      const job = { task, session, root, handle, name: project.name, dir: project.dir, run: randomUUID(),
        started: Date.now(), state: 'running', output: new Output(), links: [] }
      this.jobs.delete(key)
      this.jobs.set(key, job)
      for (const [oldKey, old] of this.jobs) {
        if (this.jobs.size <= 60) break
        if (!active(old)) this.jobs.delete(oldKey)
      }
      const append = text => {
        const line = stripVTControlCharacters(String(text)).replace(/\r\n?/g, '\n')
        job.output.append(line)
        if (active(job) && job.links.length < 4 && /https?:|:\d+/.test(line)) {
          job.links = [...new Set([...job.links, ...localLinks(job.output.tail(4096))])].slice(0, 4)
        }
      }
      for (const stream of [handle.stdout, handle.stderr]) {
        stream?.setEncoding('utf8')
        stream?.on('data', append)
        stream?.on('error', err => append('\n' + err.message + '\n'))
      }
      const finish = async (code, error) => {
        if (error) append('\n' + error.message + '\n')
        job.code = code
        // An npm wrapper can exit before its descendants do.
        try { await handle.waitForExit() } catch (err) { append('\n' + err.message) }
        job.state = ['stopping', 'stopped', 'stopFailed'].includes(job.state) ? 'stopped' : code === 0 ? 'done' : 'failed'
        job.handle = null
        job.ended ??= Date.now()
        job.links = []
      }
      handle.done.then(out => finish(out.exitCode), error => finish(null, error))
    } finally { this.locks.delete(lock) }
  }

  async close() {
    this.closed = true
    await Promise.allSettled([...this.jobs.values()].filter(active).map(job => this.terminate(job)))
    this.jobs.clear()
  }
}

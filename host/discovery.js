import path from 'node:path'
import { createHash } from 'node:crypto'
import { lstat, open, realpath, readdir } from 'node:fs/promises'

const ignored = new Set(['node_modules', 'dist', 'build', 'coverage', 'target', 'vendor', 'out',
  'bin', 'obj', 'venv', '__pycache__', 'bower_components', 'generated', 'release', 'tmp', 'temp'])
const locks = [['pnpm-lock.yaml', 'pnpm'], ['pnpm-workspace.yaml', 'pnpm'], ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm']]
const scriptName = /^[A-Za-z0-9_@][A-Za-z0-9_:./@+-]{0,99}$/
const preferred = /^(?:dev|start|serve|server|preview|debug|watch|develop|local|run|web|api|storybook|electron|hot)(?:$|[:.-])|[:.-](?:dev|start|serve|debug|watch|local)$|^start[A-Z]/
const routine = /^(?:dev|start|serve|preview|debug|watch|develop|local|web|api|storybook)(?:$|[:.-])/i
const unsafe = /(?:^|[:.-])(?:publish|deploy|release|install|uninstall|clean|reset|migrate|seed|prune|delete|prod|production)(?:$|[:.-])/i
const priority = ['dev', 'start', 'serve', 'start:dev', 'debug', 'preview', 'watch']
// Exclude direct native/C# tool invocations, including npm lifecycle hooks.
// Script detection is a convenience filter, not a sandbox for arbitrary code.
const nativeTool = /(?:^|[\s"'&|;()\\/])(?:dotnet|msbuild|csc|mcs|cmake|gcc|g\+\+|clang(?:\+\+|-cl)?|cl|cc|c\+\+)(?:\.exe)?(?=$|[\s"'&|;()])|\.(?:csproj|vcxproj|sln)(?=$|[\s"'&|;()])/i
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
const normalized = p => process.platform === 'win32' ? p.toLowerCase() : p
export const samePath = (a, b) => normalized(path.resolve(a)) === normalized(path.resolve(b))
export const rootId = root => digest(normalized(root))

// Values in previews and logs are text, never HTML or shell arguments.
export function redact(value) {
  return String(value)
    .replace(/((?:password|passwd|secret|token|api[_-]?key|authorization|auth[_-]?key)\b["']?\s*(?:[=:]|\s)\s*(?:bearer\s+)?)(?:"[^"]*"|'[^']*'|[^\s&,;]+)/gi, '$1***')
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1***@')
    .replace(/\b(?:sk-|ghp_|github_pat_)[a-zA-Z0-9_-]{12,}/g, '***')
}

async function readSmall(dir, filename) {
  const file = path.join(dir, filename)
  const info = await lstat(file)
  if (!info.isFile() || info.size > 1024 * 1024) throw new Error('manifest')
  const handle = await open(file, 'r')
  try {
    const bytes = Buffer.alloc(info.size + 1)
    const result = await handle.read(bytes, 0, bytes.length, 0)
    if (result.bytesRead !== info.size) throw new Error('changed')
    return bytes.toString('utf8', 0, info.size).replace(/^\uFEFF/, '')
  } finally { await handle.close() }
}

function nodeTasks(pkg, manager, add) {
  const scripts = pkg?.scripts
  if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return
  const names = Object.keys(scripts).filter(key => scriptName.test(key) && !key.includes('..') &&
    typeof scripts[key] === 'string' && scripts[key].trim() &&
    !/^(?:preinstall|postinstall|prepare|prepublishOnly|prepublish|postpublish|prepack|postpack|preversion|postversion|version)$/i.test(key) &&
    !(/^(?:pre|post)/.test(key) && Object.hasOwn(scripts, key.replace(/^(?:pre|post)/, ''))))
  const rank = key => priority.includes(key) ? priority.indexOf(key) : preferred.test(key) ? 10 : 20
  for (const key of names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    if (unsafe.test(key)) continue
    const hooks = ['pre' + key, key, 'post' + key].filter(k => typeof scripts[k] === 'string')
    if (hooks.some(k => nativeTool.test(scripts[k]))) continue
    const preview = hooks.map(k => (hooks.length > 1 ? k + ': ' : '') + scripts[k]).join('\n')
    add('Node', key, manager, ['run', key], preview, preferred.test(key), routine.test(key) && preferred.test(key))
  }
}

async function inspect(dir, entries, inherited, platform, errors) {
  const files = new Set(entries.filter(item => item.isFile()).map(item => item.name))
  let manager = locks.find(([key]) => files.has(key))?.[1] || inherited || 'npm'
  const tasks = []
  let name = path.basename(dir)
  let manifest = ''
  const add = (kind, label, program, args, preview = '', main = true, remember = true) => {
    const command = [program, ...args].map(arg => /\s/.test(arg) ? JSON.stringify(arg) : arg).join(' ')
    const id = digest([normalized(dir), kind, label, program, args, preview, manifest])
    tasks.push({ id, kind, label, command, program, args, cwd: dir, main, remember,
      preview: redact(preview).slice(0, 2000), shortened: preview.length > 2000 })
  }
  if (files.has('package.json')) {
    try {
      manifest = await readSmall(dir, 'package.json')
      const pkg = JSON.parse(manifest)
      const declared = /^(npm|pnpm|yarn|bun)(?:@|$)/.exec(pkg?.packageManager || '')
      if (declared) manager = declared[1]
      if (typeof pkg?.name === 'string' && pkg.name.trim()) name = pkg.name.slice(0, 120)
      manifest = digest(manifest)
      nodeTasks(pkg, manager, add)
    } catch { errors.push(path.join(dir, 'package.json')) }
  }
  async function read(file) {
    try { return await readSmall(dir, file) }
    catch { errors.push(path.join(dir, file)); return '' }
  }
  const win = platform === 'win32'
  const wrapper = (tool, unix, windows) => files.has(win ? windows : unix) ? (win ? '.\\' + windows : './' + unix) : tool
  if (files.has('manage.py')) {
    const source = await read('manage.py')
    if (/django\.core\.management|DJANGO_SETTINGS_MODULE/.test(source)) {
      manifest = digest(source)
      add('Django', 'runserver', win ? 'python' : 'python3', ['manage.py', 'runserver'])
    }
  }
  if (files.has('go.mod') || files.has('main.go')) {
    const go = [...files].filter(f => f.endsWith('.go') && !f.endsWith('_test.go')).slice(0, 20)
    for (const file of go) {
      const source = await read(file)
      if (/^\s*package\s+main\b/m.test(source) && /\bfunc\s+main\s*\(/.test(source)) {
        manifest = digest(source)
        add('Go', 'run', 'go', ['run', '.'])
        break
      }
    }
  }
  if (files.has('Cargo.toml')) {
    const cargo = await read('Cargo.toml')
    const source = await lstat(path.join(dir, 'src')).catch(() => null)
    const main = source?.isDirectory() && await lstat(path.join(dir, 'src', 'main.rs')).catch(() => null)
    if (/^\s*\[package\]/m.test(cargo) && (main?.isFile() || /^\s*\[\[bin\]\]/m.test(cargo))) {
      manifest = digest(cargo)
      add('Rust', 'run', 'cargo', ['run'])
    }
  }
  for (const file of ['pom.xml', 'build.gradle', 'build.gradle.kts']) {
    if (!files.has(file)) continue
    const config = await read(file)
    manifest = digest(config)
    if (file === 'pom.xml' && /spring-boot-maven-plugin/.test(config)) {
      add('Spring Boot', 'spring-boot:run', wrapper('mvn', 'mvnw', 'mvnw.cmd'), ['spring-boot:run'])
    } else if (file !== 'pom.xml' && /org\.springframework\.boot/.test(config)) {
      add('Spring Boot', 'bootRun', wrapper('gradle', 'gradlew', 'gradlew.bat'), ['bootRun'])
      break
    }
  }
  return { name, tasks, manager }
}

export async function discover(root, { platform = process.platform, limit = 1800, maxDepth = 6 } = {}) {
  const canonical = await realpath(root)
  if (!samePath(canonical, root) || samePath(root, path.parse(root).root)) throw new Error('workspace')
  const projects = [], errors = [], queue = [{ dir: root, depth: 0 }]
  let truncated = false, count = 0
  for (let pos = 0; pos < queue.length; pos++) {
    const { dir, depth, manager } = queue[pos]
    if (count >= 400) { truncated = true; break }
    let entries
    try {
      if (!samePath(await realpath(dir), dir)) continue
      entries = await readdir(dir, { withFileTypes: true })
    } catch { errors.push(dir); continue }
    const found = await inspect(dir, entries, manager, platform, errors)
    if (found.tasks.length) {
      const tasks = found.tasks.slice(0, Math.min(100, 400 - count))
      if (tasks.length < found.tasks.length) truncated = true
      count += tasks.length
      projects.push({ name: found.name, dir: path.relative(root, dir).split(path.sep).join('/') || '.', tasks })
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith('.') || ignored.has(entry.name.toLowerCase())) continue
      if (queue.length >= limit || depth >= maxDepth) { truncated = true; continue }
      queue.push({ dir: path.join(dir, entry.name), depth: depth + 1, manager: found.manager })
    }
  }
  return { projects, truncated, errors: errors.map(p => path.relative(root, p) || '.').slice(0, 8) }
}

// Recheck just the project and its ancestors for script, lockfile and symlink changes.
// 'relative' is retrieved from the host's scan, never supplied by a browser.
export async function lookup(root, relative, id) {
  let dir = root, manager, found
  for (const part of ['.', ...(relative === '.' ? [] : relative.split('/'))]) {
    if (part === '..' || path.isAbsolute(part)) return
    dir = path.join(dir, part)
    if (!samePath(await realpath(dir), dir)) return
    found = await inspect(dir, await readdir(dir, { withFileTypes: true }), manager, process.platform, [])
    manager = found.manager
  }
  const task = found.tasks.find(item => item.id === id)
  if (task) return { task, project: { name: found.name, dir: relative } }
}

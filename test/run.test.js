import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm, realpath, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { spawn } from 'node:child_process'
import { discover, lookup } from '../host/discovery.js'
import { launchArgs, localLinks } from '../host/runner.js'
import { apply, workspace } from '../index.js'

async function fixture(t) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'quick dev-')))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const put = async (name, value) => {
    const file = path.join(root, name)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value))
  }
  return { root, put }
}

test('nested package managers and hooks, filtering, invalid manifests and revalidation', async t => {
  const { root, put } = await fixture(t)
  await put('package.json', { packageManager: 'pnpm@9', scripts: { build: 'echo x', dev: 'vite', predev: 'echo API_KEY=hidden', 'start:dev': 'node app.js', clean: 'rm', 'dev && echo': 'echo', '--flag': 'echo' } })
  const child = { scripts: { debug: 'node --inspect app.js' } }
  for (const dir of ['apps/web', 'apps/api', 'node_modules/other', '.git', 'dist', 'apps/docs']) await put(dir + '/package.json', child)
  await put('apps/api/yarn.lock', '')
  await put('apps/docs/bun.lock', '')
  await put('bad/package.json', '{')
  const { projects, errors } = await discover(root)
  assert.equal(projects.length, 4)
  assert.equal(errors.length, 1)
  assert.deepEqual(projects[0].tasks.map(x => x.label), ['dev', 'start:dev', 'build'])
  assert.deepEqual(projects[0].tasks.map(x => x.remember), [true, true, false])
  assert.match(projects[0].tasks[0].preview, /predev: echo API_KEY=\*\*\*/)
  const first = dir => projects.find(p => p.dir === dir).tasks[0]
  assert.equal(first('apps/web').command, 'pnpm run debug')
  assert.equal(first('apps/api').program, 'yarn')
  assert.equal(first('apps/docs').program, 'bun')
  assert.ok((await discover(root, { maxDepth: 1 })).truncated)
  const { id } = first('apps/web')
  assert.ok(await lookup(root, 'apps/web', id))
  await put('apps/web/package-lock.json', '{}')
  assert.equal(await lookup(root, 'apps/web', id), undefined)
})

test('language conventions and loopback links', async t => {
  const { root, put } = await fixture(t)
  await put('py/manage.py', 'from django.core.management import execute_from_command_line')
  await put('other/manage.py', 'print("not a server")')
  await put('rs/Cargo.toml', '[package]')
  await put('rs/src/main.rs', 'fn main(){}')
  await put('go/cmd/main.go', 'package main\nfunc main() {}')
  await put('net/App.csproj', '<Project Sdk="Microsoft.NET.Sdk.Web"/>')
  await put('java/pom.xml', '<artifactId>spring-boot-maven-plugin</artifactId>')
  await put('gradle/build.gradle.kts', 'id("org.springframework.boot")')
  await put('gradle/gradlew.bat', '@echo off')
  const { projects } = await discover(root, { platform: 'win32' })
  assert.deepEqual(projects.map(p => p.tasks[0].command).sort(),
    ['python manage.py runserver', 'cargo run', 'go run .',
      'mvn spring-boot:run', '.\\gradlew.bat bootRun'].sort())
  assert.deepEqual(localLinks('http://0.0.0.0:8080/app?token=secret https://server:9000/ http://user@localhost:8888/ http://localhost:8080/app'),
    ['http://localhost:8080/app'])
  await assert.rejects(launchArgs({ resolveExecutable: async () => { throw Error() } }, { program: 'mvn' }), /missing/)
})

test('C, C++ and C# projects and direct toolchain scripts are excluded in a mixed repository', async t => {
  const { root, put } = await fixture(t)
  await put('native/main.c', 'int main(){}')
  await put('native/main.cpp', 'int main(){}')
  await put('native/CMakeLists.txt', 'project(native)')
  await put('App.csproj', '<OutputType>Exe</OutputType>')
  await put('package.json', { scripts: { dev: 'vite', start: 'dotnet run', cpp: 'g++ main.cpp',
    api: 'node server.js', preapi: 'cmake --build .', c: 'gcc main.c', web: 'node web.js' } })
  const { projects } = await discover(root)
  assert.deepEqual(projects.map(p => p.tasks.map(task => task.label)), [['dev', 'web']])
})

function harness(root) {
  const handles = []
  let route, dispose
  const ctx = {
    sessions: { get: id => ({ id }) },
    workingDirectory: { get: () => root, host: () => null },
    effect(fn) { dispose = fn() },
    webServer: { register(options) { route = options; return () => { route = null } } },
    subprocess: {
      resolveExecutable: async () => process.execPath,
      spawn(options) {
        let finish
        const done = new Promise(resolve => { finish = resolve })
        const handle = { options, stdout: new PassThrough(), stderr: new PassThrough(), done,
          terminate() { finish({ exitCode: null }) }, fail() { finish({ exitCode: 1 }) },
          waitForExit: async () => { await done; return true } }
        handles.push(handle)
        return handle
      },
    },
  }
  apply(ctx)
  assert.equal(route.auth, 'required')
  async function api(action, extra = {}, kind = 'owner', origin = 'http://localhost:3000') {
    const req = Object.assign(Readable.from([JSON.stringify({ session: 's1', action, ...extra })]), {
      method: 'POST', socket: { remoteAddress: '127.0.0.1' }, headers: { origin, host: 'localhost:3000',
        'x-dsh-quick-dev': '1', 'content-type': 'application/json' } })
    let result
    await route.handler(req, { writeHead(status) { result = { status } }, end(json) { Object.assign(result, JSON.parse(json)) } }, { principal: { kind } })
    return result
  }
  return { api, handles, ctx, dispose }
}

test('host validates ownership, scope and script, controls only its current run', async t => {
  const { root, put } = await fixture(t)
  await put('package.json', { scripts: { dev: 'vite' } })
  const { api, handles, ctx, dispose } = harness(root)
  ctx.workingDirectory.defaultDirectory = root
  assert.equal((await api('scan')).error, 'workspace')
  delete ctx.workingDirectory.defaultDirectory
  assert.equal((await api('scan', {}, 'visitor')).status, 403)
  assert.equal((await api('scan', {}, 'owner', 'http://elsewhere')).status, 403)
  assert.equal((await api('start', { command: 'echo' })).status, 400)
  const scan = await api('scan')
  const { id, cwd } = scan.projects[0].tasks[0]
  assert.equal(cwd, undefined)
  const input = { id, workspace: scan.workspace }
  assert.equal((await api('start', input)).error, 'confirm')
  input.confirmed = id
  ctx.workingDirectory.get = () => path.dirname(root)
  assert.equal((await api('start', input)).error, 'changed')
  ctx.workingDirectory.get = () => root
  const started = await api('start', input)
  assert.equal(started.jobs[0].state, 'running')
  const run = started.jobs[0].run
  await api('start', input)
  assert.equal(handles.length, 1)
  assert.equal(handles[0].options.cwd, root)
  handles[0].stdout.write('x'.repeat(40000))
  handles[0].stderr.write('\n\x1b[32mhttp://localhost:5173/\x1b[0m\nTOKEN=secret42\n')
  const logs = await api('logs', { id, run })
  assert.ok(logs.truncated)
  assert.doesNotMatch(logs.log, /secret42|\x1b/)
  assert.equal((await api('status')).jobs[0].links[0], 'http://localhost:5173/')
  assert.equal((await api('logs', { session: 's2', id, run })).error, 'changed')
  await api('scan', { session: 's2' })
  assert.equal((await api('start', { session: 's2', ...input })).error, 'busy')
  const restarted = await api('restart', { ...input, run })
  assert.notEqual(restarted.jobs[0].run, run)
  assert.equal((await api('stop', { id, run })).error, 'changed')
  const stopped = await api('stop', { id, run: restarted.jobs[0].run })
  assert.equal(stopped.jobs[0].state, 'stopped')
  await api('start', input)
  handles[2].fail()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await api('status')).jobs[0].state, 'failed')
  await put('package.json', { scripts: { dev: 'new command' } })
  assert.equal((await api('start', input)).error, 'changed')
  ctx.workingDirectory.host = () => ({ id: 'remote' })
  assert.equal((await api('scan')).error, 'remote')
  await dispose()
})

test('console retains the beginning and a bounded recent window, scoped by run and view', async t => {
  const { root, put } = await fixture(t)
  await put('package.json', { scripts: { dev: 'node app.js' } })
  const { api, handles, dispose } = harness(root)
  t.after(dispose)
  const scan = await api('scan')
  const id = scan.projects[0].tasks[0].id
  const input = { id, confirmed: id, workspace: scan.workspace }
  const { run } = (await api('start', input)).jobs[0]
  const read = extra => api('logs', { id, run, detail: true, ...extra })
  const { stdout, stderr } = handles[0]
  stdout.write('INFO init\r\nTOKEN=secret123\n')
  stdout.write('a'.repeat(70000))
  const first = await read()
  const preview = await api('logs', { id, run })
  assert.equal(preview.cursor, first.cursor)
  assert.equal(preview.log.length, 32 * 1024)
  assert.equal(first.truncated, false)
  assert.match(first.log, /^INFO init\nTOKEN=\*\*\*\n/)
  const midSecret = await read({ after: 'INFO init\nTOKEN=sec'.length })
  assert.doesNotMatch(midSecret.log + midSecret.startup, /ret123/)
  assert.equal(first.log.endsWith('a'.repeat(70000)), true)
  assert.ok((await read({ cursor: first.cursor })).unchanged)
  assert.equal((await read({ session: 'other' })).error, 'changed')
  assert.equal((await read({ after: -1 })).status, 400)
  assert.equal((await read({ cursor: '100' })).status, 400)
  assert.equal((await read({ detail: {} })).status, 400)
  stdout.write('discarded\n' + 'b'.repeat(300000))
  stderr.write('\nERROR service\n  at run()\npassword=hunter2\n')
  const rotated = await read({ cursor: first.cursor })
  assert.equal(rotated.truncated, true)
  assert.equal(rotated.startup, first.startup)
  assert.match(rotated.startup, /^INFO init/)
  assert.ok(rotated.log.length <= 256 * 1024)
  assert.doesNotMatch(rotated.log + rotated.startup, /secret123|hunter2|discarded/)
  assert.match(rotated.log, /ERROR service\n  at run\(\)/)
  assert.equal((await read({ after: rotated.cursor })).log, '')
  stdout.write('after clearing\n')
  const cleared = await read({ after: rotated.cursor })
  assert.equal(cleared.log, 'after clearing\n')
  assert.equal(cleared.truncated, false)
  assert.match((await read()).log, /ERROR service/)
  const next = (await api('restart', { ...input, run })).jobs[0]
  assert.equal((await read()).error, 'changed')
  assert.equal((await read({ run: next.run })).log, '')
})

test('detached session follows workspace changes and releases the handle', async t => {
  const { root } = await fixture(t)
  let closed = 0
  const ctx = { sessions: { get() {} }, get: () => ({ open: async () => ({
    header: { cwd: path.dirname(root) },
    read: async from => from ? [] : [{ type: 'workspace-root/change', seq: 0, data: { cwd: root } }],
    close: () => { closed++ },
  }) }) }
  assert.equal(await workspace(ctx, 's1'), root)
  assert.equal(closed, 1)
})

test('stop can be retried after timeout and unloading stops active services', async t => {
  const { root, put } = await fixture(t)
  await put('package.json', { scripts: { dev: 'vite' } })
  const { api, handles, dispose } = harness(root)
  const scan = await api('scan')
  const id = scan.projects[0].tasks[0].id
  const input = { id, confirmed: id, workspace: scan.workspace }
  const { run } = (await api('start', input)).jobs[0]
  const handle = handles[0]
  const { terminate, waitForExit } = handle
  handle.terminate = () => {}
  handle.waitForExit = async () => false
  assert.equal((await api('stop', { id, run })).error, 'timeout')
  assert.equal((await api('status')).jobs[0].state, 'stopFailed')
  Object.assign(handle, { terminate, waitForExit })
  assert.equal((await api('stop', { id, run })).jobs[0].state, 'stopped')
  await api('start', input)
  await dispose()
  assert.equal(await handles[1].waitForExit(), true)
})

test('real npm launch in a temporary folder with a space, HTTP response and clean exit', { timeout: 20000 }, async t => {
  const { root, put } = await fixture(t)
  const win = process.platform === 'win32'
  const npm = path.join(path.dirname(process.execPath), win ? 'npm.cmd' : 'npm')
  try { await access(npm) } catch { return t.skip('npm is not installed alongside node') }
  await put('package.json', { name: 'quick-dev-test', scripts: { 'dev:local': 'node server.cjs' } })
  await put('server.cjs', "const s=require('http').createServer((req,res)=>{res.end('ok');s.close()});s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port+'/'));setTimeout(()=>process.exit(2),6000).unref()")
  const task = (await discover(root)).projects[0].tasks[0]
  const args = await launchArgs({ resolveExecutable: async name => name === 'npm' ? npm : path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe') }, task)
  const proc = spawn(args[0], args.slice(1), { cwd: root, windowsHide: true, timeout: 14000,
    env: { ...process.env, npm_config_offline: 'true', npm_config_cache: path.join(root, 'cache') } })
  let output = '', response
  for (const stream of [proc.stdout, proc.stderr]) stream.on('data', chunk => {
    output += chunk
    const url = localLinks(output)[0]
    if (url && !response) response = fetch(url, { headers: { connection: 'close' }, signal: AbortSignal.timeout(3000) }).then(res => res.text()).catch(err => err.message)
  })
  const code = await new Promise((resolve, reject) => { proc.on('error', reject); proc.on('close', resolve) })
  assert.equal(code, 0, output)
  assert.equal(await response, 'ok')
})

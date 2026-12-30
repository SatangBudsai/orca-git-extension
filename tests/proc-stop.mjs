// A program Git Control stops is stopped with all it started, and the call answers soon: node tests/proc-stop.mjs
// On Windows npm's AI tools are .cmd files that run through cmd.exe; kill() alone ended only cmd.exe,
// the real program went on holding our pipes open, and a 1 s limit lasted as long as it liked.
// Here a .cmd stand-in starts a node program that notes its process number and sleeps 10 s.
// Only processes this test started are stopped (and looked at).
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import http from 'node:http'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { promisify } from 'node:util'
const systemExe = (exe) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe)

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-stop-')))
const win = process.platform === 'win32'
let fails = 0
const ok = (c, name, extra = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} proc-stop ${name}${!c && extra ? ' :: ' + String(extra).slice(0, 600) : ''}`))
// Orca's CLI stand-in: starts a separate long-running program (as the CLI may start Orca's service),
// notes both process numbers, then hangs. Set before the worker is loaded: it reads this once.
const service = path.join(W, 'service.mjs')
fs.writeFileSync(service, `setTimeout(() => {}, 30_000)\n`)
const cli = path.join(W, 'orca-cli.mjs')
fs.writeFileSync(cli, `import fs from 'node:fs'
import { spawn } from 'node:child_process'
const s = spawn(process.execPath, [${JSON.stringify(service)}], { stdio: 'ignore' })
fs.writeFileSync(process.argv[2], s.pid + ' ' + process.pid)
setTimeout(() => {}, 10_000)
`)
const orcaCmd = path.join(W, win ? 'orca.cmd' : 'orca-cli.mjs')
if (win) fs.writeFileSync(orcaCmd, `@"${process.execPath}" "${cli}" %*\r\n`)
process.env.GIT_CONTROL_ORCA_BIN = orcaCmd
const worker = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
const hosts = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}
const until = async (f, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (f()) return true
  return f()
}
// the inner program: notes its pid, optionally floods stdout, then sleeps 10 s
const inner = path.join(W, 'inner.mjs')
fs.writeFileSync(inner, `import fs from 'node:fs'
fs.writeFileSync(process.argv[2], String(process.pid))
if (process.argv[3] === 'flood') process.stdout.write('x'.repeat(256 * 1024))
setTimeout(() => {}, 10_000)
`)
const pids = []
try {
  if (!win) console.log('SKIP proc-stop .cmd stand-ins: Windows only (npm installs the tools as the program itself elsewhere)')
  else {
    const cmd = path.join(W, 'slow-agent.cmd')
    fs.writeFileSync(cmd, `@"${process.execPath}" "${inner}" %*\r\n`)
    const pidOf = async (f) => ((await until(() => fs.existsSync(f) && fs.readFileSync(f, 'utf8'), 5000)), +fs.readFileSync(f, 'utf8'))

    // a timeout
    const pf1 = path.join(W, 'pid1')
    let t0 = Date.now()
    const r1 = await worker.runProc(cmd, [pf1], { timeout: 1000 })
    const ms1 = Date.now() - t0
    const p1 = await pidOf(pf1)
    pids.push(p1)
    console.log(`  timeout: answered in ${ms1} ms`)
    ok(ms1 < 3000, `a .cmd tool past its 1 s limit answers within 3 s (${ms1} ms)`)
    ok(/slow-agent\.cmd timed out after 1 s/.test(r1.stderr), 'with the same timeout message', r1.stderr)
    ok(await until(() => !alive(p1), 2000), `the program it started (pid ${p1}) is gone`)

    // too much output
    const pf2 = path.join(W, 'pid2')
    t0 = Date.now()
    const r2 = await worker.runProc(cmd, [pf2, 'flood'], { timeout: 20_000, maxBytes: 1000 })
    const ms2 = Date.now() - t0
    const p2 = await pidOf(pf2)
    pids.push(p2)
    console.log(`  too much output: answered in ${ms2} ms`)
    ok(r2.tooLarge && r2.stdout === '', 'too much output: said so, with no output', JSON.stringify(r2).slice(0, 200))
    ok(ms2 < 3000, `too much output: answers within 3 s (${ms2} ms)`)
    ok(await until(() => !alive(p2), 2000), `too much output: the program it started (pid ${p2}) is gone`)

    // the shared runner (git, ssh): the same
    const pf3 = path.join(W, 'pid3')
    t0 = Date.now()
    const r3 = await hosts.collect(cmd, [pf3], { timeout: 1000, what: 'slow' })
    const ms3 = Date.now() - t0
    const p3 = await pidOf(pf3)
    pids.push(p3)
    console.log(`  collect timeout: answered in ${ms3} ms`)
    ok(ms3 < 3000 && r3.killedFor === 'slow timed out after 1 s', `collect: answers within 3 s with its message (${ms3} ms)`, JSON.stringify(r3.killedFor))
    ok(await until(() => !alive(p3), 2000), `collect: the program it started (pid ${p3}) is gone`)

    // a cancel
    const pf4 = path.join(W, 'pid4')
    const ac = new AbortController()
    setTimeout(() => ac.abort(), 700)
    t0 = Date.now()
    const r4 = await hosts.collect(cmd, [pf4], { timeout: 20_000, signal: ac.signal, what: 'slow' })
    const ms4 = Date.now() - t0
    const p4 = await pidOf(pf4)
    pids.push(p4)
    ok(ms4 < 3000 && r4.killedFor === 'slow was cancelled', `collect: a cancel answers soon (${ms4} ms)`, JSON.stringify(r4.killedFor))
    ok(await until(() => !alive(p4), 2000), `collect: after a cancel the program it started (pid ${p4}) is gone`)

    // a git that writes is stopped with kill() only (tree: false): on Windows it goes on, and its output
    // pipes stay open and drained, so it (or a hook that prints) finishes its write instead of dying on EPIPE
    const printer = path.join(W, 'printer.mjs')
    const marker = path.join(W, 'printer-done')
    fs.writeFileSync(printer, `import fs from 'node:fs'
fs.writeFileSync(process.argv[2], String(process.pid))
let n = 0
const t = setInterval(() => {
  process.stdout.write('line ' + n + '\\n'); process.stderr.write('err ' + n + '\\n')
  if (++n === 20) { clearInterval(t); fs.writeFileSync(${JSON.stringify(marker)}, 'done') }
}, 200)
`)
    const writer = path.join(W, 'writer.cmd')
    fs.writeFileSync(writer, `@"${process.execPath}" "${printer}" %*\r\n`)
    const pf5 = path.join(W, 'pid5')
    t0 = Date.now()
    const r10 = await hosts.collect(writer, [pf5], { timeout: 1000, what: 'writer', tree: false })
    const ms10 = Date.now() - t0
    pids.push(await pidOf(pf5))
    ok(ms10 < 3000 && r10.killedFor === 'writer timed out after 1 s', `kill() only: answers in time (${ms10} ms)`, JSON.stringify(r10.killedFor))
    ok(await until(() => fs.existsSync(marker), 6000), 'kill() only: the program that went on still finished its work (its pipes were not closed)')

    // Orca's own CLI: only the CLI is stopped, never a service it started
    const pf6 = path.join(W, 'pid6')
    t0 = Date.now()
    const r11 = await worker.runProc(orcaCmd, [pf6], { timeout: 3000 })
    const ms11 = Date.now() - t0
    await pidOf(pf6)
    const [svc, cliPid] = fs.readFileSync(pf6, 'utf8').split(' ').map(Number)
    pids.push(cliPid)
    ok(ms11 < 5000 && /timed out after 3 s/.test(r11.stderr), `Orca's CLI past its limit: answers in time (${ms11} ms)`, r11.stderr)
    await new Promise((r) => setTimeout(r, 1000)) // a while after the CLI was stopped: the program it started must not have been stopped with it
    ok(alive(svc), `Orca's CLI: the program it started (pid ${svc}) is still running`)
    try { process.kill(svc) } catch {}

    // git waiting on a server that never answers: git and the helpers it started (git-remote-http) go
    const srv = http.createServer(() => {}).listen(0, '127.0.0.1')
    await new Promise((r) => srv.on('listening', r))
    const url = `http://127.0.0.1:${srv.address().port}/x`
    // our git processes, by the address only this test uses: Git's cmd\git.exe, the real git, git-remote-http
    // asked asynchronously: a synchronous wait here would hold back the worker's own timer and count in its time
    const ours = async () => (await promisify(execFile)(systemExe('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | ? { $_.CommandLine -like '*${url}*' } | % { $_.ProcessId }`], { encoding: 'utf8', windowsHide: true })).stdout.split(/\s+/).filter(Boolean).map(Number).filter((p) => p !== process.pid)
    t0 = Date.now()
    const gitRun = hosts.collect('git', ['ls-remote', url], { timeout: 4000, what: 'git ls-remote', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    // until git has started its helper, read before git's 4 s limit stops them
    let below = await ours()
    for (const end = t0 + 3500; below.length < 2 && Date.now() < end; below = await ours()) await new Promise((r) => setTimeout(r, 100))
    const r9 = await gitRun
    const ms9 = Date.now() - t0
    srv.close()
    pids.push(...below)
    console.log(`  git ls-remote: answered in ${ms9} ms; started ${below.length} processes below it`)
    ok(ms9 < 6000 && r9.killedFor === 'git ls-remote timed out after 4 s', `git waiting on the network answers soon after its limit (${ms9} ms)`, JSON.stringify(r9.killedFor))
    ok(below.length >= 2, 'git had started its helper (seen in the process list)', below.join())
    ok(await until(() => below.every((p) => !alive(p)), 2000), `what git started is gone (${below.join(', ')})`, below.filter(alive).join())
  }

  if (!win) {
    // Linux and macOS: stopProgram sends SIGTERM to git alone. git must take its helper (git-remote-http)
    // down with it, and a git stopped while it writes must not leave its .lock behind.
    const srv = http.createServer(() => {}).listen(0, '127.0.0.1')
    await new Promise((r) => srv.on('listening', r))
    const url = `http://127.0.0.1:${srv.address().port}/x`
    const ours = async () => (await promisify(execFile)('ps', ['-A', '-o', 'pid=,command='], { encoding: 'utf8' })).stdout.split('\n').filter((l) => l.includes(url)).map((l) => +l.trim().split(/\s+/)[0]).filter((p) => p && p !== process.pid)
    let t0 = Date.now()
    const gitRun = hosts.collect('git', ['ls-remote', url], { timeout: 4000, what: 'git ls-remote', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    // until git has started its helper, read before git's 4 s limit stops them
    let below = await ours()
    for (const end = t0 + 3500; below.length < 2 && Date.now() < end; below = await ours()) await new Promise((r) => setTimeout(r, 100))
    const r9 = await gitRun
    const ms9 = Date.now() - t0
    srv.close()
    pids.push(...below)
    console.log(`  git ls-remote: answered in ${ms9} ms; started ${below.length} processes below it`)
    ok(ms9 < 6000 && r9.killedFor === 'git ls-remote timed out after 4 s', `git waiting on the network answers soon after its limit (${ms9} ms)`, JSON.stringify(r9.killedFor))
    ok(below.length >= 2, 'git had started its helper (seen in the process list)', below.join())
    ok(await until(() => below.every((p) => !alive(p)), 2000), `what git started is gone (${below.join(', ')})`, below.filter(alive).join())

    // a commit stopped while its hook runs: no index.lock is left, so the next commit works
    const repo = path.join(W, 'repo')
    fs.mkdirSync(repo)
    const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' })
    g('init', '-q')
    g('config', 'user.name', 'T')
    g('config', 'user.email', 't@e')
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
    g('add', 'a.txt')
    const hook = path.join(repo, '.git', 'hooks', 'pre-commit')
    fs.writeFileSync(hook, `#!/bin/sh\necho $$ > '${path.join(W, 'hook-pid')}'\nsleep 10\n`, { mode: 0o755 })
    t0 = Date.now()
    const rc = await hosts.collect('git', ['commit', '-qm', 'one'], { cwd: repo, timeout: 1500, what: 'git commit', tree: false })
    const msc = Date.now() - t0
    const hookPid = +fs.readFileSync(path.join(W, 'hook-pid'), 'utf8')
    pids.push(hookPid)
    ok(/^git commit timed out/.test(rc.killedFor || ''), `a commit past its limit answers (${msc} ms)`, JSON.stringify(rc.killedFor))
    ok(await until(() => !fs.existsSync(path.join(repo, '.git', 'index.lock')), 2000), 'git took its index.lock away when stopped')
    // the hook git started is not ours to wait for, but note whether it outlives git
    console.log(`  the pre-commit hook (pid ${hookPid}) ${alive(hookPid) ? 'was still running after git stopped (it ends on its own)' : 'stopped with git'}`)
    fs.rmSync(hook)
    g('commit', '-qm', 'one')
    ok(g('log', '--format=%s').trim() === 'one', 'the next commit works')

    // the worker ends while a tool it started (in a group of its own) sleeps: the tool must go too.
    // (a) SIGTERM to the worker, and it still ends by that signal; (c) its IPC channel and stdin closed
    const sleeper = path.join(W, 'sleeper.mjs')
    fs.writeFileSync(sleeper, `import fs from 'node:fs'\nfs.writeFileSync(process.argv[2], String(process.pid))\nsetTimeout(() => {}, 20000)\n`)
    const host = path.join(W, 'worker-host.mjs')
    fs.writeFileSync(host, `import { pathToFileURL } from 'node:url'
const { frozenActivate } = await import(pathToFileURL(${JSON.stringify(path.resolve(ROOT, 'frozen-orca.mjs'))}).href)
const mod = await import(pathToFileURL(${JSON.stringify(path.resolve(ROOT, '../worker/main.mjs'))}).href)
frozenActivate(mod)({ panels: { handle() {}, post() {} }, commands: { register() {} }, events: { on() {} }, log() {}, host: { has: () => false, async call() { return {} } } })
mod.runProc(${JSON.stringify(sleeper)}, [process.argv[2]], { timeout: 30000 })
`)
    for (const how of ['SIGTERM', 'disconnect']) {
      const pf = path.join(W, 'tool-' + how)
      const w = spawn(process.execPath, [host, pf], { stdio: ['pipe', 'ignore', 'inherit', 'ipc'] })
      const ended = new Promise((r) => w.on('exit', (code, sig) => r(sig || code)))
      await until(() => fs.existsSync(pf) && fs.readFileSync(pf, 'utf8'), 10000)
      const tool = +fs.readFileSync(pf, 'utf8')
      pids.push(tool, w.pid)
      if (how === 'SIGTERM') w.kill('SIGTERM')
      else (w.stdin.end(), w.disconnect())
      await until(() => !alive(tool), 10000)
      ok(!alive(tool), `worker ended by ${how}: the tool it was running (pid ${tool}) is gone`)
      if (how === 'SIGTERM') ok((await ended) === 'SIGTERM', 'the worker still ends by SIGTERM itself', String(await ended))
      else w.kill('SIGKILL')
    }
  }

  // plain programs still work as before
  const hi = path.join(W, 'hi.mjs')
  fs.writeFileSync(hi, `process.stdin.pipe(process.stdout)`)
  const r5 = await worker.runProc(hi, [], { input: 'hello', timeout: 10_000 })
  ok(r5.code === 0 && r5.stdout === 'hello', 'a node program still answers', JSON.stringify(r5))
  const r6 = await worker.runProc('git', ['--version'], { timeout: 10_000 })
  ok(r6.code === 0 && /^git version/.test(r6.stdout), 'a plain program (git) still answers', JSON.stringify(r6))
  const r7 = await worker.runProc(hi, [], { input: 'x'.repeat(5000), timeout: 10_000, maxBytes: 100 })
  ok(r7.tooLarge, 'a node program past maxBytes is stopped', JSON.stringify(r7).slice(0, 200))
  if (win) {
    const fast = path.join(W, 'fast.cmd')
    fs.writeFileSync(fast, `@echo done\r\n`)
    const r8 = await worker.runProc(fast, [], { timeout: 10_000 })
    ok(r8.code === 0 && r8.stdout.trim() === 'done', 'a quick .cmd tool still answers', JSON.stringify(r8))
  }
} catch (x) {
  fails++
  console.log('CRASH', x.stack)
} finally {
  for (const p of pids) if (p && alive(p)) try { process.kill(p) } catch {}
  fs.rmSync(W, { recursive: true, force: true })
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)

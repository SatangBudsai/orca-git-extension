// From macOS and Linux, reads to a Windows server whose shell is cmd or PowerShell go through shells kept open there
// (each command would start PowerShell anew, about half a second); a Linux server keeps the shared connection alone,
// with no shell kept and no process more. The Windows server is a stand-in (FAKE_SSH_SHELL=standin in fake-ssh.mjs):
// there is no PowerShell here, so it answers the probe as cmd and runs the fixed line's stdin with sh after
// FAKE_SSH_LAUNCH_MS. Also: writes still log in each, the shells end with the worker on SIGTERM, SIGINT and SIGHUP
// and do not keep it running, and the time to open a repository (status, log, refs, one diff).
// Run: node tests/launch-shells.mjs   (macOS, Linux; on Windows it says SKIP: reads there go through kept shells anyway)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { frozenActivate } from './frozen-orca.mjs'

if (process.platform === 'win32') (console.log('SKIP launch shells: on Windows every server gets kept shells (ssh-shells.mjs)'), process.exit(0))
const ROOT = path.dirname(fileURLToPath(import.meta.url))
const CHILD = process.argv[2] === 'child'
const W = CHILD ? process.env.LS_DIR : fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-launch-')))
const cmds = path.join(W, CHILD ? 'child-cmds.log' : 'cmds.log')
const launches = path.join(W, CHILD ? 'child-launches.log' : 'launches.log')
const pids = path.join(W, CHILD ? 'child-pids.log' : 'pids.log')
for (const f of [cmds, launches, pids]) fs.writeFileSync(f, '')
Object.assign(process.env, {
  GIT_CONTROL_SSH: path.join(ROOT, 'fake-ssh.mjs'),
  FAKE_SSH_CMDS: cmds,
  FAKE_SSH_LAUNCHES: launches,
  FAKE_SSH_PIDS: pids,
  FAKE_SSH_HOME: W,
  GIT_CONTROL_SSH_CONFIG: path.join(W, 'no-ssh-config')
})
// as a person runs it: the shared connection on (the stand-in takes its options and ignores them), no test switch
delete process.env.GIT_CONTROL_SSH_SHELLS
delete process.env.GIT_CONTROL_SSH_NO_MUX
const hosts = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)
const alive = (pid) => {
  try {
    return process.kill(+pid, 0), true
  } catch {
    return false
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------- a worker that reads from the stand-in, then waits (or ends by itself with LS_END) ----------
if (CHILD) {
  process.env.FAKE_SSH_SHELL = 'standin'
  await Promise.all([1, 2, 3].map((i) => hosts.remote('winbox', `printf r${i}`, { again: true })))
  console.log('ready')
  if (process.env.LS_END !== '1') setInterval(() => {}, 1000) // a worker that runs on: only a signal ends it
} else {
  let fails = 0
  const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
  const children = []
  try {
    // ---------- a Linux server, from Linux or macOS: as before ----------
    delete process.env.FAKE_SSH_SHELL
    for (let i = 0; i < 8; i++) await hosts.remote('linbox', `printf l${i}`, { again: true })
    const both = await Promise.all([1, 2, 3, 4].map((i) => hosts.remote('linbox', `printf p${i}`, { again: true })))
    const lin = lines(cmds).filter((l) => l.startsWith('linbox '))
    ok(both.every((r, i) => r.out.toString() === `p${i + 1}`), 'a Linux server answers')
    ok(!lin.some((l) => l === 'linbox sh') && !lines(pids).length, 'a Linux server gets no kept shell from Linux or macOS', lin.join(' | '))
    // the probe, the login PATH, then one ssh per read, on the shared connection: not one process or round trip more
    ok(lin.length === 2 + 12, `a Linux server: one ssh per read, as before (${lin.length} for 12 reads)`, lin.join(' | '))

    // ---------- a Windows server whose shell is cmd ----------
    process.env.FAKE_SSH_SHELL = 'standin'
    const many = await Promise.all(Array.from({ length: 30 }, (_, i) => hosts.remote('winbox', `printf 'n${i}'; printf 'e${i}' >&2; exit ${i % 5}`, { again: true })))
    ok(hosts.serverKindOf('winbox')?.launch === true, 'the stand-in is taken for a Windows server with cmd', JSON.stringify(hosts.serverKindOf('winbox')))
    ok(many.every((r, i) => r.out.toString() === `n${i}` && r.err === `e${i}` && r.code === i % 5), '30 reads at once: each its own output, errors and exit code', JSON.stringify(many.slice(0, 3).map((r) => [r.out.toString(), r.err, r.code])))
    const started = lines(launches).length
    ok(started <= 6, `30 reads start PowerShell ${started} times, at most 6 (one per kept shell; 30 before)`)
    for (let i = 0; i < 10; i++) await hosts.remote('winbox', 'true', { again: true })
    ok(lines(launches).length === started, 'reads one after the other start it no more')
    ok(lines(cmds).filter((l) => l.startsWith('winbox ') && l.endsWith(' sh')).length === 0, 'no POSIX `sh` is asked of a Windows server')

    // writes, and reads with input: a login of their own, each once
    const w0 = lines(launches).length
    const wr = await hosts.remote('winbox', 'printf w', {})
    const inp = await hosts.remote('winbox', 'cat', { again: true, input: 'abc' })
    ok(wr.out.toString() === 'w' && inp.out.toString() === 'abc', 'a write and a read with input are answered')
    ok(lines(launches).length === w0 + 2, 'a write and a read with input each start PowerShell once, with a login of their own', `${lines(launches).length - w0}`)

    // ---------- the shells end with the worker, and do not keep it running ----------
    const runChild = (env) => {
      const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'child'], { env: { ...process.env, LS_DIR: W, ...env }, stdio: ['ignore', 'pipe', 'inherit'] })
      children.push(c)
      const ready = new Promise((res) => c.stdout.on('data', (d) => String(d).includes('ready') && res()))
      const exit = new Promise((res) => c.on('exit', (code, sig) => res({ code, sig })))
      return { c, ready, exit }
    }
    const shellPids = () => lines(path.join(W, 'child-pids.log')).flatMap((l) => l.split(' '))
    const gone = async (ps) => {
      for (let t = 0; t < 50 && ps.some(alive); t++) await sleep(100)
      return !ps.some(alive)
    }
    for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
      const k = runChild({})
      await k.ready
      const ps = shellPids()
      const up = ps.length > 0 && ps.every(alive)
      k.c.kill(sig)
      const end = await Promise.race([k.exit, sleep(5000).then(() => null)])
      ok(up && end && (await gone(ps)), `${sig}: the worker ends, and its kept shells with it (${ps.length / 2} shells)`, JSON.stringify({ up, end, left: ps.filter(alive) }))
    }
    const k = runChild({ LS_END: '1' })
    await k.ready
    const ps = shellPids()
    const t0 = Date.now()
    const end = await Promise.race([k.exit, sleep(5000).then(() => null)])
    ok(end?.code === 0 && (await gone(ps)), `idle kept shells do not keep the worker running (ended ${Date.now() - t0} ms after its last read, shells gone)`, JSON.stringify({ end, left: ps.filter(alive) }))

    // ---------- opening a repository: status, log, refs and one diff, PowerShell taking 500 ms to start ----------
    const gcfg = path.join(W, 'global.gitconfig')
    fs.writeFileSync(gcfg, '[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n')
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: gcfg, GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: W, GITX_NO_BROWSER: '1', FAKE_ORCA_ENVS: '[]' })
    process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(ROOT, 'fake-orca.mjs')
    const repo = path.join(W, 'code', 'proj')
    fs.mkdirSync(repo, { recursive: true })
    const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim()
    g('init', '-q')
    fs.writeFileSync(path.join(repo, 'a.txt'), '1\n')
    g('add', '.')
    g('commit', '-q', '-m', 'one')
    g('tag', 'v1')
    fs.writeFileSync(path.join(repo, 'a.txt'), '2\n')
    const handlers = {}
    const storage = new Map()
    const orca = {
      panels: { handle: (n, f) => (handlers[n] = f), post() {} },
      host: {
        has: (m) => ['storage.get', 'storage.set', 'settings.get'].includes(m),
        call: async (m, p) => {
          if (m === 'storage.get') return { value: storage.has(p.key) ? JSON.parse(storage.get(p.key)) : null }
          if (m === 'storage.set') return storage.set(p.key, JSON.stringify(p.value)), { ok: true }
          if (m === 'settings.get') return { settings: {} }
          return {}
        }
      },
      commands: { register() {} },
      events: { on() {} },
      log() {}
    }
    frozenActivate(await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href))(orca)
    process.env.FAKE_SSH_LAUNCH_MS = '500'
    const open = async (dest) => {
      const f = repo.replace(/\\/g, '/')
      const R = `ssh://${dest}${f.startsWith('/') ? '' : '/'}${f}`
      const l0 = lines(launches).length
      const t = Date.now()
      const r = await Promise.all([handlers.git({ op: 'status', repo: R }), handlers.git({ op: 'log', repo: R, args: { limit: 50 } }), handlers.git({ op: 'refs', repo: R })])
      const d = await handlers.git({ op: 'diff', repo: R, args: { file: 'a.txt' } })
      return { ms: Date.now() - t, starts: lines(launches).length - l0, r, d }
    }
    // a server opened for the first time (its kind still to learn), then once more (shells kept from before)
    const first = await open('winbox2')
    const again = await open('winbox2')
    ok(JSON.stringify(first.r[0]).includes('a.txt') && JSON.stringify(first.r[2]).includes('v1') && String(first.d).includes('+2'), 'status, log, refs and the diff are right', JSON.stringify(first).slice(0, 400))
    console.log(`MEASURE open (status, log, refs, one diff), launcher 500 ms: first ${first.ms} ms, ${first.starts} launcher starts; again ${again.ms} ms, ${again.starts} starts`)
    ok(again.starts === 0, `a repository opened again starts PowerShell no more (${again.starts})`)
  } catch (e) {
    fails++
    console.log('FAIL', e.stack)
  } finally {
    for (const c of children) c.kill('SIGKILL')
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED')
  process.exit(fails ? 1 : 0)
}

// The shells kept open on a server (inShell in worker/hosts.mjs) against a real sshd, not the stand-in of
// ssh-shells.mjs. Runs on GitHub only (CI set): a throwaway sshd on 127.0.0.1 at a free high port, its keys,
// config and log in a temporary folder, the client's HOME there too, ssh given through a wrapper with -F.
// The real ~/.ssh is never read or written. Elsewhere, or with no sshd, it says SKIP.
//   Linux: OpenSSH's sshd as the runner's own user. Windows: the system's ssh.exe against the system's sshd.exe.
// Run: node tests/ssh-real.mjs
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

const WIN = process.platform === 'win32'
const skip = (why) => (console.log(`SKIP real sshd: ${why}`), process.exit(0))
if (!process.env.CI) skip('runs on GitHub only (CI is not set)')
if (process.platform !== 'linux' && !WIN) skip(`not set up for ${process.platform}`)

const SYS = WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH') : ''
const SSHD = WIN ? path.join(SYS, 'sshd.exe') : ['/usr/sbin/sshd', '/usr/bin/sshd'].find((p) => fs.existsSync(p))
const SSH = WIN ? path.join(SYS, 'ssh.exe') : '/usr/bin/ssh'
const KEYGEN = WIN ? path.join(SYS, 'ssh-keygen.exe') : '/usr/bin/ssh-keygen'
for (const p of [SSHD, SSH, KEYGEN]) if (!p || !fs.existsSync(p)) skip(`no ${p || 'sshd'} on this machine`)

const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-sshd-')))
const fwd = (p) => p.replace(/\\/g, '/')
const run = (bin, args) => {
  const r = spawnSync(bin, args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${path.basename(bin)} ${args.join(' ')}: ${r.status} ${r.stderr || r.error?.message}`)
  return r.stdout
}
// a key only this user may read (Windows OpenSSH refuses one that others can read)
const lockDown = (f) => WIN && run('icacls', [f, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`, '/grant:r', 'SYSTEM:F', '/grant:r', '*S-1-5-32-544:F'])
for (const k of ['host', 'client']) {
  run(KEYGEN, ['-q', '-t', 'ed25519', '-N', '', '-C', k, '-f', path.join(W, k)])
  lockDown(path.join(W, k))
}
fs.copyFileSync(path.join(W, 'client.pub'), path.join(W, 'authorized_keys'))
lockDown(path.join(W, 'authorized_keys'))

const port = await new Promise((resolve) => {
  const srv = net.createServer().listen(0, '127.0.0.1', () => {
    const p = srv.address().port
    srv.close(() => resolve(p))
  })
})
const user = os.userInfo().username
const pidFile = path.join(W, 'sshd.pid')
fs.writeFileSync(
  path.join(W, 'sshd_config'),
  [
    `Port ${port}`,
    'ListenAddress 127.0.0.1',
    `HostKey ${fwd(path.join(W, 'host'))}`,
    `AuthorizedKeysFile ${fwd(path.join(W, 'authorized_keys'))}`,
    `PidFile ${fwd(pidFile)}`,
    'PubkeyAuthentication yes',
    'PasswordAuthentication no',
    'KbdInteractiveAuthentication no',
    'StrictModes no',
    'LogLevel VERBOSE',
    'MaxSessions 10',
    ...(WIN ? [] : ['UsePAM no']),
    ''
  ].join('\n')
)
const sshdArgs = ['-D', '-e', '-f', path.join(W, 'sshd_config')]
const check = spawnSync(SSHD, ['-t', ...sshdArgs.slice(2, 4)], { encoding: 'utf8' })
if (check.status !== 0) skip(`sshd -t refused the config: ${check.stderr}`)
// its log on stderr (-e): a log file is locked while sshd runs, on Windows
const daemon = spawn(SSHD, sshdArgs, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
let sshdLog = ''
daemon.stderr.on('data', (d) => (sshdLog += d))
const daemonEnd = new Promise((r) => daemon.once('exit', r))

// the client: its own config, known hosts and key, and a HOME of its own
const home = path.join(W, 'home')
fs.mkdirSync(home)
const cfg = path.join(W, 'ssh_config')
fs.writeFileSync(
  cfg,
  [
    'Host box',
    '  HostName 127.0.0.1',
    `  Port ${port}`,
    `  User ${user}`,
    `  IdentityFile ${fwd(path.join(W, 'client'))}`,
    '  IdentitiesOnly yes',
    `  UserKnownHostsFile ${fwd(path.join(W, 'known_hosts'))}`,
    '  GlobalKnownHostsFile none',
    '  StrictHostKeyChecking accept-new',
    ''
  ].join('\n')
)
let wrapper
if (WIN) {
  // a .cmd cannot carry the quotes a command has: the wrapper is a Node one, as the stand-in in ssh-shells.mjs
  wrapper = path.join(W, 'ssh.mjs')
  fs.writeFileSync(
    wrapper,
    `import { spawn } from 'node:child_process'
const c = spawn(${JSON.stringify(SSH)}, ['-F', ${JSON.stringify(cfg)}, ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true })
c.on('exit', (code) => process.exit(code ?? 255))
`
  )
} else {
  wrapper = path.join(W, 'ssh')
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec ${SSH} -F '${cfg}' "$@"\n`, { mode: 0o755 })
}
process.env.HOME = home
if (WIN) process.env.USERPROFILE = home
process.env.GIT_CONTROL_SSH = wrapper
process.env.GIT_CONTROL_SSH_SHELLS = '1'
process.env.GIT_CONTROL_SSH_NO_MUX = '1' // no shared connection (as on Windows): every read goes through the shells
const hostsUrl = new URL('../worker/hosts.mjs', import.meta.url).href
const { remote } = await import(hostsUrl)

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const text = (r) => r.out?.toString('utf8') ?? ''
const read = (cmd, opts) => remote('box', cmd, { again: true, timeout: 60_000, ...opts })
const logins = () => sshdLog.split('\n').filter((l) => /Accepted publickey/.test(l)).length
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// processes: [pid, parent pid, command line]
function processes() {
  if (WIN) {
    const out = run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.CommandLine)" }'])
    return out.split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')).map(([a, b, c]) => [+a, +b, c || ''])
  }
  return run('ps', ['-eo', 'pid=,ppid=,args=']).split('\n').filter(Boolean).map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map((m) => [+m[1], +m[2], m[3]])
}
// what sshd started for each connection (sshd-session, or sshd itself before 9.8), and what those started
const sessions = () => processes().filter(([, ppid]) => ppid === daemon.pid)
const below = (roots) => {
  const all = processes()
  const out = new Set(roots)
  for (let grew = true; grew; ) {
    grew = false
    for (const [pid, ppid] of all) if (out.has(ppid) && !out.has(pid)) out.add(pid), (grew = true)
  }
  return [...out]
}
const ourClients = () => processes().filter(([, , cmd]) => cmd.includes(cfg) || cmd.includes(fwd(cfg)))
const killTree = (pid) => (WIN ? spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']) : spawnSync('kill', ['-9', ...below([pid]).map(String)]))

try {
  // sshd listening
  for (let t = Date.now(); Date.now() - t < 15_000 && !(await new Promise((r) => net.connect(port, '127.0.0.1').once('connect', function () { this.destroy(), r(true) }).once('error', () => r(false)))); ) await sleep(200)
  console.log(`sshd ${SSHD} on 127.0.0.1:${port}, ssh ${SSH}`)

  const first = await read('printf hello').catch((e) => e)
  ok(text(first) === 'hello' && first.code === 0, 'a read through a real sshd answers', first.message || JSON.stringify([first.code, text(first), first.err]))
  if (first.message || first.code !== 0) {
    console.log(sshdLog.slice(-4000))
    throw new Error('no read came through: the rest would say nothing new')
  }

  const before = logins()
  const many = await Promise.all(Array.from({ length: 60 }, (_, i) => read(`printf 'n${i}'; printf 'e${i}' >&2; exit ${i % 5}`)))
  ok(many.every((r, i) => text(r) === `n${i}` && r.err === `e${i}` && r.code === i % 5), '60 reads at once: each gets its own output, errors and exit code', JSON.stringify(many.filter((r, i) => !(text(r) === `n${i}` && r.err === `e${i}` && r.code === i % 5)).slice(0, 3).map((r) => [r.code, text(r), r.err, r.killedFor])))
  const used = logins() - before
  ok(used <= 6, `60 reads at once take at most 6 more logins (sshd logged ${used}, ${logins()} in all)`)
  const before2 = logins()
  for (let i = 0; i < 10; i++) await read('true')
  ok(logins() === before2, 'ten reads one after the other log in no more', `${logins() - before2} more`)

  // bytes 0 to 255, as they are
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
  const bin = await read(`printf '${[...all].map((b) => '\\' + b.toString(8).padStart(3, '0')).join('')}'`)
  ok(bin.out.equals(all), 'bytes 0 to 255 come through as they are', bin.out.toString('hex'))

  // 20 MB
  const t0 = Date.now()
  const big = await read('head -c 20971520 /dev/zero; printf done >&2; exit 3', { maxBytes: 64 * 1024 * 1024 })
  ok(big.out.length === 20971520 && big.out.every((b) => b === 0) && big.err === 'done' && big.code === 3, `20 MB comes whole (${Date.now() - t0} ms)`, `${big.out.length} ${big.code} ${big.err} ${big.killedFor}`)

  // sshd's session processes killed under idle shells (the line dropped): the next read answers
  await Promise.all([1, 2, 3].map(() => read('sleep 0.3')))
  const live = sessions()
  ok(live.length >= 1, `idle shells have session processes on the server (${live.length})`, JSON.stringify(processes().filter(([, , c]) => /sshd/.test(c))))
  for (const [pid] of live) killTree(pid)
  await sleep(500)
  const t1 = Date.now()
  const back = await read('printf back').catch((e) => e)
  ok(text(back) === 'back' && back.code === 0, `after sshd's session processes were killed, a read answers (${Date.now() - t1} ms)`, back.message || JSON.stringify([back.code, text(back), back.err]))
  ok(text(await read('printf on')) === 'on', 'and the next one too')

  // nothing left after the worker ends: no ssh here, no session there
  for (const how of ['exit', 'kill']) {
    const code = `const { remote } = await import(${JSON.stringify(hostsUrl)})
      await Promise.all([1, 2, 3].map(() => remote('box', 'sleep 0.2', { again: true })))
      remote('box', 'sleep 6', { again: true }) // busy when it ends; after a SIGKILL nothing stops its ssh before it is done
      process.stdout.write('ready\\n')
      ${how === 'exit' ? "process.stdin.on('data', () => process.exit(0))" : 'setInterval(() => {}, 1000)'}`
    const kids = sessions().map(([p]) => p) // this test's own shells stay open
    const mine = ourClients().map(([p]) => p)
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: process.env, stdio: ['pipe', 'pipe', 'inherit'] })
    await new Promise((r) => child.stdout.once('data', r))
    // the server may list a new session a moment after its shell answered (Windows)
    let opened = 0
    for (const end = Date.now() + 4000; Date.now() < end && (opened = sessions().filter(([p]) => !kids.includes(p)).length) < 3; ) await sleep(300)
    if (how === 'kill') child.kill('SIGKILL')
    else child.stdin.write('end\n')
    await new Promise((r) => child.once('exit', r))
    let left
    for (const end = Date.now() + 15_000; Date.now() < end; await sleep(300)) {
      left = { clients: ourClients().filter(([p]) => !mine.includes(p)).length, sessions: sessions().filter(([p]) => !kids.includes(p)).length }
      if (!left.clients && !left.sessions) break
    }
    ok(opened >= 3 && !left.clients && !left.sessions, `the worker ${how === 'exit' ? 'ends' : 'is killed'} with ${opened} shells open, one busy: no ssh left here, no session on the server`, JSON.stringify(left))
  }
} catch (e) {
  fails++
  console.log('FAIL', e.message)
} finally {
  if (WIN) spawnSync('taskkill', ['/pid', String(daemon.pid), '/T', '/F'])
  else daemon.kill()
  await Promise.race([daemonEnd, sleep(3000)])
  if (fails) console.log('--- sshd log (end) ---\n' + sshdLog.slice(-3000))
  fs.rmSync(W, { recursive: true, force: true, maxRetries: 5 })
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)

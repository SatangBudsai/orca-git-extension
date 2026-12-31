// Git Control on a Windows server (issue #68), end to end through the worker: open, status, log, the diff of a
// binary and of a large file, an image's bytes, stage, commit, branch, stash and the repository search, against a
// throwaway repository whose name tries to break out in cmd, PowerShell and sh.
//
//   node tests/windows-server.mjs <cmd|powershell|bash>
//     Windows only. The server is this machine through the ssh stand-in (fake-ssh.mjs), with that DefaultShell:
//     no SSH server, nothing installed.
//   node tests/windows-server.mjs <cmd|powershell|bash> --real
//     On GitHub only (CI set): a throwaway sshd on 127.0.0.1 with keys made here, as in ssh-real.mjs. The workflow
//     sets the system's OpenSSH DefaultShell before each run; this file never changes it.
// Elsewhere it says SKIP.
import { frozenActivate } from './frozen-orca.mjs'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SHELL = process.argv[2]
const REAL = process.argv.includes('--real')
const skip = (why) => (console.log(`SKIP windows server (${SHELL}): ${why}`), process.exit(0))
if (!['cmd', 'powershell', 'bash'].includes(SHELL)) (console.log('usage: node windows-server.mjs <cmd|powershell|bash> [--real]'), process.exit(2))
if (process.platform !== 'win32') skip('a Windows server is this machine, and this machine is not Windows')
if (REAL && !process.env.CI) skip('--real runs on GitHub only (CI is not set): it starts an SSH server')

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-winsrv-')))
const fwd = (p) => p.replace(/\\/g, '/')
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, '[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n')
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_CEILING_DIRECTORIES = W
process.env.GIT_CONTROL_ORCA_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = process.env.GIT_CONTROL_ORCA_BIN
process.env.GITX_NO_BROWSER = '1'
process.env.FAKE_ORCA_ENVS = '[]'
process.env.GIT_CONTROL_SSH_CONFIG = path.join(W, 'no-ssh-config')

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} [${SHELL}] ${n}${!c && x ? ' :: ' + x : ''}`))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------- the server ----------
let daemon = null
let sshdLog = ''
if (REAL) {
  const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH')
  const [SSHD, SSH, KEYGEN] = ['sshd.exe', 'ssh.exe', 'ssh-keygen.exe'].map((x) => path.join(SYS, x))
  for (const p of [SSHD, SSH, KEYGEN]) if (!fs.existsSync(p)) skip(`no ${p}`)
  const run = (bin, args) => {
    const r = spawnSync(bin, args, { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`${path.basename(bin)} ${args.join(' ')}: ${r.status} ${r.stderr || r.error?.message}`)
  }
  const lockDown = (f) => run('icacls', [f, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`, '/grant:r', 'SYSTEM:F', '/grant:r', '*S-1-5-32-544:F'])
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
  const conf = path.join(W, 'sshd_config')
  fs.writeFileSync(conf, [`Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey ${fwd(path.join(W, 'host'))}`, `AuthorizedKeysFile ${fwd(path.join(W, 'authorized_keys'))}`, `PidFile ${fwd(path.join(W, 'sshd.pid'))}`, 'PubkeyAuthentication yes', 'PasswordAuthentication no', 'StrictModes no', 'LogLevel VERBOSE', 'MaxSessions 10', ''].join('\n'))
  daemon = spawn(SSHD, ['-D', '-e', '-f', conf], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  daemon.stderr.on('data', (d) => (sshdLog += d))
  const cfg = path.join(W, 'ssh_config')
  fs.writeFileSync(cfg, ['Host box', '  HostName 127.0.0.1', `  Port ${port}`, `  User ${os.userInfo().username}`, `  IdentityFile ${fwd(path.join(W, 'client'))}`, '  IdentitiesOnly yes', `  UserKnownHostsFile ${fwd(path.join(W, 'known_hosts'))}`, '  GlobalKnownHostsFile none', '  StrictHostKeyChecking accept-new', ''].join('\n'))
  const wrapper = path.join(W, 'ssh.mjs')
  fs.writeFileSync(wrapper, `import { spawn } from 'node:child_process'\nconst c = spawn(${JSON.stringify(SSH)}, ['-F', ${JSON.stringify(cfg)}, ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true })\nc.on('exit', (code) => process.exit(code ?? 255))\n`)
  process.env.GIT_CONTROL_SSH = wrapper
  for (let t = Date.now(); Date.now() - t < 15_000 && !(await new Promise((r) => net.connect(port, '127.0.0.1').once('connect', function () { this.destroy(), r(true) }).once('error', () => r(false)))); ) await sleep(200)
} else {
  process.env.GIT_CONTROL_SSH = path.join(ROOT, 'fake-ssh.mjs')
  if (SHELL !== 'bash') process.env.FAKE_SSH_SHELL = SHELL // bash: the stand-in's own Git sh, as Git Bash for DefaultShell
}
process.env.HOME = path.join(W, 'home')
process.env.USERPROFILE = process.env.HOME
process.env.FAKE_SSH_HOME = process.env.HOME
fs.mkdirSync(process.env.HOME)
// PowerShell finds its module cache from the profile folder, which this made-up USERPROFILE is not: kept in W, not in
// the current folder
process.env.PSModuleAnalysisCachePath = path.join(W, 'ps-module-cache')
// half of the reads go through shells kept open on the server (as on any Windows desktop) and half log in each, by
// turns below
process.env.GIT_CONTROL_SSH_NO_MUX = '1'

// ---------- the repository, on the "server" ----------
const NAME = "proj ใหม่ 中文 it's $HOME %OS% & ^! $(touch pwned) `touch pwned`" // no " | < > * ? : Windows refuses those in names
const repo = path.join(W, 'code', NAME)
fs.mkdirSync(repo, { recursive: true })
const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
g('init', '-q')
g('symbolic-ref', 'HEAD', 'refs/heads/main')
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) & 255))])
fs.writeFileSync(path.join(repo, 'pic.png'), png)
fs.writeFileSync(path.join(repo, 'big.txt'), Array.from({ length: 60_000 }, (_, i) => `line ${i} ${'x'.repeat(40)}`).join('\n') + '\n') // 3 MB
fs.writeFileSync(path.join(repo, 'a.txt'), '1\n')
g('add', '.')
g('commit', '-q', '-m', 'one')
fs.writeFileSync(path.join(repo, 'pic.png'), Buffer.concat([png, Buffer.from([0, 13, 10, 26, 255])]))
fs.writeFileSync(path.join(repo, 'big.txt'), 'changed first line\n' + fs.readFileSync(path.join(repo, 'big.txt'), 'utf8'))
const FILE = "new 'q' & %PATH% $x ใหม่.txt"
fs.writeFileSync(path.join(repo, FILE), 'hello\n')

// ---------- the worker ----------
const storage = new Map()
const handlers = {}
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  host: {
    has: (m) => ['workspace.list', 'storage.get', 'storage.set', 'settings.get'].includes(m),
    call: async (m, p) => {
      if (m === 'storage.get') return { value: storage.has(p.key) ? JSON.parse(storage.get(p.key)) : null }
      if (m === 'storage.set') return storage.set(p.key, JSON.stringify(p.value)), { ok: true }
      // a paired Orca server on Windows names its workspace with backslashes
      if (m === 'workspace.list') return { workspaces: [{ id: 'ws-win', kind: 'worktree', name: 'win', path: repo, branch: 'main', hostId: 'ssh:box' }], truncated: false }
      if (m === 'settings.get') return { settings: {} }
      return {}
    }
  },
  commands: { register() {} },
  events: { on() {} },
  log() {}
}
const worker = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
const hosts = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
frozenActivate(worker)(orca)
const R = `ssh://box/${fwd(repo)}`
let turn = 0
const op = (o, args = {}) => {
  process.env.GIT_CONTROL_SSH_SHELLS = turn++ % 2 ? '1' : '0'
  return handlers.git({ op: o, repo: R, args })
}
const tryOp = (o, args) => op(o, args).then((x) => x, (e) => ({ ERR: e.message }))

try {
  const t0 = Date.now()
  const st = await tryOp('status')
  const kind = hosts.serverKindOf?.('box') // none on a worker without it: the rest still runs and says what fails
  ok(kind && kind.windows && kind.shell === (SHELL === 'bash' ? 'sh' : SHELL) && kind.launch === (SHELL !== 'bash'), `the server is taken for Windows with ${SHELL} (${Date.now() - t0} ms to open)`, JSON.stringify(kind))
  const names = (st.files || st.changes || []).map((f) => f.path || f.file || f.name)
  ok(!st.ERR && JSON.stringify(st).includes('pic.png') && JSON.stringify(st).includes('big.txt') && JSON.stringify(st).includes('ใหม่.txt'), 'status lists the binary, the large and the new file', st.ERR || JSON.stringify(st).slice(0, 400))

  const { workspaces } = await handlers['repo.resolve']({})
  ok(workspaces.some((w) => w.path === R), "a Windows workspace (D:\\… with backslashes) is named by its locator, with no '/' before the drive in git's eyes", JSON.stringify(workspaces.map((w) => w.path)))

  const lg = await tryOp('log', { limit: 5 })
  ok(!lg.ERR && JSON.stringify(lg).includes('one'), 'log', lg.ERR)

  const bin = await tryOp('diff', { file: 'pic.png' })
  ok(typeof bin === 'string' && /Binary files/.test(bin), 'the diff of a binary file', JSON.stringify(bin).slice(0, 200))
  const img = await tryOp('fileImage', { ref: 'HEAD', file: 'pic.png' })
  ok(img.src && Buffer.from(img.src.split(',')[1], 'base64').equals(png), "an image's bytes from git come whole (binary stdout)", img.ERR)
  const imgWork = await tryOp('fileImage', { file: 'pic.png' })
  ok(imgWork.src && Buffer.from(imgWork.src.split(',')[1], 'base64').equals(Buffer.concat([png, Buffer.from([0, 13, 10, 26, 255])])), 'and from the working tree, with CR LF, ^Z and 0xFF in it', imgWork.ERR)
  const big = await tryOp('diff', { file: 'big.txt' })
  ok(typeof big === 'string' && big.includes('+changed first line'), `the diff of a 3 MB file (${typeof big === 'string' ? big.length : 0} characters)`, JSON.stringify(big).slice(0, 200))

  await op('stage', { files: [FILE, 'a.txt'] }).catch((e) => ok(false, 'stage', e.message))
  const staged = await tryOp('diff', { file: FILE, staged: true })
  ok(typeof staged === 'string' && staged.includes('+hello'), 'stage a file whose name has quotes, &, %, $ and Thai', JSON.stringify(staged).slice(0, 200))
  const MSG = `it's "quoted" $HOME %OS% & \`x\` ใหม่ 中文`
  const c = await tryOp('commit', { message: MSG })
  ok(!c.ERR && g('log', '-1', '--format=%s') === MSG, 'commit, the message byte for byte', c.ERR || g('log', '-1', '--format=%s'))

  const BR = 'feat/$(touch${IFS}pwned)&%OS%;ใหม่' // git refuses spaces in a branch name
  const b = await tryOp('branchCreate', { name: BR })
  ok(!b.ERR && g('branch', '--list', BR).includes('ใหม่'), 'a branch whose name tries a command', b.ERR)
  const refs = await tryOp('refs')
  ok(JSON.stringify(refs).includes(BR), 'and it is listed', refs.ERR)

  fs.writeFileSync(path.join(repo, 'a.txt'), 'stash me\n')
  const s = await tryOp('stashSave', { message: 'on & %OS% $x' })
  const sl = await tryOp('stashList')
  ok(!s.ERR && JSON.stringify(sl).includes('on & %OS% $x') && fs.readFileSync(path.join(repo, 'a.txt'), 'utf8') === '1\n', 'stash', s.ERR || JSON.stringify(sl))

  // the repository search: Git Control's own server, its folders under the home
  const found = await handlers['servers.add']({ dest: 'box', roots: [fwd(path.join(W, 'code'))] }).then((x) => x, (e) => ({ ERR: e.message }))
  const listed = await handlers['servers.repos']({})
  const paths = (listed.repos || []).map((r) => r.path)
  ok(found.repoCount === 1 && paths.some((p) => hosts.parseLocator(p).path.toLowerCase().endsWith(fwd(repo).slice(2).toLowerCase())), 'the repository search finds it', found.ERR || JSON.stringify(paths))

  // shells kept open there, many reads at once: each gets its own answer (sshd's pipes, read and written at once)
  process.env.GIT_CONTROL_SSH_SHELLS = '1'
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) => hosts.remote('box', `printf 'n${i}'; printf 'e${i}' >&2; exit ${i % 5}`, { again: true, timeout: 60_000 })))
  const bad = many.filter((r, i) => !(r.out.toString() === `n${i}` && r.err === `e${i}` && r.code === i % 5))
  ok(!bad.length, '30 reads at once through kept shells: each its own output, errors and exit code', JSON.stringify(bad.slice(0, 3).map((r) => [r.code, r.out.toString(), r.err, r.killedFor])))
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
  const raw = await hosts.remote('box', `printf '${[...all].map((x) => '\\' + x.toString(8).padStart(3, '0')).join('')}'`, { again: true })
  ok(raw.out.equals(all), 'bytes 0 to 255 through a kept shell', raw.out.toString('hex'))

  // a command of more than 100 KB, through a login of its own and through a kept shell (cmd and PowerShell: on stdin.
  // Git Bash as DefaultShell gets it on ssh's command line, as a Linux server does: Windows' 32 KB limit, as before)
  if (SHELL !== 'bash') for (const kept of ['0', '1']) {
    const long = 'x'.repeat(50_000) + 'ใหม่中文'.repeat(4000)
    process.env.GIT_CONTROL_SSH_SHELLS = kept
    const r = await hosts.remote('box', `printf %s ${hosts.shq(long)} | wc -c`, { again: true, timeout: 60_000 })
    ok(r.out.toString().trim() === String(Buffer.byteLength(long)), `a command of ${Buffer.byteLength(long)} bytes arrives whole (${kept === '1' ? 'kept shell' : 'login of its own'})`, r.out.toString() + r.err + (r.killedFor || ''))
  }

  const pwned = [W, repo, process.env.HOME, process.cwd()].filter((d) => fs.existsSync(path.join(d, 'pwned')))
  ok(!pwned.length, 'nothing in a name, branch or message ran as a command', pwned.join(', '))
} catch (e) {
  fails++
  console.log('FAIL', e.stack)
} finally {
  if (daemon) {
    spawnSync('taskkill', ['/pid', String(daemon.pid), '/T', '/F'])
    if (fails) console.log('--- sshd log (end) ---\n' + sshdLog.slice(-3000))
  }
  await sleep(300)
  fs.rmSync(W, { recursive: true, force: true, maxRetries: 5 })
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)

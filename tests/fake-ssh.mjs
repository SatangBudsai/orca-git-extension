// A stand-in for ssh in tests, on Windows, macOS and Linux (the worker runs a .mjs stand-in with Node):
//   ssh -G <name>                  where a name goes (office-alias is the ~/.ssh/config alias of 127.0.0.9)
//   ssh [options] <dest> <command> runs <command> with a POSIX shell, as if logged in on <dest>
// It logs each destination to FAKE_SSH_LOG, uses FAKE_SSH_HOME as the server's home (its .gitconfig, when
// it has one, replaces the desktop's GIT_CONFIG_GLOBAL for the command), and refuses
// "down-host". The shell is FAKE_LOGIN_SHELL, else sh (on Windows the one that comes with Git); on Windows
// FAKE_SSH_SHELL=cmd or powershell makes it a Windows server with that DefaultShell.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawn, spawnSync, execFileSync } from 'node:child_process'

const argv = process.argv.slice(2)
// OpenSSH on Windows exits 255 without a word when it has no ProgramData (its system config) or, in some
// builds, no USERPROFILE (issue #14); the stand-in does the same, and wants HOME elsewhere
if ((process.platform === 'win32' ? ['ProgramData', 'USERPROFILE'] : ['HOME']).some((k) => !process.env[k])) process.exit(255)
if (argv[0] === '-G') {
  const name = argv[1]
  const custom = process.env.FAKE_SSH_G ? JSON.parse(process.env.FAKE_SSH_G)[name] : null // per-test answers
  const out = custom || { 'office-alias': 'hostname 127.0.0.9\nport 22\nuser frank\n', 'wrong-port': 'hostname 127.0.0.9\nport 2222\nuser frank\n' }[name] || `hostname ${name}\nport 22\nuser me\n`
  process.stdout.write(out)
  process.exit(0)
}
let i = 0
while (i < argv.length) {
  if (argv[i] === '-o') i += 2
  else if (argv[i] === '--') i += 1
  else if (argv[i].startsWith('-')) i += 1
  else break
}
const dest = argv[i]
const command = argv.slice(i + 1).join(' ')
if (process.env.FAKE_SSH_LOG) fs.appendFileSync(process.env.FAKE_SSH_LOG, dest + '\n')
// FAKE_SSH_CMDS: each command line too, after its destination
if (process.env.FAKE_SSH_CMDS) fs.appendFileSync(process.env.FAKE_SSH_CMDS, `${dest} ${command}\n`)
// a server whose key this computer does not know yet, and one whose key changed (as OpenSSH says it in BatchMode)
if (dest === 'newkey-host') {
  process.stderr.write('No ED25519 host key is known for newkey-host and you have requested strict checking.\r\nHost key verification failed.\r\n')
  process.exit(255)
}
// an alias whose server listens on another port: known_hosts has it as [build.example.com]:2222
if (dest === 'changed-alias') {
  process.stderr.write('@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\r\nHost key for [build.example.com]:2222 has changed and you have requested strict checking.\r\nHost key verification failed.\r\n')
  process.exit(255)
}
if (dest === 'changedkey-host') {
  process.stderr.write('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\r\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\nIT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!\r\nHost key for changedkey-host has changed and you have requested strict checking.\r\nHost key verification failed.\r\n')
  process.exit(255)
}
// a server that is off behind a firewall: no answer until ssh gives up (FAKE_SSH_HANG_MS, else 60 s)
if (dest === 'hang-host') {
  await new Promise((r) => setTimeout(r, +process.env.FAKE_SSH_HANG_MS || 60_000))
  process.stderr.write('ssh: connect to host hang-host port 22: Connection timed out\n')
  process.exit(255)
}
if (dest === 'down-host') {
  process.stderr.write('ssh: connect to host down-host port 22: Connection refused\n')
  process.exit(255)
}
// FAKE_SSH_DROP names a file { match, when, times }: the next `times` commands whose line matches `match` (a
// regex) lose the connection, before they start ("before": nothing runs there, as with a dead shared connection
// after sleep) or after they ran ("after": the command did its work there, its answer never came). ssh then exits
// 255 as OpenSSH does. Each drop is noted in FAKE_SSH_DROP + '.log'.
if (process.env.FAKE_SSH_DROP && fs.existsSync(process.env.FAKE_SSH_DROP)) {
  const d = JSON.parse(fs.readFileSync(process.env.FAKE_SSH_DROP, 'utf8'))
  // `once`: each distinct command line drops once, for commands sent at the same time (a marker file made with
  // wx, never a count rewritten by several stand-ins at once)
  const first = () => {
    try {
      fs.writeFileSync(`${process.env.FAKE_SSH_DROP}.${createHash('sha1').update(command).digest('hex')}`, '', { flag: 'wx' })
      return true
    } catch {
      return false
    }
  }
  if (new RegExp(d.match).test(command) && (d.once ? first() : d.times > 0)) {
    if (!d.once) d.times--
    // written whole, then put in place: another stand-in reading it meanwhile sees the old or the new count, never
    // an empty file (writeFileSync empties it first; a reader then crashed on JSON.parse, remote-ops run 52943481467)
    if (!d.once) {
      const tmp = `${process.env.FAKE_SSH_DROP}.${process.pid}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(d))
      for (let i = 0; ; i++) {
        try {
          fs.renameSync(tmp, process.env.FAKE_SSH_DROP)
          break
        } catch (e) {
          if (i > 50 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e // Windows: a reader has it open for a moment
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
        }
      }
    }
    fs.appendFileSync(process.env.FAKE_SSH_DROP + '.log', `${d.when} ${command}\n`)
    if (d.when === 'after') spawnSync(posixShell(), ['-c', command], { stdio: ['inherit', 'ignore', 'ignore'], env: { ...process.env, HOME: process.env.FAKE_SSH_HOME || process.env.HOME } })
    process.stderr.write(d.when === 'after' ? `Connection to ${dest} closed by remote host.\n` : 'mux_client_request_session: read from master failed: Broken pipe\n')
    process.exit(255)
  }
}
// FAKE_SSH_HOMES ({ dest: home }): each server its own home; any other one refuses the key
const homes = process.env.FAKE_SSH_HOMES ? JSON.parse(process.env.FAKE_SSH_HOMES) : null
if (homes && !homes[dest]) {
  process.stderr.write(`${dest}: Permission denied (publickey).\n`)
  process.exit(255)
}
function posixShell() {
  if (process.env.FAKE_LOGIN_SHELL) return process.env.FAKE_LOGIN_SHELL
  if (process.platform !== 'win32') return 'sh'
  // Git for Windows: <git>\mingw64\libexec\git-core → <git>\bin\sh.exe (or usr\bin\sh.exe)
  const exec = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
  const root = path.resolve(exec, '..', '..', '..')
  for (const p of [path.join(root, 'bin', 'sh.exe'), path.join(root, 'usr', 'bin', 'sh.exe')]) if (fs.existsSync(p)) return p
  return 'sh'
}
const home = (homes && homes[dest]) || process.env.FAKE_SSH_HOME || process.env.HOME
const env = { ...process.env, HOME: home }
// a real server does not see the desktop's Git settings: a server home with a .gitconfig has its own
if (fs.existsSync(path.join(home, '.gitconfig'))) delete env.GIT_CONFIG_GLOBAL
// FAKE_SSH_LOGIN_MS: each login takes this long (a server far away)
if (process.env.FAKE_SSH_LOGIN_MS) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_SSH_LOGIN_MS))
// FAKE_SSH_SHELL=standin, on any system: a Windows server whose DefaultShell is cmd, for macOS and Linux, which have no
// PowerShell. The probe gets cmd's answer; the fixed line (LAUNCH_LINE) waits FAKE_SSH_LAUNCH_MS (PowerShell starting,
// about 500 ms) and then does what its launcher does: sh reads the command from stdin by its length and runs it with
// the rest of stdin, then the exit code goes last on stderr. Each start is noted in FAKE_SSH_LAUNCHES, its pids in
// FAKE_SSH_PIDS.
if (process.env.FAKE_SSH_SHELL === 'standin') {
  if (command.includes('gc-%OS%')) {
    process.stdout.write('gc-Windows_NT-$PSVersionTable-$OS-$IsWindows-gc\r\n')
    process.exit(0)
  }
  if (!/^powershell .*-EncodedCommand /.test(command)) {
    process.stderr.write(`'${command.split(' ')[0]}' is not recognized as an internal or external command\r\n`)
    process.exit(1)
  }
  if (process.env.FAKE_SSH_LAUNCHES) fs.appendFileSync(process.env.FAKE_SSH_LAUNCHES, `${process.pid}\n`)
  if (process.env.FAKE_SSH_LAUNCH_MS) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_SSH_LAUNCH_MS))
  // the length and the command are read here, not with head -c as the launcher does: macOS' head reads past them
  let got = Buffer.alloc(0)
  const take = (d) => {
    got = Buffer.concat([got, d])
    const n = got.length >= 8 ? parseInt(got.subarray(0, 8).toString('latin1'), 16) : -1
    if (n < 0 || got.length < 8 + n) return
    process.stdin.removeListener('data', take)
    process.stdin.pause()
    const rest = got.subarray(8 + n)
    const child = spawn(posixShell(), ['-c', got.subarray(8, 8 + n).toString('utf8')], { stdio: ['pipe', 'inherit', 'inherit'], env: { ...env, GC_WINDOWS: '1' } })
    if (process.env.FAKE_SSH_PIDS) fs.appendFileSync(process.env.FAKE_SSH_PIDS, `${process.pid} ${child.pid}\n`)
    child.stdin.on('error', () => {})
    if (rest.length) child.stdin.write(rest)
    process.stdin.pipe(child.stdin)
    process.stdin.resume()
    child.on('close', (code) => process.stderr.write(`gc-exit:${code ?? 1}`, () => process.exit(code ?? 1)))
  }
  process.stdin.on('data', take)
} else
// a shell kept open (`ssh <dest> sh`): its answers are wanted as they come, not when it ends.
//   FAKE_SSH_SILENT names a file holding a time (ms): a shell started before it is on a line that died without a
//     word (nothing goes either way, the process stays)
//   FAKE_SSH_BROKEN the same, for a line that is gone: the next thing sent there ends the shell with 255
//   FAKE_SSH_NO_SH=1: the server gives no shell (a forced command, no sh): a word on stderr, exit 127
//   FAKE_SSH_PIDS: "<this process> <its shell>" is added to that file for each shell
if (command === 'sh') {
  if (process.env.FAKE_SSH_NO_SH === '1') {
    process.stderr.write('sh: command not found\n')
    process.exit(127)
  }
  const child = spawn(posixShell(), [], { stdio: ['pipe', 'pipe', 'pipe'], env })
  if (process.env.FAKE_SSH_PIDS) fs.appendFileSync(process.env.FAKE_SSH_PIDS, `${process.pid} ${child.pid}\n`)
  const started = Date.now()
  const after = (k) => {
    try {
      return !!process.env[k] && started < Number(fs.readFileSync(process.env[k], 'utf8'))
    } catch {
      return false
    }
  }
  const pass = (from, to) =>
    from.on('data', (d) => {
      if (from === process.stdin && after('FAKE_SSH_BROKEN')) {
        process.stderr.write(`Connection to ${dest} closed by remote host.\n`, () => process.exit(255))
        return from.pause()
      }
      if (after('FAKE_SSH_SILENT')) return
      if (!to.write(d)) from.pause(), to.once('drain', () => from.resume())
    })
  pass(process.stdin, child.stdin)
  pass(child.stdout, process.stdout)
  pass(child.stderr, process.stderr)
  process.stdin.on('end', () => child.stdin.end())
  child.stdin.on('error', () => {})
  // what is still on its way out goes first
  child.on('close', (code) => process.stderr.write('', () => process.stdout.write('', () => process.exit(code ?? 1))))
} else if (process.env.FAKE_SSH_SHELL === 'cmd' || process.env.FAKE_SSH_SHELL === 'powershell') {
  // FAKE_SSH_SHELL: a Windows server whose OpenSSH DefaultShell is cmd or PowerShell 5.1, started as Windows OpenSSH
  // starts it (`cmd /c <command>`, `powershell -c <command>`); what it prints is not rewritten (git there prints C:/…)
  const [bin, args] = process.env.FAKE_SSH_SHELL === 'cmd' ? ['cmd.exe', ['/d', '/c', command]] : ['powershell.exe', ['-NoLogo', '-NoProfile', '-c', command]]
  const r = spawnSync(bin, args, { stdio: 'inherit', env, windowsHide: true, windowsVerbatimArguments: bin === 'cmd.exe' })
  process.exit(r.status ?? 1)
} else {
  if (process.platform !== 'win32') {
    const r = spawnSync(posixShell(), ['-c', command], { stdio: 'inherit', env })
    process.exit(r.status ?? 1)
  }
  // Windows: the commands run on this machine, whose git prints C:/… paths; a POSIX server prints
  // /c/… (what Git's sh and the test use), so the drive letters in its output are turned into that
  const r = spawnSync(posixShell(), ['-c', command], { stdio: ['inherit', 'pipe', 'inherit'], env, maxBuffer: 256 * 1024 * 1024 })
  const out = r.stdout || Buffer.alloc(0)
  const text = out.toString('latin1')
  const drive = /(^|[^\w])([A-Za-z]):[\\/]/g
  process.stdout.write(drive.test(text) ? Buffer.from(text.replace(drive, (m, pre, d) => `${pre}/${d.toLowerCase()}/`).replace(/\\/g, '/'), 'latin1') : out)
  process.exitCode = r.status ?? 1
}

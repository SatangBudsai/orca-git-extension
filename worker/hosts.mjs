// Where git runs: on this machine, or on a host Orca reaches over SSH.
//
// Orca runs this worker on the desktop, also for workspaces that live on an SSH host. The plugin API
// has no way to run a command there, so for those Git Control uses the system `ssh` itself (with
// the person's own ~/.ssh/config and keys), one multiplexed connection per host.
//
// A repository on a host is named by a locator, "ssh://<host>/<absolute path>", where <host> is the
// URI-encoded Orca SSH target id (or, typed by hand, an ssh destination). The panel only ever sees
// locators; the worker unwraps one per request and runs that request "on" the host, so every git
// call and file access below it goes there without being told. That is what `onHost` sets up.
import { AsyncLocalStorage } from 'node:async_hooks'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { say } from './texts.mjs'

const CTX = new AsyncLocalStorage()
const PREFIX = 'ssh://'
const LOCATOR = /^ssh:\/\/([^/]+)(\/.*)$/

export class HostError extends Error {
  constructor(message) {
    super(message)
    this.code = 'action_failed'
  }
}

// ---------- locators ----------

export const isLocator = (s) => typeof s === 'string' && LOCATOR.test(s)
/** { host, path } for a locator; { host: null, path: s } for a path on this machine. */
export function parseLocator(s) {
  const m = typeof s === 'string' ? s.match(LOCATOR) : null
  if (!m) return { host: null, path: s }
  let host
  try {
    host = decodeURIComponent(m[1])
  } catch {
    throw new HostError(say('Not a valid remote repository: {repo}', { repo: s }))
  }
  // a server known not to be Windows keeps its path as it is: there /a:/b is a folder "a:" under /
  return { host, path: posixHost(host) ? m[2].replace(/\/+$/, '') || '/' : serverPathOf(m[2]) }
}
// A Windows server's path is "D:/…": in a locator it follows the host's "/" ("ssh://h/D:/…"), and that "/" is not
// part of it. Only a drive letter is taken this way; any other path stays as it is, byte for byte.
const DRIVE = /^[A-Za-z]:(?:[\\/]|$)/
const serverPathOf = (p) => {
  const q = /^\/[A-Za-z]:(?:\/|$)/.test(p) ? p.slice(1) : p
  const t = q.replace(/\/+$/, '')
  return /^[A-Za-z]:$/.test(t) ? t + '/' : t || '/'
}
/** A Windows path ("D:\\x", "D:/x") with forward slashes; any other path as it is. */
export const driveSlashes = (p) => (typeof p === 'string' && DRIVE.test(p) ? p.replace(/\\/g, '/') : p)
export const locator = (host, p) => {
  const q = driveSlashes(p)
  return `${PREFIX}${encodeURIComponent(host)}${q.startsWith('/') ? '' : '/'}${q}`
}

/** The host the current request runs on (null: this machine). */
export const currentHost = () => CTX.getStore()?.host ?? null
/** Run `fn` with git and files on `host` (null: this machine). Everything it awaits stays there. */
export const onHost = (host, fn) => CTX.run({ host: host || null }, fn)
/** Run `fn(path)` where the locator (or local path) `repo` lives. */
export function inRepo(repo, fn) {
  const { host } = parseLocator(repo)
  return onHost(host, () => fn(parseLocator(repo).path))
}
/** An absolute path on the current host, as the panel names it. */
export function toLocator(p) {
  const h = currentHost()
  return h && typeof p === 'string' && (p.startsWith('/') || (DRIVE.test(p) && !posixHost(h))) ? locator(h, p) : p
}
/** A cache key that cannot mix up the same path on two machines. */
export const hostKey = (k) => {
  const h = currentHost()
  return h ? `${PREFIX}${h}|${k}` : k
}
/** Path functions for the current host: remote hosts are POSIX whatever this machine is. */
export const hpath = () => (currentHost() ? hostPath : path)
// Linux and macOS: path.posix exactly as before ("a:/b" is a relative name there); Windows, or not asked yet:
// serverPath. Chosen at each call, not when hpath() was called: a request takes hpath() before its first command
// tells what the server is (workPath resolves the file after git answered)
const pick = () => (posixHost(currentHost()) ? path.posix : serverPath)
const hostPath = Object.fromEntries(Object.entries(path.posix).map(([k, v]) => [k, typeof v === 'function' ? (...a) => pick()[k](...a) : v]))
hostPath.posix = path.posix
const hostKinds = new Map() // host (as onHost names it) -> serverKind, once a command went there
/** The host is known not to be Windows. */
const posixHost = (h) => hostKinds.get(h)?.windows === false

/**
 * POSIX path functions that also take a Windows server's "D:/…" as absolute. A path without a drive letter goes to
 * path.posix as it is, so Linux and macOS paths come out exactly as before.
 */
const driveOf = (p) => (typeof p === 'string' && DRIVE.test(p) ? p.slice(0, 2) : null)
const afterDrive = (p) => p.slice(2).replace(/\\/g, '/') || '/'
export const serverPath = {
  ...path.posix,
  posix: path.posix,
  isAbsolute: (p) => !!driveOf(p) || path.posix.isAbsolute(p),
  normalize: (p) => (driveOf(p) ? driveOf(p) + path.posix.normalize(afterDrive(p)) : path.posix.normalize(p)),
  resolve(...ps) {
    let k = ps.length - 1
    while (k > 0 && !(driveOf(ps[k]) || String(ps[k]).startsWith('/'))) k--
    const d = driveOf(ps[k])
    if (!d) return path.posix.resolve(...ps)
    return d + path.posix.resolve('/', afterDrive(ps[k]), ...ps.slice(k + 1).map((x) => String(x).replace(/\\/g, '/')))
  },
  relative(a, b) {
    const [da, db] = [driveOf(a), driveOf(b)]
    if (!da && !db) return path.posix.relative(a, b)
    if (!da || !db || da.toLowerCase() !== db.toLowerCase()) return serverPath.resolve(b)
    return path.posix.relative(path.posix.resolve('/', afterDrive(a)), path.posix.resolve('/', afterDrive(b)))
  },
  dirname: (p) => (driveOf(p) ? driveOf(p) + path.posix.dirname(afterDrive(p)) : path.posix.dirname(p)),
  join: (...ps) => (driveOf(ps[0]) ? driveOf(ps[0]) + path.posix.join(afterDrive(ps[0]), ...ps.slice(1)) : path.posix.join(...ps))
}

// ---------- processes ----------

/**
 * The environment for the programs the worker runs. Orca starts workers with a short list of variables,
 * which can leave out what they need: git (global config, credential helpers) and the Orca CLI want the
 * user folders, and OpenSSH on Windows exits 255 without a word when it has no ProgramData (where its
 * system config lives) or, in some builds, no USERPROFILE. Whatever is missing is filled in. Built at
 * each call, from process.env as it is then.
 */
export function baseEnv() {
  const env = { ...process.env }
  const home = os.homedir()
  const fill = (key, value) => {
    if (!process.env[key]) env[key] = value // on Windows process.env finds the name in any case
  }
  fill('HOME', home)
  if (process.platform === 'win32') {
    fill('USERPROFILE', home)
    fill('APPDATA', path.join(home, 'AppData', 'Roaming'))
    fill('LOCALAPPDATA', path.join(home, 'AppData', 'Local'))
    // cmd.exe (and what a .cmd file starts) then never looks in its current folder before PATH
    env.NoDefaultCurrentDirectoryInExePath = '1'
    fill('ProgramData', process.env.ALLUSERSPROFILE || path.join(path.parse(process.env.SystemRoot || 'C:\\Windows').root, 'ProgramData'))
  }
  return env
}

/**
 * Run a program and collect its output. Never rejects: { code, out (Buffer), err, killedFor, spawnError }.
 * `maxBytes` stops it when stdout grows past that size. A stopped program is stopped with what it started
 * (see stopProgram), unless `tree` is false: then only the program itself, as `kill()` does.
 * With `keepFirst` the program is stopped the same way at the limit, but the answer is the first
 * `maxBytes` that came, with `capped: true`, instead of an error. The program is then stopped with its tree
 * even when `tree` is false (on Linux and macOS it was started in a group of its own for this; a time-out
 * or cancel still signals only the program itself there, as without keepFirst).
 */
export function collect(bin, argv, { cwd, env, input, timeout = 30_000, signal, maxBytes = Infinity, what = bin, tree = true, keepFirst = false } = {}) {
  return new Promise((resolve) => {
    let child
    try {
      // a stand-in written in Node (tests, on any OS: Windows cannot run a #!/bin/sh one) runs with Node
      child = spawnProgram(bin, argv, { cwd: cwd || undefined, windowsHide: true, env, group: tree || keepFirst })
    } catch (e) {
      return resolve({ code: null, out: Buffer.alloc(0), err: '', killedFor: null, spawnError: e })
    }
    const out = []
    const err = []
    let size = 0
    let killedFor = null
    let spawnError = null
    let settled = false
    let capped = false
    let treeStopped = false
    const stop = (why) => {
      if (killedFor) return
      killedFor = why
      // keepFirst: the limit stops the tree (the program is still printing); a time-out or cancel stops as `tree` says
      if ((treeStopped = tree || capped)) stopProgram(child)
      else child.kill()
      setTimeout(finish, STOP_GRACE) // a pipe held open by something that outlived it does not keep us waiting
    }
    const timer = setTimeout(() => stop(say('{command} timed out after {n} s', { command: what, n: Math.round(timeout / 1000) })), timeout)
    const onAbort = () => stop(say('{command} was canceled', { command: what }))
    signal?.addEventListener('abort', onAbort)
    child.stdout.on('data', (d) => {
      if (settled) return // answered already: what still comes is read and dropped
      if (capped) return
      size += d.length
      if (size <= maxBytes) return out.push(d)
      if (keepFirst) {
        capped = true
        out.push(d.subarray(0, d.length - (size - maxBytes)))
      }
      stop(say('{command} output too large', { command: what }))
    })
    child.stderr.on('data', (d) => settled || err.push(d))
    child.on('error', (e) => (spawnError = e))
    function finish(code = child.exitCode) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      // Stopped with its tree: nothing is left to write to these. Stopped with kill() only (a git that
      // writes goes on in the background on Windows): its pipes stay open and are drained until it closes
      // them, so it, or a hook that prints, never fails on a closed pipe in the middle of a write.
      if (treeStopped || !killedFor) release(child)
      resolve({ code, out: Buffer.concat(out), err: Buffer.concat(err).toString('utf8').trim(), killedFor: capped ? null : killedFor, capped, spawnError })
    }
    child.on('close', (code) => finish(code))
    child.stdin.on('error', () => {}) // it may exit before reading its input
    if (input != null) child.stdin.end(input)
    else child.stdin.end()
  })
}

// ---------- programs, by their full path ----------
//
// Every program the worker starts is first looked up here, and started by the full path found. A bare
// name is never handed to the system: on Windows both cmd.exe and Node look in the current folder (a
// repository) before PATH, and on any system a PATH entry that is empty, "." or relative names a folder
// relative to where the program starts. Only absolute PATH entries are searched; on Windows only
// .com, .exe, .bat and .cmd files count.

const WIN_EXTS = ['.COM', '.EXE', '.BAT', '.CMD']
/** An absolute folder: a drive path or a UNC path on Windows ("\foo" alone depends on the current drive). */
export const absoluteDir = (d, platform = process.platform) => (platform === 'win32' ? /^([a-z]:[\\/]|[\\/]{2}[^\\/])/i.test(d) : d.startsWith('/'))
/** The PATH of an environment, whatever the case of its name (Windows has Path). */
export const pathOf = (env = process.env) => env[Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'] || ''
/** The absolute folders of a PATH, in order; empty, "." and relative entries are left out. */
export function pathDirs(value, platform = process.platform) {
  return String(value || '')
    .split(platform === 'win32' ? ';' : ':')
    .map((d) => (platform === 'win32' ? d.trim().replace(/^"(.*)"$/, '$1') : d))
    .filter((d) => d && absoluteDir(d, platform))
}
function isProgram(p, platform) {
  try {
    if (!fs.statSync(p).isFile()) return false
    if (platform !== 'win32') fs.accessSync(p, fs.constants.X_OK)
    return true
  } catch {
    if (platform !== 'win32') return false
    // an app execution alias (…\Microsoft\WindowsApps\x.exe) is a link stat cannot follow
    try {
      return fs.lstatSync(p).isSymbolicLink() || !fs.lstatSync(p).isDirectory()
    } catch {
      return false
    }
  }
}
/**
 * The full path of program `name` in `dirs` (default: the absolute folders of env's PATH), or null.
 * An absolute `name` is taken when it exists; a relative path (with a slash) is never taken.
 */
export function findProgram(name, { dirs, env = process.env, platform = process.platform } = {}) {
  const P = platform === 'win32' ? path.win32 : path.posix
  name = String(name || '')
  if (!name) return null
  if (absoluteDir(name, platform)) return isProgram(name, platform) ? name : null
  if (/[\\/]/.test(name) || name === '.' || name === '..') return null
  let exts = ['']
  if (platform === 'win32') {
    const own = P.extname(name).toUpperCase()
    const list = String(env.PATHEXT || WIN_EXTS.join(';')).split(';').map((e) => e.trim().toUpperCase()).filter((e) => WIN_EXTS.includes(e))
    exts = WIN_EXTS.includes(own) ? [''] : list.length ? list : WIN_EXTS
  }
  for (const d of dirs ?? pathDirs(pathOf(env), platform)) for (const e of exts) {
    const p = P.join(d, name + e.toLowerCase())
    if (isProgram(p, platform)) return p
  }
  return null
}
// Found paths are kept for the day (a program found once stays put); not found is asked again after a minute.
const programs = new Map()
const today = () => new Date().toDateString()
export function programPath(name, env = process.env) {
  const key = name + '\0' + pathOf(env)
  const hit = programs.get(key)
  // a path found is checked again (cheap): a program removed since is looked for afresh
  if (hit && (hit.p ? hit.day === today() && isProgram(hit.p, process.platform) : Date.now() - hit.at < 60_000)) return hit.p
  const p = findProgram(name, { env })
  programs.set(key, { p, day: today(), at: Date.now() })
  return p
}
export const forgetPrograms = () => programs.clear()

/** One word for cmd.exe inside its outer quotes; refuses what cmd would read (", %, line breaks). */
function cmdWord(s) {
  s = String(s)
  if (/["%\r\n\0]/.test(s)) throw Object.assign(new Error(`cannot pass ${JSON.stringify(s)} to a .cmd or .bat program`), { code: 'EINVAL' })
  return /^[\w\-.=:/\\,+@]+$/.test(s) ? s : `"${s}"`
}
const systemExe = (exe) => path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', exe)
// The groups of programs still running (Linux, macOS). A program that leads its own group no longer
// gets a signal sent to the worker's group, so they are stopped when the worker ends: on its exit, on
// SIGTERM, SIGINT or SIGHUP, and when its IPC channel closes. A SIGKILL to the worker cannot be caught.
const groups = new Set()
const stopGroups = () => {
  for (const pid of groups)
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {}
  groups.clear()
}
let watching = false
function watchExit() {
  if (watching) return
  watching = true
  process.on('exit', stopGroups)
  process.on('disconnect', stopGroups)
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    const on = () => {
      stopGroups()
      process.removeListener(sig, on)
      // nobody else listens: end as the signal would have ended the worker without us (same exit status)
      if (!process.listenerCount(sig)) process.kill(process.pid, sig)
    }
    process.on(sig, on)
  }
}
/**
 * Start a program by its full path (see findProgram); throws ENOENT when there is none. A .cmd or
 * .bat file runs through cmd.exe, from System32, with the path and each argument quoted.
 */
export function spawnProgram(bin, args, { group = false, ...opts } = {}) {
  // group (Linux, macOS): the program leads a process group of its own, so that stopProgram reaches
  // what it starts as well
  const own = group && process.platform !== 'win32'
  if (own) opts.detached = true
  const mark = (c) => {
    if (!own || !c.pid) return c
    c.gcGroup = true
    watchExit()
    groups.add(c.pid)
    c.once('exit', () => groups.delete(c.pid))
    return c
  }
  // a stand-in written in Node (tests, on any OS) runs with Node
  if (/\.mjs$/.test(bin) && absoluteDir(bin)) return mark(spawn(process.execPath, [bin, ...args], { ...opts, shell: false }))
  const full = programPath(bin, opts.env || process.env)
  if (!full) throw Object.assign(new Error(`spawn ${bin} ENOENT`), { code: 'ENOENT' })
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(full))
    return spawn(systemExe('cmd.exe'), ['/d', '/s', '/c', `"${[full, ...args].map(cmdWord).join(' ')}"`], { ...opts, shell: false, windowsVerbatimArguments: true })
  return mark(spawn(full, args, { ...opts, shell: false }))
}
/** How long a stopped program's pipes may stay open before we answer without them. */
export const STOP_GRACE = 1500
/** Close our ends of a program's output pipes. */
export function release(child) {
  child.stdout?.destroy()
  child.stderr?.destroy()
}
/**
 * Stop a program we started, and what it started. On Windows `kill()` ends only the process itself:
 * a .cmd tool runs through cmd.exe, git runs git-remote-https or ssh, and those would go on (holding
 * our pipes open). So the whole tree goes, by taskkill from System32, and only while our child is still
 * running, so that a process number used again by now is never hit. `kill()` follows in any case.
 * Elsewhere SIGTERM goes to the program's own process group (spawnProgram with `group`), again only
 * while our child still runs: git does take its lock files away on SIGTERM, but not the helpers it
 * started (git-remote-http went on waiting on the server, seen on Linux). Without a group, `kill()`.
 */
export function stopProgram(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const kill = () => {
    try {
      child.kill()
    } catch {}
  }
  if (process.platform !== 'win32') {
    if (child.gcGroup && child.pid) {
      try {
        return process.kill(-child.pid, 'SIGTERM')
      } catch {}
    }
    return kill()
  }
  if (!child.pid) return kill()
  let tk
  try {
    tk = spawn(systemExe('taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', env: baseEnv() })
  } catch {
    return kill()
  }
  const late = setTimeout(kill, 3000)
  const after = () => (clearTimeout(late), kill())
  tk.on('error', after)
  tk.on('exit', after)
}
const plain = (p) => /^[\w\-.:/\\~]+$/.test(p)
/** Windows: the short (8.3) form of a path, when the volume keeps short names; else null. */
function shortPath(full) {
  if (/["%]/.test(full)) return Promise.resolve(null)
  return new Promise((resolve) => {
    let out = ''
    let child
    try {
      child = spawn(systemExe('cmd.exe'), ['/d', '/s', '/c', `"for %I in ("${full}") do @echo %~sI"`], { windowsHide: true, windowsVerbatimArguments: true, env: baseEnv(), cwd: path.dirname(full) })
    } catch {
      return resolve(null)
    }
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdout.destroy()
      const p = ok && out.trim()
      resolve(p && plain(p) && fs.existsSync(p) ? p : null)
    }
    const timer = setTimeout(() => (stopProgram(child), setTimeout(() => finish(false), STOP_GRACE)), 5000)
    child.stdout.on('data', (d) => (out += d))
    child.on('error', () => finish(false))
    child.on('close', () => finish(true))
  })
}
/**
 * Windows, a path with spaces or symbols and no short form: a one-line .cmd in Git Control's own temp
 * folder that starts it by its full path, when that folder can be written plainly; else null.
 */
function launcher(full) {
  const dir = path.join(os.tmpdir(), 'git-control')
  const file = path.join(dir, `start-${path.basename(full).replace(/[^\w.-]/g, '_')}.cmd`.replace(/\.(cmd|bat|exe|com)\.cmd$/i, '.cmd'))
  if (!plain(file) || /["%]/.test(full)) return null
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, `@"${full}" %*\r\n`)
    return file
  } catch {
    return null
  }
}
/**
 * A command line for a terminal on this machine, whose program is named by its full path when one is
 * found: quoted for a POSIX shell; on Windows written plainly, as cmd and PowerShell both read a plain
 * path alike (its short form, or a launcher, when it has spaces or symbols). Else the line as it is.
 */
export async function terminalCommand(line, full) {
  const m = /^(\S+)(.*)$/s.exec(line)
  full = m && (full || programPath(m[1], baseEnv()))
  if (!full) return line
  if (plain(full)) return full + m[2]
  if (process.platform !== 'win32') return shq(full) + m[2]
  const short = (await shortPath(full)) || launcher(full)
  return short ? short + m[2] : line
}

/** Quote one word for a POSIX shell; also right for bash, zsh and fish login shells. */
export const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`

// ---------- ssh ----------

const SSH_BIN = process.env.GIT_CONTROL_SSH || 'ssh'
const MAX_SESSIONS = 6 // sshd allows 10 sessions per connection by default (MaxSessions)

/** One connection per host, shared by every command (not on Windows, whose OpenSSH cannot). */
function controlOpts() {
  if (process.platform === 'win32' || process.env.GIT_CONTROL_SSH_NO_MUX) return []
  const dir = path.join(os.homedir(), '.ssh')
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  } catch {}
  // %C is a hash of the connection: short enough for the socket path limit (104 bytes on macOS)
  return ['-o', 'ControlMaster=auto', '-o', `ControlPath=${path.join(dir, 'git-control-%C')}`, '-o', 'ControlPersist=300']
}
/**
 * Where ssh cannot share a connection (Windows), reads go through shells kept open on the server instead (see
 * inShell). On macOS and Linux the shared connection makes a login cheap, but a server whose shell is cmd or
 * PowerShell (`kind.launch`) still starts PowerShell for each command, about half a second: its reads go through
 * kept shells too, each one session on the shared connection (at most MAX_SESSIONS of sshd's 10). Every other
 * server keeps the shared connection alone, as before. GIT_CONTROL_SSH_SHELLS=1 keeps shells on any system and
 * server, 0 on none (tests).
 */
const keepsShells = (kind) => {
  const forced = process.env.GIT_CONTROL_SSH_SHELLS
  if (forced === '1' || forced === '0') return forced === '1'
  return process.platform === 'win32' ? !process.env.GIT_CONTROL_SSH_NO_MUX : !!kind?.launch
}
/**
 * Run ssh on this machine, with the environment it needs (see baseEnv). `opts.env` and `opts.cwd` are
 * not used: what a remote command needs is in its command line (commandLine).
 */
const ssh = (argv, opts = {}) => collect(SSH_BIN, argv, { ...opts, env: baseEnv(), cwd: undefined })
const sshBaseArgs = () => [
  '-o', 'BatchMode=yes', // never wait for a password or a host key question nobody can answer
  '-o', 'ConnectTimeout=15',
  '-o', 'ServerAliveInterval=20',
  '-o', 'ServerAliveCountMax=3',
  ...controlOpts()
]

let resolveDestination = async (host) => host
/** How a host (an Orca SSH target id) becomes an ssh destination; set by the worker. */
export function setDestinationResolver(fn) {
  resolveDestination = fn
}

/** "host:port" and "user@host:port" (how Orca shows targets) become ssh:// URLs ssh understands. */
export function sshDestination(s) {
  const v = String(s || '').trim()
  if (!v || v.startsWith('-') || /\s/.test(v)) throw new HostError(say('Not a usable ssh destination: "{dest}"', { dest: v }))
  if (/^ssh:\/\//.test(v)) return v
  const m = v.match(/^((?:[^@\s]+@)?)([^:@\s]+):(\d+)$/)
  return m ? `ssh://${m[1]}${m[2]}:${m[3]}` : v
}

// ---------- ~/.ssh/config ----------
// Orca often shows a host by its address ("172.26.166.220"), while the user, port and key that log in
// to it live under an alias in ~/.ssh/config. Find that alias the way Orca matches them: ask OpenSSH
// (`ssh -G`) where each alias goes, and take the first whose host, port (and user, when given) agree.

const sshConfigFile = () => process.env.GIT_CONTROL_SSH_CONFIG || path.join(os.homedir(), '.ssh', 'config')

function includeFiles(pattern) {
  let p = pattern.replace(/^~(?=[\\/]|$)/, os.homedir())
  if (!path.isAbsolute(p)) p = path.join(os.homedir(), '.ssh', p)
  if (!/[*?]/.test(path.basename(p))) return /[*?]/.test(p) ? [] : [p]
  const dir = path.dirname(p)
  if (/[*?]/.test(dir)) return [] // a pattern in a folder name: rare, not followed
  const re = new RegExp('^' + path.basename(p).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$')
  try {
    return fs.readdirSync(dir).filter((n) => re.test(n)).sort().map((n) => path.join(dir, n))
  } catch {
    return []
  }
}

/** The concrete Host aliases of ~/.ssh/config and the files it Includes, in order (patterns skipped). */
export function sshConfigAliases(file = sshConfigFile(), seen = new Set()) {
  if (seen.has(file) || seen.size > 32) return []
  seen.add(file)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const out = []
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.replace(/(^|\s)#.*$/, '').trim().match(/^(\w+)(?:\s*=\s*|\s+)(.+)$/)
    if (!m) continue
    const key = m[1].toLowerCase()
    const words = (m[2].match(/"[^"]*"|\S+/g) || []).map((w) => w.replace(/^"|"$/g, ''))
    if (key === 'host') out.push(...words.filter((w) => w && !/[*?!]/.test(w)))
    else if (key === 'include') for (const w of words) for (const f of includeFiles(w)) out.push(...sshConfigAliases(f, seen))
  }
  return [...new Set(out)]
}

/** Where OpenSSH would connect for `name`: { hostname, port, user }, or null. */
export async function sshResolve(name) {
  if (!name || name.startsWith('-')) return null
  const r = await ssh(['-G', name], { timeout: 10_000, what: 'ssh -G' })
  if (r.code !== 0) return null
  const kv = {}
  for (const line of r.out.toString('utf8').split(/\r?\n/)) {
    const i = line.indexOf(' ')
    if (i > 0) kv[line.slice(0, i).toLowerCase()] ??= line.slice(i + 1).trim()
  }
  return kv.hostname ? { hostname: kv.hostname.toLowerCase(), port: kv.port || '22', user: kv.user || '' } : null
}

const aliasMemo = new Map()
/**
 * The ~/.ssh/config alias for a destination given by address ("[user@]host[:port]"), so ssh uses the
 * user, port and key set up there; the destination itself when it is already an alias or nothing matches.
 */
export function sshConfigAlias(dest) {
  const hit = aliasMemo.get(dest)
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.p
  const p = (async () => {
    const m = String(dest).match(/^(?:([^@\s]+)@)?(\[[^\]]+\]|[^:@\s/]+)(?::(\d+))?$/)
    if (!m) return dest // an ssh:// URL or something else: used as given
    const [, user, rawHost, port] = m
    const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase()
    const self = await sshResolve(rawHost)
    if (self && self.hostname !== host) return dest // already an alias ssh knows
    const want = { host, port: port || self?.port || '22', user: user || '' }
    const aliases = sshConfigAliases().slice(0, 200)
    for (let i = 0; i < aliases.length; i += 8) {
      const batch = await Promise.all(aliases.slice(i, i + 8).map(async (a) => ({ a, g: await sshResolve(a) })))
      const found = batch.find(({ g }) => g && g.hostname === want.host && g.port === want.port && (!want.user || g.user === want.user))
      if (found) return found.a // the first one in the file, as ssh would pick
    }
    return dest
  })()
  aliasMemo.set(dest, { at: Date.now(), p })
  return p
}

// a few commands at a time per destination
const lanes = new Map()
function slot(dest, signal) {
  let l = lanes.get(dest)
  if (!l) lanes.set(dest, (l = { busy: 0, queue: [] }))
  return new Promise((res, rej) => {
    const go = () => {
      signal?.removeEventListener('abort', drop)
      l.busy++
      res(() => {
        l.busy--
        l.queue.shift()?.()
      })
    }
    // a request given up while it waits leaves the queue: it never takes a slot
    const drop = () => {
      const k = l.queue.indexOf(go)
      if (k >= 0) l.queue.splice(k, 1)
      rej(cancelled())
    }
    if (signal?.aborted) return rej(cancelled())
    if (l.busy < MAX_SESSIONS) go()
    else {
      l.queue.push(go)
      signal?.addEventListener('abort', drop, { once: true })
    }
  })
}
const cancelled = () => new HostError(say('the request was given up'))
/** Wait for `p` unless `signal` gives up first; `p` itself goes on (it may be shared). */
const unless = (p, signal) =>
  !signal ? p : signal.aborted ? (Promise.resolve(p).catch(() => {}), Promise.reject(cancelled())) : Promise.race([p, new Promise((_, rej) => signal.addEventListener('abort', () => rej(cancelled()), { once: true }))])

function unreachable(dest, why) {
  const detail = (why || '').split('\n').filter(Boolean).pop() || say('no answer')
  // the name known_hosts holds the key under, as ssh says it ("[build.example.com]:2222" for another port), not
  // our alias; ours only when ssh names none. Only host characters, brackets, colon and digits go in the line
  const said = (why || '').match(/Host key for (\S+) has changed/)?.[1]
  const plainName = (n) => (n && /^[\w.\-[\]:]+$/.test(n) ? n : null)
  const bare = plainName(said) || plainName(dest.replace(/^ssh:\/\//, '').replace(/^.*@/, '').replace(/:\d+$/, ''))
  // a host key that is not the known one: never a step that skips the check
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(why || ''))
    return new HostError(bare ? say('Could not reach {dest} over SSH: the server\'s key is not the one this computer knows for it.\n\nThat happens when the server was reinstalled or got a new key, but it can also mean that somebody is between you and the server. Ask whoever runs the server whether its key changed. Only when they say so, remove the old key with: ssh-keygen -R "{name}"\nThen try again: the next connection asks you to check the new key.', { dest, name: bare }) : say('Could not reach {dest} over SSH: the server\'s key is not the one this computer knows for it.\n\nThat happens when the server was reinstalled or got a new key, but it can also mean that somebody is between you and the server. Ask whoever runs the server whether its key changed. Only when they say so, remove the old key from ~/.ssh/known_hosts\nThen try again: the next connection asks you to check the new key.', { dest }))
  if (/host key verification failed/i.test(why || ''))
    return new HostError(say('Could not reach {dest} over SSH: this computer does not know the server\'s key yet ({detail}).\n\nTo fix it:\n1. In a terminal on this computer, run: ssh {dest} \'git --version\'\n2. It shows the server\'s key fingerprint. Compare it with the one whoever runs the server gives you, and answer yes only when they match.\n3. Then try again.', { dest, detail }))
  // what to do, step by step: shown only here, when a server cannot be reached
  const auth = /permission denied|publickey|password/i.test(detail)
  const net = /could not resolve|timed out|timeout|no route|refused|unreachable|no answer/i.test(detail)
  // an address (10.0.4.17, build.example.com) goes in HostName as is; a bare name is already an alias
  const host = dest.replace(/^.*@/, '').replace(/^ssh:\/\//, '')
  const address = /^[\d.:[\]]+$|^[\w-]+(\.[\w-]+)+(:\d+)?$/.test(host) ? host.replace(/:\d+$/, '') : say('<its address>')
  const steps = [
    say('In a terminal on this computer, run: ssh -o BatchMode=yes {dest} \'git --version\'', { dest }),
    ...(net && !auth ? [say('If it cannot connect: check the address and that the server is on (and your VPN, if it needs one).')] : []),
    ...(!net || auth
      ? [say('If it asks for a password or says "Permission denied": add your key to the server with ssh-copy-id {dest}.', { dest })]
      : []),
    say('If you log in to it with another name, user or key, put it in ~/.ssh/config, e.g.\n     Host my-server\n       HostName {address}\n       User <you>\n       IdentityFile ~/.ssh/<key>\n   Git Control then uses that entry by itself.', { address }),
    say('Then try again.')
  ]
  return new HostError(say('Could not reach {dest} over SSH ({detail}).\n\nTo fix it:\n{steps}', { dest, detail, steps: steps.map((t, k) => `${k + 1}. ${t}`).join('\n') }))
}

/**
 * The connection was open and dropped under a command: not a host to set up. A write (no `again`) may have
 * been done there before its answer was lost.
 */
function dropped(dest, why, write) {
  const detail = (why || '').split('\n').filter(Boolean).pop() || say('no answer')
  return new HostError(
    write
      ? say('The connection to {dest} dropped while the change was being made ({detail}). The change may already have been made there: refresh and look before you do it again.', { dest, detail })
      : say('The connection to {dest} dropped ({detail}). Try again.', { dest, detail })
  )
}

// ---------- what kind of server ----------
// The commands are POSIX sh. A Windows server's OpenSSH starts them with cmd or PowerShell instead (its DefaultShell),
// and only Git Bash as DefaultShell runs them as they are. So the first contact, which was `exit 0`, asks one harmless
// line that each shell answers in its own way:
//   cmd                  gc-Windows_NT-$PSVersionTable-$OS-$IsWindows-gc   (%OS% expanded, $ is nothing to cmd)
//   PowerShell 5.1       gc-%OS%-System.Collections.Hashtable---gc        (7 on Windows: …--True-gc)
//   PowerShell 7, Linux  gc-%OS%-System.Collections.Hashtable--False-gc   (a POSIX server, as before)
//   sh on Windows        gc-%OS%--Windows_NT--gc                 (Git Bash, MSYS2, Cygwin: OS comes from Windows)
//   sh on Linux, macOS   gc-%OS%----gc
// No extra round trip: it is the line that opened the connection before. A shell that answers none of these (fish
// drops the word, csh refuses an unset variable) is taken for a POSIX server as before; csh, which fails the line, is
// asked `exit 0` once more, as before (one round trip more, on that server only).
export const PROBE = 'echo gc-%OS%-$PSVersionTable-$OS-$IsWindows-gc'
/** { windows, launch } from the probe's answer, null for none: launch = the commands need launchLine (cmd, PowerShell). */
export function serverKind(out) {
  const m = String(out || '').match(/gc-(.*?)-(.*?)-(.*?)-(.*?)-gc/)
  if (!m) return null
  if (m[1] === 'Windows_NT') return { windows: true, launch: true, shell: 'cmd' }
  // PowerShell 7 on Linux or macOS says $IsWindows is False: a POSIX server, its commands sent as before
  if (m[1] === '%OS%' && /Hashtable/.test(m[2])) return m[4] === 'False' ? { windows: false, launch: false, shell: 'pwsh' } : { windows: true, launch: true, shell: 'powershell' }
  return { windows: m[3] === 'Windows_NT', launch: false, shell: 'sh' }
}
const POSIX = { windows: false, launch: false, shell: 'sh' }
const kinds = new Map() // dest -> serverKind, from the last time a connection was opened
/** What is known of a server (for tests and messages): its kind once a command went there. */
export const serverKindOf = (dest) => kinds.get(dest) || null
/** For tests: what is known of a server, as the worker names it. */
export const hostKindOf = (host) => hostKinds.get(host) || null

// On cmd and PowerShell the command line itself is a fixed one, the same for every command, that each of cmd,
// PowerShell 5.1, PowerShell 7 and Git Bash runs as it is: `powershell … -EncodedCommand <base64>` (base64 has no
// character any of them reads). The POSIX command comes first on stdin (8 hex digits for its length in bytes, then
// it in UTF-8), the command's own input right after; so no host name, path, branch or file name is ever in a command
// line there, and there is no limit of cmd's 8191 characters. PowerShell finds Git for Windows' sh.exe (on PATH or
// not), gives it its own stdin (sh reads the command from there first), stdout, stdout and stderr (so the bytes never go
// through PowerShell's text pipeline), and exits with sh's exit code. No Git for Windows: exit 96 and a mark on stderr.
const NO_GIT_WINDOWS = 96
const LAUNCHER = [
  "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'",
  'try{[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false}catch{}',
  '$e=[Console]::OpenStandardError()',
  '$s=$null',
  // git.exe on PATH: <git>\cmd, <git>\bin or <git>\mingw64\bin
  "$g=(Get-Command git.exe -ErrorAction SilentlyContinue|Select-Object -First 1).Source",
  "if($g){$d=Split-Path $g;foreach($r in @((Split-Path $d),(Split-Path (Split-Path $d)))){$t=Join-Path $r 'bin\\sh.exe';if(Test-Path -LiteralPath $t){$s=$t;break}}}",
  // the usual places, for everyone, for one user, with scoop; then what the installer wrote down
  "if(!$s){foreach($r in @(\"$env:ProgramFiles\\Git\",\"$env:ProgramW6432\\Git\",\"${env:ProgramFiles(x86)}\\Git\",\"$env:LOCALAPPDATA\\Programs\\Git\",\"$env:USERPROFILE\\scoop\\apps\\git\\current\")){$t=\"$r\\bin\\sh.exe\";if(Test-Path -LiteralPath $t){$s=$t;break}}}",
  "if(!$s){foreach($k in @('HKLM:\\SOFTWARE\\GitForWindows','HKCU:\\SOFTWARE\\GitForWindows')){$p=(Get-ItemProperty -LiteralPath $k -ErrorAction SilentlyContinue).InstallPath;if($p -and (Test-Path -LiteralPath \"$p\\bin\\sh.exe\")){$s=\"$p\\bin\\sh.exe\";break}}}",
  "if(!$s){$s=(Get-Command sh.exe -ErrorAction SilentlyContinue|Select-Object -First 1).Source}",
  "if(!$s){$m=[Text.Encoding]::ASCII.GetBytes(\"gc-no-git-for-windows`ngc-exit:96\");$e.Write($m,0,$m.Length);exit 96}",
  '$p=New-Object Diagnostics.ProcessStartInfo $s',
  // a fixed argument: sh reads the command from stdin by its length (head -c reads no byte past it, so the command's
  // input stays for it), with no limit an environment variable or a command line would set. /usr/bin first, so
  // head, find and sort are Git\'s, not Windows\' own
  "$p.Arguments='-c \"PATH=/mingw64/bin:/usr/bin:$PATH; gc_n=$(head -c 8); gc_c=$(head -c $((16#$gc_n))); eval \\\"$gc_c\\\"\"'",
  // sh.exe gets this process's stdin, stdout and stderr themselves (no redirection: a console program started without
  // a new window inherits them). PowerShell reads nothing more after the command: on sshd's pipes a read that waits
  // would hold up its own writes, and sh (MSYS) reads and writes them as it did when it was the login shell.
  '$p.UseShellExecute=$false',
  "$p.EnvironmentVariables['GC_WINDOWS']='1'",
  '$x=[Diagnostics.Process]::Start($p);$x.WaitForExit()',
  // the exit code also last on stderr: PowerShell as the login shell turns any failing program's into 1
  "$m=[Text.Encoding]::ASCII.GetBytes(\"gc-exit:$($x.ExitCode)\");$e.Write($m,0,$m.Length);$e.Flush();exit $x.ExitCode"
].join('\n')
export const LAUNCH_LINE = `powershell -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${Buffer.from(LAUNCHER, 'utf16le').toString('base64')}`
/** What goes on stdin before a command's own input, for LAUNCH_LINE. */
export function launchInput(cmd, input) {
  const c = Buffer.from(cmd, 'utf8')
  const head = Buffer.from(c.length.toString(16).padStart(8, '0'), 'ascii')
  return Buffer.concat([head, c, input == null ? Buffer.alloc(0) : Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8')])
}
const noGitWindows = (dest) =>
  new HostError(say('{dest} is a Windows server without Git for Windows, which Git Control needs there (its sh.exe runs the commands). Install Git for Windows on {dest} (https://gitforwindows.org), then try again.', { dest }))
/** The answer of a command sent through LAUNCH_LINE, in words a person can read. */
export function launched(dest, r) {
  let err = String(r.err || '')
  // the exit code PowerShell wrote last: the one ssh gives can be PowerShell's own. Without it the command did not end
  // by itself there (stopped, or the line dropped), and ssh's code stands
  const end = err.match(/gc-exit:(-?\d+)\s*$/)
  const code = end ? +end[1] : r.code
  if (end) err = err.slice(0, end.index)
  if (/gc-no-git-for-windows/.test(err) && code === NO_GIT_WINDOWS) throw noGitWindows(dest)
  err = err.replace(/#< CLIXML[\s\S]*?(<\/Objs>|$)\s*/g, '')
  // what cmd or Windows says before PowerShell runs comes in the server's code page, not UTF-8: not shown garbled
  if (!end && err.includes('\uFFFD')) err = say("{dest} is a Windows server, and Git Control could not start PowerShell there to run Git for Windows' sh.exe (exit {code}). PowerShell 5.1 comes with Windows: check that it is on PATH for this account.", { dest, code: r.code })
  return { ...r, code: r.code === 255 && !end ? 255 : code, err: err.trim() }
}

// The first command to a host opens the shared connection; the rest wait for it instead of racing
// to open one each. It also says what kind of server it is (see PROBE).
const connecting = new Map()
function connect(dest) {
  let p = connecting.get(dest)
  if (!p) {
    p = ssh([...sshBaseArgs(), dest, PROBE], { timeout: 30_000, what: 'ssh' }).then(async (r) => {
      if (r.spawnError) throw new HostError(r.spawnError.code === 'ENOENT' ? 'ssh was not found on PATH: Git Control needs OpenSSH to work on remote hosts' : r.spawnError.message)
      let kind = serverKind(r.out.toString('utf8'))
      if (!kind && r.code !== 0 && r.code !== 255 && !r.killedFor) r = await ssh([...sshBaseArgs(), dest, 'exit 0'], { timeout: 30_000, what: 'ssh' })
      if (r.code !== 0) throw unreachable(dest, r.killedFor || r.err)
      kinds.set(dest, (kind ||= POSIX))
      return kind
    })
    connecting.set(dest, p)
    // a host that cannot be reached fails fast for a little while instead of making every request wait
    p.catch(() => setTimeout(() => connecting.get(dest) === p && connecting.delete(dest), 20_000).unref?.())
  }
  return p
}

// A command over ssh gets sshd's bare PATH, not the person's: what their Git hooks call (pnpm, a node
// from a version manager) would be missing. A login shell is asked for its PATH; only the PATH is taken,
// between markers, so whatever a profile prints never ends up in a command's output. The shell is
// interactive too (-i): nvm and `pnpm setup` write to ~/.bashrc / ~/.zshrc, which a login shell alone
// does not read (or leaves at once). No tty, so stdin is empty and what the rc files complain about is dropped.
// The answer is kept 30 minutes (a tool installed later is found without a restart); no answer (a shell
// that takes no -l -i, a profile that hangs) is kept 5 minutes, so it is not asked before every command.
const loginPaths = new Map() // dest -> { at, p, ms }
function loginPath(dest) {
  if (kinds.get(dest)?.launch) return '' // cmd or PowerShell: no $SHELL to ask; sh.exe gets Git's own folders first (LAUNCHER)
  const hit = loginPaths.get(dest)
  if (hit && Date.now() - hit.at < hit.ms) return hit.p
  const ask = `"$SHELL" -l -i -c ${shq('printf "\\n<gc-path>%s</gc-path>\\n" "$PATH"')} </dev/null 2>/dev/null`
  const p = ssh([...sshBaseArgs(), dest, ask], { timeout: 8000, what: 'ssh' }).then((r) => pathDirs(r.out.toString('utf8').match(/<gc-path>([^\n]+)<\/gc-path>/)?.[1] || '', 'linux').join(':'), () => '') // absolute folders only: never "." or the repository
  const entry = { at: Date.now(), p, ms: 30 * 60_000 }
  loginPaths.set(dest, entry)
  p.then((v) => v || (entry.ms = 5 * 60_000))
  return p
}

// ---------- shells kept open on a server ----------
//
// Without a shared connection every command logs in again: about 12 round trips, 2.4 s to a server 200 ms
// away. A status poll of 26 repositories is some 200 commands. So a read is sent to a shell that stays open
// there, one command at a time per shell, and costs one round trip. A slot (above) is held for each command, so
// there are never more than MAX_SESSIONS shells to a server. Only reads: a write, or a command with input, still
// gets a login of its own.

const SHELL_IDLE = 5 * 60_000 // as long as ControlPersist keeps a shared connection
const END_MAX = 80 // the longest end mark, in bytes
const idleShells = new Map() // dest -> the open shells with nothing to do, the last used at the end
const allShells = new Set() // every open shell, busy or idle: ended with the worker
// A shell that said nothing for this long may sit on a line that died without a word (the computer slept, a VPN
// went away): its next command must be acknowledged within ANSWER_IN, or the shells of that server are closed and
// the read goes to a new one. 20 s is ServerAliveInterval: a shell used more recently heard from the server since.
// The acknowledgement comes before the command runs, so a slow command is never taken for a dead line, and a
// shell in use pays nothing.
const QUIET = Number(process.env.GIT_CONTROL_SSH_QUIET_MS) || 20_000 // GIT_CONTROL_SSH_QUIET_MS: for tests
const ANSWER_IN = 5000 // one round trip, with room for a slow link
// A server where `ssh <host> sh` gives no working shell (a forced command, no sh): its reads log in each, as
// before, for a while
const NO_SHELLS_FOR = 30 * 60_000
const noShells = new Map() // dest -> until when

let endingShells = false
function endShellsWithWorker() {
  if (endingShells) return
  endingShells = true
  // the worker ends: nothing it started stays (also a shell whose command still runs on the server)
  process.on('exit', () => {
    for (const s of allShells)
      try {
        s.child.kill()
      } catch {}
  })
}
function closeShell(s) {
  s.closing = true
  allShells.delete(s)
  clearTimeout(s.timer)
  const idle = idleShells.get(s.dest) || []
  if (idle.includes(s)) idle.splice(idle.indexOf(s), 1)
  stopProgram(s.child)
  release(s.child) // what it left running there may hold the pipes open
}
/** The line to `dest` dropped: its other idle shells went with it (a network change takes them all). */
function dropShells(dest) {
  for (const s of [...(idleShells.get(dest) || [])]) closeShell(s)
}
/** An idle shell does not keep the worker running. */
const holdShell = (s, on) => [s.child, s.child.stdin, s.child.stdout, s.child.stderr].forEach((h) => (on ? h.ref?.() : h.unref?.()))

function openShell(dest) {
  const launch = kinds.get(dest)?.launch // cmd or PowerShell: sh.exe through LAUNCH_LINE, told to read its stdin
  // a group of its own (Linux, macOS): stopped with the worker on SIGTERM, SIGINT and SIGHUP too (spawnProgram)
  const child = spawnProgram(SSH_BIN, [...sshBaseArgs(), dest, launch ? LAUNCH_LINE : 'sh'], { windowsHide: true, env: baseEnv(), group: true })
  const s = { dest, child, id: randomBytes(16).toString('hex'), count: 0, run: null, answered: false }
  endShellsWithWorker()
  allShells.add(s)
  child.stdout.on('data', (d) => s.run?.out(d))
  child.stderr.on('data', (d) => s.run?.err(d))
  child.stdin.on('error', () => {}) // the line may be gone; `close` says so
  child.on('error', (e) => s.run?.gone(e))
  child.on('close', (code) => {
    // one that ended by itself, not closed by us: the line dropped, and took the other idle shells too
    if (!s.closing && code === 255) dropShells(dest)
    closeShell(s)
    s.run?.gone(null, code)
  })
  if (launch) child.stdin.write(launchInput('exec sh'))
  child.stdin.write('exec 5>&1 6>&2\n') // the shell's own output, for the commands' (see inShell)
  return s
}
function takeShell(dest) {
  const idle = idleShells.get(dest) || []
  while (idle.length) {
    const s = idle.pop()
    clearTimeout(s.timer)
    // timers stand still while the computer sleeps: a shell idle for too long by the clock is not trusted
    if (Date.now() - s.idleAt < SHELL_IDLE) return holdShell(s, true), s
    closeShell(s)
  }
  return openShell(dest)
}
function keepShell(s) {
  if (!idleShells.has(s.dest)) idleShells.set(s.dest, [])
  idleShells.get(s.dest).push(s)
  s.idleAt = Date.now()
  s.timer = setTimeout(closeShell, SHELL_IDLE, s)
  s.timer.unref?.()
  holdShell(s, false)
}

/**
 * Run a command line in an open shell of `dest`; resolves like `collect`, with code 255 when the connection
 * is lost, as ssh exits. The command is a process of its own there, with no input, so it leaves nothing behind
 * for the next one. Its output goes through pipes of its own, read to their end: what it left running in the
 * background cannot print into the next answer. After that comes a mark nobody can guess, on both streams. A
 * command that is stopped (time-out, cancel, too much output) takes its shell with it.
 */
function inShell(dest, cmd, { timeout = 30_000, signal, maxBytes = Infinity, what = 'ssh', keepFirst = false } = {}) {
  let s
  try {
    s = takeShell(dest)
  } catch (e) {
    return Promise.resolve({ code: null, out: Buffer.alloc(0), err: '', killedFor: null, capped: false, spawnError: e })
  }
  const mark = `${s.id}-${++s.count}:`
  const fresh = !s.answered
  const quiet = s.idleAt != null && Date.now() - s.idleAt > QUIET
  // the shell says it got the command before running it: what comes before that on a new shell (a profile
  // that prints) is not the command's output
  const ack = Buffer.from(`${mark}+`)
  let pre = Buffer.alloc(0) // null once the shell said it got the command
  return new Promise((resolve) => {
    // one stream up to its mark: `end` is the exit code once the mark came
    const until = () => {
      const chunks = []
      let size = 0
      let tail = Buffer.alloc(0)
      const re = new RegExp(`${mark}(\\d+)\\.$`)
      const u = {
        end: null,
        add(d) {
          chunks.push(d)
          size += d.length
          tail = Buffer.concat([tail, d.subarray(-END_MAX)]).subarray(-END_MAX)
          const m = tail.toString('latin1').match(re) // the mark is the last thing sent
          if (m) [u.end, size] = [+m[1], size - m[0].length]
        },
        size: () => size,
        /** The bytes that are output for sure: without an end that may be the start of the mark. */
        sure() {
          const t = tail.toString('latin1')
          const at = t.lastIndexOf(mark)
          if (at >= 0 && /^\d*$/.test(t.slice(at + mark.length))) return size - (t.length - at)
          for (let k = Math.min(mark.length - 1, t.length); k > 0; k--) if (t.endsWith(mark.slice(0, k))) return size - k
          return size
        },
        bytes: () => Buffer.concat(chunks).subarray(0, size)
      }
      return u
    }
    const out = until()
    const err = until()
    const finish = (r, reuse) => {
      if (!s.run) return
      s.run = null
      clearTimeout(timer)
      clearTimeout(silence)
      signal?.removeEventListener('abort', onAbort)
      if (reuse) keepShell(s)
      else closeShell(s)
      resolve({ code: null, out: out.bytes(), err: err.bytes().toString('utf8').trim(), killedFor: null, capped: false, spawnError: null, ...r })
    }
    const stop = (why) => finish({ killedFor: why }, false)
    const tooLarge = (reuse) => finish(keepFirst ? { out: out.bytes().subarray(0, maxBytes), capped: true } : { killedFor: say('{command} output too large', { command: what }) }, reuse)
    const timer = setTimeout(() => {
      // a new shell that never answered: this server gets a login per read again, not one wait per shell
      if (fresh && pre) noShells.set(dest, Date.now() + NO_SHELLS_FOR)
      stop(say('{command} timed out after {n} s', { command: what, n: Math.round(timeout / 1000) }))
    }, timeout)
    // quiet for a while and no answer now: a line that died without a word. Read again in a new shell
    const silence = quiet && setTimeout(() => (dropShells(dest), finish({ code: 255, err: 'no answer' }, false)), ANSWER_IN)
    const onAbort = () => stop(say('{command} was canceled', { command: what }))
    const done = () => {
      if (out.end === null || err.end === null) return
      if (out.size() > maxBytes) tooLarge(true)
      else finish({ code: out.end }, true)
    }
    s.run = {
      out(d) {
        if (pre) {
          pre = pre.length ? Buffer.concat([pre, d]) : d
          const at = pre.indexOf(ack)
          if (at < 0) return void (pre.length > 65536 && (pre = pre.subarray(-ack.length)))
          clearTimeout(silence)
          s.answered = true
          d = pre.subarray(at + ack.length)
          pre = null
          if (!d.length) return
        }
        out.add(d)
        if (out.end === null && out.sure() > maxBytes) tooLarge(false)
        else done()
      },
      err: (d) => (err.add(d), done()),
      gone: (e, code) => {
        // a new shell that ended before its first answer, but not as a dropped line does (255): no shell there
        // (a forced command, no sh). This read and the next ones log in each, as before
        if (!e && fresh && pre && code != null && code !== 255) return noShells.set(dest, Date.now() + NO_SHELLS_FOR), finish({ fallback: true }, false)
        finish(e ? { spawnError: e } : { code: 255 }, false)
      }
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    // 5 and 6 are the shell's own output and errors, 3 brings the exit code; the command itself gets none of them
    const piped = `{ { { sh -c ${shq(cmd)} </dev/null 3>&- 5>&- 6>&-; echo $? >&3; } | cat >&5; } 2>&1 | cat >&6; } 3>&1`
    s.child.stdin.write(`printf %s '${mark}+'; c=$(${piped}); printf %s "${mark}$c."; printf %s "${mark}$c." >&2\n`)
  })
}

/**
 * Run a shell command line on `host`; resolves like `collect`. With `again` (a read, which changes nothing
 * there) a connection that drops under the command (ssh exits 255: a shared connection dead after the
 * computer slept, a network that blinked) is opened again and the command sent once more, instead of an error
 * for a host that answers. A write is never sent twice: it may have been done before the line dropped.
 */
export async function remote(host, cmd, opts = {}) {
  const { signal, again, ...rest } = opts
  if (signal?.aborted) throw cancelled()
  const dest = sshDestination(await unless(resolveDestination(host), signal))
  for (let tries = again ? 2 : 1; ; ) {
    const line = connect(dest)
    const kind = await unless(line, signal)
    hostKinds.set(host, kind)
    const lp = await unless(loginPath(dest), signal)
    const release = await slot(dest, signal)
    try {
      if (signal?.aborted) throw cancelled()
      const there = lp ? `env PATH=${shq(lp)} sh -c ${shq(cmd)}` : cmd
      const shell = again && rest.input == null && keepsShells(kind) && !(noShells.get(dest) > Date.now())
      let r = shell ? await inShell(dest, there, { ...rest, signal }) : null
      if (!r || r.fallback) r = kind.launch ? launched(dest, await ssh([...sshBaseArgs(), dest, LAUNCH_LINE], { ...rest, input: launchInput(there, rest.input), signal })) : await ssh([...sshBaseArgs(), dest, there], { ...rest, signal })
      if (r.code === 255 && !r.killedFor && !r.capped) {
        // the connection this command used dropped: opened again next time. Only that one: another command may
        // have opened a new one already, and a host that refused keeps its pause
        if (connecting.get(dest) === line) connecting.delete(dest)
        if (--tries > 0) continue
        throw dropped(dest, r.err, !again)
      }
      return r
    } finally {
      release()
    }
  }
}

/** A command line for `bin args…` in `cwd` with `env`, for a remote login shell. */
export function commandLine(bin, args, { cwd, env = {} } = {}) {
  const words = ['env', ...Object.entries(env).filter(([, v]) => v != null).map(([k, v]) => shq(`${k}=${v}`)), bin, ...args.map(shq)]
  return (cwd ? `cd ${shq(cwd)} && ` : '') + words.join(' ')
}
/** A POSIX sh script with arguments, whatever the remote login shell is. */
const sh = (script, ...args) => `sh -c ${shq(script)} sh ${args.map(shq).join(' ')}`

async function remoteOk(cmd, opts) {
  const r = await remote(currentHost(), cmd, opts)
  if (r.code !== 0) throw Object.assign(new HostError(r.killedFor || r.err || say('exit {code}', { code: r.code })), { exitCode: r.code })
  return r.out
}

// ---------- files, wherever the current request runs ----------

const notFound = (p) => Object.assign(new Error(`ENOENT: no such file or directory, '${p}'`), { code: 'ENOENT' })

// O_NOFOLLOW: opening a symlink fails (ELOOP) instead of writing to where it points
const NO_FOLLOW_WRITE = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW ?? 0)
const symlinkRefused = (p) => new HostError(say('{path} is a symbolic link; Git Control does not write through it', { path: p }))

export const fsx = {
  async exists(p) {
    if (!currentHost()) return fs.existsSync(p)
    return (await remote(currentHost(), sh('test -e "$1"', p), { again: true })).code === 0
  },
  /** Names in a folder; [] when it does not exist. */
  async readdir(p) {
    if (!currentHost()) return fs.existsSync(p) ? fs.readdirSync(p) : []
    const out = await remoteOk(sh('[ -d "$1" ] || exit 0; cd "$1" && for f in * .[!.]* ..?*; do [ -e "$f" ] || [ -L "$f" ] && printf "%s\\0" "$f"; done; exit 0', p), { again: true })
    return out.toString('utf8').split('\0').filter(Boolean)
  },
  /** File size in bytes. */
  async size(p) {
    if (!currentHost()) {
      const st = fs.statSync(p)
      if (!st.isFile()) throw notFound(p)
      return st.size
    }
    const r = await remote(currentHost(), sh('[ -f "$1" ] || exit 3; wc -c < "$1"', p), { again: true })
    if (r.code === 3) throw notFound(p)
    if (r.code !== 0) throw new HostError(r.killedFor || r.err || say('could not stat {path}', { path: p }))
    const n = Number(r.out.toString('utf8').trim())
    if (!Number.isFinite(n)) throw new HostError(say('could not stat {path}', { path: p }))
    return n
  },
  /** File contents: a string with `encoding`, else a Buffer. */
  async read(p, encoding) {
    if (!currentHost()) return fs.readFileSync(p, encoding)
    const r = await remote(currentHost(), sh('[ -f "$1" ] || exit 3; cat -- "$1"', p), { maxBytes: 64 * 1024 * 1024, again: true })
    if (r.code === 3) throw notFound(p)
    if (r.code !== 0) throw new HostError(r.killedFor || r.err || say('could not read {path}', { path: p }))
    return encoding ? r.out.toString(encoding) : r.out
  },
  /**
   * Write a file, never through a symlink: a repository can commit Git.control or .gitignore as a link,
   * and following it would overwrite a file outside the working tree.
   */
  async write(p, data) {
    if (!currentHost()) {
      // Windows has no O_NOFOLLOW, so the open below would follow a link there: look first
      if (fs.constants.O_NOFOLLOW === undefined && fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw symlinkRefused(p)
      try {
        return fs.writeFileSync(p, data, { flag: NO_FOLLOW_WRITE })
      } catch (e) {
        if (e.code === 'ELOOP' || (e.code === 'EEXIST' && fs.lstatSync(p).isSymbolicLink())) throw symlinkRefused(p)
        throw e
      }
    }
    const r = await remote(currentHost(), sh('[ -L "$1" ] && exit 4; cat > "$1"', p), { input: data })
    if (r.code === 4) throw symlinkRefused(p)
    if (r.code !== 0) throw new HostError(r.killedFor || String(r.err || '').trim() || say('could not write {path}', { path: p }))
  },
  /**
   * Add to the end of a file (made when missing), never through a symlink. What is there is never rewritten, so a
   * write cut off part way (a full disk, a lost connection) leaves the old lines whole, and the file keeps its mode,
   * its line endings and whether it ended with a line break.
   */
  async append(p, data) {
    if (!currentHost()) {
      if (fs.constants.O_NOFOLLOW === undefined && fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw symlinkRefused(p)
      try {
        return fs.appendFileSync(p, data, { flag: fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW ?? 0) })
      } catch (e) {
        if (e.code === 'ELOOP') throw symlinkRefused(p)
        throw e
      }
    }
    const r = await remote(currentHost(), sh('[ -L "$1" ] && exit 4; cat >> "$1"', p), { input: data })
    if (r.code === 4) throw symlinkRefused(p)
    if (r.code !== 0) throw new HostError(r.killedFor || String(r.err || '').trim() || say('could not write {path}', { path: p }))
  },
  /**
   * Replace a file whole without a moment where it is cut short: written beside it, then renamed over it, keeping
   * its mode. Never through (or over) a symlink.
   */
  async replace(p, data) {
    if (!currentHost()) {
      const st = fs.lstatSync(p, { throwIfNoEntry: false })
      if (st?.isSymbolicLink()) throw symlinkRefused(p)
      const tmp = `${p}.gitx-${process.pid}-${Date.now()}`
      try {
        fs.writeFileSync(tmp, data, { flag: 'wx', mode: st ? st.mode & 0o7777 : 0o666 })
        if (st) fs.chmodSync(tmp, st.mode & 0o7777)
        fs.renameSync(tmp, p)
      } catch (e) {
        fs.rmSync(tmp, { force: true })
        throw e
      }
      return
    }
    const script = '[ -L "$1" ] && exit 4; t="$1.gitx-$$"; if [ -e "$1" ]; then cp -p -- "$1" "$t" || { rm -f -- "$t"; exit 1; }; fi; cat > "$t" && mv -f -- "$t" "$1" || { rm -f -- "$t"; exit 1; }'
    const r = await remote(currentHost(), sh(script, p), { input: data })
    if (r.code === 4) throw symlinkRefused(p)
    if (r.code !== 0) throw new HostError(r.killedFor || String(r.err || '').trim() || say('could not write {path}', { path: p }))
  },
  async mkdirp(p) {
    if (!currentHost()) return void fs.mkdirSync(p, { recursive: true })
    await remoteOk(sh('mkdir -p -- "$1"', p))
  },
  async rm(p, { recursive = false } = {}) {
    if (!currentHost()) return fs.rmSync(p, { recursive, force: true })
    await remoteOk(sh(recursive ? 'rm -rf -- "$1"' : 'rm -f -- "$1"', p))
  },
  /** The real path, symlinks resolved; for a path that does not exist yet, of its nearest existing folder. */
  async realpath(p) {
    if (!currentHost()) {
      let dir = p
      const rest = []
      while (!fs.existsSync(dir)) {
        rest.unshift(path.basename(dir))
        const up = path.dirname(dir)
        if (up === dir) break
        dir = up
      }
      return path.join(fs.realpathSync(dir), ...rest)
    }
    const script = [
      'p=$1; rest=',
      'while [ ! -e "$p" ] && [ ! -L "$p" ]; do rest="/${p##*/}$rest"; p=${p%/*}; [ -n "$p" ] || p=/; done',
      'r=$(readlink -f -- "$p" 2>/dev/null || realpath -- "$p" 2>/dev/null) || r=',
      '[ -n "$r" ] || { [ -d "$p" ] && r=$(cd -P -- "$p" && pwd -P); }',
      '[ -n "$r" ] || r=$p',
      // a Windows server's "D:/…" comes back as Git's sh writes it ("/d/…"): in the form it was asked in
      'case $1 in [A-Za-z]:/*) r=$(cygpath -m -- "$r" 2>/dev/null || printf %s "$r") ;; esac',
      'printf "%s%s" "${r%/}" "$rest"'
    ].join('\n')
    const out = (await remoteOk(sh(script, p), { again: true })).toString('utf8')
    return out || '/'
  },
  /** Set a file's modification time to now; never through a link, never creating the file. */
  async touch(p) {
    if (!currentHost()) {
      if (fs.lstatSync(p).isSymbolicLink()) throw symlinkRefused(p)
      const now = new Date()
      return fs.utimesSync(p, now, now)
    }
    const r = await remote(currentHost(), sh('[ -L "$1" ] && exit 4; [ -f "$1" ] || exit 3; touch -c -- "$1"', p))
    if (r.code === 4) throw symlinkRefused(p)
    if (r.code === 3) throw notFound(p)
    if (r.code !== 0) throw new HostError(r.killedFor || String(r.err || '').trim() || say('could not touch {path}', { path: p }))
  },
  /** What is at a path, links not followed: 'file', 'dir', 'link', 'other' or null. */
  async kind(p) {
    if (!currentHost()) {
      let st
      try {
        st = fs.lstatSync(p)
      } catch {
        return null
      }
      return st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other'
    }
    const out = await remoteOk(sh('if [ -L "$1" ]; then echo link; elif [ -d "$1" ]; then echo dir; elif [ -f "$1" ]; then echo file; elif [ -e "$1" ]; then echo other; fi; exit 0', p), { again: true })
    return out.toString('utf8').trim() || null
  },
  /**
   * Which of these names under `top` are folders (not links): one look for all of them, one command on a server,
   * where the names stay relative so the command line is no longer than the git command that follows.
   */
  async dirs(top, names) {
    if (!names.length) return []
    if (!currentHost())
      return names.filter((n) => {
        try {
          return fs.lstatSync(path.join(top, n)).isDirectory()
        } catch {
          return false
        }
      })
    const out = await remoteOk(sh('cd "$1" || exit 3; shift; for p in "$@"; do if [ -d "$p" ] && [ ! -L "$p" ]; then printf "%s\\0" "$p"; fi; done; exit 0', top, ...names), { again: true })
    return out.toString('utf8').split('\0').filter(Boolean)
  },
  /**
   * Delete the regular files of `dir` (links never followed, sub-folders left) whose names end in `suffix`
   * and that were last modified more than `olderThanMs` ago, except `keep`. A file `remove` cannot delete
   * is left and listed in `failed`.
   */
  async prune(dir, suffix, olderThanMs, keep, remove = fsx.rm) {
    const P = hpath()
    const cutoff = Date.now() - olderThanMs
    let old = []
    if (!currentHost()) {
      for (const n of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        if (!n.endsWith(suffix)) continue
        const st = fs.lstatSync(P.join(dir, n), { throwIfNoEntry: false })
        if (st?.isFile() && st.mtimeMs < cutoff) old.push(P.join(dir, n))
      }
    } else {
      // seconds since 1970 and the path, one per line: GNU stat, else BSD stat
      const script = 'find "$1" -maxdepth 1 -type f -name "*$2" -exec stat -c "%Y %n" {} + 2>/dev/null || find "$1" -maxdepth 1 -type f -name "*$2" -exec stat -f "%m %N" {} +; exit 0'
      const out = (await remoteOk(sh(script, dir, suffix))).toString('utf8')
      for (const line of out.split('\n')) {
        const m = /^(\d+) (.+)$/.exec(line)
        if (m && m[2].endsWith(suffix) && P.dirname(m[2]) === dir.replace(/\/+$/, '') && +m[1] * 1000 < cutoff) old.push(m[2])
      }
    }
    const removed = []
    const failed = []
    for (const f of old) {
      if (f === keep) continue
      try {
        await remove(f)
        removed.push(f)
      } catch {
        failed.push(f)
      }
    }
    return { removed, failed }
  },
  /** A new private folder in the temp folder. */
  async mkdtemp(prefix) {
    if (!currentHost()) return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
    return (await remoteOk(sh('mktemp -d "${TMPDIR:-/tmp}/$1XXXXXX"', prefix))).toString('utf8').trim()
  }
}

// ---------- finding repositories on a host ----------

/** The checked-out branch of each repository folder on the current host, in one command ('' when none). */
export async function branchesOf(dirs, budget = 10_000) {
  const names = []
  // 50 repositories a command. One budget covers the whole lookup: when it runs out, the local ssh running is
  // stopped and any request still waiting for a connection or a session slot is dropped, so a slow or stalled
  // server costs the list at most that and holds none of our session slots after (a git stuck on the server
  // itself is not stopped there). The paths go on stdin, one a line, read by plain sh, so none makes the
  // command line too long; a path with a line break in it gets no branch
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), budget)
  try {
    for (let i = 0; i < dirs.length && !stop.signal.aborted; i += 50) {
      const part = dirs.slice(i, i + 50)
      const asked = part.filter((d) => !d.includes('\n'))
      const out = await remoteOk(sh('while IFS= read -r d; do printf "%s\\0" "$(git -c safe.bareRepository=explicit -C "$d" branch --show-current 2>/dev/null)"; done'), { input: asked.map((d) => d + '\n').join(''), timeout: budget, signal: stop.signal, again: true }).then((b) => b.toString('utf8').split('\0'), () => null)
      // a server that fails a command (or runs out of time) is not asked again: the rest get no branch, and what a
      // stopped command still printed is not taken
      if (!out || stop.signal.aborted) break
      const got = new Map(asked.map((d, k) => [d, out[k] || '']))
      names.push(...part.map((d) => got.get(d) ?? ''))
    }
  } finally {
    clearTimeout(timer)
  }
  return dirs.map((_, k) => names[k] ?? '')
}

/** Folders skipped while looking for repositories: dependencies, caches and hidden folders. */
const SKIP = ['node_modules', 'vendor', 'venv', '__pycache__', 'site-packages', 'Library', 'snap']

/**
 * The Git repositories (main folders and linked worktrees) under `roots` on the current host, at most
 * `depth` levels down. "~" and "~/…" are the remote home. Dependency and hidden folders are skipped.
 */
export async function findRepos(roots, depth = 4) {
  const host = currentHost()
  if (!host) throw new Error('findRepos needs a remote host') // a programming error: the panel only asks with a server; never shown, so not translated
  const prune = SKIP.map((n) => `-name ${shq(n)}`).join(' -o ')
  const script = [
    'd=$1; shift',
    'for root in "$@"; do',
    // through LAUNCH_LINE on Windows, the home folder as Git for Windows writes paths ("C:/Users/…"), not sh ("/c/…")
    'h=$HOME; [ -n "$GC_WINDOWS" ] && h=$(cygpath -m -- "$HOME" 2>/dev/null || printf %s "$HOME")',
    '  case $root in "~") root=$h ;; "~/"*) root=$h/${root#"~/"} ;; esac',
    '  [ -d "$root" ] || continue',
    '  find -H "$root" -maxdepth "$d" \\( ! -path "$root" \\( ' + prune + " -o \\( -name '.*' ! -name .git \\) \\) \\) -prune -o -name .git -print -prune 2>/dev/null",
    'done | head -n 2000',
    'exit 0'
  ].join('\n')
  const r = await remote(host, sh(script, String(Math.max(1, Math.min(8, +depth || 4))), ...roots), { timeout: 60_000, again: true })
  if (r.code !== 0) throw new HostError(r.killedFor || r.err || say('could not list repositories (exit {code})', { code: r.code }))
  const dirs = new Set()
  for (const line of r.out.toString('utf8').split('\n')) if (line.endsWith('/.git')) dirs.add(line.slice(0, -5))
  return [...dirs].sort()
}

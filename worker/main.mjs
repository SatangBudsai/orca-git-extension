// Git Control worker: runs git for the panel. No dependencies, plain Node.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import fsp from 'node:fs/promises'
import { StringDecoder } from 'node:string_decoder'
import os from 'node:os'
import path from 'node:path'
import { baseEnv, collect as collectProc, stopProgram, release, STOP_GRACE, findProgram, forgetPrograms, pathDirs, pathOf, programPath, spawnProgram, terminalCommand, commandLine, currentHost, fsx, hostKey, hpath, inRepo, isLocator, locator, onHost, parseLocator, remote, findRepos, branchesOf, HostError, setDestinationResolver, sshDestination, sshConfigAlias, sshConfigAliases, sshResolve, toLocator, driveSlashes } from './hosts.mjs'
import { say, tr, trSaid, setLang, langTag, opInProgress } from './texts.mjs'

// Round 9q, item 1: the words the runtime itself gave (Node, undici) are marked, so the panel puts only those in its own
// words; git's, a hook's, an editor's and the forge's words are never marked and never rewritten
const RT = '\u2063'
const runtimeSaid = (m) => `${RT}${String(m ?? '').split(RT).join('')}${RT}`
// Orca starts workers with a minimal environment: git and the Orca CLI get it with the missing folders filled in
const BASE_ENV = baseEnv()

const NET_TIMEOUT = 110_000 // panel requests time out at 120 s
const LOCAL_TIMEOUT = 30_000

/**
 * Any address in a text with its login hidden: scheme://user:password@host becomes scheme://•••@host. A password
 * may hold a "/" (written unescaped): after "user:", everything up to the "@" is the password, unless it is a port
 * followed by a path (https://host:8080/a@b is a host, a port and a path).
 * A login may be long (a token of a few thousand characters); the scan below still takes linear time.
 */
export const maskLogin = (text) => replaceLogins(text, () => '•••')
export const LOGIN_MAX = 4096
/**
 * Each login inside an address, as [start, after "scheme://", after "@"]: what the expression
 * \b(scheme://)(?:user:(?!port followed by a path)password|login)@ finds, each part up to LOGIN_MAX
 * characters, found by hand: a run of characters is read once and its end reused by the next address in
 * it, so a long odd text (a diff) takes linear time.
 */
export function loginSpans(text) {
  const spans = []
  const ends = {} // class -> [start, end] of the last run read
  const run = (cls, re, i) => {
    const c = ends[cls]
    if (c && i >= c[0] && i <= c[1]) return c[1]
    let j = i
    while (j < text.length && re.test(text[j])) j++
    ends[cls] = [i, j]
    return j
  }
  const user = /[^\s/@:]/, pass = /[^\s@]/, login = /[^\s/@]/, digit = /\d/
  const scheme = /\b[a-z][a-z0-9+.-]{0,31}:\/\//gi
  for (let m; (m = scheme.exec(text)); ) {
    const q = m.index + m[0].length
    let end = -1
    const u = run('u', user, q)
    if (u - q <= LOGIN_MAX && text[u] === ':') {
      const d = run('d', digit, u + 1)
      const port = d - u - 1 <= 5 && (d === text.length || /[/?#\s]/.test(text[d]))
      const p = run('p', pass, u + 1)
      if (!port && p - u - 1 <= LOGIN_MAX && text[p] === '@') end = p + 1
    }
    if (end < 0) {
      const l = run('l', login, q)
      if (l > q && l - q <= LOGIN_MAX && text[l] === '@') end = l + 1
    }
    if (end < 0) scheme.lastIndex = m.index + 1
    else spans.push([m.index, q, end]), (scheme.lastIndex = end)
  }
  return spans
}
/** The text with each login of an address replaced by what `as(login, scheme)` gives. */
function replaceLogins(text, as) {
  text = String(text)
  let out = ''
  let at = 0
  for (const [s, q, e] of loginSpans(text)) out += text.slice(at, q) + as(text.slice(q, e - 1), text.slice(s, q)) + '@', (at = e)
  return out + text.slice(at)
}
/**
 * For a text whose answer is written back (Resolve with AI): each login replaced by its own placeholder (the
 * same login the same one, with a random part), and `restore` that puts them back in the answer. `restore`
 * throws when a placeholder is missing, changed or added, so a spoiled answer is never written.
 */
export function hideLogins(text) {
  const tag = randomBytes(4).toString('hex')
  const ids = new Map()
  const hidden = replaceLogins(text, (login) => {
    if (!ids.has(login)) ids.set(login, `LOGIN_${ids.size + 1}_${tag}`)
    return ids.get(login)
  })
  const back = new Map([...ids].map(([l, id]) => [id, l]))
  // the lines outside the conflicts are kept by any resolution: their placeholders must all come back
  const kept = hidden.replace(/^<<<<<<< [^]*?^>>>>>>> .*$/gm, '')
  const lookalikes = (t) => (t.replace(new RegExp(`LOGIN_\\d+_${tag}`, 'g'), '').match(/LOGIN_\d+_/gi) || []).length
  const restore = (answer) => {
    // ours, but not exactly one we gave followed by its "@": changed, or made up
    for (const m of answer.matchAll(new RegExp(`LOGIN[\\W_]*\\d*[\\W_]*${tag}.?`, 'gi'))) if (!back.has(m[0].slice(0, -1)) || !m[0].endsWith('@')) throw new Error('changed')
    // a placeholder with its code cut or changed: more such look-alikes than the file had
    if (lookalikes(answer) > lookalikes(hidden)) throw new Error('changed')
    for (const id of back.keys()) if (kept.includes(id) && !answer.includes(id)) throw new Error('dropped')
    if (answer.split('•••@').length > hidden.split('•••@').length) throw new Error('masked')
    return answer.replace(new RegExp(`LOGIN_\\d+_${tag}`, 'g'), (id) => back.get(id))
  }
  return { hidden, restore, count: ids.size }
}
class GitError extends Error {
  constructor(message) {
    super(maskLogin(message))
    this.code = 'action_failed'
  }
}

/**
 * Run git and resolve with stdout; rejects with stderr on a non-zero exit unless `okCodes` allows it. When another git (an agent in a terminal, an editor) holds the repository lock for a
 * moment, wait and try again instead of failing.
 */
async function git(cwd, args, opts = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await gitOnce(cwd, args, opts)
    } catch (e) {
      if (attempt < 4 && /index\.lock': File exists|Unable to create '.*\.lock'/.test(e.message)) {
        await new Promise((res) => setTimeout(res, 250 * (attempt + 1)))
        continue
      }
      throw e
    }
  }
}

/** The last git commands, newest last, for the command log; anything that looks like a secret is masked. */
const CMD_LOG = []
const QUIET_GIT = new Set(['diff-tree', 'status', 'log', 'rev-parse', 'for-each-ref', 'show', 'diff', 'config', 'rev-list', 'cat-file', 'ls-files', 'name-rev', 'worktree', 'stash', 'remote', 'reflog', 'branch', 'tag', 'merge-base', 'ls-tree', 'blame', 'check-ignore', 'credential', 'var', 'symbolic-ref', 'describe', 'shortlog', 'count-objects', 'merge-file', 'hash-object', 'ls-remote'])
const SECRET = /(token|password|passwd|secret|authorization|private-token|extraheader)/i
function logCmd(args, code, ms, host) {
  // our own plumbing (-c core.editor=true, the rebase plan's sequence editor) is not what the person ran
  const plain = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c' && /^(core\.editor|sequence\.editor)=/.test(args[i + 1] || '')) i++
    else plain.push(args[i])
  }
  args = plain
  const shown = args.map((a) => maskLogin(SECRET.test(a) ? a.replace(/=.*/, '=•••') : a))
  CMD_LOG.push({ at: Date.now(), host: host || undefined, cmd: 'git ' + shown.map((a) => (/[\s"']/.test(a) ? JSON.stringify(a) : a)).join(' '), code, ms })
  if (CMD_LOG.length > 150) CMD_LOG.splice(0, CMD_LOG.length - 150)
}
/**
 * Git takes GIT_EDITOR and GIT_SEQUENCE_EDITOR before `-c core.editor` / `-c sequence.editor` (git-var(1)),
 * so one set where Orca started, or in a server's login shell, would win over ours (GIT_EDITOR=false
 * stopped Commit merge; vim or `code --wait` would be opened). Our editor goes in both places.
 * Only the leading `-c` pairs count: they are git's own options, not a message or a path further on.
 */
const EDITOR_VARS = { 'core.editor': 'GIT_EDITOR', 'sequence.editor': 'GIT_SEQUENCE_EDITOR' }
function editorEnv(args) {
  const env = {}
  for (let i = 0; args[i] === '-c'; i += 2) {
    const m = /^(core\.editor|sequence\.editor)=([\s\S]*)$/.exec(args[i + 1] || '')
    if (m) env[EDITOR_VARS[m[1]]] = m[2]
  }
  return env
}
/**
 * Git commands that, when stopped, are stopped with what they started (on Windows the real git behind
 * Git's cmd\git.exe, git-remote-https, ssh). Each was run as the worker runs it (GIT_OPTIONAL_LOCKS=0,
 * LC_ALL=C) in a repository whose file times had changed, and wrote nothing in .git: no index refresh,
 * no lock file. `diff` is not here: it refreshes .git/index even so. Any other git gets `kill()` only, as
 * before: on Windows the real git goes on behind Git's cmd\git.exe and cleans up after itself, where a
 * hard stop in the middle of a write would leave index.lock.
 * The network ones are here too, because they hang on the network, not on a write. A hard stop of
 * `fetch` can leave a temporary pack (.git/objects/pack/tmp_pack_*, which gc removes) and, only in the
 * short moment it updates refs, a ref's .lock; `push` the same for the remote-tracking refs it updates
 * at the end. That is still better than git and its git-remote-https or ssh going on for as long as the
 * server holds them, with our answer waiting.
 */
const GIT_STOP_TREE = new Set(['status', 'log', 'rev-parse', 'for-each-ref', 'show', 'diff-tree', 'cat-file', 'ls-files', 'ls-tree', 'name-rev', 'blame', 'check-ignore', 'check-attr', 'merge-base', 'rev-list', 'describe', 'shortlog', 'count-objects', 'grep', 'ls-remote', 'fetch', 'push'])
/** The ones of those that only read: safe to send again when the line to a server drops under them (not fetch, push). */
const GIT_READS = new Set([...GIT_STOP_TREE].filter((c) => c !== 'fetch' && c !== 'push'))
/**
 * Whether a whole git command line only reads, so it may be sent again when the line to a server drops (and
 * a lost answer is not called a change). By the whole line, not the first word: `stash list` reads, `stash pop`
 * writes. Anything not known to read counts as a write. `diff` may refresh the index; sent twice that does no harm.
 */
export function gitReadsOnly(args) {
  let i = 0
  while (args[i] === '-c') i += 2
  if (args[i] === '--literal-pathspecs') i++
  const sub = args[i]
  const rest = args.slice(i + 1).map(String)
  const has = (...f) => rest.some((a) => f.includes(a))
  const words = rest.filter((a) => !a.startsWith('-'))
  if (GIT_READS.has(sub) || sub === 'diff' || sub === 'version' || sub === 'var') return true
  switch (sub) {
    case 'config': // --get…, --list; never with a value or --unset, --add, --replace-all, --rename-section…
      return has('--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l') && !rest.some((a) => /^--(unset|add|replace|rename|remove|edit)/.test(a))
    case 'stash':
      return words[0] === 'list' || words[0] === 'show'
    case 'worktree':
      return words[0] === 'list'
    case 'remote': // `remote`, `remote -v`, `remote get-url <name>`
      return words.length === 0 || words[0] === 'get-url'
    case 'branch': // --list, --show-current, --merged/--contains with only the commit they take
      return has('--show-current') || (has('--list', '--merged', '--no-merged', '--contains') && !rest.some((a) => /^-([dDmMcC]|-delete|-move|-copy|-set-upstream|-unset-upstream|-edit-description|-track|-force)/.test(a)) && words.length <= 1)
    case 'tag':
      return has('--list', '-l') && !has('-d', '--delete', '-a', '-s', '-m', '-f')
    case 'reflog': // showing it; never expire or delete
      return !['expire', 'delete', 'drop', 'write'].includes(words[0])
    case 'symbolic-ref': // reading one name; two names would set it
      return words.length === 1 && !has('-d', '--delete', '-m')
    case 'submodule':
      return words[0] === 'status'
    case 'hash-object':
      return !has('-w')
    case 'merge-file':
      return has('-p', '--stdout')
    case 'format-patch':
      return has('--stdout')
    default:
      return false
  }
}
/** The git command itself, past a leading `--literal-pathspecs` (a read stays a quiet read with it). */
const gitSub = (args) => (args[0] === '--literal-pathspecs' ? args[1] : args[0])
/**
 * One git command in `cwd`. Where this machine's git does not apply safe.bareRepository itself (before 2.38, or a
 * version that cannot be read), bareRule first checks that git did not find a bare repository there by itself
 * (see below); until that is known, nothing else runs there. Git 2.38+ decides on its own: no question per folder.
 */
function gitOnce(cwd, args, opts = {}) {
  if (!cwd || NO_REPO_GIT.has(gitSub(args)) || BASE_ENV.GIT_DIR) return gitRun(cwd, args, opts)
  return gitAppliesBareRule().then((own) => (own ? gitRun(cwd, args, opts) : bareRule(cwd).then(() => gitRun(cwd, args, opts))))
}
/** "git version 2.39.5 (Apple Git-154)", "git version 2.49.0.windows.1": 2.38 or later applies the rule itself. */
export function gitVersionApplies(text) {
  const m = /^git version (\d+)\.(\d+)/.exec(String(text || '').trim())
  return !!m && (+m[1] > 2 || (+m[1] === 2 && +m[2] >= 38))
}
// per machine (this computer, each server): whether its git applies the rule itself, asked once with `git version`
// and kept for the session; a server's is asked again after its connection was lost, and an answer that failed
// is not kept (that one command then follows the rule)
const gitVersions = new Map()
function gitAppliesBareRule() {
  const k = hostKey('git-version')
  let p = gitVersions.get(k)
  if (!p) {
    p = (testHooks.gitVersion ? Promise.resolve(testHooks.gitVersion()) : gitRun(null, ['version'], { timeout: 8000 })).then(gitVersionApplies, (e) => {
      if (gitVersions.get(k) === p) gitVersions.delete(k)
      return false
    })
    gitVersions.set(k, p)
  }
  return p
}
/** A server's connection was lost: its git may be another one when it is back. */
const forgetGitVersion = (e) => {
  if (currentHost() && e instanceof HostError && /Could not reach/.test(e.message)) gitVersions.delete(hostKey('git-version'))
  throw e
}
// commands that open no repository, and rev-parse, which runs nothing from a repository's config (the rule
// itself asks with it)
const NO_REPO_GIT = new Set(['init', 'clone', 'version', '--version', 'rev-parse'])

/**
 * The rule of safe.bareRepository=explicit, on every git version (gitRun sets it; git 2.38+ applies it itself,
 * an older one ignores the setting): a bare repository is used only when named with --git-dir or GIT_DIR, never
 * one git finds by itself because the folder is in it. As git, it allows a git dir that is or is inside a .git
 * folder (a submodule's under .git/modules, a linked worktree's under .git/worktrees); a worktree of a bare
 * repository is found through its .git file and is not in the git dir. Asked once per folder with one rev-parse,
 * which runs nothing from the config, and the folder's real path where that git dir is not a .git one; a refusal
 * is kept, a failed or timed-out answer is not (the next command asks again, and none runs until it is known);
 * a folder that is no repository is asked again after a minute.
 */
const bareChecked = new Map()
const BARE_REFUSED = /cannot use bare repository/
function bareRule(cwd) {
  const k = hostKey(cwd)
  const hit = bareChecked.get(k)
  if (hit && !(hit.until && Date.now() > hit.until)) return hit.p
  const entry = { until: 0 }
  entry.p = (testHooks.bareAnswer?.(cwd) ?? gitRun(cwd, ['rev-parse', '--is-inside-git-dir', '--absolute-git-dir'], { timeout: 8000 })).then(
    async (out) => {
      const [inside, abs] = gitLines(out)
      if (!abs) return
      const a = abs.replace(/\\/g, '/')
      if (a.endsWith('/.git') || a.includes('/.git/')) return
      // found by itself: the folder is that git dir or inside it (older git says --is-inside-git-dir false
      // there when its config names a core.worktree, so the folder's real path decides as well)
      const fold = (x) => { const y = String(x).replace(/\\/g, '/').replace(/\/+$/, ''); return currentHost() || process.platform !== 'win32' ? y : y.toLowerCase() }
      const here = fold(await fsx.realpath(cwd).catch(() => cwd))
      const gd = fold(a)
      if (inside !== 'true' && here !== gd && !here.startsWith(gd + '/')) return
      throw Object.assign(new GitError(say("fatal: cannot use bare repository '{path}' (safe.bareRepository is 'explicit')", { path: abs })), { bare: true })
    },
    (e) => {
      if (/not a git repository/i.test(e.message)) return void (entry.until = Date.now() + 60_000)
      if (BARE_REFUSED.test(e.message)) e.bare = true // git 2.38+ said it itself
      throw e
    }
  )
  bareChecked.set(k, entry)
  entry.p.catch((e) => !e.bare && bareChecked.get(k) === entry && bareChecked.delete(k))
  return entry.p
}

function gitRun(cwd, args, { input, timeout = LOCAL_TIMEOUT, okCodes = [0], signal, env, raw, upTo, config = [] } = {}) {
  const t0 = Date.now()
  const sub = gitSub(args)
  const host = currentHost()
  const gitEnv = {
    GIT_TERMINAL_PROMPT: '0', // never hang waiting for a password prompt
    GIT_OPTIONAL_LOCKS: '0',
    // each command says how its pathspecs read (--literal-pathspecs, or magic as in onePath); git refuses literal with these
    GIT_LITERAL_PATHSPECS: '0',
    GIT_GLOB_PATHSPECS: '0',
    GIT_NOGLOB_PATHSPECS: '0',
    GIT_ICASE_PATHSPECS: '0',
    LC_ALL: 'C',
    ...editorEnv(args),
    ...env
  }
  const opts = { input, timeout, signal, maxBytes: 8 * 1024 * 1024, what: `git ${sub}`, tree: !!host || GIT_STOP_TREE.has(sub), keepFirst: !!upTo } // keep answers well under the 1 MiB-ish budget after trimming
  // On an SSH host: the same git command line, run there in the repository's folder.
  // A bare repository is used only when named with --git-dir: tracked files can form one in a subfolder
  // of an ordinary clone, and git started there would read its config. Git Control does not open bare
  // repositories itself (status needs a work tree); a worktree of one, a linked worktree and a submodule
  // are found through their .git file and still work. An older git ignores the setting.
  // config: settings of ours for this one call, as -c (sent as they are to a server, never this computer's own values)
  const argv = ['-c', 'safe.bareRepository=explicit', ...config.flatMap((c) => ['-c', c]), ...args]
  const run = host
    ? remote(host, commandLine('git', argv, { cwd, env: gitEnv }), { ...opts, again: gitReadsOnly(args) }) // a read may be sent again on a dropped line
    : collectProc('git', argv, { ...opts, cwd, env: { ...BASE_ENV, ...gitEnv } })
  if (!host) {
    localGits++
    run.finally(() => localGits--).catch(() => {})
  }
  return run.catch(forgetGitVersion).then((r) => {
    // everyday reads (status, log, refs…) would bury the commands people ran; keep the ones that change things
    if (!QUIET_GIT.has(sub)) logCmd(args, r.code, Date.now() - t0, host)
    // ENOENT is also a folder that is gone (a worktree or clone removed from another window): said as git says it
    if (r.spawnError?.code === 'ENOENT' && cwd && !existsSync(cwd)) throw new GitError(say('fatal: cannot change to \'{cwd}\': No such file or directory', { cwd }))
    if (r.spawnError) throw new GitError(r.spawnError.code === 'ENOENT' ? 'git was not found on PATH' : r.spawnError.message)
    if (r.killedFor) throw new GitError(r.killedFor)
    // upTo (a diff only shown, never applied): what came before the limit, to its last whole line
    if (r.capped) return trunc(new StringDecoder('utf8').write(r.out), Infinity, true) // the decoder holds back a character cut in two
    if (host && r.code === 127 && !r.out.length) throw new GitError(say('git was not found on {host} ({error})', { host, error: r.err || 'command not found' }))
    if (okCodes.includes(r.code)) return raw ? r.out : r.out.toString('utf8')
    const stdout = r.out.toString('utf8')
    throw new GitError(newerGit(r.err, host) || r.err || stdout.trim() || say('git {command} failed (exit {code})', { command: sub, code: r.code }))
  })
}

/**
 * The newest git commands and options the worker uses, with the git version each came in. Where git says it
 * does not know one, the message says which git is needed, not only "unrecognized argument". Read from git's
 * own words, so a new git runs no extra process. (Ones every supported git has, such as -m --first-parent in
 * place of --diff-merges, are used instead where that costs nothing; see the old-git job in tests.yml.)
 */
const NEWER_GIT = { switch: '2.23', restore: '2.23', '--show-current': '2.22', '--end-of-options': '2.24', '--path-format': '2.31', '--diff-merges': '2.31', '--no-relative': '2.28', '--is-shallow-repository': '2.15', '--type': '2.18', '--show-stash': '2.14' }
export function newerGit(err, host) {
  const m = /unrecognized argument: (--[a-z-]+)|unknown option [`'](?:--)?([a-z-]+)'|git: '([a-z-]+)' is not a git command/.exec(err || '')
  if (!m) return null
  const name = m[1] || (m[2] && `--${m[2]}`) || m[3]
  const v = NEWER_GIT[name]
  return v ? `${String(err).trim()}\n${host ? say('This needs Git {version} or newer ({name}); the Git on {host} is older. Update Git there.', { version: v, name, host }) : say('This needs Git {version} or newer ({name}); the Git on this computer is older. Update it.', { version: v, name })}` : null
}

/** Git commands of ours running on this machine now: the commit-graph write waits for none. */
let localGits = 0

const net = { timeout: NET_TIMEOUT }
// round 9v, part 4, W-7: the field's name is a text too, so it is said in the reader's language ('|field' keeps these
// keys apart from the same words elsewhere).
const FIELDS = {
  'base': () => say('base|field'),
  'base commit': () => say('base commit|field'),
  'branch': () => say('branch|field'),
  'branch name': () => say('branch name|field'),
  'commit': () => say('commit|field'),
  'file': () => say('file|field'),
  'first ref': () => say('first ref|field'),
  'first revision': () => say('first revision|field'),
  'folder': () => say('folder|field'),
  'hash': () => say('hash|field'),
  'key': () => say('key|field'),
  'name': () => say('name|field'),
  'new name': () => say('new name|field'),
  'path': () => say('path|field'),
  'ref': () => say('ref|field'),
  'remote': () => say('remote|field'),
  'repo': () => say('repo|field'),
  'revision': () => say('revision|field'),
  'second ref': () => say('second ref|field'),
  'second revision': () => say('second revision|field'),
  'server': () => say('server|field'),
  'start point': () => say('start point|field'),
  'tag': () => say('tag|field'),
  'tag name': () => say('tag name|field'),
  'target branch': () => say('target branch|field'),
  'upstream': () => say('upstream|field'),
  'url': () => say('url|field')
}
const field = (name) => (FIELDS[name] ? FIELDS[name]() : name)
const req = (v, name) => {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) throw new GitError(say('{name} is required', { name: field(name) }))
  if (s.startsWith('-')) throw new GitError(say('{name} may not start with "-"', { name: field(name) }))
  return s
}
/** A repository or folder path, checked like req but kept exactly: a folder name may end in a space. */
const reqPath = (v, name) => {
  if (typeof v !== 'string' || !v.trim()) throw new GitError(say('{name} is required', { name: field(name) }))
  if (v.startsWith('-')) throw new GitError(say('{name} may not start with "-"', { name: field(name) }))
  return v
}
const files = (list) => {
  if (!Array.isArray(list) || !list.length) throw new GitError(say('no files given'))
  return list.map(String)
}
/**
 * At most `max` characters, ending in the mark the panel looks for; `cut` says the text was cut already.
 * Cut after a whole line when that keeps at least half; otherwise (a minified file: one long line) inside
 * the line, never between the two halves of a character.
 */
const trunc = (s, max = 400_000, cut = s.length > max) => {
  if (!cut && s.length <= max) return s
  let head = s.slice(0, max)
  const nl = head.lastIndexOf('\n')
  if (nl >= head.length / 2) head = head.slice(0, nl)
  else if (/[\ud800-\udbff]$/.test(head)) head = head.slice(0, -1)
  return head + '\n… (truncated)'
}

// ---------- repository ----------

/** git's answer as lines, without trimming: a folder name may end in a space. */
const gitLines = (out) => String(out).replace(/\r?\n$/, '').split(/\r?\n/)
/**
 * The one way to ask for a repository's common git dir as an absolute path, on every git. Git 2.31+ answers
 * --path-format=absolute itself (the first line is then that path). Older git prints the option back as a
 * line, then --git-common-dir as it knows it: absolute, or relative to the folder git runs in. Relative, it is
 * resolved against that folder: through --git-dir when that one is relative too (both from the same folder,
 * and --absolute-git-dir is --git-dir made absolute, with links resolved as git does), else against the
 * folder's real path (a subfolder, where --git-dir is absolute). One git process on a new git.
 * `extra` rev-parse options follow; their lines come back as `rest`. Throws as gitOnce does.
 */
async function gitCommonAbsolute(dir, extra = [], opts = { timeout: 8000 }) {
  const lines = gitLines(await gitOnce(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir', '--git-dir', '--absolute-git-dir', ...extra], opts))
  const P = hpath()
  if (lines[0] !== '--path-format=absolute') {
    const [common, , , ...rest] = lines
    return { common: common ? P.normalize(common) : '', rest }
  }
  const [, cd, gd, abs, ...rest] = lines
  if (!abs || !cd || !gd) return { common: '', rest }
  if (P.isAbsolute(cd)) return { common: P.normalize(cd), rest }
  if (!P.isAbsolute(gd)) {
    const base = P.resolve(P.sep)
    return { common: P.resolve(abs, P.relative(P.resolve(base, gd), P.resolve(base, cd))), rest }
  }
  return { common: P.resolve(await fsx.realpath(dir), cd), rest }
}

// --git-dir and --show-toplevel never change for a folder: ask git once per repository.
const repoPaths = new Map()
function paths(repo, { scan = false, fresh = false } = {}) {
  const k = hostKey(repo)
  const hit = repoPaths.get(k)
  // A folder scan shares discovery with status, but still rechecks after a minute or on Refresh.
  if (!fresh && hit && (!scan || Date.now() - hit.at < 60_000)) return hit.p
  const p = git(repo, ['rev-parse', '--git-dir', '--show-toplevel'], scan ? { timeout: 8000 } : {}).then((out) => {
    const [d, top] = gitLines(out)
    return { gitDir: hpath().resolve(repo, d), toplevel: top || repo }
  })
  repoPaths.set(k, { p, at: Date.now() })
  p.catch(() => repoPaths.get(k)?.p === p && repoPaths.delete(k))
  return p
}
async function gitDir(repo) {
  return (await paths(repo)).gitDir
}

/**
 * The two sides of a merge, rebase, cherry-pick or revert in progress, by name, so conflicts read as
 * "Current (main)" and "Incoming (feature-x)". Current is always what HEAD holds (git's "ours").
 */
async function stateSides(repo, d, state, branch) {
  const P = hpath()
  const read = async (f) => (await fsx.read(P.join(d, f), 'utf8').catch(() => '')).trim()
  const nameOf = async (sha) => (sha ? (await git(repo, ['name-rev', '--name-only', '--no-undefined', '--exclude=refs/stash', `--exclude=${CHECKPOINTS}*`, sha]).catch(() => '')).trim().replace(/^(remotes\/|tags\/)/, '').replace(/\^0$/, '') || sha.slice(0, 7) : '')
  const subject = async (sha) => (await git(repo, ['log', '-1', '--format=%s', sha]).catch(() => '')).trim()
  if (state === 'merge') {
    const msg = (await read('MERGE_MSG')).split('\n')[0]
    const m = msg.match(/^Merge (?:remote-tracking )?(branch|tag|commit) '([^']+)'/)
    return { current: branch || 'HEAD', incoming: m ? m[2] : await nameOf((await read('MERGE_HEAD')).split('\n')[0]), incomingKind: m ? m[1] : 'commit' }
  }
  if (state === 'rebase') {
    const dir = (await fsx.exists(P.join(d, 'rebase-merge'))) ? 'rebase-merge' : 'rebase-apply'
    const [headName, onto, stopped, rebaseHead] = await Promise.all([read(`${dir}/head-name`), read(`${dir}/onto`), read(`${dir}/stopped-sha`), read('REBASE_HEAD')])
    const head = headName.replace(/^refs\/heads\//, '')
    const stop = stopped || rebaseHead
    return { current: await nameOf(onto), incoming: head ? `${head}${stop ? ` @ ${stop.slice(0, 7)}` : ''}` : stop.slice(0, 7), incomingKind: 'commit', incomingSubject: stop ? await subject(stop) : '' }
  }
  const pick = await read(state === 'cherry-pick' ? 'CHERRY_PICK_HEAD' : 'REVERT_HEAD')
  return { current: branch || 'HEAD', incoming: pick.slice(0, 7), incomingKind: 'commit', incomingSubject: pick ? await subject(pick) : '' }
}

/** What is in the git folder that tells an operation is under way (one look, also on a remote host). */
async function gitDirMarks(repo) {
  const names = await fsx.readdir(await gitDir(repo)).catch(() => [])
  return new Set(names)
}
function stateOf(marks) {
  if (marks.has('rebase-merge') || marks.has('rebase-apply')) return 'rebase'
  if (marks.has('MERGE_HEAD')) return 'merge'
  if (marks.has('CHERRY_PICK_HEAD')) return 'cherry-pick'
  if (marks.has('REVERT_HEAD')) return 'revert'
  return null
}
async function repoState(repo) {
  return stateOf(await gitDirMarks(repo))
}

/** Whether Orca workspace `w` (its path a locator on a remote host) is the folder `p` of the current request. */
const isWorkspaceOf = (w, p) => norm(w.path) === norm(toLocator(hpath().resolve(String(p))))

/** A path for comparing; a relative one is taken against `base` (the repository). */
const norm = (p, base) => {
  if (isLocator(String(p))) return String(p).replace(/\/+$/, '') // a repository on another machine: compared as named
  const n = hpath().resolve(base || '', String(p)).replace(/\\/g, '/').replace(/\/+$/, '')
  return process.platform === 'win32' && !currentHost() ? n.toLowerCase() : n
}

let wsCache = null
// Preserve the last good rows on failure, but never cache the failure as a fresh scan.
const WORKSPACES_UNAVAILABLE = say('Orca\'s workspace list is unavailable. Try again.')
let lastWorkspaceList = []
function listWorkspaces(orca) {
  if (wsCache && (!wsCache.list || Date.now() - wsCache.at < 10000)) return wsCache.pending
  // The status bar, sidebar and editor can all ask during the same focus change.
  const entry = {}
  wsCache = entry
  entry.pending = listWorkspacesUncached(orca).then((list) => {
    if (wsCache !== entry) return listWorkspaces(orca)
    if (!list) {
      wsCache = null
      return { rows: lastWorkspaceList, scanFailed: true }
    }
    entry.list = list
    lastWorkspaceList = list
    entry.at = Date.now()
    if (!list.length) wsCache = null
    return { rows: list, scanFailed: false }
  })
  return entry.pending
}
async function listWorkspacesUncached(orca) {
  if (!orca.host.has('workspace.list')) return [] // older hosts without the API have no scan to retry
  try {
    const { workspaces } = await orca.host.call('workspace.list', {})
    // This machine's workspaces, and those on SSH hosts (named by a locator; git runs there over ssh).
    // A paired Orca server ("runtime:") is listed when ssh has a way to its machine, see runtimeHosts.
    // Orca's list holds none of a paired server's workspaces, so those are asked from that server.
    const runtimes = await runtimeHosts()
    const rows = new Map()
    const labels = new Map()
    const elsewhere = new Set()
    for (const w of [...workspaces, ...(await runtimeWorkspaces(runtimes))]) {
      const host = sshTargetOf(w.hostId, runtimes)
      if (host === undefined) {
        if (w.id) elsewhere.add(w.id)
        continue
      }
      if (host && !labels.has(host)) labels.set(host, (await serverName(host)).name)
      const p = host ? locator(host, w.path) : w.path
      // The desktop and CLI may report the same row. Keep the desktop fields and the
      // CLI's identity and Git metadata. An id alone is not unique across machines.
      const key = w.id ? JSON.stringify([w.id, p]) : w
      rows.set(key, { ...w, ...rows.get(key), path: p, host: host || undefined, hostLabel: labels.get(host) })
    }
    const list = [...rows.values()] // repository names are read by namedWorkspaces, for the picker only
    list.elsewhere = elsewhere // ids of workspaces on hosts Git Control cannot reach: one of those here too is no proof
    return list
  } catch {
    return null
  }
}

// Only the picker and overview need Git's common directory for grouping worktrees.
const workspaceNames = new Map()
async function namedWorkspaces(orca, rows) {
  const list = rows ?? (await listWorkspaces(orca)).rows
  return Promise.all(list.map(async (w) => {
    // Orca's CLI already named it, or a paired server's plain folder: nothing to ask Git.
    if (w.repoName || (w.kind === 'folder' && w.hostId?.startsWith('runtime:'))) return w
    // a local repository's name changes with its config's place: kept as its remotes are (configStamp); anything
    // else (a plain folder that may become a repository, a server) for a minute
    const info = await inRepo(w.path, (dir) => cached(workspaceNames, `${dir}|${configStamp(dir)}`, configStamp(dir) ? REMOTE_KEEP : 60_000, async (e) => {
      // Plain folders and unavailable hosts also get a cache entry for this minute, and so does a read that failed.
      const { common, rest: [top] } = await gitCommonAbsolute(dir, ['--show-toplevel']).catch(() => ({ common: '', rest: [] }))
      if (!common) return (e.ms = 60_000), { repoName: null }
      const P = hpath()
      const c = common.replace(/[\\/]+$/, '')
      const repoName = P.basename(/[\\/]\.git$/i.test(c) ? P.dirname(c) : c).replace(/\.git$/i, '')
      return { repoName, main: !!top && P.resolve(P.dirname(c)).toLowerCase() === P.resolve(top).toLowerCase() }
    })).catch(() => null)
    const row = { ...w, ...info }
    if (!row.repoName && (await plainFolder(row))) row.plain = true // the picker leaves it out
    return row
  }))
}
/**
 * A folder workspace with nothing for Git Control (Orca also lists a bot's home folder as one): Git calls
 * it no repository, it has no .git of its own and holds no repository. Where Git fails for another reason
 * (its owner, a damaged .git, a timeout) it is not plain, so its row stays and shows the error.
 * The repository picker and the overview both go by this.
 */
const isPlainFolder = (w, inside) => w.kind === 'folder' && !!inside?.plain && !inside.children.length
// this computer's folder workspaces → { m: the folder's mtime when looked at, plain }
const plainFolders = new Map()
/** The folder's mtime, never blocking the worker: a drive that is away answers late or not at all. */
const folderMtime = (p) => (testHooks.plainStat ? testHooks.plainStat(p) : fsp.stat(p)).then((st) => st.mtimeMs)
const localFolder = (w) => w.kind === 'folder' && !!w.path && !isLocator(w.path)
/** A network path (\\server\share, WSL's \\wsl$ too): looked at only when names are asked for, never in passing. */
const networkPath = (p) => /^[\\/]{2}/.test(String(p))
/**
 * isPlainFolder for a workspace on this computer (a server's folders keep their rows: no new wait there).
 * A folder that changed since (git init, a clone into it) is looked at again at once, not a minute later.
 * `onlyNew`: the background pass, which leaves alone a folder already judged and unchanged.
 */
async function plainFolder(w, { onlyNew = false } = {}) {
  if (!localFolder(w)) return false
  const p = path.resolve(w.path)
  if (onlyNew && networkPath(p)) return false
  const m = await folderMtime(p).catch(() => null)
  if (m === null) return false // gone or unreadable: the row stays with its error
  const seen = plainFolders.get(p)
  const changed = seen?.m !== m
  if (onlyNew && !changed) return seen.plain
  if (changed) for (const k of workspaceNames.keys()) if (k.startsWith(hostKey(p) + '|')) workspaceNames.delete(k) // named again too, now that it may be a repository
  testHooks.plainLook?.(p)
  const plain = isPlainFolder(w, await reposInside(p, { fresh: changed }).catch(() => null))
  remember(plainFolders, p, { m, plain }, 200)
  return plain
}
/** The last verdict of plainFolder, while the folder has not changed since; false when unsure. */
async function knownPlain(w) {
  if (!localFolder(w)) return false
  const p = path.resolve(w.path)
  const seen = plainFolders.get(p)
  if (!seen?.plain) return false
  return (await folderMtime(p).catch(() => null)) === seen.m
}
/** The plain marks known for these rows, answered within `ms` in all: a row with no answer in time stays. */
async function quickPlain(rows, ms = 200) {
  const marks = rows.map(() => false)
  let timer
  await Promise.race([
    Promise.all(rows.map((w, i) => knownPlain(w).then((v) => (marks[i] = v), () => {}))),
    new Promise((r) => (timer = setTimeout(r, ms)))
  ])
  clearTimeout(timer)
  return rows.map((w, i) => (marks[i] ? { ...w, plain: true } : w))
}

// ---------- SSH hosts ----------
// Orca names a host "local", "ssh:<target id>" or "runtime:<environment id>". Git Control reaches an SSH
// target with the system ssh, by the name Orca shows for it (normally the ~/.ssh/config alias it was
// imported from); when that is an address, the ~/.ssh/config alias that logs in to it.

/** The SSH target id of an Orca host id; null for this machine; undefined for a host Git Control cannot reach. */
function sshTargetOf(hostId, runtimes = {}) {
  if (!hostId || hostId === 'local') return null
  try {
    if (hostId.startsWith('runtime:')) {
      const raw = hostId.slice(8)
      const id = Object.hasOwn(runtimes, raw) ? raw : decodeURIComponent(raw)
      return Object.hasOwn(runtimes, id) ? runtimes[id] : undefined
    }
    if (!hostId.startsWith('ssh:')) return undefined
    return decodeURIComponent(hostId.slice(4)) || undefined
  } catch {
    return undefined
  }
}
/** Orca's SSH targets, as `orca host list` shows them: [{ id, name }]. */
function sshTargets() {
  return onHost(null, () =>
    memo('sshTargets', 60_000, async () => {
      const r = await runProc(ORCA_BIN, ['host', 'list', '--json'], { timeout: 15_000 }).catch(() => null)
      try {
        const hosts = JSON.parse(r?.stdout || '').result?.hosts || []
        return hosts.filter((h) => h.kind === 'ssh' && h.id).map((h) => ({ id: String(h.id), name: String(h.name || h.id) }))
      } catch {
        return []
      }
    })
  )
}
/**
 * An answer that only changes with Orca's own setup (paired servers and their workspaces), kept apart
 * from `memo`, whose answers every change to a repository clears: Orca's CLI takes a moment to answer
 * (~0.4 s), and a paired server that is off or slow must not hold up opening Git Control. It is asked
 * at most once every `ms`; once there is an answer (or a failed ask), the last answer is given at once
 * while the next is asked for in the background. Only the very first is waited for.
 */
function lasting(ms, ask) {
  let value
  let has = false
  let at = 0
  let pending = null
  const keep = typeof ms === 'function' ? ms : () => ms // ms(value): how long this answer lasts
  let soon = Infinity // forget(min): asked again once the last ask is `min` old, if that is sooner
  const get = () => {
    if (!pending && Date.now() - at >= (has ? Math.min(keep(value), soon) : 0)) {
      at = Date.now() // asked again `ms` later, whether it answered or not
      soon = Infinity
      pending = Promise.resolve()
        .then(ask)
        .then((v) => (value = v), () => {}) // a failed ask keeps the last answer
        .finally(() => ((has = true), (pending = null)))
    }
    return has ? value : pending.then(() => value)
  }
  get.forget = (min) => (soon = Math.min(soon, min)) // asked again at the next call once the last ask is `min` old (the last answer still serves)
  return get
}
/**
 * Paired Orca servers that ssh can reach, { [environment id]: host }: the SSH target Orca deployed the
 * server over, or the one it reaches the server through (sshAccess), else the address it is paired at. The worker runs on the desktop for these too, and the
 * plugin API cannot run a command there, so git goes over ssh as for any other server.
 */
// Asked once a minute by someone with a paired server; with none, every ten minutes and when a workspace event says
// something changed (pairedServers.forget there): most people have none, and each ask is an Orca CLI process.
const pairedServers = lasting((v) => (v === undefined || (v && (Object.keys(v.map).length || v.wsl.size)) ? 60_000 : 10 * 60_000), async () => {
  const r = await runProc(ORCA_BIN, ['environment', 'list', '--json'], { timeout: 15_000 })
  const map = Object.create(null)
  const wsl = new Set()
  for (const e of JSON.parse(r.stdout || '').result?.environments || []) {
    const ep = e.endpoints?.find((x) => x.id === e.preferredEndpointId) || e.endpoints?.[0]
    let addr = ''
    try {
      addr = new URL(ep.endpoint).hostname
    } catch {}
    // a loopback address is a tunnel on this machine, not where the server is; a server linked through an
    // SSH route (Settings > Remote Orca Servers) names its SSH target in sshAccess, and its address is that tunnel
    const host = e.orcadDeployment?.sshTargetId || e.sshAccess?.sshTargetId || (/^(localhost$|127\.|\[?::1)/.test(addr) ? '' : addr)
    if (e.id && host) map[e.id] = String(host)
    else if (addr && e.id?.startsWith('wsl:')) wsl.add(e.id)
  }
  return { map, wsl }
})

// A loopback endpoint identifies Orca's relay, not an SSH server. Only use an explicit
// match to an existing server. Keep settings outside the long-lived environment cache.
let wslEnvironments = false // a WSL environment exists: its mapping setting is read again on each focus change
async function runtimeHosts() {
  const paired = await pairedServers()
  wslEnvironments = !!paired?.wsl.size
  if (!paired) return {}
  const { map, wsl } = paired
  if (!wsl.size || !ORCA?.host.has('settings.get')) return map
  const settings = await ORCA.host.call('settings.get', {}).catch(() => null)
  const mappings = settings?.settings?.wslSshMappings
  if (typeof mappings !== 'string' || !mappings.trim()) return map
  const [targets, { manual, prefs }] = await Promise.all([sshTargets(), serverConfig()])
  const resolved = { ...map }
  const seen = new Set()
  for (const entry of mappings.split(/[;\n]/)) {
    const [id, name, extra] = entry.split('=').map((s) => s.trim())
    if (!wsl.has(id)) continue
    if (seen.has(id)) {
      delete resolved[id]
      continue
    }
    seen.add(id)
    if (!name || extra !== undefined) continue
    const matches = targets.filter((t) => !OWNED_TARGET.test(t.id) && (t.id === name || t.name === name)).map((t) => t.id)
    try {
      const dest = sshDestination(name)
      if (manual.includes(dest)) matches.push(dest)
    } catch {
      continue
    }
    // the name Servers… shows can be the ~/.ssh/config alias of an address, and another server's own name too
    matches.push(...(await serverList()).filter((x) => x.label === name).map((x) => x.id))
    if (new Set(matches).size === 1 && !prefs[matches[0]]?.hidden) resolved[id] = matches[0]
  }
  return resolved
}
/** The workspaces of the paired Orca servers in `runtimes`, as `workspace.list` rows (5 s at most per server). */
const runtimeLists = new Map() // environment id -> its lasting list
function runtimeWorkspacesOf(env) {
  if (!runtimeLists.has(env))
    runtimeLists.set(
      env,
      lasting(60_000, async () => {
        const r = await runProc(ORCA_BIN, ['worktree', 'list', '--json', '--environment', env], { timeout: 5000 })
        const worktrees = JSON.parse(r.stdout || '').result.worktrees.filter((w) => w.id && w.path && !w.isArchived)
        // One CLI response already describes the main checkout and its linked worktrees.
        // Avoid one SSH rev-parse per checkout on every workspace change.
        const names = new Map()
        for (const w of worktrees) {
          if (w.repoId && w.isMainWorktree && w.head && !w.isBare) names.set(w.repoId, path.posix.basename(w.path).replace(/\.git$/i, ''))
        }
        return worktrees.map((w) => {
          const repoName = w.head && !w.isBare && typeof w.isMainWorktree === 'boolean' && names.get(w.repoId)
          return {
            id: w.id,
            identityId: w.identity?.key ? 'identity:' + w.identity.key : undefined,
            kind: w.head === '' && w.branch === '' && !w.identity ? 'folder' : 'worktree',
            ...(repoName ? { repoName, main: w.isMainWorktree } : {}),
            name: w.displayName || '',
            path: w.path,
            branch: (w.branch || '').replace(/^refs\/heads\//, '') || null,
            hostId: 'runtime:' + encodeURIComponent(env)
          }
        })
      })
    )
  return runtimeLists.get(env)()
}
async function runtimeWorkspaces(runtimes) {
  return (await Promise.all(Object.keys(runtimes).map(async (env) => (await runtimeWorkspacesOf(env)) || []))).flat()
}
async function hostLabel(host) {
  return (await sshTargets()).find((t) => t.id === host)?.name || host
}
/**
 * How a server is shown: its ~/.ssh/config alias when Orca names it by address ("172.26.166.220" →
 * "office-server"), else Orca's name. `orcaName` keeps Orca's name when the two differ.
 */
async function serverName(host) {
  const label = await hostLabel(host)
  const alias = await sshConfigAlias(label).catch(() => label)
  return alias !== label && !/^ssh:\/\//.test(alias) ? { name: alias, orcaName: label } : { name: label, orcaName: null }
}
/**
 * The ssh destination for a host: the name Orca shows for it (or what was typed); an address there
 * becomes the ~/.ssh/config alias that logs in to it, when there is one.
 */
async function destinationFor(host) {
  return sshConfigAlias(await hostLabel(host))
}
setDestinationResolver(destinationFor)

// ---------- servers: SSH hosts whose repositories the picker lists ----------
// Every SSH host set up in Orca is a server here, and so is any ssh destination added in Git Control.
// Each is searched for Git repositories (the home folder by default), so its projects show up in the
// repository menu without opening each one in Orca first.

const SERVERS_KEY = 'servers.v1' // { manual: [destination], prefs: { [id]: { roots, hidden } } }
const SCANS_KEY = 'serverScans.v1' // { [id]: { at, dirs, error } }: shown at once after a restart
const DEFAULT_ROOTS = ['~']
const SCAN_TTL = 5 * 60_000
const OWNED_TARGET = /^(runtime-ssh-|machine-)/ // Orca's own VMs and machines: not the person's servers

async function storageGet(key) {
  if (!ORCA?.host.has('storage.get')) return null
  try {
    return (await ORCA.host.call('storage.get', { key })).value ?? null
  } catch {
    return null
  }
}
async function storageSet(key, value) {
  if (key !== WHATS_NEW_KEY) await whatsNewSave() // before anything else is kept, what this start knows of the card is
  if (ORCA?.host.has('storage.set')) await ORCA.host.call('storage.set', { key, value })
}
/** A stored value to change and write back: a read that fails is an error, never "nothing saved yet". */
async function storageGetToChange(key) {
  if (!ORCA?.host.has('storage.get')) return null
  return (await ORCA.host.call('storage.get', { key })).value ?? null
}
async function serverConfig({ toChange = false } = {}) {
  const c = (await (toChange ? storageGetToChange : storageGet)(SERVERS_KEY)) || {}
  return { manual: Array.isArray(c.manual) ? c.manual.map(String) : [], prefs: c.prefs && typeof c.prefs === 'object' ? c.prefs : {} }
}
const cleanRoots = (roots) => {
  const list = (Array.isArray(roots) ? roots : String(roots || '').split(/[;\n]+/)).map((r) => driveSlashes(String(r).trim())).filter(Boolean) // a Windows server's D:\… as D:/…
  for (const r of list) if (!/^(~(\/|$)|\/|[A-Za-z]:\/)/.test(r)) throw new GitError(say('"{folder}" is not a folder on the server: start it with /, ~ or a drive letter (D:/)', { folder: r }))
  return list.length ? [...new Set(list)].slice(0, 20) : DEFAULT_ROOTS
}

let scans = null // id -> { at, dirs, error, running }
async function scanState() {
  if (!scans) {
    scans = new Map()
    const saved = (await storageGet(SCANS_KEY)) || {}
    for (const [id, v] of Object.entries(saved)) if (v && Array.isArray(v.dirs)) scans.set(id, { at: +v.at || 0, dirs: v.dirs.map(String), error: v.error || null })
  }
  return scans
}
let saveScansTimer = null
function saveScans() {
  clearTimeout(saveScansTimer)
  saveScansTimer = setTimeout(() => {
    const out = {}
    for (const [id, v] of scans) out[id] = { at: v.at, dirs: v.dirs.slice(0, 2000), error: v.error }
    storageSet(SCANS_KEY, out).catch(() => {})
  }, 500)
  saveScansTimer.unref?.()
}

/** Every server: Orca's SSH hosts and the ones added here, with where to look and what was found. */
async function serverList() {
  const [cfg, targets, state] = await Promise.all([serverConfig(), sshTargets(), scanState()])
  const list = targets.filter((t) => !OWNED_TARGET.test(t.id)).map((t) => ({ id: t.id, label: t.name, source: 'orca' }))
  for (const d of cfg.manual) if (!list.some((x) => x.id === d)) list.push({ id: d, label: d, source: 'manual' })
  const names = await Promise.all(list.map((x) => serverName(x.id)))
  return list.map((x, i) => {
    const pref = cfg.prefs[x.id] || {}
    const st = state.get(x.id)
    return {
      ...x,
      label: names[i].name,
      orcaName: names[i].orcaName,
      roots: Array.isArray(pref.roots) && pref.roots.length ? pref.roots : DEFAULT_ROOTS,
      hidden: !!pref.hidden,
      scanning: !!st?.running,
      scannedAt: st?.at || null,
      repoCount: st?.dirs?.length ?? null,
      error: st?.error || null
    }
  })
}

/** Look for repositories on one server again (unless a recent answer is good enough). */
async function scanServer(server, { force = false } = {}) {
  const state = await scanState()
  const cur = state.get(server.id)
  if (cur?.running) return cur.running
  if (!force && cur?.at && Date.now() - cur.at < SCAN_TTL) return cur
  const running = onHost(server.id, () => findRepos(server.roots))
    .then(
      (dirs) => ({ at: Date.now(), dirs, error: null }),
      (e) => ({ at: Date.now(), dirs: cur?.dirs || [], error: e.message })
    )
    .then((r) => {
      state.set(server.id, r)
      saveScans()
      return r
    })
  state.set(server.id, { ...(cur || { dirs: [] }), running })
  return running
}

/** The repositories found on the servers that are not hidden, named by locator. */
async function serverRepos({ refresh = false, wait = 1500 } = {}) {
  const servers = (await serverList()).filter((x) => !x.hidden)
  const all = Promise.all(servers.map((x) => scanServer(x, { force: refresh })))
  // answer with what is known; a scan that takes longer reports back on the next call
  await Promise.race([all, new Promise((res) => setTimeout(res, wait).unref?.())])
  const state = await scanState()
  const repos = []
  for (const x of servers)
    for (const dir of state.get(x.id)?.dirs || [])
      repos.push({ id: `server:${locator(x.id, dir)}`, kind: 'folder', name: path.posix.basename(dir), repoName: path.posix.basename(dir), path: locator(x.id, dir), branch: null, host: x.id, hostLabel: x.label, discovered: true })
  return { servers: await serverList(), repos }
}

async function serverUpdate(id, change) {
  const cfg = await serverConfig({ toChange: true })
  if (change.remove) {
    cfg.manual = cfg.manual.filter((d) => d !== id)
    delete cfg.prefs[id]
    ;(await scanState()).delete(id)
    saveScans()
  } else {
    if (change.add && !cfg.manual.includes(id)) cfg.manual.push(id)
    const pref = { ...(cfg.prefs[id] || {}) }
    if (change.roots !== undefined) pref.roots = cleanRoots(change.roots)
    if (change.hidden !== undefined) pref.hidden = !!change.hidden
    cfg.prefs[id] = pref
    if (change.roots !== undefined) (await scanState()).delete(id) // other folders: look again
  }
  await storageSet(SERVERS_KEY, cfg)
  shortMemo.clear() // the add-server suggestions mark which hosts are servers
  forgetFocusCaches()
}

/**
 * The ~/.ssh/config hosts to offer when adding a server: each with where it connects
 * ("frank@10.0.0.5:2222") and whether it already is a server by that name.
 */
function sshAliasChoices() {
  return onHost(null, () =>
    memo('sshAliasChoices', 60_000, async () => {
      const aliases = sshConfigAliases().slice(0, 100)
      const servers = await serverList()
      const where = []
      for (let i = 0; i < aliases.length; i += 8) where.push(...(await Promise.all(aliases.slice(i, i + 8).map((a) => sshResolve(a).catch(() => null)))))
      const taken = new Set(servers.map((x) => x.label.toLowerCase()))
      for (const x of servers) if (x.orcaName) taken.add(x.orcaName.toLowerCase())
      return aliases.map((name, i) => {
        const g = where[i]
        const detail = g ? `${g.user ? g.user + '@' : ''}${g.hostname}${g.port && g.port !== '22' ? ':' + g.port : ''}` : ''
        return { name, detail, added: taken.has(name.toLowerCase()) }
      })
    })
  )
}

/** Add a server by ssh destination: it must log in without a password; then its repositories are found. */
async function serverAdd({ dest, roots }) {
  const d = sshDestination(String(dest || '').trim()) // validates
  const targets = await sshTargets()
  if (targets.some((t) => t.id === d || t.name.toLowerCase() === d.toLowerCase())) throw new GitError(say('{server} is already a server (from Orca)', { server: d }))
  const r = await onHost(d, () => remote(d, 'git --version', { again: true }))
  if (r.code !== 0) throw new GitError(say('{server} answers over ssh, but git is not installed there ({error})', { server: d, error: r.err || `exit ${r.code}` }))
  await serverUpdate(d, { add: true, roots: roots ?? DEFAULT_ROOTS })
  const server = (await serverList()).find((x) => x.id === d)
  const scan = await scanServer(server, { force: true })
  return { id: d, repoCount: scan.dirs.length, error: scan.error }
}

// The Orca CLI knows the exact focused worktree (`--worktree active`); the host API does not.
// On Linux Orca names its CLI `orca-ide`: a bare `orca` there is usually the GNOME screen reader (#18).
export function orcaCli({ platform = process.platform, env = process.env, dirs = [process.cwd(), path.dirname(process.execPath)], exists = existsSync } = {}) {
  const exes = platform === 'win32' ? ['orca.exe'] : platform === 'linux' ? ['orca-ide', 'orca'] : ['orca']
  // the CLI that came with the running Orca first: it talks to this Orca and no other
  for (const d of dirs) {
    for (const exe of exes) {
      // beside a system Electron or Node, ../bin/orca is /usr/bin/orca: the screen reader
      const beside = platform === 'linux' && exe === 'orca' ? [] : [path.join(d, '..', 'bin', exe)]
      for (const p of [path.join(d, 'resources', 'bin', exe), ...beside]) if (exists(p)) return p
    }
  }
  // the one Orca names for its sessions; a .cmd cannot be started without a shell
  const named = String(env.ORCA_CLI_COMMAND || '').trim()
  if (named && !(platform === 'win32' && /\.(cmd|bat)$/i.test(named)) && (!path.isAbsolute(named) || exists(named))) return named
  return platform === 'linux' ? 'orca-ide' : 'orca' // on PATH
}
const ORCA_BIN = process.env.GIT_CONTROL_ORCA_BIN || orcaCli() // tests use a stand-in

/** Map terminal ids to their worktree paths with `orca terminal list --json` (cached briefly). */
let termCache = null
function terminalWorktrees() {
  if (termCache && Date.now() - termCache.at < 8000) return termCache.p
  const p = terminalWorktreesUncached()
  termCache = { at: Date.now(), p }
  return p // an empty map is cached too: no terminals is a normal answer
}
function forgetFocusCaches() {
  termCache = null
  wsCache = null
  workspaceNames.clear()
}
async function terminalWorktreesUncached() {
  const runtimesP = runtimeHosts() // not waited for here: the two CLI calls run side by side
  return new Promise((resolve) => {
    let child
    try {
      child = spawnProgram(ORCA_BIN, ['terminal', 'list', '--json'], { windowsHide: true, env: BASE_ENV })
    } catch {
      return resolve({})
    }
    const out = []
    let settled = false
    const giveUp = () => {
      if (settled) return
      settled = true // its output is still drained: never a closed pipe for what it started
      resolve({})
    }
    // Orca's CLI: only the CLI itself is stopped (see runProc), never an Orca service it may have started
    const timer = setTimeout(() => (child.kill(), setTimeout(giveUp, STOP_GRACE)), 5000)
    child.stdout.on('data', (d) => settled || out.push(d))
    child.on('error', () => ((settled = true), clearTimeout(timer), resolve({})))
    child.on('close', async () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const runtimes = await runtimesP
      const map = {}
      try {
        const list = JSON.parse(Buffer.concat(out).toString('utf8')).result?.terminals || []
        for (const t of list) {
          const host = sshTargetOf(t.executionHostId, runtimes)
          if (t.handle && t.worktreePath && host !== undefined) map[t.handle] = host ? locator(host, t.worktreePath) : t.worktreePath
        }
      } catch {}
      resolve(map)
    })
  })
}

// ---------- status & diff ----------

function parseStatus(raw) {
  const parts = raw.split('\0')
  const res = { branch: null, oid: null, upstream: null, ahead: 0, behind: 0, files: [] }
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i]
    if (!line) continue
    if (line.startsWith('# ')) {
      const [, key, ...rest] = line.split(' ')
      const val = rest.join(' ')
      if (key === 'branch.head') res.branch = val === '(detached)' ? null : val
      else if (key === 'branch.oid') res.oid = val === '(initial)' ? null : val
      else if (key === 'branch.upstream') res.upstream = val
      else if (key === 'branch.ab') {
        const m = val.match(/\+(\d+) -(\d+)/)
        if (m) [res.ahead, res.behind] = [+m[1], +m[2]]
      }
      continue
    }
    const kind = line[0]
    if (kind === '?') {
      res.files.push({ path: line.slice(2), x: '?', y: '?', untracked: true })
    } else if (kind === '1') {
      const f = line.split(' ')
      res.files.push({ path: f.slice(8).join(' '), x: f[1][0], y: f[1][1] })
    } else if (kind === '2') {
      const f = line.split(' ')
      const orig = parts[++i]
      res.files.push({ path: f.slice(9).join(' '), orig, x: f[1][0], y: f[1][1] })
    } else if (kind === 'u') {
      const f = line.split(' ')
      res.files.push({ path: f.slice(10).join(' '), x: f[1][0], y: f[1][1], conflict: true })
    }
  }
  return res
}

const STATUS_MAX = 3000
// Round 9t, part 5, D: the one time formatter of the worker, in the panel's language, the panel's pattern (with seconds)
function fmtTime(ms) { return new Date(ms || Date.now()).toLocaleTimeString(typeof langTag === 'function' ? langTag() : undefined, { timeStyle: 'medium' }) }
async function status(repo, { untracked = 'all' } = {}) {
  // One git process: --show-stash adds "# stash <n>" to the header (git 2.35+).
  const run = (u) => git(repo, ['status', '--porcelain=v2', '--branch', '--show-stash', '-z', `--untracked-files=${u}`])
  const [first, marks, { gitDir: d, toplevel }, refsSig] = await Promise.all([
    run(untracked === 'normal' ? 'normal' : 'all').catch((e) => (/too large/.test(e.message) ? null : Promise.reject(e))),
    gitDirMarks(repo),
    paths(repo),
    refsFingerprint(repo).catch(() => '') // any branch, tag or remote moving changes this
  ])
  // Thousands of new files (a build folder, node_modules not in .gitignore): list a new folder as one
  // line, the way `git status` does, and never send more than STATUS_MAX files (Orca's 1 MiB limit).
  let raw = first
  let st = raw != null ? parseStatus(raw) : null
  // round 9u, part 5, F: the count is of files (git status -uall), the same number in every place, even when the list
  // itself falls back to a new folder as one line
  const filesAll = st && untracked !== 'normal' ? st.files.length : null
  if (!st || (st.files.length > STATUS_MAX && untracked !== 'normal')) {
    raw = await run('normal')
    st = parseStatus(raw)
  }
  const total = filesAll ?? st.files.length
  if (total > STATUS_MAX) {
    st.files.sort((a, b) => (a.conflict ? -2 : a.untracked ? 1 : 0) - (b.conflict ? -2 : b.untracked ? 1 : 0))
    st.files = st.files.slice(0, STATUS_MAX)
  }
  st.filesTotal = total
  const stashCount = +(raw.match(/(?:^|\0)# stash (\d+)/)?.[1] || 0)
  const state = stateOf(marks)
  const bisect = marks.has('BISECT_LOG')
  const sides = state ? await stateSides(repo, d, state, st.branch).catch(() => null) : null
  // round 9r, item 18: a branch without commits: does the repository have commits elsewhere (an orphan branch), and
  // does the upstream have commits to pull (a repository cloned while empty and pushed to since)
  let unborn = null
  if (!st.oid && st.branch) {
    const [any, up] = await Promise.all([
      git(repo, ['for-each-ref', '--count=1', '--format=%(objectname)', 'refs/heads', 'refs/remotes', 'refs/tags']).then((o) => !!o.trim()).catch(() => false),
      st.upstream ? git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${st.upstream}`], { okCodes: [0, 1] }).then((o) => !!o.trim()).catch(() => false) : false
    ])
    unborn = { repoCommits: any, upstreamCommits: up }
  }
  // round 9t, part 5, A: a repository with no remote: Fetch, Pull, Push and the forge tabs say so, with Add a remote…
  const noRemote = st.upstream ? false : await remoteFacts(repo).then((f) => !f.remotes.length, () => false)
  return { ...st, state, stashCount, toplevel: toLocator(toplevel), bisect, refsSig, sides, unborn, noRemote }
}

async function diff(repo, { file, staged, untracked, context = 3 }) {
  const f = String(file)
  if (untracked) {
    const out = await git(repo, ['diff', '--no-color', '--no-index', '--', devNull(), f], {
      okCodes: [0, 1],
      upTo: true
    })
    return trunc(out)
  }
  const args = ['diff', '--no-color', `-U${+context || 3}`]
  if (staged) args.push('--cached')
  args.push('--', ...onePath(f))
  return trunc(await git(repo, args, { upTo: true }))
}
/** One path's state, for a detached diff that stays current: asked of git for that path only (no 3,000-file cap). */
async function fileStatus(repo, { file }) {
  if (typeof file !== 'string' || !file) throw new GitError(say('file is required'))
  // the name exactly as given, as a literal path (no globs; a leading dash is safe after --)
  const out = await git(repo, ['--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', file])
  // a path can have two records: a staged deletion and an untracked file put back in its place
  const recs = out.split('\0').filter((e) => e.length > 3 && e.slice(3) === file)
  if (!recs.length) return { state: (await fsx.kind(hpath().join((await paths(repo)).toplevel, file))) ? 'clean' : 'gone', untracked: false }
  const untracked = recs.some((e) => e.startsWith('??'))
  const inIndex = recs.some((e) => e[0] !== ' ' && e[0] !== '?')
  const inTree = untracked || recs.some((e) => e[1] !== ' ' && e[0] !== '?')
  return { state: inIndex && inTree ? 'both' : inIndex ? 'staged' : untracked ? 'untracked' : 'modified', untracked }
}
// An image file at a revision ('' = the working tree, ':' = the index, else a commit-ish), as a data URL
// for the diff preview. Only common image types, at most 3 MB (it travels as base64).
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif', svg: 'image/svg+xml' }
async function fileImage(repo, { ref = '', file }) {
  const f = String(file || '')
  const type = IMAGE_TYPES[f.split('.').pop().toLowerCase()]
  if (!type) throw new GitError(say('not an image'))
  let buf
  if (ref === '') {
    buf = await fsx.read(await workPath(repo, f))
  } else {
    const r = String(ref)
    if (r.startsWith('-')) throw new GitError(say('bad revision'))
    buf = await git(repo, ['show', r === ':' ? `:${f}` : `${r}:${f}`], { raw: true })
  }
  if (buf.length > 3 * 1024 * 1024) throw new GitError(say('Image is larger than 3 MB: open it in the editor to view'))
  return { src: `data:${type};base64,${buf.toString('base64')}`, size: buf.length }
}
const TEXT_MAX_BYTES = 2 * 1024 * 1024
const TEXT_MAX_LINES = 20_000
const TEXT_BINARY_PROBE = 8_000
function tooManyLines(buf) {
  if (!buf.length) return false
  let lines = 0
  let i = -1
  while ((i = buf.indexOf(10, i + 1)) !== -1) {
    if (++lines > TEXT_MAX_LINES) return true
  }
  return buf[buf.length - 1] !== 10 && ++lines > TEXT_MAX_LINES
}
/** A text file at a revision ('' = working tree, ':' = index, else a revision) with its content id. */
async function fileText(repo, { ref = '', file } = {}) {
  const f = String(file || '')
  if (!f) throw new GitError(say('file is required'))
  const r = ref == null ? '' : String(ref)
  if (r.startsWith('-')) throw new GitError(say('bad revision'))
  let buf, id
  // the diff's text differs from these bytes after a clean filter or encoding (working tree) or a textconv driver (any revision)
  const attrs = await git(repo, ['check-attr', 'filter', 'working-tree-encoding', 'diff', '--', f]).catch(() => '')
  const attr = (k) => { const v = attrs.match(new RegExp(`: ${k}: (.*)$`, 'm'))?.[1]; return v && v !== 'unspecified' && v !== 'unset' ? v : '' }
  const driver = attr('diff')
  const textconv = driver && driver !== 'set' && (await git(repo, ['config', '--get', `diff.${driver}.textconv`]).catch(() => '')).trim()
  if (textconv || (r === '' && (attr('filter') || attr('working-tree-encoding')))) throw new GitError(say('This file goes through a Git filter, so only its changes are shown'))
  if (r === '') {
    try {
      const p = await workPath(repo, f)
      if ((await fsx.size(p)) > TEXT_MAX_BYTES) return { tooLarge: true }
      buf = await fsx.read(p)
    } catch (e) {
      throw e instanceof GitError ? e : new GitError(e.message)
    }
  } else {
    const spec = r === ':' ? `:0:${f}` : `${r}:${f}`
    id = (await git(repo, ['rev-parse', spec])).trim()
    if (Number((await git(repo, ['cat-file', '-s', id])).trim()) > TEXT_MAX_BYTES) return { tooLarge: true }
    buf = await git(repo, ['cat-file', 'blob', id], { raw: true })
  }
  if (buf.length > TEXT_MAX_BYTES) return { tooLarge: true }
  if (buf.subarray(0, TEXT_BINARY_PROBE).includes(0)) return { binary: true }
  if (tooManyLines(buf)) return { tooLarge: true }
  if (!id) {
    const top = (await paths(repo)).toplevel
    id = (await git(top, ['hash-object', '--stdin', `--path=${f}`], { input: buf })).trim()
  }
  return { text: buf.toString('utf8'), bytes: buf.length, id }
}
const devNull = () => (process.platform === 'win32' ? 'NUL' : '/dev/null')

// ---------- log ----------

const SEP = '\x1f'
// Orca's own checkpoint snapshots (refs/orca/checkpoints/*) keep its rewind working; in the history
// they are only noise, as stashes are. "All branches" walks every ref but these (git's --exclude
// applies to the next --all only, so it comes first), and their labels are dropped from every row.
// Labels are filtered here rather than with --decorate-refs-exclude, which would also turn off
// git's default label set and show other custom refs that are hidden today.
const CHECKPOINTS = 'refs/orca/checkpoints/'
const ALL_REFS = ['--exclude=refs/stash', `--exclude=${CHECKPOINTS}*`, '--all']
const REC = '\x1e'

// ---------- shared cache: worktrees of one repository share history ----------
// Every worktree of a repository has the same commits and refs, so their log and commit details
// are cached once per repository (its common git dir). A cheap fingerprint of all refs tells when
// the cache is stale; only "which commit is HEAD" differs per worktree and is applied afterwards.
const commonDirs = new Map()
async function commonDir(repo) {
  const k = hostKey(norm(repo))
  if (!commonDirs.has(k)) {
    const d = (await git(repo, ['rev-parse', '--git-common-dir'])).trim()
    commonDirs.set(k, norm(hpath().resolve(repo, d)))
  }
  return commonDirs.get(k)
}
/** Share an answer for a moment: one refresh asks the same question several times. */
const shortMemo = new Map()
// Dropped wherever the short answers are (anything that may have changed the repository, a Refresh): the remotes kept longer too
shortMemo.clear = function () {
  Map.prototype.clear.call(this)
  remoteMemo.clear()
}
// fn(entry): setting entry.ms keeps this one answer for another time than `ms` (a failed read, kept as briefly as before)
function cached(map, key, ms, fn, max = 200) {
  key = hostKey(key) // the same path on two machines is two repositories
  const hit = map.get(key)
  if (hit && Date.now() - hit.at < (hit.ms ?? ms)) return hit.p
  const entry = { at: Date.now() }
  const p = (entry.p = Promise.resolve().then(() => fn(entry)))
  map.set(key, entry)
  p.catch(() => map.get(key)?.p === p && map.delete(key))
  if (map.size > max) map.delete(map.keys().next().value)
  return p
}
const memo = (key, ms, fn) => cached(shortMemo, key, ms, fn)
function refsFingerprint(repo) {
  return memo('fp|' + repo, 300, async () => {
    const raw = await git(repo, ['for-each-ref', '--format=%(objectname) %(refname)'])
    return createHash('sha1').update(raw).digest('hex')
  })
}
/** HEAD's commit and branch (null when detached or before the first commit), in one git call. */
function headInfo(repo) {
  return memo('head|' + repo, 300, async () => {
    const out = await git(repo, ['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD', '--'], { okCodes: [0] }).catch(() => '') // no commits yet: nothing
    const [oid, ref] = out.trim().split(/\s+/)
    return { oid: /^[0-9a-f]{40}$/.test(oid || '') ? oid : null, branch: ref?.startsWith('refs/heads/') ? ref.slice(11) : null }
  })
}
const logCache = new Map() // key -> { sig, commits }
const showCache = new Map() // common|hash -> details (commits never change)
function remember(map, key, value, max) {
  map.delete(key)
  map.set(key, value)
  if (map.size > max) map.delete(map.keys().next().value)
  return value
}

/** Move the "HEAD" decoration onto this worktree's HEAD commit. */
async function applyHead(repo, commits) {
  const { oid: head, branch } = await headInfo(repo).catch(() => ({ oid: null, branch: null }))
  return commits.map((c) => {
    let refs = c.refs.filter((r) => r !== 'HEAD').map((r) => (r.startsWith('HEAD -> ') ? r.slice(8) : r))
    if (c.hash === head) {
      if (branch) refs = [`HEAD -> ${branch}`, ...refs.filter((r) => r !== branch)]
      else refs = ['HEAD', ...refs]
    }
    return refs === c.refs ? c : { ...c, refs }
  })
}

async function log(repo, opts = {}) {
  // Search results and single-file history are not shared; the plain graph is.
  const shareable = !opts.search && !opts.file
  if (!shareable) return logUncached(repo, opts)
  if (opts.all) headInfo(repo).catch(() => {}) // only the answer's HEAD mark needs it: asked now, beside the rest
  const [common, sig] = await Promise.all([commonDir(repo), refsFingerprint(repo)])
  // The current-branch view depends on this worktree's HEAD; the all-branches view does not.
  const headKey = opts.all ? '' : (await headInfo(repo)).oid || ''
  const key = hostKey(JSON.stringify([common, !!opts.all, opts.ref || '', headKey, +opts.limit || 200, +opts.skip || 0]))
  const hit = logCache.get(key)
  let commits
  if (hit && hit.sig === sig) commits = hit.commits
  else commits = remember(logCache, key, { sig, commits: await logUncached(repo, opts) }, 60).commits
  if (!+opts.skip && !currentHost() && process.env.GIT_CONTROL_COMMIT_GRAPH !== '0') testHooks.commitGraph = new Promise((r) => setTimeout(r, 0)).then(() => commitGraphOnce(repo, common)) // after this answer is on its way
  return applyHead(repo, commits)
}

/**
 * The commit-graph file (objects/info/commit-graph, the one `git gc` and `git maintenance` write).
 * Without it `git log --date-order` walks the whole history before its first line: 0.7 s a page of
 * the graph on git/git, 1.3-1.6 s on microsoft/vscode, against 0.05-0.25 s with it. A fresh clone has
 * none until gc runs, so Git Control writes it: in the background, once per repository and start,
 * after the first page, only on this machine, when none is there and the history has
 * COMMIT_GRAPH_MIN commits or more, with no other git of ours running. Never when the person turned
 * it off (core.commitGraph or gc.writeCommitGraph false; GIT_CONTROL_COMMIT_GRAPH=0 turns off only
 * ours), in a shallow clone, with grafts or replace refs, during a merge, rebase, cherry-pick, revert
 * or bisect, while gc, maintenance or another commit-graph write holds its lock, or in a folder it
 * cannot write. Any failure is silent and not tried again until the next start. Git writes the file
 * to a temporary name and renames it, so a stop leaves the repository as it was; the write is never
 * stopped by us with its tree (not in GIT_STOP_TREE): on Windows the real git finishes and cleans up.
 */
const COMMIT_GRAPH_MIN = 10_000
const commitGraphTried = new Set()
export async function commitGraphOnce(repo, common) {
  if (process.env.GIT_CONTROL_COMMIT_GRAPH === '0' || currentHost() || commitGraphTried.has(common)) return false
  commitGraphTried.add(common)
  try {
    const P = path
    const out = (args) => git(repo, args).then((o) => o.trim(), () => '')
    const [objects, dir, shallow, cfg, replace] = await Promise.all([
      out(['rev-parse', '--git-path', 'objects']),
      gitDir(repo),
      out(['rev-parse', '--is-shallow-repository']),
      out(['config', '--type=bool', '--get-regexp', '^(core\\.commitgraph|gc\\.writecommitgraph)$']),
      out(['for-each-ref', '--count=1', '--format=x', process.env.GIT_REPLACE_REF_BASE || 'refs/replace/'])
    ])
    if (!objects || shallow !== 'false' || /\sfalse$/m.test(cfg) || replace) return false
    const obj = P.resolve(repo, objects)
    const info = P.join(obj, 'info')
    const has = (f) => existsSync(f)
    const busy = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG'].some((f) => has(P.join(dir, f)))
    if (busy || has(P.join(common, 'info', 'grafts')) || has(P.join(common, 'gc.pid')) || has(P.join(obj, 'maintenance.lock'))) return false
    if (has(P.join(info, 'commit-graph')) || has(P.join(info, 'commit-graphs')) || has(P.join(info, 'commit-graph.lock'))) return false
    await fsp.access(has(info) ? info : obj, fsp.constants.W_OK)
    const count = +(await out(['rev-list', '--count', `--max-count=${testHooks.commitGraphMin ?? COMMIT_GRAPH_MIN}`, ...ALL_REFS])) || 0
    if (count < (testHooks.commitGraphMin ?? COMMIT_GRAPH_MIN)) return false
    for (let waited = 0; localGits > 0; waited += 250) {
      if (waited > 30_000) return false
      await new Promise((r) => setTimeout(r, 250))
    }
    if (has(P.join(info, 'commit-graph')) || has(P.join(common, 'gc.pid'))) return false
    // GIT_NO_LAZY_FETCH: in a partial clone a missing object is never fetched from the network for this
    await git(repo, ['-c', 'core.commitGraph=true', 'commit-graph', 'write', '--reachable', '--no-progress'], { timeout: 5 * 60_000, env: { GIT_NO_LAZY_FETCH: '1' } })
    return true
  } catch {
    return false
  }
}

/** A commit's labels from a full %D, short as the panel shows them; `remotes` says which are remote branches (a local one can have the same name). */
function labelsOf(raw) {
  // "grafted" (where a shallow history stops) and "replaced" are git's marks, not refs; a ref named so is refs/…/grafted here
  const full = raw ? raw.split(', ').filter((r) => !r.startsWith(CHECKPOINTS) && r !== 'grafted' && r !== 'replaced') : []
  const remotes = full.filter((r) => r.startsWith('refs/remotes/')).map((r) => r.slice(13))
  return { refs: full.map((r) => r.replace(/^(HEAD -> |tag: )?refs\/(?:heads|tags|remotes)\//, '$1')), remotes: remotes.length ? remotes : undefined }
}

/** A path as a .gitignore line that matches only itself: its wildcards, a leading ! or #, trailing spaces escaped. */
const ignoreLiteral = (p) => p.replace(/[\\[*?!#]| (?= *$)/g, '\\$&')
/**
 * What a person types in the graph's search by file name, as a pathspec pattern: `*` and `?` stay
 * wildcards, a `[` is only itself, so "[id]" finds pages/[id].tsx and not every name with an i or a d.
 * A backslash means a folder (src\app), on every system: it becomes `/`.
 */
const fileSearchGlob = (q) => q.replace(/\\/g, '/').replace(/\[/g, '[[]')

async function logUncached(repo, { all = false, limit = 200, skip = 0, search = '', mode = 'all', ref, file } = {}) {
  const args = [
    'log',
    '--decorate=full', // for labelsOf, whatever log.decorate says
    '--date-order', // newest first across branches: a compact graph, as Git Extensions shows
    `--max-count=${Math.min(+limit || 200, 1000)}`,
    `--skip=${+skip || 0}`,
    `--format=%H${SEP}%P${SEP}%an${SEP}%ae${SEP}%at${SEP}%D${SEP}%s${REC}`
  ]
  const q = String(search || '')
  if (q && (mode === 'all' || !mode)) return searchAll(repo, { all, limit, skip, search: q })
  if (q && mode === 'author') args.push(`--author=${q}`, '-i', '--fixed-strings')
  else if (q && mode === 'content') args.push(`-S${q}`)
  else if (q && mode === 'hash') args.push('--no-walk', req(q, 'hash'))
  else if (q && mode !== 'file') args.push(`--grep=${q}`, '-i', '--fixed-strings')
  // One file's history follows its renames: --follow takes exactly one pathspec, read literally so
  // pages/[id].tsx is not a pattern matching pages/i.tsx. A name that is a folder now cannot be followed
  // (that would list the folder's files too): then that file only, by onePath, without renames.
  const folderNow = file && (await git(repo, ['cat-file', '-t', `HEAD:${String(file)}`]).catch(() => '')).trim() === 'tree'
  if (file && !folderNow) args.push('--follow')
  // Stashes are listed in the Stash tab; in the graph their internal commits are only noise.
  if (all && mode !== 'hash') args.push(...ALL_REFS)
  else if (ref) args.push(req(ref, 'ref'))
  args.push('--')
  if (file) args.push(...(folderNow ? onePath(String(file)) : [`:(literal)${file}`]))
  else if (q && mode === 'file') args.push(`*${fileSearchGlob(q)}*`)
  let raw
  try {
    raw = await git(repo, args)
  } catch (e) {
    if (/does not have any commits|bad default revision|unknown revision/.test(e.message)) return []
    throw e
  }
  return raw
    .split(REC)
    .map((r) => r.replace(/^\n/, ''))
    .filter(Boolean)
    .map((r) => {
      const [hash, parents, author, email, time, refs, subject] = r.split(SEP)
      return {
        hash,
        parents: parents ? parents.split(' ') : [],
        author,
        email,
        time: +time,
        ...labelsOf(refs),
        subject
      }
    })
}

/**
 * Search everything at once: message (title and description), author (name or email), changed file
 * paths, commit hash and branch/tag names. Each kind runs in parallel; the union is listed newest
 * first. Every commit says what matched (`match`) and, for files and refs, which one (`matchFile`,
 * `matchRef`), so the panel can show why a row is there. Short searches (under 3 characters) match
 * whole words only and skip file and branch names, where they would match almost everything.
 */
async function searchAll(repo, { all = false, limit = 200, skip = 0, search = '' } = {}) {
  const q = String(search || '').trim()
  if (!q) return []
  const short = q.length < 3
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(short ? `(^|[^\\p{L}\\p{N}_])${esc}($|[^\\p{L}\\p{N}_])` : esc, 'iu')
  const want = Math.min(+limit || 200, 1000) + (+skip || 0)
  const scope = all ? ALL_REFS : []
  const RS = '\x1e'
  const US = '\x1f'
  const scan = (extra, format, tail = []) =>
    git(repo, ['log', '--date-order', `--max-count=${short ? want * 4 : want}`, `--format=${format}`, ...extra, ...scope, '--', ...tail]).catch(() => '')
  const glob = q.replace(/[*?[]/g, '[$&]') // the search text, literal, inside a pathspec pattern (a backslash is a folder separator on Windows)
  // Files: a "*text*" pattern makes git diff every commit (seconds on a big history). Matching the
  // files that exist now and asking for their exact paths is ~10x faster; the pattern is kept for
  // small histories, where it also finds deleted files.
  const fileScan = async () => {
    if (short) return ''
    const lower = q.toLowerCase()
    const now = (await git(repo, ['ls-files', '-z']).catch(() => '')).split('\0').filter((f) => f && f.toLowerCase().includes(lower))
    if (now.length && now.length <= 60) return scan(['--name-only'], `${RS}%H${US}%at`, now.map((f) => `:(literal)${f}`))
    const count = +(await git(repo, ['rev-list', '--count', ...(all ? ALL_REFS : ['HEAD'])]).catch(() => '0')) || 0
    return count <= 5000 ? scan(['--name-only'], `${RS}%H${US}%at`, [`:(icase)*${glob}*`]) : ''
  }
  const [msgRaw, authRaw, fileRaw, hash, refs] = await Promise.all([
    scan(['--grep', q, '-i', '--fixed-strings'], `%H${US}%at${US}%s${US}%b${RS}`),
    scan(['--author', q, '-i', '--fixed-strings'], `%H${US}%at${US}%an${US}%ae${RS}`),
    fileScan(),
    /^[0-9a-f]{4,40}$/i.test(q)
      ? git(repo, ['rev-parse', '--verify', '-q', `${q}^{commit}`], { okCodes: [0, 1] })
          .then((h) => (h.trim() ? git(repo, ['log', '-1', `--format=%H${US}%at`, h.trim()]).then((o) => [o.trim().split(US)]) : []))
          .catch(() => [])
      : [],
    git(repo, ['for-each-ref', '--format=%(objectname) %(refname:short)', 'refs/heads', 'refs/remotes', 'refs/tags'])
      .then((out) => out.split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([, n]) => (short ? n.split(/[/_.-]/).some((p) => p.toLowerCase() === q.toLowerCase()) : n.toLowerCase().includes(q.toLowerCase()))))
      .catch(() => [])
  ])
  const hits = new Map() // hash -> { at, match:Set, file, ref }
  const add = (h, at, kind, extra = {}) => {
    if (!/^[0-9a-f]{40}$/.test(h || '')) return
    const e = hits.get(h) || { at: +at || 0, match: new Set() }
    e.match.add(kind)
    if (at) e.at = +at
    Object.assign(e, Object.fromEntries(Object.entries(extra).filter(([k]) => !e[k])))
    hits.set(h, e)
  }
  for (const rec of msgRaw.split(RS)) {
    const [h, at, subject = '', body = ''] = rec.replace(/^\n/, '').split(US)
    if (re.test(subject)) add(h, at, 'message')
    else if (re.test(body)) add(h, at, 'body')
  }
  for (const rec of authRaw.split(RS)) {
    const [h, at, name = '', mail = ''] = rec.replace(/^\n/, '').split(US)
    if (re.test(name) || re.test(mail)) add(h, at, 'author')
  }
  for (const rec of fileRaw.split(RS)) {
    const lines = rec.split('\n').filter(Boolean)
    if (!lines.length) continue
    const [h, at] = lines[0].split(US)
    const file = lines.slice(1).find((f) => f.toLowerCase().includes(q.toLowerCase())) || lines[1]
    add(h, at, 'file', { file })
  }
  for (const [h, at] of hash) add(h, at, 'hash')
  if (refs.length) {
    const byTip = new Map()
    for (const [h, n] of refs) if (!byTip.has(h)) byTip.set(h, n)
    const times = await git(repo, ['log', '--no-walk=unsorted', '--stdin', `--format=%H${US}%at`], { input: [...byTip.keys()].join('\n') + '\n' }).catch(() => '')
    for (const l of times.split('\n').filter(Boolean)) {
      const [h, at] = l.split(US)
      add(h, at, 'ref', { ref: byTip.get(h) })
    }
  }
  const ordered = [...hits.entries()].sort((a, b) => b[1].at - a[1].at).slice(+skip || 0, want)
  if (!ordered.length) return []
  const raw = await git(repo, ['log', '--decorate=full', '--no-walk=unsorted', '--stdin', `--format=%H${SEP}%P${SEP}%an${SEP}%ae${SEP}%at${SEP}%D${SEP}%s${REC}`], { input: ordered.map(([h]) => h).join('\n') + '\n' })
  return raw
    .split(REC)
    .map((r) => r.replace(/^\n/, ''))
    .filter(Boolean)
    .map((r) => {
      const [hash2, parents, author, email, time, refs2, subject] = r.split(SEP)
      const e = hits.get(hash2) || { match: new Set() }
      return { hash: hash2, parents: parents ? parents.split(' ') : [], author, email, time: +time, ...labelsOf(refs2), subject, match: [...e.match], matchFile: e.file, matchRef: e.ref }
    })
}

async function commitShow(repo, args) {
  // A direct open can precede History. Use this worktree until its common directory is known.
  const dir = norm(repo)
  const key = hostKey((commonDirs.get(hostKey(dir)) || dir) + '|' + req(args.hash, 'hash'))
  const hit = showCache.get(key)
  if (hit && /^[0-9a-f]{40}$/.test(args.hash)) {
    // refs move; read the current ones (cheap) instead of trusting the cache
    const refs = (await git(repo, ['log', '-1', '--decorate=full', '--format=%D', hit.hash])).trim()
    return { ...hit, ...labelsOf(refs) }
  }
  const out = await commitShowUncached(repo, args)
  if (!/^[0-9a-f]{40}$/.test(args.hash)) return out
  remember(showCache, key, out, 400)
  return out
}

/** `--name-status -z`: STATUS\0path\0 (or STATUS\0old\0new\0 for renames and copies). */
function parseNameStatus(raw) {
  const ns = raw.split('\0').filter((x) => x !== '')
  const out = []
  for (let i = 0; i < ns.length; ) {
    const st = ns[i++]
    if (st[0] === 'R' || st[0] === 'C') out.push({ status: st[0], orig: ns[i++], path: ns[i++] })
    else out.push({ status: st[0], path: ns[i++] })
  }
  return out
}

/**
 * A merge against its first parent, whatever the person's log.diffMerges says (-m follows it on git 2.31+;
 * --diff-merges=first-parent is 2.31+ itself): separate with --first-parent is that diff on every git. An older
 * git knows no such key and ignores it.
 */
const FIRST_PARENT = ['log.diffMerges=separate']
/**
 * Paths from the top of the repository whatever diff.relative says: --no-relative is git 2.28+, as diff.relative
 * itself, so the setting is turned off for the call; an older git has no such setting to obey.
 */
const NOT_RELATIVE = ['diff.relative=false']
async function commitShowUncached(repo, { hash }) {
  const h = req(hash, 'hash')
  // A merge commit has no single diff; like Git Extensions, show it against its first parent.
  const raw = await git(repo, [
    'show', '-1', '--no-color', '--root', '-m', '--first-parent', '-M', '--raw', '--numstat', '-z',
    '--no-textconv', '--ignore-submodules=none',
    '--decorate=full',
    '--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%cn%x00%ct%x00%D%x00%B',
    h, '--'
  ], { config: [...FIRST_PARENT, ...NOT_RELATIVE] })
  const fields = raw.split('\0')
  const [full, parents, author, email, atime, committer, ctime, refs, body] = fields
  // Only the first raw header has a leading newline. Paths are separate NUL-delimited fields.
  const filesOut = []
  let i = 9
  while (fields[i]?.trimStart().startsWith(':')) {
    const status = fields[i++].split(' ').pop()[0]
    if (status === 'R' || status === 'C') filesOut.push({ status, orig: fields[i++], path: fields[i++] })
    else filesOut.push({ status, path: fields[i++] })
  }
  // numstat -z: "add\tdel\tpath\0" or "add\tdel\t\0old\0new\0"
  const stats = new Map()
  while (i < fields.length) {
    const m = fields[i++].match(/^(\S+)\t(\S+)\t(.*)$/s)
    if (!m) continue
    if (!m[3]) i++ // old name
    stats.set(m[3] || fields[i++], { add: m[1], del: m[2] })
  }
  for (const f of filesOut) Object.assign(f, stats.get(f.path))
  return {
    hash: full,
    parents: parents ? parents.split(' ') : [],
    author,
    email,
    time: +atime,
    committer,
    ctime: +ctime,
    ...labelsOf(refs),
    message: body.trim(),
    files: filesOut
  }
}

/**
 * The pathspec of exactly one file: its name taken literally, and nothing under a folder of the same name
 * (a file that became a folder in the same commit would otherwise bring the folder's files along).
 */
// A special character stands in brackets: Git on Windows reads "\[" as a folder separator.
const onePath = (file) => [`:(literal)${file}`, `:(exclude,glob)${String(file).replace(/\\/g, '\\\\').replace(/[*?[]/g, '[$&]')}/**`]

/**
 * One file per name: a name that is a folder on disk now (another branch, a detached tab left open) would have
 * git take, replace or empty that whole folder, so such a name is refused before git runs. A name ending in /
 * is a folder by choice, and a submodule is a folder git knows as one. One look per list, as each list goes to
 * its own git command, so the look's command line is never the longer one.
 */
async function refuseFolders(r, lists, verb) {
  const named = lists.map((list) => list.map(String).filter((n) => !n.endsWith('/'))).filter((list) => list.length)
  if (!named.length) return
  const top = (await paths(r)).toplevel
  let folders = []
  // files git keeps under a name: a folder too, also when it is gone from disk (staging a file there must
  // drop them from the index, the file having replaced them, so Stage looks at the disk only)
  const indexed = []
  for (const list of named) {
    folders.push(...(await fsx.dirs(top, list)))
    if (verb !== 'staged') indexed.push(...(await git(r, ['--literal-pathspecs', 'ls-files', '-z', '--', ...list.map((n) => n + '/')])).split('\0').filter(Boolean))
  }
  const holds = (n) => indexed.some((f) => f.startsWith(n + '/'))
  folders = [...new Set([...folders, ...named.flat().filter(holds)])]
  let subs = []
  if (folders.length) {
    const gitlinks = (out) => out.split('\0').filter((e) => e.startsWith('160000 ')).map((e) => e.slice(e.indexOf('\t') + 1))
    subs = gitlinks(await git(r, ['--literal-pathspecs', 'ls-files', '-s', '-z', '--', ...folders]))
    // unstaging a submodule's staged removal brings back the one HEAD holds, unless files are staged in its place
    if (verb === 'unstaged') subs.push(...gitlinks(await git(r, ['--literal-pathspecs', 'ls-tree', '-z', 'HEAD', '--', ...folders], { okCodes: [0, 128] })).filter((n) => !holds(n)))
    folders = folders.filter((n) => !subs.includes(n))
  }
  if (folders.length) throw new GitError(say({ discarded: '{name} is a folder now; nothing was discarded', staged: '{name} is a folder now; nothing was staged', unstaged: '{name} is a folder now; nothing was unstaged' }[verb] || '{name} is a folder now; nothing was discarded', { name: folders[0] }))
  return subs // the names that are submodules
}

async function commitFileDiff(repo, { hash, file }) {
  const h = req(hash, 'hash')
  const out = await git(repo, [
    'show',
    '--no-color',
    '--format=',
    '-M',
    '-m', // merges: the diff against the first parent (-m --first-parent: --diff-merges=first-parent is git 2.31+)
    '--first-parent',
    h,
    '--',
    ...onePath(String(file))
  ], { upTo: true, config: FIRST_PARENT })
  return trunc(out)
}

// ---------- branches & tags ----------

const refsCache = new Map() // repo -> { sig, value }
async function refs(repo, { fresh = false } = {}) {
  const [sig, head] = await Promise.all([refsFingerprint(repo), headInfo(repo)])
  const key = sig + '|' + (head.branch || head.oid)
  const hit = refsCache.get(hostKey(repo))
  if (!fresh && hit && hit.key === key) return hit.value
  const value = await refsUncached(repo)
  remember(refsCache, hostKey(repo), { key, value }, 30)
  return value
}

async function refsUncached(repo) {
  const fmt = [
    '%(refname)',
    '%(refname:short)',
    '%(objectname:short)',
    '%(upstream:short)',
    '%(upstream:track,nobracket)',
    '%(HEAD)',
    '%(committerdate:unix)',
    '%(subject)'
  ].join(SEP)
  const raw = await git(repo, [
    'for-each-ref',
    `--format=${fmt}`,
    '--sort=-committerdate',
    'refs/heads',
    'refs/remotes',
    'refs/tags'
  ])
  const local = []
  const remote = []
  const tags = []
  for (const line of raw.split('\n')) {
    if (!line) continue
    const [full, name, hash, upstream, track, head, date, subject] = line.split(SEP)
    const item = { name, hash, date: +date, subject }
    if (full.startsWith('refs/heads/')) {
      const ahead = +(track.match(/ahead (\d+)/)?.[1] || 0)
      const behind = +(track.match(/behind (\d+)/)?.[1] || 0)
      local.push({ ...item, branch: full.slice(11), upstream, ahead, behind, gone: track === 'gone', current: head === '*' })
    } else if (full.startsWith('refs/remotes/')) {
      if (full.endsWith('/HEAD')) continue
      remote.push({ ...item, branch: full.slice(13) })
    } else tags.push(item)
  }
  return { local, remote, tags }
}

/**
 * The branch (or tag) a listed name stands for. Git lists branch x as heads/x (tag x as tags/x) when both exist:
 * that name reads the right commit, but where Git wants a branch or a tag it takes x only.
 */
async function plainName(repo, name, kind = 'heads') {
  if (!name.startsWith(kind + '/')) return name
  return (await git(repo, ['rev-parse', '--verify', '-q', `refs/${kind}/${name}`], { okCodes: [0, 1] })).trim() ? name : req(name.slice(kind.length + 1), 'name') // checked again: heads/-x is no name either
}

/** A branch by its full ref, so a tag of the same name is never read instead: the remote's copy, else the local one (or null). */
async function branchRef(repo, name, remote) {
  for (const ref of [remote && `refs/remotes/${remote}/${name}`, `refs/heads/${name}`])
    if (ref && (await git(repo, ['rev-parse', '--verify', '-q', ref], { okCodes: [0, 1] })).trim()) return ref
  return null
}

// Round 9v, part 6, A1: a commit or push that a hook stopped is told as such. Decided here: it failed, Git printed no
// "fatal:" or "error:" of its own, and one of the hooks that runs for it exists (core.hooksPath counts, and on a server
// reached over SSH too: Git itself is asked where the hook is and whether it is there)
const HOOKS = { commit: ['pre-commit', 'prepare-commit-msg', 'commit-msg'], push: ['pre-push'] }
async function hookStopped(repo, kind, e) {
  const m = String(e?.message || '')
  // our own words about the way there (a dropped or unreachable server) are no hook's doing
  if (/dropped while the change was being made|may already have been made|^Could not reach |ssh-copy-id/.test(m)) return e
  // Git's own closing line of a refused push is not an error of Git's: the remote's refusal ([rejected]) is
  if (/^(fatal|error):(?! failed to push some refs)/m.test(m) || (kind === 'push' && /\[(remote )?rejected\]/.test(m))) return e
  for (const name of HOOKS[kind]) {
    const at = (await git(repo, ['rev-parse', '--git-path', `hooks/${name}`]).catch(() => '')).trim()
    if (!at) continue
    const there = await git(repo, ['diff', '--no-index', '--quiet', '--', at, at]).then(() => true, () => false)
    if (!there) continue
    const words = kind === 'commit' ? say('The {hook} hook stopped the commit. Fix what it reports, then commit again.', { hook: name }) : say('The {hook} hook stopped the push. Fix what it reports, then push again.', { hook: name })
    const err = new GitError(`${words}\n${m.trim()}`)
    err.hook = name
    return err
  }
  return e
}
async function push(repo, { force = false, tags = false, remote, branch, hash } = {}) {
  const st = parseStatus(await git(repo, ['status', '--porcelain=v2', '--branch', '-z']))
  const b = branch ? await plainName(repo, req(branch, 'branch')) : st.branch
  if (!b) throw new GitError(say('HEAD is detached; check out a branch to push'))
  if (remote) req(remote, 'remote')
  const args = ['push']
  if (force) args.push('--force-with-lease')
  if (tags) args.push('--follow-tags')
  if (hash) {
    // push only up to this commit: <hash>:refs/heads/<branch> on the branch's remote
    if (!/^[0-9a-f]{4,40}$/i.test(hash)) throw new GitError(say('bad commit'))
    const up = st.branch === b && st.upstream ? st.upstream.split('/')[0] : null
    const r = await defaultRemote(repo, remote || up)
    if (!r) throw new GitError(say('this repository has no remote; add one in Settings → Remotes'))
    args.push(r, `${hash}:refs/heads/${b}`)
    return git(repo, args, net).catch(async (e) => { throw await hookStopped(repo, 'push', e) })
  }
  if (!st.upstream || branch) {
    const r = await defaultRemote(repo, remote)
    if (!r) throw new GitError(say('this repository has no remote; add one in Settings → Remotes'))
    args.push('-u', r, `refs/heads/${b}`) // in full: a tag may have the same name
  } else if (remote) args.push(remote, `refs/heads/${b}`) // the remote asked for, not where a plain push would go; tracking stays
  return git(repo, args, net).catch(async (e) => { throw await hookStopped(repo, 'push', e) })
}

// ---------- worktrees ----------

async function worktrees(repo) {
  const raw = await git(repo, ['worktree', 'list', '--porcelain'])
  const list = []
  let cur = null
  for (const line of raw.split('\n')) {
    if (!line) {
      if (cur) list.push(cur)
      cur = null
      continue
    }
    const sp = line.indexOf(' ')
    const key = sp < 0 ? line : line.slice(0, sp)
    const val = sp < 0 ? '' : line.slice(sp + 1)
    if (key === 'worktree') cur = { path: val, branch: null, head: null }
    else if (!cur) continue
    else if (key === 'HEAD') cur.head = val
    else if (key === 'branch') cur.branch = val.replace(/^refs\/heads\//, '')
    else if (key === 'detached') cur.detached = true
    else if (key === 'bare') cur.bare = true
    else if (key === 'locked') cur.locked = val || true
    else if (key === 'prunable') cur.prunable = val || true
  }
  if (cur) list.push(cur)
  const top = norm((await paths(repo)).toplevel)
  list.forEach((w, i) => {
    w.main = i === 0
    w.current = norm(w.path) === top
  })
  return list
}

async function worktreeAdd(repo, { path: p, branch, newBranch, base, detach }) {
  const target = reqPath(p, 'path')
  const args = ['worktree', 'add']
  if (detach) args.push('--detach')
  if (newBranch) args.push('-b', req(newBranch, 'branch name'))
  args.push(hpath().resolve(repo, target))
  if (newBranch && base) args.push(req(base, 'base'))
  else if (branch) args.push(detach ? req(branch, 'branch') : await plainName(repo, req(branch, 'branch')))
  return git(repo, args, net)
}

// ---------- config ----------

async function configList(repo, { scope }) {
  const s = scope === 'global' ? '--global' : '--local'
  const raw = await git(scope === 'global' ? undefined : repo, ['config', s, '--list', '-z'], {
    okCodes: [0, 1] // exit 1 when the global file does not exist yet
  })
  return raw
    .split('\0')
    .filter(Boolean)
    .map((e) => {
      const nl = e.indexOf('\n')
      return nl < 0 ? { key: e, value: '' } : { key: e.slice(0, nl), value: e.slice(nl + 1) }
    })
}

/**
 * A key git accepts: section[.subsection].name. The section and name are letters, digits and -, the
 * subsection anything but a line break or NUL (spaces too). Checked in linear time, at most 1000 characters.
 */
function configKeyOk(k) {
  if (k.length > 1000 || /[\n\0]/.test(k)) return false
  const first = k.indexOf('.')
  const last = k.lastIndexOf('.')
  if (first < 1 || last === k.length - 1) return false
  return /^[a-z0-9][a-z0-9-]*$/i.test(k.slice(0, first)) && /^[a-z][a-z0-9-]*$/i.test(k.slice(last + 1)) && (first === last || last > first + 1)
}

async function configSet(repo, { scope, key, value }) {
  const k = req(key, 'key')
  if (!configKeyOk(k)) throw new GitError(say('"{key}" is not a valid config key', { key: k }))
  const s = scope === 'global' ? '--global' : '--local'
  return git(scope === 'global' ? undefined : repo, ['config', s, k, String(value ?? '')])
}

async function configUnset(repo, { scope, key }) {
  const k = req(key, 'key')
  const s = scope === 'global' ? '--global' : '--local'
  return git(scope === 'global' ? undefined : repo, ['config', s, '--unset-all', k], {
    okCodes: [0, 5]
  })
}

// ---------- stash ----------

async function stashList(repo) {
  const raw = await git(repo, ['stash', 'list', `--format=%gd${SEP}%H${SEP}%ct${SEP}%gs`])
  return raw
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [ref, hash, time, subject] = l.split(SEP)
      return { ref, hash, time: +time, subject }
    })
}
const stashRef = (r) => {
  if (!/^stash@\{\d+\}$/.test(String(r))) throw new GitError(say('invalid stash ref'))
  return r
}
/** Places tests run code at (a stash made between the check and the use); nothing in normal use. */
export const testHooks = {}
/** For the tests: forget what each machine's git version says. */
export const forgetGitVersions = () => gitVersions.clear()
/** For the tests: what the bare-repository rule says of a folder ('' when git may run there). */
export const bareRuleOf = (dir) => bareRule(dir).then(() => '', (e) => e.message)
/** For the tests: the common git dir of a folder or a server locator, as the worker works it out. */
export const commonDirOf = (p) => inRepo(p, (dir) => gitCommonAbsolute(dir).then((x) => x.common))
/**
 * The stash `a` names: by its commit (`hash`, checked to be a stash still) or by its place (`ref`). A commit is
 * passed to git as it is, never turned into a place that a newer stash would move.
 */
async function stashTarget(repo, a) {
  if (a.hash == null) return stashRef(a.ref)
  const hash = String(a.hash)
  if (!/^[0-9a-f]{40,64}$/i.test(hash)) throw new GitError(say('invalid stash ref'))
  const list = (await git(repo, ['stash', 'list', '--format=%H'])).split('\n')
  if (!list.includes(hash)) throw new GitError(say('stash not found'))
  await testHooks.stashBetween?.()
  return hash
}

// ---------- helpers for external CLIs ----------

/** Run any program, by its full path (spawnProgram); resolves { code, stdout, stderr }; code -1 when it cannot start. */
// Tests start a stand-in for gh and glab instead (the name shown to people stays gh or glab)
const TOOL_BINS = { gh: process.env.GIT_CONTROL_GH_BIN || 'gh', glab: process.env.GIT_CONTROL_GLAB_BIN || 'glab' }
/**
 * `glab api --hostname` refuses a host with a port (gitlab.example.com:8081: "invalid hostname"), while
 * glab takes the same host from GITLAB_HOST. So a host with a port goes to `glab api` that way instead.
 */
/** BASE_ENV with `env` over it; a PATH given replaces Windows' Path whatever its case. */
function withEnv(env) {
  if (!env) return BASE_ENV
  const out = { ...BASE_ENV }
  if ('PATH' in env) for (const k of Object.keys(out)) if (k.toUpperCase() === 'PATH') delete out[k]
  return Object.assign(out, env)
}
function glabHostArgs(name, args, env) {
  if (name !== 'glab' || args[0] !== 'api') return { args, env }
  const i = args.indexOf('--hostname')
  if (i < 0 || !String(args[i + 1] || '').includes(':')) return { args, env }
  return { args: [...args.slice(0, i), ...args.slice(i + 2)], env: { ...env, GITLAB_HOST: args[i + 1] } }
}
// `tree`: stop what it started too (see stopProgram). Never for Orca's own CLI: it may have started the
// Orca service that other windows and terminals live in, so only the CLI itself is stopped.
export function runProc(name, args, { cwd, input, timeout = 60_000, env, raw = false, maxBytes = 0, localCwd = false, tree = name !== ORCA_BIN } = {}) {
  let bin = TOOL_BINS[name] || name
  ;({ args, env } = glabHostArgs(name, args, env))
  // gh and glab off PATH (Orca started from the Dock gets launchd's short PATH, without Homebrew):
  // where they are installed, as for the AI tools, with their folder first on the PATH they get
  if ((bin === 'gh' || bin === 'glab') && !programPath(bin, withEnv(env))) {
    const off = findProgram(bin, { dirs: agentDirs() })
    if (off) (bin = off), (env = { ...env, PATH: [...new Set([path.dirname(off), ...pathDirs(pathOf(withEnv(env)))])].join(path.delimiter) })
  }
  // Tools (gh, glab, the AI agents) run on this machine: a repository on a remote host has no folder
  // here, so they start in the temp folder and get what they need from git through their input.
  if (cwd && currentHost() && !localCwd) cwd = os.tmpdir() // localCwd: a folder made on this machine
  return new Promise((resolve) => {
    let child
    try {
      child = spawnProgram(bin, args, { cwd, windowsHide: true, env: withEnv(env), group: tree })
    } catch (e) {
      return resolve({ code: -1, stdout: raw ? Buffer.alloc(0) : '', stderr: e.message })
    }
    const out = []
    const err = []
    let outLen = 0
    let tooLarge = false
    let stopped = false
    let settled = false
    // stop it and what it started; answer when its pipes close, or soon after even if something holds one open
    const stop = () => {
      if (stopped) return
      stopped = true
      if (tree) stopProgram(child)
      else child.kill()
      setTimeout(() => finish(child.exitCode), STOP_GRACE)
    }
    const timer = setTimeout(() => {
      err.push(Buffer.from(`\n${name} timed out after ${Math.round(timeout / 1000)} s`))
      stop()
    }, timeout)
    child.stdout.on('data', (d) => {
      if (tooLarge || settled) return
      outLen += d.length
      if (maxBytes > 0 && outLen > maxBytes) {
        tooLarge = true
        out.length = 0
        stop()
        return
      }
      out.push(d)
    })
    child.stderr.on('data', (d) => settled || err.push(d))
    function finish(code) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (tree || !stopped) release(child) // kill() only: what it left running may still write; drained, never a closed pipe
      const buf = tooLarge ? Buffer.alloc(0) : Buffer.concat(out)
      resolve({ code, stdout: raw ? buf : buf.toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), ...(tooLarge ? { tooLarge: true } : {}) })
    }
    child.on('error', (e) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: -1, stdout: raw ? Buffer.alloc(0) : '', stderr: e.message })
    })
    child.on('close', (code) => finish(code))
    child.stdin.on('error', () => {})
    child.stdin.end(input ?? '')
  })
}

// ---------- full-tab graph ----------

// Orca names a tab after its file: "Git.control" reads as the tool's name (the .control extension opens
// Git Control). The extension stays lowercase: Orca's phone app matches it case-sensitively.
const TAB_FILE = 'Git.control'
const OLD_TAB_FILES = ['.orca-git-graph.gitgraph', 'Git.Control']

/**
 * A text file's contents, '' when there is no such file. Any other failure (no permission, a OneDrive file that is
 * locked or online only, an SSH read that failed) is an error that names the file: read as empty and written back,
 * it would replace everything the file had.
 */
export async function readOrNone(file) {
  try {
    return await fsx.read(file, 'utf8')
  } catch (e) {
    if (e?.code === 'ENOENT') return ''
    throw new GitError(say('Could not read {file}, so it was left as it is: {reason}', { file, reason: e?.message || e }))
  }
}

/**
 * Keep Git Control tab files (this one and the "untitled.gitgraph" the + menu creates) out of
 * `git status` in every worktree of the repo, through .git/info/exclude: never committed or shared.
 */
async function ignoreGraphFiles(repo, { top } = {}) {
  // the top's Git.control is hidden only while it is ours (or not there): a project's own stays in git status
  top ??= (await tabFileOwner((await paths(repo)).toplevel, TAB_FILE, true).catch(() => 'theirs')) !== 'theirs'
  const common = await commonDir(repo)
  const P = hpath()
  const exclude = P.join(common, 'info', 'exclude')
  // one at a time per file: the side panel and a tab both ask when they load, and two appends that each read
  // "not there yet" would add the block twice
  return inFolder(hostKey(exclude), async () => {
  const was = await readOrNone(exclude)
  let cur = was
  // only the one at the top: "Git.control" alone (before 0.28.2) also hid a project's own in any folder
  const old = cur.split(/\r?\n/).includes(TAB_FILE)
  const lines = cur.split(/\r?\n/).filter((l) => l !== TAB_FILE && (top || l !== `/${TAB_FILE}`))
  if (old || !top) cur = lines.join('\n')
  const add = ['*.gitgraph', ...(top ? [`/${TAB_FILE}`] : []), `/${TAB_DIR}/`].filter((x) => !lines.includes(x))
  if (add.length) await fsx.mkdirp(P.dirname(exclude))
  const next = add.length ? cur + (cur && !cur.endsWith('\n') ? '\n' : '') + (lines.includes('*.gitgraph') ? '' : '# Git Control tabs\n') + add.join('\n') + '\n' : cur
  if (next === was) return
  // only lines added: appended, so the lines there are never rewritten; else replaced whole, never cut short
  if (next.startsWith(was)) await fsx.append(exclude, next.slice(was.length))
  else await fsx.replace(exclude, next)
  })
}

/**
 * Whether a file at the top of `top` is one Git Control made, so it may be written over or removed: 'none' (nothing
 * there), 'ours', or 'theirs'. Ours is a plain file (never a link or a folder) that Git does not track, whose content
 * is one of the tab files Git Control has written: empty, {"repo"} (before tab files were signed) or {"repo","sig"}.
 */
export async function tabFileOwner(top, name, inRepo) {
  const f = hpath().join(top, name)
  const kind = await fsx.kind(f)
  if (!kind) return 'none'
  if (kind !== 'file') return 'theirs'
  // icase: one file on a case-insensitive disk, whichever spelling the project tracks
  if (inRepo && (await git(top, ['ls-files', '--', `:(literal,icase)${name}`])).trim()) return 'theirs'
  const text = await fsx.read(f, 'utf8').catch(() => null)
  if (text == null || text.length > 64 * 1024) return 'theirs'
  if (!text.trim()) return 'ours'
  let d
  try {
    d = JSON.parse(text)
  } catch {
    return 'theirs'
  }
  const keys = d && typeof d === 'object' && !Array.isArray(d) ? Object.keys(d) : null
  const plain = keys && typeof d.repo === 'string' && keys.every((k) => k === 'repo' || k === 'sig') && (d.sig === undefined || /^[0-9a-f]{64}$/.test(d.sig))
  return plain ? 'ours' : 'theirs'
}

/**
 * Write the tab's marker file (ignored by git) and open it as an Orca editor tab. With `focus: false`
 * the tab opens in its worktree in the background, without changing what the person is looking at.
 */
async function openGraphTab(repo, { focus = true } = {}) {
  const P = hpath()
  // a folder that is not a repository but holds some (ABC with A, B and C inside): the tab lives in
  // the folder, and Git Control shows the repositories inside it
  let top
  try {
    top = (await paths(repo)).toplevel
  } catch (e) {
    // on a server as here: reposInside asks there, and a server that does not answer, a damaged repository or a
    // folder Git refuses (its owner) is its error, never a plain folder
    if (!(await reposInside(repo)).children.length) throw e
    top = P.resolve(repo) // a server's path by that server's rules
  }
  // signed, so the tab takes the repository from it. Signed first: when that fails nothing is written or opened,
  // and a file signed earlier stays as it is
  const desc = { repo: toLocator(top) }
  const sig = await signTab(desc)
  const inRepo = !!(await fsx.kind(P.join(top, '.git')))
  // only a file Git Control made is written over or removed. A project's own Git.control (or one of the old
  // names) stays as it is: the tab then lives in .git-control/, and Git.control is no longer hidden from git status
  const owner = await tabFileOwner(top, TAB_FILE, inRepo)
  let file
  if (owner !== 'theirs') {
    file = P.join(top, TAB_FILE)
    if (inRepo) await ignoreGraphFiles(top, { top: true }) // ignored before the file exists, so it never shows as a change
    // tab files of earlier versions; removed first, since on Windows and macOS "Git.Control" and
    // "Git.control" are one file and writing would keep the old spelling
    const names = await fsx.readdir(top).catch(() => [])
    for (const old of OLD_TAB_FILES) if (names.includes(old) && (await tabFileOwner(top, old, inRepo)) === 'ours') await fsx.rm(P.join(top, old)).catch(() => {})
    // still there under the other spelling (theirs): not written through it
    if ((await tabFileOwner(top, TAB_FILE, inRepo)) === 'theirs') file = null
  }
  if (!file) {
    const dir = P.join(top, TAB_DIR)
    file = P.join(dir, TAB_FILE)
    await safeTabDir(top, file, { kind: await fsx.kind(dir), inRepo })
    if (inRepo) await ignoreGraphFiles(top, { top: false })
    const there = await fsx.kind(file)
    if (there && there !== 'file') throw tabFolderError(`${TAB_FILE} in it is not a plain file`)
  }
  // the tab reads which repository it shows from its file: a locator for one on a remote host
  await fsx.write(file, JSON.stringify({ ...desc, sig }) + '\n')
  await openInOrca(file, top, { focus, what: say('the tab') })
  return { opened: true }
}

/**
 * Open a file of a worktree as an Orca editor tab. On this machine through Orca's CLI (it can open in the
 * background); on a remote host through the host API, by the workspace Orca knows that folder as.
 */
async function openInOrca(file, top, { focus = true, what = say('the file') } = {}) {
  const host = currentHost()
  if (host) {
    if (!ORCA?.host.has('editor.open')) throw new GitError(say('This Orca version cannot open {what} on a remote host; update Orca', { what }))
    const P = path.posix
    const inside = (w) => file === w.dir || file.startsWith(w.dir.replace(/\/+$/, '') + '/')
    const { rows, scanFailed } = await listWorkspaces(ORCA)
    const ws = rows
      .map((w) => ({ ...w, ...parseLocator(w.path) }))
      .map((w) => ({ ...w, dir: w.path }))
      .filter((w) => w.host === host && inside(w))
      .sort((a, b) => b.dir.length - a.dir.length)[0]
    if (!ws) throw new GitError(scanFailed ? WORKSPACES_UNAVAILABLE : say('Orca has no workspace for {folder} on this host: add the folder in Orca to open {what} there', { folder: top, what }))
    await ORCA.host.call('editor.open', { workspaceId: ws.id, path: P.relative(ws.dir, file) })
    return
  }
  const r = await runProc(ORCA_BIN, ['file', 'open', file, '--worktree', `path:${path.resolve(top)}`, ...(focus ? ['--focus'] : []), '--json'], {
    timeout: 15_000
  })
  let res = null
  try {
    res = JSON.parse(r.stdout)
  } catch {}
  if (!res?.ok) throw new GitError(res?.error?.message || r.stderr.trim() || say('Orca could not open {what}', { what }))
}

// ---------- detached tabs ----------

// One view of the panel (a commit, a merge request, a diff…) in its own Orca tab: a file in .git-control/
// naming the repository and the view, opened through the same custom editor as Git.control.
const TAB_DIR = '.git-control'
const TAB_EXT = '.gitgraph'
const TAB_MAX_AGE = 7 * 24 * 3600 * 1000

/** The item's key: the repository, the view kind and its identity, never the title (a rename keeps the tab). */
export function tabKey(repo, sheet) {
  // identity only: a renamed request, another way to reach the forge or (in a merge request's diff) another
  // selected file keeps the tab; a local diff's file is its item
  const { title, label, via, url, protocol, locator, ...id } = sheet || {}
  if (id.kind === 'mrDiff') delete id.file
  // a pipeline run is the same run from a branch's list or a commit's
  if (id.kind === 'pipelines' && id.pipelineId != null) {
    delete id.branch
    delete id.sha
  }
  const fields = Object.keys(id).sort().map((k) => [k, id[k]])
  return createHash('sha256').update(JSON.stringify([repo, fields])).digest('hex').slice(0, 10)
}
// A tab file is opened only when this plugin wrote it. A file is just text in a folder, and a repository can
// ship one: its view would send requests to the host it names and run git in the folder it names. So each file
// carries a signature made with a secret that stays in the plugin's own storage, and the tab checks it first.
const TAB_SECRET_KEY = 'tabSecret.v1'
let tabSecret
// shortcut: a host without storage keeps the secret for this run only, so its tabs stop opening after a restart
const tabSecretOnce = () =>
  (tabSecret ||= (async () => {
    // a read that fails is an error, never "no secret yet": a new one would close every tab made before
    const saved = ORCA?.host.has('storage.get') ? (await ORCA.host.call('storage.get', { key: TAB_SECRET_KEY }))?.value : null
    if (typeof saved === 'string' && /^[0-9a-f]{64}$/.test(saved)) return saved
    const made = randomBytes(32).toString('hex')
    // a secret that could not be kept is not used: a tab signed with it would stop opening at the next start.
    // Without storage at all it lives as long as the plugin runs
    await storageSet(TAB_SECRET_KEY, made)
    return made
  })().catch((e) => {
    tabSecret = null
    throw e
  }))
/** What is signed: the repository, the folder, the view and the key, in the order the file is written. */
const tabBody = ({ repo, folder, sheet, key }) => JSON.stringify({ repo, ...(folder ? { folder } : {}), sheet, key })
export const signTab = async (desc) => createHmac('sha256', await tabSecretOnce()).update(tabBody(desc)).digest('hex')
async function verifyTab(desc) {
  if (!desc || typeof desc !== 'object' || typeof desc.sig !== 'string' || !/^[0-9a-f]{64}$/.test(desc.sig)) return { ok: false }
  return { ok: timingSafeEqual(Buffer.from(await signTab(desc)), Buffer.from(desc.sig)) }
}
/** A readable start of the tab's file name: safe characters only, at most 40 of them. */
export const tabLabel = (label) =>
  maskLogin(String(label || 'Tab'))
    .replace(/[^A-Za-z0-9 ._!#()+,-]/g, '-')
    .replace(/^[. ]+/, '')
    .slice(0, 40)
    .trim() || 'Tab'

/** The folder that holds the tab files: the Orca folder workspace when given, else the repository's top. */
async function tabTop({ repo, folder }) {
  return folder || (await paths(repo)).toplevel
}
const tabFolderError = (why) => new GitError(say('The tab folder {folder} cannot be used: {why}', { folder: TAB_DIR, why }))

/**
 * .git-control/ at `top`, checked before anything is written: a real folder (never a link), and in a
 * repository one that holds no tracked file and that Git ignores, `file` included. Made when missing.
 */
async function safeTabDir(top, file, { kind, inRepo }) {
  const P = hpath()
  const dir = P.join(top, TAB_DIR)
  if (kind === 'link') throw tabFolderError(say('it is a symbolic link'))
  if (kind && kind !== 'dir') throw tabFolderError(say('it is not a folder'))
  if (inRepo) {
    const want = [TAB_DIR + '/', P.relative(top, file).split(P.sep).join('/')]
    const allIgnored = async () => {
      // -z: names as they are, never quoted. -v -n: each name with the pattern that decides it (source, line,
      // pattern, name), as git 2.25 (seen in the old-git job) also lists a name that a ! pattern takes
      // back in, without -v
      const said = (await git(top, ['check-ignore', '--stdin', '-z', '-v', '-n'], { input: want.join('\0') + '\0', okCodes: [0, 1] })).split('\0')
      const ignored = new Set()
      for (let i = 0; i + 3 < said.length; i += 4) if (said[i] && !said[i + 2].startsWith('!')) ignored.add(said[i + 3])
      return want.every((p) => ignored.has(p))
    }
    const [tracked, ignored] = await Promise.all([tabFolderTracked(top), allIgnored()])
    if (tracked) throw tabFolderError(say('the repository tracks files in it'))
    // the exclude file is changed only when Git does not ignore the tabs yet (the first Detach of a repository)
    if (!ignored && !(await ignoreGraphFiles(top), await allIgnored())) throw tabFolderError(say('Git does not ignore it'))
  }
  if (!kind) await fsx.mkdirp(dir)
  return dir
}
/** Whether the repository tracks files in the tab folder, under any spelling (one folder on a case-insensitive disk). */
const tabFolderTracked = async (top) => !!(await git(top, ['ls-files', '--', `:(icase)${TAB_DIR}`])).trim()
const folderQueue = new Map()
/**
 * Run `fn` after everything queued before it for tab folder `k` (host and path): a Detach, a touch and the
 * tidying of one folder never overlap, so the tidying never removes a file another one has just reused.
 * Other folders do not wait.
 */
function inFolder(k, fn) {
  const run = (folderQueue.get(k) || Promise.resolve()).then(fn)
  const tail = run.catch(() => {})
  folderQueue.set(k, tail)
  tail.then(() => folderQueue.get(k) === tail && folderQueue.delete(k))
  return run
}
/** The tab file of `key` in `dir`, by its name ending; links are not tab files. */
async function findTabFile(dir, key) {
  const P = hpath()
  for (const n of await fsx.readdir(dir)) if (n.endsWith(` ${key}${TAB_EXT}`) && (await fsx.kind(P.join(dir, n))) === 'file') return P.join(dir, n)
  return null
}

async function detachTab({ repo, folder, sheet, label }) {
  if (!sheet || typeof sheet !== 'object' || typeof sheet.kind !== 'string') throw new GitError(say('Nothing to detach'))
  const P = hpath()
  // git's top, not the path the panel sent: a link or a sub-folder of the same repository keeps one file
  const repoTop = (await paths(repo)).toplevel
  const top = folder || repoTop
  const loc = toLocator(repoTop)
  const key = tabKey(loc, sheet)
  const dir = P.join(top, TAB_DIR)
  const tk = hostKey(dir)
  return inFolder(tk, async () => {
  // asked together: on an SSH host every question is a round trip, and Detach waits for all of them
  // kind, not exists: a server that does not answer stops the Detach, never skips the repository's checks
  const [kind, inRepo] = await Promise.all([fsx.kind(dir), fsx.kind(P.join(top, '.git')).then(Boolean)])
  const existing = kind === 'dir' ? await findTabFile(dir, key) : null // never read through a link: refused below
  const file = existing || P.join(dir, `${tabLabel(label)} ${key}${TAB_EXT}`)
  await safeTabDir(top, file, { kind, inRepo })
  // a repository inside a folder workspace keeps its tab in the folder: the tab needs it to mark its file as used
  const desc = { repo: loc, ...(folder ? { folder: toLocator(folder) } : {}), sheet, key }
  const content = JSON.stringify({ ...desc, sig: await signTab(desc) }) + '\n'
  // the same item keeps its file, but what it opens on is the latest: the selected file, the forge's address and login
  const same = existing && (await fsx.read(existing, 'utf8').then((t) => t === content, () => false))
  if (!same) await fsx.write(file, content) // new, changed since, or damaged: write it whole
  else await fsx.touch(file) // used again now, so the next detach's tidying keeps it
  await openInOrca(file, top, { focus: true, what: say('the tab') })
  // tidying after the tab is open: it never delays the tab (only files unused for days go). The folder is
  // checked again first, since it may have changed while Orca opened the tab
  inFolder(tk, async () => {
    // a git that cannot answer leaves everything in place
    // kind, not exists: a server that does not answer is an error here, never "no repository"
    if ((await fsx.kind(dir)) !== 'dir' || ((await fsx.kind(P.join(top, '.git'))) && (await tabFolderTracked(top)))) return
    await fsx.prune(dir, TAB_EXT, TAB_MAX_AGE, file)
  }).catch(() => {})
  return { opened: true, file }
  })
}

/**
 * The checkout of a merge request's project on this computer: an Orca workspace or a scanned repository
 * whose default remote is that project. Null when there is none (Open file is then disabled).
 */
async function reviewCheckout(orca, { provider, host, repo, local } = {}) {
  const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase()
  if (!host || !repo) return { path: null }
  let scan = ''
  try {
    scan = (await orca.host.call('settings.get', {})).settings.scanFolders || ''
  } catch {}
  const ws = ((await listWorkspaces(orca).catch(() => null))?.rows || []).filter((w) => w.path && !isLocator(w.path)).map((w) => w.path)
  const seen = new Set()
  // each candidate is checked where it lives: the panel's own repository may be on an SSH host, the rest are here
  const first = async (list) => {
    for (const p of list) {
      if (seen.has(p)) continue
      seen.add(p)
      const hit = await inRepo(p, async (dir) => {
        const where = await repoWhere(dir)
        return where && (!provider || where.kind === provider) && same(where.host, host) && same(where.path, repo) ? toLocator((await paths(dir)).toplevel) : null
      }).catch(() => null)
      if (hit) return hit
    }
    return null
  }
  // the repository itself and the workspaces first; only then what folder workspaces and Scan folders hold
  const direct = await first([...(local ? [String(local)] : []), ...ws])
  if (direct) return { path: direct }
  // a folder workspace holds its repositories inside (the same answer the picker uses, kept for a minute)
  const inFolders = (await pool(ws, 4, (w) => reposInside(w).catch(() => null))).flatMap((v) => (v && !v.isRepo ? v.children.map((c) => c.path) : []))
  const found = scanForRepos(String(scan).split(/[;\n]/).map((x) => x.trim()).filter(Boolean))
  return { path: await first([...inFolders, ...found]) }
}

async function touchTab({ repo, folder, key }) {
  if (!/^[0-9a-f]{10}$/.test(key || '')) return { touched: false }
  const dir = hpath().join(await tabTop({ repo, folder }), TAB_DIR)
  return inFolder(hostKey(dir), async () => {
    if ((await fsx.kind(dir)) !== 'dir') return { touched: false }
    const file = await findTabFile(dir, key)
    if (!file) return { touched: false }
    await fsx.touch(file)
    return { touched: true }
  })
}

// ---------- AI ----------

// The prompt holds other people's words (diffs, titles, descriptions), so it always goes on stdin:
// never on a command line, where cmd.exe would read its quotes and & (and cut it at 8191 characters)
// and other users of the machine could see it. Fixed arguments only, so a shell on Windows is safe.
// An agent that answers may not act. Every agent starts in an empty folder of its own (aiFolder), so no
// settings, hooks, instructions or MCP servers a repository carries are loaded, and with its tools off:
// Claude Code with no built-in tools, no MCP servers and only the user's own settings; Codex in its
// read-only sandbox without execpolicy rules (Codex has no switch for its shell tool: it can still read
// files, never write them or run a networked command; web search the user turned on stays on); OpenCode with every permission denied; Copilot with
// every tool off. A version that does not know one of these options is asked once more without it.
const OPENCODE_ANSWER = JSON.stringify({
  agent: { 'git-control-answer': { mode: 'primary', description: 'Answers from its input only, with no tools', permission: { '*': 'deny' } } },
  permission: { '*': 'deny' }
})
/** OpenCode 1.x on an argument it does not know: yargs' "Unknown argument", or the usage of `opencode run` alone. */
function opencodeRefusedStandalone(stderr) {
  const t = stderr.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
  if (/unknown (argument|option|flag)s?:?[^\n]*standalone/i.test(t)) return true
  return /opencode run\b/.test(t) && /--agent\b/.test(t) && /--attach\b/.test(t) && !/standalone/i.test(t)
}
const CODEX_FIXED = ['-c', 'approval_policy=never', '-c', 'project_root_markers=[]']
const COPILOT_NO_TOOLS = ['--available-tools=', '--deny-tool=shell', '--deny-tool=write', '--deny-tool=url', '--deny-tool=memory', '--disable-builtin-mcps', '--no-custom-instructions', '--no-ask-user']
const AI = {
  claude: {
    bin: 'claude',
    args: ['-p', '--output-format', 'text'],
    // an older Claude Code that refuses one ("unknown option '--tools'") is asked again without that one only;
    // never without the two that keep a folder's settings, hooks and MCP servers out: those mean "update"
    locked: [['--tools', ''], ['--strict-mcp-config'], ['--setting-sources', 'user'], ['--disable-slash-commands']],
    required: ['--tools', '--strict-mcp-config', '--setting-sources'],
    // commander: "error: unknown option '--tools'" as its first line, exit code 1
    refusedCode: 1,
    name: 'Claude Code',
    session: (p) => `claude "${p}"`
  },
  // the model and the locked options go before "-" (the prompt on stdin), which ends the options
  // -c approval_policy=never: no request to leave the sandbox, which an approval reviewer in the user's settings
  // could grant; -c project_root_markers=[]: the empty folder is the project, never a git repository around it
  // (a home folder kept in git) whose AGENTS.md and MCP servers would be loaded. Both in every argument list.
  codex: {
    bin: 'codex',
    args: ['exec', '--skip-git-repo-check', ...CODEX_FIXED, '-'],
    withModel: (m) => ['exec', '--skip-git-repo-check', ...CODEX_FIXED, '--model', m, '-'],
    locked: [['--sandbox', 'read-only'], ['--ignore-rules']],
    required: ['--sandbox'],
    // clap: "error: unexpected argument '--ignore-rules' found" as its first line, exit code 2 (a run that fails is 1)
    refusedCode: 2,
    name: 'Codex',
    session: (p) => `codex "${p}"`
  },
  // `opencode run` reads the message from stdin; `opencode <folder>` opens that folder, so a session's prompt is --prompt.
  // --standalone: a server of this very run must read the inline config — an opencode service already
  // running keeps the agents it started with, and the custom one comes back not found
  opencode: {
    bin: 'opencode',
    args: ['run', '--standalone', '--agent', 'git-control-answer'],
    env: { OPENCODE_CONFIG_CONTENT: OPENCODE_ANSWER, NO_COLOR: '1' },
    name: 'OpenCode',
    session: (p) => `opencode --prompt "${p}"`,
    flagRefused: Object.assign((r) => r.code > 0 && !r.stdout.trim() && opencodeRefusedStandalone(r.stderr), { flag: '--standalone' })
  },
  // without -p, Copilot takes piped stdin as the prompt and answers once (-s: the answer only);
  // a session that starts with a prompt is -i
  copilot: {
    bin: 'copilot',
    args: ['-s', '--no-color', ...COPILOT_NO_TOOLS],
    env: { COPILOT_ALLOW_PROCESS_SPAWN: '0', NO_COLOR: '1' },
    name: 'Copilot',
    session: (p) => `copilot -i "${p}"`
  }
}

/**
 * Where an agent CLI is, when the PATH Orca gave the worker does not have it (Orca started before the
 * install, or from the Dock, which gets launchd's short PATH). From each tool's install documentation:
 *   Claude Code  ~/.local/bin (native installer, code.claude.com/docs/en/setup); npm -g
 *   Codex        %LOCALAPPDATA%\Programs\OpenAI\Codex\bin (chatgpt.com/codex/install.ps1), ~/.local/bin
 *                (install.sh), npm -g, Homebrew (github.com/openai/codex README)
 *   OpenCode     ~/.opencode/bin (opencode.ai/install), npm -g, Homebrew, Scoop, Chocolatey
 *   Copilot      ~/.local/bin and /usr/local/bin (gh.io/copilot-install), WinGet, npm -g, Homebrew
 *                (github.com/github/copilot-cli README)
 *   gh, glab     Homebrew (/opt/homebrew/bin on Apple silicon, /usr/local/bin on Intel), ~/.local/bin, ~/bin
 * npm -g: %APPDATA%\npm on Windows (npm's default prefix), /usr/local/bin, ~/.npm-global/bin or nvm's
 * ~/.nvm/versions/node/<version>/bin elsewhere.
 * The Codex desktop app's own codex.exe is not used: it lies in the app's versioned, protected
 * WindowsApps folder and the app declares no command for other programs.
 */
function agentDirs(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming')
    return [
      path.join(roaming, 'npm'),
      path.join(home, '.local', 'bin'),
      path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin'),
      path.join(home, '.opencode', 'bin'),
      path.join(local, 'Microsoft', 'WinGet', 'Links'),
      path.join(home, 'scoop', 'shims'),
      path.join(env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin')
    ]
  }
  return [
    path.join(home, '.local', 'bin'),
    path.join(home, '.opencode', 'bin'),
    ...nvmDirs(env, home),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, 'bin'),
    ...(platform === 'darwin' ? ['/opt/homebrew/bin'] : ['/home/linuxbrew/.linuxbrew/bin']),
    '/usr/local/bin',
    '/usr/bin'
  ]
}
/** nvm's Node versions, newest first: npm -g puts a CLI there, and nvm adds it to PATH only in a shell. */
function nvmDirs(env, home) {
  const root = path.join(env.NVM_DIR || path.join(home, '.nvm'), 'versions', 'node')
  let names = []
  try {
    names = readdirSync(root).filter((n) => /^v\d+\.\d+\.\d+$/.test(n))
  } catch {}
  const num = (n) => n.slice(1).split('.').map(Number)
  names.sort((a, b) => num(b).reduce((d, x, i) => d || x - num(a)[i], 0))
  return names.map((n) => path.join(root, n, 'bin'))
}
/** Windows: the PATH of the current user and of the machine as the registry has them now, with %VARS% filled in. */
let registryRead = null // { day, p }: read once a day, for every agent at once
function registryPath() {
  const day = new Date().toDateString()
  if (registryRead?.day !== day) registryRead = { day, p: readRegistryPath() }
  return registryRead.p
}
async function readRegistryPath() {
  // tests only: the registry's PATH as given, so a test never finds what this machine has installed
  if (process.env.GIT_CONTROL_REGISTRY_PATH != null) return pathDirs(process.env.GIT_CONTROL_REGISTRY_PATH, 'win32')
  const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  const read = (key) => runProc(sys, ['query', key, '/v', 'Path'], { timeout: 5000 }).then((r) => /\sPath\s+REG_(?:EXPAND_)?SZ\s+(.*)/i.exec(r.stdout)?.[1]?.trim() || '', () => '')
  const [user, machine] = await Promise.all([read('HKCU\\Environment'), read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment')])
  const fill = (v) => v.replace(/%([^%]+)%/g, (m, k) => process.env[k] ?? m)
  return pathDirs(fill(machine + ';' + user), 'win32')
}
// An agent's program for the day: { bin, env } or null. Refresh in the AI dialog looks again (forgetAgents).
const agentFound = new Map()
const forgetAgents = () => (agentFound.clear(), modelLists.clear(), (registryRead = null), forgetPrograms())
function agentProgram(a) {
  // tests only: GIT_CONTROL_AI_BIN_DIR holds stand-ins named <bin>.mjs, which run with Node
  const stand = process.env.GIT_CONTROL_AI_BIN_DIR
  if (stand) return Promise.resolve({ bin: path.join(stand, a.bin + '.mjs'), env: a.env })
  const day = new Date().toDateString()
  const hit = agentFound.get(a.bin)
  // not found is asked again after a minute; Refresh asks at once
  if (hit && hit.day === day && (hit.found !== false || Date.now() - hit.at < 60_000)) return hit.p.then((v) => (v && !existsSync(v.bin) ? (agentFound.delete(a.bin), agentProgram(a)) : v))
  const p = (async () => {
    const onPath = programPath(a.bin, BASE_ENV)
    if (onPath) return { bin: onPath, env: a.env }
    const reg = process.platform === 'win32' ? await registryPath() : []
    const bin = findProgram(a.bin, { dirs: [...reg, ...agentDirs()] })
    if (!bin) return null
    // what the CLI starts in turn (node for an npm one) may be missing from our PATH too
    const PATH = [...new Set([path.dirname(bin), ...reg, ...pathDirs(pathOf(BASE_ENV))])].join(path.delimiter)
    return { bin, env: { ...a.env, PATH } }
  })()
  const entry = { day, p, at: Date.now() }
  agentFound.set(a.bin, entry)
  p.then((v) => (entry.found = !!v))
  return p
}

/**
 * The model an agent answers with. Nothing chosen: no option at all, the CLI's own default (the command line of before).
 * Each CLI's documentation, for its option and for what can be offered without a login or a prompt:
 *   Claude Code  --model <alias or full name>; aliases fable, opus, sonnet, haiku (code.claude.com/docs/en/model-config,
 *                code.claude.com/docs/en/cli-reference). No command lists models: the aliases, and Other…
 *   Codex        --model, -m (learn.chatgpt.com/docs/developer-commands?surface=cli); `codex debug models` prints the
 *                model catalog Codex sees as JSON (same page): its entries with visibility "list", read on demand
 *   OpenCode     --model provider/model on `opencode run` (opencode.ai/docs/models). The CLI page documents no command
 *                that lists models (opencode.ai/docs/cli): Other… only
 *   Copilot      --model auto or a model ID of the Supported models table (docs.github.com/en/copilot/reference/
 *                copilot-cli-reference/cli-command-reference). No command lists models: auto, and Other…
 * The ID reaches cmd.exe for a .cmd agent on Windows: plain characters only, never read as an option.
 */
const MODEL_ID = /^(?!-)[A-Za-z0-9._\-/:@]{1,100}$/
/** A model ID as asked for: '' for the agent's default; anything else must be a plain ID or it is refused. */
function modelId(m) {
  if (m == null || m === '') return ''
  if (typeof m !== 'string' || !MODEL_ID.test(m)) throw new GitError(say('A model ID may hold only letters, digits and . _ - / : @, may not start with -, and has at most 100 characters'))
  return m
}
const MODEL_STABLE = { claude: ['fable', 'opus', 'sonnet', 'haiku'], codex: [], opencode: [], copilot: ['auto'] }
const modelLists = new Map() // agent -> { day, p }: read once a day; Refresh reads again
/** What a model picker offers for an agent: [{ id, name }], from the CLI where it can list them, else the documented names. */
function agentModels(agent) {
  const day = new Date().toDateString()
  const hit = modelLists.get(agent)
  if (hit && hit.day === day) return hit.p
  const stable = (MODEL_STABLE[agent] || []).map((id) => ({ id, name: id }))
  const p = (async () => {
    if (agent !== 'codex') return { models: stable, listed: false }
    const prog = await agentProgram(AI.codex)
    if (!prog) return { models: stable, listed: false }
    const r = await runProc(prog.bin, ['debug', 'models'], { timeout: 15_000, env: prog.env })
    try {
      const models = JSON.parse(r.stdout).models.filter((x) => x && x.visibility === 'list' && MODEL_ID.test(x.slug)).map((x) => ({ id: x.slug, name: String(x.display_name || x.slug).slice(0, 80) }))
      return { models, listed: true }
    } catch {
      return { models: stable, listed: false }
    }
  })()
  modelLists.set(agent, { day, p })
  return p
}
/** An agent with the model it answers with: AI[id] and { model }. */
const agentOf = (pick) => {
  const id = typeof pick === 'string' ? pick : pick?.id
  return { ...(AI[id] || AI.claude), model: typeof pick === 'object' ? modelId(pick?.model) : '' }
}
/** The agent's arguments: the model, then each locked option the program has not refused (`drop`). */
function argsOf(a, drop = new Set()) {
  const base = !a.model ? a.args : a.withModel ? a.withModel(a.model) : [...a.args, '--model', a.model]
  const locked = (a.locked || []).filter((o) => !drop.has(o[0])).flat()
  return base.at(-1) === '-' ? [...base.slice(0, -1), ...locked, '-'] : [...base, ...locked]
}
/**
 * The locked option an older version refused, or null: only from the program's own error, its exit code for a refused
 * option (Claude Code: commander, 1; Codex: clap, 2) and the error as the first line it prints. Never from text further
 * on: Codex prints the prompt (a diff, which may hold any line) to stderr before a run that fails for another reason.
 */
export function refusedOption(a, r) {
  if (!a.locked || r.code !== a.refusedCode || r.stdout.trim()) return null
  const first = r.stderr.replace(ANSI, '').split(/\r?\n/).find((l) => l.trim()) || ''
  const m = /^\s*error:\s*(?:unknown option|unexpected argument|unrecognized option|unknown argument)\s+['"](--[\w-]+)['"]/i.exec(first)
  return m && a.locked.some((o) => o[0] === m[1]) ? m[1] : null
}
/**
 * A new empty folder for one agent run, in a folder only this user can write to: an agent reads
 * instructions (CLAUDE.md, AGENTS.md) from its folder's parents too, and Linux's /tmp is shared.
 */
function aiFolder() {
  let base = os.tmpdir() // per user on Windows (%TEMP%) and macOS ($TMPDIR)
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    base = process.env.XDG_RUNTIME_DIR && path.isAbsolute(process.env.XDG_RUNTIME_DIR) && existsSync(process.env.XDG_RUNTIME_DIR) ? process.env.XDG_RUNTIME_DIR : path.join(os.homedir(), '.cache')
    mkdirSync(base, { recursive: true, mode: 0o700 })
  }
  return mkdtempSync(path.join(base, 'orca-git-ai-'))
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g // colour codes
/** One prompt to one agent CLI: the prompt on stdin, the answer on stdout. */
async function askAI(a, prompt, opts = {}) {
  // the agents run on this machine, also for a repository on a remote host: the folder is local
  // never the repository's folder (opts.cwd is not used): only the prompt reaches the agent
  const dir = aiFolder()
  try {
    const prog = await agentProgram(a)
    if (!prog) return { code: -1, stdout: '', stderr: `${a.bin} not found` }
    // a login in an address (a remote in a config file of the diff) is not the agent's to read
    const run = (args) => runProc(prog.bin, args, { ...opts, cwd: dir, localCwd: true, env: prog.env, input: opts.loginsHidden ? prompt : maskLogin(prompt) })
    const drop = new Set()
    let args = argsOf(a)
    let r = await run(args)
    for (let f; (f = refusedOption(a, r)) && !drop.has(f) && drop.size < a.locked.length; ) {
      if (a.required?.includes(f)) return { code: 1, stdout: '', stderr: `Error: This version of ${a.name} does not know ${f}, which Git Control needs to start it safely. Update ${a.name} and try again.` }
      drop.add(f)
      r = await run((args = argsOf(a, drop)))
    }
    // OpenCode 1.x has no --standalone and refuses it (it prints the usage of `opencode run`): only then
    // once more without it. 1.x has no background service, so its own server reads the inline agent.
    if (a.flagRefused?.(r)) r = await run(args.filter((x) => x !== a.flagRefused.flag))
    return { ...r, stdout: r.stdout.replace(ANSI, '').replace(/\r\n/g, '\n') }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

/** What went wrong, readable: not installed, or the CLI's own error (its "Error:" line first, colour codes removed). */
function aiFailure(a, r) {
  const lines = r.stderr.replace(ANSI, '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim())
  // cmd.exe without such a command: "'copilot' is not recognized as …" (in the system's language)
  if (r.code === -1) return new GitError(say('{agent} CLI ({bin}) was not found on PATH. Install it, or restart Orca if you installed it after Orca started.', { agent: a.name, bin: a.bin }))
  if (a.bin === 'opencode' && lines.some((l) => /Agent not found/i.test(l)))
    return new GitError(say('OpenCode did not load the answer-only agent of Git Control. Update OpenCode (opencode upgrade) and try again; if it still fails, stop the OpenCode background service and try again.'))
  const at = lines.findIndex((l) => /^\s*Error:/.test(l))
  // a chosen model the CLI refuses: say so, and that the default answers; it is never swapped for another
  if (a.model && lines.some((l) => /model/i.test(l) && /not (found|available|supported|exist|allowed|enabled|valid)|unknown|invalid|unsupported|no access|does not have access|isn't|is not|cannot|can't|denied|unavailable/i.test(l)))
    return new GitError(say('The model {model} is not available for {agent} with this account. Choose "Agent default" under Model, or another model.', { model: a.model, agent: a.name }) + `\n${(at >= 0 ? lines.slice(at, at + 2) : lines.slice(-2)).join('\n')}`)
  return new GitError((at >= 0 ? lines.slice(at, at + 3) : lines.slice(-3)).join('\n') || `${a.name} failed`)
}

async function aiCommitMessage(repo, agent, { instructions = '', scope: want = 'auto' } = {}) {
  const a = agentOf(agent)
  let diff = want === 'all' ? '' : await git(repo, ['diff', '--cached', '--no-color', '-U2'], { upTo: true })
  let scope = 'staged changes'
  if (want === 'staged' && !diff.trim()) throw new GitError(say('Nothing is staged'))
  if (!diff.trim()) {
    diff = await git(repo, ['diff', 'HEAD', '--no-color', '-U2'], { okCodes: [0, 128], upTo: true })
    scope = 'all uncommitted changes'
  }
  if (!diff.trim()) throw new GitError(say('There are no changes to describe'))
  const recent = await git(repo, ['log', '-8', '--format=%s'], { okCodes: [0, 128] }).catch(() => '')
  const prompt = [
    `Write a git commit message for the ${scope} below.`,
    'Rules: one subject line under 72 characters in the imperative mood; if the change is not trivial,',
    'add a blank line and a short body of bullet points. Match the style of the recent commits when there are any.',
    'Output ONLY the commit message: no quotes, no code fences, no explanations.',
    String(instructions).trim() ? `Extra instructions from the user: ${String(instructions).trim()}` : '',
    recent.trim() ? `\nRecent commits:\n${recent.trim()}` : '',
    `\nDiff:\n${diff.length > 60_000 ? diff.slice(0, 60_000) + '\n… (diff truncated)' : diff}`
  ].join('\n')
  const r = await askAI(a, prompt, { timeout: 100_000 })
  if (r.code !== 0) throw aiFailure(a, r)
  return r.stdout
    .trim()
    .replace(/^```[a-z]*\n?|```$/g, '')
    .replace(/^(["'])([\s\S]*)\1$/, '$2') // only a matching pair around the whole message
    .trim()
}

/** Open a terminal in the repo's Orca workspace running the agent with a conflict-resolution prompt. */
async function aiResolve(orca, repo, agent) {
  const a = agentOf(agent)
  const { rows, scanFailed } = await listWorkspaces(orca)
  const ws = rows.find((w) => isWorkspaceOf(w, repo))
  if (!ws) throw new GitError(scanFailed ? WORKSPACES_UNAVAILABLE : say('This repository is not an Orca workspace, so a terminal cannot be opened for it'))
  const state = await repoState(repo)
  const conflicted = (await git(repo, ['diff', '--name-only', '--diff-filter=U'])).trim().split('\n').filter(Boolean)
  const op = state || 'merge'
  const prompt =
    `A git ${op} is in progress in this repository and ${conflicted.length || 'some'} file${conflicted.length === 1 ? ' has' : 's have'} conflicts (run git status to list them). ` +
    'Resolve every conflict by understanding what both sides intended and keeping both changes where possible. ' +
    'Remove all conflict markers, make sure the code still builds, then stage the resolved files with git add. ' +
    `Do not commit and do not run git ${op} --continue or --abort; I will review and continue myself.`
  // The command goes through the terminal's shell: keep only plain characters (no quotes, %, $, \).
  const safe = prompt.replace(/[^\w .,:;()'\/-]/g, ' ')
  // a terminal here starts the agent by the path Git Control found (a terminal on a server: by name, there)
  const prog = ws.host ? null : await agentProgram(a)
  const command = prog && !/\.mjs$/.test(prog.bin) ? await terminalCommand(a.session(safe), prog.bin) : a.session(safe)
  const { terminalId } = await orca.host.call('terminal.create', {
    workspaceId: ws.identityId || ws.id, // the same id may exist on another server
    title: { rebase: tr('AI rebase ({agent})', { agent: a.name }), 'cherry-pick': tr('AI cherry-pick ({agent})', { agent: a.name }), revert: tr('AI revert ({agent})', { agent: a.name }) }[op] || tr('AI merge ({agent})', { agent: a.name }),
    command
  })
  return { terminalId, agent: a.name }
}

// ---------- merge requests (GitHub pull requests, GitLab merge requests, Bitbucket Cloud pull requests) ----------

const FORGES = ['github', 'gitlab', 'bitbucket']
const forgeName = (kind) => ({ github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket' })[kind] || 'GitLab'

/**
 * Where a remote lives: host (with the port of an http(s) URL), project path (GitLab subgroups
 * included), protocol for the API and the credential lookup, and which service it is. SSH remotes
 * map to the https host without the SSH port.
 */
export function parseRemote(url) {
  const s = String(url).trim()
  let m = s.match(/^(https?):\/\/(?:[^@/]+@)?([^/:]+)(?::(\d+))?\/(.+?)(?:\.git)?\/?$/)
  let protocol = 'https'
  let hostname
  let port = ''
  let p
  if (m) [, protocol, hostname, port = '', p] = m
  else {
    m = s.match(/^(?:ssh:\/\/)?[^@/]+@([^:/]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/)
    if (!m) return null
    ;[, hostname, p] = m
    hostname = hostname.replace(/^(ssh|altssh)\.(github\.com|gitlab\.com|bitbucket\.org)$/i, '$2')
  }
  p = p.replace(/^\/+/, '')
  // the project path goes into API addresses as written: a "." or ".." part would point somewhere else
  if (p.split('/').some((x) => x === '.' || x === '..')) return null
  const host = port ? `${hostname}:${port}` : hostname
  const forced = process.env.GITX_API_KIND // tests only
  // Bitbucket Cloud only: a self-hosted Bitbucket (Server / Data Center) has another API
  const kind = FORGES.includes(forced) ? forced : /github/i.test(hostname) ? 'github' : /^bitbucket\.org$/i.test(hostname) ? 'bitbucket' : 'gitlab' // self-hosted GitLab is the common case
  return { host, hostname, path: p, kind, protocol, web: `${protocol}://${host}/${p}` }
}

const toolOk = (bin, args, env) => runProc(bin, args, { timeout: 15_000, env }).then((r) => r.code === 0, () => false)
// Tool and sign-in checks are slow (a process each) and rarely change: remember them for a minute.
const toolMemo = new Map()
const slow = (key, fn, ms = 60_000) => cached(toolMemo, key, ms, fn)
// Bitbucket has no CLI like gh / glab: only the saved Git login (an API token or app password) reaches it
const cliFor = (kind) => (kind === 'github' ? 'gh' : kind === 'bitbucket' ? null : 'glab')
/** What to set up for a service, in words: its CLI, or for Bitbucket a token Git keeps. */
const setupName = (kind) => cliFor(kind) || 'a Bitbucket API token'
const installed = (bin) => (bin ? slow('v|' + bin, () => toolOk(bin, ['--version'])) : Promise.resolve(false))
// whether winget is there: a yes for the session (runSetup forgets it when the person presses an install); a no, which
// may be a slow start of winget, is asked again after five minutes
const canInstall = () => (process.platform === 'win32' ? slow('winget', (e) => toolOk('winget', ['--version']).then((ok) => (ok || (e.ms = 5 * 60_000), ok)), Infinity) : Promise.resolve(false))
const cliSignedIn = (kind, host) =>
  cliFor(kind) ? slow(`auth|${kind}|${host}`, async () => (await installed(cliFor(kind))) && toolOk(cliFor(kind), ['auth', 'status', '--hostname', host])) : Promise.resolve(false)

/**
 * The service of a remote. A host named neither github nor gitlab is GitHub Enterprise when
 * `git config gitcontrol.provider github` says so or gh is signed in to it; otherwise GitLab.
 */
async function remoteWhere(repo, remote) {
  const facts = await remoteFacts(repo)
  const where = parseRemote(remote === 'origin' && facts.origin ? facts.origin : (await git(repo, ['remote', 'get-url', remote])).trim())
  if (!where) return null
  const set = facts.provider
  if (FORGES.includes(set)) where.kind = set
  else if (!process.env.GITX_API_KIND && !/github|gitlab|bitbucket/i.test(where.hostname) && (await cliSignedIn('github', where.host))) where.kind = 'github'
  return where
}

/** The remote to use: `preferred` when given, else the branch's own, else origin, else the first one. */
const configFiles = new Map() // a local repository -> its config files: { common, own } (own: a worktree's config.worktree), or null
/** The files Git reads a repository's settings from that the plugin can look at for free: null on a server or a bare path. */
function configFilesOf(repo) {
  let files = configFiles.get(repo)
  if (files === undefined) {
    files = null
    try {
      const dot = path.join(repo, '.git')
      if (statSync(dot).isDirectory()) files = { common: path.join(dot, 'config'), own: path.join(dot, 'config.worktree') }
      else {
        const dir = path.resolve(repo, readFileSync(dot, 'utf8').match(/^gitdir: (.+)$/m)[1].trim())
        let common = dir
        try {
          common = path.resolve(dir, readFileSync(path.join(dir, 'commondir'), 'utf8').trim())
        } catch {}
        files = { common: path.join(common, 'config'), own: path.join(dir, 'config.worktree') }
      }
    } catch {}
    if (configFiles.size > 500) configFiles.clear()
    configFiles.set(repo, files)
  }
  return files
}
const fileStamp = (f) => {
  try {
    const st = statSync(f)
    return `${st.mtimeMs}|${st.size}|${st.ino}`
  } catch {
    return '-'
  }
}
const includesOf = new Map() // config file -> { st, list }: its own includes, read again when its time or size changes
/** The files a config file includes (include.path, includeIf.*.path), as Git resolves them: ~ is home, a relative path is beside the file. */
function includedFiles(file, depth = 0, out = []) {
  if (depth > 5 || out.length > 40) return out
  const st = fileStamp(file)
  let hit = includesOf.get(file)
  if (!hit || hit.st !== st) {
    hit = { st, list: directIncludes(file) }
    if (includesOf.size > 1000) includesOf.clear()
    includesOf.set(file, hit)
  }
  for (const p of hit.list) out.push(p), includedFiles(p, depth + 1, out)
  return out
}
function directIncludes(file) {
  const out = []
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return out
  }
  let inInclude = false
  for (const line of text.split(/\r?\n/)) {
    const sec = line.match(/^\s*\[\s*([^\]\s]+)/)
    if (sec) inInclude = /^include(if)?$/i.test(sec[1].replace(/["\s].*$/, ''))
    const m = inInclude && line.match(/^\s*path\s*=\s*(.*?)\s*$/i)
    if (!m) continue
    let p = m[1].replace(/^"(.*)"$/, '$1')
    if (!p) continue
    if (p.startsWith('~/')) p = path.join(os.homedir(), p.slice(2))
    else if (!path.isAbsolute(p)) p = path.resolve(path.dirname(file), p)
    out.push(p)
  }
  return out
}
/**
 * A local repository's settings as they are now, or null when they cannot be looked at for free (a server, a bare path):
 * the times of its config file, a worktree's own config.worktree, the person's global config (which can rewrite an
 * address with url.*.insteadOf or name the provider) and every file these include. The system config is not looked at
 * (where it is would take a git process to learn): REMOTE_KEEP bounds how long a change there goes unseen.
 */
function configStamp(repo) {
  if (currentHost()) return null
  const files = configFilesOf(repo)
  if (!files) return null
  const mine = fileStamp(files.common)
  if (mine === '-') return null
  const own = [process.env.GIT_CONFIG_GLOBAL || path.join(os.homedir(), '.gitconfig'), path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'git', 'config')]
  if (process.env.GIT_CONFIG_SYSTEM) own.push(process.env.GIT_CONFIG_SYSTEM)
  const all = [files.own, ...own]
  for (const f of [files.common, files.own, ...own]) all.push(...includedFiles(f))
  return [mine, ...all.map(fileStamp)].join('/')
}
/**
 * What a repository's remotes are (names, origin's address, the provider setting, its common git dir): asked by every
 * request to a forge and by every background poll, for every open repository. Kept while configStamp is unchanged,
 * for REMOTE_KEEP at most (a change to the system config, or on a server, where looking costs a trip itself). Read
 * again at once when anything in Git Control may have changed a remote or a setting (shortMemo.clear, below), on
 * Refresh, and when the person opens another workspace.
 */
const REMOTE_KEEP = 10 * 60_000
const remoteMemo = new Map()
const remoteStamps = new Map() // what|repo -> the key last kept: a new stamp drops the old answer
// A request from the panel (panelAsk) on a server, where no file time tells a change: an answer older than 30 s is read again
const panelAsk = new AsyncLocalStorage()
const remoteKept = (repo, what, fn) => {
  const stamp = configStamp(repo)
  const key = `${what}|${repo}|${stamp}`
  const was = remoteStamps.get(hostKey(`${what}|${repo}`))
  if (was && was !== hostKey(key)) remoteMemo.delete(was)
  remember(remoteStamps, hostKey(`${what}|${repo}`), hostKey(key), 4000)
  // a read that failed (a timeout while the machine is busy) is kept as briefly as before: 30 s here, 0.3 s on a server
  const shaky = (e) => (e.ms = stamp ? 30_000 : 300)
  return cached(remoteMemo, key, !stamp && panelAsk.getStore() ? 30_000 : REMOTE_KEEP, (e) => fn(() => shaky(e)), 2000)
}
/** The names `git remote` lists; one that Git would read as an option is left out. */
const remoteNames = (out) => out.split(/\s+/).filter((n) => n && !n.startsWith('-'))
function remoteFacts(repo) {
  return remoteKept(repo, 'rf', async (failed) => {
    const [names, origin, provider] = await Promise.all([
      git(repo, ['remote']),
      git(repo, ['remote', 'get-url', 'origin'], { okCodes: [0, 2] }).catch(() => (failed(), '')), // 2: no remote of that name, a real answer
      git(repo, ['config', '--get', 'gitcontrol.provider'], { okCodes: [0, 1] }).catch(() => (failed(), '')) // 1: not set
    ])
    return { remotes: remoteNames(names), origin: origin.trim(), provider: provider.trim().toLowerCase() }
  })
}
/** A repository's common git dir as an absolute path ('' when git cannot tell), kept as remoteFacts are. */
const commonAbsolute = (repo) =>
  remoteKept(repo, 'ca', (failed) => gitCommonAbsolute(repo).then(({ common }) => common || (failed(), ''), () => (failed(), '')))
async function defaultRemote(repo, preferred) {
  if (preferred) return req(preferred, 'remote')
  const { remotes } = await remoteFacts(repo)
  return remotes.includes('origin') ? 'origin' : remotes[0] || null
}

// ---------- the saved Git login (credential helper) as an API token ----------

const credCache = new Map() // protocol://host -> { at, p, cwd }
// round 9o, item 12: a repository's own config may name the helper. A lookup with no folder (a merge, an approval) asks
// from the folder where this host's login was last found; a "no login" found with no folder is asked again from a repository
const credDir = new Map() // protocol://host -> the folder Git last found its login from
const dropCred = (host) => credCache.delete(host)
/**
 * The token Git already uses for this host (`git credential fill`, never interactive). Only ever
 * used for API calls to that same host; never logged or sent to the panel.
 */
function gitCredential(where, cwd) {
  const key = hostKey(`${where.protocol}://${where.host}`)
  const hit = credCache.get(key)
  if (hit && Date.now() - hit.at < hit.ttl) return cwd && !hit.cwd ? hit.p.then((c) => c || (credCache.get(key) === hit && credCache.delete(key), gitCredential(where, cwd))) : hit.p
  cwd ||= credDir.get(key) || null
  const fill = (dir) =>
    gitOnce(dir, ['-c', 'credential.interactive=never', 'credential', 'fill'], {
      input: `protocol=${where.protocol}\nhost=${where.host}\n\n`,
      timeout: +process.env.GITX_CRED_TIMEOUT || 15_000, // tests: a shorter wait
      env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
    }).then(
      (out) => {
        const kv = Object.fromEntries(out.split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
        return kv.password ? { username: kv.username || '', token: kv.password } : null
      },
      // round 9o: Git that did not answer in time (or could not be started) is not "no login"; Git that answered
      // without one ("terminal prompts disabled", "could not read Username") is
      // round 9o: only Git's own answer "there is no login" is no login; any other failure is a read that failed
      (e) => { const m = String(e?.message || e); return /terminal prompts disabled|could not read (?:Username|Password)|No such device or address|credential\.interactive|interactiv(?:e|ity)[^\n]*disabled|unable to get (?:password|username)|cannot prompt/i.test(m) && !/timed out after|killed|SIGTERM/i.test(m) ? null : { unread: (m.match(/[^\n]*timed out after[^\n]*/) || [m.split('\n').map((l) => l.trim()).filter(Boolean).slice(-1)[0] || m])[0].trim().slice(0, 200) } }
    )
  // round 9o: a read that failed is tried once more; failing twice it is an error, never "not signed in", and is not kept
  const fillTwice = (dir) => fill(dir).then((c) => (c?.unread ? new Promise((r) => setTimeout(r, 1000)).then(() => fill(dir)) : c))
  // A repository on a remote host: the login git uses there (it pushes from there), else this machine's.
  // Over http, never the server's login: an http address is read on this computer, where a name such as
  // localhost or a short host name of the server's network may be another machine (httpBlock)
  const read = currentHost()
    ? where.protocol === 'http'
      ? onHost(null, () => fillTwice(os.homedir()))
      : fillTwice(cwd || null).then((c) => (c && !c.unread ? c : onHost(null, () => fillTwice(os.homedir())).then((d) => (d && !d.unread ? d : c?.unread ? c : d))))
    : fillTwice(cwd || os.homedir())
  const p = read.then((c) => {
    if (!c?.unread) return c
    if (credCache.get(key) === entry) credCache.delete(key)
    throw Object.assign(new GitError(say('Could not read the saved Git login for {host}: {reason}. Try again.', { host: where.host, reason: c.unread })), { data: { kind: 'git-login-unread' } })
  })
  const entry = { at: Date.now(), p, ttl: 10 * 60_000, cwd }
  credCache.set(key, entry)
  p.then((c) => (c ? cwd && credDir.set(key, cwd) : (entry.ttl = 60_000)), () => {}) // no login: look again in a minute
  return p
}
// A saved login is a login Git has, that may also be sent to this server now (httpBlock)
const unreadOnly = (e) => { if (e?.data?.kind === 'git-login-unread') throw e; return false }
const hasGitLogin = async (where, cwd) => !(await httpBlock(where)) && (await gitCredential(where, cwd).then((c) => !!c, unreadOnly))

// ---------- a saved login over http ----------

// The servers ("name:port") the person allowed to receive the saved Git login over http, in plugin storage
const HTTP_KEY = 'httpLogin.v1'
let httpAllowed = null // Promise<Set>
const httpServers = () => (httpAllowed ||= storageGet(HTTP_KEY).then((v) => new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.length < 300) : [])))
/** A server as the http allowance keeps it: lower-case name and port (80 when the address names none). */
export const httpServer = (where) => `${String(where.hostname).toLowerCase()}:${/:(\d+)$/.exec(where.host)?.[1] || '80'}`
/** A name that means "this machine": localhost, a .localhost name, 127.x.x.x. */
export const isLoopback = (name) => /^(localhost|[\w.-]+\.localhost|127(\.\d{1,3}){3})\.?$/i.test(String(name))
/** Whether requests for this remote go over http: Bitbucket Cloud's and github.com's APIs are https whatever the remote says (apiBase). */
const overHttp = (where) => where.protocol === 'http' && where.kind !== 'bitbucket' && !(where.kind === 'github' && where.hostname === 'github.com')
/**
 * Why the saved Git login is not sent to this server now, or null. Over https always sent. Over http only once
 * the person allowed this server (its name and port), or to this machine itself for a repository on this machine.
 * A repository on an SSH server and a loopback http address: never, allowed or not. The address means the server
 * itself, while the request leaves from this computer and would reach this computer (or, with another name, a
 * machine of the server's network as this computer resolves it). The server's own login is never read for http at
 * all (gitCredential): only this computer's, under the same allowance as a local repository.
 */
export async function httpBlock(where) {
  if (!overHttp(where)) return null
  const host = where.host
  if (isLoopback(where.hostname)) {
    if (!currentHost()) return null
    return { kind: 'http-server-local', host, server: currentHost(), message: `${host} is an http address on the server, and Git Control would send the request from this computer, where ${where.hostname} is this computer and not the server. The saved Git login is not sent there. Use the server's https address for the remote, or open the merge requests in the browser.` }
  }
  if ((await httpServers()).has(httpServer(where))) return null
  return { kind: 'http-login', host, message: `${host} uses http, not https, so the saved Git login would travel unencrypted. Git Control sends it there only after you allow it for this server.` }
}
/** Allow or stop sending the saved login over http to one server ("name:port" from its host). */
async function setHttpAllowed({ host, allow } = {}) {
  const h = String(host || '')
  if (!/^[\w.-]+(:\d{1,5})?$/.test(h)) throw new GitError(say('bad host'))
  const key = httpServer({ hostname: h.replace(/:\d+$/, ''), host: h })
  // read again for the change: the kept list may be the empty one a failed read left
  const saved = await storageGetToChange(HTTP_KEY)
  const set = new Set(Array.isArray(saved) ? saved.filter((x) => typeof x === 'string' && x.length < 300) : [])
  if (allow) set.add(key)
  else set.delete(key)
  await storageSet(HTTP_KEY, [...set])
  httpAllowed = Promise.resolve(set)
  listShared.clear()
  return { allowed: !!allow, server: key }
}
/** The http notice for a server with no gh / glab where Git keeps a login: null when the login may be sent. */
async function httpNotice(where, cwd) {
  const b = await httpBlock(where)
  if (!b) return null
  // the server's own login is never read for http, so whether it has one is not known: said in any case
  if (b.kind === 'http-server-local') return b
  return (await gitCredential(where, cwd).then((c) => !!c, unreadOnly)) ? b : null
}
/** An error that carries the http notice, for a view the person opened. */
const httpError = (b) => Object.assign(new GitError(b.message), { data: b })

function apiBase(where) {
  if (process.env.GITX_API_BASE) return process.env.GITX_API_BASE.replace(/\/+$/, '') // tests only
  if (where.kind === 'github') return where.hostname === 'github.com' ? 'https://api.github.com' : `${where.protocol}://${where.host}/api/v3`
  if (where.kind === 'bitbucket') return 'https://api.bitbucket.org/2.0'
  return `${where.protocol}://${where.host}/api/v4`
}

const authStyle = new Map() // GitLab host → 'pat' | 'bearer': how its token is sent
// What costs a round trip to learn again after a restart, kept in the plugin's own storage: how a GitLab host takes its
// token and the user name a login last answered with. No token; both are checked again by the first answer that follows.
const FACTS_KEY = 'forge.facts'
let factsReady
async function saveFacts() {
  await factsReady
  await storageSet(FACTS_KEY, { auth: Object.fromEntries([...authStyle].filter(([, v]) => v === 'pat' || v === 'bearer')), users: Object.fromEntries(gitlabUsers) }).catch(() => {})
}
async function loadFacts() {
  const f = await storageGet(FACTS_KEY)
  const text = (v) => typeof v === 'string' && v.length < 200
  for (const [k, v] of Object.entries(f?.auth || {})) if ((v === 'pat' || v === 'bearer') && !authStyle.has(k)) authStyle.set(k, v)
  for (const [k, v] of Object.entries(f?.users || {})) if (text(v) && !gitlabUsers.has(k)) gitlabUsers.set(k, v)
}
const bbHold = new Map() // Bitbucket host → when its rate limit lifts (ms)

const REDIRECTS = new Set([301, 302, 303, 307, 308])
/**
 * fetch with a login header, following redirects by hand (at most 5). The login goes only to the origin of
 * the first address (scheme, name and port): a redirect elsewhere, or from https down to http, is followed
 * without it. fetch itself drops Authorization on such a redirect but keeps PRIVATE-TOKEN. GitHub's job logs
 * and artifacts answer with a redirect to signed storage that needs no login.
 */
export async function fetchWithLogin(url, init, auth) {
  let { method = 'GET', body, headers = {} } = init
  const origin = new URL(url).origin
  for (let hop = 0; ; hop++) {
    const res = await fetch(url, { ...init, method, body, headers: { ...headers, ...(new URL(url).origin === origin ? auth : {}) }, redirect: 'manual' })
    const to = REDIRECTS.has(res.status) && res.headers.get('location')
    if (!to) return res
    res.body?.cancel().catch(() => {})
    if (hop >= 5) throw new Error(say('too many redirects'))
    url = new URL(to, url).href
    if (!/^https?:$/.test(new URL(url).protocol)) throw new Error(say('redirected to an address that is not http or https'))
    // as browsers do: 303, and 301 / 302 after a POST, go on as a GET without the body
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
      method = 'GET'
      body = undefined
      const { 'Content-Type': _, ...rest } = headers
      headers = rest
    }
  }
}

/** Send one authenticated REST request to GitHub, GitLab or Bitbucket with the saved Git login. */
async function forgeFetch(where, method, apiPath, { body, accept, cwd } = {}) {
  // Bitbucket said "too many requests": every call waits until it lifts instead of making it worse
  const hold = bbHold.get(where.host)
  if (hold && hold > Date.now()) throw Object.assign(new GitError(say('{host} rate limit reached (HTTP {status}); it lifts at {time}', { host: where.host, status: 429, time: fmtTime(hold) })), { status: 429, resetAt: hold })
  const blocked = await httpBlock(where)
  if (blocked) throw httpError(blocked)
  const cred = await gitCredential(where, cwd)
  if (!cred) throw new GitError(say('There is no saved Git login for {host}', { host: where.host }))
  const send = (auth) =>
    fetchWithLogin(apiBase(where) + apiPath, {
      method,
      headers: {
        Accept: accept || (where.kind === 'github' ? 'application/vnd.github+json' : 'application/json'),
        'User-Agent': 'git-control',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000)
    }, auth)
  try {
    // GitLab: an OAuth token works as Bearer; a personal access token only as PRIVATE-TOKEN. Remember
    // which one this host took, so every later request is one request, not a refused one and a retry.
    if (where.kind !== 'github') await factsReady
    const styleKey = `${where.protocol}://${where.host}`
    const pat = where.kind === 'gitlab' && authStyle.get(styleKey) === 'pat'
    if (where.kind === 'bitbucket') return await bitbucketSend(send, styleKey, cred, cwd)
    let res = await send(pat ? { 'PRIVATE-TOKEN': cred.token } : { Authorization: `Bearer ${cred.token}` })
    if (res.status === 401 && where.kind === 'gitlab') {
      res.body?.cancel().catch(() => {})
      res = await send(pat ? { Authorization: `Bearer ${cred.token}` } : { 'PRIVATE-TOKEN': cred.token })
      if (res.status !== 401) authStyle.set(styleKey, pat ? 'bearer' : 'pat'), saveFacts()
    }
    return res
  } catch (e) {
    throw new GitError(say('Could not reach {host} ({error}). Check the network or VPN, then try again.', { host: where.host, error: runtimeSaid(e.cause?.message || e.message) }))
  }
}

function forgeError(where, res, text) {
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}
  // GitHub's rate limit (403 or 429): not a login problem; say when it lifts
  if ((res.status === 403 || res.status === 429) && (RATE_LIMIT.test(json?.message || '') || res.headers.get('x-ratelimit-remaining') === '0' || (res.status === 429 && where.kind === 'bitbucket'))) {
    let reset = +res.headers.get('x-ratelimit-reset') * 1000 || (+res.headers.get('retry-after') ? Date.now() + +res.headers.get('retry-after') * 1000 : 0)
    if (where.kind === 'bitbucket') bbHold.set(where.host, (reset ||= Date.now() + 60_000))
    return Object.assign(new GitError(reset ? say('{host} rate limit reached (HTTP {status}); it lifts at {time}', { host: where.host, status: res.status, time: fmtTime(reset) }) : say('{host} rate limit reached (HTTP {status})', { host: where.host, status: res.status })), { status: res.status, resetAt: reset || null })
  }
  if (res.status === 401 || res.status === 403) {
    if (res.status === 401) dropCred(hostKey(`${where.protocol}://${where.host}`))
    const detail = json?.message || json?.error_description || json?.error?.message || (typeof json?.error === 'string' ? json.error : '') || ''
    // GitHub, GitLab: 401 is a login that expired or was revoked, not a missing scope (that is 403)
    if (res.status === 401 && where.kind !== 'bitbucket') {
      return Object.assign(
        new GitError(detail ? say('The saved Git login for {host} was refused (HTTP 401: {detail}): it has expired or was revoked. Sign in again.', { host: where.host, detail }) : say('The saved Git login for {host} was refused (HTTP 401): it has expired or was revoked. Sign in again.', { host: where.host })),
        { data: { kind: 'git-login-denied', status: 401 }, status: 401 }
      )
    }
    // round 9u, part 5, B: Bitbucket refused the saved login: said in one sentence (the panel shows its sign-in box with
    // Create an API token, Replace the saved login, which asks for the Atlassian email the API needs, Open and Check
    // again); the server's answer rides along in brackets for the fold, no shell command
    if (where.kind === 'bitbucket')
      return Object.assign(new GitError(say('{host} refused the saved Git login (HTTP {status}).', { host: where.host, status: detail ? `${res.status}: ${detail}` : res.status })), { data: { kind: 'git-login-denied', status: res.status, provider: 'bitbucket', host: where.host }, status: res.status })
    const hint = ''
    return Object.assign(
      new GitError((say('The saved Git login for {host} is not allowed to do this (HTTP {status}). It may lack the API scope; use the web page instead.', { host: where.host, status: detail ? `${res.status}: ${detail}` : res.status })) + hint), // main 66: Bitbucket's 401 keeps this text
      { data: { kind: 'git-login-denied', status: res.status }, status: res.status }
    )
  }
  const detail = json ? [json.message, json.error?.message, ...(Array.isArray(json.errors) ? json.errors.map((x) => x.message || x) : json.errors ? [JSON.stringify(json.errors)] : [])].filter(Boolean).join('; ') || JSON.stringify(json) : text.slice(0, 300)
  // round 9q, item 7: a gateway's page (HTML) is not shown as markup: a gateway that timed out or a server that is down
  // is said in words, with its status line
  if (!json && /<\/?(html|body|h1|head|title)\b/i.test(text)) {
    const line = text.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
    const msg = [502, 503, 504].includes(res.status)
      ? say('{host} did not answer in time (HTTP {status}{line}). Try again in a moment.', { host: where.host, status: res.status, line: line ? ': ' + line.replace(/^\d{3}\s*/, '') : '' })
      : say('{host}: HTTP {status}', { host: where.host, status: line ? `${res.status}: ${line.replace(/^\d{3}\s*/, '')}` : res.status })
    return Object.assign(new GitError(msg), { status: res.status, json })
  }
  return Object.assign(new GitError(detail ? `${where.host}: ${detail}` : say('{host}: HTTP {status}', { host: where.host, status: res.status })), { status: res.status, json })
}

async function readBodyBytes(res, max) {
  if (!res.headers.get('content-encoding') && Number(res.headers.get('content-length')) > max) {
    await res.body?.cancel().catch(() => {})
    return { tooLarge: true }
  }
  if (!res.body) return { bytes: Buffer.alloc(0) }
  const reader = res.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > max) {
        chunks.length = 0
        await reader.cancel().catch(() => {})
        return { tooLarge: true }
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
    }
  } finally {
    reader.releaseLock()
  }
  return { bytes: Buffer.concat(chunks, total) }
}

const whoCache = new Map() // API + host + the saved login → who that is
/** Call the GitHub/GitLab REST API with the saved Git login. Resolves the JSON (or text with `raw`). */
async function forgeApi(where, method, apiPath, { body, accept, raw, cwd, total, link } = {}) {
  // who the saved login is: asked once per login for five minutes, whoever asks (a replaced login is another key)
  if (method === 'GET' && apiPath === '/user' && !accept && !raw && !total) {
    const cred = await gitCredential(where, cwd).catch(() => null)
    if (cred) return cached(whoCache, `${apiBase(where)}|${where.host}|${createHash('sha1').update(`${cred.username}:${cred.token}`).digest('hex')}`, 5 * 60_000, () => forgeApi(where, 'GET', '/user?', { cwd }))
  }
  if (apiPath === '/user?') apiPath = '/user' // the one read behind that memory
  const res = await forgeFetch(where, method, apiPath, { body, accept, cwd })
  const text = await res.text()
  if (!res.ok) throw forgeError(where, res, text)
  if (raw) return text
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}
  // total: GitLab's count of everything a list has (X-Total), with the first page
  if (total) return { json, total: +res.headers.get('x-total') || (Array.isArray(json) ? json.length : 0) }
  // link: the page and its Link header (rel="last" says how many pages a list has)
  if (link) return { json, link: res.headers.get('link') || '' }
  return json
}

/** GET raw bytes from GitHub/GitLab/Bitbucket, stopping as soon as the body exceeds `max` bytes. */
async function forgeBytes(where, apiPath, { accept, max = TEXT_MAX_BYTES, cwd } = {}) {
  const res = await forgeFetch(where, 'GET', apiPath, { accept, cwd })
  let r
  try {
    r = await readBodyBytes(res, res.ok ? max : 64 * 1024)
  } catch (e) {
    throw new GitError(say('Could not reach {host} ({error}). Check the network or VPN, then try again.', { host: where.host, error: runtimeSaid(e.cause?.message || e.message) }))
  }
  if (!res.ok) throw forgeError(where, res, r.bytes ? r.bytes.toString('utf8') : '')
  return r.tooLarge ? { status: res.status, tooLarge: true } : { status: res.status, bytes: r.bytes }
}

/**
 * Bitbucket Cloud takes the saved Git login as Basic user:token (an app password), as Bearer (an OAuth
 * token, as Git Credential Manager keeps), or, for an Atlassian API token (Git signs in with the
 * Bitbucket user name, the API only with the Atlassian email), as Basic email:token: the email from
 * `git config gitcontrol.bitbucketEmail`, else Git's user.email. The way this host took is
 * remembered, so later requests are one request each.
 */
async function bitbucketSend(send, hostKey, cred, cwd) {
  const basic = (u) => ({ Authorization: `Basic ${Buffer.from(`${u}:${cred.token}`).toString('base64')}` })
  const conf = (k) => gitOnce(cwd || (currentHost() ? null : os.homedir()), ['config', '--get', k], { timeout: 8000, okCodes: [0, 1] }).then((o) => o.trim(), () => '')
  const tried = new Set()
  const known = authStyle.get(hostKey) // 'basic' | 'bearer' | an email
  const attempt = async (key, headers) => {
    if (!key || tried.has(key)) return null
    tried.add(key)
    const res = await send(headers)
    if (res.status !== 401) authStyle.set(hostKey, key)
    return res
  }
  const style = (key) => (key === 'basic' ? cred.username && basic(cred.username) : key === 'bearer' ? { Authorization: `Bearer ${cred.token}` } : key?.includes('@') ? basic(key) : null)
  let res = null
  for (const key of [known, 'basic', 'bearer']) {
    const h = style(key)
    if (!h) continue
    res = (await attempt(key, h)) || res
    if (res && res.status !== 401) return res
  }
  // only when those were refused: the emails, read from Git's config (a process each)
  for (const e of [await conf('gitcontrol.bitbucketEmail'), await conf('user.email')]) {
    if (!e.includes('@') || e === cred.username) continue
    res = (await attempt(e, basic(e))) || res
    if (res && res.status !== 401) return res
  }
  return res
}

/** How to talk to a service: its CLI when signed in, else the saved Git login, else null. */
async function viaFor(where, cwd, prefer) {
  if (prefer !== 'git' && (await cliSignedIn(where.kind, where.host))) return 'cli'
  if (await hasGitLogin(where, cwd)) return 'git'
  return prefer === 'git' && (await cliSignedIn(where.kind, where.host)) ? 'cli' : null
}

/**
 * Title and description filled in the way GitLab does: one commit gives its subject and body;
 * several give the branch name made readable, with the commits listed. Draft for draft/ or wip/
 * branches, "Closes #12" for a branch named after an issue, and the repo's default merge
 * request / pull request template added when it has one.
 */
async function mrDefaults(repo, branch, commits, kind, { targetRef, where } = {}) {
  const draft = /^(draft|wip)[/_-]/i.test(branch)
  const issue = branch.replace(/^[^/]+\//, '').match(/^(\d+)[-_]/)?.[1]
  const readable = branch.replace(/^(draft|wip)[/_-]/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase())
  // As GitLab/GitHub do: one commit gives its subject and body; several give the branch name.
  const title = commits.length === 1 ? commits[0].subject : readable
  const parts = []
  if (commits.length === 1) parts.push(commits[0].body || `- ${commits[0].subject}`)
  else if (commits.length) parts.push(commits.map((c) => `- ${c.subject}`).join('\n'))
  if (issue) parts.push(`Closes #${issue}`)
  const template = await mrTemplate(repo, kind, { targetRef, where }).catch(() => '')
  if (template) parts.push(template)
  return { title, body: parts.join('\n\n'), draft }
}

/**
 * The description template the service would use: the project's own default (GitLab setting), else
 * the Default template file on the target branch (as the service reads it), else in the working tree.
 */
async function mrTemplate(repo, kind, { targetRef, where } = {}) {
  if (kind === 'bitbucket') return '' // Bitbucket keeps its default description in the repository settings, not in a file
  if (kind === 'gitlab' && where) {
    const via = await viaFor(where, repo).catch(() => null)
    if (via) {
      const proj = await forgeCall(where, via, 'GET', `/projects/${projectPath(where.path)}`, null, repo).catch(() => null)
      if (proj?.merge_requests_template?.trim()) return proj.merge_requests_template.trim()
    }
  }
  const dirs = kind === 'github' ? ['.github', '', 'docs'] : ['.gitlab/merge_request_templates']
  const want = kind === 'github' ? /^pull_request_template\.md$/i : /^default\.md$/i
  const readFrom = async (ref) => {
    for (const d of dirs) {
      const names = (await git(repo, ['ls-tree', '--name-only', `${ref}:${d}`], { okCodes: [0, 128] }).catch(() => '')).split('\n').filter(Boolean)
      const hit = names.find((n) => want.test(n))
      if (hit) return (await git(repo, ['show', `${ref}:${d ? d + '/' : ''}${hit}`]).catch(() => '')).trim()
    }
    return ''
  }
  if (targetRef) {
    const t = await readFrom(targetRef)
    if (t) return t
  }
  const top = (await paths(repo).catch(() => ({ toplevel: '' }))).toplevel
  for (const d of dirs) {
    if (!top) break
    const dir = hpath().join(top, d)
    const hit = (await fsx.readdir(dir).catch(() => [])).find((n) => want.test(n))
    if (hit) return (await fsx.read(hpath().join(dir, hit), 'utf8')).trim()
  }
  return ''
}

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Where a branch is published: Git's own push destination (`@{push}`), so the dialog pushes where a
 * plain `git push` would. The upstream is only what the branch pulls from: `git switch -c feature
 * origin/main` tracks main as its base, and pushing there would put the work straight into main.
 * - Git names a destination (the usual same-named upstream, any upstream with push.default=upstream,
 *   a push mapping): that one, by its name on the remote, not by the name of its copy here.
 * - Git names none (another upstream name with the default push.default, no upstream): the branch's
 *   own name, on the push remote, else the upstream's, else the default remote.
 * - Another name than the branch's is taken only when the remote's default branch is known and is not it.
 * `tracking` is the local copy of that remote branch ('' when there is none yet). `setUpstream`: a plain
 * `git push` would not go to this same place, so the push sets the upstream and the panel's Push works after it.
 */
async function publishedAt(repo, branch) {
  const format = ['refname', 'upstream', 'upstream:remotename', 'upstream:remoteref', 'push', 'push:remotename', 'push:remoteref'].map((f) => `%(${f})`).join('%09')
  const rows = (await git(repo, ['for-each-ref', `--format=${format}`, `refs/heads/${branch}`])).split('\n')
  const [, up = '', upRemote = '', upRef = '', push = '', pushRemote = '', pushRef = ''] = rows.map((r) => r.split('\t')).find((r) => r[0] === `refs/heads/${branch}`) || []
  // a remote Git names may not exist here (remote.pushDefault from the person's own settings)
  const remotes = remoteNames(await git(repo, ['remote']))
  const onRemote = remotes.includes(upRemote) && upRef.startsWith('refs/heads/')
  const pushTo = remotes.includes(pushRemote) ? pushRemote : ''
  const remote = pushTo || (onRemote ? upRemote : remotes.includes('origin') ? 'origin' : remotes[0] || null)
  if (!remote) return { remote: null, name: branch, tracking: '', setUpstream: true, defaultBranch: null }
  const defaultBranch = await defaultBranchOf(repo, remote)
  const under = `refs/remotes/${remote}/`
  let name = branch
  let ref = '' // the local copy of the destination, where Git names it
  let agreed = false // a plain `git push` goes to this same place
  // (Git leaves the push remote's name empty when nothing sets it: the copy here says which remote it is)
  if (pushRef.startsWith('refs/heads/') && (pushTo || push.startsWith(under))) (name = pushRef.slice(11)), (ref = push), (agreed = true)
  else if (push && onRemote && push === up && remote === upRemote) (name = upRef.slice(11)), (ref = push), (agreed = true)
  else if (push.startsWith(under)) (ref = push), (agreed = true) // push.default current or matching: under its own name
  else if (!push && pushTo && pushTo !== upRemote) agreed = true // a separate push remote: under its own name there
  if (name !== branch && (!defaultBranch || name === defaultBranch)) (name = branch), (ref = ''), (agreed = false)
  if (!ref.startsWith('refs/remotes/')) ref = under + name
  const there = (await git(repo, ['rev-parse', '--verify', '-q', ref], { okCodes: [0, 1] })).trim()
  return { remote, name, tracking: there ? ref.slice(13) : '', setUpstream: !up || !agreed, defaultBranch }
}

/** A target as the remote names it: as written when that is a branch there (one really named origin/release), else without the remote's name in front. */
async function targetOn(repo, target, remote) {
  if (!remote || (await git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${remote}/${target}`], { okCodes: [0, 1] })).trim()) return target
  return target.startsWith(remote + '/') ? target.slice(remote.length + 1) : target
}
/** What a merge request of this branch holds: the local branch, or the published one when that has all of it and more (nothing is pushed then). */
async function sourceOn(repo, branch, { remote, tracking }) {
  const local = `refs/heads/${branch}`
  if (!(await git(repo, ['rev-parse', '--verify', '-q', local], { okCodes: [0, 1] })).trim()) return `refs/remotes/${remote}/${branch}`
  const there = `refs/remotes/${tracking}`
  const apart = tracking ? await git(repo, ['rev-list', '--left-right', '--count', `${local}...${there}`]) : ''
  return /^0\s+[1-9]/.test(apart) ? there : local
}

async function mrInfo(repo, target, source, { defaultTarget } = {}) {
  const head = await headInfo(repo)
  // the branch to merge: the given one, else the checked-out one
  const branch = source ? String(source).replace(/^(refs\/heads\/)/, '') : head.branch
  const oid = head.oid
  if (!branch) throw new GitError(say('Check out the branch you want to merge first (HEAD is detached)'))
  if (/^-/.test(branch)) throw new GitError(say('bad branch name'))
  const dest = await publishedAt(repo, branch)
  const { remote, defaultBranch } = dest
  if (!remote) throw new GitError(say('This repository has no remote to open a merge request on'))
  const where = await remoteWhere(repo, remote)
  if (!where) throw new GitError(say('Could not tell where the remote is hosted'))
  const upstream = dest.tracking
  const remoteSource = dest.name
  const prefix = `refs/remotes/${remote}/`
  const targets = (await git(repo, ['for-each-ref', '--format=%(refname)', prefix]))
    .split('\n')
    .map((n) => n.slice(prefix.length))
    .filter((n) => n && n !== 'HEAD' && n !== remoteSource)
    .sort((a, b) => (a === defaultBranch ? -1 : b === defaultBranch ? 1 : a < b ? -1 : a > b ? 1 : 0))
  if (!target) target = defaultTarget ? (defaultBranch === remoteSource ? null : defaultBranch) : 'HEAD'
  const targetName = target === null ? null : await targetOn(repo, String(target), remote)
  if (targetName?.startsWith('-')) throw new GitError(say('bad branch name'))
  const targetRef = targetName === null ? null : (await branchRef(repo, targetName, remote)) || targetName
  // the source as git knows it: the local branch, or only its remote copy
  const hasLocal = !!(await git(repo, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { okCodes: [0, 1] })).trim()
  const sourceRef = await sourceOn(repo, branch, dest)
  const cli = cliFor(where.kind)
  const toolsP = Promise.all([installed(cli), cliSignedIn(where.kind, where.host), hasGitLogin(where, repo), canInstall(), httpNotice(where, repo)])
  const full = (targetRef === null ? '' : await git(repo, ['log', '--format=%s%x1f%b%x1e', '-50', `${targetRef}..${sourceRef}`], { okCodes: [0, 128] }).catch(() => ''))
    .split('\x1e')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [subject, body = ''] = r.split('\x1f')
      return { subject: subject.trim(), body: body.trim() }
    })
  const commits = full.map((c) => c.subject)
  const defaults = await mrDefaults(repo, branch, full, where.kind, { targetRef, where })
  const ahead = upstream ? +(await git(repo, ['rev-list', '--count', `refs/remotes/${upstream}..${sourceRef}`]).catch(() => '1')).trim() : null
  // commits the other way round (target has, source lacks): the person likely meant the reverse
  const reverse = targetRef === null ? 0 : +(await git(repo, ['rev-list', '--count', `${sourceRef}..${targetRef}`], { okCodes: [0, 128] }).catch(() => '0')).trim() || 0
  const [inst, signedIn, gitLogin, install, http] = await toolsP
  // via: how "Create now" will create it: 'cli' (gh/glab), 'git' (the saved Git login), or null (web page only)
  // Bitbucket: no CLI to install; its "sign in" step saves a token in Git (cli names what to set up)
  const tools = { cli: setupName(where.kind), installed: cli ? inst : true, signedIn, gitLogin, canInstall: cli ? install : false, via: signedIn ? 'cli' : gitLogin ? 'git' : null, ...(http && !signedIn ? { http } : {}) }
  return { source: branch, sourceRef, oid, target: targetName, ...(targetRef === null ? { targetRef } : {}), remote, upstream: upstream || null, needsPush: hasLocal && (!upstream || ahead > 0), setUpstream: dest.setUpstream, reverse, ...where, commits, defaults, tools, defaultBranch, remoteSource, targets }
}

/** The service's own "new merge request" page, prefilled: works with nothing installed. */
function mrWebUrl(info, { title, body, assignees = [], reviewers = [], removeSource, squash }) {
  const seg = (b) => encodeURIComponent(b).replace(/%2F/g, '/') // branch names keep their slashes in a path
  // pairs, so a key can repeat (GitLab's assignee_ids[])
  const q = (pairs) => pairs.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
  // Bitbucket's form takes the branches only
  if (info.kind === 'bitbucket') return `${info.web}/pull-requests/new?${q([['source', info.remoteSource], ['dest', info.target]])}`
  if (info.kind === 'github')
    // GitHub's compare page takes assignees but not reviewers
    return `${info.web}/compare/${seg(info.target)}...${seg(info.remoteSource)}?${q([['expand', '1'], ['title', title], ['body', body], ['assignees', assignees.map((a) => a.username).join(',')]])}`
  return `${info.web}/-/merge_requests/new?${q([
    ['merge_request[source_branch]', info.remoteSource],
    ['merge_request[target_branch]', info.target],
    ['merge_request[title]', title],
    ['merge_request[description]', body],
    ...assignees.map((a) => ['merge_request[assignee_ids][]', a.id]),
    ...reviewers.map((r) => ['merge_request[reviewer_ids][]', r.id]),
    ['merge_request[force_remove_source_branch]', removeSource ? '1' : removeSource === false ? '0' : undefined],
    ['merge_request[squash]', squash ? '1' : squash === false ? '0' : undefined]
  ])}`
}

/** Open a web page in the person's default browser (the worker is not limited to a click like frames are). */
function openInBrowser(url) {
  // https, and http too: self-hosted GitLab often runs on plain http inside a company network
  if (!/^https?:\/\/[^\s"]+$/.test(url) || process.env.GITX_NO_BROWSER) return Promise.resolve(false) // tests keep the browser closed
  const [bin, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]] // no shell, so "&" in the URL is safe
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  const ok = (r) => r.code === 0 || r.code === null
  return runProc(bin, args, { timeout: 10_000 }).then(
    async (r) => {
      if (ok(r) || process.platform !== 'win32') return ok(r)
      // Windows fallback: the URL travels in an environment variable, never through a command line
      const p = await runProc('powershell', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:GITX_OPEN_URL'], { timeout: 15_000, env: { GITX_OPEN_URL: url } }).catch(() => null)
      return !!p && ok(p)
    },
    () => false
  )
}

const projectPath = (p) => encodeURIComponent(p) // GitLab: group/sub/project → group%2Fsub%2Fproject

/** One REST call through gh/glab (`via: 'cli'`) or the saved Git login. */
async function forgeCall(w, via, method, apiPath, body, cwd) {
  if (via === 'cli') {
    const bin = w.kind === 'github' ? 'gh' : 'glab'
    const args = ['api', '--hostname', w.host, '-X', method, apiPath.replace(/^\//, '')]
    if (body) args.push('-H', 'Content-Type: application/json', '--input', '-')
    const r = await runProc(bin, args, { cwd, input: body ? JSON.stringify(body) : undefined, timeout: 60_000 })
    if (r.code !== 0) throw new GitError((r.stderr || r.stdout).trim().split('\n').slice(-3).join('\n') || `${bin} api failed`)
    return jsonOf(r)
  }
  return forgeApi(w, method, apiPath.startsWith('/') ? apiPath : '/' + apiPath, { body, cwd })
}

/** One page of a list and its Link header, through gh/glab (`api -i`) or the saved Git login. */
async function forgePage(w, via, apiPath, cwd) {
  if (via !== 'cli') return forgeApi(w, 'GET', apiPath, { cwd, link: true })
  const bin = w.kind === 'github' ? 'gh' : 'glab'
  const r = await runProc(bin, ['api', '-i', '--hostname', w.host, '-X', 'GET', apiPath.replace(/^\//, '')], { cwd, timeout: 60_000 })
  if (r.code !== 0) {
    const msg = (r.stderr || r.stdout).trim().split('\n').slice(-3).join('\n') || `${bin} api failed`
    throw Object.assign(new GitError(msg), CLI_NOT_FOUND.test(r.stderr + r.stdout) ? { status: 404 } : {})
  }
  // the status line and headers, a blank line, then the body
  const out = String(r.stdout)
  const cut = out.search(/\r?\n\r?\n/)
  const head = cut < 0 ? '' : out.slice(0, cut)
  const text = cut < 0 ? out : out.slice(cut).trim()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}
  return { json, link: head.match(/^link:\s*(.*)$/im)?.[1].trim() || '' }
}

// pages of lists asked at once, over the whole worker (GitHub advises against many requests together)
const PAGE_AT_ONCE = 5
let pagesBusy = 0
const pagesWaiting = []
async function onePageAtATime(f) {
  if (pagesBusy >= PAGE_AT_ONCE) await new Promise((r) => pagesWaiting.push(r))
  else pagesBusy++
  try {
    return await f()
  } finally {
    const next = pagesWaiting.shift()
    if (next) next()
    else pagesBusy--
  }
}
// a list's pages after the first, kept with the stamp (updated_at) of the request they were read at:
// 5 minutes at most (an edited comment need not change updated_at), 30 lists, dropped on a Refresh
const laterPages = new Map()
const LATER_PAGES_MS = 5 * 60_000
const pagesNow = () => testHooks.now?.() ?? Date.now()
const linkRel = (link, rel) => (String(link).split(',').find((p) => new RegExp(`rel="?${rel}"?`).test(p)) || '').match(/<([^>]+)>/)?.[1] || ''

/**
 * Every page of a GitHub/GitLab list, 100 a page, at most `cap` pages. One request when it fits one
 * page; the others only when the Link header says there are more, at most PAGE_AT_ONCE pages at a time
 * over the worker. With rel="last" the newest are kept past the cap: the last pages (lists that start
 * with the oldest), or the first ones with `newestFirst`. Without it (GitLab leaves it out of large
 * lists, cursor lists give only rel="next"), rel="next" is followed page by page up to the cap. `more`:
 * pages were left. With `stamp` (the request's updated_at, or a promise of it, waited for only when
 * there are more pages, so they are never older than it) the first page is read again each time and
 * the others only when the stamp or the number of pages changed, or after 5 minutes. `key` names the array of an answer
 * that is an object ({ jobs: [...] }).
 */
async function forgePages(w, via, apiPath, { cap = 10, cwd, key, newestFirst = false, stamp } = {}) {
  const get = (p) => onePageAtATime(() => forgePage(w, via, p, cwd))
  const at = (n) => get(`${apiPath}${apiPath.includes('?') ? '&' : '?'}per_page=100${n > 1 ? `&page=${n}` : ''}`)
  const items = (r) => {
    const x = key ? r?.json?.[key] : r?.json
    return Array.isArray(x) ? x : []
  }
  const first = await at(1)
  const lastUrl = linkRel(first.link, 'last')
  if (!lastUrl && !linkRel(first.link, 'next')) return items(first)
  if (lastUrl && +(lastUrl.match(/[?&]page=(\d+)/)?.[1] || 1) < 2) return items(first)
  // more pages: now the stamp
  stamp = stamp ? await Promise.resolve(stamp).catch(() => undefined) : undefined
  const memo = `${w.protocol}|${w.host}|${via}|${apiPath}`
  const old = laterPages.get(memo)
  const kept = stamp && old && pagesNow() - old.at < LATER_PAGES_MS ? old : null
  // at: when the later pages were read (kept pages keep theirs: using them does not make them newer)
  const done = (pages, more, last, at = pagesNow()) => {
    if (stamp) {
      laterPages.delete(memo)
      laterPages.set(memo, { stamp, last, pages: pages.slice(1), at })
      if (laterPages.size > 30) laterPages.delete(laterPages.keys().next().value)
    }
    const list = (!newestFirst && more && lastUrl ? pages.slice(1) : pages).flatMap(items)
    return Object.assign(list, { more })
  }
  if (!lastUrl) {
    let next = linkRel(first.link, 'next')
    if (kept && kept.stamp === stamp && kept.last === 'next') return Object.assign([first, ...kept.pages].flatMap(items), { more: kept.more })
    // only rel="next": followed one by one (its URL, which a cursor list needs), up to the cap
    const pages = [first]
    while (next && pages.length < cap) {
      const u = new URL(next)
      // the path under the API's own (apiBase: /api/v4, /api/v3 or none), as the other requests give it
      const root = new URL(apiBase(w)).pathname.replace(/\/+$/, '')
      const r = await get((root && u.pathname.startsWith(root + '/') ? u.pathname.slice(root.length) : u.pathname) + u.search)
      pages.push(r)
      next = linkRel(r.link, 'next')
    }
    const out = done(pages, !!next, 'next')
    laterPages.get(memo) && (laterPages.get(memo).more = !!next)
    return out
  }
  const last = +(lastUrl.match(/[?&]page=(\d+)/)?.[1] || 1)
  if (kept && kept.stamp === stamp && kept.last === last) return done([first, ...kept.pages], last > cap, last, kept.at)
  const wanted = newestFirst ? [2, Math.min(cap, last)] : [Math.max(2, last - cap + 1), last]
  const rest = await Promise.all(Array.from({ length: Math.max(0, wanted[1] - wanted[0] + 1) }, (_, i) => at(wanted[0] + i)))
  return done([first, ...rest], last > cap, last)
}

const PERSON = /^[\w.-]{1,100}$/
/** People of the project who can be assignees/reviewers, plus who "me" is and the project's MR defaults. */
async function mrPeople(repo, { query = '' } = {}) {
  const remote = await defaultRemote(repo)
  if (!remote) throw new GitError(say('This repository has no remote'))
  const w = await remoteWhere(repo, remote)
  if (!w) throw new GitError(say('Could not tell where the remote is hosted'))
  const via = await viaFor(w, repo)
  if (!via) return { people: [], me: null, via: null, kind: w.kind, defaults: {} }
  const q = String(query).slice(0, 60)
  if (w.kind === 'bitbucket') {
    // its people are Atlassian accounts, by uuid: the repository's default reviewers (Bitbucket adds
    // them only on its own form, so here they come pre-picked) and the workspace's members
    const ws = w.path.split('/')[0]
    const values = (u) => forgeApi(w, 'GET', u, { cwd: repo }).then((r) => (Array.isArray(r?.values) ? r.values : []), () => [])
    const [me, defaults, members] = await Promise.all([
      bitbucketUser(w, repo).catch(() => null),
      values(`/repositories/${w.path}/effective-default-reviewers?pagelen=100`),
      values(`/workspaces/${encodeURIComponent(ws)}/members?pagelen=100`)
    ])
    const person = (u) => u?.uuid && { id: u.uuid, username: bbWho(u), name: u.display_name || bbWho(u), avatar: u.links?.avatar?.href || '' }
    const byId = new Map()
    for (const u of [...defaults.map((d) => d.user), ...members.map((m) => m.user)]) {
      const x = person(u)
      if (x && !byId.has(x.id)) byId.set(x.id, x)
    }
    const people = [...byId.values()].filter((x) => !q || `${x.username} ${x.name}`.toLowerCase().includes(q.toLowerCase()))
    return {
      people,
      me: me ? person(me) : null,
      via,
      kind: 'bitbucket',
      defaults: { reviewers: defaults.map((d) => person(d.user)).filter((x) => x && x.id !== me?.uuid) }
    }
  }
  if (w.kind === 'github') {
    const [list, me] = await Promise.all([
      forgePages(w, via, `/repos/${w.path}/assignees`, { cwd: repo, cap: 5 }).catch(() => []),
      forgeCall(w, via, 'GET', '/user', null, repo).catch(() => null)
    ])
    const people = (Array.isArray(list) ? list : []).map((u) => ({ id: u.id, username: u.login, name: u.name || u.login, avatar: u.avatar_url || '' }))
    return { people, me: me?.login ? { id: me.id, username: me.login, name: me.name || me.login } : null, via, kind: 'github', defaults: {} }
  }
  const p = projectPath(w.path)
  const [people, me, proj] = await Promise.all([
    gitlabMembers(w, via, p, q, repo).catch(() => []),
    forgeCall(w, via, 'GET', '/user', null, repo).catch(() => null),
    forgeCall(w, via, 'GET', `/projects/${p}`, null, repo).catch(() => null)
  ])
  const squashOpt = proj?.squash_option || 'default_off'
  return {
    people,
    me: me?.username ? { id: me.id, username: me.username, name: me.name || me.username } : null,
    via,
    kind: 'gitlab',
    defaults: { removeSource: proj ? proj.remove_source_branch_after_merge !== false : undefined, squash: squashOpt === 'always' || squashOpt === 'default_on', squashLocked: squashOpt === 'always' || squashOpt === 'never' }
  }
}

async function gitlabMembers(w, via, project, query, cwd) {
  const list = await forgeCall(w, via, 'GET', `/projects/${project}/members/all?per_page=100${query ? `&query=${encodeURIComponent(query)}` : ''}`, null, cwd)
  if (!Array.isArray(list)) throw new GitError(say('Could not read project members'))
  return list.filter((u) => u.state !== 'blocked').map((u) => ({ id: u.id, username: u.username, name: u.name || u.username, avatar: u.avatar_url || '' }))
}

/** Assignees / reviewers from the panel: [{ id, username }], checked. Bitbucket's are by account uuid ({…}). */
const BB_UUID = /^{[0-9a-f-]{1,64}}$/i
function cleanPeople(list) {
  return (Array.isArray(list) ? list : [])
    .slice(0, 20)
    .filter((p) => p && (BB_UUID.test(String(p.id)) || (PERSON.test(String(p.username || '')) && Number.isInteger(+p.id))))
    .map((p) => (BB_UUID.test(String(p.id)) ? { id: String(p.id), username: String(p.username || '').slice(0, 100) } : { id: +p.id, username: String(p.username) }))
}

// ---------- pipelines (GitHub Actions runs / GitLab pipelines / Bitbucket Pipelines) ----------

const PIPE_STATE = (s, c) => {
  const v = String(c || s || '').toLowerCase()
  if (/^(success|passed|completed_success)$/.test(v)) return 'passed'
  if (/^(failure|failed|timed_out|startup_failure|action_required)$/.test(v)) return 'failed'
  if (/^(cancelled|canceled|skipped|manual|neutral|stale)$/.test(v)) return v === 'manual' ? 'manual' : 'canceled'
  if (/^(queued|pending|waiting|requested|created|preparing|scheduled|waiting_for_resource)$/.test(v)) return 'pending'
  if (/^(in_progress|running)$/.test(v)) return 'running'
  return v || 'unknown'
}
const secs = (a, b) => (a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000)) : null)

const projectOf = (w) => ({ provider: w.kind, host: w.host, path: w.path })
/**
 * The forge and login for the repository's pipelines. A detached tab or a row from a list supplies its
 * original project. When the remote now points elsewhere, nothing is sent (R15).
 */
async function pipeTarget(repo, project) {
  const remote = await defaultRemote(repo)
  if (!remote) throw new GitError(project ? say('The original project cannot be reached') : say('This repository has no remote'))
  const w = await remoteWhere(repo, remote)
  if (!w) throw new GitError(project ? say('The original project cannot be reached') : say('Could not tell where the remote is hosted'))
  if (project && (project.provider !== w.kind || project.host !== w.host || project.path !== w.path)) throw new GitError(say('The original project cannot be reached'))
  const via = await viaFor(w, repo)
  const notice = !via && (await httpNotice(w, repo))
  if (notice) throw httpError(notice)
  if (!via && w.kind === 'bitbucket') throw new GitError(say('Save a Bitbucket API token in Git first (MR / PR tab: Connect {host})', { host: w.host }))
  if (!via) throw new GitError(say('{host} is not signed in, or the login expired', { host: w.host }) /* round 9o: the MR tab's words */)
  return { w, via }
}
const pipeId = (v) => {
  if (!/^\d{1,20}$/.test(String(v))) throw new GitError(say('bad pipeline or job id'))
  return String(v)
}

/** Pipelines for a branch (default: the checked-out one), newest first. */
// Finished pipelines' details and commit titles, kept for the session (they never change).
const PIPE_DONE = new Set(['success', 'failed', 'canceled', 'skipped'])
const pipeExtraCache = new Map()
const commitTitleCache = new Map()
function commitTitle(w, via, p, sha, repo) {
  const key = `${w.host}|${p}|${sha}`
  if (commitTitleCache.has(key)) return commitTitleCache.get(key)
  const pr = forgeCall(w, via, 'GET', `/projects/${p}/repository/commits/${sha}`, null, repo).then(
    (c) => c?.title || '',
    () => (commitTitleCache.delete(key), '') // a failure is not remembered
  )
  remember(commitTitleCache, key, pr, 3000)
  return pr
}

async function pipelines(repo, { branch, sha, all, light, project } = {}) {
  const { w, via } = await pipeTarget(repo, project)
  // all: every branch's recent runs (the Pipelines tab); otherwise one branch (the current one by default)
  const b = all ? null : branch ? req(branch, 'branch') : (await headInfo(repo)).branch
  const n = all ? 50 : 20
  // round 9o, item 27: asked by commit, the list holds that commit's runs on any ref: it names the commit, not a branch
  if (w.kind === 'bitbucket') return { ...(await bitbucketPipelines(w, repo, { b, sha, n, details: all && !light })), ...(sha ? { branch: null, sha } : {}), project: projectOf(w) }
  if (w.kind === 'github') {
    const q = sha ? `head_sha=${encodeURIComponent(sha)}` : b ? `branch=${encodeURIComponent(b)}` : ''
    const r = await forgeCall(w, via, 'GET', `/repos/${w.path}/actions/runs?per_page=${n}${q ? '&' + q : ''}`, null, repo)
    return { kind: 'github', host: w.host, branch: sha ? null : b, sha: sha || null, web: `${w.web}/actions`, project: projectOf(w), items: (r?.workflow_runs || []).map(ghRunItem) }
  }
  const p = projectPath(w.path)
  const q = sha ? `sha=${encodeURIComponent(sha)}` : b ? `ref=${encodeURIComponent(b)}` : ''
  const list = await forgeCall(w, via, 'GET', `/projects/${p}/pipelines?per_page=${n}${q ? '&' + q : ''}`, null, repo)
  // The list lacks who started it, the commit's message and the stages: for the Pipelines tab, fetch
  // them for the newest runs, 8 at a time. A finished run never changes and a commit's title never
  // does, so both are kept: a refresh asks only about runs still going. light: the list alone.
  const extra = new Map()
  if (all && !light && Array.isArray(list)) {
    const top = list.slice(0, 25)
    const base = `${w.host}|${p}|`
    let i = 0
    const worker = async () => {
      while (i < top.length) {
        const x = top[i++]
        const cached = pipeExtraCache.get(base + x.id)
        if (cached && cached.status === x.status) {
          extra.set(x.id, cached.e)
          continue
        }
        const [d, jobs, title] = await Promise.all([
          forgeCall(w, via, 'GET', `/projects/${p}/pipelines/${x.id}`, null, repo).catch(() => null),
          forgeCall(w, via, 'GET', `/projects/${p}/pipelines/${x.id}/jobs?per_page=100`, null, repo).catch(() => null),
          commitTitle(w, via, p, x.sha, repo)
        ])
        const stages = []
        for (const j of Array.isArray(jobs) ? jobs.slice().reverse() : []) {
          let s = stages.find((z) => z.name === j.stage)
          if (!s) stages.push((s = { name: j.stage, states: [] }))
          s.states.push(PIPE_STATE(j.status))
        }
        const e = { d, stages: stages.map((s) => ({ name: s.name, state: ['failed', 'running', 'pending', 'manual', 'canceled', 'skipped', 'passed'].find((k) => s.states.includes(k)) || 'passed', jobs: s.states.length })), title }
        extra.set(x.id, e)
        if (d && Array.isArray(jobs) && PIPE_DONE.has(x.status)) remember(pipeExtraCache, base + x.id, { status: x.status, e }, 2000)
      }
    }
    await Promise.all(Array.from({ length: 8 }, worker))
  } else if (!light && Array.isArray(list)) {
    // round 9n, P3-1: a branch's list (MR page, View pipeline) shows each run's commit title, as the tab does
    await Promise.all(list.slice(0, 25).map(async (x) => extra.set(x.id, { only: true, title: await commitTitle(w, via, p, x.sha, repo).catch(() => '') })))
  }
  return {
    kind: 'gitlab',
    host: w.host,
    branch: sha ? null : b,
    sha: sha || null,
    web: `${w.web}/-/pipelines`,
    project: projectOf(w),
    items: (Array.isArray(list) ? list : []).map((x) => ({
      ...(() => {
        const e = extra.get(x.id)
        if (!e) return {}
        if (e.only) return e.title ? { commitTitle: e.title } : {}
        return { by: e.d?.user?.username || '', byName: e.d?.user?.name || '', commitTitle: e.title || e.d?.name || '', stages: e.stages, tag: !!e.d?.tag, duration: e.d?.duration ?? null, finished: e.d?.finished_at ? Date.parse(e.d.finished_at) / 1000 : null }
      })(),
      id: x.id,
      name: `#${x.id}`,
      title: x.name || '',
      state: PIPE_STATE(x.status),
      branch: x.ref,
      sha: x.sha,
      event: x.source,
      at: Date.parse(x.created_at) / 1000,
      url: x.web_url,
      ...(extra.has(x.id) ? {} : { by: x.user?.username || '', duration: ['success', 'failed', 'canceled'].includes(x.status) ? secs(x.created_at, x.updated_at) : null })
    })).map((it) => ({ ...it, by: it.by || '', duration: it.duration ?? null }))
  }
}

/** A forge's 404 for a run or its jobs: `not found` (a detached tab says it could not be loaded); other errors as they are. */
const pipeGone = (e) => {
  throw e?.status === 404 || CLI_NOT_FOUND.test(String(e?.message)) ? new GitError(say('not found')) : e
}
const ghRunItem = (x) => ({
  id: x.id,
  name: x.name || x.display_title || 'workflow',
  title: x.display_title || x.head_commit?.message?.split('\n')[0] || '',
  state: PIPE_STATE(x.status, x.status === 'completed' ? x.conclusion : x.status),
  branch: x.head_branch,
  sha: x.head_sha,
  event: x.event,
  by: x.actor?.login || '',
  at: Date.parse(x.run_started_at || x.created_at) / 1000,
  duration: x.status === 'completed' ? secs(x.run_started_at || x.created_at, x.updated_at) : null,
  url: x.html_url
})
const glPipeItem = (x) => ({
  id: x.id,
  name: `#${x.id}`,
  title: x.name || '',
  state: PIPE_STATE(x.status),
  branch: x.ref,
  sha: x.sha,
  event: x.source,
  by: x.user?.username || '',
  at: Date.parse(x.created_at) / 1000,
  duration: x.duration ?? (['success', 'failed', 'canceled'].includes(x.status) ? secs(x.created_at, x.updated_at) : null),
  url: x.web_url
})

/** One run by its id (a detached tab's run may have left the recent list). */
async function pipeline(repo, { id, project }) {
  const { w, via } = await pipeTarget(repo, project)
  const head = { kind: w.kind, host: w.host, web: `${w.web}${{ github: '/actions', bitbucket: '/pipelines' }[w.kind] || '/-/pipelines'}`, project: projectOf(w) }
  const gone = pipeGone
  if (w.kind === 'bitbucket') {
    const uuid = bbPipeId(id)
    const x = await forgeApi(w, 'GET', `/repositories/${w.path}/pipelines/${encodeURIComponent(uuid)}`, { cwd: repo }).catch(gone)
    if (!x?.uuid) throw new GitError(say('not found'))
    return { ...head, caps: { retryJob: false, retryFailed: false }, item: bbPipeItem(w, x) }
  }
  const pid = pipeId(id)
  if (w.kind === 'github') {
    const x = await forgeCall(w, via, 'GET', `/repos/${w.path}/actions/runs/${pid}`, null, repo).catch(gone)
    if (!x?.id) throw new GitError(say('not found'))
    return { ...head, item: ghRunItem(x) }
  }
  const x = await forgeCall(w, via, 'GET', `/projects/${projectPath(w.path)}/pipelines/${pid}`, null, repo).catch(gone)
  if (!x?.id) throw new GitError(say('not found'))
  return { ...head, item: glPipeItem(x) }
}

/** Jobs of one pipeline, in stage order. */
async function pipelineJobs(repo, { id, project }) {
  const { w, via } = await pipeTarget(repo, project)
  if (w.kind === 'bitbucket') return bitbucketSteps(w, repo, id).catch(pipeGone)
  id = pipeId(id)
  if (w.kind === 'github') {
    const jobs = await forgePages(w, via, `/repos/${w.path}/actions/runs/${id}/jobs`, { cwd: repo, key: 'jobs' }).catch(pipeGone)
    return (jobs || []).map((j) => ({
      id: j.id,
      name: j.name,
      stage: j.workflow_name || 'jobs',
      state: PIPE_STATE(j.status, j.status === 'completed' ? j.conclusion : j.status),
      duration: secs(j.started_at, j.completed_at),
      url: j.html_url,
      steps: (j.steps || []).map((s) => ({ name: s.name, state: PIPE_STATE(s.status, s.status === 'completed' ? s.conclusion : s.status) }))
    }))
  }
  const list = await forgePages(w, via, `/projects/${projectPath(w.path)}/pipelines/${id}/jobs?include_retried=false`, { cwd: repo }).catch(pipeGone)
  return (Array.isArray(list) ? list : [])
    .map((j) => ({ id: j.id, name: j.name, stage: j.stage, state: PIPE_STATE(j.status), duration: j.duration ? Math.round(j.duration) : null, url: j.web_url, allowFailure: !!j.allow_failure }))
    .sort((a, b) => a.id - b.id)
}

/** The log of one job (last 400 KB), with ANSI colour codes removed. */
async function jobLog(repo, { id, project }) {
  const { w, via } = await pipeTarget(repo, project)
  if (w.kind === 'bitbucket') return bitbucketStepLog(w, repo, id)
  id = pipeId(id)
  const apiPath = w.kind === 'github' ? `/repos/${w.path}/actions/jobs/${id}/logs` : `/projects/${projectPath(w.path)}/jobs/${id}/trace`
  let text
  if (via === 'cli') {
    // logs are full of colour codes, which gh refuses to print unless told to (older gh lacks the flag)
    const base = ['api', '--hostname', w.host, apiPath.slice(1)]
    let r = await runProc(w.kind === 'github' ? 'gh' : 'glab', w.kind === 'github' ? [...base, '--allow-escape-sequences'] : base, { cwd: repo, timeout: 60_000 })
    if (r.code !== 0 && w.kind === 'github' && /unknown flag/i.test(r.stderr)) r = await runProc('gh', base, { cwd: repo, timeout: 60_000 })
    if (r.code !== 0) throw new GitError((r.stderr || r.stdout).trim().split('\n').slice(-3).join('\n') || say('could not read the job log'))
    text = r.stdout
  } else text = await forgeApi(w, 'GET', apiPath, { raw: true, accept: 'text/plain', cwd: repo })
  text = String(text || '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\r(?!\n)/g, '\n')
    .replace(/section_(start|end):\d+:[\w.-]+\n?/g, '') // GitLab collapsible section markers
  const max = 400_000
  return { log: text.length > max ? text.slice(-max) : text, truncated: text.length > max }
}

/** Retry / re-run failed / cancel a pipeline, or retry one job. */
async function pipelineAct(repo, { id, action, job, project }) {
  const { w, via } = await pipeTarget(repo, project)
  if (w.kind === 'bitbucket') return bitbucketPipelineAct(w, repo, id, action)
  const gh = w.kind === 'github'
  const pid = id != null ? pipeId(id) : null
  const jid = job != null ? pipeId(job) : null
  const P = gh ? `/repos/${w.path}/actions` : `/projects/${projectPath(w.path)}`
  const route = {
    retry: gh ? `${P}/runs/${pid}/rerun` : `${P}/pipelines/${pid}/retry`,
    retryFailed: gh ? `${P}/runs/${pid}/rerun-failed-jobs` : `${P}/pipelines/${pid}/retry`,
    cancel: gh ? `${P}/runs/${pid}/cancel` : `${P}/pipelines/${pid}/cancel`,
    retryJob: gh ? `${P}/jobs/${jid}/rerun` : `${P}/jobs/${jid}/retry`
  }[action]
  if (!route || (action === 'retryJob' ? !jid : !pid)) throw new GitError(say('unknown pipeline action'))
  await forgeCall(w, via, 'POST', route, gh ? {} : null, repo)
  shortMemo.clear()
  return { ok: true }
}

/** GitHub: add assignees and request reviewers on a new PR. Returns a warning text, or ''. */
async function githubAddPeople(w, via, number, assignees, reviewers, cwd) {
  const bad = []
  if (assignees.length)
    await forgeCall(w, via, 'POST', `/repos/${w.path}/issues/${number}/assignees`, { assignees: assignees.map((a) => a.username) }, cwd).catch((e) => bad.push(`assignees (${e.message})`))
  const others = reviewers.filter((r) => r.username) // GitHub refuses the PR author as reviewer
  if (others.length)
    await forgeCall(w, via, 'POST', `/repos/${w.path}/pulls/${number}/requested_reviewers`, { reviewers: others.map((r) => r.username) }, cwd).catch((e) => bad.push(`reviewers (${e.message})`))
  return bad.length ? `Created, but GitHub did not accept the ${bad.join(' and ')}` : ''
}

/** Create the merge request with the REST API and the saved Git login. */
/** The item the pull request tab shows for one GitHub pull request, from the REST list. */
const githubPullItem = (h, via, me) => (p) => ({
  state: p.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : 'open',
  provider: 'github',
  host: h.host,
  protocol: h.protocol,
  via,
  me,
  url: p.html_url,
  number: p.number,
  title: p.title,
  repo: p.base?.repo?.full_name || '',
  author: p.user?.login || '',
  source: p.head?.ref,
  target: p.base?.ref,
  updated: Date.parse(p.updated_at) / 1000,
  created: Date.parse(p.created_at) / 1000 || 0,
  draft: !!p.draft,
  labels: (p.labels || []).map((l) => l.name).filter(Boolean),
  comments: null,
  noAssignee: Array.isArray(p.assignees) ? !p.assignees.length : undefined
})

/** The branch the remote's HEAD names here, else main, else master; null when none of them is known locally. */
async function defaultBranchOf(repo, remote) {
  const prefix = `refs/remotes/${remote}/`
  const head = (await git(repo, ['symbolic-ref', '-q', prefix + 'HEAD'], { okCodes: [0, 1] })).trim()
  const named = head.slice(prefix.length)
  if (head.startsWith(prefix) && (await git(repo, ['rev-parse', '--verify', '-q', prefix + named], { okCodes: [0, 1] })).trim()) return named // it may name a branch that is gone
  for (const b of ['main', 'master']) if ((await git(repo, ['rev-parse', '--verify', '-q', prefix + b], { okCodes: [0, 1] })).trim()) return b
  return null
}

/**
 * The open merge requests whose source is this branch (and target, when given), newest first, in
 * the shape of the merge request tab's items. Rejects when the service cannot be asked.
 */
async function openMrsFor(repo, where, via, source, { target } = {}) {
  const enc = encodeURIComponent
  const get = (p) => forgeCall(where, via, 'GET', p, undefined, repo)
  const bb = (v) => String(v).replace(/["\\]/g, '\\$&') // inside a Bitbucket query string
  // shortcut: first page only (100, Bitbucket 50) of one source branch's open merge requests, follow the next link if a repository ever exceeds it
  const query =
    where.kind === 'github'
      ? `/repos/${where.path}/pulls?state=open&head=${enc(`${where.path.split('/')[0]}:${source}`)}&per_page=100${target ? `&base=${enc(target)}` : ''}`
      : where.kind === 'bitbucket'
        ? `/repositories/${where.path}/pullrequests?pagelen=50&q=${enc(`source.branch.name="${bb(source)}" AND state="OPEN"${target ? ` AND destination.branch.name="${bb(target)}"` : ''}`)}&${BB_FIELDS}`
        : `/projects/${projectPath(where.path)}/merge_requests?state=opened&source_branch=${enc(source)}&per_page=100${target ? `&target_branch=${enc(target)}` : ''}`
  // who is signed in only marks the person's own; it is waited for a moment, then left out
  const meP = get('/user').catch(() => null)
  const soon = () => Promise.race([meP, sleep(3000).then(() => null)])
  const list = await get(query).then((r) => r, (e) => soon().then(() => Promise.reject(e)))
  const me = await soon()
  const rows = where.kind === 'bitbucket' ? list?.values : list
  if (!Array.isArray(rows)) throw new GitError(say('{host} answered without a list', { host: where.host }))
  // the query matches the branch's name only: a request from a fork with a branch of that name is not this branch's
  const ours = (r) =>
    where.kind === 'bitbucket'
      ? r.source?.repository === undefined || r.source.repository?.full_name?.toLowerCase() === where.path.toLowerCase()
      : where.kind !== 'gitlab' || r.source_project_id === undefined || r.source_project_id === (r.target_project_id ?? r.project_id)
  const item =
    where.kind === 'github' ? githubPullItem(where, via, me?.login || '') : where.kind === 'bitbucket' ? bitbucketItem(where, via, me?.uuid ? me : null) : gitlabItem(where, via, me?.username || '')
  return rows
    .filter(ours)
    .map(item)
    .map((it) => ({ ...it, roles: it.me && it.author === it.me ? ['repo', 'mine'] : ['repo'] }))
    .sort((a, b) => b.created - a.created)
}

const LOOKUP_MS = 20_000
/**
 * What the branch row needs: whether the checked-out branch can have a merge request, the default
 * branch, and its open merge requests. Finding the sign-in and asking the service share 20 seconds;
 * when they run out or fail the answer has no items and `failed`, never an error.
 */
async function mrBranch(repo) {
  shortMemo.delete(hostKey('head|' + repo)) // a checkout a moment ago must show
  const { branch } = await headInfo(repo)
  const no = { eligible: false, kind: null, branch, source: null, defaultBranch: null, items: [], failed: false }
  if (!branch) return no
  const { remote, name: source, defaultBranch } = await publishedAt(repo, branch)
  if (!remote) return no
  const where = await remoteWhere(repo, remote)
  if (!where || source === defaultBranch) return { ...no, kind: where?.kind || null, source, defaultBranch }
  let timer
  let noLogin = false // not signed in is no reason to ask again soon
  const found = viaFor(where, repo)
    .then((via) => (via ? openMrsFor(repo, where, via, source) : ((noLogin = true), null)))
    .catch(() => null)
  const items = await Promise.race([found, new Promise((res) => (timer = setTimeout(res, LOOKUP_MS, null)))])
  clearTimeout(timer)
  return { eligible: true, kind: where.kind, project: `${where.host}/${where.path}`, branch, source, defaultBranch, items: items || [], failed: !items, noLogin }
}

async function mrCreateApi(repo, info, { title, body, draft, assignees = [], reviewers = [], removeSource, squash }) {
  if (info.kind === 'bitbucket') {
    // Bitbucket refuses the author as a reviewer
    const me = reviewers.length ? await bitbucketUser(info, repo).catch(() => null) : null
    const rv = reviewers.filter((r) => BB_UUID.test(String(r.id)) && r.id !== me?.uuid).map((r) => ({ uuid: r.id }))
    const pr = await forgeApi(info, 'POST', `/repositories/${info.path}/pullrequests`, {
      cwd: repo,
      body: { title, description: body, source: { branch: { name: info.remoteSource } }, destination: { branch: { name: info.target } }, ...(rv.length ? { reviewers: rv } : {}), ...(draft ? { draft: true } : {}), ...(removeSource !== undefined ? { close_source_branch: !!removeSource } : {}) }
    })
    return { created: true, url: pr?.links?.html?.href || `${info.web}/pull-requests/${pr?.id}`, number: pr?.id }
  }
  if (info.kind === 'github') {
    const base = `/repos/${info.path}/pulls`
    try {
      const pr = await forgeApi(info, 'POST', base, { cwd: repo, body: { title, body, head: info.remoteSource, base: info.target, draft: !!draft } })
      const warn = await githubAddPeople(info, 'git', pr.number, assignees, reviewers, repo)
      return { created: true, url: pr.html_url, number: pr.number, ...(warn ? { warning: warn } : {}) }
    } catch (e) {
      if (e.status !== 422 || !/already exists/i.test(e.message)) throw e
      const [pr] = await openMrsFor(repo, info, 'git', info.remoteSource, { target: info.target })
      if (!pr) throw e
      return { created: false, exists: true, url: pr.url, number: pr.number }
    }
  }
  const base = `/projects/${projectPath(info.path)}/merge_requests`
  try {
    const t = draft && !/^(draft:|\[draft\])/i.test(title) ? `Draft: ${title}` : title
    const mr = await forgeApi(info, 'POST', base, {
      cwd: repo,
      body: {
        source_branch: info.remoteSource,
        target_branch: info.target,
        title: t,
        description: body,
        ...(assignees.length ? { assignee_ids: assignees.map((a) => a.id) } : {}),
        ...(reviewers.length ? { reviewer_ids: reviewers.map((r) => r.id) } : {}),
        ...(removeSource !== undefined ? { remove_source_branch: !!removeSource } : {}),
        ...(squash !== undefined ? { squash: !!squash } : {})
      }
    })
    // read back what GitLab kept: an option it did not take is set again on the new merge request
    const want = { ...(removeSource !== undefined ? { remove_source_branch: !!removeSource } : {}), ...(squash !== undefined ? { squash: !!squash } : {}) }
    const differs = (removeSource !== undefined && !!mr.force_remove_source_branch !== !!removeSource) || (squash !== undefined && !!mr.squash !== !!squash)
    if (differs && mr.iid) await forgeApi(info, 'PUT', `${base}/${mr.iid}`, { cwd: repo, body: want }).catch(() => null)
    return { created: true, url: mr.web_url, number: mr.iid }
  } catch (e) {
    if (e.status !== 409 && !/already exists/i.test(e.message)) throw e
    const [mr] = await openMrsFor(repo, info, 'git', info.remoteSource, { target: info.target })
    if (!mr) throw e
    return { created: false, exists: true, url: mr.url, number: mr.number }
  }
}

/**
 * Push the branch if needed, then either
 * - web: open the service's prefilled "new merge request" page in the browser, or
 * - direct: create it with the service's CLI (gh / glab) when signed in, else with the saved Git login.
 */
async function mrCreate(repo, { target, source, title, body, draft, web, assignees, reviewers, removeSource, squash }) {
  assignees = cleanPeople(assignees)
  reviewers = cleanPeople(reviewers)
  removeSource = removeSource === undefined ? undefined : !!removeSource
  squash = squash === undefined ? undefined : !!squash
  const extra = { assignees, reviewers, removeSource, squash }
  const info = await mrInfo(repo, req(target, 'target branch'), source)
  if (info.remoteSource === info.target) throw new GitError(say('Pick a different branch to merge into'))
  title = String(title || '').trim()
  body = String(body || '')
  const via = info.tools.via
  if (!web && !via) throw new GitError(say('{cli} is not set up and Git has no saved login for {host}. Use "Open link" to create it on the web page.', { cli: info.tools.cli, host: info.host }))
  if (!web && !title) throw new GitError(say('A title is required'))
  // -u where a plain `git push` would not reach this branch afterwards (see publishedAt)
  if (info.needsPush) await git(repo, ['push', ...(info.setUpstream ? ['-u'] : []), info.remote, `refs/heads/${info.source}:refs/heads/${info.remoteSource}`], net)
  if (web) {
    const url = mrWebUrl(info, { title, body, ...extra })
    return { url, opened: await openInBrowser(url), pushed: info.needsPush }
  }
  if (via === 'git') return { ...(await mrCreateApi(repo, info, { title, body, draft, ...extra })), pushed: info.needsPush, via }
  // gh and glab find the repository from the folder they start in; one on a remote host has no folder here
  const repoFlag = currentHost() ? ['--repo', `${info.host}/${info.path}`] : []
  const r =
    info.kind === 'github'
      ? await runProc('gh', ['pr', 'create', ...repoFlag, '--base', info.target, '--head', info.remoteSource, '--title', title, '--body', body, ...(draft ? ['--draft'] : []), ...(assignees.length ? ['--assignee', assignees.map((a) => a.username).join(',')] : []), ...(reviewers.length ? ['--reviewer', reviewers.map((r) => r.username).join(',')] : [])], { cwd: repo, timeout: 90_000 })
      : await runProc('glab', ['mr', 'create', ...repoFlag, '--source-branch', info.remoteSource, '--target-branch', info.target, '--title', title, '--description', body, '--yes', ...(draft ? ['--draft'] : []), ...(assignees.length ? ['--assignee', assignees.map((a) => a.username).join(',')] : []), ...(reviewers.length ? ['--reviewer', reviewers.map((r) => r.username).join(',')] : []), ...(removeSource ? ['--remove-source-branch'] : []), ...(squash ? ['--squash-before-merge'] : [])], { cwd: repo, timeout: 90_000 })
  const all = r.stdout + '\n' + r.stderr
  const url = all.match(/https?:\/\/\S+\/(?:pull|merge_requests)\/\d+/)?.[0]
  const number = url ? +url.match(/(\d+)$/)[1] : undefined
  if (r.code === 0 && url) return { created: true, url, number, pushed: info.needsPush, via }
  if (url && /already exists/i.test(all)) return { created: false, exists: true, url, number, pushed: info.needsPush, via }
  throw new GitError(all.trim().split('\n').slice(-4).join('\n') || `${info.tools.cli} could not create it`)
}

/**
 * Bitbucket's sign-in: Git asks once for the user name and an API token (its own prompt, or Git
 * Credential Manager's window) and keeps them with its credential helper. A script file, not a
 * one-liner: the terminal may be PowerShell (whose pipe can add a BOM) or cmd (whose echo | adds
 * spaces to each line), and either would save the login under a wrong host name.
 */
const LOGIN_PREFIX = 'git-control-login-'
function removeOldLoginFolders() {
  try {
    for (const n of readdirSync(os.tmpdir())) {
      if (!n.startsWith(LOGIN_PREFIX)) continue
      const p = path.join(os.tmpdir(), n)
      const st = lstatSync(p)
      if (st.isDirectory() && st.uid === (process.getuid?.() ?? st.uid) && Date.now() - st.mtimeMs > 86_400_000) rmSync(p, { recursive: true, force: true })
    }
  } catch {}
}
/**
 * Save a Bitbucket user name and API token in Git, run in a terminal. replace: first forget the login
 * Git keeps for the host (an OAuth token from Git Credential Manager that cannot read pull requests,
 * say), and make Git Credential Manager ask for a user name and password instead of signing in with
 * OAuth again (credential.https://<host>.provider = generic, set only when it is the helper).
 */
function bitbucketLoginCommand(host, { replace = false } = {}) {
  // a new folder each time that only this user can open (mkdtemp: mode 0700); the script removes it when
  // it ends, and folders left by a terminal closed before that are removed here after a day
  removeOldLoginFolders()
  const dir = mkdtempSync(path.join(os.tmpdir(), LOGIN_PREFIX))
  // what the terminal says, in the language chosen in Git Control (quoted for PowerShell's or sh's single quotes)
  const ask = tr('Git asks for your Bitbucket user name, then the password: paste the API token. Then press Check again in Git Control.')
  const removed = tr('The old saved login for {host} was removed.', { host })
  const saved = tr('Saved.')
  const psq = (t) => t.replace(/'/g, "''")
  const shq = (t) => t.replace(/'/g, `'\\''`)
  const name = replace ? 'bitbucket-relogin' : 'bitbucket-login'
  if (process.platform === 'win32') {
    const file = path.join(dir, `${name}.ps1`)
    // What Git reads comes from a file through cmd's < and |, never through a PowerShell pipe: Windows PowerShell
    // can put a byte order mark before piped text even with $OutputEncoding set (seen on Windows Server 2025),
    // and Git then refuses the request ("missing protocol field") and saves nothing.
    const inputFile = `${name}-request.txt`
    writeFileSync(path.join(dir, inputFile), `protocol=https\nhost=${host}\n\n`)
    // by its full path in an environment variable, not as cmd's current folder: cmd cannot start in a UNC folder
    // (a TEMP on \\server\share), and the quotes keep a path with spaces whole
    const git = (args) => `cmd /d /s /c "${args.replace('REQUEST', '""%GITX_BB_REQUEST%""')}"`
    const lines = ['$env:NoDefaultCurrentDirectoryInExePath = 1', `$env:GITX_BB_REQUEST = Join-Path $PSScriptRoot '${inputFile}'`]
    if (replace)
      lines.push(
        `if ((git config --get-all credential.helper) -match 'manager') { git config --global credential.https://${host}.provider generic }`,
        git('git credential reject < REQUEST'),
        `Write-Host '${psq(removed)}'`
      )
    lines.push(`Write-Host '${psq(ask)}'`, git('git credential fill < REQUEST | git credential approve'), `if ($LASTEXITCODE -eq 0) { Write-Host '${psq(saved)}' }`, 'Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force -ErrorAction SilentlyContinue', '')
    writeFileSync(file, lines.join('\r\n'))
    return `powershell -NoProfile -ExecutionPolicy Bypass -File "${file}"`
  }
  const file = path.join(dir, `${name}.sh`)
  const input = `printf 'protocol=https\\nhost=%s\\n\\n' '${host}'`
  const rmDir = `rm -rf '${dir.replace(/'/g, `'\\''`)}'`
  // Git on Linux comes with no credential helper: `git credential approve` then keeps nothing and still
  // succeeds, and the script said "Saved." for a token that was gone at once
  const lines = [
    `if [ -z "$(git config --get-urlmatch credential.helper 'https://${host}')" ]; then echo '${shq(tr('Git has no credential helper here, so it cannot keep the token. Set one up first (git-scm.com/doc/credential-helpers), then press Check again in Git Control.'))}'; ${rmDir}; exit 1; fi`
  ]
  if (replace)
    lines.push(
      `if git config --get-all credential.helper | grep -q manager; then git config --global 'credential.https://${host}.provider' generic; fi`,
      `${input} | git credential reject`,
      `echo '${shq(removed)}'`
    )
  lines.push(`echo '${shq(ask)}'`, `${input} | git credential fill | git credential approve && echo '${shq(saved)}'`, rmDir, '')
  writeFileSync(file, lines.join('\n'))
  return `sh '${file.replace(/'/g, `'\\''`)}'`
}

/** The terminal command for one setup step (install or sign in to gh / glab, or save a Bitbucket token in Git). */
function setupCommand(step, host) {
  if (!/^[\w.:-]+$/.test(String(host || ''))) throw new GitError(say('unexpected host name'))
  const commands = {
    'glab-install': 'winget install --id GLab.GLab -e --accept-package-agreements --accept-source-agreements',
    'glab-login': `glab auth login --hostname ${host}`,
    'gh-install': 'winget install --id GitHub.cli -e --accept-package-agreements --accept-source-agreements',
    'gh-login': `gh auth login --hostname ${host} --web --git-protocol https`,
    'bb-login': () => bitbucketLoginCommand(host),
    'bb-relogin': () => bitbucketLoginCommand(host, { replace: true })
  }
  const command = commands[step]
  if (!command) throw new GitError(say('unknown setup step'))
  return typeof command === 'function' ? command() : command
}
async function runSetup(orca, repo, step, host, title) {
  const command = await terminalCommand(setupCommand(step, host))
  const { rows, scanFailed } = await listWorkspaces(orca)
  // gh and glab run on this machine. Use the same scan for a remote repo's local terminal.
  let ws = repo && rows.find((w) => isWorkspaceOf(w, repo))
  if (!repo || ws?.host) ws = rows.find((w) => !w.host)
  if (!ws && scanFailed) throw new GitError(WORKSPACES_UNAVAILABLE)
  toolMemo.clear() // signed in or installed afterwards: look again
  forgetPrograms()
  credCache.clear()
  await factsReady
  authStyle.clear()
  await saveFacts()
  if (!ws || !orca.host.has('terminal.create')) return { ran: false, command }
  await orca.host.call('terminal.create', { workspaceId: ws.identityId || ws.id, title, command })
  return { ran: true, command }
}

/** Set up one-click merge requests in an Orca terminal, where any prompt (a browser sign-in, a token) is visible. */
async function mrSetup(orca, repo, { step }) {
  const info = await mrInfo(repo, 'HEAD').catch(() => null)
  const host = info?.host || (/^gh-/.test(step) ? 'github.com' : /^bb-/.test(step) ? 'bitbucket.org' : 'gitlab.com')
  return runSetup(orca, repo, step, host, tr('Merge request setup'))
}

// ---------- review inbox: pull/merge requests waiting for you, across every repository ----------

/** Every GitHub/GitLab host the person's Orca workspaces push to, plus github.com and the open repo's host. */
let hostsCache = null
async function forgeHosts(workspaces, where) {
  // kept a minute, but only once Orca listed some workspaces (right after starting it may list none)
  const list = hostsCache && Date.now() - hostsCache.at < 60_000 ? hostsCache.list : await (async () => {
    // github.com always (its inbox, once gh or a Git login is signed in); implied: no open repository is there
    const found = new Map([['github|github.com', { kind: 'github', host: 'github.com', hostname: 'github.com', protocol: 'https', path: '', implied: true }]])
    const { rows, scanFailed } = await workspaces()
    await Promise.all(
      rows.slice(0, 60).map(async (w) => {
        const r = await inRepo(w.path, (dir) => defaultRemote(dir).then((rm) => rm && remoteWhere(dir, rm))).catch(() => null)
        if (r) found.set(`${r.kind}|${r.host}`, { ...r, path: '' })
      })
    )
    const value = [...found.values()]
    if (!scanFailed && rows.length) hostsCache = { at: Date.now(), list: value }
    return value
  })()
  const out = new Map(list.map((h) => [`${h.kind}|${h.host}`, h]))
  where = await where
  if (where) out.set(`${where.kind}|${where.host}`, { ...where, path: '' })
  return [...out.values()]
}

const jsonOf = (r) => {
  try {
    return JSON.parse(r.stdout)
  } catch {
    return null
  }
}

/** One inbox item list from four queries: review requested, assigned, opened by me, open in this repository. */
function collect(lists, make) {
  const items = new Map()
  for (const [list, role] of lists) {
    for (const x of Array.isArray(list) ? list : []) {
      const it = make(x)
      const prev = items.get(it.url) || { ...it, roles: [] }
      prev.roles.push(role)
      items.set(it.url, prev)
    }
  }
  return [...items.values()]
}

const MERGED_PAGE = 20

// GitHub allows 30 searches a minute. Each search is remembered for 90 s (the status bar poll, the
// panel's prefetch and the tab then share one answer), and when GitHub says the limit is reached no
// search is sent until it lifts: the last answer is shown instead.
const ghSearchCache = new Map() // host|query → { at, value }
const ghPausedUntil = new Map() // host → ms
const RATE_LIMIT = /rate limit|secondary rate|abuse detection/i
async function ghSearch(host, key, fn) {
  const k = `${host}|${key}`
  const hit = ghSearchCache.get(k)
  if (hit && Date.now() - hit.at < 90_000) return hit.value
  const until = ghPausedUntil.get(host) || 0
  if (Date.now() < until) {
    if (hit) return hit.value
    throw new GitError(say('GitHub limits how often it can be searched; trying again at {time}', { time: fmtTime(until) }))
  }
  try {
    const value = await fn()
    remember(ghSearchCache, k, { at: Date.now(), value }, 200)
    return value
  } catch (e) {
    if (RATE_LIMIT.test(e.message)) {
      ghPausedUntil.set(host, Date.now() + (e.resetAt ? Math.max(30_000, e.resetAt - Date.now()) : 90_000))
      if (hit) return hit.value
      throw new GitError(say('GitHub limits how often it can be searched; trying again at {time}', { time: fmtTime(ghPausedUntil.get(host)) }))
    }
    throw e
  }
}

/** opt.page: which page of merged ones; opt.mergedOnly: only that page (Show more). The list's .more says if more merged ones wait. */
const ghLogin = new Map() // host → the signed-in login
async function githubInbox(h, where, via, { page = 1, mergedOnly = false, merged: merged_ = mergedOnly, others = [] } = {}) {
  const otherRepos = others.filter((o) => o.kind === 'github' && o.host === h.host && /^[\w.-]+\/[\w.-]+$/.test(o.path)).map((o) => o.path).slice(0, 12)
  const here = where?.kind === 'github' && where.host === h.host && /^[\w.-]+\/[\w.-]+$/.test(where.path) ? where.path : null
  const base = { provider: 'github', host: h.host, protocol: h.protocol, via }
  if (via === 'cli') {
    const meR = await runProc('gh', ['api', 'user', '--jq', '.login'], { timeout: 20_000, env: h.host === 'github.com' ? undefined : { GH_HOST: h.host } }).catch(() => null)
    base.me = meR?.code === 0 ? meR.stdout.trim() : ''
    const fields = 'number,title,url,repository,author,updatedAt,isDraft,labels,commentsCount,state,assignees'
    const env = h.host === 'github.com' ? undefined : { GH_HOST: h.host }
    // a failed gh search (rate limit included) becomes an error, so ghSearch can pause and fall back
    const ghRun = (args) =>
      runProc('gh', args, { timeout: 30_000, env }).then((r) => (r.code === 0 ? r : Promise.reject(new GitError((r.stderr || r.stdout).trim() || say('gh could not search')))))
    const search = (...q) => ghSearch(h.host, `open ${q.join(' ')}`, () => ghRun(['search', 'prs', ...q, '--state=open', '--json', fields, '--limit', '50'])).catch((e) => ({ code: 1, stderr: e.message, stdout: '[]' }))
    // gh search has no page: ask for all up to this page, keep this page
    const merged = (...q) =>
      ghSearch(h.host, `merged ${page} ${q.join(' ')}`, () => ghRun(['search', 'prs', ...q, '--merged', '--sort', 'updated', '--json', fields, '--limit', String(MERGED_PAGE * page)])).then((r) => {
        const all = jsonOf(r)
        return { code: r.code, stderr: r.stderr, stdout: JSON.stringify(Array.isArray(all) ? all.slice(MERGED_PAGE * (page - 1)) : []) }
      })
    const none = Promise.resolve({ code: 0, stdout: '[]' })
    const open = (...q) => (mergedOnly ? none : search(...q))
    const done = (...q) => (merged_ ? merged(...q).catch((e) => ({ code: 1, stderr: e.message, stdout: '[]' })) : none)
    const otherArgs = otherRepos.flatMap((x) => ['--repo', x])
    const [rev, asg, mine, repo, dRev, dAsg, dMine, dRepo, oth] = await Promise.all([
      open('--review-requested=@me'),
      open('--assignee=@me'),
      open('--author=@me'),
      here ? open('--repo', here) : none,
      mergedOnly ? none : done('--involves=@me'), // All lists this repository's merged ones only
      none,
      none,
      here ? done('--repo', here) : none,
      otherArgs.length ? open(...otherArgs) : none
    ])
    if (!mergedOnly && rev.code !== 0 && asg.code !== 0) throw new GitError((rev.stderr || asg.stderr).trim() || say('gh could not list pull requests'))
    if (mergedOnly && dRepo.code !== 0) throw new GitError(dRepo.stderr || say('gh could not list merged pull requests'))
    const roles = ['review', 'assigned', 'mine', 'repo']
    const more = [dRev, dAsg, dMine, dRepo].some((r) => jsonOf(r)?.length >= MERGED_PAGE)
    return withMore(more, collect([...[rev, asg, mine, repo, dRev, dAsg, dMine, dRepo].map((r, i) => [jsonOf(r), roles[i % 4]]), [jsonOf(oth), 'repo']], (p) => ({
      ...base,
      state: p.state === 'MERGED' || p.state === 'merged' ? 'merged' : /closed/i.test(p.state || '') ? 'closed' : 'open',
      url: p.url,
      number: p.number,
      title: p.title,
      repo: p.repository?.nameWithOwner || p.repository?.name || '',
      author: p.author?.login || '',
      updated: Date.parse(p.updatedAt) / 1000,
      draft: !!p.isDraft,
      labels: (p.labels || []).map((l) => l.name).filter(Boolean),
      comments: p.commentsCount ?? null,
      noAssignee: Array.isArray(p.assignees) ? !p.assignees.length : undefined
    })))
  }
  // the saved Git login: @me works only for user tokens, so ask who that is first
  const login = ghLogin.get(h.host)
  const me = login ? { login } : await forgeApi(h, 'GET', '/user') // who that is does not change
  if (!me?.login) throw new GitError(say('could not tell who is signed in to {host}', { host: h.host }))
  ghLogin.set(h.host, me.login)
  base.me = me.login
  const url = (s, st, n) => `/search/issues?per_page=${n}&sort=updated${st === 'merged' ? `&page=${page}` : ''}&q=${encodeURIComponent(`is:pr is:${st} ${s}`)}`
  const q = (s, st = 'open', n = 50) => ghSearch(h.host, url(s, st, n), () => forgeApi(h, 'GET', url(s, st, n))).then((r) => r?.items || [])
  const scopes = [`review-requested:${me.login}`, `assignee:${me.login}`, `author:${me.login}`, here ? `repo:${here}` : null]
  const roles = ['review', 'assigned', 'mine', 'repo']
  // open ones; merged ones only for the All tab: everything I am part of, and this repo (two searches)
  const doneScopes = [mergedOnly ? null : `involves:${me.login}`, null, null, here ? `repo:${here}` : null] // All: this repo's only
  const lists = await Promise.all([
    ...scopes.map((s) => (s && !mergedOnly ? q(s) : [])),
    ...doneScopes.map((s) => (s && merged_ ? q(s, 'merged', MERGED_PAGE).catch((e) => (mergedOnly ? Promise.reject(e) : [])) : []))
  ])
  // the other repositories open in Orca: all their open pull requests, in one search
  const othersList = otherRepos.length ? await q(otherRepos.map((x) => `repo:${x}`).join(' '), mergedOnly ? 'merged' : 'open', mergedOnly ? MERGED_PAGE : 100).catch(() => []) : []
  const more = lists.slice(4).some((l) => l.length >= MERGED_PAGE)
  return withMore(more, collect([...lists.map((l, i) => [l, roles[i % 4]]), [othersList, 'repo']], (p) => ({
    ...base,
    state: p.pull_request?.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : 'open',
    mergedAt: p.pull_request?.merged_at ? Date.parse(p.pull_request.merged_at) / 1000 : null,
    url: p.html_url,
    number: p.number,
    title: p.title,
    repo: String(p.repository_url || '').replace(/^.*\/repos\//, ''),
    author: p.user?.login || '',
    updated: Date.parse(p.updated_at) / 1000,
    draft: !!p.draft,
    labels: (p.labels || []).map((l) => l.name).filter(Boolean),
    comments: p.comments ?? null,
    noAssignee: Array.isArray(p.assignees) ? !p.assignees.length : undefined
  })))
}

const withMore = (more, list) => Object.assign(list, { more })
const lastProjectLists = new Map() // host|list url → the last answer (used when one does not come)

/** GET from the GitLab API through glab (cli) or the saved Git login (git); null when it fails. */
function gitlabGet(h, via, apiPath) {
  if (via === 'cli') return runProc('glab', ['api', '--hostname', h.host, apiPath], { timeout: 30_000 }).then(jsonOf)
  return forgeApi(h, 'GET', '/' + apiPath)
}

/**
 * A merge request's project path (group/sub/project) from its web_url, for GitLab before 12.x, whose
 * answers have no references.full. Both forms: .../group/project/-/merge_requests/7 and the older
 * .../group/project/merge_requests/7. '' when the link is missing or not one. A GitLab served under a
 * path (relative URL root, https://example.com/gitlab/...) is not told apart: this plugin always reaches
 * the API at the host's root, so that prefix would be read as a group.
 */
function gitlabRepoFromUrl(u) {
  let p
  try {
    p = new URL(String(u || '')).pathname
  } catch {
    return ''
  }
  const m = p.match(/^\/(.+?)\/(?:-\/)?merge_requests\/\d+\/?$/)
  if (!m) return ''
  let parts
  try {
    parts = m[1].split('/').map((x) => decodeURIComponent(x))
  } catch {
    return ''
  }
  return parts.length >= 2 && parts.every((x) => x && x !== '.' && x !== '..' && x !== '-' && !/[\/\\\s]/.test(x)) ? parts.join('/') : ''
}

/** The item the merge request tab shows for one GitLab merge request. */
const gitlabItem = (h, via, me) => (m) => ({
  state: m.state === 'merged' ? 'merged' : m.state === 'closed' ? 'closed' : 'open',
  mergedAt: m.merged_at ? Date.parse(m.merged_at) / 1000 : null,
  provider: 'gitlab',
  host: h.host,
  protocol: h.protocol,
  via,
  me,
  url: m.web_url,
  number: m.iid,
  projectId: m.project_id,
  title: m.title,
  repo: m.references?.full?.replace(/!\d+$/, '') || gitlabRepoFromUrl(m.web_url),
  author: m.author?.username || '',
  source: m.source_branch,
  target: m.target_branch,
  updated: Date.parse(m.updated_at) / 1000,
  created: Date.parse(m.created_at) / 1000 || 0,
  draft: !!(m.draft || m.work_in_progress),
  labels: (m.labels || []).map((l) => (typeof l === 'string' ? l : l.name)).filter(Boolean),
  comments: m.user_notes_count ?? null,
  conflicts: !!m.has_conflicts,
  mergeStatus: m.detailed_merge_status || null, // round 9n: the list's Merge agrees with the page
  noReviewer: Array.isArray(m.reviewers) && !m.reviewers.length,
  noAssignee: Array.isArray(m.assignees) ? !m.assignees.length : !m.assignee
})

const gitlabUsers = new Map() // how a host is reached -> the user name it last answered with
async function gitlabInbox(h, where, via, { page = 1, mergedOnly = false, merged: merged_ = mergedOnly, others = [] } = {}, answered) {
  // the user name of the last visit starts the lists at once; the answer of this visit still decides
  const meKey = hostKey(`${via}|${h.protocol}|${h.host}`)
  const asking = answered ? (answered.error ? Promise.reject(answered.error) : Promise.resolve(answered.me)) : gitlabGet(h, via, 'user')
  asking.catch(() => {})
  await factsReady
  const guess = answered ? null : gitlabUsers.get(meKey)
  const me = guess ? { username: guess } : await asking
  if (!me?.username) throw new GitError(via === 'cli' ? say('glab is not signed in to {host}', { host: h.host }) : say('the saved Git login is not signed in to {host}', { host: h.host }))
  const q = 'merge_requests?state=opened&scope=all&per_page=50'
  const u = encodeURIComponent(me.username)
  const here = where?.kind === 'gitlab' && where.host === h.host ? `projects/${projectPath(where.path)}/merge_requests?state=opened&per_page=50` : null
  // each list is tried twice (a slow or flaky company network); a list that still fails is reported,
  // never silently shown as empty
  const once = (p) => gitlabGet(h, via, p).then((r) => (Array.isArray(r) ? r : Promise.reject(new Error('no list'))))
  const soft = (p) => once(p).catch(() => new Promise((res) => setTimeout(res, 800)).then(() => once(p))).catch(() => null)
  // merged ones too (for the All tab): the latest of each list
  const done = (p) => p.replace('state=opened', 'state=merged').replace('per_page=50', `per_page=${MERGED_PAGE}&page=${page}&order_by=updated_at`)
  const open = (p) => (mergedOnly ? [] : soft(p))
  const old = (p) => (merged_ && !mergedOnly ? soft(done(p)) : []) // the All tab lists this repo's merged ones only
  // the other repositories open in Orca: every open merge request, whoever opened it
  const otherProjects = others.filter((o) => o.kind === 'gitlab' && o.host === h.host && (!where || o.path !== where.path)).slice(0, 30)
  const kept = (url) => `${meKey}|${me.username}|${url}` // a last list belongs to the login that read it
  // the login turned out to be another one, or is refused: what is left of these lists is not asked
  let dropped = false
  asking.then((r) => r?.username !== me.username && (dropped = true), () => (dropped = true))
  const othersAsked = pool(otherProjects, 4, async (o) => {
    if (dropped) return []
    const url = mergedOnly ? `projects/${projectPath(o.path)}/merge_requests?state=merged&per_page=${MERGED_PAGE}&page=${page}&order_by=updated_at` : `projects/${projectPath(o.path)}/merge_requests?state=opened&per_page=30`
    const got = await soft(url)
    // it did not answer this time (a slow network): its last list, so the count does not drop meanwhile
    // kept only for the login the host confirms: this list may have been asked under the name of the last visit
    if (got) return (await asking.catch(() => null))?.username === me.username ? remember(lastProjectLists, kept(url), got, 300) : got
    return lastProjectLists.get(kept(url)) || []
  })
  // the ones of mine merged in the last 12 hours: a pipeline may still run after the merge, and they
  // stay in Review until it is done; plus how many this repository has merged in all (the All count)
  const since = encodeURIComponent(new Date(Date.now() - 12 * 3600_000).toISOString())
  const r12 = (p) => (mergedOnly ? [] : soft(`${p.replace('state=opened', 'state=merged').replace('per_page=50', 'per_page=20')}&updated_after=${since}`).then((x) => x || []))
  const recentAsked = Promise.all([r12(`${q}&reviewer_username=${u}`), r12(`${q}&assignee_username=${u}`), r12(`${q}&author_username=${u}`)])
  const totalAsked = !mergedOnly && here && via === 'git' ? forgeApi(h, 'GET', '/' + here.replace('state=opened', 'state=merged').replace('per_page=50', 'per_page=1'), { total: true }).then((x) => x.total, () => null) : null
  // all of them at the same time: none needs another's answer
  const listsAsked = Promise.all([
    open(`${q}&reviewer_username=${u}`),
    open(`${q}&assignee_username=${u}`),
    open(`${q}&author_username=${u}`),
    here ? open(here) : [],
    old(`${q}&reviewer_username=${u}`),
    old(`${q}&assignee_username=${u}`),
    old(`${q}&author_username=${u}`),
    here && merged_ ? soft(done(here)) : []
  ])
  if (guess) {
    // the lists were asked for the name of the last visit: they count only when it is still this login's
    const real = await asking.then((me) => ({ me }), (error) => ({ error }))
    if (real.me?.username !== guess) {
      gitlabUsers.delete(meKey)
      saveFacts()
      return gitlabInbox(h, where, via, { page, mergedOnly, merged: merged_, others }, real)
    }
  } else if (gitlabUsers.get(meKey) !== me.username) gitlabUsers.set(meKey, me.username), saveFacts()
  const [rev, asg, mine, repo, dRev, dAsg, dMine, dRepo] = await listsAsked
  if (mergedOnly ? dRepo === null : rev === null && asg === null && mine === null) throw new GitError(say('could not list merge requests on {host} (it did not answer); showing the last list', { host: h.host }))
  const more = [dRev, dAsg, dMine, dRepo].some((l) => l?.length >= MERGED_PAGE)
  const [othersLists, recent, mergedTotal] = await Promise.all([othersAsked, recentAsked, totalAsked])
  const othersMore = mergedOnly && othersLists.some((l) => l.length >= MERGED_PAGE)
  const list = collect([[rev, 'review'], [asg, 'assigned'], [mine, 'mine'], [repo, 'repo'], [dRev, 'review'], [dAsg, 'assigned'], [dMine, 'mine'], [dRepo, 'repo'], [recent[0], 'review'], [recent[1], 'assigned'], [recent[2], 'mine'], ...othersLists.map((l) => [l, 'repo'])], gitlabItem(h, via, me.username))
  for (const it of list) if (it.state === 'merged' && it.mergedAt && Date.now() / 1000 - it.mergedAt < 12 * 3600) it.recent = true
  return Object.assign(withMore(more || othersMore, list), { mergedTotal })
}

// ---------- Bitbucket Cloud (pull requests through api.bitbucket.org with the saved Git login) ----------

const BB_REPO = /^[\w.-]+\/[\w.-]+$/ // workspace/repo
const bbPr = (path, id) => `/repositories/${path}/pullrequests/${id}`
// reviewers and participants (who approved, who asked for changes) are not in a list by default
const BB_FIELDS = `fields=${encodeURIComponent('+values.reviewers,+values.participants,+values.draft')}`
// round 9r, item 7: one sentence per state (es: "Está fusionada", never "Está merged")
const itIsState = (st) => ({ merged: say('It is merged'), closed: say('It is closed'), locked: say('It is locked'), open: say('It is open') }[st] || say('It is {state}', { state: st }))
const bbState = (s) => (s === 'MERGED' ? 'merged' : s === 'OPEN' ? 'open' : 'closed') // DECLINED, SUPERSEDED
const bbWho = (u) => u?.nickname || u?.display_name || u?.username || ''
const bbMe = new Map() // host + the saved login → the signed-in account (a replaced login is another account)
async function bitbucketUser(h, cwd) {
  const cred = await gitCredential(h, cwd).catch(() => null)
  const key = `${h.host}|${createHash('sha1').update(`${cred?.username}:${cred?.token}`).digest('hex')}`
  if (bbMe.has(key)) return bbMe.get(key)
  const me = await forgeApi(h, 'GET', '/user', { cwd })
  if (!me?.uuid) throw new GitError(say('could not tell who is signed in to {host}', { host: h.host }))
  bbMe.set(key, me)
  return me
}
/** A Bitbucket "next" link as a path for forgeApi (it is a full URL on api.bitbucket.org/2.0). */
const bbNext = (u) => {
  try {
    const x = new URL(u)
    return x.pathname.replace(/^\/2\.0(?=\/)/, '') + x.search
  } catch {
    return null
  }
}
/** Every value of a Bitbucket list, following "next" up to `pages` pages; rejects when the first page fails. */
async function bbValues(h, url, pages = 5, opts = {}) {
  let r = await forgeApi(h, 'GET', url, opts)
  if (!Array.isArray(r?.values)) throw new GitError(say('{host} answered without a list', { host: h.host }))
  const out = [...r.values]
  for (let i = 1; i < pages && r.next; i++) {
    const next = bbNext(r.next)
    if (!next) break
    r = await forgeApi(h, 'GET', next, opts).catch(() => null)
    if (!Array.isArray(r?.values)) break
    out.push(...r.values)
  }
  return out
}

/** The approvals and change requests of a pull request, from its reviewers and participants. */
function bbVotes(pr, me) {
  const state = new Map()
  for (const r of pr.reviewers || []) if (r?.uuid) state.set(r.uuid, { name: bbWho(r), state: 'pending' })
  for (const p of Array.isArray(pr.participants) ? pr.participants : []) {
    const st = p.approved || p.state === 'approved' ? 'approved' : p.state === 'changes_requested' ? 'changes' : p.role === 'REVIEWER' ? 'pending' : null
    if (st && p.user?.uuid) state.set(p.user.uuid, { name: bbWho(p.user), state: st })
  }
  const approved = [...state.values()].filter((x) => x.state === 'approved').length
  return { people: state, approved, myApproved: !!me && state.get(me.uuid)?.state === 'approved' }
}

/** The item the pull request tab shows for one Bitbucket pull request. */
const bitbucketItem = (h, via, me) => (p) => {
  const v = bbVotes(p, me)
  return {
    state: bbState(p.state),
    mergedAt: p.state === 'MERGED' ? Date.parse(p.updated_on) / 1000 : null,
    provider: 'bitbucket',
    host: h.host,
    protocol: h.protocol,
    via,
    me: me ? bbWho(me) : '',
    url: p.links?.html?.href || '',
    number: p.id,
    title: p.title || '',
    repo: p.destination?.repository?.full_name || '',
    author: bbWho(p.author),
    source: p.source?.branch?.name,
    target: p.destination?.branch?.name,
    updated: Date.parse(p.updated_on) / 1000,
    created: Date.parse(p.created_on) / 1000 || 0,
    draft: !!p.draft,
    labels: [],
    comments: p.comment_count ?? null,
    noReviewer: Array.isArray(p.reviewers) ? !p.reviewers.length : undefined,
    myApproved: v.myApproved,
    approvedCount: v.approved,
    approvalsRequired: null
  }
}

/**
 * Bitbucket has no search across repositories: the open pull requests of this repository and of the
 * other Bitbucket repositories open in Orca (review / mine from their reviewers and author), plus
 * every open one I opened anywhere. The All tab adds this repository's merged ones.
 */
async function bitbucketInbox(h, where, via, { page = 1, mergedOnly = false, merged: merged_ = mergedOnly, others = [] } = {}) {
  // a token without the account scope cannot say who it is: the repositories' lists still come, only
  // "mine" and "to review" (which need it) stay empty
  let meErr = null
  const me = await bitbucketUser(h).catch((e) => ((meErr = e), null))
  const here = where?.kind === 'bitbucket' && where.host === h.host && BB_REPO.test(where.path) ? where.path : null
  const repos = [...new Set([here, ...others.filter((o) => o.kind === 'bitbucket' && o.host === h.host && BB_REPO.test(o.path)).map((o) => o.path)].filter(Boolean))].slice(0, 30)
  const list = (url) => bbValues(h, url, /[?&]state=OPEN/.test(url) ? 4 : 1)
  // a list is tried again only when the network failed or Bitbucket had a hiccup (5xx): a refusal
  // (401, 403, 404) or its rate limit (429) would only say the same again. A list that still fails
  // keeps its error, so the page can say what happened instead of "it did not answer".
  const failed = []
  const soft = (url, what) =>
    list(url)
      .catch((e) => (e.status && e.status < 500 ? Promise.reject(e) : sleep(+process.env.GITX_BB_RETRY || 800).then(() => list(url))))
      .catch((e) => (failed.push({ what, e }), null))
  const openUrl = (r) => `/repositories/${r}/pullrequests?state=OPEN&pagelen=50&${BB_FIELDS}`
  const mergedUrl = (r) => `/repositories/${r}/pullrequests?state=MERGED&sort=-updated_on&pagelen=${MERGED_PAGE}&page=${page}&${BB_FIELDS}`
  let answered = false // a repository's list came this time (not its last one)
  const [repoLists, mine, dHere] = await Promise.all([
    pool(repos, 4, async (r) => {
      const url = mergedOnly ? mergedUrl(r) : openUrl(r)
      const got = await soft(url, r)
      if (got) return (answered = true), remember(lastProjectLists, `${h.host}|${url}`, got, 300)
      // it failed this time: its last list, so the count does not drop meanwhile
      return lastProjectLists.get(`${h.host}|${url}`) || null
    }),
    // every open one I opened anywhere; when Bitbucket refuses it, the repositories' lists still say which are mine
    mergedOnly ? [] : me ? soft(`/pullrequests/${encodeURIComponent(me.uuid)}?state=OPEN&pagelen=50&${BB_FIELDS}`, 'mine') : null,
    here && merged_ && !mergedOnly ? soft(mergedUrl(here), here) : []
  ])
  const repoFails = failed.filter((f) => f.what !== 'mine')
  // the login can see who it is but not pull requests (an OAuth token from Git Credential Manager
  // without the pull request scope, say): not signed in for this, so the page offers to replace it
  const denied = failed.find((f) => f.e.status === 401 || f.e.status === 403)
  if (denied && !answered && (mergedOnly || mine === null))
    throw Object.assign(new GitError(say('The saved Git login for {host} cannot read pull requests (HTTP {status}). Replace it with a Bitbucket API token that may read repositories and pull requests.', { host: h.host, status: denied.e.status })), { data: { kind: 'git-login-denied', status: denied.e.status } })
  if (repos.length ? repoLists.every((l) => l === null) && (mergedOnly || mine === null) : !mergedOnly && mine === null) {
    const f = repoFails[0] || failed[0] || (meErr && { e: meErr })
    if (f?.e.data?.kind === 'git-login-denied' && !repos.length) throw f.e
    throw new GitError(say('could not list pull requests on {host}: {error}', { host: h.host, error: f ? String(f.e.message).replace(new RegExp(`^${h.host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: `), '') : say('no answer') }))
  }
  // some lists failed while others came: shown, with what failed and why
  const warnings = repoFails.map((f) => `${f.what}: ${String(f.e.message).replace(`${h.host}: `, '')}${lastProjectLists.has(`${h.host}|${mergedOnly ? mergedUrl(f.what) : openUrl(f.what)}`) ? ' (showing the last list)' : ''}`)
  const fromRepos = [...repoLists.filter(Boolean).flat(), ...(dHere || [])]
  const all = [...fromRepos, ...(mine || [])]
  const more = (mergedOnly ? repoLists : [dHere || []]).some((l) => l?.length >= MERGED_PAGE)
  const lists = [
    [fromRepos, 'repo'],
    [me ? all.filter((p) => p.author?.uuid === me.uuid) : [], 'mine'],
    [me ? all.filter((p) => (p.reviewers || []).some((r) => r?.uuid === me.uuid)) : [], 'review']
  ]
  return Object.assign(withMore(more, collect(lists, bitbucketItem(h, via, me))), { warnings })
}

/** One Bitbucket pull request in full, in the shape of reviewDetail. */
async function bitbucketDetail(w, it) {
  const t = (s) => (s ? Date.parse(s) / 1000 : 0)
  let meErr = null
  const base = bbPr(w.path, w.number)
  const values = (p, pages = 1) => bbValues(w, p, pages).catch(() => [])
  const [pr, comments, commits, stat, statuses, me] = await Promise.all([
    forgeApi(w, 'GET', base),
    bbValues(w, `${base}/comments?pagelen=100`, 10).catch(() => null),
    values(`${base}/commits?pagelen=100`, 5),
    values(`${base}/diffstat?pagelen=500`),
    values(`${base}/statuses?pagelen=100`),
    bitbucketUser(w).catch((e) => ((meErr = e), null))
  ])
  if (!pr) throw new GitError(say('could not read the pull request'))
  const v = bbVotes(pr, me)
  const sum = (k) => stat.reduce((n, f) => n + (f[k] || 0), 0)
  const ci = rollup(statuses.map((x) => x.state))
  const open = pr.state === 'OPEN'
  return {
    provider: 'bitbucket',
    title: pr.title || '',
    body: pr.description ?? pr.summary?.raw ?? '',
    state: bbState(pr.state),
    draft: !!pr.draft,
    author: bbWho(pr.author),
    created: t(pr.created_on),
    source: pr.source?.branch?.name || '',
    target: pr.destination?.branch?.name || '',
    headSha: pr.source?.commit?.hash || '',
    url: pr.links?.html?.href || it.url,
    labels: [],
    assignees: [],
    reviewers: [...v.people.values()],
    approvals: { given: v.approved, required: null },
    stats: { files: stat.length || null, add: stat.length ? sum('lines_added') : null, del: stat.length ? sum('lines_removed') : null },
    mergeable: open && ci === 'running' ? 'ci_still_running' : null,
    me: me ? bbWho(me) : it.me || '',
    myApproved: v.myApproved,
    // Approve shows unless it is my own (Bitbucket does not let the author approve). When /user does not
    // answer (a token without the account scope), it still shows: Bitbucket says no itself if it is mine
    canApprove: !me || pr.author?.uuid !== me.uuid,
    approveBlock: me && pr.author?.uuid === me.uuid ? 'own' : null,
    approveError: !me && meErr ? meErr.message : null,
    canUnapprove: true,
    // Bitbucket tells what else blocks a merge (its merge checks) only when asked to merge; while its
    // pipeline runs the merge queue waits for it (Bitbucket has no merge-when-it-passes in its API)
    merge: { ready: open && !pr.draft && ci !== 'running', canAuto: false, autoSet: false, reason: !open ? say('It is not open') : pr.draft ? say('Mark it as ready first: it is a draft') : ci === 'running' ? say('The pipeline is still running') : null, ci, squash: false, removeSource: !!pr.close_source_branch },
    commentsUnavailable: !Array.isArray(comments),
    comments: (comments || [])
      .filter((c) => !c.deleted && String(c.content?.raw || '').trim())
      .map((c) => ({ author: bbWho(c.user), body: c.content.raw, at: t(c.created_on), file: c.inline?.path || null, line: c.inline?.to ?? c.inline?.from ?? null }))
      .sort((a, b) => a.at - b.at),
    commits: commits.map((c) => ({ sha: c.hash, subject: String(c.message || '').split('\n')[0], author: bbWho(c.author?.user) || String(c.author?.raw || '').replace(/\s*<[^>]*>$/, ''), at: t(c.date) }))
  }
}

/** Approve, take back, request changes or comment on a Bitbucket pull request. */
async function bitbucketAct(w, action, text) {
  const base = bbPr(w.path, w.number)
  if (text) await forgeApi(w, 'POST', `${base}/comments`, { body: { content: { raw: text } } })
  if (action === 'approve') await forgeApi(w, 'POST', `${base}/approve`)
  else if (action === 'unapprove') await forgeApi(w, 'DELETE', `${base}/approve`)
  else if (action === 'changes') {
    // an earlier approval goes first ("not approved yet" is fine)
    await forgeApi(w, 'DELETE', `${base}/approve`).catch(() => null)
    await forgeApi(w, 'POST', `${base}/request-changes`)
  }
  return { ok: true }
}

/** Merge a Bitbucket pull request: a merge commit or squash, closing the source branch when asked. */
async function bitbucketMerge(w, it) {
  const o = it.options || {}
  const base = bbPr(w.path, w.number)
  const before = await forgeApi(w, 'GET', base).catch(() => null)
  if (before?.state === 'MERGED') return { ok: true, state: 'merged' }
  if (before && before.state !== 'OPEN') throw new GitError(itIsState(bbState(before.state)))
  // the strategies the target branch allows (a repository can allow only squash or fast-forward, say)
  const target = before?.destination?.branch?.name
  const br = target ? await forgeApi(w, 'GET', `/repositories/${w.path}/refs/branches/${encodeURIComponent(target)}`).catch(() => null) : null
  const allowed = Array.isArray(br?.merge_strategies) && br.merge_strategies.length ? br.merge_strategies : null
  const want = o.squash ? ['squash', 'squash_fast_forward'] : ['merge_commit']
  const strategy = allowed ? want.find((s) => allowed.includes(s)) : want[0]
  if (o.squash && !strategy) throw new GitError(say('{branch} does not allow a squash merge on Bitbucket (it allows {strategies})', { branch: target, strategies: allowed.join(', ') }))
  // "type" is required by Bitbucket's schema; with no strategy the branch's own default is used
  const body = { type: 'pullrequest_merge_parameters', ...(strategy ? { merge_strategy: strategy } : {}), ...(o.removeSource !== undefined ? { close_source_branch: !!o.removeSource } : {}) }
  let r = await forgeApi(w, 'POST', `${base}/merge`, { body })
  // a long merge (over about 30 s) goes on in the background (HTTP 202) with a task to follow: it
  // answers until the merge is done, or with why it failed (a conflict, a branch that moved)
  const task = r?.state !== 'MERGED' && /\/merge\/task-status\//.test(r?.links?.self?.href || '') ? bbNext(r.links.self.href) : null
  const poll = +process.env.GITX_QUEUE_POLL || 2000
  for (let i = 0; task && i < 90 && r?.state !== 'MERGED'; i++) {
    await sleep(poll)
    const s = await forgeApi(w, 'GET', task)
    if (s?.task_status === 'SUCCESS') r = s.merge_result || { state: 'MERGED' }
  }
  for (let i = 0; r?.state !== 'MERGED' && i < 6; i++) {
    await sleep(poll)
    r = (await forgeApi(w, 'GET', base).catch(() => null)) || r
  }
  if (r?.state !== 'MERGED') throw new GitError(say('Bitbucket has not merged it yet: look on its page'))
  return { ok: true, state: 'merged' }
}

// ---- Bitbucket Pipelines ----
// A pipeline and a step are known by uuid ({…}); a step is passed as "<pipeline uuid>~<step uuid>".
const BB_ID = /^\{[0-9a-f-]{8,64}\}$/i
const bbPipeId = (v) => {
  if (!BB_ID.test(String(v))) throw new GitError(say('bad pipeline id'))
  return String(v)
}
const bbStepId = (v) => {
  const [p, st] = String(v).split('~')
  if (!BB_ID.test(p || '') || !BB_ID.test(st || '')) throw new GitError(say('bad step id'))
  return { p, st }
}
/** A pipeline's or a step's state in the words the Pipelines tab uses. */
function bbPipeState(x) {
  const name = x?.name
  if (name === 'PENDING') return 'pending'
  if (name === 'IN_PROGRESS') return /HALTED|PAUSED/.test(x.stage?.name || '') ? 'manual' : 'running'
  if (name === 'COMPLETED' || x?.result) {
    const r = x.result?.name
    return r === 'SUCCESSFUL' ? 'passed' : r === 'FAILED' || r === 'ERROR' ? 'failed' : r === 'STOPPED' || r === 'EXPIRED' ? 'canceled' : r === 'NOT_RUN' ? 'skipped' : 'unknown'
  }
  if (name === 'PAUSED' || name === 'HALTED') return 'manual'
  return name ? String(name).toLowerCase() : 'unknown'
}
const BB_TRIGGER = { PUSH: 'push', MANUAL: 'web', SCHEDULE: 'schedule' }
const bbPipeUrl = (w, n) => `${w.web}/pipelines/results/${n}`
const bbCommitTitles = new Map()
function bbCommitTitle(w, sha, repo) {
  if (!sha) return Promise.resolve('')
  const key = `${w.host}|${w.path}|${sha}`
  if (bbCommitTitles.has(key)) return bbCommitTitles.get(key)
  const pr = forgeApi(w, 'GET', `/repositories/${w.path}/commit/${sha}`, { cwd: repo }).then(
    (c) => String(c?.message || c?.summary?.raw || '').split('\n')[0],
    () => (bbCommitTitles.delete(key), '') // a failure is not remembered
  )
  remember(bbCommitTitles, key, pr, 3000)
  return pr
}
const bbStepsCache = new Map() // finished pipelines' steps (they never change)
async function bbPipelineSteps(w, repo, uuid) {
  const key = `${w.host}|${w.path}|${uuid}`
  if (bbStepsCache.has(key)) return bbStepsCache.get(key)
  const r = await forgeApi(w, 'GET', `/repositories/${w.path}/pipelines/${encodeURIComponent(uuid)}/steps/?pagelen=100`, { cwd: repo })
  return Array.isArray(r?.values) ? r.values : []
}

/** The Pipelines tab on Bitbucket: recent pipelines (all branches, one branch, or one commit). */
async function bitbucketPipelines(w, repo, { b, sha, n, details }) {
  const q = ['sort=-created_on', `pagelen=${Math.min(100, n)}`, sha ? `target.commit.hash=${encodeURIComponent(sha)}` : b ? `target.branch=${encodeURIComponent(b)}` : ''].filter(Boolean).join('&')
  const r = await forgeApi(w, 'GET', `/repositories/${w.path}/pipelines/?${q}`, { cwd: repo })
  const list = Array.isArray(r?.values) ? r.values : []
  // the steps (the dots) and the commit's message, for the newest runs: a finished run never changes
  const extra = new Map()
  if (details)
    await pool(list.slice(0, 25), 6, async (x) => {
      const [steps, title] = await Promise.all([bbPipelineSteps(w, repo, x.uuid).catch(() => null), bbCommitTitle(w, x.target?.commit?.hash, repo)])
      if (steps && x.state?.name === 'COMPLETED') remember(bbStepsCache, `${w.host}|${w.path}|${x.uuid}`, steps, 2000)
      extra.set(x.uuid, { steps, title })
    })
  return {
    kind: 'bitbucket',
    host: w.host,
    branch: b,
    web: `${w.web}/pipelines`,
    // Bitbucket runs a pipeline again as a whole, not one step or only the failed ones
    caps: { retryJob: false, retryFailed: false },
    items: list.map((x) => bbPipeItem(w, x, extra.get(x.uuid)))
  }
}
/** One Bitbucket pipeline as a row of the list; `e`: its steps and commit title, when read. */
function bbPipeItem(w, x, e) {
  const t = x.target || {}
  const pr = t.type === 'pipeline_pullrequest_target'
  return {
    id: x.uuid,
    name: `#${x.build_number}`,
    // a pipeline run by hand from the custom ones has a name; the others are named by the branch (shown already)
    title: t.selector?.type === 'custom' && t.selector.pattern ? `custom: ${t.selector.pattern}` : '',
    commitTitle: e?.title || '',
    state: bbPipeState(x.state),
    branch: pr ? t.source || '' : t.ref_name || '',
    tag: t.ref_type === 'tag',
    pr: pr ? t.pullrequest?.id || null : null,
    sha: t.commit?.hash || '',
    event: pr ? 'pull_request' : BB_TRIGGER[x.trigger?.name] || String(x.trigger?.name || '').toLowerCase(),
    by: bbWho(x.creator),
    byName: x.creator?.display_name || '',
    at: Date.parse(x.created_on) / 1000,
    finished: x.completed_on ? Date.parse(x.completed_on) / 1000 : null,
    duration: x.state?.name === 'COMPLETED' ? (x.duration_in_seconds ?? secs(x.created_on, x.completed_on)) : null,
    url: bbPipeUrl(w, x.build_number),
    ...(e?.steps ? { stages: e.steps.map((st) => ({ name: st.name || 'Step', state: bbPipeState(st.state), jobs: 1 })) } : {})
  }
}

/** The steps of one pipeline (Bitbucket's jobs), in order. */
async function bitbucketSteps(w, repo, id) {
  const uuid = bbPipeId(id)
  const [x, steps] = await Promise.all([forgeApi(w, 'GET', `/repositories/${w.path}/pipelines/${encodeURIComponent(uuid)}`, { cwd: repo }), bbPipelineSteps(w, repo, uuid)])
  return steps.map((st) => ({
    id: `${uuid}~${st.uuid}`,
    name: st.name || 'Step',
    stage: st.stage?.name || 'Steps',
    state: bbPipeState(st.state),
    duration: st.duration_in_seconds ?? secs(st.started_on, st.completed_on),
    url: `${bbPipeUrl(w, x?.build_number)}/steps/${st.uuid}`
  }))
}

/** The log of one step (last 400 KB). */
async function bitbucketStepLog(w, repo, id) {
  const { p, st } = bbStepId(id)
  const stepPath = `/repositories/${w.path}/pipelines/${encodeURIComponent(p)}/steps/${encodeURIComponent(st)}`
  const text = await forgeApi(w, 'GET', `${stepPath}/log`, { raw: true, accept: 'application/octet-stream', cwd: repo }).catch(async (e) => {
    if (e.status !== 404) throw e
    // 404: no log yet (the step has not started), or Bitbucket no longer gives it (a step that ran)
    const step = await forgeApi(w, 'GET', stepPath, { cwd: repo }).catch(() => null)
    if (!step?.started_on) return ''
    throw new GitError(say('Bitbucket did not give this step\'s log ({error}). Open the step on Bitbucket to see it.', { error: e.message.replace(/^.*?: /, '') }))
  })
  const clean = String(text || '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\r(?!\n)/g, '\n')
  const max = 400_000
  return { log: clean.length > max ? clean.slice(-max) : clean, truncated: clean.length > max }
}

/** Run a pipeline again (same commit, same pipeline definition), or stop it. */
async function bitbucketPipelineAct(w, repo, id, action) {
  const uuid = bbPipeId(id)
  const P = `/repositories/${w.path}/pipelines/`
  if (action === 'cancel') {
    await forgeApi(w, 'POST', `${P}${encodeURIComponent(uuid)}/stopPipeline`, { cwd: repo })
    shortMemo.clear()
    return { ok: true }
  }
  if (action === 'retryJob' || action === 'retryFailed') throw new GitError(say('Bitbucket runs a pipeline again as a whole: use Retry all'))
  if (action !== 'retry') throw new GitError(say('unknown pipeline action'))
  const x = await forgeApi(w, 'GET', `${P}${encodeURIComponent(uuid)}`, { cwd: repo })
  const t = x?.target || {}
  const commit = t.commit?.hash ? { type: 'commit', hash: t.commit.hash } : undefined
  // named only as Bitbucket's own examples do (a custom pipeline, a pull request's): the others (default, branches,
  // tags) Bitbucket picks again from the same commit, and "default" with no pattern is not a selector it documents
  const selector = /^(custom|pull-requests)$/.test(t.selector?.type || '') && t.selector.pattern ? { type: t.selector.type, pattern: t.selector.pattern } : undefined
  const target =
    t.type === 'pipeline_pullrequest_target'
      ? { type: 'pipeline_pullrequest_target', source: t.source, destination: t.destination, ...(t.destination_commit?.hash ? { destination_commit: { hash: t.destination_commit.hash } } : {}), ...(commit ? { commit } : {}), ...(t.pullrequest?.id ? { pullrequest: { id: String(t.pullrequest.id) } } : {}), ...(selector ? { selector } : {}) }
      : t.type === 'pipeline_commit_target'
        ? { type: 'pipeline_commit_target', ...(commit ? { commit } : {}), ...(selector ? { selector } : {}) }
        : { type: 'pipeline_ref_target', ref_type: t.ref_type || 'branch', ref_name: t.ref_name, ...(commit ? { commit } : {}), ...(selector ? { selector } : {}) }
  if (target.type === 'pipeline_ref_target' && !target.ref_name) throw new GitError(say('Bitbucket did not say which branch this pipeline ran on'))
  const r = await forgeApi(w, 'POST', P, { cwd: repo, body: { target } })
  shortMemo.clear()
  return { ok: true, id: r?.uuid || null }
}

/** The CI state of a commit on Bitbucket (Bitbucket Pipelines and other builds report there); undefined when it does not answer. */
async function bitbucketCommitCi(w, sha, cwd) {
  const r = await forgeApi(w, 'GET', `/repositories/${w.path}/commit/${sha}/statuses?pagelen=100`, { cwd }).catch(() => null)
  return r ? rollup((r.values || []).map((s) => s.state)) : undefined
}

/** Folders under each scan root (two levels deep) that hold a .git: repositories Orca does not list. */
function scanForRepos(roots) {
  const found = []
  const skip = /^(node_modules|\.git|\.hg|vendor|dist|build|target|\.venv|venv|\.cache)$/i
  const walk = (dir, depth) => {
    if (found.length >= 200) return
    let names
    try {
      names = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    if (names.some((n) => n.name === '.git')) return found.push(dir) // a repo: its own sub-folders are its business
    if (depth >= 2) return
    for (const n of names) if (n.isDirectory() && !skip.test(n.name) && !n.name.startsWith('.')) walk(path.join(dir, n.name), depth + 1)
  }
  for (const r of roots) if (r && existsSync(r)) walk(path.resolve(r), 0)
  return found
}

/**
 * What a folder is: a repository itself, or a plain folder with repositories inside (up to two levels
 * deep). Asked whenever the focus moves, so the answer is kept for a minute.
 */
const insideCache = new Map()
const insideTurn = new Map() // folder → its newest look: an older one that ends later is not kept
/** 'dir' (a folder, or a link to one), 'other' (a file, a link to one or a broken link) or null (nothing there). */
async function pathKind(p) {
  const kind = await fsx.kind(p) // a server that cannot be reached is an error, not "nothing there"
  if (kind !== 'link') return kind && (kind === 'dir' ? 'dir' : 'other')
  return (await fsx.kind(await fsx.realpath(p)).catch(() => null)) === 'dir' ? 'dir' : 'other'
}

async function reposInside(dir, { fresh = false } = {}) {
  const p = hpath().resolve(String(dir || '')) // a server's path by that server's rules
  const hit = !fresh && insideCache.get(hostKey(p))
  if (hit && Date.now() - hit.at < 60_000) return hit.value
  const turn = {}
  remember(insideTurn, hostKey(p), turn, 50)
  let value
  try {
    const { toplevel: top } = await paths(p, { scan: true, fresh })
    const at = currentHost() ? toLocator : (x) => x // on a server, answered by locator (the host is part of a folder's identity)
    value = { path: at(p), isDir: true, isRepo: !!top, toplevel: top ? at(top) : null, children: [] }
  } catch (error) {
    if (insideTurn.get(hostKey(p)) === turn) insideCache.delete(hostKey(p)) // what was found before may no longer hold
    // the server did not answer: an error, never a second connection to look for repositories
    if (currentHost() && (error instanceof HostError || /timed out/.test(error.message))) throw error
    // nor does Git refusing a folder there (its owner, a broken config or worktree link) make it a plain one: a repository inside would be taken for it
    if (currentHost() && !/not a git repository \(or any|must be run in a work tree/i.test(error.message) && (await pathKind(p)) === 'dir') throw error
    const P = hpath()
    // looked for where the folder is: on a server, by that server (answered by locator), never on this computer
    const host = currentHost()
    // on a server as here: .git up to two folders down, no repository inside another, at most 200
    const outer = (list) => list.filter((c) => !list.some((o) => o !== c && c.startsWith(o + '/')))
    const there = host ? await findRepos([p], 3) : []
    if (there.includes(p)) throw error // it has a .git of its own that Git cannot use: a damaged repository
    const found = host ? outer(there).slice(0, 200) : existsSync(p) ? scanForRepos([p]).filter((c) => path.resolve(c) !== p) : []
    const kind = await pathKind(p) // before the branches: a server lost during them still gives the list
    await testHooks.insideBetween?.()
    // a server answers the branches in one command; here each repository is asked. No branch is no reason to fail
    const branches = host ? await branchesOf(found) : await pool(found, 4, (c) => gitOnce(c, ['branch', '--show-current'], { timeout: 8000 }).then((o) => o.trim(), () => ''))
    const children = found.map((c, i) => ({ path: host ? toLocator(c) : c, name: P.relative(p, c).replace(/\\/g, '/'), branch: branches[i] }))
    // taken: something that is not a folder is there, so git init cannot make one
    // by locator on a server, like its repositories: the folder's remembered choice is per host
    // plain: Git said only that this is no repository, the folder is there and has no .git of its own.
    // Any other failure (its owner, no permission, a timeout, no git, a damaged .git, a folder gone) is not plain
    const plain = kind === 'dir' && /not a git repository \(or any/i.test(error.message) && (host || !existsSync(path.join(p, '.git')))
    value = { path: host ? toLocator(p) : p, isDir: kind === 'dir', taken: kind === 'other', isRepo: false, plain, toplevel: null, children: children.sort((a, b) => a.name.localeCompare(b.name)) }
  }
  if (insideTurn.get(hostKey(p)) === turn) remember(insideCache, hostKey(p), { at: Date.now(), value }, 50)
  return value
}

// A multi-repo task is focused by its anchor worktree. Its companions need not
// be registered projects. Never infer membership from siblings or sourcePath.
async function taskFolderFor(anchor) {
  try {
    if (/^[\\/]{2}wsl(\$|\.localhost)[\\/]/i.test(anchor)) return null // WSL: Orca names its paths in Linux form
    if (!statSync(path.join(anchor, '.git')).isFile()) return null
    const r = await runProc(ORCA_BIN, ['worktree', 'show', '--worktree', `path:${anchor}`, '--json'], { timeout: 3000 })
    const task = JSON.parse(r.stdout).result.worktree
    const root = task.taskFolderRoot
    if (!root || !path.isAbsolute(root) || path.relative(anchor, task.path) || !Array.isArray(task.taskFolderMembers)) return null
    const children = []
    for (const { kind, checkoutPath: p, branch } of task.taskFolderMembers) {
      if (kind !== 'git' || !p || !path.isAbsolute(p)) continue
      const name = path.relative(root, p)
      if (!name || name === '..' || name.startsWith('..' + path.sep) || path.isAbsolute(name)) continue
      if (children.some((c) => !path.relative(c.path, p))) continue
      children.push({ name: name.split(path.sep).join('/'), path: path.relative(anchor, p) ? p : anchor, branch })
    }
    if (children.length > 1 && children.some((c) => c.path === anchor)) return { path: root, children, task: true }
  } catch {} // older CLI, ambiguous workspace or missing metadata: keep the focused repository
  return null
}

/** Run fn over items, at most n at a time (many repos must not start many git processes at once). */
async function pool(items, n, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++
      out[k] = await fn(items[k], k)
    }
  }))
  return out
}

/**
 * Orca's Project Groups (the sidebar's ORA, Journal, …): which group each registered repo is in comes
 * from `orca repo list`; the groups' names and order are read, read-only, from Orca's own profile
 * state. Either may be missing (another Orca version, no CLI): then repos are simply not grouped.
 */
let groupsCache = null
async function orcaGroups() {
  const value = { byPath: new Map(), groups: new Map() }
  // tests: groups from a file, and never the person's own Orca data (checked before the cache)
  if (process.env.GITX_GROUPS_JSON || process.env.GITX_NO_BROWSER) {
    try {
      const t = JSON.parse(readFileSync(process.env.GITX_GROUPS_JSON, 'utf8'))
      for (const [p, id, order] of t.repos) value.byPath.set(path.resolve(p).toLowerCase(), { id, order })
      for (const g of t.groups) value.groups.set(g.id, g)
    } catch {}
    return value // not cached: a test may write or change its groups file at any time
  }
  if (groupsCache && Date.now() - groupsCache.at < 60_000) return groupsCache.value
  try {
    const r = await runProc(ORCA_BIN, ['repo', 'list', '--json'], { timeout: 15_000 })
    for (const repo of JSON.parse(r.stdout)?.result?.repos || [])
      if (repo.path && repo.projectGroupId) value.byPath.set(path.resolve(repo.path).toLowerCase(), { id: repo.projectGroupId, order: repo.projectGroupOrder ?? 0 })
  } catch {}
  if (value.byPath.size) {
    try {
      const { DatabaseSync } = await import('node:sqlite')
      // Orca does not pass APPDATA to plugin workers: the usual places, from the home folder
      const bases = [process.env.APPDATA, path.join(os.homedir(), 'AppData', 'Roaming'), path.join(os.homedir(), 'Library', 'Application Support'), process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')].filter(Boolean)
      const roots = [...new Set(bases.flatMap((b) => [path.join(b, 'orca'), path.join(b, 'Orca')]))] // Windows, macOS, Linux; either spelling
      for (const root of roots) {
        const dir = path.join(root, 'profiles')
        if (!existsSync(dir)) continue
        for (const prof of readdirSync(dir)) {
          const file = path.join(dir, prof, 'profile-state.db')
          if (!existsSync(file)) continue
          const db = new DatabaseSync(file, { readOnly: true })
          try {
            const row = db.prepare("select payload from profile_state_documents where domain = 'projectGroups'").get()
            for (const g of JSON.parse(row?.payload || '[]')) if (g?.id && !value.groups.has(g.id)) value.groups.set(g.id, { id: g.id, name: String(g.name || ''), order: g.tabOrder ?? 0 })
          } finally {
            db.close()
          }
        }
      }
    } catch (e) {
      value.error = String(e.message || e).slice(0, 300)
    }
  }
  groupsCache = { at: Date.now(), value }
  return value
}

// ---------- tags on several repositories at once (Repo Overview) ----------
const TAG_PATTERN = /^(?!-)[\w.*/-]{1,80}$/
/** The tag naming patterns these repositories use (v*, dev_v*, uat_v*…), most used first. */
async function tagPatterns(repos) {
  const count = new Map()
  await pool(repos, 4, async (r) => {
    const out = await inRepo(r, (p) => gitOnce(p, ['tag', '--list', '--sort=-creatordate'], { timeout: 15_000 })).catch(() => '')
    const seen = new Set()
    for (const t of out.split('\n').slice(0, 300)) {
      if (t.length > 200) continue // a pattern is at most 80 characters; a longer name would only cost time below
      const m = t.trim().match(/^(.*?)\d+(?:\.\d+)*(.*)$/)
      if (!m || m[2]) continue // only names that end in a version
      const p = m[1] + '*'
      if (!seen.has(p)) seen.add(p), count.set(p, (count.get(p) || 0) + 1)
    }
  })
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([pattern, repos]) => ({ pattern, repos }))
}
/** The next version after a tag: its last number goes up by one (dev_v1.4.2 → dev_v1.4.3). */
function nextTag(latest, pattern) {
  if (!latest) return pattern.includes('*') ? pattern.replace('*', '1.0.0') : ''
  const m = latest.length <= 200 && latest.match(/^(.*?)(\d+)(\D*)$/)
  return m ? `${m[1]}${+m[2] + 1}${m[3]}` : ''
}
/**
 * For each repository: the newest tag matching the pattern, the commit the new tag would go on (the
 * branch as the remote has it, the checked-out commit, or the newest tag of another pattern), and
 * whether that commit already carries a tag of this pattern (nothing to do then).
 */
// "the branch as pushed": fetched from origin first, so the tag goes on what origin has now (kept a
// minute per repo and branch, so changing the pattern or a row does not fetch again)
const tagFetched = new Map()
async function fetchBranch(repo, branch) {
  const key = `${repo}|${branch}`
  const hit = tagFetched.get(key)
  if (hit && Date.now() - hit.at < 60_000) return hit.p
  const p = (async () => {
    const remote = await defaultRemote(repo).catch(() => null)
    if (!remote) return null
    // one fetch: the branch as origin has it, and origin's tags (never overwriting a local one)
    await git(repo, ['fetch', '--no-tags', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`, 'refs/tags/*:refs/tags/*'], { timeout: 45_000 })
    return null
  })().catch((e) => String(e.message || e).split('\n')[0])
  remember(tagFetched, key, { at: Date.now(), p }, 200)
  return p
}

async function tagPlan({ repos = [], pattern, base = {}, branches = {}, fetch = false } = {}) {
  if (!TAG_PATTERN.test(String(pattern || ''))) throw new GitError(say('Pick a tag pattern like v* or dev_v*'))
  // branches: { repo: branch } picks a branch per repository (the tag window's per-row choice)
  for (const b of Object.values(branches)) req(b, 'branch')
  if (base.kind === 'tag' && !TAG_PATTERN.test(String(base.pattern || ''))) throw new GitError(say('Pick the pattern of the tag to start from'))
  if (base.kind === 'branch') req(base.name, 'branch')
  // each repository where it is (a locator: on its server); the row names it as the panel does
  const rows = await pool(repos.slice(0, 100), 4, (named) => inRepo(named, async (repo) => {
    const g = (args) => gitOnce(repo, args, { timeout: 15_000 }).then((o) => o.trim(), () => '')
    const row = { repo: named, name: hpath().basename(repo) }
    const base_ = branches[named] ? { kind: 'branch', name: branches[named] } : base
    try {
      const tags = (await g(['tag', '--list', pattern, '--sort=-v:refname'])).split('\n').filter(Boolean)
      row.latest = tags[0] || null
      row.latestHash = row.latest ? (await g(['rev-list', '-n1', `refs/tags/${row.latest}`])).slice(0, 40) : null
      // where the new tag goes
      if (base_.kind === 'branch' && fetch) {
        const err = await fetchBranch(repo, base_.name)
        if (err) row.fetchError = err // the branch as last fetched is used; the row says so
        // origin's tags came with that fetch: the newest one again
        const tags2 = (await g(['tag', '--list', pattern, '--sort=-v:refname'])).split('\n').filter(Boolean)
        row.latest = tags2[0] || null
        row.latestHash = row.latest ? (await g(['rev-list', '-n1', `refs/tags/${row.latest}`])).slice(0, 40) : null
      }
      let ref = null // what row.at stands for, in full
      if (base_.kind === 'branch') {
        ref = await branchRef(repo, base_.name, await defaultRemote(repo).catch(() => null))
        if (!ref) throw new GitError(say('no branch {branch}', { branch: base_.name }))
        row.at = ref.replace(/^refs\/(heads|remotes)\//, '')
      } else if (base_.kind === 'tag') {
        row.at = (await g(['tag', '--list', base_.pattern, '--sort=-v:refname'])).split('\n').filter(Boolean)[0] || null
        if (!row.at) throw new GitError(say('no tag like {pattern}', { pattern: base_.pattern }))
        ref = `refs/tags/${row.at}`
      } else (row.at = (await g(['branch', '--show-current'])) || 'HEAD'), (ref = 'HEAD') // the checked-out branch, by name
      row.hash = await g(['rev-list', '-n1', ref])
      if (!row.hash) throw new GitError(say('cannot read {ref}', { ref: row.at }))
      row.subject = await g(['log', '-1', '--format=%s', row.hash])
      // already done: that commit carries a tag of this pattern
      row.already = (await g(['tag', '--points-at', row.hash, '--list', pattern])).split('\n').filter(Boolean)
      row.next = row.already.length ? '' : nextTag(row.latest, pattern)
      row.remote = await defaultRemote(repo).catch(() => null)
    } catch (e) {
      row.error = String(e.message || e).split('\n')[0]
    }
    return row
  }))
  return { rows }
}
/** Create (and push) the tags one repository after another, 4 at a time; each says how it went. */
async function tagApply({ items = [], push = true, message = '' } = {}) {
  return pool(items.slice(0, 100), 4, (item) => inRepo(String(item?.repo || ''), async (repo) => {
    const it = { ...item, repo }
    try {
      const name = req(it.name, 'tag name')
      if (!/^[\w.\/-]{1,120}$/.test(name) || name.includes('..')) throw new GitError(say('{name} is not a valid tag name', { name }))
      const hash = req(it.hash, 'commit')
      if (!/^[0-9a-f]{7,40}$/i.test(hash)) throw new GitError(say('bad commit'))
      const exists = (await gitOnce(it.repo, ['tag', '--list', name], { timeout: 15_000 })).trim()
      if (exists) throw new GitError(say('{name} already exists', { name }))
      await git(it.repo, message ? ['tag', '-a', '-m', String(message), name, hash] : ['tag', name, hash])
      let pushed = false
      if (push) {
        const remote = await defaultRemote(it.repo).catch(() => null)
        if (remote) {
          await git(it.repo, ['push', remote, `refs/tags/${name}`], net)
          pushed = true
        }
      }
      return { repo: item.repo, name, ok: true, pushed }
    } catch (e) {
      return { repo: item.repo, name: it.name, ok: false, error: String(e.message || e).split('\n').slice(-2).join(' ') }
    }
  }))
}

/**
 * Every repository at once: Orca's workspaces (on this computer and on SSH hosts), the repos inside the
 * scanned folders, and, with `servers`, the ones found on the servers. A row's path is a locator when
 * the repo is on a server; its git runs there.
 */
async function reposOverview(workspaces, scan, { servers = true, tags = true } = {}) {
  const rows = new Map()
  // on a server, paths are told apart by case (Linux); on this computer they are not (Windows, macOS)
  const key = (p) => (isLocator(p) ? String(p).replace(/\/+$/, '') : path.resolve(p).toLowerCase())
  const onServer = (w) => (w.host ? { host: w.host, hostLabel: w.hostLabel || w.host } : {})
  for (const w of workspaces) {
    if (!((w.kind === 'worktree' || w.kind === 'folder' || !w.kind) && w.path)) continue
    // a folder that is not a repository: the repositories inside it instead (ABC → A, B, C)
    if (!w.repoName && !isLocator(w.path)) {
      const inside = await reposInside(w.path).catch(() => null)
      if (inside && !inside.isRepo && inside.children.length) {
        for (const c of inside.children) if (!rows.has(key(c.path))) rows.set(key(c.path), { path: c.path, name: path.basename(c.path), workspace: w.name || '', main: true, source: 'folder', folder: path.basename(w.path) })
        continue
      }
      // a plain folder that is no repository and holds none (Orca also lists a bot's home folder as a
      // workspace) has nothing to show. When Git failed there for another reason the row stays, with its error
      if (isPlainFolder(w, inside)) continue
    }
    rows.set(key(w.path), { path: w.path, name: w.repoName || path.posix.basename(String(w.path).replace(/\\/g, '/')), workspace: w.name || '', main: w.main !== false, source: 'orca', ...onServer(w) })
  }
  const roots = String(scan || '').split(/[;\n]/).map((x) => x.trim()).filter(Boolean)
  for (const p of scanForRepos(roots)) if (!rows.has(key(p))) rows.set(key(p), { path: p, name: path.basename(p), workspace: '', main: true, source: 'scan' })
  // the projects found on the servers (Servers… in the repository menu): what is known now, no waiting
  if (servers)
    for (const x of (await serverRepos({ wait: 0 }).catch(() => ({ repos: [] }))).repos)
      if (!rows.has(key(x.path))) rows.set(key(x.path), { path: x.path, name: x.name, workspace: '', main: true, source: 'server', ...onServer(x) })
  const list = [...rows.values()]
  // each row's git runs where the repo is: this computer or its server (the server's shared ssh connection)
  await pool(list, 4, (r) => inRepo(r.path, async (rp) => {
    try {
      const st = await status(rp) // round 9u, part 5, F: files, as the Commit tab counts them (20,000 new files: about 0.05 s more)
      Object.assign(r, {
        toplevel: st.toplevel,
        branch: st.branch,
        detached: !st.branch,
        oid: (st.oid || '').slice(0, 7),
        upstream: st.upstream,
        ahead: st.ahead,
        behind: st.behind,
        changes: st.filesTotal ?? st.files.length,
        conflicts: st.files.filter((f) => f.conflict).length,
        state: st.state || null,
        stashes: st.stashCount || 0
      })
      const where = await repoWhere(rp)
      if (where) Object.assign(r, { remote: where.path, remoteHost: where.host })
      // the newest tag (by when it was made), shown on the row: the page's, not the status bar's
      const t = tags && (await gitOnce(rp, ['for-each-ref', 'refs/tags', '--sort=-creatordate', '--count=1', '--format=%(refname:short)%09%(creatordate:unix)'], { timeout: 8000 }).catch(() => '')).trim()
      if (t) [r.tag, r.tagAt] = [t.split('	')[0], +t.split('	')[1] || null]
    } catch (e) {
      r.error = String(e.message || e).split('\n')[0].slice(0, 200)
    }
  }))
  // one row per folder git knows (two workspaces of the same folder are one repo)
  const seen = new Set()
  const out = list.filter((r) => !r.toplevel || (seen.has(key(r.toplevel)) ? false : seen.add(key(r.toplevel))))
  // the Orca Project Group of each: by its repository (a worktree finds it through its shared .git),
  // or by the registered folder it sits in (A inside the folder project ABC)
  const { byPath, groups } = await orcaGroups()
  // a server's repos are grouped under the server, after Orca's groups
  for (const r of out) if (r.host) r.group = { id: `server:${r.host}`, name: r.hostLabel, server: true, order: 1e8, repoOrder: 0 }
  if (byPath.size) {
    await pool(out.filter((r) => !r.host), 4, async (r) => {
      const common = await commonAbsolute(r.path)
      const main = common ? path.dirname(common.replace(/[\\/]+$/, '')) : r.path
      const cands = [main, r.path].map((p) => path.resolve(p).toLowerCase())
      let hit = cands.map((c) => byPath.get(c)).find(Boolean)
      if (!hit) for (const [p, g] of byPath) if (cands.some((c) => c.startsWith(p + path.sep))) hit = g
      if (hit) r.group = { id: hit.id, name: groups.get(hit.id)?.name || '', order: groups.get(hit.id)?.order ?? 999, repoOrder: hit.order }
    })
  }
  return { repos: out, roots, grouped: byPath.size > 0, servers: out.some((r) => r.host) }
}

/** Where the open repository's main remote lives, or null. */
async function repoWhere(repo) {
  if (!repo) return null
  try {
    const r = await defaultRemote(repo)
    return r ? await remoteWhere(repo, r) : null
  } catch {
    return null
  }
}

/**
 * May I merge into this merge request's target? GitLab: my access level in the project (Developer
 * and up), against who may merge into a protected target; GitHub: push access to the repository.
 * One request or two per project, kept for ten minutes.
 */
const permCache = new Map()
async function canMergeIn(it) {
  const key = `${it.provider}|${it.host}|${it.provider === 'gitlab' ? it.projectId : it.repo}`
  let hit = permCache.get(key)
  if (!hit || Date.now() - hit.at > 10 * 60_000) {
    hit = await once(permAsking, hostKey(key), () => readMergeRights(it, key))
  }
  const v = hit.value
  if (!v) return null
  if (it.provider !== 'gitlab') return v.push
  // a protected target needs its merge level (wildcards like release/* match too); otherwise Developer
  const rx = (n) => new RegExp('^' + n.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
  const rule = (v.protected || []).find((b) => it.target && rx(b.name).test(it.target))
  return v.level >= (rule ? rule.merge : 30)
}
const permAsking = new Map() // project -> the read under way
/** The same read asked twice at the same moment is made once. */
function once(map, key, fn) {
  let p = map.get(key)
  if (!p) {
    p = fn().finally(() => map.delete(key))
    map.set(key, p)
  }
  return p
}
async function readMergeRights(it, key) {
  let hit
  {
    const { w, via } = await itemTarget(it)
    let value = null
    if (w.kind === 'bitbucket') {
      const r = await forgeApi(w, 'GET', `/user/permissions/repositories?q=${encodeURIComponent(`repository.full_name="${w.path}"`)}`).catch(() => null)
      const perm = r?.values?.[0]?.permission
      value = r ? { push: perm === 'write' || perm === 'admin' } : null
    } else if (w.kind === 'github') {
      const repo = await forgeCall(w, via, 'GET', `/repos/${w.path}`).catch(() => null)
      value = repo?.permissions ? { push: !!(repo.permissions.push || repo.permissions.admin || repo.permissions.maintain) } : null
    } else {
      const project = String(it.projectId)
      const [proj, prot] = await Promise.all([gitlabGet(w, via, `projects/${project}`).catch(() => null), gitlabGet(w, via, `projects/${project}/protected_branches?per_page=100`).catch(() => null)])
      const p = proj?.permissions || {}
      const level = Math.max(p.project_access?.access_level || 0, p.group_access?.access_level || 0)
      value = proj ? { level, protected: Array.isArray(prot) ? prot.map((b) => ({ name: b.name, merge: Math.min(...(b.merge_access_levels || []).map((m) => m.access_level ?? 40).filter((x) => x > 0), 99) })) : [] } : null
    }
    hit = { at: Date.now(), value }
    remember(permCache, key, hit, 300)
  }
  return hit
}

/** A status bar tooltip within Orca's 256 characters: whole lines while they fit, then "…and N more". */
function barTip(lines, last) {
  const out = []
  let used = last.length + 1
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k].length > 70 ? lines[k].slice(0, 69) + '…' : lines[k]
    const more = tr('…and {n} more', { n: lines.length - k })
    if (used + l.length + 1 + (k < lines.length - 1 ? more.length + 1 : 0) > 256) {
      out.push(more)
      break
    }
    out.push(l)
    used += l.length + 1
  }
  return [...out, last].join('\n').slice(0, 256)
}

/** Where the repositories open in Orca live (host and project), kept for five minutes. */
let remotesCache = null
function forgetOpenedRemotes(workspaceId) {
  const w = workspaceId && lastWorkspaceList.find((x) => x.id === workspaceId || x.identityId === workspaceId)
  for (const k of remoteMemo.keys()) if (k.endsWith('|null') || (w?.path && k.includes(`|${w.path}|`))) remoteMemo.delete(k)
}
/** A Refresh: every repository's remotes, and the hosts and projects found from them, are read again. */
function forgetRemotes() {
  bareChecked.clear()
  remoteMemo.clear()
  remotesCache = hostsCache = null
}
async function orcaRemotes(workspaces) {
  if (remotesCache && Date.now() - remotesCache.at < 5 * 60_000) return remotesCache.value
  const { rows, scanFailed } = await workspaces()
  const ws = rows.filter((w) => w.path && (!w.hostId || w.hostId === 'local'))
  const seen = new Set()
  const value = []
  // the groups are asked of Orca while the remotes are read, not before
  const groupsAsked = orcaGroups().catch(() => ({ byPath: new Map(), groups: new Map() }))
  const found = await pool(ws, 4, async (w) => {
    const commonAsked = commonAbsolute(w.path)
    const where = await repoWhere(w.path)
    if (!where) return null
    const { byPath, groups } = await groupsAsked
    // its Orca Project Group: by the repository it belongs to (a worktree through its shared .git)
    let group = null
    if (byPath.size) {
      const common = await commonAsked
      const main = path.resolve(common ? path.dirname(common.replace(/[\\/]+$/, '')) : w.path).toLowerCase()
      let hit = byPath.get(main) || byPath.get(path.resolve(w.path).toLowerCase())
      if (!hit) for (const [p, g] of byPath) if (main.startsWith(p + path.sep)) hit = g
      if (hit) group = { id: hit.id, name: groups.get(hit.id)?.name || '', order: groups.get(hit.id)?.order ?? 999, repoOrder: hit.order }
    }
    return { kind: where.kind, host: where.host, path: where.path, group }
  })
  for (const w of found) if (w && !seen.has(`${w.host}|${w.path}`)) seen.add(`${w.host}|${w.path}`), value.push(w)
  // nothing found (Orca not ready yet, as right after the plugin starts): asked again next time
  if (!scanFailed && value.length) remotesCache = { at: Date.now(), value }
  return value
}

// One answer shared for 45 s, and one load in flight at a time: the status bar poll and an open
// MR / PR tab ask for the same list, so GitHub and GitLab are asked once, not twice.
const listShared = new Map() // key → { at, p, value, behind, scanFailed }
/** The list for a repository. An answer is shared for 45 s; after that the last one still answers at once and a new one
 * is read behind it (the panel is told when it differs), so a tab opened later does not wait for GitHub and GitLab.
 * wait: the caller needs what the hosts say now (the poll). fresh: the Refresh button, past the shared answer.
 * shortcut: after an account switch the last list of the previous account shows until the read behind it ends (seconds); key the entries by account if that matters. */
async function reviewsList(orca, repo, opts = {}) {
  // per machine: the same path on two servers is two repositories
  const key = hostKey(`${repo || ''}|${opts.page || 1}|${!!opts.mergedOnly}|${!!opts.merged}`)
  const hit = listShared.get(key)
  const age = hit ? Date.now() - hit.at : Infinity
  if (hit && !opts.fresh && !process.env.GITX_REVIEWS_POLL && age < (hit.scanFailed ? 30_000 : 45_000)) {
    if (!hit.scanFailed) return hit.p
    // Check only discovery during backoff. A recovered scan can add hosts immediately.
    const { scanFailed } = await listWorkspaces(orca)
    if (listShared.get(key) !== hit) return reviewsList(orca, repo, opts)
    // Older merged pages are not interchangeable: the next click depends on this page's completeness.
    if (scanFailed) return opts.mergedOnly ? hit.p : hit.value || hit.p
  }
  const backoff = (entry) => {
    entry.scanFailed = true
    entry.at = Date.now() // never replace a good value with partial discovery
  }
  const read = (quick) => {
    let base = null
    const first = quick && new Promise((res) => (base = res))
    const entry = { at: Date.now(), p: reviewsListUncached(orca, repo, quick ? { ...opts, onBase: (b) => base(b) } : opts), value: hit?.value }
    if (first) entry.quick = Promise.race([entry.p, first]) // the lists alone, or the whole answer when it is there first
    remember(listShared, key, entry, 20)
    const failed = () => {
      if (listShared.get(key) !== entry) return
      if (entry.value) entry.at = 0 // keep the last good list and retry on the next read
      else listShared.delete(key)
    }
    entry.p.then((v) => v.scanFailed ? backoff(entry) : (entry.value = v), failed)
    return entry
  }
  // GITX_REVIEWS_POLL (tests): nothing is shared, each call reads
  if (!hit?.value || opts.fresh || opts.wait || opts.mergedOnly || process.env.GITX_REVIEWS_POLL) {
    const entry = read(!!opts.quick && !opts.fresh && !opts.wait && !opts.mergedOnly)
    return entry.quick || entry.p
  }
  if (!hit.behind) {
    hit.behind = true
    reviewsListUncached(orca, repo, opts)
      .then((v) => {
        if (listShared.get(key) !== hit) return
        if (v.scanFailed) return backoff(hit)
        remember(listShared, key, { at: Date.now(), p: Promise.resolve(v), value: v }, 20)
        const shown = (r) => JSON.stringify([r.items, r.errors, r.providers]) // what the panel draws: an error or a sign-in that changed counts too
        if (shown(v) !== shown(hit.value)) orca.panels.post?.('reviews.changed', {})
      })
      .catch(() => {})
      .finally(() => (hit.behind = false))
  }
  return hit.value // the last list stays the answer until the read behind it ends
}
async function reviewsListUncached(orca, repo, { page = 1, mergedOnly = false, merged = mergedOnly, onBase } = {}) {
  const whereAsked = repoWhere(repo)
  const items = []
  const errors = []
  let moreMerged = false
  let mergedTotal = null
  // Both discovery caches must see the same scan, even on failure. A hit in both needs no scan.
  let scan
  const workspaces = () => (scan ??= listWorkspaces(orca))
  // the other repositories and the hosts are looked up at the same time: neither needs the other
  const othersAsked = orcaRemotes(workspaces).catch(() => [])
  const [where, hosts] = await Promise.all([whereAsked, forgeHosts(workspaces, whereAsked)])
  const install = canInstall()
  // via: 'gh' | 'glab' (the CLI is signed in) or 'git' (the saved Git login), null when neither
  let providers = (await Promise.all(
    hosts.map(async (h) => {
      const cli = cliFor(h.kind)
      const [inst, cliIn] = await Promise.all([installed(cli), cliSignedIn(h.kind, h.host)])
      // round 9o: a login Git could not read in time is said as such (an error line with Try again), not as "not signed in"
      let unread = null
      const login = !cliIn && (await hasGitLogin(h, repo).catch((e) => ((unread = e.message), true)))
      // http: the notice and its Allow button (no gh / glab, and Git has a login it may not send yet);
      // httpAllowed: sent over http because the person allowed it, with the way to take that back
      const http = !cliIn && !login ? await httpNotice(h, repo) : null
      const httpAllowed = login && overHttp(h) && !isLoopback(h.hostname)
      return { provider: h.kind, host: h.host, cli: setupName(h.kind), installed: cli ? inst : true, signedIn: cliIn || login, via: cliIn ? cli : login ? 'git' : null, unread, canInstall: cli ? await install : false, ...(http ? { http } : {}), ...(httpAllowed ? { httpAllowed: true } : {}), _h: h }
    })
  )).filter((p, _, all) => !(p._h.implied && !p.signedIn && all.length > 1)) // no "Connect github.com" for someone whose repositories are all elsewhere (Bitbucket, GitLab)
  const others = await othersAsked
  const scanFailed = (await scan)?.scanFailed
  if (scanFailed) errors.push(WORKSPACES_UNAVAILABLE)
  const all1 = providers.length > 1
  await Promise.all(
    providers
      .filter((p) => p.signedIn && !(p.unread && errors.push(p.unread.includes(p.host) ? p.unread : `${p.host}: ${p.unread}`)))
      .map((p) => {
        const via = p.via === 'git' ? 'git' : 'cli'
        const opt = { page: Math.max(1, Math.min(50, +page || 1)), mergedOnly: !!mergedOnly, merged: !!merged, others }
        return ({ github: githubInbox, bitbucket: bitbucketInbox }[p.provider] || gitlabInbox)(p._h, where, via, opt).then(
          (list) => {
            items.push(...list)
            moreMerged ||= !!list.more
            if (list.mergedTotal != null) mergedTotal = (mergedTotal || 0) + list.mergedTotal
            for (const w of list.warnings || []) errors.push(`${p.host}: ${w}`)
          },
          (e) => {
            // Bitbucket: the saved login cannot read pull requests: not signed in for this, so the
            // page shows how to replace the login instead of an error
            if (p.provider === 'bitbucket' && e.data?.kind === 'git-login-denied') return Object.assign(p, { signedIn: false, via: null, problem: e.message })
            // GitHub, GitLab: the login expired or was revoked (401): not signed in, so the page offers Sign in
            // (with its own translated texts; the worker's English message is not shown there)
            if (e.data?.kind === 'git-login-denied' && e.status === 401) return Object.assign(p, { signedIn: false, via: null })
            // round 9o, item 27: github.com is asked only in case (no repository is there): its failure is not shown
            if (p._h.implied && all1) return
            errors.push(e.message.includes(p.host) ? e.message : `${p.host}: ${e.message}`)
          }
        )
      })
  )
  // round 9o, item 27: a github.com that turned out signed out is not offered either, when the repositories are elsewhere
  providers = providers.filter((p, _, all) => !(p._h.implied && !p.signedIn && all.length > 1))
  providers.forEach((p) => delete p._h)
  items.sort((a, b) => b.updated - a.updated)
  // grouped like Orca's sidebar: the Project Group of the repository each one belongs to
  const byRepo = new Map(others.map((o) => [`${o.host}|${String(o.path).toLowerCase()}`, o]))
  const grouped = (it) => {
    const o = byRepo.get(`${it.host}|${String(it.repo).toLowerCase()}`)
    return o ? Object.assign(it, { inOrca: true, group: o.group || null }) : it
  }
  items.forEach(grouped)
  // a caller with nothing to show takes the lists as the hosts gave them, before the checks, approvals and merge rights
  if (onBase && !scanFailed && items.length) onBase(structuredClone({ items, providers, errors, moreMerged, mergedTotal, repoPath: where?.path || null, repoHost: where?.host || null, scanFailed, partial: true }))
  // whether I may merge each open one: asked once per project (and remembered), never per MR; beside the checks
  const rights = pool(items.filter((it) => it.state === 'open').slice(0, 80), 6, async (it) => {
    it.canMerge = await canMergeIn(it).catch(() => null)
  })
  await Promise.all(
    items.filter((it) => it.state === 'open' || it.recent).slice(0, 40).map(async (it) => {
      const [ci, ap] = await Promise.all([reviewCi(it).catch(() => null), reviewApprovals(it).catch(() => null)])
      it.ci = ci
      if (ap) Object.assign(it, ap)
    })
  )
  // the ones merged here (the queue) whose pipeline still runs after the merge: watched until it is
  // done, whoever's they are, so a merged row stays in Open, marked, instead of leaving and coming back
  if (!mergedOnly) {
    const seen = new Set(items.map((i) => i.url))
    const watch = [...mergeJobs.values()].filter((j) => j.state === 'merged' && !seen.has(j.it.url) && Date.now() - j.at < 2 * 3600_000).slice(0, 10)
    await pool(watch, 4, async (j) => {
      const ci = await onHost(j.host, () => reviewCi(j.it, 15_000)).catch(() => null) // where it was merged
      if (ci === 'running' || ci === 'pending') items.push(grouped({ ...j.it, roles: j.it.roles?.length ? j.it.roles : ['repo'], state: 'merged', recent: true, watched: true, mergedAt: j.at / 1000, ci }))
    })
  }
  await rights
  return { items, providers, errors, moreMerged, mergedTotal, repoPath: where?.path || null, repoHost: where?.host || null, scanFailed }
}

/** A review item as an API target, and how to reach it (gh/glab or the saved Git login). */
async function itemTarget(it) {
  const host = String(it.host || (it.provider === 'github' ? 'github.com' : ''))
  if (!/^[\w.-]+(:\d+)?$/.test(host)) throw new GitError(say('bad host'))
  const w = { kind: FORGES.includes(it.provider) ? it.provider : 'gitlab', host, hostname: host.replace(/:\d+$/, ''), protocol: it.protocol === 'http' ? 'http' : 'https', path: '' }
  if (w.kind === 'bitbucket') {
    const m = String(it.url).match(/^https?:\/\/([^/]+)\/([\w.-]+\/[\w.-]+)\/pull-requests\/(\d+)\/?$/)
    if (!m || m[1].toLowerCase() !== host.toLowerCase()) throw new GitError(say('not a Bitbucket pull request link'))
    w.path = m[2]
    w.number = +m[3]
  } else if (w.kind === 'github') {
    const m = String(it.url).match(/^https?:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)$/)
    if (!m || m[1].toLowerCase() !== host.toLowerCase()) throw new GitError(say('not a GitHub pull request link'))
    w.path = m[2]
    w.number = +m[3]
  } else {
    if (!Number.isInteger(+it.projectId) || !Number.isInteger(+it.number)) throw new GitError(say('bad merge request'))
    w.projectId = +it.projectId
    w.mr = `projects/${w.projectId}/merge_requests/${+it.number}`
  }
  const via = await viaFor(w, undefined, it.via === 'git' ? 'git' : undefined)
  const notice = !via && (await httpNotice(w))
  if (notice) throw httpError(notice)
  if (!via) throw new GitError(w.kind === 'bitbucket' ? say('There is no saved Git login for {host}: save your Bitbucket user name and an API token in Git', { host }) : say('Neither {cli} nor a saved Git login can reach {host}', { cli: cliFor(w.kind), host }))
  return { w, via }
}
const cliFail = (r, what) => new GitError((r.stderr || r.stdout).trim() || what)

/** My approval and the approval count of one pull/merge request, for the list. */
async function reviewApprovals(it) {
  // Bitbucket: its list already said (from the participants)
  if (it.provider === 'bitbucket') return it.approvedCount == null ? null : { myApproved: !!it.myApproved, approvedCount: it.approvedCount, approvalsRequired: null }
  const { w, via } = await itemTarget(it)
  if (w.kind === 'github') {
    const list = await forgePages(w, via, `/repos/${w.path}/pulls/${w.number}/reviews`, { stamp: it.updated ? String(it.updated) : undefined })
    const latest = new Map()
    for (const r of Array.isArray(list) ? list : []) if (r.user?.login && r.state !== 'COMMENTED' && r.state !== 'PENDING') latest.set(r.user.login, r.state)
    return { myApproved: !!it.me && latest.get(it.me) === 'APPROVED', approvedCount: [...latest.values()].filter((s) => s === 'APPROVED').length, approvalsRequired: null }
  }
  const a = await gitlabGet(w, via, `${w.mr}/approvals`)
  if (!a || Array.isArray(a)) return null
  const by = (a.approved_by || []).map((x) => x.user?.username).filter(Boolean)
  return { myApproved: a.user_has_approved ?? (!!it.me && by.includes(it.me)), approvedCount: by.length, approvalsRequired: a.approvals_required ?? null }
}

function gitlabSingleReviewer(w, via) {
  // Community Edition allows one reviewer. Enterprise and unknown editions can have project-specific limits.
  return slow(`gitlab-ce|${w.protocol}|${w.host}|${via}`, async () => {
    const info = await gitlabGet(w, via, 'metadata').catch(() => null)
    return info?.enterprise === false
  }, 60 * 60_000)
}

// One reviewer save per merge request at a time: the check and the write below are two requests.
// shortcut: this only orders saves from this worker; GitLab has no conditional update for edits made elsewhere.
const reviewerSaves = new Map()
function setReviewers(it) {
  const key = `${it.url || it.locator || ''}|${it.projectId || ''}|${it.number || ''}`
  const run = (reviewerSaves.get(key) || Promise.resolve()).catch(() => {}).then(() => saveReviewers(it))
  reviewerSaves.set(key, run)
  run.finally(() => reviewerSaves.get(key) === run && reviewerSaves.delete(key)).catch(() => {})
  return run
}
async function saveReviewers(it) {
  const { ids, previous } = it
  const valid = (a) => Array.isArray(a) && a.every((id) => Number.isSafeInteger(id) && id > 0) && new Set(a).size === a.length
  if (it.provider !== 'gitlab' || !valid(ids) || !valid(previous)) throw new GitError(say('Invalid reviewer selection'))
  const { w, via } = await itemTarget(it)
  if (ids.length > 1 && await gitlabSingleReviewer(w, via)) throw new GitError(say('This GitLab server allows only one reviewer'))
  // GitLab replaces the whole list. Refuse to overwrite edits made since the picker opened.
  const matches = (mr, expected) => mr?.reviewers?.length === expected.length && mr.reviewers.every((r) => expected.includes(r.id))
  const mr = await forgeCall(w, via, 'GET', `/${w.mr}`)
  if (mr?.state !== 'opened' || !matches(mr, previous)) throw new GitError(say('The merge request changed. Refresh it before editing reviewers.'))
  const updated = await forgeCall(w, via, 'PUT', `/${w.mr}`, { reviewer_ids: ids })
  listShared.clear()
  if (!Array.isArray(updated?.reviewers)) throw new GitError(say('GitLab did not confirm the selected reviewers. Refresh the merge request.'))
  return { partial: !matches(updated, ids), reviewers: updated.reviewers.map((u) => ({ id: u.id, name: u.username })) }
}

function gitlabNote(n) {
  return {
    id: n.id, author: n.author?.username || '', body: n.body || '', at: Date.parse(n.created_at) / 1000 || 0,
    file: n.position?.new_path || n.position?.old_path || null, line: n.position?.new_line || n.position?.old_line || null
  }
}

/** Approve, request changes or comment on a pull/merge request. */
async function reviewAct(it) {
  listShared.clear() // an approval or a merge changes the list: the next one is read fresh
  const { action } = it
  const text = String(it.body || '').trim()
  if (!['approve', 'unapprove', 'merge', 'changes', 'comment'].includes(action)) throw new GitError(say('unknown review action'))
  if ((action === 'changes' || action === 'comment') && !text) throw new GitError(say('Write a comment first'))
  const { w, via } = await itemTarget(it)
  if (action === 'merge') return reviewMerge(w, via, it)
  if (w.kind === 'bitbucket') return bitbucketAct(w, action, text)
  if (action === 'unapprove') {
    if (w.kind === 'github') throw new GitError(say('GitHub does not let you take back an approval: request changes or comment instead'))
    await forgeCall(w, via, 'POST', `/${w.mr}/unapprove`)
    return { ok: true }
  }
  if (w.kind === 'github') {
    if (via === 'cli') {
      const flag = { approve: '--approve', changes: '--request-changes', comment: '--comment' }[action]
      const r = await runProc('gh', ['pr', 'review', it.url, flag, ...(text ? ['--body', text] : [])], { timeout: 60_000 })
      if (r.code !== 0) throw cliFail(r, say('gh could not submit the review'))
    } else {
      const event = { approve: 'APPROVE', changes: 'REQUEST_CHANGES', comment: 'COMMENT' }[action]
      await forgeApi(w, 'POST', `/repos/${w.path}/pulls/${w.number}/reviews`, { body: { event, ...(text ? { body: text } : {}) } })
    }
    return { ok: true }
  }
  const post = async (p, fields = {}) => {
    if (via === 'git') return forgeApi(w, 'POST', `/${p}`, { body: fields })
    const r = await runProc('glab', ['api', '--hostname', w.host, '-X', 'POST', ...Object.entries(fields).flatMap(([k, v]) => ['-f', `${k}=${v}`]), p], { timeout: 60_000 })
    if (r.code !== 0) throw Object.assign(cliFail(r, say('could not post to {path}', { path: p })), { status: /404|not found/i.test(r.stderr + r.stdout) ? 404 : undefined })
    return jsonOf(r)
  }
  const note = text && await post(`${w.mr}/notes`, { body: action === 'changes' ? `**Changes requested**\n\n${text}` : text })
  if (action === 'approve') await post(`${w.mr}/approve`)
  else if (action === 'changes') {
    // take back an earlier approval; "not approved yet" (404) is fine
    await post(`${w.mr}/unapprove`).catch((e) => {
      if (e.status !== 404) throw e
    })
  }
  return { ok: true, comment: note?.body ? gitlabNote(note) : null }
}

/**
 * Merge a pull/merge request. GitLab: squash, delete the source branch, or auto-merge once the
 * pipeline passes. GitHub: merge or squash, then delete the head branch when asked.
 */
async function reviewMerge(w, via, it) {
  const o = it.options || {}
  if (w.kind === 'bitbucket') return bitbucketMerge(w, it)
  if (w.kind === 'github') {
    const pr = await forgeCall(w, via, 'GET', `/repos/${w.path}/pulls/${w.number}`)
    const r = await forgeCall(w, via, 'PUT', `/repos/${w.path}/pulls/${w.number}/merge`, { merge_method: o.squash ? 'squash' : 'merge', sha: pr?.head?.sha })
    if (r && r.merged === false) throw new GitError(r.message || say('GitHub did not merge it'))
    if (o.removeSource && pr?.head?.ref && pr.head.repo?.full_name === pr.base?.repo?.full_name)
      await forgeCall(w, via, 'DELETE', `/repos/${w.path}/git/refs/heads/${pr.head.ref.split('/').map(encodeURIComponent).join('/')}`).catch(() => null)
    return { ok: true, state: 'merged' }
  }
  const body = { squash: !!o.squash, should_remove_source_branch: !!o.removeSource }
  if (o.auto) body.merge_when_pipeline_succeeds = true
  let before = await forgeCall(w, via, 'GET', `/${w.mr}`).catch(() => null)
  // The merge request keeps its own "delete source branch" and "squash" (set when it was opened), and
  // GitLab follows those over the merge call's, above all when it merges later, once the pipeline
  // passes: make them say what was chosen here first.
  const fix = {}
  if (before && o.removeSource !== undefined && !!before.force_remove_source_branch !== !!o.removeSource) fix.remove_source_branch = !!o.removeSource
  if (before && o.squash !== undefined && !!before.squash !== !!o.squash) fix.squash = !!o.squash
  if (Object.keys(fix).length) before = (await forgeCall(w, via, 'PUT', `/${w.mr}`, fix).catch(() => null)) || before
  if (!o.auto && (before?.has_conflicts || before?.detailed_merge_status === 'conflict' || before?.detailed_merge_status === 'broken_status'))
    throw new GitError(say('It has merge conflicts: resolve them first (on GitLab, or merge the target branch into it and push)'))
  let r = await forgeCall(w, via, 'PUT', `/${w.mr}/merge`, body)
  // GitLab can answer before the merge is done, or not merge at all: only "merged" counts
  if (!o.auto && r?.state !== 'merged') {
    await new Promise((res) => setTimeout(res, 1500))
    r = (await forgeCall(w, via, 'GET', `/${w.mr}`).catch(() => null)) || r
    if (r?.state !== 'merged') throw new GitError(r?.merge_error ? say('GitLab did not merge it: {error}', { error: r.merge_error }) : r?.detailed_merge_status ? say('GitLab did not merge it ({status})', { status: String(r.detailed_merge_status).replace(/_/g, ' ') }) : say('GitLab did not merge it'))
  }
  // "Delete source branch" was asked for and the branch is still there after the merge: delete it
  const src = before?.source_branch
  const project = w.mr.split('/merge_requests/')[0]
  if (o.removeSource && !o.auto && r?.state === 'merged' && src && before?.source_project_id === before?.target_project_id) {
    const path = `/${project}/repository/branches/${encodeURIComponent(src)}`
    if (await forgeCall(w, via, 'GET', path).then(Boolean, () => false)) await forgeCall(w, via, 'DELETE', path).catch(() => null)
  }
  return { ok: true, state: r?.state === 'merged' ? 'merged' : 'auto' }
}

/**
 * Merge queue: "Approve & merge" on several runs here, in the background, so it goes on when the tab
 * closes. Merge requests of one project go one at a time (each merge changes the target branch, so the
 * next one has to be checked or rebased again); different projects run side by side.
 */
const mergeJobs = new Map() // url -> job
const mergeLanes = new Set() // projects with a runner going
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const laneOf = (it) => `${it.provider}|${it.host || ''}|${it.projectId ?? it.repo}` // an old GitLab may not name the project
const jobView = (j) => ({ url: j.it.url, repo: j.it.repo, number: j.it.number, title: j.it.title, state: j.state, note: j.note, error: j.error || null, position: j.position ?? null, at: j.at })

function queueMerges(items, { approve = true } = {}) {
  for (const it of items) {
    const cur = mergeJobs.get(it.url)
    if (cur && !['merged', 'failed'].includes(cur.state)) continue // already queued
    // the options chosen when it was queued (delete source branch, squash); none: the MR's own
    const options = it.options && typeof it.options === 'object' ? { squash: it.options.squash === undefined ? undefined : !!it.options.squash, removeSource: it.options.removeSource === undefined ? undefined : !!it.options.removeSource } : null
    const clean = { ...it, ci: undefined, action: undefined, options: undefined, locator: undefined }
    // the machine of this request: its job runs there even when it joins a queue another machine started
    mergeJobs.set(it.url, { it: clean, host: currentHost(), options, approve: approve && !!it.wantApprove, state: 'queued', note: say('Waiting for its turn'), at: Date.now() })
  }
  for (const lane of new Set(items.map(laneOf))) if (!mergeLanes.has(lane)) runLane(lane)
  return mergeQueueState()
}

function mergeQueueState() {
  // finished ones are shown for a while, then dropped
  // failed ones go after 15 minutes; merged ones are kept 2 hours (their pipeline is watched meanwhile)
  for (const [url, j] of mergeJobs) if ((j.state === 'failed' && Date.now() - j.at > 15 * 60_000) || (j.state === 'merged' && Date.now() - j.at > 2 * 3600_000)) mergeJobs.delete(url)
  const lanes = new Map()
  for (const j of mergeJobs.values())
    if (j.state === 'queued') {
      const n = (lanes.get(laneOf(j.it)) || 0) + 1
      lanes.set(laneOf(j.it), n)
      j.position = n
    } else j.position = null
  return { jobs: [...mergeJobs.values()].map(jobView) }
}

async function runLane(lane) {
  mergeLanes.add(lane)
  try {
    for (;;) {
      const job = [...mergeJobs.values()].find((j) => j.state === 'queued' && laneOf(j.it) === lane)
      if (!job) break
      try {
        await onHost(job.host, () => runMergeJob(job))
      } catch (e) {
        Object.assign(job, { state: 'failed', note: say('Not merged'), error: e?.message || String(e), at: Date.now() })
      }
      const ref = `${job.it.repo} ${job.it.provider === 'gitlab' ? '!' : '#'}${job.it.number}`
      if (ORCA?.host?.has?.('notifications.show'))
        await ORCA.host.call('notifications.show', job.state === 'merged' ? { title: tr('Merged'), body: `${ref}: ${job.it.title}` } : job.state === 'auto' ? { title: tr('Will merge when the pipeline passes'), body: `${ref}: ${job.it.title}` } : { title: tr('Could not merge'), body: `${ref}: ${trSaid(job.error)}` }).catch(() => {})
    }
  } finally {
    mergeLanes.delete(lane)
  }
}

async function runMergeJob(job) {
  const set = (state, note) => (listShared.clear(), Object.assign(job, { state, note, at: Date.now() })) // each step changes the list
  const it = job.it
  if (job.approve) {
    set('approving', say('Approving'))
    await reviewAct({ ...it, action: 'approve' }).catch((e) => {
      if (!/already|approved/i.test(e.message)) throw e
    })
  }
  const { w, via } = await itemTarget(it)
  const started = Date.now()
  let rebased = false
  let autoSet = false
  // GitLab and GitHub need a moment after each change (merge, rebase, approval) to say what is possible
  while (Date.now() - started < 60 * 60_000) {
    const d = await reviewDetail(it)
    if (d.state === 'merged') return set('merged', say('Merged'))
    if (d.state !== 'open') throw new GitError(itIsState(d.state))
    const m = d.merge || {}
    const st = d.mergeable || ''
    if (m.ready) {
      set('merging', say('Merging'))
      const r = await reviewMerge(w, via, { ...it, options: { squash: job.options?.squash ?? m.squash, removeSource: job.options?.removeSource ?? m.removeSource } })
      if (r.state === 'merged') return set('merged', say('Merged'))
    } else if (d.provider === 'bitbucket' && st === 'ci_still_running') {
      set('pipeline', say('Merges when the pipeline passes'))
    } else if (['checking', 'unchecked', 'unknown', 'preparing'].includes(st)) {
      set('waiting', say('Waiting for {forge} to check it', { forge: forgeName(d.provider) }))
    } else if ((st === 'need_rebase' || st === 'behind') && !rebased) {
      // the target moved on (often: the one merged just before): bring the branch up to date
      set('rebasing', d.provider === 'github' ? say('Updating the branch') : say('Rebasing onto the target'))
      if (w.kind === 'github') await forgeCall(w, via, 'PUT', `/repos/${w.path}/pulls/${w.number}/update-branch`, {})
      else await forgeCall(w, via, 'PUT', `/${w.mr}/rebase`, {})
      rebased = true
    } else if (m.canAuto || m.autoSet || (rebased && ['ci_still_running', 'ci_must_pass'].includes(st))) {
      // only the pipeline is in the way: GitLab merges it when it passes; the next one waits for that
      if (!m.autoSet && !autoSet) {
        await reviewMerge(w, via, { ...it, options: { squash: job.options?.squash ?? m.squash, removeSource: job.options?.removeSource ?? m.removeSource, auto: true } }).catch(() => null)
        autoSet = true
      }
      set('pipeline', say('Merges when the pipeline passes'))
    } else if (st === 'need_rebase' && rebased) {
      set('rebasing', say('Waiting for the rebase'))
    } else throw new GitError(m.reason || say('It cannot be merged'))
    await sleep(+process.env.GITX_QUEUE_POLL || (job.state === 'pipeline' ? 15_000 : 4_000))
  }
  // an hour on: it is set to merge by itself, let the next one go
  if (autoSet) return set('auto', say('Merges when the pipeline passes'))
  throw new GitError(say('Waited an hour and it still cannot be merged'))
}

/**
 * One pull/merge request in full, for the detail page: description, people and their review state,
 * approvals, comments (with file and line for inline ones) and commits. Same shape for GitHub and GitLab.
 */
async function reviewDetail(it) {
  const { w, via } = await itemTarget(it)
  const t = (s) => (s ? Date.parse(s) / 1000 : 0)
  const soft = (p) => p.catch(() => null)
  if (w.kind === 'bitbucket') return bitbucketDetail(w, it)
  if (w.kind === 'github') {
    const get = (p) => forgeCall(w, via, 'GET', p)
    const base = `/repos/${w.path}`
    // all together; a list's later pages wait for the request (its updated_at: read again only when it changed)
    const pr0 = get(`${base}/pulls/${w.number}`)
    const all = (p) => forgePages(w, via, p, { stamp: pr0.then((x) => x?.updated_at || undefined, () => undefined) })
    const [pr, reviews, issueComments, lineComments, commits, meU] = await Promise.all([
      pr0,
      soft(all(`${base}/pulls/${w.number}/reviews`)),
      soft(all(`${base}/issues/${w.number}/comments`)),
      soft(all(`${base}/pulls/${w.number}/comments`)),
      soft(all(`${base}/pulls/${w.number}/commits`)),
      soft(get('/user'))
    ])
    if (!pr) throw new GitError(say('could not read the pull request'))
    const meG = meU?.login || it.me || ''
    // each person's latest review decides their state
    const latest = new Map()
    for (const r of Array.isArray(reviews) ? reviews : []) {
      const who = r.user?.login
      if (!who || r.state === 'COMMENTED' || r.state === 'PENDING') continue
      latest.set(who, r.state === 'APPROVED' ? 'approved' : r.state === 'CHANGES_REQUESTED' ? 'changes' : 'pending')
    }
    const people = new Map((pr.requested_reviewers || []).map((u) => [u.login, 'pending']))
    for (const [who, st] of latest) people.set(who, st)
    const comments = [
      ...(Array.isArray(issueComments) ? issueComments : []).map((c) => ({ author: c.user?.login || '', body: c.body || '', at: t(c.created_at) })),
      ...(Array.isArray(reviews) ? reviews : []).filter((r) => (r.body || '').trim()).map((r) => ({ author: r.user?.login || '', body: r.body, at: t(r.submitted_at), kind: r.state === 'APPROVED' ? 'approved' : r.state === 'CHANGES_REQUESTED' ? 'changes' : null })),
      ...(Array.isArray(lineComments) ? lineComments : []).map((c) => ({ author: c.user?.login || '', body: c.body || '', at: t(c.created_at), file: c.path, line: c.line || c.original_line || null }))
    ].sort((a, b) => a.at - b.at)
    return {
      commentsUnavailable: ![reviews, issueComments, lineComments].every(Array.isArray),
      provider: 'github',
      title: pr.title || '',
      body: pr.body || '',
      state: pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : 'open',
      draft: !!pr.draft,
      author: pr.user?.login || '',
      created: t(pr.created_at),
      source: pr.head?.ref || '',
      target: pr.base?.ref || '',
      headSha: pr.head?.sha || '',
      url: pr.html_url || it.url,
      labels: (pr.labels || []).map((l) => l.name).filter(Boolean),
      assignees: (pr.assignees || []).map((u) => u.login),
      reviewers: [...people].map(([name, state]) => ({ name, state })),
      approvals: { given: [...latest.values()].filter((s) => s === 'approved').length, required: null },
      stats: { files: pr.changed_files ?? null, add: pr.additions ?? null, del: pr.deletions ?? null },
      mergeable: pr.mergeable_state || null,
      me: meG,
      myApproved: !!meG && latest.get(meG) === 'approved',
      canApprove: !!meG && pr.user?.login !== meG,
      approveBlock: !meG ? 'unknown' : pr.user?.login === meG ? 'own' : null,
      canUnapprove: false,
      merge: ghMergeInfo(pr),
      comments,
      commits: (Array.isArray(commits) ? commits : []).map((c) => ({ sha: c.sha, subject: String(c.commit?.message || '').split('\n')[0], author: c.commit?.author?.name || c.author?.login || '', at: t(c.commit?.author?.date) }))
    }
  }
  const mr0 = gitlabGet(w, via, w.mr)
  const stamp = mr0.then((x) => x?.updated_at || undefined, () => undefined) // a failed read: no stamp, never an unhandled rejection
  const [mr, approvals, notes, commits, meU] = await Promise.all([
    mr0,
    soft(gitlabGet(w, via, `${w.mr}/approvals`)),
    soft(forgePages(w, via, `/${w.mr}/notes?sort=desc&order_by=created_at`, { newestFirst: true, stamp })),
    soft(forgePages(w, via, `/${w.mr}/commits`, { newestFirst: true, stamp })),
    soft(gitlabGet(w, via, 'user'))
  ])
  if (!mr) throw new GitError(say('could not read the merge request'))
  const meL = meU?.username || it.me || ''
  const approvedBy = new Set((approvals?.approved_by || []).map((a) => a.user?.username).filter(Boolean))
  const reviewers = (mr.reviewers || []).map((u) => ({ id: u.id, name: u.username, state: approvedBy.has(u.username) ? 'approved' : 'pending' }))
  return {
    provider: 'gitlab',
    title: mr.title || '',
    body: mr.description || '',
    state: mr.state === 'merged' ? 'merged' : mr.state === 'closed' ? 'closed' : 'open',
    draft: !!(mr.draft || mr.work_in_progress),
    author: mr.author?.username || '',
    created: t(mr.created_at),
    source: mr.source_branch || '',
    target: mr.target_branch || '',
    headSha: mr.sha || '',
    url: mr.web_url || it.url,
    labels: (mr.labels || []).map((l) => (typeof l === 'string' ? l : l.name)).filter(Boolean),
    assignees: (mr.assignees || []).map((u) => u.username),
    reviewers,
    approvals: { given: approvedBy.size, names: [...approvedBy], required: approvals ? (approvals.approvals_required ?? null) : null },
    stats: { files: mr.changes_count != null ? parseInt(mr.changes_count, 10) || null : null, add: null, del: null },
    mergeable: mr.detailed_merge_status || mr.merge_status || null,
    me: meL,
    myApproved: approvals?.user_has_approved ?? (!!meL && approvedBy.has(meL)),
    canApprove: approvals?.user_can_approve ?? (!!meL && mr.author?.username !== meL),
    approveBlock: !!meL && mr.author?.username === meL ? 'own' : null,
    canUnapprove: true,
    merge: glMergeInfo(mr, approvals),
    commentsUnavailable: !Array.isArray(notes),
    comments: (Array.isArray(notes) ? notes : []).filter((n) => !n.system).map(gitlabNote),
    commits: (Array.isArray(commits) ? commits : []).map((c) => ({ sha: c.id, subject: c.title || String(c.message || '').split('\n')[0], author: c.author_name || '', at: t(c.created_at) }))
  }
}

/** Can it be merged now, and if not why (in GitLab's words); the merge options' defaults. */
function glMergeInfo(mr, approvals) {
  const st = mr.detailed_merge_status || ''
  const pipe = mr.head_pipeline?.status || mr.pipeline?.status || null
  const ci = pipe === 'success' ? 'passed' : pipe === 'failed' ? 'failed' : ['running', 'pending', 'created', 'waiting_for_resource', 'preparing', 'scheduled'].includes(pipe) ? 'running' : pipe ? pipe : null
  const why = {
    draft_status: say('Mark it as ready first: it is a draft'),
    not_approved: approvals?.approvals_left ? say('Needs approval ({n} more)', { n: approvals.approvals_left }) : say('Needs approval'),
    conflict: say('Merge conflicts must be resolved first'),
    broken_status: say('Merge conflicts must be resolved first'),
    need_rebase: say('The source branch must be rebased onto the target first'),
    discussions_not_resolved: say('All threads must be resolved first'),
    ci_must_pass: say('The pipeline must pass first'),
    ci_still_running: say('The pipeline is still running'),
    blocked_status: say('Blocked by another merge request'),
    not_open: say('It is not open'),
    requested_changes: say('A reviewer requested changes'),
    jira_association_missing: say('A Jira issue must be linked first'),
    checking: say('GitLab is still checking whether it can be merged'),
    unchecked: say('GitLab is still checking whether it can be merged')
  }[st]
  const can = mr.user?.can_merge !== false
  const ready = mr.state === 'opened' && (st ? st === 'mergeable' : !mr.has_conflicts && mr.merge_status !== 'cannot_be_merged')
  return {
    ready: ready && can,
    // GitLab merges a running pipeline's MR when it passes: offered when only the pipeline is in the way
    canAuto: can && mr.state === 'opened' && (st === 'ci_still_running' || (ready && ci === 'running')),
    autoSet: !!mr.merge_when_pipeline_succeeds,
    reason: !can ? say('You are not allowed to merge here') : ready ? null : why || (mr.has_conflicts ? say('Merge conflicts must be resolved first') : say('GitLab says it cannot be merged yet')),
    ci,
    squash: !!mr.squash || mr.squash_on_merge === true,
    removeSource: !!(mr.force_remove_source_branch ?? mr.should_remove_source_branch)
  }
}
function ghMergeInfo(pr) {
  const st = pr.mergeable_state || ''
  const why = { dirty: say('Merge conflicts must be resolved first'), blocked: say('Blocked: needs approvals or passing checks'), behind: say('The branch is out of date with the base branch'), draft: say('Mark it as ready first: it is a draft'), unknown: say('GitHub is still checking whether it can be merged'), unstable: null, clean: null, has_hooks: null }[st]
  const ready = pr.state === 'open' && !pr.merged && pr.mergeable !== false && !pr.draft && !why
  return { ready, canAuto: false, autoSet: !!pr.auto_merge, reason: ready ? null : pr.draft ? say('Mark it as ready first: it is a draft') : why || say('GitHub says it cannot be merged yet'), ci: null, squash: false, removeSource: true }
}

/** Quote a path in git's C-style form when it holds a quote, backslash, control char or non-ASCII byte. */
function quoteGitPath(p) {
  const s = String(p)
  if (!/[\x00-\x1f\x7f"\\\x80-\uffff]/.test(s)) return s
  const esc = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' }
  let out = '"'
  for (const b of Buffer.from(s, 'utf8')) {
    if (esc[b]) out += esc[b]
    else if (b < 0x20 || b >= 0x7f) out += '\\' + b.toString(8).padStart(3, '0')
    else out += String.fromCharCode(b)
  }
  return out + '"'
}

function gitlabChangeDiff(c) {
  const oldP = c.old_path || c.new_path || ''
  const newP = c.new_path || c.old_path || ''
  const lines = [`diff --git ${quoteGitPath('a/' + oldP)} ${quoteGitPath('b/' + newP)}`]
  if (c.new_file) lines.push('new file mode 100644')
  if (c.deleted_file) lines.push('deleted file mode 100644')
  if (c.renamed_file) {
    lines.push(`rename from ${quoteGitPath(oldP)}`)
    lines.push(`rename to ${quoteGitPath(newP)}`)
  }
  if (c.diff || !c.renamed_file) {
    lines.push(`--- ${c.new_file ? '/dev/null' : quoteGitPath('a/' + oldP)}`)
    lines.push(`+++ ${c.deleted_file ? '/dev/null' : quoteGitPath('b/' + newP)}`)
    if (c.diff) lines.push(c.diff)
  }
  return lines.join('\n')
}

// gh pr diff / GitHub's diff media type refuses a pull request past its size (HTTP 406, "too_large")
const GH_DIFF_TOO_BIG = /\bHTTP 406\b|the diff exceeded the maximum/i
/**
 * A GitHub pull request's diff from its files, 100 a page (GitHub lists 3,000 at most), for one too
 * large for the diff media type. A changed file without a patch (too large, or binary) is in cutFiles.
 */
async function ghFilesDiff(w, via) {
  const files = await forgePages(w, via, `/repos/${w.path}/pulls/${w.number}/files`, { cap: 30 })
  const change = (f) => ({ old_path: f.previous_filename || f.filename, new_path: f.filename, new_file: f.status === 'added', deleted_file: f.status === 'removed', renamed_file: f.status === 'renamed', diff: f.patch || '' })
  return {
    diff: files.map((f) => gitlabChangeDiff(change(f))).join('\n'),
    cut: !!files.more,
    cutFiles: files.filter((f) => !f.patch && f.changes > 0).map((f) => f.filename)
  }
}

// GitLab servers that do not know /diffs (before 15.7): asked through /changes from then on
const noDiffsApi = new Set()
/**
 * A merge request with its changes, as /changes answered it: the request itself and /diffs, 100
 * files a page (GitLab deprecated /changes in 15.7; it gives up on large ones). A server without
 * /diffs (its 404 while the request itself was read) is remembered and asked through /changes.
 */
async function gitlabDiffs(w, via) {
  const server = `${w.protocol}://${w.host}`
  if (noDiffsApi.has(server)) return gitlabGet(w, via, `${w.mr}/changes`)
  const [mr, diffs] = await Promise.all([gitlabGet(w, via, w.mr), forgePages(w, via, `/${w.mr}/diffs`, { cap: 30 }).catch((e) => e)])
  if (!mr) return null
  if (diffs instanceof Error) {
    if (diffs.status !== 404) throw diffs
    noDiffsApi.add(server)
    return gitlabGet(w, via, `${w.mr}/changes`)
  }
  return { ...mr, changes: diffs, overflow: !!diffs.more }
}

/** A pull/merge request's title, description and diff, from its service. */
async function reviewMaterial(it) {
  const { w, via } = await itemTarget(it)
  if (w.kind === 'bitbucket') {
    const base = bbPr(w.path, w.number)
    const [v, diff] = await Promise.all([forgeApi(w, 'GET', base), forgeApi(w, 'GET', `${base}/diff`, { accept: 'text/plain', raw: true })])
    return { title: v?.title || '', body: v?.description || '', source: v?.source?.branch?.name, target: v?.destination?.branch?.name, diff, headSha: v?.source?.commit?.hash, headRepo: v?.source?.repository?.full_name || null }
  }
  if (w.kind === 'github') {
    if (via === 'cli') {
      const [view, diff] = await Promise.all([
        runProc('gh', ['pr', 'view', it.url, '--json', 'title,body,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner'], { timeout: 60_000 }),
        runProc('gh', ['pr', 'diff', it.url], { timeout: 90_000 })
      ])
      const big = diff.code !== 0 && GH_DIFF_TOO_BIG.test(diff.stderr + diff.stdout)
      if (diff.code !== 0 && !big) throw new GitError(diff.stderr.trim() || say('gh could not read the diff'))
      const v = jsonOf(view) || {}
      const headRepo = v.headRepositoryOwner?.login && v.headRepository?.name ? `${v.headRepositoryOwner.login}/${v.headRepository.name}` : null
      return { title: v.title || '', body: v.body || '', source: v.headRefName, target: v.baseRefName, diff: diff.stdout, headSha: v.headRefOid, headRepo, ...(big ? await ghFilesDiff(w, via) : {}) }
    }
    const p = `/repos/${w.path}/pulls/${w.number}`
    const [v, diff] = await Promise.all([forgeApi(w, 'GET', p), forgeApi(w, 'GET', p, { accept: 'application/vnd.github.diff', raw: true }).catch((e) => (e.status === 406 ? null : Promise.reject(e)))])
    return { title: v.title || '', body: v.body || '', source: v.head?.ref, target: v.base?.ref, diff, headSha: v.head?.sha, headRepo: v.head?.repo?.full_name || null, ...(diff === null ? await ghFilesDiff(w, via) : {}) }
  }
  const m = await gitlabDiffs(w, via)
  if (!m) throw new GitError(say('could not read the merge request'))
  const rawChanges = m.changes || []
  const diff = rawChanges.map(gitlabChangeDiff).join('\n')
  const cutFiles = rawChanges.filter((c) => c.too_large || c.collapsed).map((c) => c.new_path || c.old_path).filter(Boolean)
  const collapsedFiles = rawChanges.filter((c) => c.collapsed && !c.too_large).map((c) => c.new_path || c.old_path).filter(Boolean)
  return {
    title: m.title || '',
    body: m.description || '',
    source: m.source_branch,
    target: m.target_branch,
    diff,
    cut: Boolean(m.overflow),
    cutFiles,
    collapsedFiles,
    headSha: m.diff_refs?.head_sha || null,
    headRepo: m.source_project_id != null ? String(m.source_project_id) : null,
    pinned: true,
    diffRefs: m.diff_refs,
    changes: rawChanges.map((c) => ({ old_path: c.old_path, new_path: c.new_path }))
  }
}

const SAFE_REPO_SEG = /^(?!\.{1,2}$)(?!-)[A-Za-z0-9._-]+$/
const CLI_NOT_FOUND = /\b(?:HTTP\s+404|status\s*:?\s*404|404\s+(?:File\s+)?Not\s+Found)\b/i
function validateForgeRepo(kind, repo) {
  if (kind === 'gitlab') {
    const ok = typeof repo === 'number' ? Number.isInteger(repo) && repo > 0 : typeof repo === 'string' && /^[1-9]\d*$/.test(repo)
    if (!ok) throw new GitError(say('invalid repository'))
  } else {
    if (typeof repo !== 'string') throw new GitError(say('invalid repository'))
    const parts = repo.split('/')
    if (parts.length !== 2 || !SAFE_REPO_SEG.test(parts[0]) || !SAFE_REPO_SEG.test(parts[1])) throw new GitError(say('invalid repository'))
  }
}
/** Validate `path` and `head` before sending any request to a forge API or CLI. */
function validateForgeFile(kind, head, filePath) {
  if (typeof filePath !== 'string' || !filePath || filePath.startsWith('/') || /[\x00-\x1f\x7f]/.test(filePath)) throw new GitError(say('invalid file path'))
  const segs = filePath.split('/')
  if (segs.some((s) => !s || s === '.' || s === '..')) throw new GitError(say('invalid file path'))
  if (!head || typeof head !== 'object' || typeof head.sha !== 'string' || !/^[0-9a-f]{7,64}$/i.test(head.sha)) throw new GitError(say('invalid commit'))
  if (head.repo != null) validateForgeRepo(kind, head.repo)
}

// GitLab expands collapsed patches for the entire MR. Share the download but send only the selected patch to the panel.
const rawReviewDiffs = new Map()
async function gitlabFilePatch(input) {
  const { head, diffRefs, path } = input
  if (input.provider !== 'gitlab') throw new GitError(say('expected a GitLab merge request'))
  validateForgeFile('gitlab', head, path)
  const refs = ['base_sha', 'start_sha', 'head_sha']
  if (head.sha !== diffRefs?.head_sha || !refs.every((k) => typeof diffRefs[k] === 'string' && /^[0-9a-f]{7,64}$/i.test(diffRefs[k]))) {
    throw new GitError(say('invalid merge request revision'))
  }
  const { w, via } = await itemTarget(input)
  const key = [w.protocol, w.host, via, w.mr, ...refs.map((k) => diffRefs[k])].join('|')
  const ttl = 5 * 60_000
  const pending = cached(rawReviewDiffs, key, ttl, async () => {
    const id = hostKey(key)
    setTimeout(() => {
      if (Date.now() - rawReviewDiffs.get(id)?.at >= ttl) rawReviewDiffs.delete(id)
    }, ttl).unref()
    const apiPath = `${w.mr}/changes?access_raw_diffs=true`
    const max = 16 * 1024 * 1024
    let mr
    if (via === 'cli') {
      const r = await runProc('glab', ['api', '--hostname', w.host, apiPath], { timeout: 60_000, maxBytes: max })
      if (r.tooLarge) return { tooLarge: true }
      if (r.code === 0) mr = jsonOf(r)
    } else {
      const r = await forgeBytes(w, '/' + apiPath, { max })
      if (r.tooLarge) return { tooLarge: true }
      mr = JSON.parse(r.bytes.toString('utf8'))
    }
    if (!Array.isArray(mr?.changes)) throw new GitError(say('could not load the expanded GitLab diff'))
    if (refs.some((k) => mr.diff_refs?.[k] !== diffRefs[k])) return { changed: true }
    const changes = new Map(mr.changes.filter((c) => c.diff && !c.too_large && !c.collapsed).map((c) => [c.new_path || c.old_path, c]))
    return { changes }
  })
  if (rawReviewDiffs.size > 2) rawReviewDiffs.delete(rawReviewDiffs.keys().next().value)
  const result = await pending
  if (!result.changes) return result
  const change = result.changes.get(path)
  return change ? { diff: gitlabChangeDiff(change) } : { unavailable: true }
}

/** Read one file's raw content from GitHub, GitLab or Bitbucket at `head.sha`, falling back to `head.repo` on 404. */
async function forgeFileText(w, via, head, filePath) {
  validateForgeFile(w.kind, head, filePath)
  const sha = head.sha
  const baseRepo = w.kind === 'gitlab' ? String(w.projectId) : w.path
  validateForgeRepo(w.kind, baseRepo)
  const forkRepo = head.repo != null ? String(head.repo) : null
  const hasFork = !!forkRepo && (w.kind === 'gitlab' ? forkRepo !== baseRepo : forkRepo.toLowerCase() !== baseRepo.toLowerCase())
  const fetchFrom = async (repo) => {
    if (w.kind === 'github') {
      const encPath = filePath.split('/').map(encodeURIComponent).join('/')
      const apiPath = `repos/${repo}/contents/${encPath}?ref=${sha}`
      if (via === 'cli') {
        const r = await runProc('gh', ['api', '--hostname', w.host, '-H', 'Accept: application/vnd.github.raw+json', apiPath], { timeout: 60_000, raw: true, maxBytes: TEXT_MAX_BYTES })
        if (r.tooLarge) return { tooLarge: true }
        if (r.code !== 0) {
          const err = (r.stderr || (Buffer.isBuffer(r.stdout) ? r.stdout.toString('utf8') : r.stdout) || '').trim()
          throw Object.assign(new GitError(err || say('gh could not read {file}', { file: filePath })), { notFound: CLI_NOT_FOUND.test(r.stderr || '') })
        }
        return { bytes: r.stdout }
      }
      return forgeBytes(w, '/' + apiPath, { accept: 'application/vnd.github.raw+json', max: TEXT_MAX_BYTES })
    }
    if (w.kind === 'bitbucket') {
      const encPath = filePath.split('/').map(encodeURIComponent).join('/')
      return forgeBytes(w, `/repositories/${repo}/src/${sha}/${encPath}`, { accept: '*/*', max: TEXT_MAX_BYTES })
    }
    const apiPath = `projects/${encodeURIComponent(repo)}/repository/files/${encodeURIComponent(filePath)}/raw?ref=${sha}`
    if (via === 'cli') {
      const r = await runProc('glab', ['api', '--hostname', w.host, apiPath], { timeout: 60_000, raw: true, maxBytes: TEXT_MAX_BYTES })
      if (r.tooLarge) return { tooLarge: true }
      if (r.code !== 0) {
        const err = (r.stderr || (Buffer.isBuffer(r.stdout) ? r.stdout.toString('utf8') : r.stdout) || '').trim()
        throw Object.assign(new GitError(err || say('glab could not read {file}', { file: filePath })), { notFound: CLI_NOT_FOUND.test(r.stderr || '') })
      }
      return { bytes: r.stdout }
    }
    return forgeBytes(w, '/' + apiPath, { accept: '*/*', max: TEXT_MAX_BYTES })
  }
  let res
  try {
    res = await fetchFrom(baseRepo)
  } catch (e) {
    if ((e.status === 404 || e.notFound) && hasFork) res = await fetchFrom(forkRepo)
    else throw e
  }
  if (res.tooLarge || res.bytes.length > TEXT_MAX_BYTES) return { tooLarge: true }
  const buf = res.bytes
  if (buf.subarray(0, TEXT_BINARY_PROBE).includes(0)) return { binary: true }
  if (tooManyLines(buf)) return { tooLarge: true }
  const id = createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex')
  return { text: buf.toString('utf8'), bytes: buf.length, id }
}

/** Review a pull/merge request with the AI agent: summary, issues with file and line, a verdict. */
/**
 * Resolve one conflicted file with AI: it gets the file with its conflict markers and both sides' names
 * and returns the whole file, merged. Nothing is written here; the panel shows it or saves it.
 */
async function aiResolveFile(repo, file, agent) {
  const a = agentOf(agent)
  const full = await workPath(repo, file)
  const text = await fsx.read(full, 'utf8')
  if (!/^<<<<<<< /m.test(text)) throw new GitError(say('{file} has no conflict markers', { file }))
  if (text.length > 200_000) throw new GitError(say('{file} is too large for AI (over 200 KB)', { file }))
  const st = await status(repo, { untracked: 'normal' }).catch(() => null)
  const s = st?.sides || {}
  const logins = hideLogins(text)
  const prompt = [
    `Resolve the git merge conflicts in the file below (${file}).`,
    `"Current" (between <<<<<<< and =======) is ${s.current || 'HEAD'}; "Incoming" (between ======= and >>>>>>>) is ${s.incoming || 'the other side'}.`,
    'Keep the intent of both sides: combine them when both changes are needed, otherwise keep the one that is clearly right.',
    'Output ONLY the complete resolved file: no conflict markers, no code fences, no explanations.',
    logins.count ? 'Keep every LOGIN_<number>_<code> placeholder in the addresses exactly as it is.' : '',
    `\n${logins.hidden}`
  ].join('\n')
  // the agent gets placeholders for the logins in addresses, and the answer gets the logins back:
  // the file's own addresses are written unchanged, and no login reaches the agent
  const r = await askAI(a, prompt, { timeout: 110_000, loginsHidden: true })
  if (r.code !== 0) throw aiFailure(a, r)
  let out = r.stdout.replace(/^\s*```[\w-]*\n/, '').replace(/\n```\s*$/, '')
  try {
    out = logins.restore(out)
  } catch {
    throw new GitError(say('{agent} changed or dropped a login placeholder in an address of {file}, so its answer was not used and nothing was written. Resolve this file by hand or try again.', { agent: a.name, file }))
  }
  if (/^(<<<<<<<|>>>>>>>) /m.test(out)) throw new GitError(say('{agent} left conflict markers in {file}', { agent: a.name, file }))
  if (!out.trim() && text.trim()) throw new GitError(say('{agent} returned nothing for {file}', { agent: a.name, file }))
  if (text.endsWith('\n') && !out.endsWith('\n')) out += '\n'
  if (text.includes('\r\n') && !out.includes('\r\n')) out = out.replace(/\n/g, '\r\n')
  return { text: out, agent: a.name }
}

/**
 * Before a commit: what is worth a second look. Secret-looking files or lines being added, big files,
 * and committing straight to a main branch. Reads only what is staged; nothing is changed.
 */
const SECRET_FILE = /(^|\/)(\.env(\.(?!example$|sample$|template$)[\w.-]+)?|id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(pem|p12|pfx|key|keystore|jks)|credentials(\.json)?|secrets?\.(json|ya?ml|toml))$/i
const SECRET_LINE = [
  [/AKIA[0-9A-Z]{16}/, 'an AWS access key'],
  [/-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY/, 'a private key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}/, 'a GitHub token'],
  [/\bglpat-[A-Za-z0-9_-]{20,}/, 'a GitLab token'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/\bsk-(live|proj|ant)?[-_]?[A-Za-z0-9]{24,}/, 'an API secret key'],
  [/\bAIza[0-9A-Za-z_-]{35}/, 'a Google API key']
]
async function commitCheck(repo) {
  const st = await status(repo, { untracked: 'normal' })
  const staged = st.files.filter((f) => f.x && f.x !== '.' && f.x !== '?' && !f.conflict).map((f) => f.path)
  const warnings = []
  for (const f of staged) if (SECRET_FILE.test(f)) warnings.push({ kind: 'secret', code: 'secretFile', file: f, text: say('{file} looks like a secrets file', { file: f }) })
  // big files: their size in the index
  const sizes = await Promise.all(staged.slice(0, 400).map((f) => git(repo, ['cat-file', '-s', `:${f}`]).then((s) => [f, +s.trim()], () => [f, 0])))
  for (const [f, s] of sizes) if (s > 5 * 1024 * 1024) warnings.push({ kind: 'big', code: 'big', mb: (s / 1048576).toFixed(1), file: f, text: say('{file} is {mb} MB (big files make the repository slow for everyone)', { file: f, mb: (s / 1048576).toFixed(1) }) })
  // secret-looking lines being added
  const diff = await git(repo, ['diff', '--cached', '--no-color', '-U0', '--diff-filter=AM']).catch(() => '')
  let file = ''
  const seen = new Set()
  for (const l of diff.slice(0, 3_000_000).split('\n')) {
    if (l.startsWith('+++ b/')) file = l.slice(6)
    else if (l.startsWith('+') && !l.startsWith('+++'))
      for (const [re, what] of SECRET_LINE)
        if (re.test(l) && !seen.has(file + what)) {
          seen.add(file + what)
          warnings.push({ kind: 'secret', code: 'secretLine', what, file, text: say('{file} adds what looks like {what}', { file, what }) })
        }
  }
  // straight to a shared main branch: only when it tracks a branch on a server (not a folder or a solo repo)
  if (st.branch && st.upstream && /^(main|master|production|prod|release)$/.test(st.branch)) {
    const remote = st.upstream.split('/')[0]
    const url = (await git(repo, ['config', '--get', `remote.${remote}.url`]).catch(() => '')).trim()
    if (/^(https?:\/\/|ssh:\/\/|git@)/.test(url)) warnings.push({ kind: 'branch', code: 'branch', branch: st.branch, text: say('You are committing straight to {branch}, which others pull from', { branch: st.branch }) })
  }
  return { warnings, branch: st.branch }
}

/** AI explains a commit or a pull/merge request in plain words: what changed, why, what to watch. */
async function aiExplain(input, agent) {
  const a = agentOf(agent)
  let title = ''
  let diff = ''
  if (input.item) {
    const m = await reviewMaterial(input.item)
    title = `${m.title}\n\n${(m.body || '').slice(0, 3000)}`
    diff = m.diff
  } else {
    const repo = reqPath(input.repo, 'repo')
    const hash = req(input.hash, 'hash')
    diff = await git(repo, ['show', '--no-color', '--stat', '--patch', '-U2', '--format=%s%n%n%b', hash], { upTo: true })
  }
  if (!diff.trim()) throw new GitError(say('Nothing to explain'))
  const prompt = [
    `Explain this ${input.item ? 'pull/merge request' : 'commit'} to a teammate who has not seen it.`,
    'Write Markdown with exactly these parts, short and concrete:',
    '"## What changed" (3-6 bullets, by area or file), "## Why" (one or two sentences; say when you are guessing),',
    '"## Watch out" (risks, behaviour changes or follow-ups; write "Nothing special." when there are none).',
    String(input.instructions || '').trim() ? `Extra instructions: ${String(input.instructions).trim()}` : '',
    title ? `\nTitle and description:\n${title}` : '',
    `\nDiff:\n${diff.length > 80_000 ? diff.slice(0, 80_000) + '\n… (truncated)' : diff}`
  ].join('\n')
  const r = await askAI(a, prompt, { timeout: 110_000 })
  if (r.code !== 0) throw aiFailure(a, r)
  return { text: r.stdout.trim(), agent: a.name }
}

async function aiReview(input, agent) {
  const a = agentOf(agent)
  const mat = await reviewMaterial(input)
  if (!mat.diff.trim()) throw new GitError(say('This request has no changes to review'))
  const diff = mat.diff.length > 90_000 ? mat.diff.slice(0, 90_000) + '\n… (diff truncated)' : mat.diff
  const prompt = [
    'You are a careful senior engineer reviewing a pull request. Review the diff below.',
    'Write the review as Markdown with exactly these parts:',
    '1. A first line "Verdict: APPROVE", "Verdict: REQUEST CHANGES" or "Verdict: COMMENT".',
    '2. "## Summary": two or three sentences on what the change does and whether it is sound.',
    '3. "## Issues": real problems only (bugs, security, data loss, broken edge cases), each as',
    '   "- `path:line` problem, then the suggested fix". Write "None found." when there are none.',
    '4. "## Suggestions": optional smaller improvements, at most five. Omit the section when there are none.',
    'Be specific and brief. Do not praise. Do not restate the diff. Output only the review.',
    String(input.instructions || '').trim() ? `Extra instructions from the reviewer: ${String(input.instructions).trim()}` : '',
    `\nTitle: ${mat.title}`,
    mat.source ? `Branches: ${mat.source} -> ${mat.target}` : '',
    mat.body.trim() ? `\nDescription:\n${mat.body.trim().slice(0, 4000)}` : '',
    `\nDiff:\n${diff}`
  ].join('\n')
  const r = await askAI(a, prompt, { timeout: 110_000 })
  if (r.code !== 0) throw aiFailure(a, r)
  const text = r.stdout.trim().replace(/^```(?:markdown)?\n?|```$/g, '').trim()
  const v = text.match(/^\s*\**verdict:?\**\s*(approve|request changes|comment)/im)?.[1]?.toLowerCase()
  const verdict = v === 'approve' ? 'approve' : v === 'request changes' ? 'changes' : 'comment'
  // the verdict line is for the person; the posted review starts at the summary
  const review = text.replace(/^\s*\**verdict:?\**.*\n+/i, '').trim()
  return { review, verdict, title: mat.title }
}

// ---------- AI: review on this machine, before a merge request exists ----------
// A branch against the branch it would merge into (what the merge request will show), or the staged
// changes before a commit. Nothing leaves the machine but the prompt to the AI CLI.
async function aiReviewLocal(repo, { source, target, staged, instructions } = {}, agent) {
  const a = agentOf(agent)
  let diff
  let what
  if (staged) {
    diff = await git(repo, ['diff', '--cached', '--no-color', '-U3'])
    what = 'staged changes about to be committed'
    if (!diff.trim()) {
      // nothing staged: "Commit all" commits every change, so review those (new files included)
      const untracked = (await git(repo, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean).slice(0, 200)
      diff = await git(repo, ['diff', 'HEAD', '--no-color', '-U3']).catch(() => git(repo, ['diff', '--no-color', '-U3']))
      for (const f of untracked) diff += await git(repo, ['diff', '--no-index', '--no-color', '-U3', '--', '/dev/null', f], { okCodes: [0, 1] }).catch(() => '')
      what = 'changes about to be committed'
    }
    if (!diff.trim()) throw new GitError(say('There are no changes to review'))
  } else {
    // plain git, no GitHub/GitLab needed: works in any repository, with or without a remote
    const tgt = req(req(target, 'target branch').replace(/^refs\/heads\//, ''), 'target branch')
    const src = source ? await plainName(repo, req(source, 'branch')) : (await headInfo(repo)).branch
    if (!src) throw new GitError(say('HEAD is detached; pick the branch to review'))
    const exists = async (ref) => !!(await git(repo, ['rev-parse', '--verify', '-q', ref], { okCodes: [0, 1] })).trim()
    // where the merge request goes, and both branches as it will take them
    const dest = await publishedAt(repo, src)
    // always in full, never a tag of the same name; origin/x is taken as written too
    const listed = async (n) => ((await exists(`refs/remotes/${n}`)) ? `refs/remotes/${n}` : null)
    const named = async (n) => branchRef(repo, await targetOn(repo, n, dest.remote), dest.remote)
    const base = (await named(tgt)) || (await named(await plainName(repo, tgt))) || (await listed(tgt)) // as written first: a branch can really be named heads/x
    const from = await sourceOn(repo, src, dest)
    const head = (await exists(from)) ? from : await listed(src)
    if (!base) throw new GitError(say('There is no branch {branch}', { branch: tgt }))
    if (!head) throw new GitError(say('There is no branch {branch}', { branch: src }))
    // from where the branch split off: exactly what the merge request will show
    diff = await git(repo, ['diff', '--no-color', '-U3', `${base}...${head}`]).catch(() => '')
    if (!diff.trim()) throw new GitError(say('{source} has no changes compared with {target}', { source: src, target: tgt }))
    what = `branch ${src} before it is merged into ${tgt}`
  }
  // a very big diff: say which files were left out instead of cutting silently
  const MAX = 90_000
  const files = diff.split(/^(?=diff --git )/m)
  let kept = ''
  const left = []
  for (const f of files) {
    if (kept.length + f.length <= MAX) kept += f
    else left.push((f.match(/^diff --git a\/(.+?) b\//) || [])[1] || '?')
  }
  const prompt = [
    `You are a careful senior engineer. Review the ${what}, so the author can fix problems before asking teammates to review.`,
    'Write the review as Markdown with exactly these parts:',
    '1. A first line "Verdict: READY", "Verdict: FIX FIRST" or "Verdict: OK WITH NOTES".',
    '2. "## Summary": two or three sentences on what the change does and whether it is sound.',
    '3. "## Must fix": real problems only (bugs, security, data loss, broken edge cases), each as',
    '   "- `path:line` problem, then the fix". Write "None found." when there are none.',
    '4. "## Should fix": smaller problems worth fixing now, same format. Omit when there are none.',
    '5. "## Suggestions": at most five optional improvements. Omit when there are none.',
    'Use the file paths exactly as in the diff and the line numbers of the new file. Be specific and brief. Do not praise. Output only the review.',
    String(instructions || '').trim() ? `Extra instructions: ${String(instructions).trim()}` : '',
    left.length ? `\n(${left.length} more changed files were too big to include: ${left.slice(0, 20).join(', ')})` : '',
    `\nDiff:\n${kept}`
  ].join('\n')
  // tests only: GITX_AI_SCRIPT runs a fake agent (node <script>) instead of the real CLI
  const fake = process.env.GITX_AI_SCRIPT
  const r = fake
    ? await runProc(process.execPath, [fake], { cwd: os.tmpdir(), input: prompt, timeout: 170_000 })
    : await askAI(a, prompt, { timeout: 170_000 })
  if (r.code !== 0) throw aiFailure(a, r)
  const text = r.stdout.trim().replace(/^```(?:markdown)?\n?|```$/g, '').trim()
  const v = text.match(/^\s*\**verdict:?\**\s*(ready|fix first|ok with notes)/im)?.[1]?.toLowerCase()
  const verdict = v === 'ready' ? 'ready' : v === 'fix first' ? 'fix' : 'notes'
  const review = text.replace(/^\s*\**verdict:?\**.*\n+/i, '').trim()
  return { review, verdict, files: files.filter((f) => f.trim()).length, left, agent: a.name }
}

// ---------- AI: merge request title and description ----------
async function aiMrDescription(repo, { target, source, instructions }, agent) {
  const a = agentOf(agent)
  const info = await mrInfo(repo, req(target, 'target branch'), source)
  const base = (await branchRef(repo, info.target, info.remote)) || info.target
  let diff = await git(repo, ['diff', '--no-color', '-U2', `${base}...${info.sourceRef}`], { upTo: true }).catch(() => '')
  if (!diff.trim() && !info.commits.length) throw new GitError(say('{source} has no changes compared with {target}', { source: info.source, target: info.target }))
  if (diff.length > 80_000) diff = diff.slice(0, 80_000) + '\n… (diff truncated)'
  const prompt = [
    `Write the title and description for a ${info.kind === 'github' ? 'GitHub pull request' : info.kind === 'bitbucket' ? 'Bitbucket pull request' : 'GitLab merge request'} from ${info.source} into ${info.target}.`,
    'Output format, exactly:',
    'Line 1: the title, under 72 characters, no prefix like "Title:".',
    'Line 2: empty.',
    'Then a Markdown description with "## Summary" (two or three sentences: what and why) and "## Changes" (short bullets).',
    'Add "## Testing" only if the diff shows tests or clear manual steps. No other text, no code fences.',
    String(instructions || '').trim() ? `Extra instructions: ${String(instructions).trim()}` : '',
    info.commits.length ? `\nCommits:\n${info.commits.map((c) => `- ${c}`).join('\n')}` : '',
    `\nDiff:\n${diff}`
  ].join('\n')
  const r = await askAI(a, prompt, { timeout: 110_000 })
  if (r.code !== 0) throw aiFailure(a, r)
  const out = r.stdout.trim().replace(/^```(?:markdown)?\n?|```$/g, '').trim()
  const [first, ...rest] = out.split(/\r?\n/)
  return { title: first.replace(/^(title:\s*|#+\s*)/i, '').trim(), body: rest.join('\n').trim() }
}

// ---------- CI / pipeline status ----------
const CI_STATE = (s) => {
  s = String(s || '').toLowerCase()
  if (['failure', 'failed', 'error', 'timed_out', 'action_required', 'startup_failure'].includes(s)) return 'failed'
  if (['success', 'successful', 'passed', 'neutral', 'skipped', 'completed'].includes(s)) return 'passed'
  if (['canceled', 'cancelled', 'stopped'].includes(s)) return 'canceled' // stopped: Bitbucket
  if (s) return 'running'
  return null
}
function rollup(states) {
  const list = states.map(CI_STATE).filter(Boolean)
  if (!list.length) return null
  if (list.includes('failed')) return 'failed'
  if (list.includes('running')) return 'running'
  if (list.every((x) => x === 'canceled')) return 'canceled'
  return 'passed'
}
/** GitHub check runs + commit statuses of one commit, through gh or the saved Git login; null when neither answers. */
async function githubCommitCi(w, via, sha, cwd) {
  const base = `repos/${w.path}/commits/${sha}`
  if (via === 'cli') {
    const [runs, st] = await Promise.all([
      runProc('gh', ['api', '--hostname', w.host, `${base}/check-runs`, '--jq', '[.check_runs[] | (.conclusion // .status)]'], { timeout: 30_000 }),
      runProc('gh', ['api', '--hostname', w.host, `${base}/status`, '--jq', '[.statuses[].state]'], { timeout: 30_000 })
    ])
    if (runs.code !== 0 && st.code !== 0) return undefined
    return rollup([...(jsonOf(runs) || []), ...(jsonOf(st) || [])])
  }
  const [runs, st] = await Promise.all([
    forgeApi(w, 'GET', `/${base}/check-runs`, { cwd }).catch(() => null),
    forgeApi(w, 'GET', `/${base}/status`, { cwd }).catch(() => null)
  ])
  if (!runs && !st) return undefined
  return rollup([...(runs?.check_runs || []).map((c) => c.conclusion || c.status), ...(st?.statuses || []).map((s) => s.state)])
}
async function ciStatus(repo, { ref = 'HEAD' } = {}) {
  const sha = (await git(repo, ['rev-parse', '--verify', '-q', req(ref, 'ref')], { okCodes: [0, 1] })).trim()
  if (!sha) return { state: null }
  const where = await repoWhere(repo)
  if (!where) return { state: null }
  return memo(`ci|${where.host}|${where.path}|${sha}`, 45_000, async () => {
    const via = await viaFor(where, repo)
    if (!via) return { state: null, reason: cliFor(where.kind) || 'git' }
    if (where.kind === 'bitbucket') {
      const state = await bitbucketCommitCi(where, sha, repo)
      if (state === undefined) return { state: null, reason: 'git' }
      return { state, sha, url: `${where.web}/commits/${sha}` }
    }
    if (where.kind === 'github') {
      const state = await githubCommitCi(where, via, sha, repo)
      if (state === undefined) return { state: null, reason: via === 'cli' ? 'gh' : 'git' }
      return { state, sha, url: `${where.web}/commit/${sha}/checks` }
    }
    const c = await gitlabGet(where, via, `projects/${projectPath(where.path)}/repository/commits/${sha}`).catch(() => null)
    if (!c) return { state: null, reason: via === 'cli' ? 'glab' : 'git' }
    return { state: CI_STATE(c.last_pipeline?.status), sha, url: c.last_pipeline?.web_url || `${where.web}/-/commit/${sha}` }
  })
}
/** CI state of one review item (pull/merge request head), remembered for a minute. */
function reviewCi(it, ttl = 60_000) {
  return slow('rci|' + it.url, async () => {
    const { w, via } = await itemTarget(it)
    if (w.kind === 'bitbucket') {
      const r = await forgeApi(w, 'GET', `${bbPr(w.path, w.number)}/statuses?pagelen=100`).catch(() => null)
      return r ? rollup((r.values || []).map((s) => s.state)) : null
    }
    if (w.kind === 'github') {
      if (via === 'cli') {
        const r = await runProc('gh', ['pr', 'view', it.url, '--json', 'statusCheckRollup', '--jq', '[.statusCheckRollup[] | (.conclusion // .state // .status)]'], { timeout: 30_000 })
        return r.code === 0 ? rollup(jsonOf(r) || []) : null
      }
      const pr = await forgeApi(w, 'GET', `/repos/${w.path}/pulls/${w.number}`)
      return pr?.head?.sha ? (await githubCommitCi(w, via, pr.head.sha)) ?? null : null
    }
    return CI_STATE((await gitlabGet(w, via, w.mr).catch(() => null))?.head_pipeline?.status)
  }, process.env.GITX_REVIEWS_POLL || process.env.GITX_API_BASE ? 1 : ttl) // tests: no caching
}

// ---------- line comments on a pull/merge request ----------
async function reviewLineComment(it, { path: file, line, side, body, headSha }) {
  const text = String(body || '').trim()
  if (!text) throw new GitError(say('Write a comment first'))
  if (!Number.isInteger(+line) || +line < 1) throw new GitError(say('bad line'))
  const f = String(file || '')
  if (!f) throw new GitError(say('file is required'))
  const { w, via } = await itemTarget(it)
  // the line number is only right on the revision the reviewer saw
  // (Bitbucket only needs the head, not the whole diff; it gives short hashes, so compare by prefix)
  const mat = w.kind === 'bitbucket' ? null : await reviewMaterial(it)
  const now = w.kind === 'bitbucket' ? (headSha ? (await forgeApi(w, 'GET', bbPr(w.path, w.number)))?.source?.commit?.hash : null) : mat.headSha
  const same = (a, b) => a.startsWith(b) || b.startsWith(a)
  if (headSha && now && !same(String(headSha), String(now))) throw new GitError(say('New commits arrived since this diff was opened. Reopen the diff to comment on the latest version.'))
  if (w.kind === 'bitbucket') {
    // the new side's line ("to"), or the old side's ("from")
    const inline = { path: f, [side === 'old' ? 'from' : 'to']: +line }
    await forgeApi(w, 'POST', `${bbPr(w.path, w.number)}/comments`, { body: { content: { raw: text }, inline } })
    return { ok: true }
  }
  if (w.kind === 'github') {
    const fields = { body: text, commit_id: mat.headSha, path: f, line: +line, side: side === 'old' ? 'LEFT' : 'RIGHT' }
    const p = `repos/${w.path}/pulls/${w.number}/comments`
    if (via === 'git') await forgeApi(w, 'POST', '/' + p, { body: fields })
    else {
      const r = await runProc('gh', ['api', '--hostname', w.host, p, '-f', `body=${text}`, '-f', `commit_id=${mat.headSha}`, '-f', `path=${f}`, '-F', `line=${+line}`, '-f', `side=${fields.side}`], { timeout: 60_000 })
      if (r.code !== 0) throw cliFail(r, say('could not post the comment'))
    }
    return { ok: true }
  }
  const d = mat.diffRefs || {}
  const oldPath = mat.changes?.find((c) => c.new_path === f)?.old_path || f // renamed files keep their old name on the old side
  const position = { position_type: 'text', base_sha: d.base_sha, start_sha: d.start_sha, head_sha: d.head_sha, new_path: f, old_path: oldPath, [side === 'old' ? 'old_line' : 'new_line']: +line }
  const p = `${w.mr}/discussions`
  let discussion
  if (via === 'git') discussion = await forgeApi(w, 'POST', '/' + p, { body: { body: text, position } })
  else {
    const args = ['api', '--hostname', w.host, '-X', 'POST', p, '-f', `body=${text}`, ...Object.entries(position).flatMap(([k, v]) => [typeof v === 'number' ? '-F' : '-f', `position[${k}]=${v}`])]
    const r = await runProc('glab', args, { timeout: 60_000 })
    if (r.code !== 0) throw cliFail(r, say('could not post the comment'))
    discussion = jsonOf(r)
  }
  const note = discussion?.notes?.[0]
  return { ok: true, comment: note?.body ? gitlabNote(note) : null }
}

// ---------- files in the working tree (conflict resolution) ----------
/**
 * The real path of a working-tree file. Symlinks are resolved (for a new file: its nearest existing
 * folder), so a link pointing outside the repository cannot be read or written through.
 */
async function workPath(repo, file) {
  const P = hpath()
  const top = await fsx.realpath(P.resolve((await paths(repo)).toplevel))
  const real = await fsx.realpath(P.resolve(top, String(file)))
  const cmp = (x) => (process.platform === 'win32' && !currentHost() ? x.toLowerCase() : x)
  if (!cmp(real + P.sep).startsWith(cmp(top + P.sep)) || cmp(real) === cmp(top)) throw new GitError(say('That file is outside the repository'))
  return real
}

// ---------- operations exposed to the panel ----------

const ops = {
  status: (r) => status(r),
  diff: (r, a) => diff(r, a),
  fileStatus: (r, a) => fileStatus(r, a),
  fileImage: (r, a) => fileImage(r, a),
  fileText: (r, a) => fileText(r, a),
  // paths as read from git status, never patterns: a file named star*.txt is that file only
  stage: async (r, a) => {
    const names = files(a.files)
    if (a.single) await refuseFolders(r, [names], 'staged') // Stage file: that one file, never a folder of the same name
    return git(r, a.single ? ['add', '-A', '--', ...names.flatMap(onePath)] : ['--literal-pathspecs', 'add', '-A', '--', ...names])
  },
  stageAll: (r) => git(r, ['add', '-A']),
  unstage: async (r, a) => {
    const names = files(a.files)
    const subs = a.single ? await refuseFolders(r, [names], 'unstaged') : []
    const hasHead = await git(r, ['rev-parse', '--verify', '-q', 'HEAD'], { okCodes: [0, 1] })
    // one file: never the files HEAD or the index keeps under a folder of the same name. A submodule has no
    // files of its own there (refuseFolders said so), and git 2.25 (seen in the old-git job) restores none next
    // to an exclude pathspec, so it is named alone.
    const lit = a.single ? [] : ['--literal-pathspecs']
    const specs = a.single ? names.flatMap((n) => (subs.includes(n) ? [`:(literal)${n}`] : onePath(n))) : names
    return hasHead.trim()
      ? git(r, [...lit, 'reset', '-q', '--', ...specs]) // restore --staged refuses f.txt with f.txt/new.txt in one list
      : git(r, [...lit, 'rm', '--cached', '-r', '-q', '--', ...specs])
  },
  unstageAll: async (r) => {
    const hasHead = await git(r, ['rev-parse', '--verify', '-q', 'HEAD'], { okCodes: [0, 1] })
    return hasHead.trim() ? git(r, ['reset', '-q']) : git(r, ['rm', '--cached', '-r', '-q', '.'])
  },
  discard: async (r, a) => {
    const tracked = a.files || []
    const untracked = a.untracked || []
    await refuseFolders(r, [tracked, untracked], 'discarded')
    // from the index, so staged parts of the same file survive (and newly added files work)
    if (tracked.length) await git(r, ['--literal-pathspecs', 'restore', '--worktree', '--', ...tracked])
    if (untracked.length) await git(r, ['--literal-pathspecs', 'clean', '-f', '-d', '--', ...untracked])
    return ''
  },
  useSide: async (r, a) => {
    const side = a.side === 'theirs' ? '--theirs' : '--ours'
    await refuseFolders(r, [[String(a.file)]], 'staged') // checkout would replace that folder and what is in it
    // that one file: a folder of the same name (made since the menu opened) keeps its files and their edits
    await git(r, ['checkout', side, '--', ...onePath(String(a.file))])
    return git(r, ['add', '--', ...onePath(String(a.file))])
  },
  commit: async (r, a) => {
    const args = ['commit', '-F', '-']
    if (a.amend) args.push('--amend')
    if (a.signoff) args.push('--signoff')
    if (a.all) args.push('-a')
    if (a.allowEmpty) args.push('--allow-empty')
    const msg = String(a.message || '')
    if (!msg.trim()) throw new GitError(say('commit message is empty'))
    const out = await git(r, args, { input: msg }).catch(async (e) => { throw await hookStopped(r, 'commit', e) })
    if (a.push) {
      // the commit is made: a failed push must not look like a failed commit
      try {
        await push(r, {})
      } catch (e) {
        return { committed: true, output: out, pushError: e.message }
      }
    }
    return out
  },
  lastMessage: (r) => git(r, ['log', '-1', '--format=%B'], { okCodes: [0, 128] }),

  log: (r, a) => log(r, a),
  commitShow: (r, a) => commitShow(r, a),
  commitFileDiff: (r, a) => commitFileDiff(r, a),

  refs: (r, a) => refs(r, a),
  checkout: async (r, a) => {
    let ref = req(a.ref, 'ref')
    let local = null
    if (a.track) {
      // origin/x when a local x already exists: switch to the local branch (as Git Extensions does)
      // and report how the two compare, so the panel can offer a fast-forward.
      const name = (await plainName(r, ref, 'remotes')).replace(/^[^/]+\//, '')
      const exists = (await git(r, ['rev-parse', '--verify', '-q', `refs/heads/${name}`], { okCodes: [0, 1] })).trim()
      if (exists) {
        const [behind, ahead] = (await git(r, ['rev-list', '--left-right', '--count', `${ref}...refs/heads/${name}`])).trim().split(/\s+/).map(Number)
        local = { name, remote: ref, ahead, behind }
        ref = req(name, 'ref')
        a = { ...a, track: false }
      }
    }
    if (!a.track && !a.detach) ref = await plainName(r, ref)
    const args = ['switch']
    if (a.discard) args.push('--discard-changes')
    else if (a.merge) args.push('--merge')
    // A remote branch: create a local tracking branch with the same name.
    if (a.track) args.push('--track')
    else if (a.detach) args.push('--detach')
    args.push(ref)
    let stashed = false
    let stashSha = null
    if (a.stash) {
      const dirty = (await git(r, ['status', '--porcelain'])).trim()
      if (dirty) {
        await git(r, ['stash', 'push', '--include-untracked', '-m', tr('Auto stash before switching to {ref}', { ref })])
        stashSha = (await git(r, ['rev-parse', '--verify', '-q', 'refs/stash'], { okCodes: [0, 1] })).trim() || null
        stashed = true
      }
    }
    // Pop exactly the stash made above (another one may have been pushed meanwhile).
    const restore = async () => {
      const list = (await git(r, ['stash', 'list', '--format=%H']).catch(() => '')).split('\n').filter(Boolean)
      const i = stashSha ? list.indexOf(stashSha) : 0
      const ref = `stash@{${Math.max(i, 0)}}`
      if (i < 0) return `your changes are kept in stash ${stashSha.slice(0, 7)}`
      try {
        await git(r, ['stash', 'pop', ref])
        return null
      } catch {
        return `your changes are kept in ${ref} (${(stashSha || '').slice(0, 7)})`
      }
    }
    try {
      await git(r, args)
    } catch (e) {
      if (stashed) {
        const kept = await restore()
        if (kept) e.message += `\nCould not restore your changes: ${kept}.`
      }
      const inUse = e.message.match(/(?:already (?:checked out|used by worktree) at|is already used by worktree at) '([^']+)'/)
      if (inUse) throw Object.assign(new GitError(say('{ref} is checked out in another worktree:\n{path}', { ref, path: inUse[1] })), { data: { kind: 'in-worktree', path: inUse[1] } })
      if (/would be overwritten|Please commit your changes or stash them/i.test(e.message))
        throw Object.assign(new GitError(say('You have changes that this checkout would overwrite.')), { data: { kind: 'dirty' } })
      throw e
    }
    // Reset with "also delete untracked files": only once the switch worked
    if (a.discard && a.clean) await git(r, ['clean', '-f', '-d'])
    if (stashed) {
      const kept = await restore()
      if (kept) return { switched: true, stashKept: true, stashMessage: `Switched, but ${kept}.`, local } // conflicts: the stash stays for the person to apply
    }
    return { switched: true, stashed, local }
  },
  branchCreate: (r, a) => {
    const name = req(a.name, 'branch name')
    const args = a.checkout ? ['switch', '-c', name] : ['branch', name]
    if (a.start) args.push(req(a.start, 'start point'))
    else if (!a.checkout) args.push('HEAD') // said: Git refuses to start from a branch that shares its name with a tag
    return git(r, args)
  },
  branchRename: async (r, a) => git(r, ['branch', '-m', await plainName(r, req(a.from, 'branch')), req(a.to, 'new name')]),
  branchDelete: async (r, a) => git(r, ['branch', a.force ? '-D' : '-d', await plainName(r, req(a.name, 'branch'))]),
  remoteBranchDelete: (r, a) =>
    git(r, ['push', req(a.remote, 'remote'), '--delete', `refs/heads/${req(a.name, 'branch')}`], net), // in full: never a tag of that name
  setUpstream: async (r, a) =>
    git(r, ['branch', `--set-upstream-to=${req(a.upstream, 'upstream')}`, await plainName(r, req(a.branch, 'branch'))]),
  merge: (r, a) => {
    const args = ['merge']
    if (a.squash) args.push('--squash')
    else if (a.noFf) args.push('--no-ff')
    else if (a.ffOnly) args.push('--ff-only')
    if (a.noCommit && !a.squash) args.push('--no-commit')
    args.push(req(a.ref, 'ref'))
    return git(r, args)
  },
  rebase: (r, a) => git(r, ['rebase', req(a.onto, 'branch')]),
  abort: async (r) => {
    const s = await repoState(r)
    if (!s) throw new GitError(say('nothing to abort'))
    return git(r, [s, '--abort'])
  },
  continue: async (r) => {
    const s = await repoState(r)
    if (!s) throw new GitError(say('nothing to continue'))
    // core.editor=true keeps git from opening an editor for the merge message (GIT_EDITOR too: see editorEnv)
    return git(r, ['-c', 'core.editor=true', s, '--continue'])
  },
  skip: async (r) => {
    const s = await repoState(r)
    if (s !== 'rebase' && s !== 'cherry-pick' && s !== 'revert')
      throw new GitError(say('skip only applies to rebase, cherry-pick or revert'))
    return git(r, [s, '--skip'])
  },
  // noCommit applies the change without committing; a merge commit is picked or reverted against its first parent.
  cherryPick: (r, a) =>
    git(r, ['cherry-pick', ...(a.noCommit ? ['-n'] : []), ...(a.mainline ? ['-m', '1'] : []), req(a.hash, 'hash')]),
  revert: (r, a) =>
    git(r, ['revert', a.noCommit ? '-n' : '--no-edit', ...(a.mainline ? ['-m', '1'] : []), req(a.hash, 'hash')]),
  /** How two refs compare: commits only in `a` (ahead) and only in `b` (behind). */
  aheadBehind: async (r, a) => {
    const [ahead, behind] = (await git(r, ['rev-list', '--left-right', '--count', `${req(a.a, 'first ref')}...${req(a.b, 'second ref')}`])).trim().split(/\s+/).map(Number)
    return { ahead, behind }
  },
  reset: (r, a) => {
    const mode = ['soft', 'mixed', 'hard', 'keep', 'merge'].includes(a.mode) ? a.mode : 'mixed'
    return git(r, ['reset', `--${mode}`, req(a.hash, 'commit')])
  },
  /** A fixup! or squash! commit of the staged changes, for a later autosquash rebase. */
  fixupCommit: (r, a) => git(r, ['commit', `--${a.kind === 'squash' ? 'squash' : 'fixup'}=${req(a.hash, 'commit')}`, '--no-edit']),
  tagCreate: (r, a) => {
    const args = ['tag']
    if (a.message) args.push('-a', '-m', String(a.message))
    args.push(req(a.name, 'tag name'))
    if (a.hash) args.push(req(a.hash, 'commit'))
    return git(r, args)
  },
  tagDelete: async (r, a) => git(r, ['tag', '-d', await plainName(r, req(a.name, 'tag'), 'tags')]),
  tagPush: async (r, a) => git(r, ['push', req(a.remote || 'origin', 'remote'), `refs/tags/${await plainName(r, req(a.name, 'tag'), 'tags')}`], net),

  // a.timeout (s): Repo Overview fetches many at once and gives up on a slow remote sooner
  fetch: (r, a = {}) => git(r, ['fetch', '--all', ...(a.prune === false ? [] : ['--prune'])], a.timeout ? { timeout: Math.min(110, Math.max(10, +a.timeout || 45)) * 1000 } : net),
  pull: (r, a = {}) =>
    git(r, ['pull', a.rebase ? '--rebase' : a.ffOnly ? '--ff-only' : '--no-rebase'], net),
  push: (r, a) => push(r, a),

  stashList: (r) => stashList(r),
  stashSave: (r, a = {}) => {
    const args = ['stash', 'push']
    if (a.untracked) args.push('--include-untracked')
    if (a.keepIndex) args.push('--keep-index')
    if (a.message) args.push('-m', String(a.message))
    return git(r, args)
  },
  stashApply: async (r, a) => {
    const target = await stashTarget(r, a)
    return git(r, ['stash', 'apply', '--index', target]).catch((e) => {
      // conflicts in the files themselves: report them; only an index-only failure retries without --index
      if (!/Conflicts in index|could not restore index|--index/i.test(e.message)) throw e
      return git(r, ['stash', 'apply', target])
    })
  },
  stashPop: (r, a) => git(r, ['stash', 'pop', stashRef(a.ref)]),
  stashDrop: (r, a) => git(r, ['stash', 'drop', stashRef(a.ref)]),
  stashShow: async (r, a) => {
    const target = await stashTarget(r, a)
    return trunc(await git(r, ['stash', 'show', '-p', '--include-untracked', '--no-color', target], { upTo: true }).catch(() => git(r, ['stash', 'show', '-p', '--no-color', target], { upTo: true })))
  },

  worktrees: async (r) => (await worktrees(r)).map((w) => ({ ...w, path: toLocator(w.path) })),
  worktreeAdd: (r, a) => worktreeAdd(r, a),
  worktreeRemove: async (r, a) => {
    const p = reqPath(a.path, 'path')
    const listed = async () => (await worktrees(r)).find((x) => norm(x.path) === norm(p, r)) || null
    const w = await listed()
    if (!w) return { removed: true, alreadyGone: true } // removed elsewhere meanwhile: nothing to do
    if (w.main) throw new GitError(say('The main worktree cannot be removed'))
    const reasons = []
    const done = async (extra = {}) => {
      // Git's own list is the truth: never report success while git still has the worktree.
      let still = await listed()
      if (still?.prunable || (still && !(await fsx.exists(hpath().join(w.path, '.git'))))) {
        await git(r, ['worktree', 'prune']).catch(() => {})
        still = await listed()
      }
      if (still) throw new GitError(say('Git still lists this worktree.') + '\n' + (reasons.join('\n') || say('It may be locked or in use by another program.')))
      // force removes a dirty worktree; only forceBranch deletes an unmerged branch (-D)
      if (a.deleteBranch && w.branch) {
        try {
          await git(r, ['branch', a.forceBranch ? '-D' : '-d', req(w.branch, 'branch')])
          extra.branchDeleted = w.branch
        } catch (e) {
          extra.branchKept = e.message.split('\n')[0]
        }
      }
      return { removed: true, leftover: await fsx.exists(w.path), ...extra }
    }
    // A worktree whose folder is gone or no longer linked ("missing"): drop its stale record.
    // Files left in the folder are not touched.
    if (w.prunable) return done({ pruned: true })

    // A worktree Orca shows as a workspace: let Orca remove it first. It stops the workspace's
    // terminals (on Windows git cannot delete a folder a terminal is still in) and drops it from the sidebar.
    // (Orca's CLI names worktrees on this machine by path; one on a remote host is removed with git there)
    const scan = ORCA && !currentHost() && await listWorkspaces(ORCA)
    if (scan && (scan.scanFailed || scan.rows.some((x) => norm(x.path) === norm(p)))) {
      const cli = ['worktree', 'rm', '--worktree', `path:${p}`, '--json']
      if (a.force) cli.push('--force')
      const res = await runProc(ORCA_BIN, cli, { timeout: 60_000 })
      forgetFocusCaches()
      let out = null
      try {
        out = JSON.parse(res.stdout)
      } catch {}
      const msg = out?.ok ? '' : out?.error?.message || res.stderr.trim()
      if (!a.force && /modified|untracked|dirty|uncommitted|changes/i.test(msg))
        throw new GitError(say('{error}\nTick "Force" to remove it anyway.', { error: msg }))
      if (msg) reasons.push(`Orca: ${msg}`)
      if (!(await listed())) return done({ viaOrca: true })
      // Orca dropped its record (or could not find it) but git still has the worktree: git removes it.
    }
    const args = ['worktree', 'remove']
    if (a.force) args.push('--force')
    if (a.force && w.locked) args.push('--force') // a locked worktree needs it twice
    try {
      await git(r, [...args, p])
    } catch (e) {
      if (!a.force && /modified|untracked|use --force/i.test(e.message)) throw e // the panel offers "remove anyway"
      reasons.push(`git: ${e.message}`)
    }
    return done()
  },
  worktreePrune: (r) => git(r, ['worktree', 'prune', '-v']),
  worktreeLock: (r, a) => git(r, ['worktree', a.unlock ? 'unlock' : 'lock', reqPath(a.path, 'path')]),

  remotes: async (r) => {
    const raw = await git(r, ['remote', '-v'])
    const map = {}
    for (const line of raw.split('\n')) {
      const m = line.match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)$/)
      if (m) (map[m[1]] ||= { name: m[1] })[m[3]] = m[2]
    }
    return Object.values(map)
  },
  remoteAdd: (r, a) => git(r, ['remote', 'add', req(a.name, 'name'), req(a.url, 'url')]),
  remoteRemove: (r, a) => git(r, ['remote', 'remove', req(a.name, 'name')]),
  remoteSetUrl: (r, a) => git(r, ['remote', 'set-url', req(a.name, 'name'), req(a.url, 'url')]),

  configList: (r, a) => configList(r, a),
  configSet: (r, a) => configSet(r, a),
  configUnset: (r, a) => configUnset(r, a),

  ciStatus: (r, a) => ciStatus(r, a),
  pipelines: (r, a) => pipelines(r, a),
  pipeline: (r, a) => pipeline(r, a),
  pipelineJobs: (r, a) => pipelineJobs(r, a),
  jobLog: (r, a) => jobLog(r, a),
  pipelineAct: (r, a) => pipelineAct(r, a),
  readWorkFile: async (r, a) => {
    const p = await workPath(r, a.file)
    const buf = await fsx.read(p)
    if (buf.length > 4 * 1024 * 1024) throw new GitError(say('The file is too large to resolve here'))
    return buf.toString('utf8')
  },
  writeWorkFile: async (r, a) => {
    const p = await workPath(r, a.file)
    const P = hpath()
    await fsx.mkdirp(P.dirname(p))
    await fsx.write(p, String(a.text ?? ''))
    if (a.stage) {
      const top = await fsx.realpath((await paths(r)).toplevel)
      await git(top, ['add', '--', ...onePath(P.relative(top, p).split(P.sep).join('/'))]) // that file only, never a pattern
    }
    return ''
  },
  branchCleanup: async (r) => {
    const head = await headInfo(r)
    let base = (await git(r, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'], { okCodes: [0, 1] })).trim().replace(/^origin\//, '')
    const locals = (await git(r, ['for-each-ref', '--format=%(refname:strip=2)%09%(upstream:track)', 'refs/heads'])).split('\n').filter(Boolean).map((l) => l.split('\t'))
    const names = locals.map(([n]) => n)
    if (!base || !names.includes(base)) base = ['main', 'master', 'develop', 'dev'].find((b) => names.includes(b)) || head.branch
    const keep = new Set([head.branch, base].filter(Boolean))
    const merged = base ? (await git(r, ['branch', '--merged', `refs/heads/${base}`, '--format=%(refname:strip=2)'])).split('\n').filter((b) => b && !keep.has(b)) : []
    const gone = locals.filter(([n, t]) => t === '[gone]' && !keep.has(n)).map(([n]) => n)
    return { base, current: head.branch, merged, gone }
  },
  branchDeleteMany: async (r, a) => {
    const results = []
    for (const name of a.names || []) {
      const n = req(name, 'branch')
      try {
        await git(r, ['branch', a.force?.includes(n) ? '-D' : '-d', n])
        results.push({ name: n, ok: true })
      } catch (e) {
        results.push({ name: n, ok: false, error: e.message.split('\n')[0] })
      }
    }
    return results
  },
  undoInfo: async (r) => {
    if (await repoState(r)) return { blocked: say('Finish or abort the operation in progress first') }
    const raw = await git(r, ['reflog', '-2', `--format=%H${SEP}%gs${SEP}%ct`], { okCodes: [0, 128] }).catch(() => '')
    const [now, prev] = raw.split('\n').filter(Boolean).map((l) => {
      const [hash, subject, time] = l.split(SEP)
      return { hash, subject, time: +time }
    })
    if (!now || !prev) return { blocked: say('Nothing to undo') }
    const s = now.subject
    const base = { what: s, at: now.time, head: now.hash }
    const short = (h) => h.slice(0, 7)
    // checkout: switch back instead of moving any branch
    const co = s.match(/^checkout: moving from (\S+) to (\S+)$/)
    if (co) {
      const from = co[1]
      const isBranch = !from.startsWith('-') && !!(await git(r, ['rev-parse', '--verify', '-q', `refs/heads/${from}`], { okCodes: [0, 1] })).trim()
      const switchTo = isBranch ? from : prev.hash
      return { ...base, to: prev.hash, mode: 'switch', switchTo, detach: !isBranch, description: isBranch ? say('Switches back to {branch}. No branch moves; uncommitted changes go along.', { branch: from }) : say('Checks out {sha} again (detached). No branch moves.', { sha: short(prev.hash) }) }
    }
    // rebase (also pull --rebase): back to where the branch was before it, from the branch's own reflog.
    // "rebase (finish): ..." is the merge backend's; before git 2.26 a plain rebase used the apply backend,
    // which says "rebase finished: ..."
    if (/^(rebase|pull --rebase)\b.*\(finish\)/.test(s) || /^rebase.*\(finish\)/.test(s) || /^(rebase|pull --rebase) finished: /.test(s)) {
      const { branch } = await headInfo(r)
      if (!branch) return { blocked: say('The rebase left HEAD detached; use the Reflog tab to go back') }
      const top = (await git(r, ['reflog', '-1', `--format=%gs`, `refs/heads/${branch}`]).catch(() => '')).trim()
      if (!/rebase/.test(top)) return { blocked: say('Can\'t find where {branch} was before the rebase; use the Reflog tab', { branch }) }
      const to = (await git(r, ['rev-parse', '--verify', '-q', `refs/heads/${branch}@{1}`], { okCodes: [0, 1] })).trim()
      if (!to) return { blocked: say('Can\'t find where {branch} was before the rebase; use the Reflog tab', { branch }) }
      return { ...base, to, mode: 'keep', description: say('{branch} goes back to {sha}, where it was before the rebase. Uncommitted changes are kept.', { branch, sha: short(to) }) }
    }
    if (/^commit/.test(s)) return { ...base, to: prev.hash, mode: 'soft', description: say('The branch goes back to {sha}. The commit\'s changes stay staged, ready to commit again.', { sha: short(prev.hash) }) }
    if (/^(reset|merge|pull)\b/.test(s)) return { ...base, to: prev.hash, mode: 'keep', description: say('The branch goes back to {sha}. Uncommitted changes are kept.', { sha: short(prev.hash) }) }
    return { blocked: say('"{what}" can\'t be undone automatically; use the Reflog tab', { what: s.split(':')[0] }) }
  },
  undoLast: async (r) => {
    const u = await ops.undoInfo(r)
    if (u.blocked) throw new GitError(u.blocked)
    const cur = (await git(r, ['rev-parse', 'HEAD'])).trim()
    if (cur !== u.head) throw new GitError(say('The repository changed meanwhile; look again before undoing'))
    if (u.mode === 'switch') await git(r, ['switch', ...(u.detach ? ['--detach'] : []), u.switchTo])
    else await git(r, ['reset', `--${u.mode}`, u.to])
    return u
  },
  init: async (_r, a) => {
    // a folder not made yet: made first (git runs inside it); the path as given, as every other request uses it
    const dir = reqPath(a.path, 'path')
    await fsx.mkdirp(dir)
    return git(dir, ['init'])
  },
  clone: async (_r, a) => {
    const url = req(a.url, 'url')
    const P = hpath()
    const dir = P.resolve(reqPath(a.path, 'folder'))
    await fsx.mkdirp(P.dirname(dir))
    await git(P.dirname(dir), ['clone', ...(a.recursive ? ['--recurse-submodules'] : []), url, dir], net)
    return toLocator(dir)
  },

  // Hunks: the panel sends a patch made of one file header and one hunk.
  applyPatch: (r, a) => {
    const args = ['apply', '--recount', '--whitespace=nowarn']
    if (a.cached) args.push('--cached')
    if (a.reverse) args.push('--reverse')
    args.push('-')
    return git(r, args, { input: String(a.patch || '') })
  },
  ignore: async (r, a) => {
    // a path from the list (`path`, from the top; `folder` for its folder) is that one name, not a pattern
    const line = a.path != null ? '/' + ignoreLiteral(String(a.path)) + (a.folder ? '/' : '') : String(a.pattern || '').trim()
    if (!line) throw new GitError(say('pattern is required'))
    if (/[\r\n]/.test(line)) throw new GitError(say('one pattern per line, please'))
    const file = hpath().join((await paths(r)).toplevel, '.gitignore')
    // one at a time per file, so two quick calls never both append the same line
    return inFolder(hostKey(file), async () => {
      const cur = await readOrNone(file)
      // appended, never rewritten: a write cut off part way leaves every line that was there
      if (!cur.split(/\r?\n/).includes(line)) await fsx.append(file, (cur && !cur.endsWith('\n') ? '\n' : '') + line + '\n')
      return ''
    })
  },

  blame: async (r, a) => {
    const args = ['blame', '--porcelain']
    if (a.rev) args.push(req(a.rev, 'revision'))
    args.push('--', String(a.file))
    const raw = await git(r, args)
    const meta = {}
    const lines = []
    let cur = null
    for (const l of raw.split('\n')) {
      if (/^[0-9a-f]{40} \d+ \d+/.test(l)) cur = meta[l.slice(0, 40)] ||= { hash: l.slice(0, 40) }
      else if (l.startsWith('\t')) lines.push({ h: cur.hash, t: l.slice(1) })
      else if (cur) {
        const sp = l.indexOf(' ')
        const k = l.slice(0, sp)
        const v = l.slice(sp + 1)
        if (k === 'author') cur.author = v
        else if (k === 'author-time') cur.time = +v
        else if (k === 'summary') cur.summary = v
      }
    }
    return { commits: meta, lines: lines.slice(0, 20000) }
  },
  showFile: async (r, a) => trunc(await git(r, ['show', `${req(a.rev, 'revision')}:${String(a.file)}`])),
  treeFiles: async (r, a) =>
    (await git(r, ['ls-tree', '-r', '--name-only', '-z', req(a.rev, 'revision')])).split('\0').filter(Boolean).slice(0, 20000),

  compare: async (r, a) => {
    // both sides as the commits they are now, first: the list, the counts and the file diffs (a detached
    // one too) are then all of this one comparison, whatever moves meanwhile
    const [ha, hb] = await Promise.all([req(a.a, 'first revision'), req(a.b, 'second revision')].map((v) => git(r, ['rev-parse', '--verify', `${v}^{commit}`]) /* req: no option; rev-parse --end-of-options is git 2.30+ */.then((o) => o.trim(), () => null)))
    const x = ha || req(a.a, 'first revision')
    const y = hb || req(a.b, 'second revision')
    const files = parseNameStatus(await git(r, ['diff', '--name-status', '-M', '-z', x, y]))
    const counts = (await git(r, ['rev-list', '--left-right', '--count', `${x}...${y}`]).catch(() => '0 0')).trim().split(/\s+/)
    return { files, behind: +counts[0] || 0, ahead: +counts[1] || 0, a: ha, b: hb }
  },
  compareFileDiff: async (r, a) =>
    trunc(await git(r, ['diff', '--no-color', '-M', req(a.a, 'first revision'), req(a.b, 'second revision'), '--', ...onePath(String(a.file))], { upTo: true })),

  reflog: async (r) => {
    const raw = await git(r, ['reflog', '-n', '300', `--format=%H${SEP}%gd${SEP}%gs${SEP}%ct`], { okCodes: [0, 128] })
    return raw
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [hash, ref, subject, time] = l.split(SEP)
        return { hash, ref, subject, time: +time }
      })
  },

  bisect: (r, a) => {
    const act = a.action
    if (!['start', 'good', 'bad', 'skip', 'reset'].includes(act)) throw new GitError(say('invalid bisect action'))
    const args = ['bisect', act]
    if (a.rev && act !== 'reset') args.push(req(a.rev, 'revision'))
    return git(r, args)
  },

  cleanPreview: async (r, a) =>
    (await git(r, ['clean', '-n', '-d', ...(a.ignored ? ['-x'] : [])]))
      .split('\n')
      .filter(Boolean)
      .map((l) => l.replace(/^Would remove /, '')),
  clean: (r, a) => git(r, ['clean', '-f', '-d', ...(a.ignored ? ['-x'] : [])]),
  gc: async (r) => {
    await git(r, ['gc', '--quiet'], { timeout: 110_000 })
    return git(r, ['count-objects', '-vH'])
  },

  submodules: async (r) => {
    if (!(await fsx.exists(hpath().join((await paths(r)).toplevel, '.gitmodules')))) return []
    const raw = await git(r, ['submodule', 'status', '--recursive'], { okCodes: [0, 128] })
    const states = { ' ': 'ok', '+': 'changed', '-': 'not initialized', U: 'conflict' }
    return raw
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const m = l.match(/^([ +\-U])([0-9a-f]+) (\S+)(?: \((.*)\))?/)
        return m ? { state: states[m[1]], hash: m[2], path: m[3], describe: m[4] || '' } : null
      })
      .filter(Boolean)
  },
  submoduleUpdate: (r) => git(r, ['submodule', 'update', '--init', '--recursive'], net),

  formatPatch: (r, a) => git(r, ['format-patch', '-1', '--stdout', req(a.hash, 'hash')]),
  rewordLast: async (r, a) => {
    const msg = String(a.message || '')
    if (!msg.trim()) throw new GitError(say('message is empty'))
    const amend = ['commit', '--amend', '--only', '-F', '-']
    if (!a.expect) return git(r, amend, { input: msg })
    // from a commit view: amend only the commit it shows, never the one HEAD moved to since. HEAD is checked
    // again before each try, as a locked index means another command (a commit, maybe) is running meanwhile.
    for (let attempt = 0; ; attempt++) {
      if ((await git(r, ['rev-parse', 'HEAD'])).trim() !== String(a.expect)) throw new GitError(say('That commit is no longer the last one: refresh and try again'))
      try {
        return await gitOnce(r, amend, { input: msg })
      } catch (e) {
        if (attempt >= 4 || !/index\.lock': File exists|Unable to create '.*\.lock'/.test(e.message)) throw e
        await new Promise((res) => setTimeout(res, 250 * (attempt + 1)))
      }
    }
  },
  squashSince: async (r, a) => {
    const base = req(a.base, 'base commit')
    // exit 0 = ancestor; 1 = not (git() rejects on 1 since only 0 is ok)
    const isAncestor = await git(r, ['merge-base', '--is-ancestor', base, 'HEAD']).then(() => true, () => false)
    if (!isAncestor) throw new GitError(say('That commit is not in the current branch, so there is nothing to squash onto it'))
    const msg = String(a.message || '')
    if (!msg.trim()) throw new GitError(say('message is empty'))
    if ((await git(r, ['status', '--porcelain', '--untracked-files=no'])).trim())
      throw new GitError(say('Commit or stash your changes before squashing'))
    const before = (await git(r, ['rev-parse', 'HEAD'])).trim()
    await git(r, ['reset', '--soft', base])
    try {
      return await git(r, ['commit', '-F', '-'], { input: msg })
    } catch (e) {
      await git(r, ['reset', '--soft', before]).catch(() => {}) // put the branch back as it was
      throw e
    }
  },
  conflictText: async (r, a) => {
    const f = String(a.file || '')
    if (!f || f.startsWith('-')) throw new GitError(say('bad file'))
    const stage = (n) => git(r, ['show', `:${n}:${f}`]).catch(() => '')
    const [base, ours, theirs] = await Promise.all([stage(1), stage(2), stage(3)])
    // the three sides as files where git runs (a temp folder there)
    const dir = await fsx.mkdtemp('orca-git-cf-')
    try {
      const P = hpath()
      const p = async (n, t) => (await fsx.write(P.join(dir, n), t), P.join(dir, n))
      const [o, b, t] = await Promise.all([p('ours', ours), p('base', base), p('theirs', theirs)])
      const out = await git(r, ['merge-file', '-p', '--diff3', '-L', 'current', '-L', 'base', '-L', 'incoming', o, b, t], { okCodes: Array.from({ length: 128 }, (_, i) => i) })
      return { text: out, hasBase: !!base }
    } finally {
      await fsx.rm(dir, { recursive: true }).catch(() => {})
    }
  },
  gitLog: async () => CMD_LOG.slice(-100),
  commitCheck: (r) => commitCheck(r),
  rebaseTodo: async (r, a) => {
    const raw = await git(r, ['log', '--reverse', `--format=%H${SEP}%s`, `${req(a.base, 'base')}..HEAD`])
    return raw
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [hash, subject] = l.split(SEP)
        return { hash, subject }
      })
  },
  rebaseInteractive: async (r, a) => {
    const base = req(a.base, 'base')
    const ACTIONS = new Set(['pick', 'squash', 'fixup', 'drop', 'reword'])
    // kept until the rebase is over: a reword after a conflict still needs its message file
    for (const t of a.todo || []) if (!ACTIONS.has(t.action) || !/^[0-9a-f]{7,40}$/.test(t.hash)) throw new GitError(say('invalid rebase plan'))
    if (!(a.todo || []).length) throw new GitError(say('nothing to rebase'))
    // kept where git runs (this machine or the remote host) until the rebase is over
    const P = hpath()
    const dir = await fsx.mkdtemp('orca-git-rebase-')
    const q = (p) => '"' + p.replace(/\\/g, '/') + '"'
    try {
      let n = 0
      const lines = []
      for (const t of a.todo) {
        const msg = t.action === 'reword' ? String(t.message || '').trim() : ''
        if (t.action !== 'reword') lines.push(`${t.action} ${t.hash}`)
        else if (!msg) lines.push(`pick ${t.hash}`)
        else {
          const mf = P.join(dir, `msg${n++}.txt`)
          await fsx.write(mf, msg + '\n')
          lines.push(`pick ${t.hash}\nexec git commit --amend --allow-empty -F ${q(mf)}`)
        }
      }
      const file = P.join(dir, 'todo.txt')
      await fsx.write(file, lines.join('\n') + '\n')
      // Git runs the sequence editor with the todo file's path; it copies our plan over it.
      if (currentHost()) {
        // on a remote host git's own sh does it: no Node there
        return await git(r, ['-c', `sequence.editor=cp ${q(file)}`, '-c', 'core.editor=true', 'rebase', '-i', base])
      }
      const script = P.join(dir, 'seq-editor.cjs')
      await fsx.write(script, "require('fs').copyFileSync(process.env.ORCA_GIT_TODO, process.argv[2])\n")
      return await git(r, ['-c', `sequence.editor=${q(process.execPath)} ${q(script)}`, '-c', 'core.editor=true', 'rebase', '-i', base], {
        env: { ELECTRON_RUN_AS_NODE: '1', ORCA_GIT_TODO: file }
      })
    } finally {
      if (!(await repoState(r).catch(() => null))) await fsx.rm(dir, { recursive: true }).catch(() => {})
    }
  }
}

const READ_ONLY_OPS = new Set(['fileStatus', 'pipeline', 'fileImage', 'fileText', 
  'status', 'diff', 'log', 'commitShow', 'commitFileDiff', 'refs', 'worktrees', 'stashList', 'stashShow', 'remotes',
  'configList', 'blame', 'showFile', 'treeFiles', 'compare', 'compareFileDiff', 'reflog', 'cleanPreview', 'submodules',
  'aheadBehind', 'rebaseTodo', 'lastMessage', 'formatPatch', 'ciStatus', 'pipelines', 'pipelineJobs', 'jobLog', 'readWorkFile', 'branchCleanup', 'undoInfo', 'conflictText', 'gitLog', 'commitCheck'
])
const NO_REPO_OK = new Set(['configList', 'configSet', 'configUnset', 'init', 'clone'])

let ORCA = null
// Round 9v, part 7: the "What's new" card in the tab, shown once to someone who used an older version. Stored:
// { seen: the version last started, closed: the cards closed }. Before this version nothing of it was kept, so an
// older version is known by what it left in the plugin's storage (any key 0.29.8 and before wrote); with none of that,
// or no storage at all, it is a new install or cannot be told, and the card is not shown. Starting writes nothing, but
// whatsNew.v1 is written before any other key, so a new install that keeps something and starts again stays new.
const WHATS_NEW_KEY = 'whatsNew.v1'
const WHATS_NEW_CARD = 'tab-layout-1' // this card: Settings is a tab, Repo Overview the first tab, the MR bar
const WHATS_NEW_VERSION = '0.30.0' // the version this card is about: its title and its release link, whatever runs later
// every key main's worker (0.29.8) can leave
const OLD_KEYS = ['servers.v1', 'serverScans.v1', 'ui.lang', 'tabSecret.v1', 'reviews.known.v1', 'forge.facts', 'httpLogin.v1', 'ai.models']
let whatsNewReady = null
function pluginVersion() {
  if (process.env.GITX_VERSION) return process.env.GITX_VERSION // the tests: "an update" to another version
  try {
    return JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')).version || ''
  } catch {
    return ''
  }
}
async function whatsNewStart() {
  if (!ORCA?.host.has('storage.get') || !ORCA.host.has('storage.set')) return { show: false }
  const version = pluginVersion()
  const kept = await storageGetToChange(WHATS_NEW_KEY)
  let upgraded
  if (kept && typeof kept === 'object') upgraded = !!kept.seen && kept.seen !== version
  else upgraded = (await Promise.all(OLD_KEYS.map((k) => storageGetToChange(k)))).some((v) => v != null)
  const closed = Array.isArray(kept?.closed) ? kept.closed.filter((c) => typeof c === 'string').slice(-20) : []
  if (!kept && !upgraded && !closed.includes(WHATS_NEW_CARD)) closed.push(WHATS_NEW_CARD) // a new install had these changes from the start
  // a card not yet closed stays due after an update until it is closed, also across restarts
  const due = Array.isArray(kept?.due) ? kept.due.filter((c) => typeof c === 'string' && !closed.includes(c)) : []
  if (upgraded && !closed.includes(WHATS_NEW_CARD) && !due.includes(WHATS_NEW_CARD)) due.push(WHATS_NEW_CARD)
  return { seen: version, closed, due, unsaved: true } // written when the panel first asks or before another key
}
async function whatsNewSave() {
  const st = whatsNewReady && (await whatsNewReady)
  if (!st?.unsaved) return
  st.unsaved = false
  await ORCA?.host.call('storage.set', { key: WHATS_NEW_KEY, value: { seen: st.seen, closed: st.closed, due: st.due } }).catch(() => {})
}

/**
 * The panel names a repository on a remote host by a locator ("ssh://host/path"), in `repo`, `path`
 * or an argument. Unwrap them to plain paths there and say which host the request runs on.
 */
const MANY_HOSTS = new Set(['repos.tagPatterns', 'repos.tagPlan', 'repos.tagApply', 'reviews.checkout'])
function unwrapRequest(input) {
  let host
  const strip = (v) => {
    if (!isLocator(v)) return v
    const l = parseLocator(v)
    if (host !== undefined && host !== l.host) throw new GitError(say('One request cannot work on two machines at once'))
    host = l.host
    return l.path
  }
  const level = (o) =>
    o && typeof o === 'object' && !Array.isArray(o)
      ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.map(strip) : strip(v)]))
      : o
  let out = level(input)
  if (out?.args) out = { ...out, args: level(out.args) }
  return { host: host ?? null, input: out }
}

export default function activate(orca) {
  // Orca accepts only plain JSON answers: a field left undefined (or NaN) made it refuse the whole reply
  // ("answered with a non-JSON value"). Every handler's answer is made plain JSON on the way out.
  const handle = orca.panels.handle.bind(orca.panels)
  const MAX_ANSWER = 960 * 1024
  const MAX_TOTAL = 48 * 1024 * 1024
  // Oversized answers wait here for the panel to fetch their remaining parts (answer.part)
  const parts = new Map() // id -> { chunks, at, sent }
  let partSeq = 0
  const chunkAnswer = (text) => {
    const now = Date.now()
    for (const [k, v] of parts) if (now - v.at > 120_000) parts.delete(k)
    const chunks = []
    // each part must stay under the limit once JSON-encoded as a string (escapes, multi-byte characters)
    for (let i = 0, n = 300_000; i < text.length; ) {
      const piece = text.slice(i, i + n)
      if (Buffer.byteLength(JSON.stringify(piece)) > MAX_ANSWER - 1024 && n > 1024) {
        n = n >> 1
        continue
      }
      chunks.push(piece)
      i += piece.length
    }
    const id = `${now.toString(36)}.${++partSeq}`
    parts.set(id, { chunks, at: now, sent: new Set() })
    return { __parts: { id, count: chunks.length }, part: chunks[0] }
  }
  const tooLarge = (name, raw, text) => {
    const mb = (Buffer.byteLength(text) / 1048576).toFixed(1)
    const op = name === 'git' ? raw?.op : name
    if (op === 'refs') return say('The repository has too many branches and tags to show ({mb} MB)', { mb })
    if (op === 'status') return say('The answer was too large to show ({mb} MB). If the repository has many new files, add their folder (build output, node_modules…) to .gitignore.', { mb })
    return say('The answer was too large to show ({mb} MB)', { mb })
  }
  handle('answer.part', ({ id, index } = {}) => {
    const p = parts.get(id)
    if (!p || !Number.isInteger(index) || index < 1 || index >= p.chunks.length) throw new GitError(say('That answer is no longer available; refresh'))
    p.at = Date.now()
    const part = p.chunks[index]
    if (p.sent.add(index).size === p.chunks.length - 1) parts.delete(id)
    return { part }
  })
  orca = {
    ...orca,
    panels: {
      ...orca.panels,
      handle: (name, fn) =>
        handle(name, async (raw) => {
          // a request about repositories on several machines (Repo Overview) runs each one where it is
          const { host, input } = MANY_HOSTS.has(name) ? { host: null, input: raw } : unwrapRequest(raw)
          const r = await onHost(host, () => fn(input))
          if (r === undefined) return null
          const text = JSON.stringify(r)
          // Orca refuses answers over 1 MiB (counted in UTF-8 bytes) and the whole page breaks. A big but
          // valid answer (refs of a repository with ~20k tags) goes over in parts the panel joins again;
          // only an answer beyond MAX_TOTAL is refused, with a message that says what made it big.
          if (Buffer.byteLength(text) <= MAX_ANSWER) return JSON.parse(text)
          if (Buffer.byteLength(text) > MAX_TOTAL) throw new GitError(tooLarge(name, raw, text))
          return chunkAnswer(text)
        })
    }
  }
  ORCA = orca
  factsReady = loadFacts().catch(() => {})
  whatsNewReady = whatsNewStart().catch(() => null)
  // The background polls (Repo Overview, reviews) wait a minute or so after Orca starts, when it is busiest. What needs
  // their answers starts them at once: Repo Overview, a status bar command. Any other request from the panel (it is
  // open: its first page is loading) starts them about 10 s later, so they do not slow that first page. MR / PR is one
  // of those: the panel asks reviews.list itself as it loads, and that answer does not wait for the poll.
  // Orca's `orca` and its parts are frozen: wrapped in a new object of our own, never assigned to.
  const wakers = [] // (ms) => start that poll within ms
  const wakePolls = (ms) => wakers.forEach((w) => w(ms))
  const NEEDS_POLLS = /^repos\.overview$/
  {
    const handle = orca.panels.handle.bind(orca.panels)
    const register = orca.commands.register.bind(orca.commands)
    orca = {
      ...orca,
      panels: { ...orca.panels, handle: (name, fn) => handle(name, (...a) => (wakePolls(NEEDS_POLLS.test(name) ? 0 : 10_000), panelAsk.run(true, () => fn(...a)))) },
      commands: { ...orca.commands, register: (name, fn) => register(name, (...a) => (wakePolls(0), fn(...a))) }
    }
  }
  // first: when the first poll runs; then every `every`. The next ones count from the first, not from the start.
  const startPoll = (poll, first, every) => {
    let started = false
    let due = Date.now() + first
    const run = () => {
      if (started) return
      started = true
      clearTimeout(timer)
      setInterval(poll, every)
      poll()
    }
    let timer = setTimeout(run, first)
    wakers.push((ms) => {
      if (started || Date.now() + ms >= due) return
      if (!ms) return run()
      clearTimeout(timer)
      due = Date.now() + ms
      timer = setTimeout(run, ms)
    })
  }
  // tests: GITX_FIRST_POLL ms (both polls); otherwise 60-90 s after the start, a little apart and not on the same second each time
  const firstPoll = (min) => (process.env.GITX_FIRST_POLL ? +process.env.GITX_FIRST_POLL : min + Math.random() * 20_000)
  orca.panels.handle('git', async (input) => {
    const { op, repo } = input || {}
    const args = input?.args || {}
    const fn = ops[op]
    if (!fn) throw Object.assign(new Error(say('unknown operation: {op}', { op })), { code: 'invalid_params' })
    const scopeGlobal = args.scope === 'global'
    if (!repo && !(NO_REPO_OK.has(op) && (scopeGlobal || op === 'init' || op === 'clone')))
      throw new GitError(say('no repository selected'))
    if (args.fresh) shortMemo.clear(), laterPages.clear() // an explicit Refresh: nothing from the short cache
    if (READ_ONLY_OPS.has(op)) return fn(repo, args)
    // Anything that may change the repository: drop the shared short-lived answers before and after.
    shortMemo.clear()
    try {
      return await fn(repo, args)
    } finally {
      shortMemo.clear()
    }
  })

  // Find the repository for the focused Orca workspace, plus every local workspace for the picker.
  // The repository the status bar last showed: what the person sees when they press it, used when
  // the focused workspace cannot be told apart at that moment (no terminal yet, same name and branch).
  let lastRepo = null
  let lastGitRepo = null // the last focused workspace that was a repository (its status read): where MR / PR opens from a plain folder
  async function resolveFocused(withNames = false) {
    const { rows, scanFailed } = await listWorkspaces(orca)
    let workspaces = rows
    if (withNames) workspaces = await namedWorkspaces(orca, rows)
    else {
      // what is known of plain folders already, without waiting; the rest is looked at in the background,
      // so the picker can leave them out when it opens (asking for names there would only come after)
      workspaces = await quickPlain(rows)
      // only folders not judged yet or changed since; the named read (the menu) refreshes the rest
      pool(rows.filter((w) => !w.repoName && localFolder(w)), 4, (w) => plainFolder(w, { onlyNew: true }).catch(() => {})).catch(() => {})
    }
    let focused = null
    let unknown = false // Orca names a workspace, and it is none of these
    let ctx = null
    try {
      ctx = await orca.host.call('workspace.readContext', {})
    } catch {}
    if (ctx) {
      // A paired workspace can have no desktop terminal. Prefer a unique id and
      // avoid another CLI call when the workspace list already gives the path.
      // After a failed scan the old list cannot tell whether a paired or WSL row is still reachable.
      const named = ctx.workspaceId ? workspaces.filter((w) => w.id === ctx.workspaceId || w.identityId === ctx.workspaceId) : []
      const hits = scanFailed ? named.filter((w) => !w.hostId?.startsWith('runtime:')) : named
      const unclear = rows.elsewhere?.has(ctx.workspaceId) || (hits.length > 0 && hits.length < named.length)
      if (hits.length === 1 && !unclear) focused = hits[0].path
      if (!focused && !unclear && ctx.terminals?.length) {
        const map = await terminalWorktrees()
        focused = ctx.terminals.map((t) => map[t.id]).find((p) => p && (!hits.length || hits.some((w) => w.path === p))) || null
      }
      // Only older hosts without an id need the name fallback, and only with a fresh list:
      // a new workspace can reuse an old one's name and branch.
      if (!focused && !ctx.workspaceId && !scanFailed) {
        const hits = workspaces.filter((w) => w.name === ctx.displayName && w.branch === ctx.branch)
        if (hits.length === 1) focused = hits[0].path
      }
      unknown = !focused && !!ctx.workspaceId
    }
    if (focused) lastRepo = focused
    else if (scanFailed) return { focused, workspaces, unknown, unresolved: true, error: WORKSPACES_UNAVAILABLE }
    return { focused, workspaces, unknown }
  }
  /** The repository a status bar item opens: the focused one, else the last one shown, unless Orca names another workspace. */
  async function barRepo() {
    const { focused, unknown } = await resolveFocused().catch(() => ({}))
    return focused || (unknown ? null : lastRepo)
  }
  orca.panels.handle('repo.resolve', (input) => resolveFocused(!input?.focusOnly))

  // servers: list, add, change, remove, and the repositories found on them
  orca.panels.handle('servers.repos', ({ refresh } = {}) => serverRepos({ refresh: !!refresh, wait: refresh ? 20_000 : 1500 }))
  orca.panels.handle('servers.list', () => serverList())
  orca.panels.handle('servers.add', (input = {}) => serverAdd(input))
  orca.panels.handle('servers.update', async ({ id, roots, hidden } = {}) => {
    await serverUpdate(req(id, 'server'), { roots, hidden })
    return serverList()
  })
  orca.panels.handle('servers.remove', async ({ id } = {}) => {
    if ((await sshTargets()).some((t) => t.id === id)) throw new GitError(say('This server comes from Orca\'s SSH hosts: remove it in Orca\'s settings, or hide it here'))
    await serverUpdate(req(id, 'server'), { remove: true })
    return serverList()
  })
  orca.panels.handle('servers.sshAliases', () => sshAliasChoices())

  // Status bar: "⎇ branch ↑1 ↓2 • 3" for the focused worktree; pressing it opens Git Control in a tab.
  // A status bar command's answer is not shown by Orca (stablyai/orca PluginStatusBarItems.tsx ignores it), and one
  // that throws shows only "Could not run the plugin command.". So what the person must know goes in a
  // notification, and a command never throws: the text it returns is the same, for the log and the tests.
  const tell = async (text) => {
    orca.log(`status bar: ${text}`)
    if (orca.host.has('notifications.show')) await orca.host.call('notifications.show', { title: 'Git Control', body: text }).catch(() => {})
    return text
  }
  // what the status bar commands tell when there is nothing to open, in the chosen language (round 9v)
  const NO_FOCUS = () => tr('No Git repository is known for the focused workspace. Focus a repository workspace, then try again.')
  const NO_REPO_IN_TIME = () => tr('No repository answered in time. Focus a repository workspace, then try again.')
  let walkCut = false // the last fallback walk stopped because a server gave no answer, not because there is no repository
  const NO_REPO_OPEN = () => tr('No Git repository is open in Orca. Add one as a workspace, then try again.')
  /** What a status bar command says when it failed: short, and what to do. */
  const commandError = (e, target) => {
    const msg = String(e?.message || e || '')
    const host = target && isLocator(target) ? parseLocator(target).host : null
    if (msg === WORKSPACES_UNAVAILABLE) return trSaid(msg)
    if (e instanceof HostError || /timed out|Could not reach/i.test(msg))
      return host ? tr('The server {host} did not answer. Check that it is on and that ssh reaches it, then try again.', { host }) : tr('The server did not answer. Check that it is on and that ssh reaches it, then try again.')
    // the panel shows Git's own words for such a folder, no advice of its own: the command to run is said here
    if (/dubious ownership|safe\.directory/i.test(msg)) {
      const cmd = msg.match(/git config --global --add safe\.directory \S.*$/m)?.[0].trim()
      const run = cmd ? `"${cmd}"` : tr('git config --global --add safe.directory with its path')
      return host ? tr('Git refuses this folder because another user owns it. If you trust it, run {cmd} on {host}, then try again.', { cmd: run, host }) : tr('Git refuses this folder because another user owns it. If you trust it, run {cmd}, then try again.', { cmd: run })
    }
    if (/not a git repository|must be run in a work tree/i.test(msg)) return host ? tr('Git cannot read this folder as a repository. Run "git status" in it on {host} to see why.', { host }) : tr('Git cannot read this folder as a repository. Run "git status" in it to see why.')
    return tr('Git Control did not open: {error}', { error: trSaid(msg).split('\n')[0].slice(0, 200) })
  }
  const barCommand = (name, fn) =>
    orca.commands.register(name, async () => {
      let target = null
      try {
        return await fn((t) => (target = t))
      } catch (e) {
        orca.log(`${name}: ${e?.message || e}`)
        return tell(commandError(e, target))
      }
    })
  /** The focused folder as a status bar command sees it: a repository, a folder with repositories inside, or plain. */
  const folderKind = (p) => inRepo(p, async (d) => {
    const inside = await reposInside(d)
    // plain only when Git said just "no repository" and nothing is inside: its owner, a damaged .git or a folder
    // gone is 'other', and opening it then says what Git said
    return inside.isRepo ? 'repo' : inside.children.length ? 'parent' : inside.plain ? 'plain' : 'other'
  }).then((kind) => (kind === 'repo' && (lastGitRepo = p), kind))
  /**
   * Where MR / PR and Repo Overview open when the focused folder holds no repository (they show every repository
   * anyway): the repository used last, else the first workspace that is one. Each opens in its own host.
   */
  const FALLBACK_MS = +process.env.GITX_FALLBACK_MS || 5000
  async function fallbackRepo(near) {
    const { rows } = await listWorkspaces(orca)
    // the repository used last, while Orca still lists its workspace (a removed worktree or closed workspace is forgotten)
    if (lastGitRepo && rows.some((w) => w.path === lastGitRepo)) return lastGitRepo
    lastGitRepo = null
    // the focused folder's host first (it has just answered), then this computer, then the other servers
    const hostOf = (p) => (isLocator(p) ? parseLocator(p).host : null)
    const here = near ? hostOf(near) : null
    const rank = (w) => (hostOf(w.path) === here ? 0 : hostOf(w.path) === null ? 1 : 2)
    const order = rows.filter((w) => w.path && w.path !== near).map((w, i) => ({ w, i })).sort((a, b) => rank(a.w) - rank(b.w) || a.i - b.i).map((x) => x.w)
    walkCut = false
    const failed = new Set() // a host that failed once in this walk is not asked again
    const end = Date.now() + FALLBACK_MS // at most about 5 s in all: a server that is off must not hold the click
    for (const w of order) {
      const host = hostOf(w.path)
      if (failed.has(host)) continue
      if (!host && (await quickPlain([w]))[0].plain) continue
      const left = end - Date.now()
      if (left <= 0) {
        walkCut = true
        break
      }
      let timer
      const verdict = await Promise.race([
        inRepo(w.path, (d) => paths(d)).then(
          () => 'repo',
          (e) => (host && (e instanceof HostError || /timed out|Could not reach/i.test(e.message)) ? 'down' : 'no')
        ),
        new Promise((r) => (timer = setTimeout(() => r('down'), left)))
      ])
      clearTimeout(timer)
      if (verdict === 'repo') return w.path
      if (verdict === 'down') failed.add(host)
    }
    walkCut ||= failed.size > 0
    return null
  }
  /** The folder a cross-repository view (MR / PR, Repo Overview) opens in. */
  // anyFocus: Repo Overview does not depend on the focus, so a workspace Orca names but Git Control cannot see
  // falls back too; MR / PR then opens nothing (wsl-focus)
  async function viewRepo(setTarget, { anyFocus = false } = {}) {
    const repo = await barRepo()
    if (!repo && !anyFocus) return null
    if (repo) {
      setTarget(repo)
      if ((await folderKind(repo)) !== 'plain') return repo
    }
    const other = await fallbackRepo(repo)
    if (other) setTarget(other)
    return other
  }
  barCommand('openGraph', async (setTarget) => {
    const repo = await barRepo()
    if (!repo) return tell(NO_FOCUS())
    setTarget(repo)
    if ((await folderKind(repo)) === 'plain') return tell(tr('This folder holds no Git repository. Focus a repository workspace, then click Git again.'))
    await openTabRetry(repo)
    return tr('Opened Git Control')
  })
  // Opening the tab goes through Orca's CLI, which can miss once while Orca is busy: try again.
  async function openTabRetry(repo) {
    try {
      return await inRepo(repo, (p) => openGraphTab(p))
    } catch (e) {
      orca.log(`Git Control tab did not open (${e.message}); trying again`)
      await new Promise((res) => setTimeout(res, 400))
      return inRepo(repo, (p) => openGraphTab(p))
    }
  }
  let lastBar = ''
  let barBusy = false // a slow git must not pile up overlapping polls
  async function updateStatusBar() {
    if (barBusy || !orca.host.has('statusBar.update')) return false
    barBusy = true
    try {
      return await updateStatusBarOnce()
    } finally {
      barBusy = false
    }
  }
  // The Git item never disappears: when the focused worktree cannot be told (no terminal yet, two
  // workspaces with the same name) it reads just "Git"; when git is busy or slow (another tool holds
  // the index) the last good text stays. Orca can drop items (window reload), so it is re-sent each minute.
  let lastGood = null // { repo, item }
  let lastSent = 0
  async function updateStatusBarOnce() {
    const plain = { id: 'branch', text: 'Git', tone: 'neutral', tooltip: tr('Open Git Control'), visible: true }
    let item = plain
    let focused = null
    try {
      focused = (await resolveFocused()).focused
    } catch {}
    if (focused) {
      try {
        const st = await inRepo(focused, (p) => status(p, { untracked: 'normal' })) // a count is enough: no walk into new folders (round 9u, part 5, F: files, the Commit tab's number)
        lastGitRepo = focused
        const parts = [st.branch || tr('detached {sha}', { sha: (st.oid || '').slice(0, 7) })]
        if (st.ahead) parts.push(`↑${st.ahead}`)
        if (st.behind) parts.push(`↓${st.behind}`)
        if (st.files.length) parts.push(`• ${st.files.length}`)
        const conflicts = st.files.some((f) => f.conflict)
        item = {
          ...plain,
          text: parts.join(' '),
          tone: conflicts || st.state ? 'warning' : 'neutral',
          tooltip: `${path.posix.basename(String(st.toplevel).replace(/\\/g, '/'))}${st.state ? ` · ${opInProgress(st.state)}` : ''}
${tr('Click to open Git Control')}`
        }
        lastGood = { repo: focused, item }
      } catch {
        if (lastGood?.repo === focused) item = lastGood.item
      }
    }
    const key = JSON.stringify(item)
    if (key === lastBar && Date.now() - lastSent < 60_000) return false
    const changed = key !== lastBar
    lastBar = key
    lastSent = Date.now()
    try {
      await orca.host.call('statusBar.update', item)
    } catch {}
    return changed
  }
  // Poll every 4 s while things change; slow down to 15 s while nothing does.
  let barDelay = 4000
  let barTimer = null
  const scheduleBar = () => {
    clearTimeout(barTimer)
    barTimer = setTimeout(async () => {
      const changed = await updateStatusBar().catch(() => false)
      barDelay = changed ? 4000 : Math.min(15_000, Math.round(barDelay * 1.5))
      scheduleBar()
    }, barDelay)
  }
  // Orca's own texts (status bar, notifications, terminal titles) in the language chosen in Git Control
  storageGet('ui.lang').then((l) => setLang(l), () => {}).finally(() => updateStatusBar())
  scheduleBar()
  /** The language changed: the status bar items again, in it. */
  function relabel() {
    lastBar = ''
    updateStatusBar().catch(() => {})
    pollRepos().catch(() => {})
    pollReviews().catch(() => {})
  }

  // Orca keeps editor tabs per workspace, so the Git Control tab cannot follow the person from one
  // workspace to the next. Instead, each workspace they switch to gets its own Git Control tab:
  // - they were looking at Git Control when they switched: it opens and comes to the front;
  // - they were on anything else (a file, a terminal): it opens in the background once per Orca
  //   session, so their tab stays in front (closing it there is respected until Orca restarts).
  const keepOpen = async () => {
    try {
      return (await orca.host.call('settings.get', {})).settings.keepGraphOpen === true
    } catch {
      return false
    }
  }
  // Each Git Control tab reports when it is shown or hidden. Switching workspaces hides the old one a
  // moment before Orca reports the switch, so "was on Git Control" also covers a tab hidden just now.
  const SWITCH_WINDOW = 3000
  let graphShown = false
  let graphHiddenAt = 0
  orca.panels.handle('graph.visible', ({ visible } = {}) => {
    if (graphShown && !visible) graphHiddenAt = Date.now()
    graphShown = !!visible
    return { ok: true }
  })
  const graphOpenedIn = new Set()
  let lastFocused = null
  let opening = Promise.resolve()
  // Older Orca builds have no worker events; the rest of the plugin works without them.
  orca.events?.on?.('workspace.changed', (event) => {
    termCache = null
    forgetOpenedRemotes(event?.context?.workspaceId) // another workspace: its remotes are read again, and the servers' (their file times cannot be seen)
    pairedServers.forget(60_000) // a server paired or removed shows as a workspace change too: asked again, at most once a minute as before
    const id = event?.context?.workspaceId
    // Keep a fresh list only for one known local or SSH row, and only without WSL environments: a paired
    // or WSL workspace id can repeat across servers, and a changed WSL mapping can add rows with that id.
    const hits = id ? wsCache?.list?.filter((w) => w.id === id || w.identityId === id) || [] : []
    if (hits.length !== 1 || hits[0].hostId?.startsWith('runtime:') || wslEnvironments) wsCache = null
    barDelay = 4000
    updateStatusBar()
    scheduleBar()
    // Read before awaiting anything: the new workspace's own tab may report itself shown meanwhile.
    const wasOnGraph = graphShown || Date.now() - graphHiddenAt < SWITCH_WINDOW
    opening = opening.then(async () => {
      if (!(await keepOpen())) return
      const { focused } = await resolveFocused()
      if (!focused) return
      const key = focused.replace(/\\/g, '/').toLowerCase()
      // The event also fires when terminals open or close; only a real switch counts.
      const switched = lastFocused !== null && lastFocused !== key
      lastFocused = key
      if (switched && wasOnGraph) {
        graphOpenedIn.add(key)
        graphHiddenAt = 0
        return inRepo(focused, (p) => openGraphTab(p, { focus: true })).catch((e) => orca.log(`Git Control tab not focused: ${e.message}`))
      }
      // Not on Git Control: leave the new project alone.
    })
    return opening
  })

  const agentSetting = async () => {
    try {
      return (await orca.host.call('settings.get', {})).settings.aiAgent || 'claude'
    } catch {
      return 'claude'
    }
  }
  // reviews have their own setting (aiReviewAgent) and follow the main one when it is empty
  const reviewAgentSetting = async () => {
    try {
      return (await orca.host.call('settings.get', {})).settings.aiReviewAgent || (await agentSetting())
    } catch {
      return 'claude'
    }
  }
  // The model kept for each agent, apart for commit messages and reviews: { commit: { claude: 'opus' }, review: {} }
  const keptModels = async () => {
    const v = await storageGet('ai.models')
    const side = (x) => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(([k, m]) => AI[k] && typeof m === 'string' && MODEL_ID.test(m)))
    return { commit: side(v?.commit), review: side(v?.review) }
  }
  /**
   * The agent and model a request answers with: the ones it names (a model as given, '' for the default), else the
   * kept ones. Explain, a conflicting file and a merge request's text use the commit message's model of that agent.
   */
  const pickAgent = async (input, use = 'commit') => {
    const id = AI[input?.agent] ? input.agent : use === 'review' ? await reviewAgentSetting() : await agentSetting()
    const model = input?.model !== undefined ? modelId(input.model) : (await keptModels())[use][id] || ''
    return { id, model }
  }
  orca.panels.handle('ai.commitMessage', async (input = {}) => aiCommitMessage(reqPath(input.repo, 'repo'), await pickAgent(input), { instructions: input.instructions, scope: input.scope }))
  // What the Model picker offers for an agent; asked when a dialog shows that agent, kept for the day
  orca.panels.handle('ai.models', async ({ agent, fresh } = {}) => {
    if (!AI[agent]) throw new GitError(say('Unknown agent'))
    if (fresh) modelLists.delete(agent)
    return agentModels(agent)
  })
  // The panel's language, chosen in Git Control itself (the globe at the top right) and kept in the plugin's own storage
  orca.panels.handle('ui.language', async (input) => {
    const lang = input?.lang
    if (typeof lang === 'string' && /^[a-zA-Z-]{2,10}$/.test(lang)) await storageSet('ui.lang', lang).catch(() => {})
    const now = (await storageGet('ui.lang')) || null
    // what Orca shows (the status bar, later notifications) in the same language, at once
    if (setLang(now)) relabel()
    return { lang: now }
  })
  orca.panels.handle('ai.settings', async (input) => {
    const agent = input?.agent
    if (input?.fresh) forgetAgents()
    if (agent && AI[agent]) await orca.host.call('settings.set', { key: input.review ? 'aiReviewAgent' : 'aiAgent', value: agent }).catch(() => {})
    // a model chosen for that agent ('' is its default), checked here as well as in the panel
    if (agent && AI[agent] && input.model !== undefined) {
      const model = modelId(input.model)
      const kept = await keptModels()
      const side = kept[input.review ? 'review' : 'commit']
      if (model) side[agent] = model
      else delete side[agent]
      await storageSet('ai.models', kept)
    }
    const available = {}
    await Promise.all(
      Object.entries(AI).map(async ([k, v]) => {
        const prog = await agentProgram(v)
        available[k] = !!prog && (await runProc(prog.bin, ['--version'], { timeout: 8000, env: prog.env })).code === 0
      })
    )
    const settings = await orca.host.call('settings.get', {}).then((r) => r.settings).catch(() => ({}))
    return {
      agent: settings.aiAgent || 'claude',
      reviewAgent: settings.aiReviewAgent || settings.aiAgent || 'claude',
      models: await keptModels(),
      agents: Object.entries(AI).map(([id, v]) => ({ id, name: v.name, available: available[id] }))
    }
  })
  orca.panels.handle('ai.explain', async (input = {}) => aiExplain(input, await pickAgent(input)))
  orca.panels.handle('ai.resolveFile', async (input = {}) => aiResolveFile(reqPath(input.repo, 'repo'), req(input.file, 'file'), await pickAgent(input)))
  orca.panels.handle('ai.resolve', async ({ repo } = {}) => aiResolve(orca, reqPath(repo, 'repo'), await agentSetting()))
  orca.panels.handle('repo.ignoreGraphFiles', async ({ repo } = {}) => ignoreGraphFiles(reqPath(repo, 'repo')).then(() => ({ ok: true })))
  orca.panels.handle('mr.info', async ({ repo, target, source, defaultTarget } = {}) => {
    shortMemo.delete(hostKey('head|' + repo)) // the dialog opens right after a checkout
    remoteMemo.delete(hostKey(`rf|${repo}|${configStamp(repo)}`)) // and names where the push goes: read now
    return mrInfo(reqPath(repo, 'repo'), target, source, { defaultTarget: !!defaultTarget })
  })
  orca.panels.handle('mr.branch', ({ repo } = {}) => mrBranch(reqPath(repo, 'repo')))
  orca.panels.handle('mr.create', async (input = {}) => {
    shortMemo.clear()
    return mrCreate(reqPath(input.repo, 'repo'), input)
  })
  orca.panels.handle('mr.people', async ({ repo, query } = {}) => mrPeople(reqPath(repo, 'repo'), { query }))
  orca.panels.handle('mr.setup', async ({ repo, step } = {}) => mrSetup(orca, reqPath(repo, 'repo'), { step }))
  orca.panels.handle('reviews.list', ({ repo, fresh, quick } = {}) => {
    if (fresh) laterPages.clear(), forgetRemotes() // the Refresh button: the approvals' later pages too, and the remotes again
    return reviewsList(orca, repo, { fresh, quick: !!quick })
  })
  // Show more under All: the next page of merged ones only
  orca.panels.handle('reviews.moreMerged', ({ repo, page } = {}) => reviewsList(orca, repo, { page, mergedOnly: true }))
  orca.panels.handle('ai.review', async (input = {}) => aiReview(input, await pickAgent(input, 'review')))
  orca.panels.handle('ai.reviewLocal', async (input = {}) => aiReviewLocal(reqPath(input.repo, 'repo'), input, await pickAgent(input, 'review')))
  orca.panels.handle('reviews.act', (input = {}) => reviewAct(input))
  orca.panels.handle('reviews.members', async (input = {}) => {
    if (input.provider !== 'gitlab') throw new GitError(say('Expected a GitLab merge request'))
    const { w, via } = await itemTarget(input)
    const [people, singleReviewer] = await Promise.all([
      gitlabMembers(w, via, w.projectId, String(input.query || '').slice(0, 60)),
      gitlabSingleReviewer(w, via)
    ])
    return { people, singleReviewer }
  })
  orca.panels.handle('reviews.setReviewers', (input = {}) => setReviewers(input))
  // fresh: a Refresh that says so (the request tab's own Refresh sends what its poll sends: the 5 minutes hold there)
  orca.panels.handle('reviews.detail', (input = {}) => (input.fresh && laterPages.clear(), reviewDetail(input)))
  orca.panels.handle('reviews.checkout', (input = {}) => reviewCheckout(orca, input))
  orca.panels.handle('reviews.queue', ({ items = [], approve = true } = {}) => queueMerges(items, { approve }))
  orca.panels.handle('reviews.queueState', () => mergeQueueState())
  orca.panels.handle('forge.httpAllow', (input = {}) => setHttpAllowed(input))
  orca.panels.handle('reviews.setup', async ({ host, step } = {}) => {
    // same terminal setup as the merge request dialog, for a host instead of a repository
    return runSetup(orca, null, step, host, tr('Review inbox setup'))
  })
  orca.panels.handle('ai.mrDescription', async (input = {}) => aiMrDescription(reqPath(input.repo, 'repo'), input, await pickAgent(input)))
  orca.panels.handle('reviews.diff', async (input = {}) => {
    const m = await reviewMaterial(input)
    const cut = m.diff.length > 1_500_000 || !!m.cut
    const head = m.headSha ? { sha: m.headSha, repo: m.headRepo ?? null, pinned: !!m.pinned } : null
    const recovery = m.collapsedFiles?.length && head && m.diffRefs?.base_sha && m.diffRefs?.start_sha
      ? { collapsedFiles: m.collapsedFiles, diffRefs: m.diffRefs } : {}
    return { diff: m.diff.length > 1_500_000 ? m.diff.slice(0, 1_500_000) : m.diff, title: m.title, cut, cutFiles: m.cutFiles || [], head, ...recovery }
  })
  orca.panels.handle('reviews.filePatch', gitlabFilePatch)
  orca.panels.handle('reviews.fileText', async (input = {}) => {
    const kind = FORGES.includes(input.provider) ? input.provider : 'gitlab'
    validateForgeFile(kind, input.head, input.path)
    const { w, via } = await itemTarget(input)
    return forgeFileText(w, via, input.head, input.path)
  })
  orca.panels.handle('reviews.lineComment', async (input = {}) => reviewLineComment(input.item || {}, input))
  // the What's new card: { show, version, url }; close keeps it closed (op: 'close'); open shows it again, asked for
  orca.panels.handle('ui.whatsNew', async (input = {}) => {
    const st = (await whatsNewReady) || { show: false }
    const version = WHATS_NEW_VERSION
    const url = `https://github.com/SatangBudsai/orca-git-extension/releases/tag/v${version}`
    await whatsNewSave()
    if (input.op === 'close' && st.due) {
      st.due = st.due.filter((c) => c !== WHATS_NEW_CARD)
      if (!st.closed.includes(WHATS_NEW_CARD)) st.closed.push(WHATS_NEW_CARD)
      await storageSet(WHATS_NEW_KEY, { seen: st.seen, closed: st.closed, due: st.due }).catch(() => {})
    }
    return { show: !!st.due?.includes(WHATS_NEW_CARD), version, url }
  })
  orca.panels.handle('ui.pending', () => {
    const p = pendingUi
    pendingUi = null
    return p
  })

  // Reviews in the status bar, and a desktop notification when a new request arrives.
  let pendingUi = null
  // url → when it was last seen. Kept across polls, not replaced: a search that fails for a while (GitHub's
  // search rate limit, a host that is down) drops its merge requests from one poll's list, and they must not
  // notify again as new when it answers again. Forgotten a day after they were last seen.
  let knownReviews = null
  let knownStates = null // url → { state, ci, seen } (for "new", "pipeline passed", "merged")
  const FORGET_AFTER = 24 * 3600_000
  // What the last poll saw is saved, so the first poll after a start (a minute or so in) compares with it: a request
  // that came while Orca was starting or closed still notifies, and one already notified does not again.
  const KNOWN_KEY = 'reviews.known.v1' // { at, reviews: [[url, seen]], states: [[url, { state, ci, seen }]] }
  const loadKnown = async () => {
    const v = await storageGet(KNOWN_KEY)
    if (!v || typeof v !== 'object' || !(Date.now() - +v.at < FORGET_AFTER) || !Array.isArray(v.reviews) || !Array.isArray(v.states)) return
    const ok = (e) => Array.isArray(e) && typeof e[0] === 'string'
    knownReviews = new Map(v.reviews.filter((e) => ok(e) && Number.isFinite(e[1])))
    // a review asked of me while Orca was closed is news in the morning; "merged", "pipeline passed" and "new in this
    // repository" from last night are not: those only when the saved list is less than 10 minutes old
    statesStale = Date.now() - +v.at >= 10 * 60_000
    knownStates = new Map(v.states.filter((e) => ok(e) && e[1] && typeof e[1] === 'object').map(([u, x]) => [u, { state: String(x.state || ''), ci: x.ci ? String(x.ci) : null, seen: +x.seen || 0 }]))
  }
  let knownLoaded = null
  let statesStale = false // the first poll after a start compares only the reviews asked of me (see loadKnown)
  // Settings › Merge and pull request notifications: off, involved (the default: asked of me, assigned, mine)
  // or all (also every new one in a repository open in Orca, whoever opened it)
  const notifySetting = async () => {
    try {
      const v = (await orca.host.call('settings.get', {})).settings.notifyPullRequests
      return ['off', 'involved', 'all'].includes(v) ? v : 'involved'
    } catch {
      return 'involved'
    }
  }
  let reviewsBusy = false
  async function pollReviews() {
    if (reviewsBusy || !orca.host.has('statusBar.update')) return
    reviewsBusy = true
    try {
      const { items, providers } = await reviewsList(orca, undefined, { wait: true })
      if (!providers.some((p) => p.signedIn)) return orca.host.call('statusBar.update', { id: 'reviews', visible: false }).catch(() => {})
      // waiting for me: asked of me or assigned, not mine, not approved by me yet (as the panel counts it)
      const waiting = items.filter((i) => i.state === 'open' && (i.roles.includes('review') || i.roles.includes('assigned')) && !(i.me && i.author === i.me) && !i.roles.includes('mine') && !i.myApproved)
      const openNow = items.filter((i) => i.state === 'open') // everything the Open tab lists (Everyone)
      const line = (i) => `${i.repo.split('/').pop()} ${i.provider === 'github' ? '#' : '!'}${i.number}: ${i.title}`
      await orca.host.call('statusBar.update', {
        id: 'reviews',
        // always there once signed in: how many are open (the Open tab's count), and how many of them
        // wait for you when some do; a click opens MR / PR
        visible: true,
        text: `MR/PR ${openNow.length}${waiting.length ? ` · ${tr('{n} for you', { n: waiting.length })}` : ''}`,
        tone: waiting.length ? 'accent' : 'neutral',
        // Orca takes at most 256 characters here: the lines that fit, then how many more
        tooltip: barTip([...(waiting.length ? [tr('{n} waiting for you:', { n: waiting.length }), ...waiting.map(line)] : [tr('Nothing waits for you')]), tr('{n} open:', { n: openNow.length }), ...openNow.filter((i) => !waiting.includes(i)).map(line)], tr('Click to open MR / PR'))
      }).catch((e) => {
        orca.log(`status bar: ${e.message}`)
        // Orca refuses while it (re)starts the plugin: try again in a few seconds, not at the next poll
        if (/consent|not enabled/i.test(e.message)) setTimeout(pollReviews, 10_000)
      })
      const urls = new Set(waiting.map((i) => i.url))
      // Notifications (desktop and Orca's phone app), all from this same list, no extra requests:
      // asked of me / assigned, a new MR in a repo open in Orca, a pipeline that just finished on one
      // that is mine or asked of me, and mine merged. The first poll only learns what is there.
      const ref = (i) => `${i.repo.split('/').pop()} ${i.provider === 'github' ? '#' : '!'}${i.number}`
      const mineOrMe = (i) => i.roles.includes('mine') || (i.me && i.author === i.me) || i.roles.includes('review') || i.roles.includes('assigned')
      const t = Date.now()
      const now = new Map(items.map((i) => [i.url, { state: i.state, ci: i.ci || null, seen: t }]))
      const notify = await notifySetting()
      if (!knownReviews) await (knownLoaded ??= loadKnown().catch(() => {}))
      if (knownReviews && knownStates && notify !== 'off' && orca.host.has('notifications.show')) {
        const out = []
        for (const i of waiting.filter((x) => !knownReviews.has(x.url))) out.push({ title: i.roles.includes('review') ? tr('Review requested') : tr('Assigned to you'), body: `${ref(i)}: ${i.title}` })
        for (const i of statesStale ? [] : items) {
          const was = knownStates.get(i.url)
          const mine = i.roles.includes('mine') || (i.me && i.author === i.me)
          // someone else's new one only with "all": a repository open in Orca may be an upstream project
          if (notify === 'all' && !was && i.state === 'open' && i.inOrca && !mine && !urls.has(i.url)) out.push({ title: tr('New merge request · {repo}', { repo: i.repo.split('/').pop() }), body: `${ref(i)}: ${i.title} (${i.author})` })
          if (was && ['running', 'pending'].includes(was.ci) && ['passed', 'failed'].includes(i.ci) && mineOrMe(i)) out.push({ title: i.ci === 'failed' ? tr('Pipeline failed') : tr('Pipeline passed'), body: `${ref(i)}: ${i.title}` })
          if (was?.state === 'open' && i.state === 'merged' && mine) out.push({ title: tr('Merged'), body: `${ref(i)}: ${i.title}` })
        }
        for (const n of out.slice(0, 5)) await orca.host.call('notifications.show', n).catch(() => {})
      }
      // what this poll saw, on top of what earlier polls saw and this one did not (see FORGET_AFTER)
      const keep = (m) => [...(m || [])].filter(([u, at]) => !now.has(u) && t - (at.seen ?? at) < FORGET_AFTER)
      knownReviews = new Map([...keep(knownReviews), ...waiting.map((i) => [i.url, t])])
      knownStates = new Map([...keep(knownStates), ...now])
      statesStale = false
      const last = (m) => [...m].slice(-1000)
      storageSet(KNOWN_KEY, { at: t, reviews: last(knownReviews), states: last(knownStates) }).catch(() => {})
    } catch (e) {
      orca.log(`reviews poll: ${e.message}`)
    } finally {
      reviewsBusy = false
    }
  }
  // every 3 minutes, the first a minute or so after the start (tests: GITX_REVIEWS_POLL ms, starting at once)
  const pollEvery = +process.env.GITX_REVIEWS_POLL || 3 * 60_000
  startPoll(pollReviews, process.env.GITX_REVIEWS_POLL ? 50 : firstPoll(70_000), pollEvery)
  // the status bar's ↻ beside MR/PR: ask GitHub and GitLab now, not at the next poll
  barCommand('checkReviews', async () => {
    listShared.clear()
    forgetRemotes()
    // Orca's status bar has no spinning icon: a spinner drawn with characters while it checks
    const frames = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'
    let f = 0
    const spin = () => orca.host.has('statusBar.update') && orca.host.call('statusBar.update', { id: 'reviews-check', text: `${frames[f++ % frames.length]} ${tr('Checking')}`, tooltip: tr('Checking merge and pull requests…'), tone: 'accent' }).catch(() => {})
    spin()
    const spinner = setInterval(spin, 120)
    try {
      await pollReviews()
    } finally {
      clearInterval(spinner)
    }
    orca.host.has('statusBar.update') && (await orca.host.call('statusBar.update', { id: 'reviews-check', text: '', tooltip: tr('Checked at {time}. Click to check again', { time: fmtTime() }), tone: 'neutral' }).catch(() => {}))
    orca.panels.post?.('reviews.changed', {})
    return tr('Checked merge and pull requests')
  })
  barCommand('openReviews', async (setTarget) => {
    const repo = await viewRepo(setTarget)
    if (!repo) return tell(!(await barRepo()) ? NO_FOCUS() : walkCut ? NO_REPO_IN_TIME() : NO_REPO_OPEN())
    pendingUi = { tab: 'reviews' }
    orca.panels.post?.('ui.show', { tab: 'reviews' })
    await openTabRetry(repo)
    return tr('Opened MR / PR')
  })
  // Several repositories open (or scanned): "⎇ 3 of 5 repos" in the status bar while some have
  // changes, commits to push or pull; a click opens Repos overview. Hidden with a single repo.
  let reposBusy = false
  async function pollRepos() {
    if (reposBusy || !orca.host.has('statusBar.update')) return
    reposBusy = true
    try {
      let scan = ''
      try {
        scan = (await orca.host.call('settings.get', {})).settings.scanFolders || ''
      } catch {}
      // in the background: no ssh to the servers' found projects every two minutes, and no tags (only the page shows them)
      const { repos } = await reposOverview(await namedWorkspaces(orca).catch(() => []), scan, { servers: false, tags: false })
      const ok = repos.filter((r) => !r.error)
      const busy = ok.filter((r) => r.changes || r.ahead || r.behind || r.conflicts || r.state)
      const bad = ok.some((r) => r.conflicts || r.state)
      const line = (r) => `${r.name} (${r.branch || tr('detached')})${r.ahead ? ` ↑${r.ahead}` : ''}${r.behind ? ` ↓${r.behind}` : ''}${r.conflicts ? ` · ${tr('{n} conflicts', { n: r.conflicts })}` : r.changes ? ` · ${tr('{n} changed', { n: r.changes })}` : ''}`
      await orca.host.call('statusBar.update', {
        id: 'repos',
        // always there: a click opens Repo Overview; how many repos need you when some do
        visible: ok.length > 0,
        text: busy.length ? `${tr('Overview')} ${busy.length}/${ok.length}` : tr('Overview'),
        tone: bad ? 'warning' : busy.length ? 'accent' : 'neutral',
        tooltip: barTip(busy.length ? [tr('{n} of {total} repos need you:', { n: busy.length, total: ok.length }), ...busy.map(line)] : [tr('{n} repos, every one clean and up to date', { n: ok.length })], tr('Click to open Repo Overview'))
      }).catch(() => {})
    } catch (e) {
      orca.log(`repos poll: ${e.message}`)
    } finally {
      reposBusy = false
    }
  }
  startPoll(pollRepos, firstPoll(60_000), 2 * 60_000)
  barCommand('openRepos', async (setTarget) => {
    // as before: an open panel turns to the overview at once, also when no tab can be opened
    pendingUi = { overview: true }
    orca.panels.post?.('ui.show', { overview: true })
    const repo = await viewRepo(setTarget, { anyFocus: true })
    if (!repo) return tell(walkCut ? NO_REPO_IN_TIME() : NO_REPO_OPEN())
    await openTabRetry(repo)
    return tr('Opened Repo Overview')
  })
  // open a repository file as an Orca editor tab (in its worktree)
  orca.panels.handle('file.open', async ({ repo, file } = {}) => {
    const p = await workPath(reqPath(repo, 'repo'), req(file, 'file'))
    if (!(await fsx.exists(p))) throw new GitError(say('That file is not in the working tree (deleted or on another branch)'))
    const { toplevel } = await paths(repo)
    await openInOrca(p, toplevel)
    return { opened: true }
  })
  orca.panels.handle('shell.open', async ({ url } = {}) => ({ opened: await openInBrowser(String(url || '')) }))
  // by the repository's own host: a server's folder is looked at there, by that server's path rules
  orca.panels.handle('tab.open', async ({ repo } = {}) => openGraphTab(reqPath(repo, 'repo')))
  // A detached local diff follows the layout of the Changes surface that opened it. The status itself is read live.
  const changesLayouts = new Map()
  const saveChangesLayout = ({ repo, source, layout }, activate = false) => {
    if (source !== 'commit' && source !== 'sidebar') return
    if (typeof repo !== 'string' || !layout || !Array.isArray(layout.collapsed)) return
    const entry = changesLayouts.get(repo) || { source, selected: {} }
    entry[source] = { tree: layout.tree === true, folded: layout.folded || {}, collapsed: layout.collapsed }
    if (activate) entry.source = source
    remember(changesLayouts, repo, entry, 60)
  }
  const selectChange = (repo, sheet, source = changesLayouts.get(repo)?.source, notify = true) => {
    const entry = changesLayouts.get(repo)
    if (entry && (source === 'commit' || source === 'sidebar') && ['worktree', 'index'].includes(sheet?.kind) && typeof sheet.file === 'string') {
      const change = { kind: sheet.kind, file: sheet.file }
      entry.selected[source] = change
      if (notify) orca.panels.post?.('changes.selected', { repo, source, sheet: change })
    }
  }
  orca.panels.handle('changes.layout', ({ repo, source, layout } = {}) => {
    const locator = toLocator(reqPath(repo, 'repo'))
    if (layout) saveChangesLayout({ repo: locator, source, layout })
    const entry = changesLayouts.get(locator)
    return entry?.[entry.source] || null
  })
  orca.panels.handle('changes.select', ({ repo, sheet, source, clear } = {}) => {
    const locator = toLocator(reqPath(repo, 'repo'))
    if (source === 'commit' || source === 'sidebar') {
      const selected = changesLayouts.get(locator)?.selected
      if (clear && selected) delete selected[source]
      return selected?.[source] || null
    }
    selectChange(locator, sheet)
  })
  // one detach at a time: two at once for one item would both find no file and write two
  // one tab folder at a time (detachTab queues by folder): two Detaches never write the same file together
  orca.panels.handle('tab.detach', async ({ repo, folder, sheet, label, fromChangesClick, changesNavigation, changes } = {}) => {
    if (fromChangesClick) {
      const settings = await orca.host.call('settings.get', {}).catch(() => null)
      if (settings?.settings?.openChangesDiffInTab !== true) return { opened: false }
    }
    const path = reqPath(repo, 'repo')
    if (changes) saveChangesLayout(changes, true)
    const result = await detachTab({ repo: path, folder, sheet, label })
    if (result.opened) {
      if (changesNavigation) selectChange(toLocator(path), sheet)
      else if (changes) selectChange(changes.repo, sheet, changes.source, false)
    }
    return result
  })
  // the panel reads the setting ahead, so a click with it off sends nothing first; off when it cannot be read
  orca.panels.handle('ui.changesDiffInTab', async () => ({ on: (await orca.host.call('settings.get', {}).catch(() => null))?.settings?.openChangesDiffInTab === true }))
  orca.panels.handle('tab.verify', ({ desc } = {}) => verifyTab(desc))
  orca.panels.handle('tab.touch', async ({ repo, folder, key } = {}) => touchTab({ repo: reqPath(repo, 'repo'), folder, key }))

  // Repos overview: every local repository at once (Orca's workspaces, plus the sub-folders of the
  // folders in the "Scan folders" setting), each with its branch, ahead/behind and changes.
  orca.panels.handle('repos.overview', async () => {
    let scan = ''
    try {
      scan = (await orca.host.call('settings.get', {})).settings.scanFolders || ''
    } catch {}
    return reposOverview(await namedWorkspaces(orca).catch(() => []), scan)
  })

  orca.panels.handle('repos.tagPatterns', ({ repos = [] } = {}) => tagPatterns(repos.map((r) => reqPath(r, 'repo'))))
  orca.panels.handle('repos.tagPlan', (input = {}) => tagPlan({ ...input, repos: (input.repos || []).map((r) => reqPath(r, 'repo')) }))
  orca.panels.handle('repos.tagApply', (input = {}) => tagApply(input))
  orca.panels.handle('repo.inside', ({ path: p, fresh } = {}) => reposInside(reqPath(p, 'path'), { fresh: !!fresh }))
  // The other checkouts of the Orca task focused at this local worktree, or null (SSH, WSL and
  // paired-server workspaces, an older Orca without task fields, or anything unclear).
  orca.panels.handle('repo.task', ({ path: p } = {}) => {
    const anchor = reqPath(p, 'path')
    return isLocator(p) || currentHost() ? null : taskFolderFor(anchor)
  })
  orca.panels.handle('repos.setScan', async ({ folders = '' } = {}) => {
    const value = String(folders).split(/[;\n]/).map((x) => x.trim()).filter(Boolean).join('; ')
    await orca.host.call('settings.set', { key: 'scanFolders', value })
    return { folders: value }
  })
  orca.panels.handle('repo.check', async ({ path: p } = {}) => {
    try {
      const top = gitLines(await git(reqPath(p, 'path'), ['rev-parse', '--show-toplevel']))[0]
      // It may have become a repository since these were filled, and a folder has several spellings: asked again, all of them.
      for (const known of [insideCache, insideTurn, repoPaths, commonDirs]) known.clear()
      return { ok: true, toplevel: toLocator(top) }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // Let the panel check its choice after the potentially slow workspace lookup.
  orca.panels.handle('worktree.resolve', async ({ path: p } = {}) => {
    const { rows, scanFailed } = await listWorkspaces(orca)
    // Focusing a worktree needs a verified ID. worktree.open can still use one resolved earlier.
    if (scanFailed) return { workspaceId: null, error: WORKSPACES_UNAVAILABLE }
    const ws = rows.find((w) => isWorkspaceOf(w, p))
    return { workspaceId: ws?.id ?? null }
  })
  orca.panels.handle('worktree.open', async ({ path: p, workspaceId } = {}) => {
    // Never wait for a fresh list between the panel's check and host navigation.
    const ws = lastWorkspaceList.find((w) => w.id === workspaceId && isWorkspaceOf(w, p))
    if (!ws || !orca.host.has('workspace.open')) return { opened: false }
    try {
      await orca.host.call('workspace.open', { workspaceId: ws.identityId || ws.id }) // an id can repeat across paired servers
      return { opened: true }
    } catch {
      return { opened: false } // e.g. workspace:write not granted on this Orca version
    }
  })
}

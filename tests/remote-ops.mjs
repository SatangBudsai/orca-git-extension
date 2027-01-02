// Git Control on an SSH host, end to end through the worker: every request names its repository by a
// locator (ssh://<host>/<path>) and git and file access must happen "there". A stand-in for ssh runs
// the remote command line with sh on this machine, so quoting, the remote file helpers and the
// routing are all exercised without a server. Run: node tests/remote-ops.mjs
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url)) // works on Windows too
// Windows: not under Temp, which Git's sh shows as /tmp (git itself as C:/…/Temp): the paths would differ
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === 'win32' ? ROOT : os.tmpdir(), process.platform === 'win32' ? '.tmp-remote-' : 'gitx-remote-'))) // macOS: its temp folder is a link (/var), and git answers with the real path
// Windows: W is inside this checkout, so Git must not find the checkout above it
if (process.platform === 'win32') process.env.GIT_CEILING_DIRECTORIES = ROOT
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'

// the stand-ins for ssh and Orca's CLI: Node scripts, so the test runs on Windows, macOS and Linux
const sshLog = path.join(W, 'ssh.log')
fs.writeFileSync(sshLog, '')
process.env.FAKE_SSH_LOG = sshLog
process.env.FAKE_SSH_HOME = path.join(W, 'home')
process.env.GIT_CONTROL_SSH = path.join(ROOT, 'fake-ssh.mjs')
process.env.GIT_CONTROL_SSH_NO_MUX = '1'
// while this file exists, the stand-in drops the line under the commands it names (see fake-ssh.mjs)
process.env.FAKE_SSH_DROP = path.join(W, 'drop.json')
// every command line the stand-in got, after its destination
const sshCmds = path.join(W, 'ssh-cmds.log')
process.env.FAKE_SSH_CMDS = sshCmds
// the server's login shell: its profile prints a greeting and adds a folder to PATH; its rc file, read only
// by an interactive shell (-i), adds another, as nvm and `pnpm setup` do. Each login is noted in
// FAKE_SHELL_LOG, and with FAKE_NO_LOGIN_PATH it answers nothing (a shell that takes no such flags).
const shellLog = path.join(W, 'shell.log')
fs.writeFileSync(shellLog, '')
process.env.FAKE_SHELL_LOG = shellLog
if (process.platform !== 'win32') {
  process.env.SHELL = path.join(W, 'login-shell')
  fs.writeFileSync(
    process.env.SHELL,
    '#!/bin/sh\n[ "$1" = -l ] && { echo login >> "$FAKE_SHELL_LOG"; [ -n "$FAKE_NO_LOGIN_PATH" ] && exit 0; echo "Welcome to the server"; PATH="/login/only/bin:$PATH"; shift; }\n[ "$1" = -i ] && { PATH="/rc/only/bin:$PATH"; shift; }\nexec sh "$@"\n',
    { mode: 0o755 }
  )
}
process.env.GIT_CONTROL_ORCA_BIN = path.join(ROOT, 'fake-orca.mjs')
// Only the fake GitLab inbox answers forge queries. Never use a signed-in CLI for discovery.
process.env.FAKE_GITLAB_HOST = 'gitlab.one.test'
process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = process.env.GIT_CONTROL_ORCA_BIN
process.env.GITX_NO_BROWSER = '1'
// a paired Orca server deployed over the SSH target tgt-1, and one behind a loopback tunnel only
process.env.FAKE_ORCA_ENVS = JSON.stringify([
  { id: 'env-1', name: 'paired', endpoints: [{ id: 'e', endpoint: 'ws://127.0.0.1:55059/' }], orcadDeployment: { sshTargetId: 'tgt-1' } },
  { id: 'env-2', name: 'tunnel', endpoints: [{ id: 'e', endpoint: 'ws://127.0.0.9:6768' }] },
  // linked under Settings > Remote Orca Servers through an SSH route (issue 75): Orca reaches it over a
  // tunnel on this machine, and names the SSH target in sshAccess, never with orcadDeployment
  {
    id: 'env-3',
    name: 'access',
    endpoints: [
      { id: 'direct', kind: 'websocket', endpoint: 'ws://server.example:6768' },
      { id: 'tunnel', kind: 'ssh', endpoint: 'ws://127.0.0.1:41234/' }
    ],
    preferredEndpointId: 'tunnel',
    connectionDependency: 'ssh-tunnel',
    sshAccess: { sshTargetId: 'tgt-1', endpointId: 'tunnel' }
  }
])
// each time a paired server is asked for its workspaces; while ORCA_SLOW exists, it answers that late
const orcaLog = path.join(W, 'orca.log')
fs.writeFileSync(orcaLog, '')
process.env.FAKE_ORCA_LOG = orcaLog
const orcaSlow = path.join(W, 'orca-slow')
process.env.FAKE_ORCA_SLOW = orcaSlow
// the server's home folder, with a project 3 levels down
fs.mkdirSync(path.join(W, 'home', 'github', 'team', 'proj'), { recursive: true })
execFileSync('git', ['init', '-q', path.join(W, 'home', 'github', 'team', 'proj')])
// ~/.ssh/config: the alias that logs in to 127.0.0.9 sits in an Included file, after one with another port
fs.mkdirSync(path.join(W, 'conf.d'))
fs.writeFileSync(path.join(W, 'conf.d', 'office'), 'Host wrong-port\n  HostName 127.0.0.9\n  Port 2222\nHost office-alias\n  HostName 127.0.0.9\n  User frank\n')
fs.writeFileSync(path.join(W, 'ssh_config'), `Host *.example other-*\n  User x\n# comment\nInclude ${path.join(W, 'conf.d')}/*\n`)
process.env.GIT_CONTROL_SSH_CONFIG = path.join(W, 'ssh_config')

// symlinks: Windows makes them only with Developer Mode or admin rights; those checks are skipped then
const canSymlink = (() => {
  try {
    fs.symlinkSync(W, path.join(W, '.link-probe'))
    fs.rmSync(path.join(W, '.link-probe'))
    return true
  } catch {
    return false
  }
})()
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
// a new repository on its first branch: `git init -b` is git 2.28+, and the old-git job runs git 2.25
const initOn = (cwd, branch, dir) => {
  g(cwd, 'init', '-q', dir)
  g(path.resolve(cwd, dir), 'symbolic-ref', 'HEAD', `refs/heads/${branch}`)
}
let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))

// a repository "on the host", with a name that needs quoting
const repo = path.join(W, "it's a repo $HOME")
const linkedTree = path.join(W, 'local worktree')
const write = (f, t) => (fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }), fs.writeFileSync(path.join(repo, f), t))
const commit = (f, t, m) => (write(f, t), g(repo, 'add', '.'), g(repo, 'commit', '-m', m))
fs.mkdirSync(repo)
g(repo, 'init')
commit('a.txt', '1\n', 'one')
commit('a.txt', '2\n', 'two')

// a server speaks POSIX paths: on Windows the test's "server" folders are /c/Users/… (Git's sh reads those)
const sp = (p) => (process.platform === 'win32' ? '/' + p[0].toLowerCase() + p.slice(2).replace(/\\/g, '/') : p)
const HOST = 'tgt-1' // the Orca SSH target id
// the paired server's own workspaces: Orca's workspace.list has none of them
process.env.FAKE_ORCA_WORKTREES = JSON.stringify({
  'env-1': [
    { id: 'ws-paired', displayName: 'paired', path: sp(repo), branch: 'refs/heads/main' },
    { id: 'ws-old', displayName: 'old', path: '/gone', isArchived: true }
  ],
  'env-3': [{ id: 'ws-access', displayName: 'access', path: sp(path.join(W, 'home', 'github', 'team', 'proj')), branch: 'refs/heads/main' }]
})
const loc = (p) => `ssh://${HOST}${sp(p)}`
const R = loc(repo)
const QNAME = process.platform === 'win32' ? "new file 'q' & co.txt" : 'new file "q".txt' // needs quoting either way

const opened = []
const workspaceOpens = []
const storage = new Map()
const handlers = {}
const events = {}
let workspaceReads = 0
let focusedId = 'ws-paired'
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  host: {
    has: (m) => ['workspace.list', 'workspace.open', 'settings.get', 'editor.open', 'workspace.readContext', 'storage.get', 'storage.set'].includes(m),
    call: async (m, p) => {
      if (m === 'workspace.open') return workspaceOpens.push(p.workspaceId), {}
      if (m === 'storage.get') return { value: storage.has(p.key) ? JSON.parse(storage.get(p.key)) : null }
      if (m === 'storage.set') return storage.set(p.key, JSON.stringify(p.value)), { ok: true }
      if (m === 'workspace.list') {
        workspaceReads++
        return {
          workspaces: [
            ...(focusedId === 'ws-new' ? [
              { id: 'ws-new', kind: 'worktree', name: 'fresh', path: sp(repo), hostId: 'local' },
              { id: 'ws-linked', kind: 'worktree', name: 'linked', path: linkedTree, hostId: 'local' }
            ] : []),
            { id: 'ws-remote', kind: 'folder', name: 'remote', path: sp(repo), branch: 'main', hostId: `ssh:${encodeURIComponent(HOST)}` },
            { id: 'ws-runtime', kind: 'folder', name: 'paired', path: '/elsewhere', branch: null, hostId: 'runtime:abc' },
            // a paired server's row in Orca's own list too: it must not show twice
            { id: 'ws-paired', kind: 'worktree', name: 'paired', path: sp(repo), branch: 'main', hostId: 'runtime:env-1' },
            { id: 'ws-tunnel', kind: 'folder', name: 'tunnel', path: sp(repo), branch: 'main', hostId: 'runtime:env-2' }
          ],
          truncated: false
        }
      }
      if (m === 'settings.get') return { settings: {} }
      if (m === 'editor.open') return opened.push(p), { opened: true }
      if (m === 'workspace.readContext') return { workspaceId: focusedId, displayName: 'paired', branch: 'x', terminals: [] }
      return {}
    }
  },
  commands: { register() {} },
  events: { on: (name, fn) => (events[name] = fn) },
  log() {}
}
const worker = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(worker)(orca)
const op = (o, args = {}, r = R) => handlers.git({ op: o, repo: r, args })
const dests = () => fs.readFileSync(sshLog, 'utf8').split('\n').filter(Boolean)

try {
  const originalCall = orca.host.call
  const failScan = async (method, data) => {
    if (method === 'workspace.list') throw new Error('workspace scan unavailable')
    return originalCall(method, data)
  }
  orca.host.call = failScan
  try {
    for (const [name, input] of [
      ['ai.resolve', { repo }],
      ['file.open', { repo: R, file: 'a.txt' }],
      ['mr.setup', { repo, step: 'gh-login' }],
      ['reviews.setup', { host: 'github.com', step: 'gh-login' }]
    ]) {
      const error = await handlers[name](input).then(() => null, (e) => e.message)
      ok(/workspace list is unavailable/i.test(error), name + ' explains a failed workspace scan', error)
    }
  } finally {
    orca.host.call = originalCall
  }
  // workspaces: the SSH one is listed by locator; a paired Orca server's too when ssh has a way to it
  // (the SSH target it was deployed over), and not when it has none (a loopback address, or unknown)
  const [resolved, concurrent] = await Promise.all([handlers['repo.resolve']({}), handlers['repo.resolve']({})])
  const { workspaces, focused } = resolved
  ok(workspaceReads === 1 && concurrent.focused === focused, 'simultaneous lookups share a workspace scan')
  ok(focused === R && workspaces[1].branch === 'main', 'the focused paired-server workspace is found by its id', `${focused} ${workspaces[1]?.branch}`)
  const ACCESS = loc(path.join(W, 'home', 'github', 'team', 'proj'))
  ok(workspaces.length === 3 && workspaces.every((w) => w.path === (w.id === 'ws-access' ? ACCESS : R) && w.host === HOST), 'remote and paired-server workspaces listed by locator', JSON.stringify(workspaces))
  const access = workspaces.find((w) => w.id === 'ws-access')
  ok(access?.hostId === 'runtime:env-3' && access.repoName === 'proj', 'a server reached through an SSH route (sshAccess, loopback tunnel) is listed by its SSH target', JSON.stringify(access))
  ok(workspaces[1].id === 'ws-paired' && workspaces[1].repoName === path.basename(repo), 'paired-server workspace read over ssh', JSON.stringify(workspaces[1]))
  ok(workspaces[0].repoName === path.basename(repo), 'remote workspace repo name read over ssh', workspaces[0].repoName)
  ok(dests().every((d) => d === HOST), 'ssh reaches the host by the name Orca shows', dests().join(','))
  focusedId = 'ws-access'
  await events['workspace.changed']({ context: { workspaceId: focusedId } })
  ok((await handlers['repo.resolve']({ focusOnly: true })).focused === ACCESS, 'the focused workspace of a server reached through an SSH route is followed')
  const accessStatus = await op('status', {}, ACCESS).catch((e) => ({ error: e.message }))
  ok(!accessStatus.error && dests().at(-1) === HOST, 'its git status is read over ssh', JSON.stringify(accessStatus).slice(0, 300))
  const probes = dests().length
  const reads = workspaceReads
  focusedId = 'ws-remote'
  await events['workspace.changed']({ context: { workspaceId: focusedId } })
  const next = await handlers['repo.resolve']({ focusOnly: true })
  ok(next.focused === R && workspaceReads === reads && dests().length === probes, 'switching to a known workspace does not rescan repositories')
  const worktree = await handlers['worktree.resolve']({ path: R })
  ok(worktree.workspaceId === 'ws-remote', 'resolved the worktree on its SSH host')
  let releaseList
  const heldList = new Promise((resolve) => { releaseList = resolve })
  let held = false
  orca.host.call = async (method, data) => {
    const answer = await originalCall(method, data)
    if (method === 'workspace.list' && !held) {
      held = true
      await heldList
    }
    return answer
  }
  let fresh
  try {
    await events['workspace.changed']({ context: null })
    const open = (path) => handlers['worktree.open']({ ...worktree, path })
    const cleared = open(R)
    ok(workspaceOpens.length === 1, 'resolved worktree opens immediately after cache invalidation')
    const oldScan = handlers['repo.resolve']({ focusOnly: true })
    for (let i = 0; i < 100 && !held; i++) await new Promise((r) => setTimeout(r, 5))
    ok(held, 'the pre-switch workspace scan is in flight')
    const reloading = open(R)
    ok(workspaceOpens.join() === 'ws-remote,ws-remote', 'resolved worktree opens without waiting for the workspace scan')
    const wrongHost = open(sp(repo))
    g(repo, 'worktree', 'add', '--detach', linkedTree)
    focusedId = 'ws-new'
    await events['workspace.changed']({ context: { workspaceId: focusedId } })
    const newScan = handlers['repo.resolve']({ focusOnly: true })
    releaseList()
    fresh = await newScan
    await oldScan
    ok((await cleared).opened && (await reloading).opened && !(await wrongHost).opened && workspaceOpens.length === 2, 'opening still checks the host and path against the workspace id')
  } finally {
    releaseList()
    orca.host.call = originalCall
  }
  ok(fresh.focused === sp(repo) && dests().length === probes, 'new workspace is found without waiting for other repositories over SSH')
  ok((await handlers['repo.resolve']({ focusOnly: true })).focused === sp(repo), 'old scan cannot overwrite the new workspace list')
  try {
    await events['workspace.changed']({ context: null })
    let context
    orca.host.call = async (method, data) => {
      if (method === 'workspace.readContext' && context) return context
      return failScan(method, data)
    }
    const failed = await handlers['repo.resolve']({ focusOnly: true })
    ok(failed.focused === sp(repo) && !failed.unresolved && JSON.stringify(failed.workspaces) === JSON.stringify(fresh.workspaces), 'a failed scan preserves focus without a terminal and the last workspace list')
    const unresolvedTree = await handlers['worktree.resolve']({ path: R })
    ok(!unresolvedTree.workspaceId, 'a failed scan cannot resolve a new worktree action from old rows')
    ok(/workspace list is unavailable/i.test(unresolvedTree.error), 'the worktree picker distinguishes scan failure from a missing workspace')
    context = { displayName: 'remote', branch: 'main', terminals: [] }
    const unknown = await handlers['repo.resolve']({ focusOnly: true })
    ok(!unknown.focused && unknown.unresolved, 'a failed scan with only a name and branch reports unresolved focus')
    context = { workspaceId: 'ws-missing', displayName: 'remote', branch: 'main', terminals: [] }
    await events['workspace.changed']({ context })
    const quick = await handlers['repo.resolve']({ focusOnly: true })
    const picker = await handlers['repo.resolve']({})
    ok(!quick.focused && !picker.focused, 'a failed scan cannot infer focus from an old name and branch', quick.focused)
    ok(picker.workspaces.some((w) => w.id === 'ws-remote' && w.repoName), 'the picker still shows the last named rows')
    const overview = await handlers['repos.overview']({})
    ok(overview.repos.some((r) => r.path === linkedTree && r.source === 'orca'), 'Overview retains workspaces after a failed scan')
    await handlers['file.open']({ repo: R, file: 'a.txt' }).catch(() => {})
    ok(opened.at(-1)?.workspaceId === 'ws-remote', 'the editor can still use a known remote workspace')
    const removed = await op('worktreeRemove', { path: linkedTree }, repo)
    ok(removed.removed && fs.readFileSync(orcaLog, 'utf8').includes('worktree rm path:' + linkedTree + '\n'),
      'a failed scan still tries Orca removal before falling back to Git')
    const unseen = path.join(W, 'new since last scan')
    g(repo, 'worktree', 'add', '--detach', unseen)
    const fallback = await op('worktreeRemove', { path: unseen }, repo)
    ok(fallback.removed && !fs.existsSync(unseen) && fs.readFileSync(orcaLog, 'utf8').includes('worktree rm path:' + unseen + '\n'),
      'a failed scan tries Orca even for a worktree missing from the last good list')
    const open = () => handlers['worktree.open']({ ...worktree, path: R })
    const before = workspaceOpens.length
    ok((await open()).opened && workspaceOpens[before] === worktree.workspaceId, 'a failed scan preserves the already resolved worktree for opening')
    orca.host.call = (method, data) => method === 'workspace.list' ? { workspaces: [] } : originalCall(method, data)
    const retry = await handlers['repo.resolve']({ focusOnly: true })
    ok(!retry.focused && !retry.unresolved && retry.workspaces.some((w) => w.id === 'ws-paired') && !(await open()).opened, 'a successful retry clears stale focus and retires the removed workspace id')
  } finally {
    orca.host.call = originalCall
    await events['workspace.changed']({ context: null })
  }
  // a bot's home folder Orca lists as a plain folder workspace: no repository, none inside, so no row.
  // A folder where Git fails for another reason keeps its row and its error
  {
    const original = orca.host.call
    // this computer's folders, beside W and not in it: the server scan below looks through W
    const F = fs.mkdtempSync(W + '-folders-')
    try {
      const at = (n) => path.join(F, n)
      fs.mkdirSync(at('bot-home'))
      const broken = (n, f, t) => (fs.mkdirSync(at(n)), g(at(n), 'init'), fs.writeFileSync(path.join(at(n), '.git', f), t))
      broken('bad-head', 'HEAD', 'garbage\n') // Git calls this "not a git repository", yet it has a .git
      broken('bad-config', 'config', '[core\n') // Git cannot read its config
      fs.mkdirSync(path.join(F, 'deep', 'a', 'b', 'c'), { recursive: true }) // a repository deeper than the scan looks
      g(path.join(F, 'deep', 'a', 'b', 'c'), 'init')
      const folders = ['bot-home', 'bad-head', 'bad-config', 'gone', 'deep']
      orca.host.call = (method, data) =>
        method === 'workspace.list'
          ? { workspaces: [...folders.map((n) => ({ id: 'ws-' + n, kind: 'folder', name: n, path: at(n), hostId: 'local' })), { id: 'ws-old', name: 'old host', path: at('bot-home') + '-old', hostId: 'local' }, { id: 'ws-wt', kind: 'worktree', name: 'wt', path: at('bot-home') + '-wt', hostId: 'local' }] }
          : original(method, data)
      fs.mkdirSync(at('bot-home-old'))
      fs.mkdirSync(at('bot-home-wt'))
      const { repos } = await handlers['repos.overview']({})
      const row = (n) => repos.find((r) => path.resolve(r.path).toLowerCase() === path.resolve(at(n)).toLowerCase())
      ok(!row('bot-home'), 'a plain folder that is no repository and holds none (a bot home) is not a repository row', JSON.stringify(repos.filter((r) => r.path.startsWith(F))))
      ok(!row('deep'), 'a folder whose only repository is deeper than the scan looks has no row (it showed only a git error before)')
      for (const n of ['bad-head', 'bad-config', 'gone']) ok(row(n)?.error, `a folder workspace where Git fails for another reason (${n}) keeps its row with the error`)
      ok(row('bot-home-old')?.error, 'a workspace without kind (an older host) keeps its row as before')
      ok(row('bot-home-wt')?.error, 'a worktree workspace with no repository keeps its row and error')

      // the repository picker goes by the same rule (issue 51): repo.resolve marks such a folder plain
      const mainRepo = at('main-repo')
      fs.mkdirSync(mainRepo)
      initOn(mainRepo, 'main', '.')
      g(mainRepo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'one')
      g(mainRepo, 'worktree', 'add', '-q', '-b', 'wt-a', at('wt-a'))
      g(mainRepo, 'worktree', 'add', '-q', '-b', 'wt-b', at('wt-b'))
      fs.mkdirSync(path.join(mainRepo, 'sub'))
      fs.mkdirSync(path.join(at('holder'), 'inner'), { recursive: true })
      g(path.join(at('holder'), 'inner'), 'init', '-q')
      const pick = [
        ...folders.map((n) => ({ id: 'ws-' + n, kind: 'folder', name: n, path: at(n), hostId: 'local' })),
        { id: 'ws-holder', kind: 'folder', name: 'holder', path: at('holder'), hostId: 'local' },
        { id: 'ws-sub', kind: 'folder', name: 'sub', path: path.join(mainRepo, 'sub'), hostId: 'local' },
        { id: 'ws-wta', kind: 'worktree', name: 'a', path: at('wt-a'), hostId: 'local' },
        { id: 'ws-wtb', kind: 'worktree', name: 'b', path: at('wt-b'), hostId: 'local' }
      ]
      orca.host.call = (method, data) => (method === 'workspace.list' ? { workspaces: pick } : original(method, data))
      await events['workspace.changed']({ context: null })
      const plainOf = (list) => Object.fromEntries(list.filter((w) => w.id).map((w) => [w.id.slice(3), !!w.plain]))
      const named = plainOf((await handlers['repo.resolve']({})).workspaces)
      ok(named['bot-home'] === true && named.deep === true, 'the picker list marks a plain folder with no repository in it (a bot home) as plain', JSON.stringify(named))
      ok(!named.holder, 'a plain folder with repositories inside stays in the picker', JSON.stringify(named))
      ok(!named.wta && !named.wtb, 'two linked worktrees of one repository both stay in the picker', JSON.stringify(named))
      ok(!named.sub, 'a folder workspace inside a checkout stays in the picker', JSON.stringify(named))
      for (const n of ['bad-head', 'bad-config', 'gone']) ok(!named[n], `a folder where Git fails for another reason (${n}) stays in the picker`, JSON.stringify(named))
      const inside = await handlers['repo.inside']({ path: at('holder') })
      ok(inside.children.some((c) => c.name === 'inner'), 'choosing the folder with repositories inside still offers them', JSON.stringify(inside))
      // the quick answer the panel draws the menu from knows it too, without waiting for names
      const quick = plainOf((await handlers['repo.resolve']({ focusOnly: true })).workspaces)
      ok(quick['bot-home'] === true && !quick.holder && !quick.wta && !quick.sub && !quick['bad-head'], 'the quick (focus-only) list carries the plain mark already known', JSON.stringify(quick))
      // a folder that answers late (a drive that is away): the quick answer still comes in time, other calls meanwhile
      {
        let asked = 0
        const late = path.resolve(at('bot-home')).toLowerCase()
        worker.testHooks.plainStat = (p) => {
          asked++
          return path.resolve(p).toLowerCase() === late ? new Promise((r) => setTimeout(() => r(fs.promises.stat(p)), 1500)) : fs.promises.stat(p)
        }
        try {
          const t0 = Date.now()
          const other = handlers['repo.inside']({ path: at('holder') }).then(() => Date.now() - t0)
          const slow = await handlers['repo.resolve']({ focusOnly: true })
          const took = Date.now() - t0
          ok(asked > 0, 'the quick answer asks the folders without blocking the worker (an asynchronous stat)', String(asked))
          ok(took < 1000 && !slow.workspaces.find((w) => w.id === 'ws-bot-home')?.plain, 'a folder that answers late does not hold the quick answer: its row simply stays', String(took))
          ok((await other) < 1000, 'other calls are answered while a folder is late', String(await other))
          await new Promise((r) => setTimeout(r, 1700))
        } finally {
          worker.testHooks.plainStat = null
        }
      }
      // the background pass leaves alone folders already judged and unchanged, even after the minute
      {
        const realNow = Date.now
        let shift = 0
        let looks = 0
        Date.now = () => realNow() + shift
        worker.testHooks.insideBetween = () => { looks++ }
        try {
          await handlers['repo.resolve']({ focusOnly: true })
          await new Promise((r) => setTimeout(r, 500))
          looks = 0
          for (let i = 0; i < 3; i++) {
            shift += 61_000
            await events['workspace.changed']({ context: null })
            await handlers['repo.resolve']({ focusOnly: true })
            await new Promise((r) => setTimeout(r, 300))
          }
          ok(looks === 0, 'focus changes do not look through unchanged plain folders again each minute', String(looks))
        } finally {
          Date.now = realNow
          worker.testHooks.insideBetween = null
        }
      }
      // the focused plain folder: still followed, and still offered git init
      focusedId = 'ws-bot-home'
      await events['workspace.changed']({ context: { workspaceId: focusedId } })
      const focus = await handlers['repo.resolve']({ focusOnly: true })
      ok(path.resolve(focus.focused || '').toLowerCase() === path.resolve(at('bot-home')).toLowerCase(), 'a focused plain folder is still the focused workspace', JSON.stringify(focus.focused))
      const here = await handlers['repo.inside']({ path: at('bot-home') })
      ok(here.plain && here.isDir && !here.isRepo, 'a focused plain folder is still told plain (the git init message)', JSON.stringify(here))
      // it becomes a repository: shown again at once, not after the minute the answers are kept
      g(at('bot-home'), 'init', '-q')
      fs.mkdirSync(path.join(at('deep'), 'cloned'))
      g(path.join(at('deep'), 'cloned'), 'init', '-q')
      const quick2 = plainOf((await handlers['repo.resolve']({ focusOnly: true })).workspaces)
      ok(!quick2['bot-home'] && !quick2.deep, 'a folder made a repository (git init, a clone into it) is no longer plain in the quick list', JSON.stringify(quick2))
      const named2 = plainOf((await handlers['repo.resolve']({})).workspaces)
      ok(!named2['bot-home'] && !named2.deep, 'nor in the named list, without a restart', JSON.stringify(named2))
    } finally {
      orca.host.call = original
      fs.rmSync(F, { recursive: true, force: true })
      await events['workspace.changed']({ context: null })
    }
  }
  focusedId = 'ws-paired'
  await events['workspace.changed']({ context: { workspaceId: focusedId } })

  orca.host.call = async (method, data) => {
    const answer = await originalCall(method, data)
    if (method === 'workspace.list') answer.workspaces.push({ id: 'folder', kind: 'folder', path: sp(W), hostId: 'ssh:tgt-1' })
    return answer
  }
  await events['workspace.changed']({ context: null })
  const folders = await handlers['repo.resolve']({})
  const firstReads = dests().length
  await handlers['repo.resolve']({})
  ok(folders.workspaces.some((w) => w.id === 'folder' && !w.repoName) && firstReads > probes && dests().length === firstReads, 'a non-repository folder is not probed again on each named lookup')
  orca.host.call = originalCall
  await events['workspace.changed']({ context: null })

  // status
  write(QNAME, 'x\n')
  const st = await op('status')
  ok(st.toplevel === R, 'status toplevel is a locator', st.toplevel)
  ok(st.branch === 'main' && st.files.some((f) => f.path === QNAME && f.untracked), 'status over ssh', JSON.stringify(st.files))

  // stage + commit with an awkward message; the pre-commit hook notes the PATH it ran with
  fs.writeFileSync(path.join(repo, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nprintf %s "$PATH" > "$(git rev-parse --git-dir)/hook-path"\n', { mode: 0o755 })
  await op('stage', { files: [QNAME] })
  await op('commit', { message: `it's "quoted" $HOME \`x\`` }).catch(async () => g(repo, 'commit', '-m', `it's "quoted" $HOME \`x\``))
  ok(g(repo, 'log', '-1', '--format=%s') === `it's "quoted" $HOME \`x\``, 'commit message passes the remote shell untouched', g(repo, 'log', '-1', '--format=%s'))
  if (process.platform !== 'win32') {
    const hookPath = fs.readFileSync(path.join(repo, '.git', 'hook-path'), 'utf8')
    ok(hookPath.split(':').includes('/login/only/bin'), "a Git hook on the host runs with the login shell's PATH", hookPath)
    ok(hookPath.split(':').includes('/rc/only/bin'), 'that PATH has what the shell\'s rc file adds (nvm, pnpm setup)', hookPath)
  }

  // a repository's common git dir on the server, wherever the folder is (as git 2.31+ says it with --path-format=absolute)
  {
    const { commonDirCases, removeCommonDirCases, same } = await import('./common-dir-cases.mjs')
    for (const [name, dir, want] of commonDirCases(path.join(W, 'common-dirs'))) {
      const got = await worker.commonDirOf(loc(dir)).catch((e) => 'error: ' + e.message)
      ok(same(got, sp(want)), `the common git dir over ssh: ${name}`, JSON.stringify([got, sp(want)]))
    }
    removeCommonDirCases(path.join(W, 'common-dirs'))
  }
  // the worker's own git settings go to the server as -c on the command line; nothing of this computer's
  // GIT_CONFIG_PARAMETERS is sent in their place
  {
    const before = fs.readFileSync(sshCmds, 'utf8').length
    await op('commitShow', { hash: 'HEAD' })
    const sent = fs.readFileSync(sshCmds, 'utf8').slice(before)
    ok(/log\.diffMerges=separate/.test(sent) && /diff\.relative=false/.test(sent) && !/GIT_CONFIG_PARAMETERS/.test(sent), 'commit details send their git settings as -c, not through GIT_CONFIG_PARAMETERS', sent.slice(0, 400))
  }

  // log and diff
  const log = await op('log', { limit: 10 })
  const commits = log.commits || log
  ok(Array.isArray(commits) && commits.length === 3, 'log over ssh', JSON.stringify(log).slice(0, 200))
  write('a.txt', '3\n')
  ok(/\+3/.test(await op('diff', { file: 'a.txt' })), 'diff over ssh')
  // Discard over ssh: a name that is a folder on the host now is refused in one look, a plain file is discarded
  fs.mkdirSync(path.join(repo, 'became dir'))
  fs.writeFileSync(path.join(repo, 'became dir', 'keep.txt'), 'keep\n')
  const dirRefused = await op('discard', { untracked: ['became dir'] }).then(() => null, (e) => e)
  ok(!!dirRefused && fs.existsSync(path.join(repo, 'became dir', 'keep.txt')), 'discard over ssh refuses a name that is a folder on the host', dirRefused?.message)
  fs.rmSync(path.join(repo, 'became dir'), { recursive: true, force: true })
  fs.writeFileSync(path.join(repo, 'scrap.txt'), 'x\n')
  await op('discard', { untracked: ['scrap.txt'] })
  ok(!fs.existsSync(path.join(repo, 'scrap.txt')), 'discard over ssh still removes a plain untracked file')
  g(repo, 'checkout', '--', 'a.txt')

  // working-tree files: read, write (new folder) + stage, and the outside-the-repo guard
  await op('writeWorkFile', { file: 'dir one/b.txt', text: 'hello\n', stage: true })
  ok(fs.readFileSync(path.join(repo, 'dir one/b.txt'), 'utf8') === 'hello\n' && /dir one\/b.txt/.test(g(repo, 'diff', '--cached', '--name-only')), 'writeWorkFile on the host, staged')
  ok((await op('readWorkFile', { file: 'dir one/b.txt' })) === 'hello\n', 'readWorkFile on the host')
  {
    const { fsx, onHost } = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
    const remoteSize = await onHost(HOST, () => fsx.size(sp(path.join(repo, 'dir one/b.txt'))))
    ok(remoteSize === 6, 'fsx.size on the host', String(remoteSize))
    write('a.txt', 'edited\n')
    const [rHead, lHead, rWork, lWork] = await Promise.all([
      op('fileText', { ref: 'HEAD', file: 'a.txt' }, R),
      op('fileText', { ref: 'HEAD', file: 'a.txt' }, repo),
      op('fileText', { ref: '', file: 'a.txt' }, R),
      op('fileText', { ref: '', file: 'a.txt' }, repo)
    ])
    ok(JSON.stringify(rHead) === JSON.stringify(lHead) && rHead.text === '2\n', 'fileText HEAD matches local over ssh', JSON.stringify(rHead))
    ok(JSON.stringify(rWork) === JSON.stringify(lWork) && rWork.text === 'edited\n', 'fileText working tree matches local over ssh', JSON.stringify(rWork))
    g(repo, 'checkout', '--', 'a.txt')
  }
  const outside = await op('readWorkFile', { file: '../outside.txt' }).then(() => null, (e) => e)
  ok(outside && /outside the repository/.test(outside.message), 'outside path rejected on the host', outside?.message)
  fs.writeFileSync(path.join(W, 'secret.txt'), 's')
  // Windows makes symlinks only with Developer Mode or admin rights: the check is skipped there then
  let linked = true
  try {
    fs.symlinkSync(path.join(W, 'secret.txt'), path.join(repo, 'link.txt'))
  } catch (e) {
    if (e.code !== 'EPERM') throw e
    linked = false
    console.log('SKIP symlink escape rejected on the host (symlinks need Developer Mode on Windows)')
  }
  if (linked) {
    const viaLink = await op('readWorkFile', { file: 'link.txt' }).then(() => null, (e) => e)
    ok(viaLink && /outside the repository/.test(viaLink.message), 'symlink escape rejected on the host', viaLink?.message)
    fs.rmSync(path.join(repo, 'link.txt'))
  }
  g(repo, 'commit', '-qm', 'b')

  // a merge conflict: state, sides, conflict text through a temp folder on the host
  g(repo, 'switch', '-qc', 'side')
  commit('a.txt', 'side\n', 'side change')
  g(repo, 'switch', '-q', 'main')
  commit('a.txt', 'main\n', 'main change')
  try {
    g(repo, 'merge', 'side')
  } catch {}
  const cst = await op('status')
  ok(cst.state === 'merge' && cst.sides?.incoming === 'side', 'merge state and sides read from the host', JSON.stringify({ state: cst.state, sides: cst.sides }))
  const ct = await op('conflictText', { file: 'a.txt' })
  ok(/<<<<<<< current[\s\S]*main[\s\S]*>>>>>>> incoming/.test(ct.text) && ct.hasBase, 'conflictText via temp files on the host', ct.text)
  g(repo, 'merge', '--abort')

  // interactive rebase: reword through the host's sh (no Node there), with editors set in the host's
  // environment (issue #13: they must not win over ours; the stand-in ssh passes this one on)
  process.env.GIT_EDITOR = process.env.GIT_SEQUENCE_EDITOR = 'false'
  const base = g(repo, 'rev-parse', 'HEAD~2')
  const todo = await op('rebaseTodo', { base })
  await op('rebaseInteractive', { base, todo: todo.map((t, i) => (i === 0 ? { ...t, action: 'reword', message: 'reworded "on" host' } : { ...t, action: 'pick' })) })
  ok(g(repo, 'log', '-2', '--format=%s').split('\n').includes('reworded "on" host'), 'interactive rebase reword on the host', g(repo, 'log', '-3', '--format=%s'))
  const before2 = +g(repo, 'rev-list', '--count', 'HEAD')
  const plan2 = (await op('rebaseTodo', { base: g(repo, 'rev-parse', 'HEAD~2') })).map((t, i) => ({ ...t, action: i ? 'squash' : 'pick' }))
  const sq = await op('rebaseInteractive', { base: g(repo, 'rev-parse', 'HEAD~2'), todo: plan2 }).then(() => '', (x) => x.message)
  ok(!sq && +g(repo, 'rev-list', '--count', 'HEAD') === before2 - 1, 'interactive rebase squash on the host with GIT_EDITOR=false there', sq)
  delete process.env.GIT_EDITOR
  delete process.env.GIT_SEQUENCE_EDITOR

  // worktrees: listed and added by locator
  await op('worktreeAdd', { path: loc(path.join(W, 'wt two')), newBranch: 'wt-b' })
  const wts = await op('worktrees')
  ok(wts.length === 2 && wts.every((w) => w.path.startsWith(`ssh://${HOST}/`)), 'worktrees listed by locator', JSON.stringify(wts.map((w) => w.path)))
  const wst = await op('status', {}, loc(path.join(W, 'wt two')))
  ok(wst.branch === 'wt-b', 'a worktree locator works as a repository', wst.branch)

  // the Git Control tab and file opening go through editor.open with a workspace-relative path
  await handlers['tab.open']({ repo: R })
  const tabFile = JSON.parse(fs.readFileSync(path.join(repo, 'Git.control'), 'utf8'))
  ok(tabFile.repo === R, 'tab file names the repository by locator', JSON.stringify(tabFile))
  ok(opened.at(-1)?.workspaceId === 'ws-remote' && opened.at(-1)?.path === 'Git.control', 'tab opened in the remote workspace', JSON.stringify(opened))
  ok(fs.readFileSync(path.join(repo, '.git/info/exclude'), 'utf8').includes('Git.control'), 'tab file ignored on the host')
  await handlers['file.open']({ repo: R, file: 'dir one/b.txt' })
  ok(opened.at(-1)?.path === 'dir one/b.txt', 'file opened by workspace-relative path', JSON.stringify(opened.at(-1)))

  // Open path on a server: whether a folder (here one whose name ends in a space) exists is asked on that server
  {
    const em = path.join(W, process.platform === 'win32' ? 'EM' : 'EM ') // Windows drops a trailing space from a folder name
    fs.mkdirSync(em)
    const sent = dests().length
    const there = await handlers['repo.inside']({ path: loc(em), fresh: true })
    ok(there.isDir === true && !there.isRepo && dests().length - sent >= 2, 'repo.inside on a server asks the server whether the folder exists', JSON.stringify([there.isDir, dests().length - sent]))
  }
  // a folder of repositories on a server: looked for there, each answered by locator
  {
    const fr = path.join(W, 'folder-of-repos')
    for (const k of ['kid', 'two', 'three']) initOn(W, `${k}main`, path.join(fr, k))
    g(W, 'init', '-q', path.join(fr, 'kid', 'inner')) // inside a repository: that repository's business
    initOn(W, 'x/ymain', path.join(fr, 'x', 'y')) // two folders down: found
    g(W, 'init', '-q', path.join(fr, 'a', 'b', 'c')) // three folders down: further than a folder is searched
    const trips = dests().length
    const ans = await handlers['repo.inside']({ path: loc(fr), fresh: true })
    const used = dests().length - trips
    // asked of the server (a scan of this computer asks it nothing), all branches in one question (one each would be 6)
    // four questions: is it a repository, the search, the branches, what is there
    const want = ['kid', 'three', 'two', 'x/y']
    ok(!ans.isRepo && ans.path === loc(fr) && ans.children.map((c) => c.name).join() === want.join() && ans.children.every((c) => c.path === loc(path.join(fr, c.name)) && c.branch === `${c.name}main`) && used === 4, 'repo.inside on a server finds the repositories two folders down on that server, by locator, with all branches in one question', JSON.stringify({ ans, used }))
    if (process.platform !== 'win32') {
      fs.symlinkSync(fr, path.join(W, 'link-to-repos'))
      const viaLink = await handlers['repo.inside']({ path: loc(path.join(W, 'link-to-repos')), fresh: true })
      ok(viaLink.children.length === 4 && viaLink.children[0].name === 'kid', 'a server folder opened through a link still shows the repositories inside it', JSON.stringify(viaLink.children))
      fs.unlinkSync(path.join(W, 'link-to-repos'))
    }
    fs.rmSync(fr, { recursive: true, force: true }) // the server scans below this folder later
    // more than 50 repositories, some with a quote in the name: two branch questions, each branch in its place
    const many = path.join(W, 'many-repos')
    const names = Array.from({ length: 52 }, (_, i) => `r${String(i).padStart(2, '0')}${i % 5 ? '' : "'q"}`)
    for (const [i, n] of names.entries()) initOn(W, `b${i}`, path.join(many, n))
    const before = dests().length
    const lot = await handlers['repo.inside']({ path: loc(many), fresh: true })
    const asked = dests().length - before
    // not on Windows: Git's sh, the server here, starts git too slowly for the 10 s budget and gives git.exe no usable path with a quote
    if (process.platform === 'win32') ok(lot.children.length === 52, 'a server folder of 52 repositories lists them all', String(lot.children.length))
    else ok(lot.children.length === 52 && lot.children.every((c) => c.branch === `b${names.indexOf(c.name)}`) && asked === 5, 'a server folder of 52 repositories gets every branch, in two questions', JSON.stringify({ asked, bad: lot.children.filter((c) => c.branch !== `b${names.indexOf(c.name)}`).slice(0, 3) }))
    if (process.platform !== 'win32') {
      // the server's shell fails one branch command (FAIL_AT): that batch and every later one get no branch, the server
      // is not asked again, the folder still opens; the paths travel on stdin, never in the command
      const wrap = path.join(W, 'fail-branch.sh')
      fs.writeFileSync(wrap, '#!/bin/sh\ncase "$2" in *"read -r d"*) case "$2" in *many-repos*) echo paths >> "$BRANCH_CALLS" ;; *) echo stdin >> "$BRANCH_CALLS" ;; esac; [ -n "$STALL" ] && { exec >/dev/null 2>&1; sleep 20; exit 1; }; [ -n "$SLOW" ] && { [ "$(wc -l < "$BRANCH_CALLS")" -eq 1 ] && sleep 1 || { exec >/dev/null 2>&1; sleep 6; exit 1; }; }; [ -n "$FAIL_AT" ] && [ "$(wc -l < "$BRANCH_CALLS")" -eq "$FAIL_AT" ] && exit 1 ;; esac\n[ -n "$STALL_CONNECT" ] && case "$2" in "echo gc-%OS%"*) exec >/dev/null 2>&1; sleep 4; exit 0 ;; esac\n[ -n "$STALL_LOGIN" ] && case "$2" in *gc-path*) exec >/dev/null 2>&1; sleep 4; exit 0 ;; esac\n[ -n "$FAIL_ALL" ] && [ -s "$BRANCH_CALLS" ] && exit 1\nexec sh "$@"\n', { mode: 0o755 })
      for (const failAt of [1, 2]) {
        const calls = path.join(W, `branch-calls-${failAt}`)
        Object.assign(process.env, { FAKE_LOGIN_SHELL: wrap, BRANCH_CALLS: calls, FAIL_AT: String(failAt) })
        try {
          const part = await handlers['repo.inside']({ path: loc(many), fresh: true })
          const byName = part.children.map((c) => [names.indexOf(c.name), c.branch]).sort((a, b) => a[0] - b[0])
          const right = byName.every(([i, b]) => b === (failAt === 2 && i < 50 ? `b${i}` : ''))
          const sent = fs.readFileSync(calls, 'utf8').trim().split('\n')
          ok(part.children.length === 52 && right && sent.join() === Array(failAt).fill('stdin').join(), `a failed branch command (number ${failAt}) blanks its batch and the rest, asks no more, and paths go on stdin`, JSON.stringify({ sent, wrong: byName.filter(([i, b]) => b !== (failAt === 2 && i < 50 ? `b${i}` : '')).slice(0, 3) }))
        } finally {
          for (const k of ['FAKE_LOGIN_SHELL', 'BRANCH_CALLS', 'FAIL_AT']) delete process.env[k]
        }
      }
      // the server fails every command once the branch questions start: the list still comes, without branches
      Object.assign(process.env, { FAKE_LOGIN_SHELL: wrap, BRANCH_CALLS: path.join(W, 'branch-calls-all'), FAIL_AT: '1', FAIL_ALL: '1' })
      try {
        const lost = await handlers['repo.inside']({ path: loc(many), fresh: true }).then((x) => x, (e) => e)
        ok(lost.isDir === true && lost.children?.length === 52 && lost.children.every((c) => c.branch === ''), 'a server that fails every command once the branch questions start still gives the folder and its repositories', lost.message || JSON.stringify({ isDir: lost.isDir, n: lost.children?.length }))
      } finally {
        for (const k of ['FAKE_LOGIN_SHELL', 'BRANCH_CALLS', 'FAIL_AT', 'FAIL_ALL']) delete process.env[k]
      }
      // the long sleeps below let go of the pipes first: a real ssh, once stopped, closes its end, while this stand-in
      // hands its pipes to the shell, which would keep them open until it ends
      const { branchesOf, onHost, remote } = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
      const pause = (ms) => new Promise((r) => setTimeout(r, ms))
      const same = (got, want) => got.length === want.length && want.every((x, k) => got[k] === x) // walks the expected: a hole in got fails
      const blanks = (n) => Array(n).fill('')
      const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).length : 0)
      // all six session slots free: six 1 s commands end together, while one slot still held makes the sixth wait a second more
      const slotsFree = async () => {
        const t = Date.now()
        await Promise.all(Array.from({ length: 6 }, () => onHost(HOST, () => remote(HOST, 'sleep 1'))))
        return Date.now() - t < 1900
      }
      // four batches that all answer within the budget: every branch in its place
      const all = await onHost(HOST, () => branchesOf([0, 1, 2].flatMap(() => names.map((n) => sp(path.join(many, n))))))
      ok(all.length === 156 && all.every((b, k) => b === `b${k % 52}`), 'four branch batches within the budget answer in full', JSON.stringify({ blank: all.filter((b) => !b).length }))
      // the server stops answering at the first branch question: after the 10 s budget the list comes without branches,
      // the stalled command is stopped (its slot free again) and nothing more is asked
      const stallLog = path.join(W, 'branch-calls-stall')
      Object.assign(process.env, { FAKE_LOGIN_SHELL: wrap, BRANCH_CALLS: stallLog, STALL: '1' })
      try {
        const t0 = Date.now()
        const hung = await handlers['repo.inside']({ path: loc(many), fresh: true }).then((x) => x, (e) => e)
        const took = Date.now() - t0
        ok(took > 9000 && took < 12000 && hung.isDir === true && hung.children?.length === 52 && hung.children.every((c) => c.branch === '') && lines(stallLog) === 1, 'a server that hangs on the branch questions gives the list after the 10 s budget, asked once', hung.message || JSON.stringify({ took, isDir: hung.isDir, n: hung.children?.length, asked: lines(stallLog) }))
        ok(await slotsFree(), 'the stalled branch command no longer holds a session slot')
      } finally {
        for (const k of ['FAKE_LOGIN_SHELL', 'BRANCH_CALLS', 'STALL']) delete process.env[k]
      }
      // one budget for every branch question: the first answers in 1 s, the second would take 6 s, so after the 3 s budget
      // only the first counts, the second is stopped and no third is sent
      const dirs = [0, 1, 2].flatMap(() => names.map((n) => sp(path.join(many, n))))
      const slowLog = path.join(W, 'branch-calls-slow')
      Object.assign(process.env, { FAKE_LOGIN_SHELL: wrap, BRANCH_CALLS: slowLog, SLOW: '1' })
      try {
        const t0 = Date.now()
        const got = await onHost(HOST, () => branchesOf(dirs, 3000))
        const took = Date.now() - t0
        const want = dirs.map((_, k) => (k < 50 ? `b${k % 52}` : ''))
        await pause(500)
        ok(took > 2500 && took < 4000 && same(got, want) && lines(slowLog) === 2, 'the branch questions share one budget: the first answered, the second stopped at it, no third', JSON.stringify({ took, kept: got.filter(Boolean).length, asked: lines(slowLog) }))
        ok(await slotsFree(), 'the branch command stopped at the budget no longer holds a session slot')
      } finally {
        for (const k of ['FAKE_LOGIN_SHELL', 'BRANCH_CALLS', 'SLOW']) delete process.env[k]
      }
      // the budget covers the wait for a session slot: with every slot busy for 3 s, a 1 s budget answers in about 1 s,
      // and the batch still waiting is dropped: it never runs once the slots free. An ordinary request queued ahead of
      // it keeps its place and runs
      const busyLog = path.join(W, 'branch-calls-busy')
      Object.assign(process.env, { FAKE_LOGIN_SHELL: wrap, BRANCH_CALLS: busyLog })
      try {
        const busy = Array.from({ length: 6 }, () => onHost(HOST, () => remote(HOST, 'sleep 3')).then((r) => r.code, (e) => e.message))
        const ahead = onHost(HOST, () => remote(HOST, 'echo ahead')).then((r) => r.out.toString().trim(), (e) => e.message)
        const t1 = Date.now()
        const queued = await onHost(HOST, () => branchesOf(dirs.slice(0, 52), 1000))
        const waited = Date.now() - t1
        const held = await Promise.all(busy)
        const aheadSaid = await Promise.race([ahead, pause(3000).then(() => 'still waiting')])
        await pause(500)
        ok(aheadSaid === 'ahead' && held.every((c) => c === 0) && waited > 800 && waited < 2000 && same(queued, blanks(52)) && lines(busyLog) === 0, 'the branch budget covers the wait for a session slot, and the waiting batch never runs', JSON.stringify({ waited, aheadSaid, kept: queued.filter(Boolean).length, ranLater: lines(busyLog) }))
        ok(await slotsFree(), 'the batch given up while it waited takes no session slot later')
      } finally {
        for (const k of ['FAKE_LOGIN_SHELL', 'BRANCH_CALLS']) delete process.env[k]
      }
      // the budget covers opening the connection: a server not reached yet whose first contact takes 4 s gets a 1 s
      // budget answer in about 1 s; that first contact had started, and nothing more (login path, branch command)
      // is sent there once it ends for the lookup given up. Another request waiting on the same first contact is not
      // given up with it: the contact goes on, and that request runs once it is open
      Object.assign(process.env, { FAKE_LOGIN_SHELL: wrap, STALL_CONNECT: '1' })
      try {
        const toBox = () => dests().filter((d) => d === 'slow-box').length
        const t3 = Date.now()
        const lookup = onHost('slow-box', () => branchesOf(dirs.slice(0, 52), 1000))
        for (let i = 0; i < 80 && toBox() < 1; i++) await pause(10) // the lookup has started the first contact
        const joined = toBox() // the other request joins it, rather than opening it
        const other = onHost('slow-box', () => remote('slow-box', 'echo still-here')).then((r) => r.out.toString().trim(), (e) => e.message)
        const fresh = await lookup
        const opened = Date.now() - t3
        const started = toBox()
        const otherSaid = await other
        await pause(300)
        // after the first contact: the other request's login-path question and its command, nothing for the lookup
        ok(opened > 800 && opened < 2000 && same(fresh, blanks(52)) && joined === 1 && started === 1 && otherSaid === 'still-here' && toBox() === 3, 'the branch budget covers opening the connection, the contact goes on for another request, and nothing more is sent for the lookup', JSON.stringify({ opened, joined, started, otherSaid, after: toBox() }))
        // alone on a host not reached yet: once the slow first contact ends, the lookup given up sends nothing more
        const toBox2 = () => dests().filter((d) => d === 'slow-box-2').length
        const t4 = Date.now()
        const alone = await onHost('slow-box-2', () => branchesOf(dirs.slice(0, 52), 1000))
        const gaveUp = Date.now() - t4
        await pause(5500) // the 4 s first contact may have started up to 1 s before the lookup gave up
        ok(gaveUp < 2000 && same(alone, blanks(52)) && toBox2() === 1, 'a lookup given up while the first contact opens sends nothing once it is open', JSON.stringify({ gaveUp, after: toBox2() }))
      } finally {
        for (const k of ['FAKE_LOGIN_SHELL', 'STALL_CONNECT']) delete process.env[k]
      }
      // the budget covers the login-path question too: on a host whose connection opens at once but whose login shell
      // takes 4 s to answer, a 1 s budget answers in about 1 s and the branch command is never sent there
      Object.assign(process.env, { FAKE_LOGIN_SHELL: wrap, STALL_LOGIN: '1' })
      try {
        const toBox3 = () => dests().filter((d) => d === 'slow-login').length
        const t5 = Date.now()
        const asked = await onHost('slow-login', () => branchesOf(dirs.slice(0, 52), 1000))
        const answered = Date.now() - t5
        await pause(4500)
        // connection and login-path question only: no branch command after the login shell answers
        ok(answered > 800 && answered < 2000 && same(asked, blanks(52)) && toBox3() === 2, 'the branch budget covers the login-path question, and the command never runs after', JSON.stringify({ answered, after: toBox3() }))
      } finally {
        for (const k of ['FAKE_LOGIN_SHELL', 'STALL_LOGIN']) delete process.env[k]
      }
    }
    fs.rmSync(many, { recursive: true, force: true })
  }
  // a detached tab on the host: written there, opened through editor.open, old tab files pruned (R6-S2, R9-S1)
  {
    const DAY = 24 * 3600 * 1000
    const td = path.join(repo, '.git-control')
    fs.mkdirSync(td, { recursive: true })
    const aged = (n, ms) => {
      const f = path.join(td, n)
      fs.writeFileSync(f, '{}')
      fs.utimesSync(f, new Date(Date.now() - ms), new Date(Date.now() - ms))
      return f
    }
    const oldTab = aged('old 0000000001.gitgraph', 7 * DAY + 3600e3)
    const midTab = aged('mid 0000000002.gitgraph', 7 * DAY - 3600e3)
    const hash = g(repo, 'rev-parse', 'HEAD')
    const trips0 = dests().length
    const d = await handlers['tab.detach']({ repo: R, sheet: { kind: 'commit', hash }, label: `Commit ${hash.slice(0, 7)}` })
    // every question to the server is a round trip that Detach waits for: few, asked together where they can be
    const trips = dests().length - trips0
    ok(trips <= 7, 'a Detach on a server asks it at most 7 times (the old tab files are tidied after the tab opens)', String(trips))
    const name = path.basename(d.file)
    ok(fs.existsSync(path.join(td, name)) && JSON.parse(fs.readFileSync(path.join(td, name), 'utf8')).repo === R, 'detached tab file written on the host, naming the repository by locator', d.file)
    ok(opened.at(-1)?.workspaceId === 'ws-remote' && opened.at(-1)?.path === `.git-control/${name}`, 'detached tab opened by workspace-relative path', JSON.stringify(opened.at(-1)))
    for (let i = 0; i < 100 && fs.existsSync(oldTab); i++) await new Promise((r) => setTimeout(r, 50)) // tidied after the tab opens
    ok(!fs.existsSync(oldTab) && fs.existsSync(midTab), 'remote tab files unused over 7 days are pruned', JSON.stringify(fs.readdirSync(td)))
    ok(!g(repo, 'status', '--porcelain', '--', '.git-control'), 'the remote tab folder is ignored')
    fs.utimesSync(path.join(td, name), new Date(Date.now() - 9 * DAY), new Date(Date.now() - 9 * DAY))
    const t = await handlers['tab.touch']({ repo: R, key: d.file.slice(-19, -9) })
    ok(t.touched && Date.now() - fs.statSync(path.join(td, name)).mtimeMs < 60e3, 'tab.touch marks a remote tab file as used', JSON.stringify(t))
  }

  // a merge request's checkout, asked from a repository on the host: checked there, answered by locator (R16)
  {
    const sp2 = path.join(W, 'ssh-proj')
    g(W, 'init', '-q', sp2)
    g(sp2, 'remote', 'add', 'origin', 'https://gitlab.one.test/team/sshproj.git')
    const mine = await handlers['reviews.checkout']({ provider: 'gitlab', host: 'gitlab.one.test', repo: 'team/sshproj', local: loc(sp2) })
    ok(mine.path === loc(sp2), "the host repository is the checkout of its own project's request", JSON.stringify(mine))
    const theirs = await handlers['reviews.checkout']({ provider: 'gitlab', host: 'gitlab.one.test', repo: 'team/elsewhere', local: loc(sp2) })
    ok(theirs.path === null, "another project's request has no checkout in the host repository", JSON.stringify(theirs))
    fs.rmSync(sp2, { recursive: true, force: true }) // later scans of the folder count its projects
  }

  // Git.control and .gitignore committed as symlinks: never written through (the file they point to stays)
  const linkGuard = async (dir, r, where) => {
    const victim = path.join(W, `victim-${where}`)
    fs.writeFileSync(victim, 'keep\n')
    for (const f of ['Git.control', '.gitignore']) fs.rmSync(path.join(dir, f), { force: true }), fs.symlinkSync(victim, path.join(dir, f))
    const tabErr = await handlers['tab.open']({ repo: r }).then(() => null, (e) => e)
    // a link is not a tab file Git Control made: left as it is, and the tab opens from .git-control/ instead
    ok(fs.readFileSync(victim, 'utf8') === 'keep\n' && fs.lstatSync(path.join(dir, 'Git.control')).isSymbolicLink() && (tabErr || fs.existsSync(path.join(dir, '.git-control', 'Git.control'))), `Git.control symlink not written through (${where})`, tabErr?.message)
    const ignErr = await op('ignore', { pattern: '*.log' }, r).then(() => null, (e) => e)
    ok(ignErr && /symbolic link/.test(ignErr.message) && fs.readFileSync(victim, 'utf8') === 'keep\n', `.gitignore symlink not written through (${where})`, ignErr?.message)
    for (const f of ['Git.control', '.gitignore']) fs.rmSync(path.join(dir, f), { force: true })
  }
  if (canSymlink) await linkGuard(repo, R, 'on the host')
  else console.log('SKIP Git.control / .gitignore symlink checks (symlinks need Developer Mode on Windows)')

  // Ignore on the host: a read of .gitignore that fails (the line drops, twice) is never taken for an empty file
  {
    const drop = process.env.FAKE_SSH_DROP
    const gi = path.join(repo, '.gitignore')
    const kept = 'node_modules/\r\n.env\r\nsecrets/'
    fs.writeFileSync(gi, kept)
    fs.writeFileSync(drop, JSON.stringify({ match: 'cat --.*\\.gitignore', when: 'before', times: 2 }))
    const e = await op('ignore', { pattern: 'dist/' }).then(() => null, (x) => x)
    fs.rmSync(drop, { force: true })
    ok(e && /Could not read .*\.gitignore/.test(e.message) && fs.readFileSync(gi, 'utf8') === kept, 'ignore on the host with a failed read rejects and the file keeps its lines', e?.message ?? JSON.stringify(fs.readFileSync(gi, 'utf8')))
    const ex = path.join(repo, '.git', 'info', 'exclude')
    const exKept = fs.readFileSync(ex, 'utf8')
    fs.writeFileSync(drop, JSON.stringify({ match: 'cat --.*info/exclude', when: 'before', times: 2 }))
    const e2 = await handlers['repo.ignoreGraphFiles']({ repo: R }).then(() => null, (x) => x)
    fs.rmSync(drop, { force: true })
    ok(e2 && /Could not read .*exclude/.test(e2.message) && fs.readFileSync(ex, 'utf8') === exKept, 'a failed read of .git/info/exclude on the host is not written over', e2?.message)
    // as before: CRLF lines and a missing last line break kept, one line added; a missing file made
    await op('ignore', { pattern: 'dist/' })
    ok(fs.readFileSync(gi, 'utf8') === kept + '\ndist/\n', 'ignore on the host appends one line and keeps CRLF and the missing last line break', JSON.stringify(fs.readFileSync(gi, 'utf8')))
    if (process.platform !== 'win32') {
      fs.chmodSync(gi, 0o640)
      await op('ignore', { pattern: 'out/' })
      ok((fs.statSync(gi).mode & 0o777) === 0o640, 'ignore on the host keeps the file mode', (fs.statSync(gi).mode & 0o777).toString(8))
    }
    fs.rmSync(gi)
    await op('ignore', { pattern: 'dist/' })
    ok(fs.readFileSync(gi, 'utf8') === 'dist/\n', 'ignore on the host makes a missing .gitignore', fs.readFileSync(gi, 'utf8'))
    fs.rmSync(gi)
    fs.rmSync(drop + '.log', { force: true }) // the drop checks further down count their own
  }

  // asked several times at once (the side panel and a tab both load): each line is added once
  {
    const fr = path.join(W, 'ignore-at-once')
    g(W, 'init', '-q', fr)
    const at = loc(fr)
    await Promise.all([...Array(6)].flatMap(() => [handlers['repo.ignoreGraphFiles']({ repo: at }), handlers.git({ repo: at, op: 'ignore', args: { pattern: 'dist/' } })]))
    const count = (f, l) => fs.readFileSync(path.join(fr, f), 'utf8').split(/\r?\n/).filter((x) => x === l).length
    const n = { gitgraph: count('.git/info/exclude', '*.gitgraph'), dist: count('.gitignore', 'dist/') }
    ok(n.gitgraph === 1 && n.dist === 1, 'ignoreGraphFiles and ignore called at once on the host: each line once', JSON.stringify(n))
    fs.rmSync(fr, { recursive: true, force: true })
  }
  // repo.check gives a locator back
  const chk = await handlers['repo.check']({ path: R })
  ok(chk.ok && chk.toplevel === R, 'repo.check answers with a locator', JSON.stringify(chk))

  // an unreachable host: a clear error, and quickly the second time
  const down = `ssh://down-host${sp(repo)}`
  const e1 = await op('status', {}, down).then(() => null, (e) => e)
  ok(e1 && /Could not reach down-host over SSH/.test(e1.message) && /To fix it:\n1\. .*ssh -o BatchMode=yes down-host/.test(e1.message), 'unreachable host explains, step by step, what to do', e1?.message)
  const before = dests().filter((d) => d === 'down-host').length
  const e2 = await op('status', {}, down).then(() => null, (e) => e)
  ok(e2 && dests().filter((d) => d === 'down-host').length === before, 'unreachable host fails fast without dialing again')
  // the line drops under a command (FAKE_SSH_DROP in fake-ssh.mjs): a read is sent once more on a new connection
  // and answers; a write never is, as it may have been done before the answer was lost
  {
    const drop = process.env.FAKE_SSH_DROP
    const dropLog = drop + '.log'
    const dropped = () => (fs.existsSync(dropLog) ? fs.readFileSync(dropLog, 'utf8').split('\n').filter(Boolean) : [])
    try {
      // a shared connection dead after the computer slept: the first status after waking fails before it runs
      fs.writeFileSync(drop, JSON.stringify({ match: "'status'", when: 'before', times: 1 }))
      const woke = await op('status').then((x) => x, (e) => e)
      ok(woke.branch === 'main' && dropped().length === 1, 'a status whose connection dropped is sent again and answers', woke.message || JSON.stringify(dropped()))
      // the server goes away for good in the middle: two tries, then the error, never a loop; a dropped line,
      // not a host to set up
      fs.writeFileSync(drop, JSON.stringify({ match: "'status'", when: 'before', times: 5 }))
      const gone = await op('status').then(() => null, (e) => e)
      ok(gone && /^The connection to tgt-1 dropped \(.*\)\. Try again\.$/.test(gone.message) && dropped().length === 3, 'a status that drops again says the connection dropped, after one more try', gone?.message || JSON.stringify(dropped()))
      fs.rmSync(drop)
      // the file helpers' reads too: each sent again on a dropped line
      const { fsx, onHost: onH, remote: rem } = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
      const before = dropped().length
      const f = sp(path.join(repo, 'a.txt'))
      const reads = []
      for (const [match, read] of [['test -e', () => fsx.exists(f)], ['cat --', () => fsx.read(f, 'utf8')], ['wc -c', () => fsx.size(f)], ['echo link', () => fsx.kind(sp(repo))]]) {
        fs.writeFileSync(drop, JSON.stringify({ match, when: 'before', times: 1 }))
        reads.push(await onH(HOST, read).catch((e) => e.message))
      }
      ok(Array.isArray(reads) && reads[0] === true && reads[1] === fs.readFileSync(path.join(repo, 'a.txt'), 'utf8') && reads[3] === 'dir' && dropped().length === before + 4, 'exists, read, size and kind are sent again on a dropped line', reads.message || JSON.stringify(reads))
      fs.rmSync(drop)
      // a file the worker writes there: never sent twice, and the message says it may be done
      fs.writeFileSync(drop, JSON.stringify({ match: 'cat > ', when: 'after', times: 5 }))
      const wrote = await onH(HOST, () => fsx.write(sp(path.join(repo, 'wrote.txt')), 'w\n')).then(() => null, (e) => e)
      ok(wrote && /may already have been made/.test(wrote.message) && fs.readFileSync(path.join(repo, 'wrote.txt'), 'utf8') === 'w\n' && dropped().filter((l) => /cat > /.test(l)).length === 1, 'a file write whose answer was lost is sent once, and says it may be done', wrote?.message)
      fs.rmSync(drop)
      fs.rmSync(path.join(repo, 'wrote.txt'))
      // many reads at once after waking, every first try dropped: all answer, and the line is opened again once
      const box = 'wake-box'
      await onH(box, () => rem(box, 'echo warm', { again: true }))
      const opens = () => fs.readFileSync(sshCmds, 'utf8').split('\n').filter((l) => l === `${box} echo gc-%OS%-$PSVersionTable-$OS-$IsWindows-gc`).length // the first line to a server (PROBE in hosts.mjs)
      const opened0 = opens()
      fs.writeFileSync(drop, JSON.stringify({ match: 'echo many', when: 'before', once: true }))
      const many8 = await Promise.all(Array.from({ length: 8 }, (_, k) => onH(box, () => rem(box, `echo many${k}`, { again: true })).then((r) => r.out.toString().trim(), (e) => e.message)))
      ok(many8.every((x, k) => x === `many${k}`) && opens() === opened0 + 1, 'eight reads dropped at once all answer, and the line is opened again once', JSON.stringify({ many8, reopened: opens() - opened0 }))
      fs.rmSync(drop)
      // a commit done there whose answer was lost: an error, and the commit made once
      const n = +g(repo, 'rev-list', '--count', 'HEAD')
      write('dropped.txt', 'x\n')
      g(repo, 'add', 'dropped.txt')
      fs.writeFileSync(drop, JSON.stringify({ match: "'commit'", when: 'after', times: 5 }))
      const lost = await op('commit', { message: 'made once' }).then(() => null, (e) => e)
      ok(lost && +g(repo, 'rev-list', '--count', 'HEAD') === n + 1 && dropped().filter((l) => /'commit'/.test(l)).length === 1, 'a commit whose answer was lost is made once and never sent again', lost?.message || JSON.stringify(dropped()))
      ok(lost && /^The connection to tgt-1 dropped while the change was being made \(.*\)\. The change may already have been made there: refresh and look before you do it again\.$/.test(lost.message) && !/Could not reach|ssh-copy-id|To fix it/.test(lost.message), 'that commit says the connection dropped and it may be done, with no setup steps', lost?.message)
      // one poll of the panel on a line that drops under every git command's first try: answers, never "change"
      const markers = () => { for (const n of fs.readdirSync(path.dirname(drop))) if (n.startsWith(path.basename(drop) + '.') && /\.[0-9a-f]{40}$/.test(n)) fs.rmSync(path.join(path.dirname(drop), n)) }
      const everyGit = (when) => (markers(), fs.writeFileSync(drop, JSON.stringify({ match: 'safe.bareRepository', when, once: true })))
      write('poll.txt', 'p\n')
      g(repo, 'stash', 'push', '-u', '-m', 'poll')
      write('a.txt', 'changed\n')
      everyGit('before')
      const pollDrops = dropped().length
      const polled = {}
      for (const [o, a] of [['status', {}], ['refs', {}], ['log', { limit: 10 }], ['diff', { file: 'a.txt' }], ['stashList', {}], ['stashShow', { ref: 'stash@{0}' }], ['worktrees', {}], ['remotes', {}], ['configList', {}], ['reflog', {}], ['submodules', {}], ['undoInfo', {}], ['blame', { file: 'a.txt' }]])
        polled[o] = await op(o, a).then(() => 'ok', (e) => e.message)
      ok(Object.values(polled).every((v) => v === 'ok') && dropped().length - pollDrops >= 13, 'one panel poll on a dropped line answers every read, never "change"', JSON.stringify(polled))
      g(repo, 'checkout', '--', 'a.txt')
      g(repo, 'stash', 'drop')
      // each writing op whose answer is lost: an error that says it may be done (a resend would have answered)
      everyGit('after')
      write('w1.txt', 'w\n')
      const writes = [['stage', { files: ['w1.txt'] }], ['unstage', { files: ['w1.txt'] }], ['stage', { files: ['w1.txt'] }], ['commit', { message: 'w' }], ['branchCreate', { name: 'wb' }], ['branchRename', { from: 'wb', to: 'wb2' }], ['checkout', { ref: 'wb2' }], ['checkout', { ref: 'main' }], ['branchDelete', { name: 'wb2' }], ['tagCreate', { name: 'wt' }], ['tagDelete', { name: 'wt' }], ['configSet', { key: 'x.y', value: '1' }], ['configUnset', { key: 'x.y' }], ['remoteAdd', { name: 'wr', url: '/nowhere' }], ['remoteSetUrl', { name: 'wr', url: '/elsewhere' }], ['remoteRemove', { name: 'wr' }], ['reset', { hash: 'HEAD~1', mode: 'soft' }], ['worktreePrune', {}]]
      const said = []
      for (const [o, a] of writes) {
        markers()
        said.push([o, await op(o, a).then(() => 'answered', (e) => (/may already have been made/.test(e.message) ? 'once' : e.message))])
      }
      fs.rmSync(drop)
      markers()
      ok(said.every(([, v]) => v === 'once'), 'each writing op whose answer is lost says so, and is not sent again', JSON.stringify(said.filter(([, v]) => v !== 'once')))
      g(repo, 'reset', '-q', 'HEAD')
      fs.rmSync(path.join(repo, 'w1.txt'), { force: true })
      // the line sorting, by the whole line
      const gitReadsOnly = worker.gitReadsOnly || (() => null) // an older worker has none: a FAIL, not a crash
      const readL = [['diff', '--no-color'], ['stash', 'list'], ['stash', 'show', '-p', 'stash@{0}'], ['worktree', 'list', '--porcelain'], ['config', '--get', 'a.b'], ['config', '--local', '--list', '-z'], ['remote'], ['remote', '-v'], ['remote', 'get-url', 'origin'], ['branch', '--show-current'], ['branch', '--merged', 'refs/heads/main', '--format=%(refname:strip=2)'], ['reflog', '-n', '300'], ['symbolic-ref', '-q', '--short', 'HEAD'], ['submodule', 'status', '--recursive'], ['tag', '--list'], ['hash-object', '--stdin'], ['merge-file', '-p', 'a', 'b', 'c'], ['format-patch', '-1', '--stdout', 'HEAD'], ['-c', 'core.editor=true', 'status']]
      const writesL = [['stash', 'push'], ['stash', 'pop'], ['worktree', 'prune'], ['config', '--local', 'a.b', '1'], ['config', '--unset-all', 'a.b'], ['config', '--get', 'a.b', '--unset'], ['remote', 'add', 'x', 'y'], ['branch', '-D', 'x'], ['branch', 'x', 'HEAD'], ['branch', '--merged', 'main', '-d', 'x'], ['reflog', 'expire'], ['symbolic-ref', 'HEAD', 'refs/heads/x'], ['submodule', 'update'], ['tag', 'x'], ['tag', '-d', 'x'], ['hash-object', '-w', '--stdin'], ['merge-file', 'a', 'b', 'c'], ['format-patch', '-1', 'HEAD'], ['commit', '-m', 'x'], ['fetch'], ['push'], ['credential', 'fill']]
      ok(readL.every((a) => gitReadsOnly(a)) && writesL.every((a) => !gitReadsOnly(a)), 'git lines are sorted into reads and writes by the whole line', JSON.stringify({ notRead: readL.filter((a) => !gitReadsOnly(a)), notWrite: writesL.filter((a) => gitReadsOnly(a)) }))
      // a host that refused keeps its pause while many reads are sent to it
      const downs = () => dests().filter((d) => d === 'down-host').length
      const d0 = downs()
      await Promise.all(Array.from({ length: 4 }, () => onH('down-host', () => rem('down-host', 'echo x', { again: true })).catch(() => {})))
      ok(downs() - d0 <= 1, 'reads to a refused host do not dial it again during its pause', String(downs() - d0))
      // host keys: a new server, and one whose key changed; never a step that skips the check
      const newKey = await onH('newkey-host', () => rem('newkey-host', 'echo x')).then(() => null, (e) => e)
      ok(newKey && /does not know the server's key yet/.test(newKey.message) && /run: ssh newkey-host 'git --version'/.test(newKey.message) && /fingerprint/.test(newKey.message) && !/ssh-copy-id|StrictHostKeyChecking|BatchMode/.test(newKey.message), 'a new server: check the fingerprint once in a terminal, no ssh-copy-id', newKey?.message)
      // an alias on another port: the name known_hosts holds, as ssh says it, never the alias
      const aliased = await onH('changed-alias', () => rem('changed-alias', 'echo x')).then(() => null, (e) => e)
      ok(aliased && /ssh-keygen -R "\[build\.example\.com\]:2222"/.test(aliased.message) && !/-R "?changed-alias/.test(aliased.message), 'a changed key behind an alias with a port names the key as known_hosts holds it', aliased?.message)
      const changed = await onH('changedkey-host', () => rem('changedkey-host', 'echo x')).then(() => null, (e) => e)
      ok(changed && /not the one this computer knows/.test(changed.message) && /somebody is between you and the server/.test(changed.message) && /Ask whoever runs the server/.test(changed.message) && /ssh-keygen -R "changedkey-host"/.test(changed.message) && !/ssh-copy-id|StrictHostKeyChecking|UserKnownHostsFile/.test(changed.message), 'a changed key: ask whoever runs the server before removing the old key, no command that skips the check', changed?.message)
    } finally {
      fs.rmSync(drop, { force: true })
    }
  }
  // a repository Git refuses to read there (here a broken config; also another owner) is not a plain folder with one inside
  const refused = path.join(W, '.refused')
  for (const d of [refused, path.join(refused, 'sub')]) g(W, 'init', '-q', d)
  fs.writeFileSync(path.join(refused, '.git', 'config'), '[core\n')
  const no = await handlers['repo.inside']({ path: loc(refused), fresh: true }).then((x) => x, (e) => e)
  ok(no instanceof Error && /bad config/.test(no.message), 'repo.inside on a server says why Git refuses a repository, never the one inside it', JSON.stringify(no.message || no))
  fs.rmSync(path.join(refused, '.git'), { recursive: true })
  fs.writeFileSync(path.join(refused, '.git'), 'gitdir: /gone/worktrees/app\n')
  const cut = await handlers['repo.inside']({ path: loc(refused), fresh: true }).then((x) => x, (e) => e)
  ok(cut instanceof Error && /not a git repository|gitfile/.test(cut.message), 'nor a worktree whose repository is gone', JSON.stringify(cut.message || cut))
  fs.rmSync(path.join(refused, '.git'))
  fs.mkdirSync(path.join(refused, '.git', 'objects'), { recursive: true }) // no HEAD
  const hurt = await handlers['repo.inside']({ path: loc(refused), fresh: true }).then((x) => x, (e) => e)
  ok(hurt instanceof Error && /not a git repository/.test(hurt.message), 'nor a damaged .git folder', JSON.stringify(hurt.message || hurt))
  fs.renameSync(path.join(refused, '.git'), path.join(refused, 'git-away'))
  const plain = await handlers['repo.inside']({ path: loc(refused), fresh: true })
  fs.renameSync(path.join(refused, 'git-away'), path.join(refused, '.git'))
  await handlers['repo.inside']({ path: loc(refused), fresh: true }).catch(() => {})
  const later = await handlers['repo.inside']({ path: loc(refused) }).then((x) => x, (e) => e)
  ok(plain.children.length === 1 && later instanceof Error, 'an answer from before the damage is not used again', JSON.stringify([plain.children.length, later.message || later]))
  // a look begun before the damage that ends after it is not kept either
  fs.renameSync(path.join(refused, '.git'), path.join(refused, 'git-away'))
  let between, goOn
  const reached = new Promise((r) => (between = r))
  worker.testHooks.insideBetween = () => {
    worker.testHooks.insideBetween = null
    between()
    return new Promise((r) => (goOn = r))
  }
  const older = handlers['repo.inside']({ path: loc(refused), fresh: true })
  await reached
  fs.renameSync(path.join(refused, 'git-away'), path.join(refused, '.git'))
  await handlers['repo.inside']({ path: loc(refused), fresh: true }).catch(() => {})
  goOn()
  await older
  const last = await handlers['repo.inside']({ path: loc(refused) }).then((x) => x, (e) => e)
  ok(last instanceof Error, 'nor one that was still being looked for', JSON.stringify(last.message || last))
  // a folder with a repository inside that becomes one itself while it is looked at
  fs.renameSync(path.join(refused, '.git'), path.join(refused, 'git-away'))
  const seen = new Promise((r) => (between = r))
  worker.testHooks.insideBetween = () => {
    worker.testHooks.insideBetween = null
    between()
    return new Promise((r) => (goOn = r))
  }
  const looking = handlers['repo.inside']({ path: loc(refused), fresh: true })
  await seen
  g(refused, 'init')
  const now = await handlers['repo.check']({ path: loc(refused) })
  goOn()
  const was = await looking
  const is = await handlers['repo.inside']({ path: loc(refused) }).then((x) => x, (e) => e)
  ok(now.ok && was.children.length === 1 && is.isRepo === true, 'a folder made a repository is one at once', JSON.stringify([now, is.message || is]))
  fs.renameSync(path.join(refused, '.git'), path.join(refused, 'git-new'))
  fs.renameSync(path.join(refused, 'git-away'), path.join(refused, '.git'))
  const e3 = await handlers['repo.inside']({ path: `ssh://down-host/nowhere`, fresh: true }).then(() => null, (e) => e)
  ok(e3 && /Could not reach down-host/.test(e3.message), 'repo.inside on an unreachable host says so (never "not a folder")', e3?.message)

  // a host Orca shows by its address reaches it through the ~/.ssh/config alias for that address
  const n0 = dests().length
  const byIp = await op('status', {}, `ssh://127.0.0.9${sp(repo)}`)
  const used = dests().slice(n0).filter((d) => d !== '127.0.0.9')
  ok(byIp.toplevel === `ssh://127.0.0.9${sp(repo)}` && used.length && used.every((d) => d === 'office-alias'), 'address resolved to its ~/.ssh/config alias (Include, port checked)', dests().slice(n0).join(','))

  // Orca's SSH hosts are servers without being added: their home folder is searched
  const auto = await handlers['servers.repos']({ refresh: true })
  const orcaSrv = auto.servers.find((x) => x.id === 'tgt-9')
  ok(orcaSrv && orcaSrv.source === 'orca' && orcaSrv.label === 'office-orca' && !auto.servers.some((x) => x.id === 'runtime-ssh-1'), "Orca's SSH hosts listed as servers (its own VMs not)", JSON.stringify(auto.servers))
  ok(auto.repos.some((r) => r.path === `ssh://tgt-9${sp(path.join(W, 'home', 'github', 'team', 'proj'))}` && r.hostLabel === 'office-orca'), 'their projects found under ~ without any setup', JSON.stringify(auto.repos.map((r) => r.path)))
  const noRemove = await handlers['servers.remove']({ id: 'tgt-9' }).then(() => null, (e) => e)
  ok(noRemove && /remove it in Orca/.test(noRemove.message) && (await handlers['servers.list']({})).find((x) => x.id === 'tgt-9')?.repoCount === 1, 'an Orca host cannot be removed here, only hidden', noRemove?.message)
  const byAddr = auto.servers.find((x) => x.id === 'tgt-ip')
  ok(byAddr?.label === 'office-alias' && byAddr.orcaName === '127.0.0.9', 'a server Orca names by address is shown by its ~/.ssh/config alias', JSON.stringify(byAddr))
  ok(auto.repos.filter((r) => r.host === 'tgt-ip').every((r) => r.hostLabel === 'office-alias') && auto.repos.some((r) => r.host === 'tgt-ip'), 'its projects are marked with the alias too')
  ok(auto.servers.find((x) => x.id === 'tgt-9')?.orcaName === null, 'a server Orca names by alias keeps that name')
  await handlers['servers.update']({ id: 'tgt-9', hidden: true })
  await handlers['servers.update']({ id: 'tgt-ip', hidden: true })

  // servers: add one, its projects are found (main folders and worktrees, odd names too), hide, remove
  fs.mkdirSync(path.join(W, 'deps', 'node_modules', 'pkg'), { recursive: true })
  g(path.join(W, 'deps', 'node_modules', 'pkg'), 'init', '-q') // inside node_modules: skipped
  fs.mkdirSync(path.join(W, '.hidden', 'r'), { recursive: true })
  g(path.join(W, '.hidden', 'r'), 'init', '-q') // in a hidden folder: skipped
  const added = await handlers['servers.add']({ dest: 'office-alias', roots: sp(W) }) // a folder on the server: POSIX
  ok(added.id === 'office-alias' && !added.error && added.repoCount === 2, 'server added and searched', JSON.stringify(added))
  const choices = await handlers['servers.sshAliases']({})
  const ch = Object.fromEntries(choices.map((c) => [c.name, c]))
  ok(ch['office-alias']?.detail === 'frank@127.0.0.9' && ch['office-alias'].added && ch['wrong-port']?.detail === 'frank@127.0.0.9:2222' && !ch['wrong-port'].added, 'add-server suggestions show where each host connects and which are added', JSON.stringify(choices))
  const found = await handlers['servers.repos']({})
  const paths = found.repos.map((r) => r.path).sort()
  const want = [repo, path.join(W, 'wt two')].map((p) => `ssh://office-alias${sp(p)}`).sort()
  ok(JSON.stringify(paths) === JSON.stringify(want), 'projects found on the server by locator (dependencies and hidden folders skipped)', JSON.stringify(paths))
  ok(found.repos.every((r) => r.hostLabel === 'office-alias' && r.repoName), 'server projects carry the server name')
  const srv = found.servers.find((x) => x.id === 'office-alias')
  ok(srv && srv.source === 'manual' && srv.repoCount === 2 && !srv.error && srv.roots[0] === sp(W), 'server listed with its folders and count', JSON.stringify(srv))
  const viaServer = await op('status', {}, found.repos.find((r) => r.path.endsWith(sp(repo))).path)
  ok(viaServer.branch === 'main', 'a found project opens like any repository')

  // Repo Overview: the servers' projects too, under their server, each read where it is
  const ov = await handlers['repos.overview']({})
  const sr = ov.repos.find((r) => r.path === `ssh://office-alias${sp(repo)}`)
  ok(sr && sr.host === 'office-alias' && sr.source === 'server' && sr.group?.server && sr.group.name === 'office-alias' && sr.branch === 'main' && !sr.error && ov.servers, "Repo Overview lists a server's projects, grouped under the server", JSON.stringify(sr))
  const twin = ov.repos.filter((r) => r.path.toLowerCase() === `ssh://office-alias${sp(repo)}`.toLowerCase())
  ok(twin.length === 1, 'listed once', JSON.stringify(twin.map((r) => r.path)))
  // tags on a server repo and a local one in one go
  const localTag = path.join(W, '.local-tag') // hidden: not one of the server's projects
  g(W, 'init', '-q', localTag)
  g(localTag, 'commit', '-q', '--allow-empty', '-m', 'x')
  for (const d of [localTag, repo]) g(d, 'tag', 'v1.0.0', 'HEAD~0')
  g(repo, 'commit', '-q', '--allow-empty', '-m', 'after tag')
  g(localTag, 'commit', '-q', '--allow-empty', '-m', 'after tag')
  const tagRepos = [`ssh://office-alias${sp(repo)}`, localTag]
  const pats = await handlers['repos.tagPatterns']({ repos: tagRepos })
  ok(pats[0]?.pattern === 'v*' && pats[0].repos === 2, 'tag patterns read on both machines', JSON.stringify(pats))
  const plan = await handlers['repos.tagPlan']({ repos: tagRepos, pattern: 'v*' })
  ok(plan.rows.length === 2 && plan.rows.every((r) => !r.error && r.latest === 'v1.0.0' && r.next === 'v1.0.1') && plan.rows[0].repo === tagRepos[0], 'tags planned for a server repo and a local one together', JSON.stringify(plan.rows))
  const applied = await handlers['repos.tagApply']({ items: plan.rows.map((r) => ({ repo: r.repo, name: r.next, hash: r.hash })), push: false })
  ok(applied.every((a) => a.ok) && applied[0].repo === tagRepos[0] && g(repo, 'tag', '--list', 'v1.0.1') === 'v1.0.1' && g(localTag, 'tag', '--list', 'v1.0.1') === 'v1.0.1', 'each tag made on its own machine', JSON.stringify(applied))
  await handlers['servers.update']({ id: 'office-alias', hidden: true })
  ok((await handlers['servers.repos']({})).repos.length === 0, 'a hidden server lists no projects')
  await handlers['servers.update']({ id: 'office-alias', hidden: false })
  const badRoots = await handlers['servers.update']({ id: 'office-alias', roots: 'relative/dir' }).then(() => null, (e) => e)
  ok(badRoots && /start it with \/, ~ or a drive letter \(D:\/\)/.test(badRoots.message), 'folders must be absolute or under ~', badRoots?.message)
  const two = (await handlers['servers.update']({ id: 'office-alias', roots: `${sp(W)}; ~/elsewhere` })).find((x) => x.id === 'office-alias')
  ok(two?.roots.length === 2 && two.roots[1] === '~/elsewhere', 'folders separated with ; as in Scan folders', JSON.stringify(two?.roots))
  await handlers['servers.update']({ id: 'office-alias', roots: sp(W) })
  await handlers['servers.repos']({ refresh: true })
  const dup = await handlers['servers.add']({ dest: '-oProxyCommand=x' }).then(() => null, (e) => e)
  ok(dup && /Not a usable ssh destination/.test(dup.message), 'option-like destination refused', dup?.message)
  const downAdd = await handlers['servers.add']({ dest: 'down-host' }).then(() => null, (e) => e)
  ok(downAdd && /Could not reach down-host/.test(downAdd.message), 'unreachable server is not added', downAdd?.message)
  ok(!(await handlers['servers.list']({})).some((x) => x.id === 'down-host'), 'unreachable server left out of the list')
  // a restart: the last answer is shown at once, from storage
  await new Promise((r) => setTimeout(r, 700)) // saved shortly after a search
  ok(JSON.parse(storage.get('serverScans.v1') || '{}')['office-alias']?.dirs?.length === 2, 'found projects kept for the next start', storage.get('serverScans.v1'))
  await handlers['servers.remove']({ id: 'office-alias' })
  const after = await handlers['servers.repos']({})
  ok(!after.servers.some((x) => x.id === 'office-alias') && !after.repos.length, 'removed server and its projects are gone', JSON.stringify(after))

  // a merge request of a repository on a server: its detail, line comments and queued merges use the
  // sign-in saved on that server, which the desktop does not have. Over https only (the stand-in service answers
  // plain http through the test-only API base): over http the server's login is never sent from this computer
  {
    const tokens = new Set(['server-token'])
    const seen = [] // each request of the stand-in service: { method, path, token }
    let release
    let gate = Promise.resolve() // the merge of merge request 4 waits for it
    const service = http.createServer((rq, rs) => {
      rq.resume()
      rq.on('end', async () => {
        const token = rq.headers['private-token'] || String(rq.headers.authorization || '').replace(/^Bearer /, '')
        const p = rq.url.replace(/^\/api\/v4/, '')
        seen.push({ method: rq.method, path: p, token })
        const send = (code, obj) => (rs.writeHead(code, { 'Content-Type': 'application/json' }), rs.end(JSON.stringify(obj)))
        if (!tokens.has(token)) return send(401, { message: '401 Unauthorized' })
        const n = +p.match(/\/merge_requests\/(\d+)/)?.[1]
        if (p === '/user') return send(200, { username: 'me' })
        if (rq.method === 'PUT' && p.endsWith('/merge')) {
          if (n === 4) await gate
          merged.add(n)
          return send(200, { state: 'merged' })
        }
        if (rq.method === 'POST') return send(201, { id: 'x' })
        if (/\/merge_requests\/\d+$/.test(p)) return send(200, { title: `Server MR ${n}`, state: merged.has(n) ? 'merged' : 'opened', detailed_merge_status: 'mergeable', author: { username: 'dev' }, source_branch: 'feature', target_branch: 'main', sha: 'abc', iid: n })
        if (p.endsWith('/approvals')) return send(200, { approvals_required: 0, approved_by: [] })
        if (p.endsWith('/changes')) return send(200, { changes: [{ old_path: 'a', new_path: 'a', diff: '@@ -1 +1 @@\n-x\n+y\n' }], diff_refs: { base_sha: 'b', start_sha: 's', head_sha: 'h' } })
        send(200, [])
      })
    })
    const merged = new Set()
    await new Promise((r) => service.listen(0, '127.0.0.1', r))
    const host = `127.0.0.1:${service.address().port}`
    const item = (number) => ({ provider: 'gitlab', host, protocol: 'https', number, projectId: 42, repo: 'group/proj', title: `Server MR ${number}`, url: `https://${host}/group/proj/-/merge_requests/${number}` })
    const until = async (f) => {
      for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 50))
      return f()
    }
    const puts = (n) => seen.filter((x) => x.method === 'PUT' && x.path.endsWith(`/merge_requests/${n}/merge`)).map((x) => x.token)
    // from here on the server has its own Git config with a login for the service; the desktop's has none
    fs.writeFileSync(path.join(W, 'home', '.gitconfig'), `[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n[credential "https://${host}"]\n\thelper = "!f() { echo username=u; echo password=server-token; }; f"\n`)
    process.env.GITX_API_BASE = `http://${host}/api/v4`
    try {
      const d = await handlers['reviews.detail']({ ...item(3), locator: R }).catch((e) => e)
      ok(d?.title === 'Server MR 3' && seen.some((x) => x.token === 'server-token' && x.path.endsWith('/merge_requests/3')), "detail of a merge request uses the server's sign-in", d?.message || JSON.stringify(seen))
      const lc = await handlers['reviews.lineComment']({ item: item(3), locator: R, path: 'a', line: 1, side: 'new', body: 'x' }).catch((e) => e)
      ok(lc?.ok && seen.some((x) => x.method === 'POST' && x.path.endsWith('/merge_requests/3/discussions') && x.token === 'server-token'), "line comment uses the server's sign-in", lc?.message || JSON.stringify(seen))
      // two merge requests of one project queued from two machines: each is merged with the sign-in of the machine that queued it
      fs.appendFileSync(gcfg, `[credential "https://${host}"]\n\thelper = "!f() { echo username=u; echo password=desktop-token; }; f"\n`)
      tokens.add('desktop-token')
      gate = new Promise((r) => (release = r))
      await handlers['reviews.queue']({ items: [item(4)], approve: false })
      const held = await until(() => puts(4).length > 0)
      await handlers['reviews.queue']({ items: [item(3)], approve: false, locator: R })
      release()
      const both = await until(() => puts(3).length > 0 && puts(4).length > 0)
      ok(held && both && puts(3).every((t) => t === 'server-token') && puts(4).every((t) => t === 'desktop-token'), "queued merge uses the server's sign-in", JSON.stringify([held, puts(3), puts(4)]))
      // the same request without the locator runs on this machine, with its own sign-in
      const before = seen.length
      const here = await handlers['reviews.detail'](item(3)).catch((e) => e)
      ok(here?.title === 'Server MR 3' && seen.length > before && !seen.slice(before).some((x) => x.token === 'server-token'), 'a request without a locator runs on this computer', here?.message || JSON.stringify(seen.slice(before)))
      // the server's login changes: a refused token is looked up again, not kept
      fs.writeFileSync(path.join(W, 'home', '.gitconfig'), fs.readFileSync(path.join(W, 'home', '.gitconfig'), 'utf8').replace('server-token', 'server-token-2'))
      tokens.delete('server-token')
      tokens.add('server-token-2')
      await handlers['reviews.detail']({ ...item(3), locator: R }).catch(() => null) // refused with the old token
      const again = await handlers['reviews.detail']({ ...item(3), locator: R }).catch((e) => e)
      ok(again?.title === 'Server MR 3', 'a refused saved login is asked for again', again?.message)
      // the server's remote is http://127.0.0.1: that address means the server, but the request would leave from here
      const n0 = seen.length
      const plain = await handlers['reviews.detail']({ ...item(3), protocol: 'http', url: `http://${host}/group/proj/-/merge_requests/3`, locator: R }).catch((e) => e)
      ok(plain?.data?.kind === 'http-server-local' && seen.length === n0, 'an http loopback address of a project on a server: nothing is sent from this computer, and it says why', JSON.stringify([plain?.message, plain?.data, seen.slice(n0)]))
    } finally {
      delete process.env.GITX_API_BASE
      service.close()
    }
  }

  // a local repository still runs locally
  const local = path.join(W, 'local')
  g(W, 'init', '-q', local)
  const n = dests().length
  const lst = await op('status', {}, local)
  ok(path.resolve(lst.toplevel) === path.resolve(local) && dests().length === n, 'local repository untouched by ssh', lst.toplevel)
  g(local, 'commit', '-q', '--allow-empty', '-m', 'init')
  if (canSymlink) await linkGuard(local, local, 'on this computer')

  // Share partial discovery briefly, without treating it as a complete list after recovery.
  g(local, 'remote', 'add', 'origin', 'https://gitlab.one.test/team/app.git')
  g(localTag, 'remote', 'add', 'origin', 'https://gitlab.two.test/team/other.git')
  const rows = [{ id: 'one', path: local }]
  const scan = (m, p) => m === 'workspace.list' ? { workspaces: rows } : originalCall(m, p)
  try {
    orca.host.call = scan
    await events['workspace.changed']({ context: null })
    await handlers['repo.resolve']({ focusOnly: true })
    orca.host.call = failScan
    await events['workspace.changed']({ context: null })
    const inbox = () => handlers['reviews.list']({ repo }) // no remote of its own
    const partial = await inbox()
    ok(partial.scanFailed && partial.providers.some((p) => p.host === 'gitlab.one.test'), 'reviews use the last known host during a failed scan')
    const calls = () => fs.readFileSync(orcaLog, 'utf8').split('\n').filter((s) => s.startsWith('glab ')).length
    const before = calls()
    const again = await inbox()
    ok(before > 0 && again.scanFailed && calls() === before, 'a partial inbox shares the forge calls during a scan outage', before + ' → ' + calls())
    const now = Date.now
    try {
      Date.now = () => now() + 31_000
      await inbox()
      ok(calls() > before, 'partial inbox retries sooner than the normal 45 second cache')
    } finally {
      Date.now = now
    }
    const retried = calls()
    await handlers['reviews.list']({ repo, fresh: true })
    ok(calls() > retried, 'manual review refresh bypasses the partial list backoff')
    const merged = await handlers['reviews.moreMerged']({ repo, page: 2 })
    ok(merged.scanFailed && /workspace list is unavailable/i.test(merged.errors.join()), 'partial merged pages explain the failed scan')
    rows.push({ id: 'two', path: localTag })
    orca.host.call = scan
    const recovered = await inbox()
    ok(!recovered.scanFailed && !partial.providers.some((p) => p.host === 'gitlab.two.test') && recovered.providers.some((p) => p.host === 'gitlab.two.test'),
      'the next ordinary review read discovers another host immediately after a failed scan')
    const page = () => handlers['reviews.moreMerged']({ repo, page: 2 })
    const complete = await page()
    try {
      Date.now = () => now() + 6 * 60_000
      orca.host.call = failScan
      ok(!complete.scanFailed && (await page()).scanFailed && (await page()).scanFailed,
        'a retry cannot treat a previous merged page as complete during a new outage')
    } finally {
      Date.now = now
    }
  } finally {
    orca.host.call = originalCall
    await events['workspace.changed']({ context: null })
  }

  // a login shell that gives no PATH is asked once, not before every command
  if (process.platform !== 'win32') {
    const { remote } = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
    const logins = () => fs.readFileSync(shellLog, 'utf8').split('\n').filter(Boolean).length
    process.env.FAKE_NO_LOGIN_PATH = '1'
    const before = logins()
    const outs = []
    for (let k = 0; k < 3; k++) outs.push((await remote('quiet-host', 'echo hi')).out.toString().trim())
    delete process.env.FAKE_NO_LOGIN_PATH
    ok(logins() - before === 1 && outs.every((o) => o === 'hi'), 'a login shell without an answer is asked once; commands still run', `${logins() - before} ${outs}`)
  }

  // Orca starts the worker with a short list of variables: no ProgramData, and in some versions no
  // USERPROFILE or HOME. ssh gets them all the same (issue #14), on a host not reached before, so the
  // first connection, the login PATH and the command all go through ssh.
  {
    const { baseEnv, remote, sshResolve } = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
    const gone = ['HOME', 'USERPROFILE', 'ProgramData', 'ALLUSERSPROFILE']
    const saved = Object.fromEntries(gone.map((k) => [k, process.env[k]]))
    for (const k of gone) delete process.env[k]
    try {
      const r = await remote('fresh-host', 'echo hi').catch((e) => ({ err: e.message }))
      ok(r.code === 0 && r.out.toString().trim() === 'hi', 'ssh runs without HOME, USERPROFILE and ProgramData in the worker environment', JSON.stringify(r.err ?? r.out?.toString()))
      const at = await sshResolve('office-alias')
      ok(at?.hostname === '127.0.0.9', 'ssh -G too', JSON.stringify(at))
      if (process.platform === 'win32' && saved.ProgramData) {
        ok(baseEnv().ProgramData.toLowerCase() === saved.ProgramData.toLowerCase(), "the ProgramData filled in is this computer's", `${baseEnv().ProgramData} vs ${saved.ProgramData}`)
      }
    } finally {
      for (const k of gone) if (saved[k] !== undefined) process.env[k] = saved[k]
    }
  }

  // A paired server is asked once a minute, however many changes are made meanwhile; a slow one never
  // holds up the list after its first answer. Last in the test: the clock is moved on, not waited for.
  const asks = () => fs.readFileSync(orcaLog, 'utf8').split('\n').filter((l) => l === 'worktree list env-1').length
  const realNow = Date.now
  const at = (ms) => (Date.now = () => realNow() + ms) // the worker runs in this process: its caches see this clock
  // The minute starts here, not at the server's last ask somewhere above: on a slow machine (Windows) that one
  // can be most of a minute old already, and the server was then rightly asked again.
  const START = 5 * 60_000
  const primed = asks()
  at(START)
  await handlers['repo.resolve']({})
  for (let k = 0; k < 50 && asks() === primed; k++) await new Promise((r) => setTimeout(r, 100))
  const asked = asks()
  ok(asked > primed, 'the paired server is asked again once its minute is over', `asked ${asked - primed} more`)
  fs.writeFileSync(path.join(repo, 'later.txt'), 'x\n')
  await op('stage', { files: ['later.txt'] }) // a change: the short-lived answers are dropped
  at(START + 15_000) // the 10 s workspace list is over, the minute is not
  const soon = await handlers['repo.resolve']({})
  ok(asks() === asked && soon.workspaces.some((w) => w.id === 'ws-paired'), 'a change to a repository does not ask the paired server again within the minute', `asked ${asks() - asked} more`)
  fs.writeFileSync(orcaSlow, '4000')
  at(START + 5 * 60_000)
  const t0 = performance.now()
  const slow = await handlers['repo.resolve']({})
  const took = Math.round(performance.now() - t0)
  ok(took < 3000 && slow.workspaces.length === soon.workspaces.length, 'a slow paired server does not hold up the list: its last list shows at once', `${took} ms, ${slow.workspaces.length} workspaces`)
  for (let k = 0; k < 30 && asks() === asked; k++) await new Promise((r) => setTimeout(r, 100))
  ok(asks() === asked + 1, 'and it is asked again in the background', `asked ${asks() - asked} more`)
  Date.now = realNow
  fs.rmSync(orcaSlow)

  // a diff over the 8 MB limit on the host: its first part, ssh and git stopped, the host usable at once
  {
    const NAME = 'over-limit-diff.txt'
    fs.writeFileSync(path.join(repo, NAME), 'a line of a large file on the remote host\n'.repeat(250_000)) // ~10.5 MB
    const running = () => {
      const list = process.platform === 'win32'
        ? execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        : execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      return list.split(/\r?\n/).filter((l) => l.includes(NAME) && !/Get-CimInstance|ps -eo/.test(l))
    }
    const shown = await op('diff', { file: NAME, untracked: true }).then((x) => x, (e) => ({ ERR: e.message }))
    ok(typeof shown === 'string' && shown.endsWith('\n… (truncated)') && shown.length <= 400_100, 'remote: a diff over 8 MB comes back cut', JSON.stringify(shown).slice(0, 200))
    let left = running()
    for (let k = 0; k < 30 && left.length; k++) await new Promise((r) => setTimeout(r, 100)), (left = running())
    ok(!left.length, 'remote: nothing of that diff is left running', left.join('\n'))
    const t0 = performance.now()
    const st = await op('status').then((x) => x, (e) => ({ ERR: e.message }))
    const took = Math.round(performance.now() - t0)
    ok(!st.ERR && st.files.some((f) => f.path === NAME) && took < 5000, 'remote: the next command on the host works at once', `${took} ms ${JSON.stringify(st).slice(0, 200)}`)
    fs.rmSync(path.join(repo, NAME))
  }
} catch (e) {
  fails++
  console.log('FAIL (crash)', e.stack)
} finally {
  fs.rmSync(W, { recursive: true, force: true })
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)

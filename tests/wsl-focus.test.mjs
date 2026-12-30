// node --test tests/wsl-focus.test.mjs. The fake hosts share a filesystem on purpose:
// the very same Linux path must resolve to different repositories on different hosts.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('follow WSL workspaces only through explicitly mapped SSH servers', async (t) => {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const win = process.platform === 'win32'
  const root = fs.realpathSync(fs.mkdtempSync(path.join(win ? here : os.tmpdir(), '.tmp-remote-wsl-'))) // macOS: the temp folder is a link
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const posix = (p) => win ? '/' + p[0].toLowerCase() + p.slice(2).replace(/\\/g, '/') : p
  const folder = path.join(root, 'multiple projects')
  const one = path.join(folder, 'one')
  const two = path.join(folder, 'nested', 'two')
  for (const dir of [one, two, path.join(one, 'submodule'), path.join(folder, 'node_modules', 'skip'), path.join(folder, 'a', 'b', 'deep')]) {
    fs.mkdirSync(dir, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main', dir])
  }

  const dest = 'ssh://dev@localhost:2222'
  const alpha = (p) => 'ssh://' + encodeURIComponent(dest) + posix(p)
  const beta = (p) => 'ssh://target-b' + posix(p)
  const sshLog = path.join(root, 'ssh.log')
  const envs = ['wsl:alpha', 'wsl:beta', 'wsl:hidden', 'tunnel']
  const row = (id, dir) => ({
    id, path: posix(dir), displayName: 'main', branch: 'refs/heads/main',
    repoId: 'repo-1', isMainWorktree: true, head: 'a'.repeat(40)
  })
  Object.assign(process.env, {
    GIT_CEILING_DIRECTORIES: root, // On Windows the fixture is inside the plugin checkout.
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
    GIT_CONTROL_ORCA_BIN: path.join(here, 'fake-orca.mjs'), GIT_CONTROL_GH_BIN: path.join(here, 'fake-orca.mjs'), GIT_CONTROL_GLAB_BIN: path.join(here, 'fake-orca.mjs'),
    GIT_CONTROL_SSH: path.join(here, 'fake-ssh.mjs'), GIT_CONTROL_SSH_NO_MUX: '1',
    GIT_CONTROL_SSH_CONFIG: path.join(root, 'fake-config'), FAKE_SSH_LOG: sshLog,
    FAKE_SSH_HOMES: JSON.stringify({ [dest]: root, 'beta-box': root }),
    FAKE_SSH_G: JSON.stringify({ 'lab-alias': 'hostname 127.0.0.8\nport 22\nuser me\n', 'twin-alias': 'hostname 127.0.0.7\nport 22\nuser me\n' }),
    FAKE_ORCA_HOSTS: JSON.stringify([{ kind: 'ssh', name: 'beta-box', id: 'target-b' }, { kind: 'ssh', name: '127.0.0.9', id: 'target-ip' }, { kind: 'ssh', name: 'twin-alias', id: 'target-twin' }]),
    FAKE_ORCA_ENVS: JSON.stringify(envs.map((id) => ({ id, endpoints: [{ endpoint: 'ws://127.0.0.1:1234/' }] }))),
    FAKE_ORCA_WORKTREES: JSON.stringify({
      'wsl:alpha': [
        { ...row('shared', one), identity: { key: 'key-a' } },
        { ...row('linked', two), isMainWorktree: false, branch: 'refs/heads/topic' },
        { ...row('old', two), isArchived: true }
      ],
      'wsl:beta': [{ ...row('shared', one), identity: { key: 'key-b' } }],
      'wsl:hidden': [row('hidden', one)],
      tunnel: [row('unrelated', one)]
    })
  })
  fs.writeFileSync(process.env.GIT_CONTROL_SSH_CONFIG, 'Host office-alias\n  HostName 127.0.0.9\n  User frank\nHost lab-alias\n  HostName 127.0.0.8\nHost twin-alias\n  HostName 127.0.0.7\n')
  const handlers = {}
  const opened = []
  const events = {}
  const commands = {}
  const orcaLog = path.join(root, 'orca.log')
  process.env.FAKE_ORCA_LOG = orcaLog
  const settings = {}
  const desktop = [
    { id: 'folder', kind: 'folder', hostId: 'runtime:wsl%3Aalpha', path: posix(folder) },
    { id: 'shared', kind: 'worktree', hostId: 'runtime:wsl:alpha', path: posix(one) }
  ]
  const servers = { manual: [dest, 'hidden'], prefs: { hidden: { hidden: true } } }
  let workspaceId = 'shared'
  const posted = []
  let listFails = false
  const { default: activateRaw } = await import('../worker/main.mjs')
  const activate = (o) => activateRaw(frozenOrca(o))
  // The desktop polls until shutdown. Release its timers at the end of this test.
  for (const key of ['setTimeout', 'setInterval']) {
    const start = globalThis[key]
    const timers = []
    t.mock.method(globalThis, key, (...args) => {
      const timer = start(...args)
      timers.push(timer)
      return timer
    })
    t.after(() => timers.forEach(clearTimeout))
  }
  activate({
    panels: { handle: (n, fn) => { handlers[n] = fn }, post: (n) => posted.push(n) },
    commands: { register: (n, fn) => { commands[n] = fn } }, events: { on: (n, fn) => { events[n] = fn } }, log() {},
    host: {
      has: (n) => ['workspace.list', 'workspace.readContext', 'settings.get', 'storage.get', 'workspace.open', 'terminal.create'].includes(n),
      async call(n, args) {
        if (n === 'settings.get') return { settings }
        if (n === 'storage.get') return { value: args.key === 'servers.v1' ? servers : null }
        if (n === 'workspace.open' || n === 'terminal.create') opened.push(args.workspaceId)
        if (n === 'workspace.list') {
          if (listFails) throw new Error('Orca is busy')
          return { workspaces: desktop }
        }
        if (n === 'workspace.readContext') return { workspaceId, displayName: 'main', branch: 'main', terminals: [] }
        return {}
      }
    }
  })
  const resolve = () => handlers['repo.resolve']({})
  const switchTo = async (id) => {
    workspaceId = id
    await events['workspace.changed']({ context: { workspaceId: id } }) // as Orca sends it
    return (await resolve()).focused
  }
  const inside = (path) => handlers['repo.inside']({ path })
  assert.deepEqual((await resolve()).workspaces, [])
  settings.wslSshMappings = 'wsl:alpha=beta-box; wsl:alpha=dev@localhost:2222; wsl:beta=unknown; wsl:hidden=hidden; tunnel=beta-box'
  assert.deepEqual((await resolve()).workspaces, [])
  assert.equal(fs.existsSync(sshLog), false)

  settings.wslSshMappings = 'wsl:alpha = dev@localhost:2222; wsl:beta=beta-box'
  const { focused, workspaces } = await resolve()
  assert.equal(focused, null, 'the same workspace id exists on both hosts')
  assert.equal(workspaces.length, 4)
  const linked = workspaces.find((w) => w.id === 'linked')
  assert.equal(linked.repoName, 'one')
  assert.equal(linked.main, false)
  assert.equal(linked.branch, 'topic')
  assert.equal(await switchTo('identity:key-a'), alpha(one))
  assert.equal(await switchTo('identity:key-b'), beta(one))
  assert.equal(await switchTo('linked'), alpha(two))
  for (const p of [alpha(one), beta(one)]) await handlers['worktree.open']({ path: p, workspaceId: 'shared' })
  assert.deepEqual(opened, ['identity:key-a', 'identity:key-b'], 'Orca is told which of the two hosts')
  const realNow = Date.now
  const frozen = realNow()
  Date.now = () => frozen // the workspace cache cannot expire before the removed-mapping check below
  assert.equal(await switchTo('folder'), alpha(folder))
  assert.equal(fs.existsSync(sshLog), false, 'Orca metadata suffices without SSH probes on focus changes')
  assert.deepEqual((await inside(alpha(folder))).children.map((c) => c.path), [alpha(two), alpha(one)])
  assert.equal((await inside(alpha(one))).toplevel, alpha(one))
  assert.equal((await inside(beta(one))).toplevel, beta(one))
  assert.deepEqual(new Set(fs.readFileSync(sshLog, 'utf8').trim().split('\n')), new Set([dest, 'beta-box']))
  for (const p of [alpha(one), beta(one)]) await handlers['ai.resolve']({ repo: p })
  assert.deepEqual(opened.slice(2), ['identity:key-a', 'identity:key-b'], 'and for a terminal too')
  settings.wslSshMappings = 'wsl:beta=beta-box'
  assert.equal(await switchTo('linked'), null, 'a removed mapping applies on the next switch, even within the cache window')
  Date.now = realNow
  assert.equal(await switchTo('identity:key-a'), null, 'never substitute a different host with the same name and branch')
  settings.wslSshMappings = 'wsl:beta=office-alias' // as Servers… shows the host Orca names by its address
  assert.equal(await switchTo('identity:key-b'), 'ssh://target-ip' + posix(one))
  servers.manual.push('127.0.0.8') // one added by its address is shown by its alias too
  settings.wslSshMappings = 'wsl:beta=lab-alias'
  assert.equal(await switchTo('identity:key-b'), 'ssh://127.0.0.8' + posix(one))
  servers.manual.push('127.0.0.7')
  settings.wslSshMappings = 'wsl:beta=twin-alias' // one server's name in Orca, another one's shown name
  assert.equal(await switchTo('identity:key-b'), null, 'a name two servers go by is not a choice')
  servers.manual.pop()
  settings.wslSshMappings = 42
  assert.equal(await switchTo('identity:key-b'), null)
  desktop.push({ id: 'local', kind: 'folder', hostId: 'local', path: one })
  assert.equal(await switchTo('local'), one, 'a malformed setting must not hide local workspaces')
  desktop.push({ id: 'local', kind: 'worktree', hostId: 'runtime:wsl%3Aalpha', path: one })
  assert.equal(await switchTo('local'), null, 'the same id on a host out of reach: which one is focused is not known')
  desktop.pop()
  assert.equal(await switchTo('local'), one)
  settings.wslSshMappings = 'wsl:alpha = dev@localhost:2222'
  desktop.push({ id: 'local', kind: 'worktree', hostId: 'runtime:wsl%3Aalpha', path: posix(two) })
  assert.equal(await switchTo('local'), null, 'the same id here and on a followed host')
  listFails = true
  assert.equal(await switchTo('local'), null, 'also from the last list, while Orca cannot give one')
  listFails = false
  desktop.pop()
  settings.wslSshMappings = 42
  assert.equal(await switchTo('local'), one)
  const tabs = () => (fs.existsSync(orcaLog) ? fs.readFileSync(orcaLog, 'utf8') : '').split('\n').filter((l) => l.startsWith('file open')).length
  const before = tabs()
  workspaceId = 'not-listed'
  assert.match(await commands.openGraph(), /No Git repository/)
  posted.length = 0
  assert.match(await commands.openReviews(), /No Git repository/)
  assert.ok(!posted.includes('ui.show') && (await handlers['ui.pending']())?.tab !== 'reviews', 'a refused command changes no panel')
  listFails = true
  await events['workspace.changed']({ context: { workspaceId } })
  assert.match(await commands.openGraph(), /No Git repository/, 'also while Orca cannot list its workspaces')
  listFails = false
  await events['workspace.changed']({ context: { workspaceId } })
  assert.equal(tabs(), before, 'a workspace that is not listed never opens the repository shown before it')
  workspaceId = undefined // Orca cannot say which one: the last one shown
  desktop.at(-1).name = 'other'
  assert.equal(await commands.openGraph(), 'Opened Git Control')
  assert.equal(tabs(), before + 1)
  await assert.rejects(inside('ssh://down-host' + posix(folder)), /connection refused/i)
  assert.equal(fs.readFileSync(sshLog, 'utf8').split('\n').filter((s) => s === 'down-host').length, 1, 'no scan on transport failure')
})

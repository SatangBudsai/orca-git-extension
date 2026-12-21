// node --test tests/wsl-focus.test.mjs. The fake hosts share a filesystem on purpose:
// the very same Linux path must resolve to different repositories on different hosts.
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
  const root = fs.mkdtempSync(path.join(win ? here : os.tmpdir(), '.tmp-remote-wsl-'))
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
    GIT_CONTROL_ORCA_BIN: path.join(here, 'fake-orca.mjs'),
    GIT_CONTROL_SSH: path.join(here, 'fake-ssh.mjs'), GIT_CONTROL_SSH_NO_MUX: '1',
    GIT_CONTROL_SSH_CONFIG: path.join(root, 'fake-config'), FAKE_SSH_LOG: sshLog,
    FAKE_SSH_HOMES: JSON.stringify({ [dest]: root, 'beta-box': root }),
    FAKE_ORCA_HOSTS: JSON.stringify([{ kind: 'ssh', name: 'beta-box', id: 'target-b' }]),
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
  const handlers = {}
  const events = {}
  const settings = {}
  const desktop = [
    { id: 'folder', kind: 'folder', hostId: 'runtime:wsl%3Aalpha', path: posix(folder) },
    { id: 'shared', kind: 'worktree', hostId: 'runtime:wsl:alpha', path: posix(one) }
  ]
  const servers = { manual: [dest, 'hidden'], prefs: { hidden: { hidden: true } } }
  let workspaceId = 'shared'
  const { default: activate } = await import('../worker/main.mjs')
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
    panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    commands: { register() {} }, events: { on: (n, fn) => { events[n] = fn } }, log() {},
    host: {
      has: (n) => ['workspace.list', 'workspace.readContext', 'settings.get', 'storage.get'].includes(n),
      async call(n, args) {
        if (n === 'settings.get') return { settings }
        if (n === 'storage.get') return { value: args.key === 'servers.v1' ? servers : null }
        if (n === 'workspace.list') return { workspaces: desktop }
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
  const realNow = Date.now
  const frozen = realNow()
  Date.now = () => frozen // the workspace cache cannot expire before the removed-mapping check below
  assert.equal(await switchTo('folder'), alpha(folder))
  assert.equal(fs.existsSync(sshLog), false, 'Orca metadata suffices without SSH probes on focus changes')
  assert.deepEqual((await inside(alpha(folder))).children.map((c) => c.path), [alpha(two), alpha(one)])
  assert.equal((await inside(alpha(one))).toplevel, alpha(one))
  assert.equal((await inside(beta(one))).toplevel, beta(one))
  assert.deepEqual(new Set(fs.readFileSync(sshLog, 'utf8').trim().split('\n')), new Set([dest, 'beta-box']))
  settings.wslSshMappings = 'wsl:beta=beta-box'
  assert.equal(await switchTo('linked'), null, 'a removed mapping applies on the next switch, even within the cache window')
  Date.now = realNow
  assert.equal(await switchTo('identity:key-a'), null, 'never substitute a different host with the same name and branch')
  settings.wslSshMappings = 42
  assert.equal(await switchTo('identity:key-b'), null)
  desktop.push({ id: 'local', kind: 'folder', hostId: 'local', path: one })
  assert.equal(await switchTo('local'), one, 'a malformed setting must not hide local workspaces')
  await assert.rejects(inside('ssh://down-host' + posix(folder)), /connection refused/i)
  assert.equal(fs.readFileSync(sshLog, 'utf8').split('\n').filter((s) => s === 'down-host').length, 1, 'no scan on transport failure')
})

// The status bar's Git, MR/PR and Overview commands on a focused folder that is not a repository (issue 77):
// on this computer and on a server (the ssh stand-in), with repositories inside and without, and on a server
// that does not answer. Orca shows nothing of a command's answer and only "Could not run the plugin command."
// when it throws, so a command must never throw, and what the person must know comes as a notification.
// Run: node tests/folder-bar.mjs
import { frozenActivate } from './frozen-orca.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
// Windows: not under Temp, which Git's sh shows as /tmp (see remote-ops.mjs)
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === 'win32' ? ROOT : os.tmpdir(), process.platform === 'win32' ? '.tmp-fbar-' : 'gitx-fbar-')))
if (process.platform === 'win32') process.env.GIT_CEILING_DIRECTORIES = ROOT
process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig')
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@e\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.FAKE_SSH_HOME = path.join(W, 'home')
fs.mkdirSync(process.env.FAKE_SSH_HOME)
process.env.GIT_CONTROL_SSH = path.join(ROOT, 'fake-ssh.mjs')
process.env.GIT_CONTROL_SSH_NO_MUX = '1'
const orcaLog = path.join(W, 'orca.log')
fs.writeFileSync(orcaLog, '')
process.env.FAKE_ORCA_LOG = orcaLog
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.GITX_NO_BROWSER = '1'

const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const mkRepo = (d) => {
  fs.mkdirSync(d, { recursive: true })
  g(d, 'init', '-q')
  fs.writeFileSync(path.join(d, 'a.txt'), 'a\n')
  g(d, 'add', '.')
  g(d, 'commit', '-qm', 'a')
  return d
}
// the folders: for each place a folder holding two repositories, a folder with none, and a repository
const dirs = {}
for (const where of ['local', 'srv']) {
  dirs[`${where}-parent`] = path.join(W, `${where}-parent`)
  mkRepo(path.join(dirs[`${where}-parent`], 'one'))
  mkRepo(path.join(dirs[`${where}-parent`], 'two'))
  dirs[`${where}-plain`] = path.join(W, `${where}-plain`)
  fs.mkdirSync(dirs[`${where}-plain`])
  fs.writeFileSync(path.join(dirs[`${where}-plain`], 'notes.txt'), 'x\n')
  dirs[`${where}-repo`] = mkRepo(path.join(W, `${where}-repo`))
}
// a server speaks POSIX paths: on Windows the "server" folders are /c/Users/… (Git's sh reads those)
// a damaged repository on the server: a .git folder Git cannot use
dirs['srv-broken'] = path.join(W, 'srv-broken')
fs.mkdirSync(path.join(dirs['srv-broken'], '.git'), { recursive: true })
mkRepo(path.join(dirs['srv-broken'], 'inner'))
const sp = (p) => (process.platform === 'win32' ? '/' + p[0].toLowerCase() + p.slice(2).replace(/\\/g, '/') : p)
const HOST = 'tgt-1'
const loc = (p) => `ssh://${HOST}${sp(p)}`

const rows = [
  // a plain folder first: the "first workspace that is a repository" is not the first row
  { id: 'local-plain', kind: 'folder', name: 'local-plain', path: dirs['local-plain'], hostId: 'local' },
  { id: 'srv-plain', kind: 'folder', name: 'srv-plain', path: sp(dirs['srv-plain']), hostId: `ssh:${HOST}` },
  { id: 'srv-repo', kind: 'folder', name: 'srv-repo', path: sp(dirs['srv-repo']), hostId: `ssh:${HOST}` },
  { id: 'local-parent', kind: 'folder', name: 'local-parent', path: dirs['local-parent'], hostId: 'local' },
  { id: 'srv-parent', kind: 'folder', name: 'srv-parent', path: sp(dirs['srv-parent']), hostId: `ssh:${HOST}` },
  { id: 'local-repo', kind: 'folder', name: 'local-repo', path: dirs['local-repo'], hostId: 'local' },
  { id: 'srv-broken', kind: 'folder', name: 'srv-broken', path: sp(dirs['srv-broken']), hostId: `ssh:${HOST}` },
  // a server that does not answer (the stand-in refuses it)
  { id: 'down', kind: 'folder', name: 'down', path: '/srv/work', hostId: 'ssh:down-host' }
]
const commands = {}
const handlers = {}
const notes = []
const opened = [] // editor.open on a server
const storage = new Map()
let focusedId = 'local-plain'
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  host: {
    has: (m) => ['workspace.list', 'editor.open', 'workspace.readContext', 'storage.get', 'storage.set', 'notifications.show'].includes(m),
    call: async (m, p) => {
      if (m === 'storage.get') return { value: storage.has(p.key) ? storage.get(p.key) : null }
      if (m === 'storage.set') return storage.set(p.key, p.value), { ok: true }
      if (m === 'workspace.list') return { workspaces: rows, truncated: false }
      if (m === 'workspace.readContext') return { workspaceId: focusedId, terminals: [] }
      if (m === 'editor.open') return opened.push(p), { opened: true }
      if (m === 'notifications.show') return notes.push(p.body), { delivered: true }
      return {}
    }
  },
  commands: { register: (n, f) => (commands[n] = f) },
  events: { on() {} },
  log() {}
}
const worker = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(worker)(orca)

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const localOpens = () => fs.readFileSync(orcaLog, 'utf8').split('\n').filter((l) => l.startsWith('file open '))
/** Run a status bar command as Orca does: what it throws is all Orca would show. */
async function press(name, id) {
  focusedId = id
  const n = notes.length
  const o = opened.length
  const l = localOpens().length
  let answer
  let thrown = null
  try {
    answer = await commands[name]()
  } catch (e) {
    thrown = e.message
  }
  return { answer, thrown, notes: notes.slice(n), opened: opened.slice(o), local: localOpens().slice(l) }
}
const tabIn = (dir) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'Git.control'), 'utf8'))
  } catch {
    return null
  }
}
const show = (r) => JSON.stringify(r).slice(0, 400)

try {
  // 1. a folder with repositories inside opens its tab there, on this computer and on a server
  for (const where of ['local', 'srv']) {
    const dir = dirs[`${where}-parent`]
    for (const name of ['openGraph', 'openReviews', 'openRepos']) {
      const r = await press(name, `${where}-parent`)
      const sent = where === 'srv' ? r.opened.some((o) => o.workspaceId === 'srv-parent' && o.path === 'Git.control') : r.local.some((l) => l.includes(path.join(dir, 'Git.control')))
      ok(!r.thrown && !r.notes.length && sent, `${name}: a folder with repositories inside (${where}) opens its tab there`, show(r))
    }
    const tab = tabIn(dir)
    const want = where === 'srv' ? loc(dir) : dir
    ok(tab?.repo === want, `the tab file in that folder names it (${where})`, JSON.stringify(tab))
    ok((await handlers['tab.verify']({ desc: tab }))?.ok === true, `the tab's signature is accepted (${where})`)
    const inside = await handlers['repo.inside']({ path: tab?.repo || want })
    ok(!inside.isRepo && inside.children.map((c) => c.name).join() === 'one,two', `the panel finds the repositories inside (${where})`, JSON.stringify(inside))
    fs.rmSync(path.join(dir, 'Git.control'), { force: true })
  }
  // the panel's own "open in a tab" for a server's folder: looked at on that server
  {
    const r = await handlers['tab.open']({ repo: loc(dirs['srv-parent']) }).then((x) => x, (e) => ({ error: e.message }))
    ok(r.opened === true && tabIn(dirs['srv-parent'])?.repo === loc(dirs['srv-parent']), "tab.open of a server's folder with repositories inside", JSON.stringify(r))
    fs.rmSync(path.join(dirs['srv-parent'], 'Git.control'), { force: true })
  }

  // 2. a folder with no repository: MR/PR and Overview open in the first workspace that is a repository (a
  // server's here, the first such row), with no repository used yet; Git says so in a plain sentence
  for (const where of ['local', 'srv']) {
    const id = `${where}-plain`
    const r = await press('openGraph', id)
    ok(!r.thrown && r.notes.length === 1 && /no Git repository/.test(r.notes[0]) && !r.opened.length && !r.local.length, `openGraph: a folder with no repository (${where}) says so`, show(r))
    ok(!tabIn(dirs[id]), `no tab file is written in it (${where})`)
    for (const name of ['openReviews', 'openRepos']) {
      const r = await press(name, id)
      ok(!r.thrown && !r.notes.length && r.opened.some((o) => o.workspaceId === 'srv-repo'), `${name}: a folder with no repository (${where}) opens in the first repository workspace, on its server`, show(r))
    }
  }
  // the repository used last wins: here one on this computer
  {
    const r = await press('openGraph', 'local-repo')
    ok(!r.thrown && r.local.some((l) => l.includes(path.join(dirs['local-repo'], 'Git.control'))), 'openGraph: a repository opens', show(r))
    for (const where of ['local', 'srv'])
      for (const name of ['openReviews', 'openRepos']) {
        const r = await press(name, `${where}-plain`)
        ok(!r.thrown && !r.notes.length && !r.opened.length && r.local.some((l) => l.includes(path.join(dirs['local-repo'], 'Git.control'))), `${name}: from a plain folder (${where}), the repository used last`, show(r))
      }
  }

  // 3. a server that does not answer: an error in words, never a plain folder, never a throw
  for (const name of ['openGraph', 'openReviews', 'openRepos']) {
    const r = await press(name, 'down')
    ok(!r.thrown && r.notes.length === 1 && /did not answer/.test(r.notes[0]) && !r.opened.length && !r.local.length, `${name}: a server that does not answer says so`, show(r))
  }
  // a damaged repository on a server: an error, never a folder of repositories (it has one inside), never elsewhere
  for (const name of ['openGraph', 'openReviews', 'openRepos']) {
    const r = await press(name, 'srv-broken')
    ok(!r.thrown && r.notes.length === 1 && !/no Git repository/.test(r.notes[0]) && !r.opened.length && !r.local.length && !tabIn(dirs['srv-broken']), `${name}: a damaged repository on a server is an error`, show(r))
  }
  // a focused workspace Orca names but Git Control cannot tell: Git says what to do
  for (const name of ['openGraph', 'openReviews', 'openRepos']) {
    const r = await press(name, 'no-such-workspace')
    ok(!r.thrown && r.notes.length === 1 && /No Git repository is known/.test(r.notes[0]) && !r.opened.length && !r.local.length, `${name}: an unknown focus opens nothing`, show(r))
  }
  // Check now never throws either
  {
    const r = await press('checkReviews', 'local-repo')
    ok(!r.thrown, 'checkReviews does not throw', show(r))
  }
} finally {
  try {
    fs.rmSync(W, { recursive: true, force: true })
  } catch {}
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)

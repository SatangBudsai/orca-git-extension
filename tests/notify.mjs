// Notifications from the status bar poll: node tests/notify.mjs
// A fake GitLab; one repository open in Orca. The first poll only learns what is there. Then, with the
// default setting (involved): my MR's pipeline finishing (failed), my other MR merged and a review asked of
// me notify once; someone else's new MR does not. With "all" it does. A search that leaves MRs out for a
// while (as a rate-limited one does) does not make them notify again when they are back. With "off",
// nothing notifies. No request is made for notifications beyond the poll.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMPDIR || '/tmp', 'gitx-notify-'))
process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig')
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@e\n[credential]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n[init]\n\tdefaultBranch = main\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_API_KIND = 'gitlab'
process.env.GITX_REVIEWS_POLL = '700'
process.env.PATH = pathWithoutForgeClis()

const mr = (iid, author, extra = {}) => ({ iid, project_id: 5, title: `MR ${iid}`, author: { username: author }, state: 'opened', web_url: `http://x/group/proj/-/merge_requests/${iid}`, references: { full: `group/proj!${iid}` }, source_branch: 's' + iid, target_branch: 'main', updated_at: new Date().toISOString(), reviewers: [], assignees: [], head_pipeline: { status: 'running' }, ...extra })
const db = { 1: mr(1, 'me'), 2: mr(2, 'me', { head_pipeline: { status: 'success' } }) }
let requests = 0
const hidden = new Set() // left out of every list, as when a search fails for a while
let notify // Settings › notifyPullRequests (undefined: the default)
const server = http.createServer((rq, rs) => {
  requests++
  const send = (code, obj, headers = {}) => (rs.writeHead(code, { 'Content-Type': 'application/json', ...headers }), rs.end(JSON.stringify(obj)))
  const u = new URL(rq.url, 'http://x')
  const p = u.pathname.replace(/^\/api\/v4/, '')
  if (p === '/user') return send(200, { username: 'me' })
  const list = (state) => Object.values(db).filter((m) => m.state === state)
  if (/\/merge_requests$/.test(p)) {
    const state = u.searchParams.get('state') || 'opened'
    let l = list(state)
    if (u.searchParams.get('author_username')) l = l.filter((m) => m.author.username === u.searchParams.get('author_username'))
    else if (u.searchParams.get('reviewer_username')) l = l.filter((m) => m.reviewers.some((r) => r.username === u.searchParams.get('reviewer_username')))
    else if (u.searchParams.get('assignee_username')) l = []
    l = l.filter((m) => !hidden.has(m.iid))
    return send(200, l, { 'x-total': String(l.length) })
  }
  let m = p.match(/^\/projects\/\d+\/merge_requests\/(\d+)$/)
  if (m && db[m[1]]) return send(200, { ...db[m[1]], merged_at: db[m[1]].merged_at || null })
  if (/\/approvals$/.test(p)) return send(200, { approvals_required: 0, approved_by: [], user_has_approved: false })
  if (/^\/projects\/\d+$/.test(p)) return send(200, { id: 5, permissions: { project_access: { access_level: 30 } } })
  if (/protected_branches/.test(p)) return send(200, [])
  send(404, { message: 'no route ' + p })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
process.env.GITX_API_BASE = `http://127.0.0.1:${port}/api/v4`

const repo = path.join(W, 'proj')
execFileSync('git', ['init', '-q', repo])
execFileSync('git', ['remote', 'add', 'origin', `http://127.0.0.1:${port}/group/proj.git`], { cwd: repo })

let wsAsks = 0
const store = new Map() // Orca's storage.get / set, kept across a restart of the worker
// Orca ends the old worker before it starts a new one: an ended fake has nothing and answers nothing, so the
// earlier workers of this test stop polling and saving into the shared store (Orca kills their process)
const makeOrca = (notes, bar, life = {}) => ({
  panels: { handle() {}, post() {} },
  host: {
    has: (n) => !life.ended && ['statusBar.update', 'notifications.show', 'workspace.list', 'storage.get', 'storage.set'].includes(n),
    call: async (n, a) => {
      if (life.ended) throw new Error('the worker was stopped')
      // the new worker reads the saved list late, as when Orca is busy starting: the old one must not have spoiled it
      if (n === 'storage.get' && life.slow) await new Promise((r) => setTimeout(r, 1500))
      if (n === 'storage.get') return { value: store.has(a.key) ? JSON.parse(store.get(a.key)) : null }
      if (n === 'storage.set') return store.set(a.key, JSON.stringify(a.value)), {}
      // like Orca: a status bar tooltip over 256 characters is refused
      if (n === 'statusBar.update' && a.tooltip && a.tooltip.length > 256) throw new Error('tooltip: Too big: expected string to have <=256 characters')
      if (n === 'notifications.show') notes.push(a)
      if (n === 'statusBar.update' && a.id === 'reviews') bar.push(a.text)
      // right after the plugin starts Orca may not answer yet: the first ask fails, which must not be kept
      if (n === 'workspace.list' && wsAsks++ === 0) throw new Error('plugin is not enabled with current consent')
      if (n === 'workspace.list') return { workspaces: [{ id: 'w', kind: 'folder', name: 'proj', path: repo, hostId: 'local' }] }
      if (n === 'workspace.readContext') throw new Error('none')
      if (n === 'settings.get') return { settings: notify === undefined ? {} : { notifyPullRequests: notify } }
      return {}
    }
  },
  commands: { register() {} },
  events: { on() {} },
  log() {}
})
const notes = []
const bar = []
let life = {} // the running worker's; ended before the next one starts
const orca = makeOrca(notes, bar, life)
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca, gh or glab
process.env.FAKE_ORCA_HOSTS = '[]'
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(mod)(orca)
let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} notify ${n}${!c && x ? ' :: ' + x : ''}`))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// the fixed waits give the polls time to bring nothing unwanted; what must come is also waited for, up to a deadline
const soon = async (f, ms = 15000) => {
  for (const end = Date.now() + ms; !f() && Date.now() < end; ) await sleep(100)
}
try {
  await sleep(2500) // the first polls learn what is there
  await soon(() => bar.at(-1) === 'MR/PR 2')
  ok(notes.length === 0, 'nothing on the first poll', JSON.stringify(notes))
  ok(bar.at(-1) === 'MR/PR 2', 'the status bar counts every open one (mine too), not only those for me', JSON.stringify(bar))
  db[3] = mr(3, 'ann', { head_pipeline: { status: 'success' } }) // new, by someone else, in a repo open in Orca
  db[4] = mr(4, 'bob', { reviewers: [{ username: 'me' }] }) // new, asked of me
  db[1].head_pipeline = { status: 'failed' } // my MR's pipeline finished
  db[2].state = 'merged' // my other MR merged
  db[2].merged_at = new Date().toISOString()
  await sleep(2500)
  await soon(() => ['Review requested', 'Pipeline failed', 'Merged'].every((t) => notes.some((n) => n.title === t)))
  let titles = notes.map((n) => n.title)
  ok(!titles.some((t) => /^New merge request/.test(t)), "by default, someone else's new MR is not notified", JSON.stringify(notes))
  ok(notes.some((n) => n.title === 'Review requested' && /!4/.test(n.body)), 'a review asked of me', JSON.stringify(notes))
  ok(titles.includes('Pipeline failed') && notes.some((n) => n.title === 'Pipeline failed' && /!1/.test(n.body)), "my MR's pipeline failed", JSON.stringify(notes))
  ok(titles.includes('Merged') && notes.some((n) => n.title === 'Merged' && /!2/.test(n.body)), 'my MR merged', JSON.stringify(notes))
  let n1 = notes.length
  await sleep(2000)
  ok(notes.length === n1, 'nothing twice', JSON.stringify(notes.slice(n1)))

  notify = 'all'
  await sleep(1500)
  db[5] = mr(5, 'cat', { head_pipeline: { status: 'success' } })
  await sleep(2500)
  await soon(() => notes.slice(n1).some((n) => /^New merge request/.test(n.title) && /!5/.test(n.body)))
  ok(notes.slice(n1).some((n) => /^New merge request/.test(n.title) && /!5/.test(n.body)), 'with "all", a new MR in a repo open in Orca', JSON.stringify(notes.slice(n1)))
  ok(!notes.slice(n1).some((n) => /!3/.test(n.body)), 'one already known when the setting changed is not new', JSON.stringify(notes.slice(n1)))

  // the searches leave them out for a few polls, then answer again: nothing is new
  hidden.add(3).add(4).add(5)
  await sleep(2500)
  await soon(() => bar.at(-1) === 'MR/PR 1')
  ok(bar.at(-1) === 'MR/PR 1', 'the left out ones are gone from this poll', JSON.stringify(bar.slice(-3)))
  n1 = notes.length
  hidden.clear()
  await sleep(2500)
  ok(notes.length === n1, 'back after a partial poll: no notification again', JSON.stringify(notes.slice(n1)))

  notify = 'off'
  await sleep(1500)
  n1 = notes.length
  db[6] = mr(6, 'dan', { reviewers: [{ username: 'me' }] })
  db[1].head_pipeline = { status: 'running' }
  await sleep(2500)
  ok(notes.length === n1, 'with "off", nothing', JSON.stringify(notes.slice(n1)))

  // Orca restarts (its first poll now comes a minute or so after the start): what was seen before is saved, so
  // a review asked of me meanwhile still notifies, and one already known does not again
  notify = undefined
  db[7] = mr(7, 'eve', { reviewers: [{ username: 'me' }] })
  const notes2 = []
  const bar2 = []
  life.ended = true
  life = { slow: true }
  frozenActivate(mod)(makeOrca(notes2, bar2, life))
  await soon(() => notes2.length > 0)
  await sleep(1500)
  ok(notes2.some((n) => n.title === 'Review requested' && /!7/.test(n.body)), 'after a restart, one asked of me meanwhile notifies on the first poll', JSON.stringify(notes2))
  ok(!notes2.some((n) => /!4\b|!6\b/.test(n.body)), 'after a restart, the ones seen before do not notify again', JSON.stringify(notes2))

  // a restart after a night (the saved list is more than 10 minutes old): a review asked of me still notifies, but
  // "merged" and a finished pipeline from last night are not news
  await sleep(1500)
  const saved = JSON.parse(store.get('reviews.known.v1'))
  store.set('reviews.known.v1', JSON.stringify({ ...saved, at: Date.now() - 11 * 60_000 }))
  db[8] = mr(8, 'fay', { reviewers: [{ username: 'me' }] })
  db[1].state = 'merged'
  db[1].merged_at = new Date().toISOString()
  const notes3 = []
  life.ended = true
  life = { slow: true }
  frozenActivate(mod)(makeOrca(notes3, [], life))
  await soon(() => notes3.length > 0)
  await sleep(1500)
  ok(notes3.some((n) => n.title === 'Review requested' && /!8/.test(n.body)), 'after a night, one asked of me notifies', JSON.stringify(notes3))
  ok(!notes3.some((n) => n.title === 'Merged'), 'after a night, "Merged" from then does not', JSON.stringify(notes3))
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
}
console.log(`notify: ${fails ? fails + ' failed' : 'all passed'}`)
server.close()
try {
  fs.rmSync(W, { recursive: true, force: true })
} catch {}
process.exit(fails ? 1 : 0)

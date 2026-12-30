// The worker's texts in the language chosen in Git Control: node tests/worker-texts.mjs [plugin folder]
// 1. Orca's own places, from the real worker with a stand-in Orca and a stand-in GitLab on this machine: the
//    status bar items and a notification read in Thai, then in Spanish once the panel picks Spanish (ui.language),
//    without a restart.
// 2. The panel (panel/graph.html in headless Chrome, wired to the same worker): an error of each kind the worker
//    throws (GitError, HostError from worker/hosts.mjs, a plain Error) and a refusal in an answer (undo: nothing to
//    undo), read from the page as it shows them, in Thai and in Spanish: the translation with its {placeholders}
//    filled, and no English words of ours left.
// Never the person's Orca, gh, glab, accounts or stored logins: a temporary global Git config, the fake Orca CLI.
import { frozenOrca } from './frozen-orca.mjs'
import './run-cleanup.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN = path.resolve(process.argv[2] || path.join(ROOT, '..'))
const W = fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMPDIR || '/tmp', 'gitx-texts-'))
process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig')
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@e\n[credential]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n[init]\n\tdefaultBranch = main\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_API_KIND = 'gitlab'
process.env.GITX_REVIEWS_POLL = '700'
process.env.PATH = pathWithoutForgeClis()
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url))
process.env.FAKE_ORCA_HOSTS = '[]'

const LOC = (l) => JSON.parse(fs.readFileSync(path.join(PLUGIN, 'panel', 'locales', `${l}.json`), 'utf8'))
const fill = (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m))
/** What the language says for a key, filled; fails the run when the language lacks it. */
const say = (lang, key, vars) => {
  const v = LOC(lang)[key]
  if (!v) throw new Error(`${lang} has no translation for ${JSON.stringify(key)}`)
  return fill(v, vars)
}
// our English words of a template (placeholders out): none of them may be left in what a person reads
const englishOf = (key) => key.replace(/\{\w+\}/g, ' ').match(/[A-Za-z]{4,}/g) || []

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} texts ${n}${!c && x ? ' :: ' + x : ''}`))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const soon = async (f, ms = 15000) => {
  for (const end = Date.now() + ms; !(await f()) && Date.now() < end; ) await sleep(100)
  return f()
}

// ---------- a stand-in GitLab: one MR asked of me arrives after the first poll ----------
const mr = (iid, author, extra = {}) => ({ iid, project_id: 5, title: `MR ${iid}`, author: { username: author }, state: 'opened', web_url: `http://x/group/proj/-/merge_requests/${iid}`, references: { full: `group/proj!${iid}` }, reviewers: [], assignees: [], source_branch: `f${iid}`, target_branch: 'main', ...extra })
const db = { 1: mr(1, 'me') }
const server = http.createServer((rq, rs) => {
  const send = (code, obj, headers = {}) => (rs.writeHead(code, { 'Content-Type': 'application/json', ...headers }), rs.end(JSON.stringify(obj)))
  const u = new URL(rq.url, 'http://x')
  const p = u.pathname.replace(/^\/api\/v4/, '')
  if (p === '/user') return send(200, { username: 'me' })
  if (/\/merge_requests$/.test(p)) {
    let l = Object.values(db).filter((m) => m.state === (u.searchParams.get('state') || 'opened'))
    if (u.searchParams.get('author_username')) l = l.filter((m) => m.author.username === u.searchParams.get('author_username'))
    else if (u.searchParams.get('reviewer_username')) l = l.filter((m) => m.reviewers.some((r) => r.username === u.searchParams.get('reviewer_username')))
    else if (u.searchParams.get('assignee_username')) l = []
    return send(200, l, { 'x-total': String(l.length) })
  }
  const m = p.match(/^\/projects\/\d+\/merge_requests\/(\d+)$/)
  if (m && db[m[1]]) return send(200, { ...db[m[1]], merged_at: null })
  if (/\/approvals$/.test(p)) return send(200, { approvals_required: 0, approved_by: [], user_has_approved: false })
  if (/^\/projects\/\d+$/.test(p)) return send(200, { id: 5, permissions: { project_access: { access_level: 30 } } })
  if (/protected_branches/.test(p)) return send(200, [])
  send(404, { message: 'no route ' + p })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
process.env.GITX_API_BASE = `http://127.0.0.1:${port}/api/v4`

// one repository with one commit (so Undo has nothing before it) and a change (so the Overview item counts it)
const REPO = path.join(W, 'proj')
const g = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8' }).trim()
fs.mkdirSync(REPO)
g('init', '-q')
fs.writeFileSync(path.join(REPO, 'a.txt'), 'a\n')
g('add', '.')
g('commit', '-qm', 'one')
fs.writeFileSync(path.join(REPO, 'a.txt'), 'changed\n')
g('remote', 'add', 'origin', `http://127.0.0.1:${port}/group/proj.git`)

// ---------- the worker, with a stand-in Orca that has Thai chosen in Git Control ----------
const store = { 'ui.lang': 'th' }
const notes = []
const bar = {} // id → the last item sent
const handlers = {}
const orca = {
  api: { major: 1, minor: 3 },
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  host: {
    has: (n) => ['statusBar.update', 'notifications.show', 'workspace.list', 'workspace.readContext', 'storage.get', 'storage.set', 'settings.get'].includes(n),
    call: async (n, a) => {
      if (n === 'statusBar.update' && a.tooltip && a.tooltip.length > 256) throw new Error('tooltip: Too big')
      if (n === 'statusBar.update') bar[a.id] = { ...bar[a.id], ...a }
      if (n === 'notifications.show') notes.push(a)
      if (n === 'storage.get') return { value: store[a.key] ?? null }
      if (n === 'storage.set') return (store[a.key] = a.value), {}
      if (n === 'workspace.list') return { workspaces: [{ id: 'w', kind: 'folder', name: 'proj', path: REPO, hostId: 'local' }], truncated: false }
      if (n === 'workspace.readContext') return { workspaceId: 'w', branch: 'main', displayName: 'proj', terminals: [] }
      if (n === 'settings.get') return { settings: {} }
      return {}
    }
  },
  commands: { register: () => ({ dispose() {} }) },
  events: { on: () => ({ dispose() {} }) },
  log() {}
}
process.env.GITX_FIRST_POLL ??= '300' // main 65: the background polls start late otherwise
const { default: activate } = await import(pathToFileURL(path.join(PLUGIN, 'worker', 'main.mjs')).href)
activate(frozenOrca(orca))

let browser
try {
  // ---------- 1. Orca's places: Thai, then Spanish ----------
  const branchTip = (lang) => say(lang, 'Click to open Git Control')
  await soon(() => bar.branch?.tooltip?.includes(branchTip('th')) && bar.repos?.text?.startsWith(say('th', 'Overview')) && bar.reviews?.visible)
  ok(bar.branch?.tooltip?.includes(branchTip('th')) && !/Click to open/.test(bar.branch.tooltip), 'th: the Git item\'s tooltip', JSON.stringify(bar.branch))
  ok(bar.repos?.text === `${say('th', 'Overview')} 1/1` && bar.repos.tooltip.includes(say('th', '{n} of {total} repos need you:', { n: 1, total: 1 })) && bar.repos.tooltip.includes(say('th', 'Click to open Repo Overview')), 'th: the Overview item, its count and tooltip', JSON.stringify(bar.repos))
  ok(bar.reviews?.tooltip?.includes(say('th', 'Nothing waits for you')) && bar.reviews.tooltip.includes(say('th', 'Click to open MR / PR')), 'th: the MR/PR item\'s tooltip', JSON.stringify(bar.reviews))
  db[2] = mr(2, 'bob', { reviewers: [{ username: 'me' }] })
  await soon(() => notes.length)
  ok(notes.some((n) => n.title === say('th', 'Review requested') && /!2: MR 2/.test(n.body)), 'th: a notification (a review asked of me)', JSON.stringify(notes))
  ok(bar.reviews?.text === `MR/PR 2 · ${say('th', '{n} for you', { n: 1 })}`, 'th: the MR/PR item counts the one for me in Thai', JSON.stringify(bar.reviews))
  ok(!/\{\w+\}/.test(JSON.stringify(bar)), 'th: every placeholder filled', JSON.stringify(bar))

  // the panel picks Spanish: Orca's places follow at once
  const r = await handlers['ui.language']({ lang: 'es' })
  ok(r.lang === 'es', 'the language is kept', JSON.stringify(r))
  await soon(() => bar.branch?.tooltip?.includes(branchTip('es')) && bar.repos?.text?.startsWith(say('es', 'Overview')))
  ok(bar.branch?.tooltip?.includes(branchTip('es')), 'es: the Git item\'s tooltip, without a restart', JSON.stringify(bar.branch))
  ok(bar.repos?.text === `${say('es', 'Overview')} 1/1` && bar.repos.tooltip.includes(say('es', '{n} of {total} repos need you:', { n: 1, total: 1 })), 'es: the Overview item', JSON.stringify(bar.repos))
  await soon(() => bar.reviews?.text?.includes(say('es', '{n} for you', { n: 1 })))
  ok(bar.reviews?.text === `MR/PR 2 · ${say('es', '{n} for you', { n: 1 })}`, 'es: the MR/PR item', JSON.stringify(bar.reviews))
  const before = notes.length
  db[3] = mr(3, 'cat', { reviewers: [{ username: 'me' }] })
  await soon(() => notes.length > before)
  ok(notes.slice(before).some((n) => n.title === say('es', 'Review requested') && /!3: MR 3/.test(n.body)), 'es: a notification', JSON.stringify(notes.slice(before)))
  ok(!/Click to|waiting for you|repos need you/.test(JSON.stringify(bar)), 'es: no English left in the status bar', JSON.stringify(bar))

  // ---------- 2. the panel ----------
  const { default: puppeteer } = await import('puppeteer-core')
  const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--window-size=1200,800'] })
  // an error from the real worker: the panel's first read of the repository answers with it
  const failWith = async (fn) => {
    try {
      await fn()
    } catch (e) {
      return e
    }
    throw new Error('the worker did not refuse')
  }
  const KINDS = [
    ['GitError', () => handlers['answer.part']({ id: 'gone', index: 1 }), 'That answer is no longer available; refresh', {}],
    ['HostError (worker/hosts.mjs)', () => handlers['servers.add']({ dest: '-oProxyCommand=x' }), 'Not a usable ssh destination: "{dest}"', { dest: '-oProxyCommand=x' }],
    ['Error', () => handlers.git({ op: 'noSuchOp', repo: REPO }), 'unknown operation: {op}', { op: 'noSuchOp' }]
  ]
  async function openPage(lang, stubs = {}) {
    store['ui.lang'] = lang // the language kept in Git Control: the page would reload into another one
    const page = await browser.newPage()
    await page.setViewport({ width: 1200, height: 800 })
    await page.exposeFunction('__orcaRequest', async (name, input) => {
      const n = name === 'git' ? `git:${input?.op}` : name
      try {
        if (n === 'repo.resolve') return { out: { focused: REPO, workspaces: [{ id: 'w', name: 'proj', path: REPO, branch: 'main' }] } }
        return { out: stubs[n] ? await stubs[n](input) : await handlers[name](input) }
      } catch (e) {
        return { error: e.message, code: e.code }
      }
    })
    await page.evaluateOnNewDocument((lang) => {
      localStorage.setItem('gitx.lang', lang)
      window.orca = Object.freeze({
        api: { major: 1, minor: 3 },
        locale: lang,
        plugin: {
          on: () => ({ dispose() {} }),
          request: async (name, input) => {
            const r = await window.__orcaRequest(name, input ?? null)
            if (r.error) throw Object.assign(new Error(r.error), { code: r.code || 'action_failed' })
            return r.out
          }
        },
        host: { has: () => false, call: async () => ({}) },
        on: () => ({ dispose() {} })
      })
    }, lang)
    await page.setRequestInterception(true)
    page.on('request', (req) => {
      const u = new URL(req.url())
      if (u.hostname !== 'gitx.test') return req.respond({ status: 404, body: '' })
      try {
        req.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(PLUGIN, 'panel', u.pathname.slice(1))) })
      } catch {
        req.respond({ status: 404, body: '' })
      }
    })
    await page.goto('http://gitx.test/graph.html')
    return page
  }
  const shown = (page) => page.evaluate(() => document.body.innerText).catch(() => '') // '' while it (re)loads
  for (const lang of ['th', 'es']) {
    for (const [kind, fn, key, vars] of KINDS) {
      const err = await failWith(fn)
      ok(err.message === fill(key, vars), `${kind}: the worker's message stays plain English`, err.message)
      const page = await openPage(lang, { 'git:status': () => Promise.reject(err) })
      const want = say(lang, key, vars)
      const seen = await soon(async () => (await shown(page)).includes(want), 20000)
      const text = await shown(page)
      ok(seen, `${lang}: ${kind} shown in the panel as "${want}"`, text.slice(0, 400))
      const left = englishOf(key).filter((w) => text.includes(w) && !want.includes(w))
      ok(!left.length, `${lang}: ${kind}: no English of ours left`, left.join(' '))
      await page.close()
    }
    // a refusal inside an answer, from a real flow: Undo on a repository with one commit
    const page = await openPage(lang)
    const undoTitle = say(lang, 'Undo the last action (commit, reset, merge, rebase…)')
    await soon(() => page.evaluate((t) => !!document.querySelector(`button[title="${t}"]:not([disabled]), button[aria-label="${t}"]:not([disabled])`), undoTitle), 20000)
    await page.evaluate((t) => document.querySelector(`button[title="${t}"], button[aria-label="${t}"]`)?.click(), undoTitle)
    const want = say(lang, 'Nothing to undo')
    ok(await soon(async () => (await shown(page)).includes(want), 10000), `${lang}: the undo refusal (an answer's text) shown as "${want}"`, (await shown(page)).slice(0, 300))
    ok(!(await shown(page)).includes('Nothing to undo'), `${lang}: not in English`)
    await page.close()
  }
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
}
console.log(`worker-texts: ${fails ? fails + ' failed' : 'all passed'}`)
await browser?.close().catch(() => {})
server.close()
try {
  fs.rmSync(W, { recursive: true, force: true })
} catch {}
process.exit(fails ? 1 : 0)

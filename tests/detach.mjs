// Detached tabs: one Git Control view in its own Orca editor tab. The real pages (panel/graph.html,
// panel/sidebar.html) in headless Chrome, wired to the real worker in this Node process, with a
// stand-in Orca host and the fake Orca CLI (tests/fake-orca.mjs). Never the person's Orca, gh or glab.
//   node detach.mjs <plugin folder> <screenshots folder>
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import { existsSync, realpathSync, mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, statSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const PLUGIN = path.resolve(process.argv[2] || '..')
const SHOTS = path.resolve(process.argv[3] || '../.orca/detach')
mkdirSync(SHOTS, { recursive: true })
const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'

const root = mkdtempSync(path.join(tmpdir(), 'gitx-detach-'))
const GLOBAL_CFG = path.join(root, 'global.gitconfig')
// a saved Git login for the stand-in forge below: the worker reaches it over http with no gh or glab
writeFileSync(GLOBAL_CFG, '[user]\n\tname = Tester\n\temail = t@detach.test\n[init]\n\tdefaultBranch = main\n[credential]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n')
process.env.GIT_CONFIG_GLOBAL = GLOBAL_CFG
process.env.GIT_CONFIG_NOSYSTEM = '1'
// the worker keeps the environment it started with: the fake Orca's files are named before it loads
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url))
const ORCA_LOG = path.join(root, 'orca.log')
writeFileSync(ORCA_LOG, '')
process.env.FAKE_ORCA_LOG = ORCA_LOG
const OPEN_FAIL = path.join(root, 'open-fail')
const OPEN_DELAY = path.join(root, 'open-delay')
process.env.FAKE_ORCA_OPEN_FAIL = OPEN_FAIL
process.env.FAKE_ORCA_OPEN_DELAY = OPEN_DELAY
process.env.PATH = pathWithoutForgeClis()
process.env.GITX_NO_BROWSER = '1'

// ---------- a stand-in GitLab (and one GitHub pull request) on this machine ----------
const forgeLog = [] // { method, url }
const approved = new Set() // "project/iid" approved by me
const T315 = 'ABC-1234: Connection rules: parity with the legacy rules on release'
const MRS = { '42/315': { repo: 'group/a', title: T315 }, '42/316': { repo: 'group/a', title: 'Second request' }, '77/7': { repo: 'group/b', title: 'Request of project B' } }
const forge = http.createServer((rq, rs) => {
  rq.resume()
  rq.on('end', () => {
    forgeLog.push({ method: rq.method, url: rq.url })
    const send = (code, obj) => (rs.writeHead(code, { 'Content-Type': 'application/json' }), rs.end(JSON.stringify(obj)))
    const B = `http://127.0.0.1:${forge.address().port}`
    const u = rq.url.replace(/^\/api\/v4/, '')
    if (u === '/user') return send(200, { id: 1, username: 'me' })
    const gh = u.match(/^\/repos\/o\/r\/pulls\/9$/)
    if (gh) return send(200, { number: 9, title: 'GitHub request', body: '', state: 'open', user: { login: 'dev' }, head: { ref: 'f', sha: 'h9' }, base: { ref: 'main' }, html_url: `${B}/o/r/pull/9`, requested_reviewers: [], labels: [], assignees: [], changed_files: 1 })
    const m = u.match(/^\/projects\/(\d+)\/merge_requests\/(\d+)(\/[a-z]+)?(\?.*)?$/)
    const mr = m && MRS[`${m[1]}/${m[2]}`]
    if (!mr) return send(404, { message: '404 Not Found' })
    const id = `${m[1]}/${m[2]}`
    const what = m[3] || ''
    if (rq.method === 'POST' && what === '/approve') return approved.add(id), send(201, {})
    if (what === '') return send(200, { iid: +m[2], project_id: +m[1], title: mr.title, description: 'D', state: 'opened', author: { username: 'dev' }, source_branch: 'feature', target_branch: 'main', sha: 'abc', web_url: `${B}/${mr.repo}/-/merge_requests/${m[2]}`, reviewers: [], assignees: [], labels: [], changes_count: '2', detailed_merge_status: 'mergeable' })
    if (what === '/approvals') return send(200, { approvals_required: 1, approved_by: approved.has(id) ? [{ user: { username: 'me' } }] : [], user_has_approved: approved.has(id), user_can_approve: !approved.has(id) })
    if (what === '/commits' && m[2] === '315') return send(200, [{ id: 'c315c315c315', title: 'One commit', author_name: 'dev', created_at: '2026-01-01T00:00:00Z' }])
    if (what === '/notes' || what === '/commits') return send(200, [])
    if (what === '/changes') return send(200, { title: mr.title, changes: [{ old_path: 'app.js', new_path: 'app.js', diff: '@@ -1 +1 @@\n-one\n+uno\n' }, { old_path: 'lib.js', new_path: 'lib.js', diff: '@@ -1 +1 @@\n-x\n+y\n' }], diff_refs: { base_sha: 'b', start_sha: 's', head_sha: 'h' } })
    send(404, { message: 'no route' })
  })
})
await new Promise((r) => forge.listen(0, '127.0.0.1', r))
const FORGE = `127.0.0.1:${forge.address().port}`
process.env.GITX_API_BASE = `http://${FORGE}/api/v4`
process.env.GITX_API_KIND = 'gitlab'
const SETTINGS = {} // the stand-in Orca's settings (scanFolders)
const WORKSPACES = [] // the stand-in Orca's workspace list

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Every page acts as the tab the person is looking at: focused, visible and running, also when Chrome would
// hide or freeze a page that is not in front (seen on a loaded machine: a covered tab stopped its reads and
// ignored clicks). Steps about a hidden tab fake its visibility themselves.
// The setting was changed in Orca: let the panel read it (as it does when a file row is pressed) before the click,
// since a click waits only half a second for a fresh answer and otherwise keeps the inline preview.
async function learnSetting(panel) {
  const changed = Date.now()
  const read = () => panel.calls.some((c) => c.n === 'ui.changesDiffInTab' && c.ranAt >= changed && c.done)
  await until(async () => read() || (await panel.page.evaluate(() => void document.querySelector('#main .item[data-path]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))), read()), 'the panel read the new setting')
}
async function keepActive(page) {
  const cdp = await page.createCDPSession()
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await cdp.send('Page.enable')
  await cdp.send('Page.setWebLifecycleState', { state: 'active' })
}
// GITX_SLOW=<seed>: every reply from the fake layer waits 300-2000 ms (seeded), the way a loaded machine answers.
const SLOW_SEED = process.env.GITX_SLOW ? Number(process.env.GITX_SLOW) || Date.now() % 100000 : null
let slowState = SLOW_SEED
const slowDelay = () => { slowState = (slowState * 1103515245 + 12345) % 2147483648; return 300 + (slowState % 1701) }
if (SLOW_SEED !== null) console.log('slow replies, seed', SLOW_SEED)
const SLOW_FACTOR = SLOW_SEED !== null ? 5 : 1 // waits for several slow replies in a row
async function until(fn, label, ms = 8000) {
  const end = Date.now() + ms * SLOW_FACTOR
  let last
  while (Date.now() < end) {
    try {
      last = await fn()
      if (last) return last
    } catch {}
    await sleep(100)
  }
  throw new Error(`timed out: ${label}` + (await missedContext()))
}
// What the newest page shows and which of its requests are still unanswered, for a wait that was missed.
let newestPage = null
const allCalls = [] // every request of every page, with handler start and end times
async function missedContext() {
  if (!newestPage) return ''
  const text = await Promise.race([newestPage.page.evaluate(() => document.body.innerText).catch((e) => 'unreadable: ' + e.message), sleep(3000).then(() => 'no answer from the page')])
  const now = Date.now()
  const pending = newestPage.calls.filter((c) => !c.done).map((c) => `${c.n} ${now - c.at} ms`)
  // real handler calls (git, the worker) that took over 2 s, across every page: slow git shows here
  const slowCalls = allCalls.filter((c) => c.done && c.ranAt && c.doneAt - c.ranAt > 2000).slice(-12).map((c) => `${c.n} ${c.doneAt - c.ranAt} ms`)
  return `\n      page: ${String(text).replace(/\s+/g, ' ').slice(0, 400)}\n      pending: ${JSON.stringify(pending)}\n      slow handler calls: ${JSON.stringify(slowCalls)}`
}
const opens = () => readFileSync(ORCA_LOG, 'utf8').split('\n').filter((l) => l.startsWith('file open'))

let browser = null
try {
  // ---------- fixture ----------
  const repo = path.join(root, 'app')
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim()
  execFileSync('git', ['init', '-q', repo])
  const write = (f, t) => writeFileSync(path.join(repo, f), t)
  write('a.txt', 'one\ntwo\nthree\n')
  g('add', '.')
  g('commit', '-qm', 'Initial commit')
  write('b.txt', 'b\n')
  write('a.txt', 'one\nTWO\nthree\n')
  g('add', '.')
  g('commit', '-qm', 'Change a and add b')
  const REPO = repo.replace(/\\/g, '/')
  const HEAD = g('rev-parse', 'HEAD')
  const FIRST = g('rev-parse', 'HEAD~1')

  // ---------- the worker, with a stand-in Orca host ----------
  const { default: activateRaw, signTab } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
  const activate = (o) => activateRaw(frozenOrca(o))
  const handlers = {}
  const openFrames = new Set()
  activate({
    api: { major: 1, minor: 3 },
    log() {},
    panels: {
      handle: (n, f) => (handlers[n] = f),
      post(name, detail) {
        if (name !== 'changes.selected') return
        for (const frame of openFrames) frame.evaluate((detail) => window.dispatchEvent(new CustomEvent('orca:changes.selected', { detail })), detail).catch(() => {})
      }
    },
    commands: { register: () => ({ dispose() {} }) },
    events: { on: () => ({ dispose() {} }) },
    host: {
      has: (m) => ['settings.get', 'settings.set', 'workspace.readContext', 'workspace.list'].includes(m),
      call: async (m) => {
        if (m === 'settings.get') return { settings: { ...SETTINGS } }
        if (m === 'workspace.readContext') return null
        if (m === 'workspace.list') return { workspaces: [...WORKSPACES], truncated: false }
        return {}
      }
    }
  })

  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--window-size=1300,900'] })
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }

  /**
   * A page of Git Control in a stand-in Orca frame. `doc`: the tab file's text (graph.html only; null
   * for no document); `shell`: whether Orca gives the frame `shell` (desktop isolated frames only).
   * Every request is noted in `log` as its name, or `git:<op>`.
   */
  async function openPage({ file = 'graph.html', doc = null, shell = true, width = 1200, height = 800, pin = null, docFail = 0, stubs = {}, sign = true } = {}) {
    // a tab file as the worker writes it: signed, unless the test is about a file it did not write
    try {
      const d = sign && doc ? JSON.parse(doc) : null
      if (d && typeof d === 'object' && (d.repo || d.sheet || d.key) && !d.sig) doc = JSON.stringify({ ...d, sig: await signTab(d) })
    } catch {}
    const page = await browser.newPage()
    openFrames.add(page)
    page.once('close', () => openFrames.delete(page))
    await page.setViewport({ width, height })
    await keepActive(page)
    const log = []
    const errors = []
    const slow = new Map() // request name -> ms it waits first
    const stub = new Map(Object.entries(stubs)) // request name -> (input) => answer, in place of the worker
    const calls = [] // { n, input } of every request
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.exposeFunction('__orcaRequest', async (name, input) => {
      const n = name === 'git' ? `git:${input?.op}` : name
      log.push(n)
      const entry = { n, input, at: Date.now() }
      calls.push(entry)
      allCalls.push(entry)
      if (slow.has(n)) await sleep(slow.get(n))
      if (SLOW_SEED !== null) await sleep(slowDelay())
      try {
        entry.ranAt = Date.now()
        return { out: stub.has(n) ? await stub.get(n)(input) : await handlers[name](input) }
      } catch (e) {
        return { error: e.message, code: e.code }
      } finally {
        entry.done = true
        entry.doneAt = Date.now()
      }
    })
    await page.evaluateOnNewDocument(
      (docText, hasDoc, shell, repoPath, pin, docFail) => {
        let fails = docFail
        if (pin) localStorage.setItem('gitx.pinnedRepo', JSON.stringify(pin))
        else localStorage.removeItem('gitx.pinnedRepo')
        // the panel as it was left: another repository last, and a snapshot of this one
        if (!localStorage.getItem('gitx.seeded')) {
          localStorage.setItem('gitx.seeded', '1')
          localStorage.setItem('gitx.lastRepo', JSON.stringify('/elsewhere'))
          localStorage.setItem('gitx.snap.' + repoPath, JSON.stringify({ repo: repoPath, status: { branch: 'main', files: [{ path: 'snap.txt', status: 'M' }] }, commits: [] }))
        }
        window.orca = Object.freeze({
          api: { major: 1, minor: 3 },
          locale: 'en',
          plugin: {
            on: (name, receive) => window.addEventListener(`orca:${name}`, (e) => receive(e.detail)),
            request: async (name, input) => {
              const r = await window.__orcaRequest(name, input ?? null)
              if (r.error) throw Object.assign(new Error(r.error), { code: r.code || 'action_failed' })
              return r.out
            }
          },
          ...(hasDoc ? { document: { get: async () => { if (fails-- > 0) throw new Error('read failed'); return { version: 1, readOnly: false, content: { kind: 'text', text: docText } } }, onDidChange() {} } } : {}),
          ...(shell ? { shell: { openExternal: async () => ({}) } } : {}),
          host: { has: () => false, call: async () => ({}) },
          on: () => ({ dispose() {} })
        })
      },
      doc ?? '',
      doc !== null,
      shell,
      REPO,
      pin,
      docFail
    )
    await page.setRequestInterception(true)
    page.on('request', (req) => {
      const u = new URL(req.url())
      if (u.hostname !== 'gitx.test') return req.respond({ status: 404, body: '' })
      const f = path.join(PLUGIN, 'panel', u.pathname.replace(/^\//, ''))
      try {
        req.respond({ status: 200, contentType: TYPES[path.extname(f)] || 'text/plain', body: readFileSync(f) })
      } catch {
        req.respond({ status: 404, body: '' })
      }
    })
    await page.goto(`http://gitx.test/${file}`)
    const opened = { page, log, errors, slow, stub, calls }
    newestPage = opened
    return opened
  }
  const tabDoc = (sheet, key = 'k000000001') => JSON.stringify({ repo: REPO, sheet, key })
  const visible = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed'), sel)
  const text = (page) => page.evaluate(() => document.body.innerText)

  // ---------- 1.2: a tab boots into a single view ----------
  {
    const key = '0123456789'
    const { page, log, errors } = await openPage({ doc: tabDoc({ kind: 'commit', hash: HEAD }, key) })
    await until(() => text(page).then((t) => t.includes('Change a and add b') && t.includes('b.txt')), 'the commit shows in the tab')
    ok(true, 'the detached tab shows the commit subject and files')
    const box = await page.evaluate(() => {
      const r = document.querySelector('.sheet').getBoundingClientRect()
      return { l: r.left, t: r.top, w: r.width, h: r.height, iw: innerWidth, ih: innerHeight }
    })
    ok(Math.abs(box.l) <= 2 && Math.abs(box.t) <= 2 && Math.abs(box.w - box.iw) <= 2 && Math.abs(box.h - box.ih) <= 2, 'the view fills the tab', JSON.stringify(box))
    ok(!(await visible(page, 'header')) && !(await visible(page, '.tabs')) && !(await visible(page, '#repoBtn')), 'no header, tab bar or repository picker shows')
    ok(!(await page.evaluate(() => document.body.classList.contains('is-loading-repo'))), 'the tab is not in the loading-repository state')
    ok((await page.$$('.sheet .sheet-close')).length === 0, 'the base view has no close button')
    await page.screenshot({ path: path.join(SHOTS, 'commit-tab.png') })
    await sleep(10_000)
    const ALLOWED = new Set(['ui.language', 'tab.verify', 'tab.touch', 'git:commitShow'])
    const extra = log.filter((n) => !ALLOWED.has(n))
    ok(!extra.length, 'over 10 s the tab sends only its own view requests (R12-S1, R12-S2)', extra.join(', '))
    ok(['graph.visible', 'ui.pending', 'git:status', 'git:refs', 'reviews.list', 'mr.branch', 'git:ciStatus'].every((n) => !log.includes(n)), 'no full-tab request is sent', log.join(', '))
    ok((await page.evaluate(() => localStorage.getItem('gitx.lastRepo'))) === JSON.stringify('/elsewhere'), 'the last repository of the panel is unchanged')
    await page.keyboard.press('Escape')
    await page.evaluate(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })))
    await sleep(200)
    ok((await text(page)).includes('Change a and add b'), 'Esc and a press outside leave the commit shown (R4-S3)')
    await page.evaluate(() => [...document.querySelectorAll('.sheet .item')].find((r) => r.textContent.includes('a.txt')).click())
    await until(() => page.evaluate(() => document.querySelectorAll('.sheet-back').length === 1), 'the file diff stacks over the commit')
    await page.click('.sheet .sheet-close')
    await sleep(200)
    ok((await text(page)).includes('Change a and add b') && !(await page.$('.sheet-back')), 'Close all returns to the commit (R13-S1)')
    const touches = () => log.filter((n) => n === 'tab.touch').length
    ok(touches() === 1, 'the tab marks its file as used once on load', `${touches()}`)
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await until(() => touches() === 2, 'touch after becoming visible')
    ok(touches() === 2, 'the tab marks its file as used when it is shown again', `${touches()}`)
    await page.evaluate(() => {
      window.__innerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth')
      Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => 0 })
      window.dispatchEvent(new Event('resize'))
    })
    await sleep(100)
    await page.evaluate(() => {
      Object.defineProperty(window, 'innerWidth', window.__innerWidth)
      window.dispatchEvent(new Event('resize'))
    })
    await until(() => touches() === 3, 'touch after the size comes back')
    ok(touches() === 3, 'a tab shrunk to nothing and shown again marks its file as used (R9-S3)', `${touches()}`)
    ok(!errors.length, 'no page errors in the detached commit tab', errors.join(' | '))
    await page.close()

    const again = await openPage({ doc: tabDoc({ kind: 'commit', hash: HEAD }, key) })
    await until(() => text(again.page).then((t) => t.includes('Change a and add b')), 'reopened tab shows the commit').then(() => ok(true, 'a reopened tab shows the same commit (R7-S1)'), (e) => ok(false, 'a reopened tab shows the same commit (R7-S1)', e.message))
    await again.page.close()

    const gone = await openPage({ doc: tabDoc({ kind: 'commit', hash: 'f'.repeat(40) }) })
    const goneText = await until(() => text(gone.page).then((t) => t.includes('could not be loaded') && t), 'not-loaded message').catch(() => text(gone.page))
    ok(goneText.includes('This commit could not be loaded') && goneText.includes('open it again from Git Control') && !goneText.includes('Change a and add b'), 'a missing commit shows the not-loaded message (R10-S2)', goneText.slice(0, 200))
    await gone.page.close()

    const bad = await openPage({ doc: 'not json' })
    const badText = await until(() => text(bad.page).then((t) => t.includes('could not be loaded') && t), 'not-loaded tab').catch(() => text(bad.page))
    ok(badText.includes('This tab could not be loaded') && badText.includes('open it again from Git Control'), 'an unreadable tab file shows the not-loaded message', badText.slice(0, 200))
    ok(!bad.log.includes('graph.visible') && !bad.log.includes('git:status'), 'an unreadable tab file starts no full tab', bad.log.join(', '))
    await bad.page.close()

    // only a file the worker signed opens its view: an unsigned one, one changed after signing and one signed for
    // another view all show the not-loaded message, and nothing is asked of git or a forge for them
    const signedDoc = JSON.parse(tabDoc({ kind: 'commit', hash: HEAD }))
    const sigOf = await signTab(signedDoc)
    for (const [what, doc] of [
      ['an unsigned tab file', tabDoc({ kind: 'commit', hash: HEAD })],
      ['a tab file changed after it was signed', JSON.stringify({ ...signedDoc, repo: REPO + '/elsewhere', sig: sigOf })],
      ['a tab file with another view under an old signature', JSON.stringify({ ...signedDoc, sheet: { kind: 'mrDetail', provider: 'gitlab', host: 'forge.invalid', protocol: 'http', projectId: 1, number: 1, url: 'http://forge.invalid/a/b/-/merge_requests/1' }, sig: sigOf })],
      ['a tab file with a made-up signature', JSON.stringify({ ...signedDoc, sig: 'a'.repeat(64) })]
    ]) {
      const forged = await openPage({ doc, sign: false })
      const forgedText = await until(() => text(forged.page).then((t) => t.includes('could not be loaded') && t), 'not-loaded for ' + what).catch(() => text(forged.page))
      await sleep(500)
      const asked = forged.log.filter((n) => !['ui.language', 'tab.verify'].includes(n))
      ok(forgedText.includes('This tab could not be loaded') && !forgedText.includes('Change a and add b') && !asked.length, what + ' opens no view and asks nothing', forgedText.slice(0, 80) + ' | ' + asked.join(', '))
      await forged.page.close()
    }
    // the full tab's own file names a repository too: unsigned, that name is not used (nothing is asked for it)
    const ELSE = REPO + '-elsewhere'
    for (const [what, doc] of [['an unsigned full-tab file', JSON.stringify({ repo: ELSE })], ['a full-tab file under a tab signature', JSON.stringify({ repo: ELSE, sig: sigOf })]]) {
      const plain = await openPage({ doc, sign: false })
      // the full tab did start: it asked Orca which workspace is focused
      await until(() => plain.log.includes('tab.verify') && plain.log.includes('repo.resolve'), 'full tab started')
      await sleep(1500)
      const named = plain.calls.filter((c) => c.n !== 'tab.verify' && JSON.stringify(c.input ?? null).includes(ELSE)).map((c) => c.n)
      ok(plain.log.includes('tab.verify') && plain.log.includes('repo.resolve') && !named.length && !(await text(plain.page)).includes('could not be loaded'), what + ' opens the full tab without the repository it names', named.join(', '))
      await plain.page.close()
    }
    const fullDoc = { repo: REPO }
    const signedFull = await openPage({ doc: JSON.stringify({ ...fullDoc, sig: await signTab(fullDoc) }), sign: false })
    await until(() => signedFull.calls.some((c) => c.n === 'git:status' && c.input?.repo === REPO), 'status of the named repository').then(() => ok(true, 'a signed full-tab file opens on the repository it names'), (e) => ok(false, 'a signed full-tab file opens on the repository it names', e.message))
    await signedFull.page.close()
    // Refresh pressed while the check is still out: a tab that turns out detached starts no full-tab work
    const held = await openPage({ doc: JSON.stringify(signedDoc), sign: false, stubs: { 'tab.verify': async (input) => (await sleep(1200), handlers['tab.verify'](input)) } })
    await until(() => held.log.includes('tab.verify'), 'check asked')
    await held.page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5' })))
    await until(() => text(held.page).then((t) => t.includes('could not be loaded')), 'not loaded after the held check')
    await sleep(600)
    const full = held.log.filter((n) => ['repo.resolve', 'repo.inside', 'repo.ignoreGraphFiles', 'git:status'].includes(n))
    ok(!full.length, 'a refresh during the check starts no full-tab work in a detached tab', full.join(', '))
    await held.page.close()
    // a check that fails twice is asked again, and the tab opens
    let tries = 0
    const shaky = await openPage({ doc: JSON.stringify({ ...signedDoc, sig: sigOf }), sign: false, stubs: { 'tab.verify': (input) => { if (++tries < 3) throw new Error('not ready'); return handlers['tab.verify'](input) } } })
    await until(() => text(shaky.page).then((t) => t.includes('Change a and add b')), 'tab after two failed checks', 6000).then(() => ok(tries === 3, 'a check that fails twice is asked again and the tab opens', String(tries)), (e) => ok(false, 'a check that fails twice is asked again and the tab opens', e.message))
    await shaky.page.close()
    const okTab = await openPage({ doc: JSON.stringify({ ...signedDoc, sig: sigOf }), sign: false })
    await until(() => text(okTab.page).then((t) => t.includes('Change a and add b')), 'signed tab shows the commit').then(() => ok(true, 'a tab file with its own signature opens'), (e) => ok(false, 'a tab file with its own signature opens', e.message))
    await okTab.page.close()

    // review fixes of phase 1
    const nohash = await openPage({ doc: tabDoc({ kind: 'commit' }) })
    const nohashText = await until(() => text(nohash.page).then((t) => t.includes('could not be loaded') && t), 'not-loaded for a commit without hash').catch(() => text(nohash.page))
    ok(nohashText.includes('could not be loaded') && !nohash.errors.length, 'a commit tab file without a hash shows the not-loaded message', nohashText.slice(0, 120) + ' ' + nohash.errors.join(' | '))
    ok(await nohash.page.evaluate(() => !!document.querySelector('.not-loaded button')), 'the not-loaded message offers Reload')
    await nohash.page.close()
    const nosheet = await openPage({ doc: JSON.stringify({ repo: REPO, key: '0123456789' }) })
    const nosheetText = await until(() => text(nosheet.page).then((t) => t.includes('could not be loaded') && t), 'not-loaded for a tab file without a view').catch(() => text(nosheet.page))
    ok(nosheetText.includes('could not be loaded') && !nosheet.log.includes('graph.visible'), 'a tab file with a key and no view shows the not-loaded message, not the full tab', nosheetText.slice(0, 120) + ' ' + nosheet.log.join(', '))
    await nosheet.page.close()

    const failed = await openPage({ doc: tabDoc({ kind: 'commit', hash: HEAD }), docFail: 99 })
    const failedText = await until(() => text(failed.page).then((t) => t.includes('could not be loaded') && t), 'not-loaded for a failed read').catch(() => text(failed.page))
    ok(failedText.includes('This tab could not be loaded'), 'a tab whose file cannot be read shows the not-loaded message', failedText.slice(0, 120))
    await sleep(1500)
    ok(['graph.visible', 'ui.pending', 'git:status'].every((n) => !failed.log.includes(n)), 'a failed read starts no full tab', failed.log.join(', '))
    await failed.page.close()
    const flaky = await openPage({ doc: tabDoc({ kind: 'commit', hash: HEAD }), docFail: 1 })
    await until(() => text(flaky.page).then((t) => t.includes('Change a and add b')), 'commit after one failed read').then(() => ok(true, 'a read that fails once is tried again'), (e) => ok(false, 'a read that fails once is tried again', e.message))
    ok(!flaky.log.includes('graph.visible'), 'the retried tab stays a detached tab', flaky.log.join(', '))

    // Reword names the commit it shows; More reads the status first (checkout's changes choice needs it)
    ok(!flaky.log.includes('git:status'), 'no status read before an action')
    flaky.stub.set('git:rewordLast', () => '')
    g('branch', 'side/topic') // made after the tab opened
    await flaky.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'More').click())
    await until(() => flaky.log.includes('git:status'), 'status read on More').then(() => ok(true, 'More reads the repository status first'), () => ok(false, 'More reads the repository status first', flaky.log.join(', ')))
    const pushMain = await until(() => flaky.page.evaluate(() => [...document.querySelectorAll('.menu button')].some((b) => /^Push main\b/.test(b.textContent.trim()))), 'Push main item', 3000).catch(() => false)
    ok(pushMain, 'More in a commit tab knows the local branches: Push main is offered')
    const pushSide = await flaky.page.evaluate(() => [...document.querySelectorAll('.menu button')].some((b) => /^Push side\/topic\b/.test(b.textContent.trim())))
    ok(pushSide, 'the menu reads the branches at the commit now: a local side/topic made after the tab opened is offered as local')
    g('branch', '-D', 'side/topic')
    await flaky.page.keyboard.press('Escape')
    // when the commit's branches cannot be read now, the menu offers no branch action from the old ones
    flaky.stub.set('git:commitShow', () => { throw new Error('read failed') })
    await flaky.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'More').click())
    await until(() => flaky.page.$('.menu button'), 'menu after a failed read', 4000)
    const staleMain = await flaky.page.evaluate(() => [...document.querySelectorAll('.menu button')].some((b) => /^Push main\b/.test(b.textContent.trim())))
    ok(!staleMain, 'a failed fresh read leaves no branch action from the commit as it was', String(staleMain))
    await until(() => flaky.page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent.replace('›', '').trim() === 'More'); return b ? (b.click(), true) : false }), 'More sub-menu after a failed read', 4000)
    const headItems = await flaky.page.evaluate(() => [...document.querySelectorAll('.menu button')].map((b) => b.textContent.trim()))
    ok(headItems.some((x) => x.startsWith('Reword message')) && !headItems.some((x) => x.startsWith('Reset ')), 'after a failed read the checked-out commit keeps its HEAD actions (Reword, no Reset)', headItems.join(' | ').slice(0, 240))
    await flaky.page.keyboard.press('Escape')
    // nor when the lists of branches cannot be read: which names are local is unknown then
    const unread = await openPage({ doc: tabDoc({ kind: 'commit', hash: HEAD }) })
    await until(() => text(unread.page).then((t) => t.includes('Change a and add b')), 'commit without the lists')
    g('update-ref', 'refs/remotes/origin/far', HEAD)
    const more = async (what) => {
      await unread.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'More').click())
      await until(() => unread.page.$('.menu button'), 'menu ' + what, 4000)
      const items = await unread.page.evaluate(() => [...document.querySelectorAll('.menu button')].map((b) => b.textContent.trim()))
      await unread.page.keyboard.press('Escape')
      return items
    }
    const cut = () => { throw new Error('read failed') }
    for (const what of ['at first', 'after a menu that had them']) {
      unread.stub.set('git:refs', cut)
      unread.stub.set('git:status', async (input) => ({ ...(await handlers.git(input)), ahead: 1 }))
      const items = await more(what)
      ok(items.length && !items.some((x) => /^Push main|origin\/far|^Merge request/.test(x)), `without the lists of branches the menu offers none, ${what}`, items.join(' | ').slice(0, 240))
      unread.stub.delete('git:refs')
      unread.stub.delete('git:status')
      await more('with the lists')
    }
    g('update-ref', '-d', 'refs/remotes/origin/far')
    await unread.page.close()
    // without a fresh status the branch checked out now is unknown: no menu, a message instead (even with the commit read)
    flaky.stub.delete('git:commitShow')
    flaky.stub.set('git:status', () => { throw new Error('status failed') })
    await flaky.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'More').click())
    await until(() => flaky.page.evaluate(() => (document.querySelector('#toasts')?.textContent || '').includes('could not be read just now')), 'unknown HEAD message', 4000)
    const blind = await flaky.page.evaluate(() => ({ menu: !!document.querySelector('.menu button'), toast: (document.querySelector('#toasts')?.textContent || '').includes('could not be read just now') }))
    ok(!blind.menu && blind.toast, 'without a fresh status the menu is not offered and says so', JSON.stringify(blind))
    flaky.stub.delete('git:status')
    flaky.stub.delete('git:commitShow')
    await flaky.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'More').click())
    const menuClick = (label) => flaky.page.evaluate((label) => {
      const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent.replace('›', '').trim().replace(/…$/, '') === label) // round 9n: entries that open a dialog end in …
      return b ? (b.click(), true) : false
    }, label)
    await until(() => menuClick('More'), 'More sub-menu', 4000)
    if (await until(() => menuClick('Reword message'), 'reword item', 4000).catch(() => false)) {
      await until(() => flaky.page.$('.overlay textarea'), 'reword dialog')
      await flaky.page.evaluate(() => [...document.querySelectorAll('.overlay button')].find((b) => b.textContent.trim() === 'Save').click())
      await until(() => flaky.calls.some((c) => c.n === 'git:rewordLast'), 'reword request')
    }
    const rw = flaky.calls.find((c) => c.n === 'git:rewordLast')
    ok(rw?.input?.args?.expect === HEAD, 'Reword sends the commit it shows', JSON.stringify(rw?.input))
    ok((await text(flaky.page)).includes('Change a and add b'), 'the commit stays shown after Reword')

    // Checkout pressed directly (not through More) still asks about uncommitted changes
    const co = await openPage({ doc: tabDoc({ kind: 'commit', hash: HEAD }) })
    await until(() => text(co.page).then((t) => t.includes('Change a and add b')), 'commit tab for checkout')
    co.stub.set('git:status', () => ({ branch: 'main', files: [{ path: 'a.txt', x: '.', y: 'M' }] }))
    co.stub.set('git:checkout', () => '')
    await co.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'Checkout').click())
    await until(() => co.page.evaluate(() => [...document.querySelectorAll('.overlay button')].find((b) => b.textContent.trim() === 'Checkout')?.click() || false), 'checkout confirm', 4000).catch(() => {}) // optional: with uncommitted changes the dialog asks what to do instead
    const asked = await until(() => text(co.page).then((t) => t.includes('Bring changes along')), 'changes choice', 4000).then(() => true, () => false)
    ok(asked && co.log.includes('git:status') && !co.log.includes('git:checkout'), 'Checkout in a detached tab reads the status and asks about uncommitted changes first', co.log.join(', '))
    await co.page.close()

    // an action that switches the panel's view (New worktree here) leaves the tab's view in place
    flaky.stub.set('git:worktreeAdd', () => '')
    await flaky.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'More').click())
    if (await until(() => menuClick('New worktree here'), 'worktree item', 8000).catch(() => false)) {
      await until(() => flaky.page.$('.overlay input'), 'worktree dialog')
      await flaky.page.evaluate(() => {
        const i = [...document.querySelectorAll('.overlay input')].find((x) => x.placeholder === 'feature/x')
        i.value = 'wt-test'
        i.dispatchEvent(new Event('input', { bubbles: true }))
        ;[...document.querySelectorAll('.overlay button')].find((b) => b.textContent.trim() === 'Create worktree').click()
      })
      await until(() => flaky.log.includes('git:worktreeAdd'), 'worktree request')
      await sleep(500)
    }
    ok(flaky.log.includes('git:worktreeAdd'), 'the worktree action ran from the detached tab')
    ok((await text(flaky.page)).includes('Change a and add b'), 'a view switch keeps the commit shown', (await text(flaky.page)).slice(0, 120))
    ok((await flaky.page.evaluate(() => localStorage.getItem('gitx.tab'))) !== JSON.stringify('worktrees'), 'the panel\'s saved view is unchanged')

    // F5 reloads a detached tab
    await flaky.page.evaluate(() => (window.__beforeReload = 1))
    await flaky.page.keyboard.press('F5')
    await until(() => flaky.page.evaluate(() => !window.__beforeReload && document.body.innerText.includes('Change a and add b')), 'reload on F5').then(() => ok(true, 'F5 reloads the detached tab'), () => ok(false, 'F5 reloads the detached tab'))
    ok(!flaky.errors.length, 'no page errors in the review-fix checks', flaky.errors.join(' | '))
    await flaky.page.close()
  }

  // ---------- 1.3: the Detach button, wired for commits ----------
  {
    const short = (x) => x.slice(0, 7)
    const tabDir = path.join(repo, '.git-control')
    const lastTab = () => {
      const f = opens().at(-1)?.slice('file open '.length).replace(/ path:.*$/, '')
      return f && existsSync(f) ? { name: path.basename(f), ...JSON.parse(readFileSync(f, 'utf8')) } : null
    }
    const toasts = (page) => page.evaluate(() => document.querySelector('#toasts')?.innerText || '')
    const { page, log, errors, slow } = await openPage({ doc: JSON.stringify({ repo: REPO }), width: 1200 })
    const row = (subject) => until(() => page.evaluate((s) => !![...document.querySelectorAll('#main .commit-row')].find((r) => r.textContent.includes(s)), subject), `row ${subject}`)
    const clickRow = async (subject) => {
      await row(subject)
      await page.evaluate((s) => [...document.querySelectorAll('#main .commit-row')].find((r) => r.textContent.includes(s)).click(), subject)
    }
    await clickRow('Change a and add b')
    await until(() => page.$('.sheet.dock .detach-btn'), 'Detach on the docked commit')
    const order = await page.evaluate(() => {
      const kids = [...document.querySelector('.sheet.dock .sheet-head').children]
      return { title: kids.findIndex((k) => k.classList.contains('sheet-title')), detach: kids.findIndex((k) => k.classList.contains('detach-btn')), close: kids.findIndex((k) => k.classList.contains('sheet-close')) }
    })
    ok(order.title < order.detach && order.detach < order.close, 'the docked commit header shows Detach before its close button (R1-S4)', JSON.stringify(order))
    const n0 = opens().length
    await page.click('.sheet.dock .detach-btn')
    await until(() => opens().length === n0 + 1, 'the dock detach opens a tab')
    const t1 = lastTab()
    ok(t1 && t1.sheet.kind === 'commit' && t1.sheet.hash === HEAD && t1.name.startsWith(`Commit ${short(HEAD)} `) && opens().at(-1).endsWith(`path:${realpathSync(repo)}`), 'Detach sends the commit by its full hash with the label Commit <7> (R2-S2)', JSON.stringify(t1))
    await until(() => page.evaluate(() => !document.querySelector('.sheet.dock') && !document.querySelector('#main .commit-row.selected')), 'the dock closes').then(() => ok(true, 'the docked pane closes and no commit row stays selected (R2-S2)'), () => ok(false, 'the docked pane closes and no commit row stays selected (R2-S2)'))
    ok(g('status', '--porcelain') === '', 'detaching leaves git status empty (R6-S1)', g('status', '--porcelain'))

    // a commit sheet over another sheet: only the commit sheet closes
    await page.evaluate(() => [...document.querySelectorAll('#side .item')].find((r) => r.textContent.includes('main')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 200 })))
    await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button, .menu .menu-item')].find((x) => x.textContent.includes('Show history')); b?.click(); return !!b }), 'Show history')
    await until(() => page.evaluate(() => [...document.querySelectorAll('.sheet .commit-row')].some((r) => r.textContent.includes('Initial commit'))), 'branch history sheet')
    await page.evaluate(() => [...document.querySelectorAll('.sheet .commit-row')].find((r) => r.textContent.includes('Initial commit')).click())
    await until(() => page.$('.sheet .sheet-back'), 'the commit sheet over the history')
    await until(() => page.$('.sheet .detach-btn'), 'Detach on the commit sheet')
    const n1 = opens().length
    await page.click('.sheet .detach-btn')
    await until(() => opens().length === n1 + 1, 'the sheet detach opens a tab')
    await until(() => page.evaluate(() => !document.querySelector('.sheet-back') && document.querySelector('.sheet .sheet-title')?.textContent.includes('History')), 'back on the history sheet').then(() => ok(true, 'Detach closes the commit sheet and keeps the sheet below it'), () => ok(false, 'Detach closes the commit sheet and keeps the sheet below it'))
    ok(lastTab()?.sheet.hash === FIRST, 'the sheet detach names the commit it shows', JSON.stringify(lastTab()))
    await page.keyboard.press('Escape')
    await until(() => page.evaluate(() => !document.querySelector('.sheet')), 'history closed')

    // Orca cannot open the tab: the view stays (R2-S3)
    writeFileSync(OPEN_FAIL, '1')
    await clickRow('Change a and add b')
    await until(() => page.$('.sheet.dock .detach-btn'), 'dock again')
    const n2 = opens().length
    await page.click('.sheet.dock .detach-btn')
    await until(() => toasts(page).then((t) => /could not be opened/i.test(t)), 'error toast').then(() => ok(true, 'a failed open shows an error toast (R2-S3)'), async () => ok(false, 'a failed open shows an error toast (R2-S3)', await toasts(page)))
    ok((await page.$('.sheet.dock')) && opens().length === n2, 'a failed open keeps the docked commit open (R2-S3)')
    rmSync(OPEN_FAIL)

    // a slow open: the dock moved on to another commit, which stays
    writeFileSync(OPEN_DELAY, '1500')
    const n3 = opens().length
    await page.click('.sheet.dock .detach-btn')
    await sleep(150)
    await clickRow('Initial commit')
    await until(() => opens().length === n3 + 1, 'the slow open', 6000)
    await sleep(300)
    const dockTitle = await page.evaluate(() => document.querySelector('.sheet.dock dd.mono')?.textContent || '' /* round 9k, item 1: the head says Commit; the hash is in the Commit row */)
    ok(dockTitle.includes(short(FIRST)), 'a slow open closes nothing once the dock shows another commit', dockTitle)
    rmSync(OPEN_DELAY)

    // Detach before the commit details arrive still sends one detach
    await page.evaluate(() => document.querySelector('.sheet.dock .sheet-close')?.click())
    slow.set('git:commitShow', 2500)
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('gitx.detail')) localStorage.removeItem(k) })
    write('c.txt', 'c\n')
    g('add', '.')
    g('commit', '-qm', 'Add c')
    const THIRD = g('rev-parse', 'HEAD')
    await page.evaluate(() => document.querySelector('[title="Refresh"]')?.click())
    await clickRow('Add c')
    await until(() => page.$('.sheet.dock .detach-btn'), 'dock on the new commit')
    const d0 = log.filter((n) => n === 'tab.detach').length
    const n4 = opens().length
    await page.click('.sheet.dock .detach-btn')
    await until(() => opens().length === n4 + 1, 'detach while loading')
    ok(log.filter((n) => n === 'tab.detach').length === d0 + 1 && lastTab()?.sheet.hash === THIRD, 'Detach before the details arrive sends one detach for that commit', JSON.stringify(lastTab()))
    slow.clear()

    // R6-S3 in the panel: a refused Detach keeps the commit open and says the tab folder cannot be used
    const refuse = await openPage({ doc: JSON.stringify({ repo: REPO }), width: 1200, stubs: { 'tab.detach': () => { throw new Error('The tab folder .git-control cannot be used: it is a symbolic link') } } })
    await until(() => refuse.page.$('.commit-row, [data-hash]'), 'refuse page rows', 8000)
    await refuse.page.evaluate(() => [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === 'Add c')?.click())
    await until(() => refuse.page.$('.sheet.dock .detach-btn'), 'dock for the refused detach', 8000)
    await refuse.page.click('.sheet.dock .detach-btn')
    const refusedToast = () => refuse.page.evaluate(() => document.querySelector('#toasts')?.innerText || '')
    await until(() => refusedToast().then((t) => t.includes('cannot be used')), 'refused detach toast', 4000)
    ok((await refusedToast()).includes('The tab folder .git-control cannot be used: it is a symbolic link') && !!(await refuse.page.$('.sheet.dock .detach-btn:not([disabled])')), 'a refused Detach keeps the commit open and says the tab folder cannot be used (R6-S3)', (await refusedToast()).slice(0, 140))
    // a reason the worker never sends (here an Object key) is shown as sent, not as a known refusal
    refuse.stub.set('tab.detach', () => { throw new Error('The tab folder .git-control cannot be used: constructor') })
    await refuse.page.evaluate(() => document.querySelectorAll('#toasts > *').forEach((x) => x.remove()))
    await refuse.page.click('.sheet.dock .detach-btn')
    await until(() => refusedToast().then((t) => t.includes(': constructor')), 'unknown reason toast', 4000)
    ok((await refusedToast()).includes('cannot be used: constructor') && !(await refusedToast()).includes('function'), 'an unknown tab-folder reason is shown as the worker sent it', (await refusedToast()).slice(0, 160))
    ok(!refuse.errors.length, 'no page errors on a refused Detach', refuse.errors.join(' | '))
    await refuse.page.close()
    ok(!errors.length, 'no page errors while detaching from the full tab', errors.join(' | '))
    await page.close()

    // the sidebar's inline commit header (R1-S5)
    const side = await openPage({ file: 'sidebar.html', pin: REPO, width: 420, height: 800 })
    await until(() => side.page.evaluate(() => { const t = [...document.querySelectorAll('.tab')].find((x) => x.textContent.includes('History')); t?.click(); return !!t }), 'History tab')
    await until(() => side.page.evaluate(() => { const r = [...document.querySelectorAll('#main .commit-row')].find((x) => x.textContent.includes('Change a and add b')); r?.click(); return !!r }), 'sidebar commit row')
    await until(() => side.page.$('.commit-inline .inline-head .detach-btn'), 'Detach on the inline header').then(() => ok(true, 'the inline commit header in the sidebar shows Detach (R1-S5)'), () => ok(false, 'the inline commit header in the sidebar shows Detach (R1-S5)'))
    await side.page.close()

    // no shell (Orca's web client): no Detach (R1-S3)
    const web = await openPage({ doc: JSON.stringify({ repo: REPO }), shell: false, width: 1200 })
    await until(() => web.page.evaluate(() => { const r = [...document.querySelectorAll('#main .commit-row')].find((x) => x.textContent.includes('Change a and add b')); r?.click(); return !!r }), 'web row')
    await until(() => web.page.$('.sheet.dock .sheet-close'), 'web dock')
    ok((await web.page.$$('.detach-btn')).length === 0, 'without Orca shell no Detach button shows (R1-S3)')
    await web.page.close()
    void tabDir
    void readdirSync
  }

  // ---------- 2.1: merge request detail and diff in tabs ----------
  {
    g('remote', 'add', 'origin', `http://${FORGE}/group/a.git`) // the fixture is project A
    SETTINGS.scanFolders = root // reviews.checkout finds checkouts among the scanned folders
    const item = (projectId, number, extra = {}) => {
      const mr = MRS[`${projectId}/${number}`]
      return { provider: 'gitlab', host: FORGE, protocol: 'http', via: 'git', repo: mr.repo, projectId, number, url: `http://${FORGE}/${mr.repo}/-/merge_requests/${number}`, title: mr.title, roles: ['review'], ...extra }
    }
    const lastTab = () => {
      const f = opens().at(-1)?.slice('file open '.length).replace(/ path:.*$/, '')
      return f && existsSync(f) ? { file: f, ...JSON.parse(readFileSync(f, 'utf8')) } : null
    }
    const reviewsAnswer = (items) => ({ items, providers: [{ provider: 'gitlab', host: FORGE, cli: 'glab', installed: true, signedIn: true, via: 'git' }], errors: [], moreMerged: false, mergedTotal: null, repoPath: 'group/a', repoHost: FORGE })
    const sideWith = (items) => openPage({ file: 'sidebar.html', pin: REPO, width: 1400, height: 900, stubs: { 'reviews.list': () => reviewsAnswer(items) } })
    const openMr = async (page, ref) => {
      await until(() => page.evaluate(() => { const t = [...document.querySelectorAll('.tab')].find((x) => x.textContent.includes('MR / PR')); t?.click(); return !!t }), 'MR / PR tab')
      await until(() => page.evaluate((ref) => { const r = [...document.querySelectorAll('#main .rv-row, #main .rv-item, #main [data-url]')].find((x) => x.textContent.includes(ref)); r?.click(); return !!r }, ref), 'row ' + ref)
      await until(() => page.evaluate(() => !!document.querySelector('.sheet.mr-detail .mrd-head')), 'detail of ' + ref)
    }

    // R1-S1, R5-S1: Detach on the detail, between the last action and the close button
    const side = await sideWith([item(42, 315), item(42, 316)])
    await openMr(side.page, '!315')
    const order = await side.page.evaluate(() => [...document.querySelector('.sheet.mr-detail .sheet-head').children].map((e) => e.className).filter((c) => !/sheet-sep/.test(c)))
    const di = order.findIndex((c) => /detach-btn/.test(c))
    ok(di > 0 && /sheet-close/.test(order[di + 1] || '') && !/sheet-close/.test(order[di - 1] || ''), 'the merge request detail shows Detach before its close button (R1-S1)', JSON.stringify(order))
    let n = opens().length
    await side.page.click('.sheet.mr-detail .detach-btn')
    await until(() => opens().length === n + 1, 'detail detach')
    const sent = side.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(sent?.label?.startsWith('!315 ABC-1234') && sent.label.length <= 40, 'the merge request tab is named by its reference and title, at most 40 characters (R5-S1)', sent?.label)
    ok(sent?.sheet?.kind === 'mrDetail' && sent.sheet.projectId === 42 && sent.sheet.protocol === 'http' && sent.sheet.number === 315, 'the detail detach names the request by project, number and protocol', JSON.stringify(sent?.sheet))
    const file315 = lastTab()?.file
    await until(() => side.page.evaluate(() => !document.querySelector('.sheet.mr-detail')), 'detail closed after detach').then(() => ok(true, 'the detached detail leaves the sidebar'), () => ok(false, 'the detached detail leaves the sidebar'))

    // R2-S1: the diff, with app.js selected, moves to a tab; the sidebar shows the detail again
    await side.page.evaluate(() => localStorage.setItem('gitx.diffMode', JSON.stringify('compare')))
    await openMr(side.page, '!315')
    await side.page.evaluate(() => [...document.querySelectorAll('.mrd-tab')].find((b) => b.textContent.includes('Changes')).click())
    const topSheet = () => side.page.evaluate(() => [...document.querySelectorAll('.sheet')].map((x) => x.className + ' :: ' + [...x.querySelector('.sheet-head').children].map((c) => c.className).join(',')).join(' | ') + ' n=' + document.querySelectorAll('.sheet').length)
    await until(() => side.page.evaluate(() => !!document.querySelector('.sheet-back') && !![...document.querySelectorAll('.sheet')].at(-1).querySelector('.detach-btn')), 'the diff sheet with Detach').catch(async (e) => { throw new Error(e.message + ' ' + (await topSheet())) })
    await until(() => side.page.evaluate(() => { const r = [...[...document.querySelectorAll('.sheet')].at(-1).querySelectorAll('.cmp-file, [data-path]')].find((x) => (x.dataset.path || x.textContent).includes('app.js')); r?.click(); return !!r }), 'app.js in the diff list')
    n = opens().length
    await side.page.evaluate(() => [...document.querySelectorAll('.sheet')].at(-1).querySelector('.detach-btn').click())
    await until(() => opens().length === n + 1, 'diff detach')
    const sentDiff = side.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(sentDiff?.sheet?.kind === 'mrDiff' && sentDiff.sheet.file === 'app.js' && sentDiff.sheet.number === 315, 'the diff detach names the request and the selected file (R2-S1)', JSON.stringify(sentDiff?.sheet))
    ok(/^!315 diff /.test(sentDiff?.label || '') && sentDiff.label.length <= 40, 'the diff tab is named by the reference plus "diff" (R5)', sentDiff?.label)
    await until(() => side.page.evaluate(() => document.querySelectorAll('.sheet').length === 1 && !!document.querySelector('.sheet.mr-detail')), 'detail shown again').then(() => ok(true, 'after detaching the diff the sidebar shows the detail (R2-S1)'), () => ok(false, 'after detaching the diff the sidebar shows the detail (R2-S1)'))
    const diffTab = lastTab()
    await side.page.close()

    // R3-S1, R3-S2, R5-S4 at the worker: same request same file, another request another file, a renamed one keeps its file
    const sheet315 = { ...sent.sheet }
    const again = await handlers['tab.detach']({ repo: REPO, sheet: sheet315, label: sent.label })
    ok(again.file === file315, 'detaching !315 again opens the same file (R3-S1)', again.file)
    const other = await handlers['tab.detach']({ repo: REPO, sheet: { ...sheet315, number: 316, url: sheet315.url.replace('315', '316') }, label: '!316 Second request' })
    ok(other.file !== file315, 'another request gets another file (R3-S2)', other.file)
    const before = readdirSync(path.join(repo, '.git-control')).length
    const renamed = await handlers['tab.detach']({ repo: REPO, sheet: { ...sheet315, title: 'ABC-1234: renamed' }, label: '!315 ABC-1234: renamed' })
    ok(renamed.file === file315 && readdirSync(path.join(repo, '.git-control')).length === before, 'a renamed request keeps its file and makes no second one (R5-S4)', renamed.file)
    const otherFile = await handlers['tab.detach']({ repo: REPO, sheet: { ...diffTab.sheet, file: 'lib.js' }, label: 'x' })
    ok(otherFile.file === diffTab.file, 'the selected file is not part of the diff tab\'s identity', otherFile.file)
    const sheetIn = (f) => JSON.parse(readFileSync(f, 'utf8')).sheet
    ok(sheetIn(diffTab.file).file === 'lib.js', 'detaching the diff again saves the file selected now', JSON.stringify(sheetIn(diffTab.file)))
    const moved = await handlers['tab.detach']({ repo: REPO, sheet: { ...sheet315, protocol: 'https', via: 'glab' }, label: sent.label })
    ok(moved.file === file315 && sheetIn(file315).protocol === 'https' && sheetIn(file315).via === 'glab', 'detaching again saves the forge address and login used now', JSON.stringify(sheetIn(file315)))
    await handlers['tab.detach']({ repo: REPO, sheet: sheet315, label: sent.label })
    await handlers['tab.detach']({ repo: REPO, sheet: diffTab.sheet, label: 'x' }) // back to app.js for the boot checks below
    const n0 = readdirSync(path.join(repo, '.git-control')).length
    const both = await Promise.all([
      handlers['tab.detach']({ repo: REPO, sheet: { ...sheet315, number: 317, url: sheet315.url.replace('315', '317') }, label: '!317 Old title' }),
      handlers['tab.detach']({ repo: REPO, sheet: { ...sheet315, number: 317, url: sheet315.url.replace('315', '317'), title: 'New title' }, label: '!317 New title' })
    ])
    ok(both[0].file === both[1].file && readdirSync(path.join(repo, '.git-control')).length === n0 + 1, 'two detaches of one request at once make one file', JSON.stringify(both.map((b) => b.file)))

    // R2-S1, R3-S3: a tab booted from the mrDiff file shows !315 with app.js selected; two pages show the same
    const diffDoc = readFileSync(diffTab.file, 'utf8')
    const d1 = await openPage({ doc: diffDoc })
    const d2 = await openPage({ doc: diffDoc })
    for (const [i, d] of [d1, d2].entries()) {
      await until(() => d.page.evaluate(() => document.body.innerText.includes('!315') && !!document.querySelector('.cmp-file.on, .cmp-file.sel, [aria-selected="true"]')), 'booted diff ' + i)
      const shown = await d.page.evaluate(() => ({ title: document.querySelector('.sheet .sheet-title')?.textContent || '', sel: document.querySelector('.cmp-file.on, .cmp-file.sel, .cmp-list [aria-selected="true"]')?.textContent || '', mode: document.querySelector('.segmented .on, .segmented [aria-pressed="true"]')?.textContent || '' }))
      ok(shown.title.includes('!315') && shown.sel.includes('app.js'), `a tab booted from the diff file shows !315 with app.js selected (page ${i + 1}, R2-S1, R3-S3)`, JSON.stringify(shown))
      ok(!d.errors.length, `no page errors in the booted diff tab ${i + 1}`, d.errors.join(' | '))
    }
    await d1.page.close()
    await d2.page.close()

    // R4-S1: a detail tab approves !315 on its own project, with no list or branch lookups
    const t1 = await openPage({ doc: readFileSync(file315, 'utf8') })
    await until(() => t1.page.$('.mrw-approve'), 'Approve in the tab')
    forgeLog.length = 0
    await until(() => t1.calls.some((c) => c.n === 'reviews.checkout'), 'checkout looked for')
    await sleep(300) // the detail is drawn again once its checkout is found
    await t1.page.evaluate(() => document.querySelector('.mrw-approve').click())
    await until(() => forgeLog.some((e) => e.method === 'POST' && e.url.endsWith('/projects/42/merge_requests/315/approve')), 'approve request').then(() => ok(true, 'Approve in a tab posts to the request\'s project route (R4-S1)'), () => ok(false, 'Approve in a tab posts to the request\'s project route (R4-S1)', JSON.stringify(forgeLog)))
    await until(() => t1.page.evaluate(() => /you approved|Approved/.test(document.querySelector('.sheet')?.innerText || '')), 'approval shown').then(() => ok(true, 'the tab shows the approval (R4-S1)'), () => ok(false, 'the tab shows the approval (R4-S1)'))
    ok(!t1.log.includes('reviews.list') && !t1.log.includes('mr.branch'), 'the tab sends no list or branch lookup', t1.log.join(', '))
    // R4-S2: Changes stacks inside the tab; Back returns to the detail
    await t1.page.evaluate(() => [...document.querySelectorAll('.mrd-tab')].find((b) => b.textContent.includes('Changes')).click())
    await until(() => t1.page.$('.sheet-back'), 'stacked diff').then(() => ok(true, 'Changes stacks the diff in the tab (R4-S2)'), () => ok(false, 'Changes stacks the diff in the tab (R4-S2)'))
    await t1.page.click('.sheet-back')
    await until(() => t1.page.evaluate(() => !document.querySelector('.sheet-back') && !!document.querySelector('.sheet.mr-detail .mrd-head')), 'back to the detail').then(() => ok(true, 'Back returns to the detail (R4-S2)'), () => ok(false, 'Back returns to the detail (R4-S2)'))
    ok(!t1.errors.length, 'no page errors in the detail tab', t1.errors.join(' | '))
    await t1.page.close()

    // R16-S1: a request of project B, which has no checkout: B's identity on every request, Open file disabled
    // a detail that cannot be read shows the not-loaded message and stops asking
    const gone = await openPage({ doc: JSON.stringify({ repo: REPO, key: 'g000000001', sheet: { kind: 'mrDetail', ...item(42, 315), number: 9999, url: `http://${FORGE}/group/a/-/merge_requests/9999`, roles: undefined } }) })
    const goneText = await until(() => text(gone.page).then((t) => t.includes('could not be loaded') && t), 'detail not loaded', 8000).catch(() => text(gone.page))
    ok(goneText.includes('This merge request could not be loaded') && goneText.includes('open it again from Git Control'), 'a request that cannot be read shows the not-loaded message (R10)', goneText.slice(0, 160))
    const asks = () => gone.calls.filter((c) => c.n === 'reviews.detail').length
    const n1 = asks()
    await gone.page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('resize'))
    })
    await sleep(400)
    ok(asks() === n1, 'the not-loaded detail stops reading the request', `${n1} -> ${asks()}`)
    await gone.page.close()

    // the checkout found after the detail is drawn: its commits then open here (title says so)
    const late = await openPage({ doc: JSON.stringify({ repo: REPO, key: 'l000000001', sheet: { kind: 'mrDetail', ...item(42, 315), roles: undefined } }), stubs: { 'reviews.checkout': () => new Promise((r) => setTimeout(() => r({ path: REPO }), 1500)) } })
    await until(() => text(late.page).then((t) => t.includes('Connection rules')), 'late detail')
    await until(() => late.page.evaluate(() => [...document.querySelectorAll('.mrd-tab')].some((b) => b.textContent.startsWith('Commits'))), 'late detail tabs') // the title is drawn before the tabs
    await late.page.evaluate(() => [...document.querySelectorAll('.mrd-tab')].find((b) => b.textContent.startsWith('Commits')).click())
    const titleOf = () => late.page.evaluate(() => document.querySelector('.mrd-commit')?.title || '')
    ok((await titleOf()) === 'Open this commit in the browser', 'before the checkout is found, a commit opens in the browser', await titleOf())
    await until(() => titleOf().then((x) => x === 'Show this commit'), 'redrawn commit', 5000)
    ok((await titleOf()) === 'Show this commit', 'once the checkout is found, the detail is drawn again and commits open here', await titleOf())
    await late.page.close()

    const descB = { repo: REPO, key: 'b000000001', sheet: { kind: 'mrDiff', ...item(77, 7), roles: undefined, file: 'app.js' } }
    delete descB.sheet.roles
    await openPage({}).then((x) => x.page.close()) // warm
    const tB = await openPage({ doc: JSON.stringify(descB) })
    await until(() => tB.page.evaluate(() => document.body.innerText.includes('!7')), 'B diff')
    await until(() => tB.page.evaluate(() => [...document.querySelectorAll('.sheet button')].some((b) => b.textContent.includes('Open file'))), 'Open file button')
    const openB = await tB.page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.includes('Open file'))?.disabled)
    ok(openB === true, 'Open file is disabled for a project with no checkout (R16-S1)', String(openB))
    const forgeCalls = tB.calls.filter((c) => c.n.startsWith('reviews.') && c.n !== 'reviews.checkout')
    ok(forgeCalls.length && forgeCalls.every((c) => c.input.projectId === 77 && c.input.repo === 'group/b'), 'every request of the tab carries project B', JSON.stringify(forgeCalls.map((c) => [c.n, c.input.projectId])))
    await tB.page.close()
    // B checked out in a second folder: Open file opens it there, not in A
    const bco = path.join(root, 'bco')
    execFileSync('git', ['init', '-q', bco])
    writeFileSync(path.join(bco, 'app.js'), 'uno\n')
    execFileSync('git', ['add', '.'], { cwd: bco })
    execFileSync('git', ['commit', '-qm', 'b'], { cwd: bco })
    execFileSync('git', ['remote', 'add', 'origin', `http://${FORGE}/group/b.git`], { cwd: bco })
    const co = await handlers['reviews.checkout']({ provider: 'gitlab', host: FORGE, repo: 'group/b' })
    ok(co?.path && realpathSync(co.path) === realpathSync(bco), 'reviews.checkout finds the checkout of project B', JSON.stringify(co))
    // a checkout inside an Orca folder workspace counts too, with no Scan folder set
    const fws = path.join(root, 'fws')
    const fwco = path.join(fws, 'inner')
    mkdirSync(fws)
    execFileSync('git', ['init', '-q', fwco])
    execFileSync('git', ['remote', 'add', 'origin', `http://${FORGE}/group/fw.git`], { cwd: fwco })
    const scanWas = SETTINGS.scanFolders
    SETTINGS.scanFolders = ''
    WORKSPACES.push({ id: 'fws', path: fws })
    const inFolder = await handlers['reviews.checkout']({ provider: 'gitlab', host: FORGE, repo: 'group/fw' })
    WORKSPACES.length = 0
    SETTINGS.scanFolders = scanWas
    ok(inFolder?.path && realpathSync(inFolder.path) === realpathSync(fwco), 'reviews.checkout finds a checkout inside an Orca folder workspace', JSON.stringify(inFolder))
    const tB2 = await openPage({ doc: JSON.stringify(descB) })
    await until(() => tB2.page.evaluate(() => { const b = [...document.querySelectorAll('.sheet button')].find((x) => x.textContent.includes('Open file') && !x.disabled); b?.click(); return !!b }), 'enabled Open file')
    await until(() => tB2.calls.some((c) => c.n === 'file.open'), 'file.open')
    const fo = tB2.calls.find((c) => c.n === 'file.open')?.input
    ok(fo && realpathSync(fo.repo) === realpathSync(bco) && fo.file === 'app.js', 'Open file opens the file in B\'s checkout, not A', JSON.stringify(fo))
    await tB2.page.close()

    // a GitHub request description boots and loads its detail too
    const gh = { provider: 'github', host: FORGE, protocol: 'http', via: 'git', repo: 'o/r', number: 9, url: `http://${FORGE}/o/r/pull/9`, title: 'GitHub request' }
    const tG = await openPage({ doc: JSON.stringify({ repo: REPO, key: 'c000000001', sheet: { kind: 'mrDetail', ...gh } }) })
    await until(() => tG.page.evaluate(() => !!document.querySelector('.sheet.mr-detail .mrd-head') && document.body.innerText.includes('GitHub request')), 'GitHub detail').then(() => ok(true, 'a GitHub request tab loads its detail'), () => ok(false, 'a GitHub request tab loads its detail'))
    await tG.page.screenshot({ path: path.join(SHOTS, 'mr-tab-github.png') })
    await tG.page.close()

    // the screenshot of one merge request detail filling its tab
    approved.clear()
    const shot = await openPage({ doc: readFileSync(file315, 'utf8') })
    await until(() => shot.page.$('.mrw-approve'), 'detail for the screenshot')
    await shot.page.screenshot({ path: path.join(SHOTS, 'mr-tab.png') })
    await shot.page.close()
  }

  // ---------- 3.1: working-tree, staged, commit-file and compared-ref diffs in tabs ----------
  {
    const lastTab = () => {
      const f = opens().at(-1)?.slice('file open '.length).replace(/ path:.*$/, '')
      return f && existsSync(f) ? { file: f, name: path.basename(f), ...JSON.parse(readFileSync(f, 'utf8')) } : null
    }
    const showVisible = (page) => page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const body = (page) => page.evaluate(() => document.querySelector('.sheet .sheet-body')?.innerText || document.body.innerText)
    const tab = async (page, name) => {
      await until(() => page.$('#tabs .tab'), 'tabs')
      await page.evaluate((n) => [...document.querySelectorAll('#tabs .tab')].find((t) => t.textContent.startsWith(n)).click(), name)
    }

    // Compare with HEAD: the tab names both commits by hash, and keeps showing that comparison after a switch
    const full = await openPage({ doc: JSON.stringify({ repo: REPO }), width: 1300 })
    await tab(full.page, 'Graph')
    await until(() => full.page.evaluate(() => !![...document.querySelectorAll('#main .commit-row')].find((r) => r.textContent.includes('Initial commit'))), 'graph rows')
    await full.page.evaluate(() => {
      const r = [...document.querySelectorAll('#main .commit-row')].find((x) => x.textContent.includes('Initial commit'))
      const b = r.getBoundingClientRect()
      r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 5 }))
    })
    await until(() => full.page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent.trim() === 'Compare with HEAD'); b?.click(); return !!b }), 'Compare with HEAD')
    await until(() => full.page.$('.sheet .item[title="a.txt"]'), 'compare list')
    await full.page.click('.sheet .item[title="a.txt"]')
    await until(() => full.page.$('.sheet .sheet-back'), 'compare file diff')
    await until(() => full.page.evaluate(() => !![...document.querySelectorAll('.sheet')].at(-1)?.querySelector('.detach-btn')), 'Detach on the compare diff')
    const nc = opens().length
    await full.page.evaluate(() => [...document.querySelectorAll('.sheet')].at(-1).querySelector('.detach-btn').click())
    await until(() => opens().length === nc + 1, 'compare diff detach')
    const cmp = lastTab()
    const [initNow, headNow] = [g('log', '--format=%H', '--grep=^Initial commit', '-1'), g('rev-parse', 'HEAD')]
    ok(cmp?.sheet?.kind === 'compareFile' && cmp.sheet.a === initNow && cmp.sheet.b === headNow && cmp.sheet.file === 'a.txt', 'Detach on a compared file sends both commits by full hash', JSON.stringify(cmp?.sheet))
    ok(cmp?.name?.startsWith(`a.txt ${initNow.slice(0, 7)}..${headNow.slice(0, 7)} `), 'the compared-file tab is named by the file and both commits', cmp?.name)
    await full.page.keyboard.press('Escape')
    g('switch', '-q', '-c', 'detach-elsewhere', initNow)
    const cmpTab = await openPage({ doc: readFileSync(cmp.file, 'utf8') })
    await until(() => body(cmpTab.page).then((t) => t.includes('TWO')), 'booted compare diff', 6000)
    ok((await body(cmpTab.page)).includes('TWO'), 'a compared-file tab still shows the original comparison after a branch switch', (await body(cmpTab.page)).slice(0, 160))
    await cmpTab.page.close()
    g('switch', '-q', 'main')
    g('branch', '-q', '-D', 'detach-elsewhere')

    // the Commit tab's diff pane: Detach sends the working-tree diff and the pane clears (R1-S4, R2-S4)
    write('a.txt', 'one\nTWO\nthree\nfour\n')
    await full.page.reload()
    await tab(full.page, 'Commit')
    const pickRow = (page, file, staged) => until(() => page.evaluate((f, s) => { const r = [...document.querySelectorAll('#main .item[data-path]')].find((x) => x.dataset.path === f && x.dataset.staged === s); r?.click(); return !!r }, file, staged), `row ${file}`)
    await pickRow(full.page, 'a.txt', '0')
    await until(() => full.page.$('.diff-pane .detach-btn'), 'Detach in the diff pane').then(() => ok(true, 'the Commit tab diff pane shows Detach (R1-S4)'), () => ok(false, 'the Commit tab diff pane shows Detach (R1-S4)'))
    const nw = opens().length
    await full.page.evaluate(() => document.querySelector('.diff-pane .detach-btn')?.click()) // the button on the page now: a redraw may move it from under the pointer
    await until(() => opens().length === nw + 1, 'pane detach')
    const wt = lastTab()
    ok(wt?.sheet?.kind === 'worktree' && wt.sheet.file === 'a.txt' && wt.name.startsWith('a.txt working '), 'Detach in the pane sends the working-tree diff of a.txt', JSON.stringify(wt?.sheet) + ' ' + wt?.name)
    await until(() => full.page.evaluate(() => !document.querySelector('.diff-pane .sheet-head')), 'pane empty').then(() => ok(true, 'the diff pane goes back to its empty state (R2-S4)'), () => ok(false, 'the diff pane goes back to its empty state (R2-S4)'))
    // the staged diff of the same file is another tab (R5-S3)
    g('add', 'a.txt')
    write('a.txt', 'one\nTWO\nthree\nfour\nfive\n')
    await full.page.reload()
    await tab(full.page, 'Commit')
    await pickRow(full.page, 'a.txt', '1')
    await until(() => full.page.$('.diff-pane .detach-btn'), 'Detach on the staged diff')
    const ns = opens().length
    // the pane may still be drawing: click the button that is there now, not the place where one was
    await until(() => full.page.evaluate(() => { const b = document.querySelector('.diff-pane .detach-btn:not(:disabled)'); b?.click(); return !!b }), 'staged Detach pressed')
    await until(() => opens().length === ns + 1, 'staged detach')
    const st = lastTab()
    ok(st?.sheet?.kind === 'index' && st.sheet.file === 'a.txt' && st.file !== wt?.file && st.name.startsWith('a.txt staged '), 'the staged diff of the same file opens another tab (R5-S3)', JSON.stringify(st?.sheet) + ' ' + st?.name)
    await full.page.close()
    g('reset', '-q', 'a.txt')

    // Real row clicks can open diffs directly from either surface. Synthetic row clicks
    // used by the full tab to refill its preview and move between rows must stay inline.
    write('new-click.txt', 'untracked click diff\n')
    write('b.txt', 'staged click diff\n')
    g('add', 'b.txt')
    const row = (file, staged = '0') => `#main .item[data-path="${file}"][data-staged="${staged}"] .file-name`
    const changesPage = async (file, shell = true) => {
      const doc = file === 'graph.html' ? JSON.stringify({ repo: REPO }) : null
      const panel = await openPage({ file, shell, doc, pin: REPO })
      await tab(panel.page, doc ? 'Commit' : 'Changes')
      await panel.page.waitForSelector(row('new-click.txt'))
      return panel
    }
    const clickLayer = async (panel, file, expectedKind, staged = '0') => {
      const count = opens().length
      const reads = panel.log.filter((n) => n === 'git:diff').length
      await panel.page.click(row(file, staged))
      await until(() => opens().length === count + 1, `open ${file} directly`)
      const desc = lastTab()
      ok(desc?.sheet?.kind === expectedKind && desc.sheet.file === file && panel.log.filter((n) => n === 'git:diff').length === reads, `a click opens the ${file} tab without requesting an inline diff`)
      return desc.file
    }
    const direct = await changesPage('graph.html')
    const inline = '.diff-pane .sheet-body'
    const nBefore = opens().length
    await direct.page.click(row('a.txt'))
    await direct.page.waitForSelector(`${inline} .dv`)
    ok(opens().length === nBefore, 'the default setting keeps worktree diffs inline')
    SETTINGS.openChangesDiffInTab = true
    await learnSetting(direct)
    const directA = await clickLayer(direct, 'a.txt', 'worktree')
    await until(() => direct.page.evaluate(() => !document.querySelector('.diff-pane .sheet-head')), 'pane cleared after direct open')
    ok(directA === wt.file && await clickLayer(direct, 'a.txt', 'worktree') === directA, 'repeated clicks use the same file as manual Detach')

    const requests = () => direct.log.filter((n) => n === 'tab.detach').length
    const beforeNavigation = requests()
    await direct.page.keyboard.press('ArrowDown')
    await direct.page.waitForSelector(`${inline} .dv`)
    const beforeRefresh = direct.log.filter((n) => n === 'git:diff').length
    await direct.page.keyboard.press('F5')
    await until(() => direct.log.filter((n) => n === 'git:diff').length > beforeRefresh, 'refresh refills the preview')
    ok(requests() === beforeNavigation, 'arrow navigation and refresh do not request a tab')
    const stagedDesc = await clickLayer(direct, 'b.txt', 'index', '1')
    ok(!!stagedDesc && requests() === beforeNavigation + 1, 'a staged file opens its staged diff in a tab while the setting is on')
    await direct.page.close()

    const sidebar = await changesPage('sidebar.html')
    await clickLayer(sidebar, 'new-click.txt', 'worktree')
    // A real CLI open failure takes the same path back to the existing inline sheet.
    writeFileSync(OPEN_FAIL, '')
    try {
      await sidebar.page.click(row('a.txt'))
      await sidebar.page.waitForSelector('.sheet .sheet-body .dv')
      ok((await sidebar.page.$eval('.sheet .sheet-title', (el) => el.textContent)) === 'a.txt', 'an open failure falls back to the inline diff in the sidebar')
    } finally {
      rmSync(OPEN_FAIL, { force: true })
    }
    await sidebar.page.close()

    const webChanges = await changesPage('sidebar.html', false)
    await webChanges.page.click(row('new-click.txt'))
    await webChanges.page.waitForSelector('.sheet .sheet-body .dv')
    ok(!webChanges.log.includes('tab.detach'), 'the web client previews changes inline even with the setting on')
    await webChanges.page.close()
    delete SETTINGS.openChangesDiffInTab
    g('restore', '--staged', '--worktree', 'b.txt')
    rmSync(path.join(repo, 'new-click.txt'))

    // Changes file arrows use visible tree order, including the staged and unstaged versions of one path.
    g('add', 'a.txt')
    write('a.txt', 'one\nTWO\nthree\nfour\nworking copy only\n')
    mkdirSync(path.join(repo, 'nested'))
    write('nested/item.txt', 'nested change\n')
    write('zz-tail.txt', 'tail change\n')
    const previous = '.changes-file-nav [aria-label="Previous file"]'
    const next = '.changes-file-nav [aria-label="Next file"]'
    const selected = async (page, file, kind) => !!(await page.$(`.changes-files .item.sel[data-path="${file}"][data-change-kind="${kind}"]`))
    const canMove = (page, selector, enabled) => page.$eval(selector, (button) => !button.disabled).then((on) => on === enabled, () => false)
    const titleIs = (page, selector, file) => page.$eval(selector, (title) => title.textContent).then((title) => title === file, () => false)
    const button = (page, selector) => until(() => page.evaluate((selector) => {
      const el = document.querySelector(selector)
      if (!el) return false
      el.click()
      return true
    }, selector), `click ${selector}`)
    const orderPage = await openPage({ doc: JSON.stringify({ repo: REPO }), pin: REPO, width: 1300 })
    await tab(orderPage.page, 'Commit')
    await orderPage.page.waitForSelector(row('zz-tail.txt'))
    await button(orderPage.page, 'button[aria-label="View as tree"]')
    await orderPage.page.waitForSelector('.tree-dir[title="nested"]')
    await button(orderPage.page, row('a.txt', '1'))
    await until(() => canMove(orderPage.page, next, true), 'first Changes entry')
    ok(await canMove(orderPage.page, previous, false), 'the first file cannot move left')
    await button(orderPage.page, previous)
    ok(await selected(orderPage.page, 'a.txt', 'index'), 'pressing a disabled arrow keeps the first staged entry selected')
    await button(orderPage.page, next)
    await until(() => selected(orderPage.page, 'nested/item.txt', 'worktree'), 'nested row selected')
    ok(await titleIs(orderPage.page, '.diff-pane .sheet-title', 'nested/item.txt'), 'the next inline diff is the visible directory-first row')
    await button(orderPage.page, next)
    await until(() => selected(orderPage.page, 'a.txt', 'worktree'), 'working-tree a selected')
    await until(() => orderPage.page.evaluate(() => document.querySelector('.diff-pane .sheet-body')?.innerText.includes('working copy only')), 'working-tree contents')
    ok(true, 'two entries for the same path keep separate selection and diff contents')
    await button(orderPage.page, next)
    await until(() => canMove(orderPage.page, next, false), 'last Changes entry')
    ok(await selected(orderPage.page, 'zz-tail.txt', 'worktree'), 'the last file cannot move right or wrap')
    await button(orderPage.page, '.tree-dir[title="nested"]')
    await button(orderPage.page, previous)
    await until(() => selected(orderPage.page, 'a.txt', 'worktree'), 'previous is working a')
    await button(orderPage.page, previous)
    await until(() => selected(orderPage.page, 'a.txt', 'index'), 'previous skips collapsed nested files')
    ok(true, 'file navigation skips hidden rows when a directory is collapsed')

    SETTINGS.openChangesDiffInTab = true
    await learnSetting(orderPage)
    await orderPage.page.click(row('a.txt'))
    await until(() => selected(orderPage.page, 'a.txt', 'worktree').then((on) => on && orderPage.page.$('.diff-pane .sheet-head').then((head) => !head)), 'detached working-tree selection')
    const detachedOrder = await openPage({ doc: readFileSync(wt.file, 'utf8') })
    await until(() => canMove(detachedOrder.page, previous, true), 'working-tree tab navigation')
    const compare = () => detachedOrder.page.evaluate(() => [...document.querySelectorAll('.dv-bar .segmented button')].find((el) => el.textContent === 'Compare')?.click())
    await detachedOrder.page.waitForFunction(() => [...document.querySelectorAll('.dv-bar button')].some((el) => el.textContent === 'Compare'))
    await compare()
    await detachedOrder.page.waitForSelector('.cmp-nav [aria-label="Next change"]')
    ok(await canMove(detachedOrder.page, next, true), 'Compare keeps hunk navigation beside the file arrows')
    const beforeTabArrow = opens().length
    await button(detachedOrder.page, previous)
    await until(() => opens().length === beforeTabArrow + 1, 'previous file focuses its detached tab')
    await until(() => selected(orderPage.page, 'a.txt', 'index'), 'origin selects the opened staged entry')
    ok(lastTab()?.file === st.file && await titleIs(detachedOrder.page, '.sheet-title', 'a.txt'), 'detached navigation focuses the existing staged tab and updates the originating Changes selection')
    const stagedOrder = await openPage({ doc: readFileSync(st.file, 'utf8') })
    await until(() => canMove(stagedOrder.page, next, true), 'staged tab navigation')
    ok(await canMove(stagedOrder.page, previous, false), 'the first detached diff disables its left arrow')
    const beforeRight = opens().length
    await button(stagedOrder.page, next)
    await until(() => opens().length === beforeRight + 1, 'next file focuses its detached tab')
    ok(lastTab()?.file === wt.file, 'the detached right arrow skips the hidden directory and reuses the working-tree tab')
    await until(() => selected(orderPage.page, 'a.txt', 'worktree'), 'origin selects the opened working-tree entry')
    await orderPage.page.bringToFront()
    await orderPage.page.reload()
    await tab(orderPage.page, 'Commit')
    await until(() => selected(orderPage.page, 'a.txt', 'worktree'), 'selection restored after the full editor resumes')
    ok(!await orderPage.page.$('.diff-pane .sheet-head'), 'a recreated full editor remembers the detached selection without reopening a preview')

    // Refresh removes the active entry rather than treating the other version of that path as selected.
    g('restore', '--worktree', 'a.txt')
    await showVisible(detachedOrder.page)
    await until(() => body(detachedOrder.page).then((s) => s.includes('No changes in the working tree')), 'removed detached entry')
    await until(() => canMove(detachedOrder.page, next, false), 'removed detached entry disables file navigation')
    ok(await canMove(detachedOrder.page, previous, false), 'a vanished detached entry has no neighbors even if the same path is staged')
    await orderPage.page.bringToFront()
    await button(orderPage.page, '#toolbar button[aria-label="Refresh"]')
    await until(() => orderPage.page.$(row('a.txt')).then((item) => !item), 'working-tree row removed')
    ok(!(await selected(orderPage.page, 'a.txt', 'index')), 'the list does not silently select the staged version when the working entry disappears')
    await stagedOrder.page.close()
    await detachedOrder.page.close()
    await orderPage.page.close()

    delete SETTINGS.openChangesDiffInTab
    rmSync(path.join(repo, 'nested'), { recursive: true })
    g('restore', '--staged', '--worktree', 'a.txt')
    const oneFile = await openPage({ file: 'sidebar.html', shell: false, pin: REPO })
    await tab(oneFile.page, 'Changes')
    await oneFile.page.waitForSelector(row('zz-tail.txt'))
    await button(oneFile.page, row('zz-tail.txt'))
    await oneFile.page.waitForSelector('.sheet .changes-file-nav')
    ok(await canMove(oneFile.page, previous, false) && await canMove(oneFile.page, next, false), 'an inline sidebar diff with one file disables both arrows')
    await oneFile.page.close()
    rmSync(path.join(repo, 'zz-tail.txt'))

    // a working-tree tab stays current (R8-S1, R8-S2)
    write('a.txt', 'one\nTWO\nthree\nfour\n')
    const live = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'a.txt' }) })
    await until(() => body(live.page).then((t) => t.includes('four')), 'working-tree tab', 6000)
    ok((await body(live.page)).includes('four'), 'a working-tree tab shows the change', (await body(live.page)).slice(0, 120))
    write('a.txt', 'one\nTWO\nthree\nfour\nfive-edit\n')
    await showVisible(live.page)
    await until(() => body(live.page).then((t) => t.includes('five-edit')), 'edit shown', 4000)
    ok((await body(live.page)).includes('five-edit'), 'the tab shows a later edit when it is shown again (R8-S1)', (await body(live.page)).slice(0, 160))
    write('a.txt', 'one\nTWO\nthree\nfour\nsix-timer\n')
    await until(() => body(live.page).then((t) => t.includes('six-timer')), 'timer refresh', 7000)
    ok((await body(live.page)).includes('six-timer'), 'the tab reads the diff again on its own while shown', (await body(live.page)).slice(0, 160))
    g('checkout', '--', 'a.txt')
    await showVisible(live.page)
    await until(() => body(live.page).then((t) => t.includes('No changes in the working tree for a.txt')), 'no changes', 4000)
    const gone = await body(live.page)
    ok(gone.includes('No changes in the working tree for a.txt') && !gone.includes('six-timer'), 'a discarded change shows the no-changes state, not the old diff (R8-S2)', gone.slice(0, 160))
    ok(!live.errors.length, 'no page errors in the working-tree tab', live.errors.join(' | '))
    await live.page.screenshot({ path: path.join(SHOTS, 'worktree-tab-empty.png') })
    await live.page.close()

    // a new file in a new folder: staged or deleted elsewhere, the tab says so (R8-S4)
    for (const how of ['staged', 'deleted']) {
      mkdirSync(path.join(repo, 'dir'), { recursive: true })
      write('dir/new.txt', 'brand new line\n')
      const nt = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'dir/new.txt' }) })
      await until(() => body(nt.page).then((t) => t.includes('brand new line')), 'untracked tab', 6000)
      ok((await body(nt.page)).includes('brand new line'), `an untracked file's tab shows the whole file (${how})`, (await body(nt.page)).slice(0, 120))
      if (how === 'staged') g('add', 'dir/new.txt')
      else rmSync(path.join(repo, 'dir'), { recursive: true, force: true })
      await showVisible(nt.page)
      await until(() => body(nt.page).then((t) => t.includes('No changes in the working tree for dir/new.txt')), 'untracked gone', 4000)
      const t2 = await body(nt.page)
      ok(t2.includes('No changes in the working tree for dir/new.txt') && !t2.includes('brand new line') && !nt.errors.length, `an untracked file ${how} elsewhere shows the no-changes state, no error (R8-S4)`, t2.slice(0, 160) + nt.errors.join(' | '))
      await nt.page.close()
      if (how === 'staged') {
        g('rm', '-q', '--cached', 'dir/new.txt')
        rmSync(path.join(repo, 'dir'), { recursive: true, force: true })
      }
    }

    // Stage file in a tab stages it and shows the no-changes state instead of going blank (R13-S2)
    write('a.txt', 'one\nTWO\nthree\nstage me\n')
    const stg = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'a.txt' }) })
    await until(() => stg.page.$('.sheet .sheet-head [title="Stage file"]:not([disabled])'), 'Stage file on once the change shows', 6000)
    await stg.page.click('.sheet .sheet-head [title="Stage file"]').catch(() => {})
    await until(() => body(stg.page).then((t) => t.includes('No changes in the working tree for a.txt')), 'staged in tab', 6000)
    ok(g('diff', '--cached', '--name-only') === 'a.txt' && (await body(stg.page)).includes('No changes in the working tree for a.txt'), 'Stage file in a tab stages it and shows the no-changes state (R13-S2)', g('diff', '--cached', '--name-only') + ' | ' + (await body(stg.page)).slice(0, 120))
    await stg.page.close()
    g('reset', '-q', 'a.txt')
    g('checkout', '--', 'a.txt')

    // two files' working-tree diffs are two tabs
    const twoA = await handlers['tab.detach']({ repo: REPO, sheet: { kind: 'worktree', file: 'a.txt' }, label: 'a.txt working' })
    const twoB = await handlers['tab.detach']({ repo: REPO, sheet: { kind: 'worktree', file: 'b.txt' }, label: 'b.txt working' })
    ok(twoA.file !== twoB.file && JSON.parse(readFileSync(twoA.file, 'utf8')).sheet.file === 'a.txt', 'two files\' working-tree diffs open two tabs', `${twoA.file} | ${twoB.file}`)

    // a live tab whose first read fails stays on the not-loaded message and stops reading
    const ff = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'a.txt' }), stubs: { 'git:fileStatus': () => { throw new Error('host not reachable yet') } } })
    await until(() => body(ff.page).then((t) => t.includes('could not be loaded')), 'live not loaded', 6000)
    ff.stub.set('git:fileStatus', () => ({ state: 'modified', untracked: false }))
    const fs0 = ff.calls.filter((c) => c.n === 'git:fileStatus').length
    await showVisible(ff.page)
    await sleep(5000)
    ok((await body(ff.page)).includes('could not be loaded') && ff.calls.filter((c) => c.n === 'git:fileStatus').length === fs0, 'a live tab that could not load stops reading behind its message', `${fs0} -> ${ff.calls.filter((c) => c.n === 'git:fileStatus').length}`)
    await ff.page.close()

    // Discard file in a tab shows the no-changes state as soon as git is done (not at the next timed read)
    write('a.txt', 'one\nTWO\nthree\ndiscard me\n')
    const dsc = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'a.txt' }) })
    await until(() => body(dsc.page).then((t) => t.includes('discard me')), 'discard tab', 6000)
    await dsc.page.click('.sheet .sheet-head [title="Discard file"]').catch(() => {})
    await until(() => dsc.page.evaluate(() => { const b = [...document.querySelectorAll('.overlay button')].find((x) => x.textContent.trim() === 'Discard'); b?.click(); return !!b }), 'discard confirm', 4000)
    const t0d = Date.now()
    await until(() => body(dsc.page).then((t) => t.includes('No changes in the working tree for a.txt')), 'discarded', 6000)
    ok(Date.now() - t0d < 2500 + (SLOW_SEED !== null ? 6000 : 0) && !readFileSync(path.join(repo, 'a.txt'), 'utf8').includes('discard me'), 'Discard file in a tab shows the no-changes state right after the discard', `${Date.now() - t0d} ms DEBUG ` + JSON.stringify(dsc.calls.map((c) => [c.n, c.at - t0d])) + ' BODY ' + (await body(dsc.page)).slice(0, 300))
    const offNow = await dsc.page.evaluate(() => ['Discard file', 'Stage file'].map((n) => document.querySelector(`.sheet .sheet-head [aria-label="${n}"]`)?.disabled)) // the label, not the title: a tooltip moves the title aside while hovered
    ok(offNow.every((d) => d === true), 'with no changes shown, Discard file and Stage file are off', JSON.stringify(offNow))
    // the actions wait for the file's state: off while it is read, and off when the diff comes back empty
    const offs = (pg) => pg.evaluate(() => ['Discard file', 'Stage file'].map((n) => document.querySelector(`.sheet .sheet-head [aria-label="${n}"]`)?.disabled)) // the label, not the title: a tooltip moves the title aside while hovered
    const slowSt = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'a.txt' }), stubs: { 'git:fileStatus': () => sleep(1200).then(() => ({ state: 'modified', untracked: false })), 'git:diff': () => '' } })
    await until(() => slowSt.page.$('.sheet .sheet-head [title="Discard file"]'), 'slow status tab', 6000)
    const whileReading = await offs(slowSt.page)
    await until(() => body(slowSt.page).then((t) => t.includes('No changes in the working tree for a.txt')), 'empty diff', 6000)
    const afterEmpty = await offs(slowSt.page)
    ok(whileReading.every((d) => d === true) && afterEmpty.every((d) => d === true), 'file actions are off until the state is read, and stay off for an empty diff', JSON.stringify([whileReading, afterEmpty]))
    await slowSt.page.close()
    // and stay off while the diff itself is read: on only once a change is on screen
    const slowDiff = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'a.txt' }), stubs: { 'git:fileStatus': () => ({ state: 'modified', untracked: false }), 'git:diff': () => sleep(1500).then(() => 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1,2 @@\n one\n+LATE\n') } })
    await until(() => slowDiff.log.includes('git:diff'), 'diff asked', 6000)
    await sleep(300)
    const duringDiff = await offs(slowDiff.page)
    await until(() => body(slowDiff.page).then((t) => t.includes('LATE')), 'late diff', 6000)
    const afterDiff = await offs(slowDiff.page)
    ok(duringDiff.every((d) => d === true) && afterDiff.every((d) => d === false), 'file actions stay off while the diff is read and come on with the change', JSON.stringify([duringDiff, afterDiff]))
    await slowDiff.page.close()
    // the worker's discard refusal is shown in the panel's language, whatever the name holds
    const ESD = JSON.parse(readFileSync(path.join(PLUGIN, 'panel', 'locales', 'es.json'), 'utf8'))
    await dsc.page.evaluate(() => localStorage.setItem('gitx.lang', 'es'))
    await dsc.page.close()
    write('a.txt', 'one\nTWO\nthree\nrefuse me\n')
    const odd = 'odd\nname'
    const esd = await openPage({ doc: tabDoc({ kind: 'worktree', file: 'a.txt' }), stubs: { 'git:discard': () => { throw new Error(`${odd} is a folder now; nothing was discarded`) } } })
    await until(() => esd.page.$(`.sheet .sheet-head [aria-label="${ESD['Discard file']}"]:not([disabled])`), 'Spanish discard tab', 6000)
    await esd.page.evaluate((n) => document.querySelector(`.sheet .sheet-head [aria-label="${n}"]`)?.click(), ESD['Discard file'])
    await until(() => esd.page.evaluate((n) => { const b = [...document.querySelectorAll('.overlay button')].find((x) => x.textContent.trim() === n); b?.click(); return !!b }, ESD['Discard']), 'Spanish discard confirm', 4000)
    const esdToast = () => esd.page.evaluate(() => document.querySelector('#toasts')?.textContent || '')
    const wantD = ESD['{name} is a folder now; nothing was discarded'].replace('{name}', odd.replace('\n', ''))
    await until(() => esdToast().then((t) => t.replace(/\n/g, '').includes(wantD)), 'Spanish discard refusal', 4000)
    ok((await esdToast()).replace(/\n/g, '').includes(wantD), 'a discard refusal for a name with a line break is shown in the panel language', (await esdToast()).slice(0, 140))
    // names that look like other messages still get the folder refusal, not a conflict note or a tab-folder one
    for (const crafted of ['could not apply.txt', 'The tab folder x cannot be used: notes']) {
      esd.stub.set('git:discard', () => { throw new Error(`${crafted} is a folder now; nothing was discarded`) })
      await esd.page.evaluate(() => document.querySelectorAll('#toasts > *').forEach((x) => x.remove()))
      await esd.page.evaluate((n) => document.querySelector(`.sheet .sheet-head [aria-label="${n}"]`)?.click(), ESD['Discard file'])
      await until(() => esd.page.evaluate((n) => { const b = [...document.querySelectorAll('.overlay button')].find((x) => x.textContent.trim() === n); b?.click(); return !!b }, ESD['Discard']), 'crafted discard confirm', 4000)
      const wantC = ESD['{name} is a folder now; nothing was discarded'].replace('{name}', crafted)
      await until(() => esdToast().then((t) => t.includes(wantC)), 'crafted refusal', 4000)
      ok((await esdToast()).includes(wantC), `a file named ${JSON.stringify(crafted)} still gets the folder refusal`, (await esdToast()).slice(0, 160))
    }
    ok(!esd.errors.length, 'no page errors on a refused discard', esd.errors.join(' | '))
    await esd.page.evaluate(() => localStorage.removeItem('gitx.lang'))
    await esd.page.close()

    // a slow diff of a file left behind never shows under the next file's header (the pane moved on)
    write('a.txt', 'one\nTWO\nthree\npane A\n')
    write('b.txt', 'b\npane B\n')
    const slow = await openPage({ doc: JSON.stringify({ repo: REPO }), width: 1300, stubs: { 'git:diff': (input) => (input.args.file === 'a.txt' ? new Promise((r) => setTimeout(() => r('diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1,2 @@\n one\n+SLOW A\n'), 1500)) : 'diff --git a/b.txt b/b.txt\n--- a/b.txt\n+++ b/b.txt\n@@ -1 +1,2 @@\n b\n+FAST B\n') } })
    await tab(slow.page, 'Commit')
    const rowClick = (f) => slow.page.evaluate((f) => { const r = [...document.querySelectorAll('#main .item[data-path]')].find((x) => x.dataset.path === f && x.dataset.staged === '0'); r?.click(); return !!r }, f)
    await until(() => rowClick('a.txt'), 'row a')
    await sleep(100)
    await rowClick('b.txt')
    await sleep(2200)
    const paneNow = await slow.page.evaluate(() => ({ title: document.querySelector('.diff-pane .sheet-title')?.textContent || '', text: document.querySelector('.diff-pane')?.innerText || '' }))
    ok(paneNow.title === 'b.txt' && paneNow.text.includes('FAST B') && !paneNow.text.includes('SLOW A') && !slow.errors.length, 'a late diff of the file left behind does not replace the next file\'s diff', JSON.stringify(paneNow).slice(0, 200))
    await slow.page.close()
    g('checkout', '--', 'a.txt', 'b.txt')

    // a commit's file diff never reads again (R8-S3)
    const cf = await openPage({ doc: tabDoc({ kind: 'commitFile', rev: g('log', '--format=%H', '--grep=^Change a and add b', '-1'), file: 'a.txt' }) })
    await until(() => body(cf.page).then((t) => t.includes('TWO')), 'commit file tab', 6000)
    ok((await body(cf.page)).includes('TWO'), 'a commit file tab shows that diff', (await body(cf.page)).slice(0, 120))
    const reads = () => cf.calls.filter((c) => c.n === 'git:commitFileDiff').length
    const r0 = reads()
    await showVisible(cf.page)
    await sleep(6000)
    ok(r0 === 1 && reads() === 1, 'a commit file tab does not read its diff again (R8-S3)', `${r0} -> ${reads()}`)
    await cf.page.close()

    // the conflict screen offers no Detach (R1-S2)
    const cfr = path.join(root, 'conflicted')
    const gc = (...a) => execFileSync('git', a, { cwd: cfr, encoding: 'utf8' }).trim()
    execFileSync('git', ['clone', '-q', repo, cfr])
    gc('switch', '-q', '-c', 'side')
    writeFileSync(path.join(cfr, 'a.txt'), 'side\n')
    gc('commit', '-qam', 'side')
    gc('switch', '-q', 'main')
    writeFileSync(path.join(cfr, 'a.txt'), 'main\n')
    gc('commit', '-qam', 'main')
    try { gc('merge', 'side') } catch {}
    const cfp = await openPage({ doc: JSON.stringify({ repo: cfr.replace(/\\/g, '/') }) })
    await until(() => cfp.page.$('.cf-hub'), 'conflicts page', 10000).catch(async () => {
      await cfp.page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Resolve conflicts'))?.click())
      await until(() => cfp.page.$('.cf-hub'), 'conflicts page after the button', 6000)
    })
    const hub = await cfp.page.$('.cf-hub')
    ok(hub && !(await cfp.page.$('.sheet .detach-btn')), 'the conflict screen has no Detach (R1-S2)')
    await cfp.page.evaluate(() => [...document.querySelectorAll('.cf-file .btn')].find((b) => b.textContent.trim() === 'Current')?.click())
    await until(() => cfp.page.evaluate(() => { const b = [...document.querySelectorAll('.sheet button')].find((x) => x.textContent.trim().replace(/…$/, '') === 'Review'); b?.click(); return !!b }), 'Review a resolved file', 6000)
    await sleep(500)
    ok(!(await cfp.page.$('.sheet .detach-btn')), "a resolved file's Review diff has no Detach (R1-S2)")
    await cfp.page.close()
  }

  // ---------- 3.2: stashes by their commit ----------
  {
    const lastTab = () => {
      const f = opens().at(-1)?.slice('file open '.length).replace(/ path:.*$/, '')
      return f && existsSync(f) ? { file: f, name: path.basename(f), ...JSON.parse(readFileSync(f, 'utf8')) } : null
    }
    const body = (page) => page.evaluate(() => document.querySelector('.sheet .sheet-body')?.innerText || document.body.innerText)
    const toasts = (page) => page.evaluate(() => document.querySelector('#toasts')?.innerText || '')
    write('a.txt', 'one\nTWO\nthree\nstashed one\n')
    g('stash', 'push', '-q', '-m', 'first stash')
    const s1 = g('rev-parse', 'stash@{0}')
    const sp = await openPage({ doc: JSON.stringify({ repo: REPO }), width: 1300 })
    await until(() => sp.page.$('#tabs .tab'), 'tabs')
    await sp.page.evaluate(() => [...document.querySelectorAll('#tabs .tab')].find((t) => t.textContent.startsWith('Stash')).click())
    await until(() => sp.page.evaluate(() => { const r = [...document.querySelectorAll('#main .item')].find((x) => x.title.includes('first stash')); r?.click(); return !!r }), 'stash row')
    await until(() => sp.page.$('.diff-pane .detach-btn'), 'Detach on the stash diff')
    const n0 = opens().length
    await sp.page.click('.diff-pane .detach-btn').catch(() => {})
    await until(() => opens().length === n0 + 1, 'stash detach')
    const st = lastTab()
    ok(st?.sheet?.kind === 'stash' && st.sheet.hash === s1 && st.name.startsWith(`Stash ${s1.slice(0, 7)} `), 'Detach on a stash sends it by its full commit, named Stash <7>', JSON.stringify(st?.sheet) + ' ' + st?.name)
    ok(sp.calls.filter((c) => c.n === 'git:stashShow').every((c) => c.input.args.hash === s1), 'the stash pane reads the stash by its commit too', JSON.stringify(sp.calls.filter((c) => c.n === 'git:stashShow').map((c) => c.input.args)))
    await sp.page.close()

    // a newer stash: the tab still shows its own one, previews by hash, Apply applies it and says Applied (R14-S1)
    write('a.txt', 'one\nTWO\nthree\nstashed two\n')
    g('stash', 'push', '-q', '-m', 'second stash')
    const stTab = await openPage({ doc: tabDoc({ kind: 'stash', hash: s1 }) })
    await until(() => body(stTab.page).then((t) => t.includes('stashed one')), 'stash tab', 6000)
    const shown = await body(stTab.page)
    ok(shown.includes('stashed one') && !shown.includes('stashed two'), 'a stash tab shows its own stash after a newer one (R14-S1)', shown.slice(0, 160))
    const showCall = stTab.calls.find((c) => c.n === 'git:stashShow')
    ok(showCall?.input?.args?.hash === s1 && showCall.input.args.ref == null, 'the stash tab reads its stash by hash', JSON.stringify(showCall?.input))
    await until(() => stTab.page.$('.sheet .sheet-head [title="Apply"]'), 'Apply in the stash tab', 4000)
    await stTab.page.click('.sheet .sheet-head [title="Apply"]').catch(() => {})
    await until(() => stTab.calls.some((c) => c.n === 'git:stashApply'), 'apply')
    await until(() => toasts(stTab.page).then((t) => t.includes('Applied')), 'Applied toast', 4000)
    const ap = stTab.calls.find((c) => c.n === 'git:stashApply')
    ok(ap?.input?.args?.hash === s1 && readFileSync(path.join(repo, 'a.txt'), 'utf8').includes('stashed one'), 'Apply in the stash tab applies that stash (R14-S1)', JSON.stringify(ap?.input))
    await until(() => stTab.page.$('.sheet .sheet-head .stash-applied'), 'marked Applied', 4000)
    const after = await stTab.page.evaluate(() => ({ text: document.querySelector('.sheet')?.innerText || '', applied: !!document.querySelector('.sheet .sheet-head .stash-applied'), apply: !!document.querySelector('.sheet .sheet-head [title="Apply"]') }))
    ok(after.applied && !after.apply && after.text.includes('stashed one'), 'the stash tab stays on its stash and says Applied (R14-S1)', JSON.stringify(after).slice(0, 200))
    await stTab.page.screenshot({ path: path.join(SHOTS, 'stash-tab.png') })
    await stTab.page.close()
    g('checkout', '--', 'a.txt')

    // a dropped stash: not loaded, no Apply (R10-S3)
    const posS1 = g('stash', 'list', '--format=%gd %H').split('\n').find((l) => l.endsWith(s1)).split(' ')[0]
    g('stash', 'drop', '-q', posS1)
    const dropped = await openPage({ doc: tabDoc({ kind: 'stash', hash: s1 }) })
    const dText = await until(() => body(dropped.page).then((t) => t.includes('could not be loaded') && t), 'dropped stash', 6000).catch(() => body(dropped.page))
    ok(dText.includes('This stash could not be loaded') && !(await dropped.page.$('.sheet [title="Apply"]')) && !dropped.calls.some((c) => c.n === 'git:stashApply'), 'a dropped stash tab says it could not be loaded and offers no Apply (R10-S3)', dText.slice(0, 160))
    await dropped.page.close()
    g('stash', 'clear')
  }

  // ---------- 4.1: pipelines, bound to their forge project ----------
  {
    const PROJ = { provider: 'gitlab', host: 'gitlab.example', path: 'g/p' }
    const web = 'https://gitlab.example/g/p/-/pipelines'
    const run = (id, extra = {}) => ({ id, name: `#${id}`, title: '', state: 'failed', branch: 'main', sha: HEAD, event: 'push', by: 'me', at: Date.now() / 1000 - 60, duration: 30, url: `${web}/${id}`, ...extra })
    const pipeStubs = {
      'git:pipelines': (input) => ({ kind: 'gitlab', host: 'gitlab.example', branch: input.args?.all ? null : input.args?.branch || 'main', web, project: PROJ, items: [run(7)] }),
      'git:pipelineJobs': () => [{ id: 9, name: 'build', stage: 'test', state: 'failed', duration: 12, url: `${web}/7/build` }, { id: 10, name: 'lint', stage: 'test', state: 'passed', duration: 3, url: `${web}/7/lint` }],
      'git:jobLog': (input) => ({ log: `log of job ${input.args.id}\nerror: boom\n`, truncated: false }),
      'git:pipeline': (input) => {
        if (String(input.args.id) === '8') return { kind: 'gitlab', host: 'gitlab.example', web, project: PROJ, item: run(8, { state: 'passed' }) }
        throw new Error('not found')
      }
    }
    const body = (page) => page.evaluate(() => document.querySelector('.sheet .sheet-body')?.innerText || document.body.innerText)
    const clickIn = (page, sel, label) => page.evaluate((sel, label) => { const b = [...document.querySelectorAll(sel)].find((x) => x.textContent.trim().startsWith(label)); b?.click(); return !!b }, sel, label)
    const PIPE_OPS = ['git:pipelines', 'git:pipelineJobs', 'git:jobLog', 'git:pipelineAct', 'git:pipeline']

    // R11-S1: Detach from the full tab
    const full = await openPage({ doc: JSON.stringify({ repo: REPO }), width: 1300, stubs: pipeStubs })
    await until(() => clickIn(full.page, '#tabs .tab', 'Pipelines'), 'Pipelines tab')
    await until(() => full.page.$('#main .pipe-row'), 'pipelines tab rows')
    await full.page.click('#main .pipe-row')
    await until(() => body(full.page).then((t) => t.includes('build') && t.includes('lint')), 'run open')
    // round 9f: a run opened from the tab is the sheet (the list is the tab's own): Detach sends that run
    ok(await visible(full.page, '.sheet .detach-btn'), 'a run of branch main shows Detach in the full tab (R11)')
    const d0 = full.calls.filter((c) => c.n === 'tab.detach').length
    await full.page.click('.sheet .detach-btn').catch(() => {})
    await until(() => full.calls.filter((c) => c.n === 'tab.detach').length > d0, 'detach sent', 4000)
    await until(async () => !(await full.page.$('.sheet')), 'the sheet closes', 4000)
    const sentL = full.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(sentL?.label === 'Pipelines main' && sentL.sheet.kind === 'pipelines' && sentL.sheet.branch === 'main' && sentL.sheet.pipelineId == 7 && sentL.sheet.project?.path === 'g/p' && !(await full.page.$('.sheet')) && !!(await full.page.$('#main .pipe-row')), 'Detach sends "Pipelines main" and the sheet closes, leaving the Pipelines tab (R11-S1)', JSON.stringify(sentL))

    // R15-S1: Detach while a job's log is open
    await full.page.click('#main .pipe-row')
    await until(() => body(full.page).then((t) => t.includes('build')), 'run open again')
    await until(() => clickIn(full.page, '.sheet .pipe-job', 'build'), 'job build')
    await until(() => body(full.page).then((t) => t.includes('log of job 9')), 'log open')
    await clickIn(full.page, '.sheet .detach-btn', '')
    await until(() => full.calls.filter((c) => c.n === 'tab.detach').length > d0 + 1, 'detach of the log sent', 4000)
    const sentJ = full.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(sentJ?.sheet?.pipelineId == 7 && sentJ.sheet.jobId == 9 && sentJ.label === 'Pipelines main' && sentJ.sheet.project?.path === 'g/p', 'Detach on a job log sends its run and job (R15-S1)', JSON.stringify(sentJ))
    await full.page.close()

    // a tab booted from that description shows the job's log, with Back to its run; every read names the project
    const jt = await openPage({ doc: tabDoc({ kind: 'pipelines', branch: 'main', pipelineId: 7, jobId: 9, project: PROJ }), stubs: pipeStubs })
    await until(() => body(jt.page).then((t) => t.includes('log of job 9')), 'tab log', 6000)
    const jtText = await body(jt.page)
    const backOk = await clickIn(jt.page, '.sheet .crumb', 'Pipeline #7') // round 9i: the crumb names the run in words
    await until(() => body(jt.page).then((t) => t.includes('lint')), 'back to run', 4000)
    ok(jtText.includes('log of job 9') && backOk && (await body(jt.page)).includes('lint'), 'a tab from a job log shows that log, and Back opens its run (R15-S1)', jtText.slice(0, 160))
    const pipeCalls = jt.calls.filter((c) => PIPE_OPS.includes(c.n))
    ok(pipeCalls.length && pipeCalls.every((c) => c.input.args.project?.path === 'g/p' && c.input.args.project?.host === 'gitlab.example'), 'every pipeline read of the tab names its own project (R15)', JSON.stringify(pipeCalls.map((c) => [c.n, c.input.args.project])))
    ok(!(await jt.page.$('#tabs .tab.active')) || !(await visible(jt.page, '#tabs')), 'the pipelines tab has no Git Control tabs (R12)')
    await jt.page.close()

    // a long log opens at its first error line: the way back stays on screen, above the error bar, and takes a real click
    const longLog = Array.from({ length: 600 }, (_, i) => (i === 412 ? 'error: database locked' : `line ${i + 1}`)).join('\n')
    const lt = await openPage({ doc: tabDoc({ kind: 'pipelines', branch: 'main', pipelineId: 7, jobId: 9, project: PROJ }), stubs: { ...pipeStubs, 'git:jobLog': () => ({ log: longLog, truncated: false }) } })
    await until(() => body(lt.page).then((t) => t.includes('database locked')), 'long log', 6000)
    await sleep(400)
    const crumbAt = await lt.page.evaluate(() => {
      const c = [...document.querySelectorAll('.sheet .crumb')].find((x) => x.textContent.trim() === 'Pipeline #7')
      const r = c?.getBoundingClientRect()
      const at = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return { scrolled: document.querySelector('.sheet .sheet-body').scrollTop, x: r && r.left + r.width / 2, y: r && r.top + r.height / 2, onTop: !!at && c.contains(at) }
    })
    if (crumbAt.onTop) await lt.page.mouse.click(crumbAt.x, crumbAt.y)
    await until(() => body(lt.page).then((t) => t.includes('lint')), 'back to run by click', 4000)
    ok(crumbAt.scrolled > 0 && crumbAt.onTop && (await body(lt.page)).includes('lint'), 'a long log scrolled to its first error keeps its crumbs visible and clickable: Back to the run works', JSON.stringify(crumbAt))
    await lt.page.close()

    // a run that has left the recent list still shows; an unknown run is not loaded
    const old = await openPage({ doc: tabDoc({ kind: 'pipelines', branch: 'main', pipelineId: 8, project: PROJ }), stubs: pipeStubs })
    await until(() => body(old.page).then((t) => t.includes('#8') && t.includes('lint')), 'old run', 6000)
    ok((await body(old.page)).includes('#8') && old.calls.some((c) => c.n === 'git:pipeline'), 'a tab from a run that left the recent list still shows it', (await body(old.page)).slice(0, 160))
    await old.page.close()
    const gone = await openPage({ doc: tabDoc({ kind: 'pipelines', branch: 'main', pipelineId: 99, project: PROJ }), stubs: pipeStubs })
    await until(() => body(gone.page).then((t) => t.includes('could not be loaded')), 'unknown run', 6000)
    ok((await body(gone.page)).includes('This pipeline could not be loaded') && !(await gone.page.$('.sheet .detach-btn')), 'a tab from an unknown run says "This pipeline could not be loaded"', (await body(gone.page)).slice(0, 160))
    await gone.page.close()

    // R15-S2 in the tab: Retry against a moved remote is refused with the message
    const moved = await openPage({ doc: tabDoc({ kind: 'pipelines', branch: 'main', pipelineId: 7, project: PROJ }), stubs: { ...pipeStubs, 'git:pipelineAct': () => { throw new Error('The original project cannot be reached') } } })
    await until(() => body(moved.page).then((t) => t.includes('lint')), 'moved run', 6000)
    await clickIn(moved.page, '.sheet .history-bar button', 'Retry all')
    await until(() => moved.page.evaluate(() => document.querySelector('#toasts')?.innerText || '').then((t) => t.includes('The original project cannot be reached')), 'refused toast', 4000)
    ok((await moved.page.evaluate(() => document.querySelector('#toasts')?.innerText || '')).includes('The original project cannot be reached'), 'Retry in a tab whose remote moved says the original project cannot be reached (R15-S2)')
    // the worker's refusal is shown in the panel's language
    const ES = JSON.parse(readFileSync(path.join(PLUGIN, 'panel', 'locales', 'es.json'), 'utf8'))
    await moved.page.evaluate(() => localStorage.setItem('gitx.lang', 'es'))
    await moved.page.close()
    const movedEs = await openPage({ doc: tabDoc({ kind: 'pipelines', branch: 'main', pipelineId: 7, project: PROJ }), stubs: { ...pipeStubs, 'git:pipelineAct': () => { throw new Error('The original project cannot be reached') } } })
    await until(() => body(movedEs.page).then((t) => t.includes('lint')), 'moved run in Spanish', 6000)
    await clickIn(movedEs.page, '.sheet .history-bar button', ES['Retry all'] || 'Retry all')
    const esToast = () => movedEs.page.evaluate(() => document.querySelector('#toasts')?.innerText || '')
    await until(() => esToast().then((t) => t.includes(ES['The original project cannot be reached'])), 'refused toast in Spanish', 4000)
    ok((await esToast()).includes(ES['The original project cannot be reached']), 'the refusal is shown in the panel language', (await esToast()).slice(0, 120))
    await movedEs.page.evaluate(() => localStorage.removeItem('gitx.lang'))
    await movedEs.page.close()

    // the tab's run deleted after the list was read: not loaded
    const deleted = await openPage({ doc: tabDoc({ kind: 'pipelines', branch: 'main', pipelineId: 7, project: PROJ }), stubs: { ...pipeStubs, 'git:pipelineJobs': () => { throw new Error('not found') } } })
    await until(() => body(deleted.page).then((t) => t.includes('could not be loaded')), 'deleted run', 6000)
    ok((await body(deleted.page)).includes('This pipeline could not be loaded'), 'a tab whose run was deleted after the list was read says it could not be loaded')
    await deleted.page.close()

    // in the full tab: Detach while loading, a branchless run, a refreshed project, a Detach answered late
    let projNow = PROJ
    let holdList = 0
    let holdFirst = 0 // only the next list read waits
    const fullStubs = {
      ...pipeStubs,
      'git:pipelines': async (input) => {
        if (holdList && !input.args?.all) await sleep(holdList)
        if (holdFirst && !input.args?.all) await sleep(holdFirst, (holdFirst = 0))
        return { ...pipeStubs['git:pipelines'](input), project: input?.args?.project || projNow, items: [run(7), run(11, { branch: '', sha: 'abcdef1234567' })] }
      }
    }
    const f2 = await openPage({ doc: JSON.stringify({ repo: REPO }), width: 1300, stubs: fullStubs })
    await until(() => clickIn(f2.page, '#tabs .tab', 'Pipelines'), 'Pipelines tab 2')
    await until(() => f2.page.$$eval('#main .pipe-row', (r) => r.length === 2), 'two rows')
    // a branchless run: the tab gets its commit, and a tab from it loads
    await f2.page.evaluate(() => document.querySelectorAll('#main .pipe-row')[1].click())
    // round 9g: the run's number is in the sheet's title only
    await until(() => f2.page.evaluate(() => document.querySelector('.sheet')?.innerText || '').then((t) => t.includes('#11') && t.includes('lint')), 'branchless run')
    const dn = () => f2.calls.filter((c) => c.n === 'tab.detach').length
    let n0 = dn()
    await f2.page.click('.sheet .detach-btn')
    await until(() => dn() > n0, 'branchless detach', 4000)
    const sentB = f2.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    const bt = await openPage({ doc: tabDoc(sentB?.sheet || {}), stubs: fullStubs })
    await until(() => body(bt.page).then((t) => t.includes('#11')), 'branchless tab', 6000)
    ok(sentB?.sheet?.sha === 'abcdef1234567' && sentB.sheet.pipelineId == 11 && (await body(bt.page)).includes('#11'), 'Detach on a branchless run sends its commit, and the tab opens on it', JSON.stringify(sentB?.sheet))
    await bt.page.close()
    // the list refreshed against another project: Detach sends the project of the view on screen
    await until(() => clickIn(f2.page, '#tabs .tab', 'Pipelines'), 'Pipelines tab 3')
    await until(() => f2.page.$('#main .pipe-row'), 'rows again')
    await f2.page.click('#main .pipe-row')
    await until(() => body(f2.page).then((t) => t.includes('lint')), 'run 7')
    projNow = { provider: 'github', host: 'github.example', path: 'o/r' }
    await f2.page.$eval('#toolbar [data-op="refresh"]', (b) => b.click()) // round 9f: no list behind the run; Refresh reads it again
    await until(() => body(f2.page).then((t) => t.includes('lint')), 'run 7 of project B')
    n0 = dn()
    await f2.page.click('.sheet .detach-btn')
    await until(() => dn() > n0, 'refreshed detach', 4000)
    const sentP = f2.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(sentP?.sheet?.project?.path === 'o/r' && sentP.sheet.pipelineId == 7, 'after a refresh against another project, Detach sends the project of the view on screen', JSON.stringify(sentP?.sheet))
    projNow = PROJ
    // round 9f: Refresh re-read the tab's list too; read it again from the project put back
    await f2.page.evaluate(() => document.querySelector('.sheet .sheet-close')?.click())
    await f2.page.$eval('#toolbar [data-op="refresh"]', (b) => b.click())
    await sleep(1500)
    // a Detach answered late does not close the run opened meanwhile
    await until(() => clickIn(f2.page, '#tabs .tab', 'Pipelines'), 'Pipelines tab 4')
    await until(() => f2.page.$('#main .pipe-row'), 'rows 4')
    await f2.page.click('#main .pipe-row')
    await until(() => body(f2.page).then((t) => t.includes('lint')), 'run 7 again')
    // round 9f: the run is the sheet; a job's log opened meanwhile is the view the late answer must leave alone
    f2.slow.set('tab.detach', 1500)
    await f2.page.click('.sheet .detach-btn')
    await sleep(100)
    await clickIn(f2.page, '.sheet .pipe-job', 'build')
    await sleep(2200)
    f2.slow.delete('tab.detach')
    ok(!!(await f2.page.$('.sheet')) && (await body(f2.page)).includes('log of job 9'), 'a Detach answered late leaves the log opened meanwhile on screen')
    await f2.page.evaluate(() => document.querySelector('.sheet .sheet-close')?.click())
    // Detach while the list is still loading: the tab is opened all the same
    holdList = 1500
    await until(() => clickIn(f2.page, '#tabs .tab', 'Pipelines'), 'Pipelines tab 5')
    await until(() => f2.page.$('#main .pipe-row'), 'rows 5', 6000)
    await f2.page.click('#main .pipe-row')
    await until(() => body(f2.page).then((t) => t.includes('lint')), 'run 7 once more')
    await sleep(100)
    n0 = dn()
    await f2.page.click('.sheet .detach-btn')
    await until(() => dn() > n0, 'detach while loading', 6000)
    const sentW = f2.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(dn() > n0 && sentW?.sheet?.project?.path === 'g/p' && sentW.sheet.branch === 'main', 'Detach while the pipelines are still loading opens the tab all the same', JSON.stringify(sentW?.sheet))
    holdList = 0
    // Detach while a run opened from the list is still loading: the tab is that run, not the list
    await until(() => f2.page.evaluate(() => (document.querySelector('.sheet .sheet-close')?.click(), !document.querySelector('.sheet'))), 'sheet closed')
    await until(() => f2.page.$('#main .pipe-row'), 'rows 6', 6000)
    holdFirst = 1500
    await f2.page.click('#main .pipe-row')
    await until(() => f2.page.$('.sheet .detach-btn'), 'Detach on a loading run')
    n0 = dn()
    await f2.page.click('.sheet .detach-btn')
    await until(() => dn() > n0, 'detach a loading run', 6000)
    const sentRun = f2.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(dn() > n0 && sentRun?.sheet?.pipelineId === 7, 'Detach while a run is still loading opens that run', JSON.stringify(sentRun?.sheet))
    // a row shown before the remote moved: Detach keeps that row's project, not the one now
    await until(() => f2.page.evaluate(() => (document.querySelector('.sheet .sheet-close')?.click(), !document.querySelector('.sheet'))), 'sheet closed 1')
    await until(() => f2.page.$('#main .pipe-row'), 'rows 6b', 6000)
    holdFirst = 1500
    await f2.page.click('#main .pipe-row')
    // the remote moves once the row is pressed: a list poll in between would draw rows of the moved project
    projNow = { provider: 'gitlab', host: 'gitlab.example', path: 'g/moved' }
    await until(() => f2.page.$('.sheet .detach-btn'), 'Detach on a row from before the move')
    n0 = dn()
    await f2.page.click('.sheet .detach-btn')
    await until(() => dn() > n0, 'detach a row from before the move', 6000)
    const sentMv = f2.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(sentMv?.sheet?.project?.path === 'g/p', 'Detach on a run still loading keeps the project its row came from', JSON.stringify(sentMv?.sheet?.project))
    // the same, with the run's own answer in before Detach (as on a slow machine): the panel asked for the
    // row's project, and the worker answers for the project it is asked about
    await until(() => f2.page.evaluate(() => (document.querySelector('.sheet .sheet-close')?.click(), !document.querySelector('.sheet'))), 'sheet closed 1b')
    projNow = PROJ
    await until(() => f2.page.$('#main .pipe-row'), 'rows 6c', 6000)
    const listReads = () => f2.calls.filter((c) => c.n === 'git:pipelines' && c.done).length
    const readsBefore = listReads()
    // the remote moves before the press, so no read the row starts can come from before the move
    projNow = { provider: 'gitlab', host: 'gitlab.example', path: 'g/moved' }
    await f2.page.click('#main .pipe-row')
    await until(() => listReads() > readsBefore && body(f2.page).then((t) => t.includes('lint')), 'run drawn from its own answer')
    n0 = dn()
    await f2.page.click('.sheet .detach-btn')
    await until(() => dn() > n0, 'detach a drawn row from before the move', 6000)
    const sentMv2 = f2.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(sentMv2?.sheet?.project?.path === 'g/p', 'Detach on a run drawn after the remote moved keeps the project its row came from', JSON.stringify(sentMv2?.sheet?.project))
    projNow = PROJ
    await sleep(1600)
    // a branchless run detached while loading keeps its own commit
    await until(() => f2.page.evaluate(() => (document.querySelector('.sheet .sheet-close')?.click(), !document.querySelector('.sheet'))), 'sheet closed 2')
    await until(() => f2.page.$$eval('#main .pipe-row', (r) => r.length === 2), 'rows 7', 6000)
    holdFirst = 1500
    await f2.page.evaluate(() => document.querySelectorAll('#main .pipe-row')[1].click())
    await until(() => f2.page.$('.sheet .detach-btn'), 'Detach on a loading branchless run')
    n0 = dn()
    await f2.page.click('.sheet .detach-btn')
    await until(() => dn() > n0, 'detach a loading branchless run', 6000)
    const sentBl = f2.calls.filter((c) => c.n === 'tab.detach').at(-1)?.input
    ok(dn() > n0 && sentBl?.sheet?.pipelineId === 11 && sentBl.sheet.sha === 'abcdef1234567', 'a branchless run detached while loading keeps its own commit', JSON.stringify(sentBl?.sheet))
    await f2.page.close()

    // a commit-only description is titled by the short hash
    const bySha = await openPage({ doc: tabDoc({ kind: 'pipelines', sha: HEAD, project: PROJ }), stubs: pipeStubs })
    await until(() => bySha.page.$('.sheet .pipe-row'), 'sha list', 6000)
    const shaTitle = await bySha.page.evaluate(() => document.querySelector('.sheet .sheet-title')?.textContent || '')
    ok(shaTitle.includes(HEAD.slice(0, 7)) && !shaTitle.includes('main'), 'a tab from a commit-only description is titled with the short hash', shaTitle)
    await bySha.page.screenshot({ path: path.join(SHOTS, 'pipelines-tab.png') })
    await bySha.page.close()
  }
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
} finally {
  await browser?.close()
  forge.close()
  rmSync(root, { recursive: true, force: true })
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)

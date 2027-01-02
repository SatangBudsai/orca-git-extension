// Right-sidebar check: panel/sidebar.html (the narrow Git Control panel) at sidebar width, wired to the
// real worker on a throwaway repository that Orca reports as the focused workspace.
//   node sidebar.mjs <plugin folder> <screenshot folder>
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const PLUGIN = process.argv[2]
const SHOTS = process.argv[3]
mkdirSync(SHOTS, { recursive: true })
// Chrome where each OS puts it (or CHROME=/path/to/chrome)
const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'

const root = mkdtempSync(path.join(tmpdir(), 'gitx-side-'))
process.env.GIT_CONFIG_GLOBAL = path.join(root, 'global.gitconfig') // never the person's real config
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Side Tester\n\temail = side@e2e.test\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_CONTROL_ORCA_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca (paired servers)
process.env.GIT_CONTROL_GH_BIN = path.join(root, 'no-gh')
process.env.GIT_CONTROL_GLAB_BIN = path.join(root, 'no-glab')
// Hide gh/glab: the test must never reach the person's real GitHub/GitLab accounts.
process.env.PATH = pathWithoutForgeClis()
process.env.GITX_NO_BROWSER = '1'
let browser = null
const results = []
try {
  const origin = path.join(root, 'origin.git')
  const repo = path.join(root, 'app')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim()
  for (let i = 1; i <= 4; i++) {
    writeFileSync(path.join(repo, `f${i}.txt`), `${i}\n`)
    g('add', '.')
    g('commit', '-qm', `Commit number ${i}`)
  }
  g('remote', 'add', 'origin', origin)
  g('push', '-qu', 'origin', 'main')
  for (let i = 0; i < 18; i++) {
    writeFileSync(path.join(repo, 'f5.txt'), `${i}\n`)
    g('add', '.')
    g('commit', '-qm', `Not pushed yet ${i}`)
  }
  writeFileSync(path.join(repo, 'f1.txt'), 'changed\n')
  const repo2 = path.join(root, 'other')
  execFileSync('git', ['init', '-q', '-b', 'main', repo2])
  writeFileSync(path.join(repo2, 'o.txt'), 'o\n')
  execFileSync('git', ['add', '.'], { cwd: repo2 })
  execFileSync('git', ['commit', '-qm', 'Other project'], { cwd: repo2 })
  execFileSync('git', ['remote', 'add', 'origin', origin], { cwd: repo2 }) // round 9t, part 5, A: MR / PR needs a remote
  let focusedRepo = repo
  const task = path.join(root, '.task')
  const anchor = path.join(task, 'api')
  const companion = path.join(task, 'web')
  process.env.FAKE_ORCA_TASK = JSON.stringify({
    path: anchor, taskFolderRoot: task, taskFolderMembers: [
      { kind: 'git', checkoutPath: anchor, sourcePath: repo },
      { kind: 'git', checkoutPath: companion, sourcePath: repo2 },
      { kind: 'folder', checkoutPath: path.join(task, 'docs') },
      { kind: 'git', checkoutPath: repo2 }
    ]
  })
  let openWorkspace = null
  let slowStatus = 0
  // Hold Git or repository requests so the test can release the answers in a set order.
  const hold = {} // op → { repo, wait }
  const heldState = {} // op → 'asked' | 'answered'
  const gateId = {} // op → the newest gate: a held answer from an older gate must not report into a newer one
  const gate = (op, forRepo, matches = () => true) => {
    let open
    const let_ = () => {
      if (hold[op]?.open === let_) hold[op] = null
      open()
    }
    hold[op] = { repo: forRepo, matches, wait: new Promise((r) => (open = r)), open: let_ }
    heldState[op] = null
    gateId[op] = (gateId[op] || 0) + 1
    return let_
  }
  let slowReviews = 0
  let rewrite = null // { from, to }: requests naming the locator `from` run on the local repository `to`, except the ones recorded as sent
  const RAW = new Set(['reviews.detail', 'reviews.act', 'reviews.queue'])

  const { default: activateRaw, signTab } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
  const activate = (o) => activateRaw(frozenOrca(o))
  const handlers = {}
  handlers['test.sign'] = async (d) => ({ ...d, sig: await signTab(d) }) // the tab file as the worker writes it: signed
  activate({
    api: { major: 1, minor: 3 },
    log() {},
    panels: { handle: (n, f) => (handlers[n] = f), post() {} },
    commands: { register: () => ({}) },
    events: { on: () => ({}) },
    host: {
      has: (m) => ['settings.get', 'workspace.list', 'workspace.readContext'].includes(m) || (m === 'workspace.open' && !!openWorkspace),
      call: async (m, input) => {
        if (m === 'workspace.open') return openWorkspace(input.workspaceId)
        if (m === 'workspace.list') return { workspaces: [{ id: 'a', name: 'main', branch: 'main', path: repo }, { id: 'b', name: 'other', branch: 'main', path: repo2 }] }
        if (m === 'workspace.readContext') return { displayName: focusedRepo === repo ? 'main' : 'other', branch: 'main', terminals: [] }
        return { settings: {} }
      }
    }
  })

  browser = await puppeteer.launch({ executablePath: CHROME, headless: true })
  const page = await browser.newPage()
  await page.setViewport({ width: 340, height: 820 })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  // Review & MR without any real account: a made-up list with long titles and paths
  const now = Date.now() / 1000
  const fakeReviews = {
    items: [
      { provider: 'gitlab', host: 'gitlab.example.test', url: 'https://gitlab.example.test/a/b/-/merge_requests/240', number: 240, projectId: 1, title: 'feat(approval): server decisionLevel + apv levels from all primary roles (TASK-128)', repo: 'eec/eec-custom/phase2/develop/web/ecustom-web', author: 'dev', source: 'task/TASK-128-apv-decision-level-remaining-modules', target: 'dev', updated: now, roles: ['assigned'], ci: 'passed' },
      { provider: 'github', host: 'github.com', url: 'https://github.com/o/r/pull/1', number: 1, title: 'feature : update hero ui and fix redux', repo: 'o/r', author: 'top', updated: now, roles: ['review'] }
    ],
    providers: [],
    errors: [],
    repoPath: null,
    repoHost: null
  }
  // Git requests still on their way, and when one last started or ended (see quiet())
  let gitInFlight = 0
  let gitActivity = 0
  await page.exposeFunction('__orcaRequest', async (name, input) => {
    // A request held under a test double must never reach the real worker during cleanup.
    const handler = handlers[name]
    if (name === 'git') gitInFlight++, (gitActivity = Date.now())
    // SB_SLOW="reviews.moreMerged=1500,git:status=800": slows the named replies, to find what a slow runner reorders
    { const slow = Object.fromEntries((process.env.SB_SLOW || '').split(',').filter(Boolean).map((x) => x.split('='))); const n = name === 'git' ? 'git:' + input?.op : name; if (slow[n] || slow['*']) await new Promise((res) => setTimeout(res, +(slow[n] || slow['*']))) }
    try {
      if (name === 'reviews.list') return (slowReviews && (await new Promise((res) => setTimeout(res, slowReviews))), { out: fakeReviews })
      if (slowStatus && name === 'git' && input?.op === 'status') await new Promise((res) => setTimeout(res, slowStatus))
      const key = name === 'git' ? input.op : name
      const target = name === 'git' ? input.repo ?? input.args?.path : name === 'repo.resolve' ? input.focusOnly : input?.path
      const held = hold[key] && hold[key].repo === target && hold[key].matches(input) ? key : null
      const heldGate = held && gateId[held]
      const heldBy = held && hold[held].open
      if (held) {
        heldState[held] = 'asked'
        await hold[held].wait
      }
      if (rewrite && !RAW.has(name)) input = Object.fromEntries(Object.entries(input || {}).map(([k, v]) => [k, v === rewrite.from ? rewrite.to : v]))
      const out = await handler(input)
      if (held) heldBy.answered = true // this gate's own answer, also when a newer gate holds the op
      if (held && gateId[held] === heldGate) heldState[held] = 'answered'
      return { out }
    } catch (e) {
      return { error: e.message }
    } finally {
      if (name === 'git') gitInFlight--, (gitActivity = Date.now())
    }
  })
  await page.evaluateOnNewDocument((repo) => {
    document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('dark'))
    // A remembered Reviews tab would mask a dropped ui.pending request on the next startup.
    if (location.pathname === '/graph.html') localStorage.clear()
    window.orca = Object.freeze({
      api: { major: 1, minor: 3 },
      locale: 'en',
      document: location.pathname === '/graph.html' ? { get: async () => ({ content: { text: JSON.stringify(location.search === '?unbound' ? {} : (await window.__orcaRequest('test.sign', { repo })).out) } }) } : undefined,
      plugin: {
        on: (name, fn) => {
          if (name === 'reviews.changed') window.reviewsChanged = fn
        },
        request: async (name, input) => {
          if (name === 'reviews.list') (window.reviewReads ||= []).push(input.repo)
          if (name === 'git' && input.op === 'status') (window.statusReads ||= []).push(input.repo)
          const reply = window.__orcaRequest(name, input ?? null)
          if (name === 'git') window.scopeReads?.push(reply)
          const r = await reply
          if (r.error) throw new Error(r.error)
          return r.out
        }
      },
      host: { has: () => false, call: async () => ({}) },
      on: (name, fn) => {
        if (name === 'workspace.changed') window.workspaceChanged = fn
        return { dispose() {} }
      }
    })
  }, repo)
  const html = readFileSync(path.join(PLUGIN, 'panel/sidebar.html'), 'utf8')
  const graph = readFileSync(path.join(PLUGIN, 'panel/graph.html'), 'utf8')
  await page.setRequestInterception(true)
  page.on('request', (req) => {
    const { hostname, pathname } = new URL(req.url())
    if (hostname === 'tab.gitx.test' && pathname === '/graph.html') return req.respond({ status: 200, contentType: 'text/html', body: graph })
    return hostname === 'gitx.test' ? req.respond({ status: 200, contentType: 'text/html', body: html }) : req.respond({ status: 404, body: '' })
  })
  await page.goto('http://gitx.test/sidebar.html', { waitUntil: 'domcontentloaded' })

  const until = async (fn, label, ms = 10000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      try {
        if (await fn()) return
      } catch {}
      await new Promise((r) => setTimeout(r, 150))
    }
    throw new Error('timed out: ' + label)
  }
  // No Git request on its way for a while: what the last step started (a pick's refresh) has finished
  // The panel redraws the Changes view on its own polls: a handle found a moment earlier may be gone, and
  // keys typed into it or a click at its place are lost. Act on the element that is on the page now.
  const writeMessage = (text) => until(() => page.evaluate((text) => {
    const ta = document.querySelector('.commit-box textarea')
    if (!ta) return false
    ta.focus()
    ta.value = text
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  }, text), 'commit message written')
  const clickNow = (selector) => until(() => page.evaluate((s) => {
    const b = document.querySelector(s)
    return b && !b.disabled ? (b.click(), true) : false
  }, selector), selector)
  const quiet = (ms = 800) => until(() => !gitInFlight && Date.now() - gitActivity >= ms, 'the panel settles', 20000)
  const step = async (name, fn) => {
    try {
      await fn()
      results.push([true, name])
      console.log('PASS ', name)
    } catch (e) {
      results.push([false, name])
      console.log('FAIL ', name, '\n     ', e.message)
      // the next steps get the fixture as it was: no answer held back, the first project in focus
      for (const op of Object.keys(hold)) hold[op]?.open()
      focusedRepo = repo
      await page.screenshot({ path: path.join(SHOTS, 'side-FAIL.png') }).catch(() => {})
    }
  }

  await step('follows the focused project and shows its changes', async () => {
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'repo name app')
    await until(() => page.$$eval('#main .item', (r) => r.some((x) => x.textContent.includes('f1.txt'))), 'changed file listed')
  })
  const taskResolve = async () => ({ focused: anchor, workspaces: [{ kind: 'worktree', path: anchor }] })
  const taskCleanup = async (resolve) => {
    handlers['repo.resolve'] = resolve
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('gitx.allChanges')) localStorage.removeItem(k); window.workspaceChanged() })
    await until(() => page.evaluate(() => document.querySelector('#repoName').textContent === 'app' && document.querySelector('.commit-box textarea') !== null), 'back to app')
  }
  await step('This repository: a task worktree opens at once as before, the task lookup runs afterwards', async () => {
    const resolve = handlers['repo.resolve']
    g('worktree', 'add', '-qb', 'api-task', anchor)
    execFileSync('git', ['worktree', 'add', '-qb', 'web-task', companion], { cwd: repo2 })
    writeFileSync(path.join(anchor, 'shared.txt'), 'from api\n')
    writeFileSync(path.join(companion, 'shared.txt'), 'from web\n')
    execFileSync('git', ['add', 'shared.txt'], { cwd: companion })
    const release = gate('repo.task', anchor)
    try {
      handlers['repo.resolve'] = taskResolve
      await page.evaluate(() => { window.statusReads = []; window.workspaceChanged() })
      // The lookup is held: the focused worktree must still be shown and usable.
      await until(() => heldState['repo.task'] === 'asked', 'task lookup asked')
      await until(() => page.evaluate(() => document.querySelector('#repoName').textContent === 'api' && !!document.querySelector('.commit-box textarea')), 'api shown while the lookup is held')
      if (await page.$('#folderBar, .changes-scope, .workspace-changes')) throw new Error('task controls before the lookup answered')
      release()
      await until(() => page.$('.changes-scope'), 'All repositories offered')
      if (await page.$('#folderBar')) throw new Error('a task must not add the folder bar')
      if (await page.$eval('#repoName', (e) => e.textContent) !== 'api') throw new Error('the focused worktree changed')
      if (!(await page.$('.changes-scope button.on:first-child'))) throw new Error('This repository is not the default')
      // Only the focused worktree is read: the lookup neither reads the companions nor drops the read made ahead.
      const reads = await page.evaluate(() => window.statusReads)
      if (reads.some((r) => r !== anchor) || reads.length !== 1) throw new Error('status reads: ' + reads.join())
    } finally {
      release()
      await taskCleanup(resolve)
    }
  })
  await step('All repositories opens the right copy of a shared filename, and Follow returns to the focused worktree', async () => {
    const resolve = handlers['repo.resolve']
    try {
      handlers['repo.resolve'] = taskResolve
      await page.evaluate(() => window.workspaceChanged())
      await clickNow('.changes-scope button:last-child')
      await until(() => page.$$eval('.workspace-changes section', (rows) => rows.length === 2 &&
        rows.every((r) => r.textContent.includes('shared.txt')) && rows[0].textContent.includes('api-task') &&
        rows[1].textContent.includes('web-task') && rows[1].textContent.includes('Staged')), 'both task checkouts')
      if (await page.$('.commit-box')) throw new Error('commit visible across repositories')
      await page.screenshot({ path: path.join(SHOTS, 'side-workspace.png') })
      await clickNow('.workspace-changes section:last-child .item')
      await until(() => page.evaluate(() => document.querySelector('#repoName').textContent === 'web' &&
        document.body.innerText.includes('from web') && !document.body.innerText.includes('from api')), 'diff from web')
      await page.keyboard.press('Escape')
      await until(() => page.$('.task-pick'), 'the companion is named as shown from the task')
      if (await page.evaluate(() => localStorage.getItem('gitx.pinnedRepo')) !== null) throw new Error('opening a companion pinned it')
      // The same focus again keeps the companion.
      await page.evaluate(() => window.workspaceChanged())
      await new Promise((r) => setTimeout(r, 400))
      if (await page.$eval('#repoName', (e) => e.textContent) !== 'web') throw new Error('the same focus left the companion')
      // Another focus, then the task again: back to the worktree Orca focused.
      handlers['repo.resolve'] = resolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'app after a focus change')
      handlers['repo.resolve'] = taskResolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$eval('#repoName', (e) => e.textContent === 'api'), 'the focused worktree, not the last companion')
    } finally {
      await taskCleanup(resolve)
    }
  })
  await step('a late task lookup or companion status cannot reach the next workspace', async () => {
    const resolve = handlers['repo.resolve']
    let release = () => {}
    try {
      handlers['repo.resolve'] = taskResolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$eval('#repoName', (e) => e.textContent === 'api'), 'api')
      // Refresh drops the cached lookup; hold the new one and leave the task before it answers.
      release = gate('repo.task', anchor)
      await page.keyboard.press('F5')
      await until(() => heldState['repo.task'] === 'asked', 'fresh lookup asked')
      handlers['repo.resolve'] = resolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'app')
      release()
      await until(() => heldState['repo.task'] === 'answered', 'late lookup answered')
      await new Promise((r) => setTimeout(r, 300))
      if (await page.$('.changes-scope, .workspace-changes, #folderBar')) throw new Error('late task lookup leaked')
      // A companion status still on its way when the task is left.
      handlers['repo.resolve'] = taskResolve
      await page.evaluate(() => window.workspaceChanged())
      await clickNow('.changes-scope button:last-child')
      release = gate('status', companion)
      await page.keyboard.press('F5')
      await until(() => heldState.status === 'asked' && page.$('.workspace-changes'), 'companion read held')
      handlers['repo.resolve'] = resolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'normal workspace')
      release()
      await until(() => heldState.status === 'answered' && page.$('.commit-box textarea'), 'normal Changes')
      if (await page.$('.workspace-changes, .changes-scope, #folderBar')) throw new Error('task controls leaked')
    } finally {
      release()
      await taskCleanup(resolve)
    }
  })
  await step('typing a commit message keeps focus and caret when the Changes view is redrawn', async () => {
    try {
      await until(() => page.$('.commit-box textarea'), 'the commit box')
      await page.focus('.commit-box textarea')
      await page.keyboard.type('abc')
      const before = await page.$('.commit-box textarea')
      // a redraw the person did not ask for (Refresh clicked without moving focus, as a poll would redraw)
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
      await until(() => before.evaluate((e) => !e.isConnected), 'the view redrawn')
      await page.keyboard.type('def')
      const [value, focused] = await page.$eval('.commit-box textarea', (e) => [e.value, document.activeElement === e])
      if (value !== 'abcdef' || !focused) throw new Error(`message ${JSON.stringify(value)}, focused ${focused}`)
    } finally {
      await page.evaluate(() => {
        const e = document.querySelector('.commit-box textarea')
        if (e) (e.value = ''), e.dispatchEvent(new Event('input', { bubbles: true })), e.blur()
      })
    }
  })
  await step('push count on the Push button (green arrow), toolbar fits', async () => {
    await until(() => page.$eval('#toolbar [data-op="push"] .tb-count', (c) => c.textContent.includes('18')), 'push 18')
    // found and measured in one go: the toolbar is redrawn by the panel's own polls, and a button found a moment earlier may be gone
    const fit = await page.evaluate(() => { const b = document.querySelector('#toolbar [data-op="push"]'); const r = b.getBoundingClientRect(); const c = b.querySelector('.tb-count').getBoundingClientRect(); return c.right <= r.right - 2 && b.scrollWidth <= b.clientWidth + 1 })
    if (!fit) throw new Error('the push count runs outside its button')
    // every toolbar button inside the panel, at a few sidebar widths
    for (const w of [300, 340, 353, 360, 400]) {
      await page.setViewport({ width: w, height: 820 })
      await new Promise((r) => setTimeout(r, 150))
      // every toolbar button is fully in view without scrolling (round 6, item 31: nothing hidden past the edge)
      const out = await page.$$eval('#toolbar > button', (bs) => bs.filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth - 1 || r.left < 0) }).length)
      if (out) throw new Error(`${out} toolbar button(s) cut off at ${w}px`)
      const row = await page.$eval('#toolbar', (t) => t.getBoundingClientRect().right <= innerWidth + 1)
      if (!row) throw new Error(`the toolbar row runs past the panel at ${w}px`)
    }
    await page.setViewport({ width: 340, height: 820 })
    const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
    if (over) throw new Error('the panel scrolls sideways')
  })
  await step('one button opens the full Git Control tab', async () => {
    if (!(await page.$('#toolbar [title="Open Git Control in a full tab"]'))) throw new Error('no open-in-tab button')
  })
  await page.screenshot({ path: path.join(SHOTS, 'side-panel.png') })
  await step('a section head folds its files and opens them again', async () => {
    await page.evaluate(() => [...document.querySelectorAll('.fold-head')].find((h) => h.textContent.includes('Changes')).click())
    await until(() => page.$$eval('#main .item', (r) => !r.some((x) => x.textContent.includes('f1.txt'))), 'files hidden')
    await page.evaluate(() => [...document.querySelectorAll('.fold-head')].find((h) => h.textContent.includes('Changes')).click())
    await until(() => page.$$eval('#main .item', (r) => r.some((x) => x.textContent.includes('f1.txt'))), 'files back')
  })
  await step('a wide sidebar keeps its own layout: repository, toolbar and branch on separate rows', async () => {
    await page.setViewport({ width: 935, height: 820 })
    await new Promise((r) => setTimeout(r, 300))
    const box = (sel) => page.$eval(sel, (e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width } })
    const repo = await box('#repoBtn')
    const tb = await box('#toolbar')
    const chip = await box('.branch-chip')
    const tabs = await box('#tabs')
    if (!(chip.w > 40)) throw new Error('branch chip hidden')
    // round 9v, part 6 A2: the branch row now comes before the toolbar, in the DOM and on screen (Tab walks them in that order)
    if (!(chip.top >= repo.bottom - 1 && tb.top >= chip.bottom - 1 && tabs.top >= tb.bottom - 1)) throw new Error('rows overlap: ' + JSON.stringify({ repo, tb, chip, tabs }))
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error('scrolls sideways')
    await page.screenshot({ path: path.join(SHOTS, 'side-wide.png') })
    await page.setViewport({ width: 340, height: 820 })
  })
  const switchFocus = async (to) => {
    focusedRepo = to
    await page.evaluate(() => { window.workspaceChanged() })
  }
  await step('Commit all keeps staging, validation and commit in the confirmed workspace', async () => {
    const git = handlers.git
    const calls = []
    const release = gate('stageAll', repo)
    handlers.git = async (input) => {
      if (['stageAll', 'commitCheck', 'commit'].includes(input.op)) {
        calls.push([input.op, input.repo])
        return input.op === 'commitCheck' ? { warnings: [] } : 'ok'
      }
      return git(input)
    }
    try {
      await writeMessage('Message for app')
      await clickNow('.commit-box .split .btn')
      await until(() => page.$('.dialog button[type=submit]'), 'commit confirmation')
      await switchFocus(repo2)
      await clickNow('.dialog button[type=submit]')
      await until(() => heldState.stageAll === 'asked', 'stage all held')
      await new Promise((r) => setTimeout(r, 250))
      release()
      await until(() => calls.some(([op]) => op === 'commit'), 'commit submitted')
      if (calls.map(([op]) => op).join() !== 'stageAll,commitCheck,commit' || calls.some(([, p]) => p !== repo)) {
        throw new Error(calls.map(([op, p]) => op + ':' + path.basename(p)).join(', '))
      }
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'follow focus after commit', 2000)
    } finally {
      release()
      handlers.git = git
      await switchFocus(repo)
      await until(() => page.$eval('#main .item', (el) => el.textContent.includes('f1.txt')), 'back to original changes')
    }
  })
  await step('Ctrl+Enter commits and empties the message, though its box kept the focus', async () => {
    const git = handlers.git
    let commits = 0
    handlers.git = async (input) => (input.op === 'commit' ? (commits++, 'ok') : input.op === 'commitCheck' ? { warnings: [] } : git(input))
    const refresh = () => page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
    let release
    try {
      g('add', 'f1.txt')
      await refresh()
      await until(() => page.$('#main [data-path="f1.txt"][data-staged="1"]'), 'f1 staged')
      await writeMessage('Message by keyboard')
      await page.focus('.commit-box textarea')
      await page.keyboard.down('Control')
      await page.keyboard.press('Enter')
      await page.keyboard.up('Control')
      await until(() => commits === 1, 'commit submitted')
      await until(() => page.$eval('.commit-box textarea', (e) => !e.value), 'message emptied', 5000)
      await new Promise((r) => setTimeout(r, 500)) // later redraws keep it empty
      const [value, focused] = await page.$eval('.commit-box textarea', (e) => [e.value, document.activeElement === e])
      if (value || !focused) throw new Error(`message ${JSON.stringify(value)}, focused ${focused}`)
      // the next message, written while the commit is still running, is kept
      release = gate('commit', repo)
      await writeMessage('First')
      await clickNow('.commit-box .split .btn')
      await until(() => heldState.commit === 'asked', 'commit held')
      await writeMessage('Next')
      release()
      await until(() => commits === 2, 'second commit')
      await quiet()
      const next = await page.$eval('.commit-box textarea', (e) => e.value)
      if (next !== 'Next') throw new Error(`the next message became ${JSON.stringify(next)}`)
    } finally {
      release?.()
      handlers.git = git
      g('restore', '--staged', '--', 'f1.txt')
      await writeMessage('')
      await page.evaluate(() => document.activeElement?.blur())
      await refresh()
      await until(() => page.$('#main [data-path="f1.txt"][data-staged="0"]'), 'restore unstaged fixture')
    }
  })
  await step('Merge with AI conflict help stays in the workspace it started in', async () => {
    execFileSync('git', ['branch', '-f', 'merge-me'], { cwd: repo })
    const git = handlers.git
    const resolveAi = handlers['ai.resolve']
    const aiRepos = []
    let conflicted = false
    const letMerge = gate('merge', repo)
    let letStatus = () => {}
    handlers.git = async (input) => {
      if (input.op === 'merge') throw new Error('CONFLICT (content): Merge conflict in f1.txt')
      const out = await git(input)
      if (input.op === 'status' && conflicted && input.repo === repo) return { ...out, files: [...(out.files || []), { path: 'clash.txt', conflict: true, staged: false, unstaged: true, x: 'U', y: 'U' }] }
      return out
    }
    handlers['ai.resolve'] = async (input) => (aiRepos.push(input.repo + ' shown:' + (await page.$eval('#repoName', (el) => el.textContent))), { agent: 'Agent' })
    try {
      await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Branches')).click())
      await until(() => page.$$eval('#main .item', (r) => r.some((x) => x.textContent.includes('merge-me'))), 'merge-me listed')
      await page.evaluate(() => [...document.querySelectorAll('#main .item')].find((r) => r.textContent.includes('merge-me')).querySelector('[title="More"]').click())
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => /^Merge/.test(e.textContent.trim())); return b ? (b.click(), true) : false }), 'Merge in the menu')
      await until(() => page.$('.dialog input[type=checkbox]'), 'merge dialog')
      await page.evaluate(() => {
        document.querySelector('.dialog input[type=checkbox]').checked = true
        document.querySelector('.dialog button[type=submit]').click()
      })
      await until(() => heldState.merge === 'asked', 'merge held')
      conflicted = true
      letStatus = gate('status', repo)
      await switchFocus(repo2)
      letMerge()
      await new Promise((r) => setTimeout(r, 400))
      letStatus()
      await until(() => aiRepos.length > 0, 'AI asked to resolve', 3000)
      if (aiRepos.some((p) => p !== repo + ' shown:app')) throw new Error('AI started as ' + aiRepos.map((p) => path.basename(p)).join(', '))
    } finally {
      letMerge()
      letStatus()
      conflicted = false
      handlers.git = git
      handlers['ai.resolve'] = resolveAi
      await switchFocus(repo)
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'back to app')
      await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Changes')).click())
      await until(() => page.$eval('#main .item', (el) => el.textContent.includes('f1.txt')), 'back to original changes')
    }
  })
  const setShown = (v) => page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'visible' : 'hidden') })
    document.dispatchEvent(new Event('visibilitychange'))
  }, v)
  await step('a repository picked during an action opens when a hidden panel is shown again', async () => {
    const git = handlers.git
    const release = gate('stageAll', repo)
    const pick = async (label) => {
      await page.click('#repoBtn')
      // a repository's rows follow its group label; other entries are found by their text
      await until(() => page.evaluate((l) => {
        const items = [...document.querySelectorAll('.menu > *')]
        const at = items.findIndex((e) => e.classList.contains('label') && e.textContent.trim() === l)
        const b = at >= 0 ? items.slice(at + 1).find((e) => e.tagName === 'BUTTON') : items.find((e) => e.tagName === 'BUTTON' && e.textContent.trim().startsWith(l))
        return b ? (b.click(), true) : false
      }, label), label + ' in the picker')
    }
    const resolve = handlers['repo.resolve']
    handlers['repo.resolve'] = async () => ({
      focused: focusedRepo,
      workspaces: [
        { id: 'a', kind: 'worktree', path: repo, branch: 'main', repoName: 'app' },
        { id: 'b', kind: 'worktree', path: repo2, branch: 'main', repoName: 'other' }
      ]
    })
    let committed = false
    handlers.git = async (input) => (['stageAll', 'commitCheck', 'commit'].includes(input.op) ? (input.op === 'commit' && (committed = true), input.op === 'commitCheck' ? { warnings: [] } : 'ok') : git(input))
    try {
      await page.evaluate(() => window.workspaceChanged())
      await new Promise((r) => setTimeout(r, 200))
      await pick('app')
      await until(() => page.$eval('#main .item', (el) => el.textContent.includes('f1.txt')).catch(() => false), 'pinned changes shown')
      await new Promise((r) => setTimeout(r, 300))
      await writeMessage('Message for app')
      await clickNow('.commit-box .split .btn')
      await until(() => page.$('.dialog button[type=submit]'), 'commit confirmation')
      await page.evaluate(() => document.querySelector('.dialog button[type=submit]').click())
      await until(() => heldState.stageAll === 'asked', 'stage all held')
      await pick('other')
      await setShown(false)
      release()
      // the commit and its refresh end while hidden; only showing the panel may open the pick
      await until(() => committed, 'commit sent while hidden')
      await new Promise((r) => setTimeout(r, 1000))
      if (await page.$eval('#repoName', (el) => el.textContent === 'other')) throw new Error('switched while hidden')
      await setShown(true)
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'picked repository opens on show', 2000)
    } finally {
      release()
      handlers.git = git
      handlers['repo.resolve'] = resolve
      await setShown(true)
      await page.keyboard.press('Escape')
      await page.evaluate(() => document.querySelectorAll('.menu').forEach((m) => m.remove()))
      await pick('Follow focused workspace').catch((e) => console.log('cleanup:', e.message))
      await until(() => page.$eval('#repoName', (el) => el.textContent !== 'other'), 'back to the focused workspace').catch((e) => console.log('cleanup:', e.message))
    }
  })
  await step('a folder opened by path during an action opens once the action ends', async () => {
    const git = handlers.git
    const release = gate('stageAll', repo)
    handlers.git = async (input) => (['stageAll', 'commitCheck', 'commit'].includes(input.op) ? (input.op === 'commitCheck' ? { warnings: [] } : 'ok') : git(input))
    try {
      await until(() => page.$('.commit-box textarea'), 'the commit box')
      await writeMessage('Message for app')
      await clickNow('.commit-box .split .btn')
      await until(() => page.$('.dialog button[type=submit]'), 'commit confirmation')
      await page.evaluate(() => document.querySelector('.dialog button[type=submit]').click())
      await until(() => heldState.stageAll === 'asked', 'stage all held')
      await page.click('#repoBtn')
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Open path')); return b ? (b.click(), true) : false }), 'Open path in the picker')
      await until(() => page.$('.dialog input[type=text]'), 'path dialog')
      await page.evaluate((p) => {
        document.querySelector('.dialog input[type=text]').value = p
        document.querySelector('.dialog button[type=submit]').click()
      }, root)
      await new Promise((r) => setTimeout(r, 400))
      release()
      await until(() => page.$('#folderBar'), 'the chosen folder opens after the action', 3000)
    } finally {
      release()
      handlers.git = git
      await page.keyboard.press('Escape')
      await page.click('#repoBtn').catch(() => {})
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim() === 'Follow focused workspace'); return b ? (b.click(), true) : false }), 'Follow focused workspace').catch((e) => console.log('cleanup:', e.message))
      await until(() => page.evaluate(() => !document.getElementById('folderBar')), 'folder closed').catch((e) => console.log('cleanup:', e.message))
    }
  })
  await step('a status poll from before a refresh cannot overwrite the refreshed status', async () => {
    // the held answer must be a background poll's, not one from a refresh the step before started:
    // a Refresh rightly waits for an earlier refresh of the same repository to finish
    await quiet()
    const git = handlers.git
    let polls = 0, letOld
    const old = new Promise((r) => (letOld = r))
    handlers.git = async (input) => {
      const out = await git(input)
      if (input.op !== 'status' || input.repo !== repo) return out
      if (++polls === 1) return old.then(() => out)
      return { ...out, files: [...(out.files || []), { path: 'late.txt', staged: false, unstaged: true, x: ' ', y: 'M' }] }
    }
    try {
      await until(() => polls === 1, 'a background poll asks', 8000)
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
      await until(() => page.$$eval('#main .item', (r) => r.some((x) => x.textContent.includes('late.txt'))), 'refreshed status shown')
      letOld()
      await new Promise((r) => setTimeout(r, 600))
      if (!(await page.$$eval('#main .item', (r) => r.some((x) => x.textContent.includes('late.txt'))))) throw new Error('older poll overwrote the refresh')
    } finally {
      letOld()
      handlers.git = git
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
      await until(() => page.$$eval('#main .item', (r) => !r.some((x) => x.textContent.includes('late.txt'))), 'fixture back')
    }
  })
  await step('a full refresh while the interactive rebase window is open waits until it closes', async () => {
    try {
      await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('History')).click())
      await until(() => page.$$eval('.commit-row', (r) => r.length > 1), 'commits listed')
      await page.evaluate(() => {
        const row = document.querySelectorAll('.commit-row')[1]
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 200 }))
      })
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().replace('›', '') === 'More'); if (b) { b.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); b.click() } return !!b }), 'More in the menu')
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Interactive rebase')); return b ? (b.click(), true) : false }), 'Interactive rebase in the menu')
      await until(() => page.$('.rb-dialog'), 'rebase window')
      focusedRepo = repo2
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
      await new Promise((r) => setTimeout(r, 800))
      if (await page.$eval('#repoName', (el) => el.textContent !== 'app')) throw new Error('switched under the open rebase window')
      await page.evaluate(() => [...document.querySelectorAll('.rb-dialog button')].find((b) => b.textContent.trim() === 'Cancel').click())
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'the refresh applies after the window closes', 3000)
    } finally {
      await page.evaluate(() => document.querySelector('.rb-dialog') && [...document.querySelectorAll('.rb-dialog button')].find((b) => b.textContent.trim() === 'Cancel').click())
      focusedRepo = repo
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'back to app')
      await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Changes')).click())
      await until(() => page.$eval('#main .item', (el) => el.textContent.includes('f1.txt')), 'back to original changes')
    }
  })
  await step('following the focused workspace during an action replaces an earlier pick', async () => {
    const git = handlers.git
    const resolve = handlers['repo.resolve']
    const release = gate('stageAll', repo)
    const pick = async (label) => {
      await page.click('#repoBtn')
      await until(() => page.evaluate((l) => {
        const items = [...document.querySelectorAll('.menu > *')]
        const at = items.findIndex((e) => e.classList.contains('label') && e.textContent.trim() === l)
        const b = at >= 0 ? items.slice(at + 1).find((e) => e.tagName === 'BUTTON') : items.find((e) => e.tagName === 'BUTTON' && e.textContent.trim().startsWith(l))
        return b ? (b.click(), true) : false
      }, label), label + ' in the picker')
    }
    handlers['repo.resolve'] = async () => ({
      focused: focusedRepo,
      workspaces: [
        { id: 'a', kind: 'worktree', path: repo, branch: 'main', repoName: 'app' },
        { id: 'b', kind: 'worktree', path: repo2, branch: 'main', repoName: 'other' }
      ]
    })
    handlers.git = async (input) => (['stageAll', 'commitCheck', 'commit'].includes(input.op) ? (input.op === 'commitCheck' ? { warnings: [] } : 'ok') : git(input))
    try {
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$('.commit-box textarea'), 'the commit box')
      await writeMessage('Message for app')
      await clickNow('.commit-box .split .btn')
      await until(() => page.$('.dialog button[type=submit]'), 'commit confirmation')
      await page.evaluate(() => document.querySelector('.dialog button[type=submit]').click())
      await until(() => heldState.stageAll === 'asked', 'stage all held')
      await pick('other')
      await pick('Follow focused workspace')
      release()
      await new Promise((r) => setTimeout(r, 800))
      if (await page.$eval('#repoName', (el) => el.textContent !== 'app')) throw new Error('the earlier pick won: ' + (await page.$eval('#repoName', (el) => el.textContent)))
    } finally {
      release()
      handlers.git = git
      handlers['repo.resolve'] = resolve
      await page.keyboard.press('Escape')
      await page.evaluate(() => document.querySelectorAll('.menu').forEach((m) => m.remove()))
      await pick('Follow focused workspace').catch((e) => console.log('cleanup:', e.message))
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'back to app').catch((e) => console.log('cleanup:', e.message))
    }
  })
  await step('a pick made after the action ends replaces a pick queued during it', async () => {
    const git = handlers.git
    const resolve = handlers['repo.resolve']
    const release = gate('stageAll', repo)
    const openPicker = () => page.click('#repoBtn')
    const choose = (label) => until(() => page.evaluate((l) => {
      const items = [...document.querySelectorAll('.menu > *')]
      const at = items.findIndex((e) => e.classList.contains('label') && e.textContent.trim() === l)
      const b = at >= 0 ? items.slice(at + 1).find((e) => e.tagName === 'BUTTON') : items.find((e) => e.tagName === 'BUTTON' && e.textContent.trim().startsWith(l))
      return b ? (b.click(), true) : false
    }, label), label + ' in the picker')
    handlers['repo.resolve'] = async () => ({
      focused: focusedRepo,
      workspaces: [
        { id: 'a', kind: 'worktree', path: repo, branch: 'main', repoName: 'app' },
        { id: 'b', kind: 'worktree', path: repo2, branch: 'main', repoName: 'other' }
      ]
    })
    let committed = false, refreshed = false
    handlers.git = async (input) => {
      if (['stageAll', 'commitCheck', 'commit'].includes(input.op)) return input.op === 'commit' && (committed = true), input.op === 'commitCheck' ? { warnings: [] } : 'ok'
      const out = await git(input)
      if (committed && input.op === 'status') refreshed = true
      return out
    }
    try {
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$('.commit-box textarea'), 'the commit box')
      await writeMessage('Message for app')
      await clickNow('.commit-box .split .btn')
      await until(() => page.$('.dialog button[type=submit]'), 'commit confirmation')
      await page.evaluate(() => document.querySelector('.dialog button[type=submit]').click())
      await until(() => heldState.stageAll === 'asked', 'stage all held')
      await openPicker()
      await choose('other')
      await openPicker()
      release()
      // the action ends only after its own refresh has answered
      await until(() => refreshed, 'post-commit refresh answered')
      await new Promise((r) => setTimeout(r, 800))
      await choose('app')
      await new Promise((r) => setTimeout(r, 800))
      if (await page.$eval('#repoName', (el) => el.textContent !== 'app')) throw new Error('the queued pick won: ' + (await page.$eval('#repoName', (el) => el.textContent)))
    } finally {
      release()
      handlers.git = git
      handlers['repo.resolve'] = resolve
      await page.keyboard.press('Escape')
      await page.evaluate(() => document.querySelectorAll('.menu').forEach((m) => m.remove()))
      await openPicker().catch(() => {})
      await choose('Follow focused workspace').catch((e) => console.log('cleanup:', e.message))
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'back to app').catch((e) => console.log('cleanup:', e.message))
    }
  })
  const clickCurrent = (selector) => until(() => page.evaluate((s) => {
    const button = document.querySelector(s)
    return button && !button.disabled ? (button.click(), true) : false
  }, selector), selector)
  const picker = {
    openPicker: () => clickCurrent('#repoBtn'),
    choose: (label) => until(() => page.evaluate((l) => {
      const items = [...document.querySelectorAll('.menu > *')]
      const at = items.findIndex((e) => e.classList.contains('label') && e.textContent.trim() === l)
      const b = at >= 0 ? items.slice(at + 1).find((e) => e.tagName === 'BUTTON') : items.find((e) => e.tagName === 'BUTTON' && e.textContent.trim().startsWith(l))
      if (!b && !document.querySelector('.menu')) document.querySelector('#repoBtn')?.click() // closed by a refresh that drew the header again
      return b ? (b.click(), true) : false
    }, label), label + ' in the picker')
  }
  // A held commit in app, with the picker listing app and other as named worktrees.
  const pickScene = async (body) => {
    const git = handlers.git
    const resolve = handlers['repo.resolve']
    const memoryKey = 'gitx.folderRepo:' + root.replace(/\\/g, '/').toLowerCase()
    const previousChild = await page.evaluate((key) => localStorage.getItem(key), memoryKey)
    const release = gate('stageAll', repo)
    const scene = { ...picker, committed: false, refreshed: false, delayNext: 0, release }
    handlers['repo.resolve'] = async () => {
      const wait = scene.delayNext
      scene.delayNext = 0
      if (wait) await new Promise((r) => setTimeout(r, wait))
      return {
        focused: focusedRepo,
        workspaces: [
          { id: 'a', kind: 'worktree', path: repo, branch: 'main', repoName: 'app' },
          { id: 'b', kind: 'worktree', path: repo2, branch: 'main', repoName: 'other' }
        ]
      }
    }
    handlers.git = async (input) => {
      if (['stageAll', 'commitCheck', 'commit'].includes(input.op)) return input.op === 'commit' && (scene.committed = true), input.op === 'commitCheck' ? { warnings: [] } : 'ok'
      const out = await git(input)
      if (scene.committed && input.op === 'status') scene.refreshed = true
      return out
    }
    scene.startCommit = async () => {
      await until(() => page.$('#main [data-path="f1.txt"][data-staged="0"]'), 'unstaged change before commit')
      await writeMessage('Message for app')
      await clickCurrent('.commit-box .split .btn')
      await clickCurrent('.dialog button[type=submit]')
      await until(() => heldState.stageAll === 'asked', 'stage all held')
    }
    scene.finishCommit = async () => {
      release()
      await until(() => scene.refreshed, 'post-commit refresh answered')
      await new Promise((r) => setTimeout(r, 300))
    }
    try {
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$('#main [data-path="f1.txt"][data-staged="0"]'), 'unstaged change in app')
      await body(scene)
      await scene.openPicker()
      await scene.choose('Follow focused workspace')
      await until(() => page.evaluate(() => !document.querySelector('#folderBar') && document.querySelector('#repoName').textContent === 'app' && !JSON.parse(localStorage.getItem('gitx.pinnedRepo'))), 'back to following app')
    } catch (e) {
      // Discard the failed scene (including any dialog continuations) while the
      // fake commit handlers are still installed. Never stage the real fixture.
      focusedRepo = repo
      await page.evaluate(() => localStorage.removeItem('gitx.pinnedRepo'))
      await page.reload({ waitUntil: 'domcontentloaded' })
      throw e
    } finally {
      for (const held of Object.values(hold)) held?.open()
      handlers.git = git
      handlers['repo.resolve'] = resolve
      await page.evaluate((key, child) => {
        if (child === null) localStorage.removeItem(key)
        else localStorage.setItem(key, child)
        document.querySelectorAll('#toasts .toast').forEach((t) => t.click())
      }, memoryKey, previousChild)
    }
  }
  // At sidebar width the dialog buttons and the previous commit's toast both
  // sit at the bottom. Submit the intended form without a coordinate click.
  const submitDialog = (label) => until(() => page.evaluate((label) => {
    const button = document.querySelector('.dialog button[type=submit]')
    if (button?.textContent.trim() !== label) return false
    button.click()
    return true
  }, label), label + ' confirmation')
  const openPath = async (sc, p) => {
    await sc.openPicker()
    await sc.choose('Open path')
    await until(() => page.evaluate((p) => {
      const input = document.querySelector('.dialog input[type=text]')
      const button = document.querySelector('.dialog button[type=submit]')
      if (!input || button?.textContent.trim() !== 'Open') return false
      input.value = p
      button.click()
      return true
    }, p), 'path dialog')
  }
  await step('a folder chosen by path during an action and then cancelled is never pinned', async () => {
    // a second folder of repositories, beside the first
    const more = root + '-more'
    mkdirSync(path.join(more, 'third'), { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: path.join(more, 'third') })
    try {
      await pickScene(async (sc) => {
        await openPath(sc, root)
        await until(() => page.$('#folderBar'), 'first folder open')
        await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('#folderBar button')].find((e) => e.textContent.includes('app')); return b ? (b.click(), true) : false }), 'app tab')
        await until(() => page.$eval('#repoName', (el) => el.textContent.endsWith('app')).catch(() => false), 'app shown in the folder')
        await until(() => page.$eval('#main .item', (el) => el.textContent.includes('f1.txt')).catch(() => false), 'changes shown')
        await new Promise((r) => setTimeout(r, 300))
        await sc.startCommit()
        await openPath(sc, more)
        await new Promise((r) => setTimeout(r, 400))
        // choosing the tab already shown cancels the queued folder
        await page.evaluate(() => [...document.querySelectorAll('#folderBar button')].find((b) => b.textContent.includes('app')).click())
        await sc.finishCommit()
        await new Promise((r) => setTimeout(r, 500))
        const pinned = await page.evaluate(() => JSON.parse(localStorage.getItem('gitx.pinnedRepo')))
        if (pinned !== root) throw new Error('saved pin: ' + pinned)
        if (await page.$eval('#repoName', (el) => !el.textContent.endsWith('› app'))) throw new Error('switched to ' + (await page.$eval('#repoName', (el) => el.textContent)))
      })
    } finally {
      rmSync(more, { recursive: true, force: true })
    }
  })
  await step('a pick queued before Open path never runs while the chosen path is checked', async () => {
    const check = handlers['repo.check']
    handlers['repo.check'] = async (i) => (await new Promise((r) => setTimeout(r, 500)), check(i))
    try {
      await pickScene(async (sc) => {
        await sc.startCommit()
        await sc.openPicker()
        await sc.choose('other')
        await sc.openPicker()
        await sc.choose('Open path')
        await until(() => page.$('.dialog input[type=text]'), 'path dialog')
        await sc.finishCommit()
        await page.evaluate((p) => {
          document.querySelector('.dialog input[type=text]').value = p
          document.querySelector('.dialog button[type=submit]').click()
        }, root)
        let sawOther = false
        const end = Date.now() + 1500
        while (Date.now() < end) {
          if (await page.$eval('#repoName', (el) => el.textContent === 'other')) sawOther = true
          await new Promise((r) => setTimeout(r, 50))
        }
        if (sawOther) throw new Error('the older pick ran')
        await until(() => page.$('#folderBar'), 'the chosen folder opens')
      })
    } finally {
      handlers['repo.check'] = check
    }
  })
  await step('a lookup that started before a queued pick cannot override it', async () => {
    await pickScene(async (sc) => {
      sc.delayNext = 3000
      await sc.openPicker()
      await sc.choose('Follow focused workspace')
      await sc.startCommit()
      await sc.openPicker()
      await sc.choose('other')
      await sc.openPicker()
      await sc.finishCommit()
      await new Promise((r) => setTimeout(r, 3000))
      await page.keyboard.press('Escape')
      await page.evaluate(() => document.querySelectorAll('.menu').forEach((m) => m.remove()))
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'the newer pick opens', 3000)
    })
  })
  const savedPin = () => page.evaluate(() => JSON.parse(localStorage.getItem('gitx.pinnedRepo')))
  const refresh = () => page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
  const refreshDone = () => page.evaluate(() => !!document.querySelector('#toolbar [data-op="refresh"].done') && document.querySelector('#toasts').textContent.includes('Refreshed'))
  await step('a focus lookup during Refresh does not suppress its confirmation', async () => {
    await pickScene(async () => {
      const release = gate('status', repo, (input) => input.args?.fresh)
      try {
        await refresh()
        await until(() => heldState.status === 'asked', 'Refresh held')
        await page.evaluate(() => window.workspaceChanged())
        release()
        await until(refreshDone, 'Refresh tick and toast')
      } finally {
        release()
      }
    })
  })
  await step('a window focus during the Refresh lookup is checked again when it applies', async () => {
    await pickScene(async () => {
      const resolve = handlers['repo.resolve']
      let release, asked = false
      const held = new Promise((res) => { release = res })
      handlers['repo.resolve'] = async (input) => {
        const answer = await resolve(input)
        if (input.focusOnly && !asked) {
          asked = true
          await held
        }
        return answer
      }
      try {
        await refresh()
        await until(() => asked, 'old focused repository held')
        focusedRepo = repo2
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        release()
        await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'focus rechecked before the next poll', 1500)
      } finally {
        release()
        focusedRepo = repo
        handlers['repo.resolve'] = resolve
      }
    })
  })
  await step('Refresh after an intervening path wins and owns the spinner', async () => {
    await pickScene(async (sc) => {
      await sc.openPicker()
      await sc.choose('app')
      await until(async () => (await savedPin()) === repo && !!await page.$('.commit-box textarea'), 'app pinned')
      const first = gate('repo.resolve', true)
      const check = gate('repo.check', repo2)
      let second
      try {
        await refresh()
        await until(() => heldState['repo.resolve'] === 'asked', 'first Refresh held')
        await openPath(sc, repo2)
        await until(() => heldState['repo.check'] === 'asked', 'path held')
        second = gate('status', repo, (input) => input.args?.fresh)
        await refresh()
        first()
        await until(() => heldState.status === 'asked' && heldState['repo.resolve'] === 'answered', 'second Refresh reads status')
        check()
        await until(() => heldState['repo.check'] === 'answered', 'path answered')
        if (!await page.$('#toolbar [data-op="refresh"].working')) throw new Error('older Refresh cleared the spinner')
        second()
        await until(refreshDone, 'latest Refresh confirmed')
        if ((await savedPin()) !== repo) throw new Error('intervening path won')
      } finally {
        first()
        check()
        second?.()
      }
    })
  })
  await step('a full refresh waiting behind the commit refresh cannot become a newer pick', async () => {
    await pickScene(async (sc) => {
      await sc.startCommit()
      const release = gate('status', repo)
      try {
        sc.release()
        await until(() => sc.committed && heldState.status === 'asked', 'commit refresh held')
        await clickNow('#toolbar [data-op="refresh"]')
        await sc.openPicker()
        await sc.choose('other')
        release()
        await sc.finishCommit()
        await until(async () => (await savedPin()) === repo2, 'pick after Refresh wins', 2000)
      } finally {
        release()
      }
    })
  })
  await step('F5 queued during a commit can refresh the current repository under a dialog', async () => {
    await pickScene(async (sc) => {
      await sc.startCommit()
      await sc.openPicker()
      await sc.choose('Open path')
      await until(() => page.$('.dialog input[type=text]'), 'path dialog')
      try {
        await page.keyboard.press('F5')
        await until(() => page.$('#toolbar [data-op="refresh"].working'), 'Refresh queued')
        await sc.finishCommit()
        await until(refreshDone, 'Refresh finished behind the dialog', 2500)
        if (!await page.$('.dialog input[type=text]')) throw new Error('Refresh closed the dialog')
      } finally {
        sc.release()
        await page.keyboard.press('Escape')
      }
    })
  })
  await step('a pin waits for Fetch to finish reading the status it reports', async () => {
    await pickScene(async (sc) => {
      const release = gate('status', repo)
      try {
        let fetchState = null
        await until(async () => (fetchState = await page.evaluate(() => { const b = document.querySelector('#toolbar [data-op="fetch"]'); return b ? (b.click(), { disabled: b.disabled }) : false })), 'fetch button')
        await until(() => heldState.status === 'asked', 'fetch refresh held').catch(async (e) => {
          console.log('DEBUG fetch: button when clicked', JSON.stringify(fetchState), 'status', heldState.status, 'page', (await page.evaluate(() => document.body.innerText)).slice(0, 300).replace(/\s+/g, ' '))
          throw e
        })
        await sc.openPicker()
        await sc.choose('other')
        if ((await savedPin()) === repo2) throw new Error('pin applied during the fetch refresh')
        release()
        await until(async () => (await savedPin()) === repo2, 'pin applied after Fetch', 2000)
      } finally {
        release()
      }
    })
  })
  await step('a late Open path check cannot replace a newer pick during a commit', async () => {
    await pickScene(async (sc) => {
      await sc.startCommit()
      const release = gate('repo.check', repo)
      try {
        await openPath(sc, repo)
        await until(() => heldState['repo.check'] === 'asked', 'path check held')
        await sc.openPicker()
        await sc.choose('other')
        release()
        await until(() => heldState['repo.check'] === 'answered', 'old check answered')
        await sc.finishCommit()
        await until(async () => (await savedPin()) === repo2, 'newer pin saved', 2000)
        if (await page.$eval('#repoName', (el) => el.textContent !== 'other')) throw new Error('old path opened')
      } finally {
        release()
      }
    })
  })
  const startCreation = async (sc, op, target) => {
    if (op === 'init') {
      await openPath(sc, target)
      await submitDialog('git init')
    } else {
      await sc.openPicker()
      await sc.choose('Clone repository')
      await until(() => page.evaluate((dir, name) => {
        const [url, base] = document.querySelectorAll('.dialog input[type=text]')
        const button = document.querySelector('.dialog button[type=submit]')
        if (!base || button?.textContent.trim() !== 'Clone') return false
        url.value = name
        base.value = dir
        button.click()
        return true
      }, path.dirname(target), path.basename(target)), 'clone dialog')
    }
  }
  await step('F5 during the init prompt and again during git init preserves the confirmed open', async () => {
    await pickScene(async (sc) => {
      const target = path.join(root, 'init-on-refresh')
      mkdirSync(target)
      const release = gate('init', target)
      try {
        await openPath(sc, target)
        await until(() => page.$eval('.dialog button[type=submit]', (b) => b.textContent === 'git init'), 'init prompt')
        await page.keyboard.press('F5')
        await until(refreshDone, 'refreshed with prompt still open')
        await submitDialog('git init')
        await until(() => heldState.init === 'asked', 'confirmed init held')
        await page.keyboard.press('F5')
        await until(refreshDone, 'refreshed during init')
        release()
        await until(async () => (await savedPin()) === target, 'initialized repository pinned')
      } finally {
        release()
      }
    })
  })
  for (const action of ['Refresh', 'workspace focus']) {
    await step(`clone allows ${action} and opens when ready`, async () => {
      await pickScene(async (sc) => {
        const git = handlers.git
        handlers.git = (input) => input.op === 'clone' ? repo2 : git(input)
        const release = gate('clone', repo2)
        try {
          await startCreation(sc, 'clone', repo2)
          await until(() => heldState.clone === 'asked', 'clone held')
          if (action === 'Refresh') {
            await refresh()
            await until(refreshDone, 'refreshed during clone')
          } else {
            await switchFocus(repo2)
            await until(() => page.$eval('#repoName', (e) => e.textContent === 'other'), 'followed focus during clone')
            if (await savedPin()) throw new Error('pinned before clone finished')
          }
          release()
          await until(async () => (await savedPin()) === repo2, 'clone pinned after ' + action)
        } finally {
          focusedRepo = repo
          release()
        }
      })
    })
  }
  for (const submit of [false, true]) {
    await step(`F5 with a completed clone behind Open path: ${submit ? 'a newer path wins' : 'cancelling opens the clone'}`, async () => {
      await pickScene(async (sc) => {
        const git = handlers.git
        handlers.git = (input) => input.op === 'clone' ? repo2 : git(input)
        const release = gate('clone', repo2)
        try {
          await startCreation(sc, 'clone', repo2)
          await until(() => heldState.clone === 'asked', 'clone held')
          await sc.openPicker()
          await sc.choose('Open path')
          await until(() => page.$('.dialog input[type=text]'), 'path dialog')
          release()
          await until(() => page.evaluate((p) => document.querySelector('#toasts').textContent.includes('Cloned into ' + p)
            && !document.querySelector('#main .loading'), repo2), 'clone finished and progress cleared')
          await page.keyboard.press('F5')
          await until(refreshDone, 'refreshed behind Open path')
          if (await savedPin() || !await page.$('.dialog input[type=text]')) throw new Error('switched before the dialog closed')
          if (submit) await submitDialog('Open') // the field still names app
          else await page.keyboard.press('Escape')
          const expected = submit ? g('rev-parse', '--show-toplevel') : repo2
          await until(async () => (await savedPin()) === expected, 'expected repository pinned')
        } finally {
          release()
          handlers.git = git
        }
      })
    })
  }
  await step('cancelling Open path sends F5 to the completed clone before the old lookup returns', async () => {
    await pickScene(async (sc) => {
      const git = handlers.git
      handlers.git = (input) => input.op === 'clone' ? repo2 : git(input)
      const finish = gate('clone', repo2)
      const status = gate('status', repo2, (input) => input.args?.fresh)
      let lookup
      try {
        await startCreation(sc, 'clone', repo2)
        await until(() => heldState.clone === 'asked', 'clone held')
        await sc.openPicker()
        await sc.choose('Open path')
        await until(() => page.$('.dialog input[type=text]'), 'path dialog')
        lookup = gate('repo.resolve', true)
        await page.keyboard.press('F5')
        await until(() => heldState['repo.resolve'] === 'asked', 'Refresh lookup held')
        finish()
        await until(() => page.evaluate((p) => document.querySelector('#toasts').textContent.includes('Cloned into ' + p)
          && !document.querySelector('#main .loading'), repo2), 'clone ready behind dialog')
        if (await savedPin()) throw new Error('switched before cancellation')
        await page.keyboard.press('Escape')
        await until(() => heldState.status === 'asked', 'fresh status for the clone before releasing the lookup', 2500)
        status()
        await until(refreshDone, 'Refresh confirmed for the clone')
        lookup()
        await until(() => heldState['repo.resolve'] === 'answered', 'old lookup returned')
        if ((await savedPin()) !== repo2) throw new Error('lost the clone')
      } finally {
        finish()
        status()
        lookup?.()
        handlers.git = git
      }
    })
  })
  await step('F5 queued behind a commit refreshes the completed git init destination', async () => {
    await pickScene(async (sc) => {
      const target = path.join(root, 'init-during-commit')
      mkdirSync(target)
      const status = gate('status', target, (input) => input.args?.fresh)
      try {
        await sc.startCommit()
        await startCreation(sc, 'init', target)
        await until(() => page.evaluate((p) => document.querySelector('#toasts').textContent.includes('git init · ' + p), target), 'init completed')
        await page.keyboard.press('F5')
        await until(() => page.$('#toolbar [data-op="refresh"].working'), 'Refresh queued')
        if (await savedPin()) throw new Error('switched during commit')
        await sc.finishCommit()
        await until(() => heldState.status === 'asked', 'fresh status for the new repository')
        status()
        await until(refreshDone, 'Refresh finished')
        if ((await savedPin()) !== target) throw new Error('initialized repository lost')
      } finally {
        status()
        sc.release()
      }
    })
  })
  const confirmWorktree = async (sc, target) => {
    const git = handlers.git
    handlers.git = async (input) => {
      if (input.op === 'checkout') throw new Error('checked out in another worktree: ' + target)
      return git(input)
    }
    // the header redraws while a refresh lands, which also closes a menu just opened: open it again then
    await until(() => page.evaluate(() => {
      const item = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('merge-me'))
      if (item) return item.click(), true
      if (!document.querySelector('.menu')) document.querySelector('#branchLine .branch-chip:not([aria-disabled="true"])')?.click()
      return false
    }), 'merge-me in the branch menu')
    await submitDialog('Checkout merge-me')
    await submitDialog('Open that worktree')
  }
  await step('a newer pick cancels Orca navigation while the worktree lookup is pending', async () => {
    await pickScene(async (sc) => {
      const opened = []
      openWorkspace = (id) => opened.push(id)
      const release = gate('worktree.resolve', repo2)
      try {
        await confirmWorktree(sc, repo2)
        await until(() => heldState['worktree.resolve'] === 'asked', 'workspace lookup held')
        await sc.openPicker()
        await sc.choose('app')
        await until(async () => (await savedPin()) === repo, 'newer pin applied')
        release()
        await until(async () => heldState['worktree.resolve'] === 'answered' && !(await page.$('#main .loading')), 'lookup settled')
        if (opened.length) throw new Error('the stale worktree opened in Orca')
        await until(() => page.$('#main [data-path="f1.txt"]'), 'app ready')
        await confirmWorktree(sc, repo2)
        await until(async () => opened.length > 0 && !(await page.$('#main .loading')), 'fresh choice reached Orca')
        if (opened.join() !== 'b' || (await savedPin()) !== repo) throw new Error('expected one host switch and no fallback pin')
      } finally {
        release()
        openWorkspace = null
      }
    })
  })
  await step('F5 during worktree.open preserves the fallback pin', async () => {
    await pickScene(async (sc) => {
      const release = gate('worktree.open', repo2)
      try {
        await confirmWorktree(sc, repo2)
        await until(() => heldState['worktree.open'] === 'asked', 'worktree open held')
        await page.keyboard.press('F5')
        await until(refreshDone, 'refreshed during worktree open')
        release()
        await until(async () => (await savedPin()) === repo2, 'fallback opened')
      } finally {
        release()
      }
    })
  })
  // The same pick with each answer on its path held in turn: the worktree's own open, the Refresh status
  // read and the task lookup (on a build that has one). The fallback pin must land whatever the order.
  for (const order of ['open, then refresh status', 'refresh status, then open', 'open, then task lookup', 'task lookup, then open']) {
    await step(`F5 during worktree.open keeps the fallback pin: ${order} answered last`, async () => {
      const hasTask = 'repo.task' in handlers
      if (order.includes('task') && !hasTask) return console.log('      (no task lookup in this build)')
      await pickScene(async (sc) => {
        const releaseOpen = gate('worktree.open', repo2)
        let releaseOther = () => {}
        try {
          await confirmWorktree(sc, repo2)
          await until(() => heldState['worktree.open'] === 'asked', 'worktree open held')
          const other = order.includes('task') ? 'repo.task' : 'status'
          releaseOther = other === 'status' ? gate('status', repo, (input) => input.args?.fresh) : gate('repo.task', repo)
          await page.evaluate(() => document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()))
          await page.keyboard.press('F5')
          await until(() => heldState[other] === 'asked', other + ' held')
          if (order.startsWith('open')) { releaseOpen(); await until(() => heldState['worktree.open'] === 'answered', 'open answered'); releaseOther() }
          else { releaseOther(); await until(() => heldState[other] === 'answered', other + ' answered'); releaseOpen() }
          await until(async () => (await savedPin()) === repo2, 'fallback opened')
          await until(() => page.$eval('#repoName', (e) => e.textContent === 'other'), 'other shown')
        } finally {
          releaseOpen()
          releaseOther()
        }
      })
    })
  }
  for (const op of ['repo.inside', 'init', 'clone', 'worktree.open']) {
    await step(`a late ${op} answer cannot prompt or pin over a newer choice`, async () => {
      await pickScene(async (sc) => {
        await sc.startCommit()
        const target = op === 'worktree.open' ? repo : path.join(root, 'new-' + op)
        const git = handlers.git
        // Only the panel's handling of the answer matters. No real init, clone or checkout.
        handlers.git = async (input) => {
          if (['init', 'clone'].includes(input.op)) return target
          return git(input)
        }
        const release = gate(op, target)
        try {
          if (op === 'worktree.open') await confirmWorktree(sc, target)
          else if (op === 'repo.inside') await openPath(sc, target)
          else await startCreation(sc, op, target)
          await until(() => heldState[op] === 'asked', op + ' held')
          await sc.openPicker()
          await sc.choose('other')
          release()
          await until(() => heldState[op] === 'answered', op + ' answered')
          if (op === 'init' || op === 'clone') {
            await until(() => page.$$eval('#toasts .toast.ok', (toasts, path) => toasts.some((t) => t.textContent.includes(path)), target), op + ' success reported')
          }
          await sc.finishCommit()
          if (await page.$('.dialog')) throw new Error('stale initialization prompt')
          await until(async () => (await savedPin()) === repo2, 'newer pin wins', 2000)
        } finally {
          release()
        }
      })
    })
  }
  for (const op of ['clone', 'init']) {
    await step(`a pending ${op} allows a new pin and reports a late failure`, async () => {
      await pickScene(async (sc) => {
        const target = path.join(root, 'failed-' + op)
        const git = handlers.git
        handlers.git = async (input) => {
          if (input.op === op) throw new Error(op + ' refused')
          return git(input)
        }
        const release = gate(op, target)
        try {
          await startCreation(sc, op, target)
          await until(() => heldState[op] === 'asked', op + ' held')
          await sc.openPicker()
          await sc.choose('other')
          await until(async () => (await savedPin()) === repo2, 'pin applies before ' + op + ' answers', 2000)
          await until(() => page.$('#branchLine .branch-chip'), 'other loaded')
          if (!await page.$('#main .loading')) throw new Error('lost ' + op + ' progress on switch')
          release()
          await until(() => page.$$eval('#toasts .toast.error', (toasts, op) => toasts.some((t) => t.textContent.includes(op + ' refused')), op), op + ' error reported')
          await until(async () => !(await page.$('#main .loading')), op + ' progress cleared')
          if ((await savedPin()) !== repo2) throw new Error('failure changed the pin')
        } finally {
          release()
        }
      })
    })
  }
  await step('Follow keeps the current pin until its lookup applies, even when another action starts', async () => {
    await pickScene(async (sc) => {
      await sc.openPicker()
      await sc.choose('app')
      await until(() => page.$('.commit-box textarea'), 'pinned app ready')
      const release = gate('repo.resolve', true)
      try {
        await sc.openPicker()
        await sc.choose('Follow focused workspace')
        await until(() => heldState['repo.resolve'] === 'asked', 'Follow lookup held')
        if ((await savedPin()) !== repo) throw new Error('Follow cleared the pin before resolving')
        await sc.startCommit()
        await sc.openPicker()
        await sc.choose('other')
        release()
        await until(() => heldState['repo.resolve'] === 'answered', 'old lookup answered')
        if ((await savedPin()) !== repo) throw new Error('pin changed during commit')
        await sc.finishCommit()
        await until(async () => (await savedPin()) === repo2, 'newer pin survives the old lookup', 2000)
      } finally {
        release()
      }
    })
  })
  await step('a folder still resolving cannot save its pin or beat a newer path still being checked', async () => {
    await pickScene(async (sc) => {
      await sc.openPicker()
      await sc.choose('app') // background focus checks cannot take the lookup gate
      const resolve = gate('repo.resolve', true)
      const check = gate('repo.check', repo2)
      try {
        await openPath(sc, root)
        await until(() => heldState['repo.resolve'] === 'asked', 'folder lookup held')
        if ((await savedPin()) === root) throw new Error('folder pinned before it opened')
        await openPath(sc, repo2)
        await until(() => heldState['repo.check'] === 'asked', 'newer path check held')
        resolve()
        await until(() => heldState['repo.resolve'] === 'answered', 'folder lookup answered')
        if (await page.$('#folderBar') || (await savedPin()) === root) throw new Error('older folder applied')
        check()
        await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'checked path opens', 2000)
      } finally {
        resolve()
        check()
      }
    })
  })
  await step('selecting the current folder tab invalidates an older focus lookup without switching', async () => {
    await pickScene(async () => {
      const follow = () => page.evaluate(() => window.workspaceChanged())
      focusedRepo = root
      await follow()
      await until(() => page.$('#folderBar .folder-tab.on'), 'following the folder')
      const release = gate('repo.resolve', true)
      try {
        focusedRepo = repo2
        const lookup = follow()
        await until(() => heldState['repo.resolve'] === 'asked', 'old focus held')
        await page.click('#folderBar .folder-tab.on')
        release()
        await lookup
        if (!await page.$('#folderBar .folder-tab.on')) throw new Error('stale focus left the folder')
      } finally {
        release()
        focusedRepo = repo
      }
    })
  })
  await step('following a folder and its current child keeps the header in sync', async () => {
    await pickScene(async () => {
      try {
        focusedRepo = root
        await page.evaluate(() => window.workspaceChanged())
        const child = await page.$eval('#folderBar .folder-tab.on .folder-tab-name', (el) => el.textContent)
        const name = () => page.$eval('#repoName', (el) => el.textContent)
        if ((await name()) !== path.basename(root) + ' › ' + child) throw new Error('missing folder in header')
        focusedRepo = path.join(root, child)
        await page.evaluate(() => window.workspaceChanged())
        if (await page.$('#folderBar') || (await name()) !== child) throw new Error('stale folder in header')
      } finally {
        focusedRepo = repo
      }
    })
  })
  await step('a folder tab beats deferred focus but a fresh focus can switch during its status read', async () => {
    await pickScene(async (sc) => {
      focusedRepo = root
      await page.evaluate(() => window.workspaceChanged())
      const release = gate('status', repo2)
      try {
        await sc.startCommit()
        await page.evaluate(() => {
          // every title it had: the panel's own check of the focus (every 5 s) may move on before a slow machine looks
          const el = document.querySelector('#repoName')
          window.titles = []
          new MutationObserver(() => window.titles.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true })
          ;[...document.querySelectorAll('#folderBar .folder-tab-name')].find((el) => el.textContent === 'other').click()
        })
        await switchFocus(repo)
        sc.release()
        await until(() => heldState.status === 'asked', 'other status held')
        await until(() => page.evaluate(() => window.titles.some((x) => x.endsWith('› other'))), 'folder choice applied') // the status read stays held: no time limit tighter than the default is needed
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'fresh focus applies during the read')
        await sc.finishCommit()
      } finally {
        focusedRepo = repo
        release()
      }
    })
  })
  await step('only the folder tab that applies is remembered', async () => {
    await pickScene(async (sc) => {
      const select = (name) => until(() => page.evaluate((name) => {
        const tab = [...document.querySelectorAll('#folderBar .folder-tab-name')].find((e) => e.textContent === name)
        return tab ? (tab.click(), true) : false
      }, name), 'folder tab ' + name)
      const remembered = () => page.evaluate((dir) => localStorage.getItem('gitx.folderRepo:' + dir), root.replace(/\\/g, '/').toLowerCase())
      await sc.openPicker()
      await sc.choose('other') // wait for a fresh commit box when returning to app
      await openPath(sc, root)
      await select('app')
      await until(() => page.$('.commit-box textarea'), 'app ready in the folder')
      const before = await remembered()
      await sc.startCommit()
      await select('other')
      if ((await remembered()) !== before) throw new Error('remembered a pending tab')
      await select('app')
      await sc.finishCommit()
      if ((await remembered()) !== before) throw new Error('remembered a superseded tab')
      await select('other')
      await until(async () => JSON.parse(await remembered()) === repo2, 'applied tab remembered')
    })
  })
  await step('an unnamed folder cannot block the picker or force repeated name requests', async () => {
    const resolve = handlers['repo.resolve']
    let release, lookups = 0
    const held = new Promise((r) => { release = r })
    const workspaces = [
      { id: 'local', kind: 'worktree', path: repo, branch: 'local-choice' },
      { id: 'slow', kind: 'folder', path: root, name: 'parent-folder' }
    ]
    handlers['repo.resolve'] = async ({ focusOnly }) => {
      if (!focusOnly) {
        lookups++
        await held
      }
      return { focused: repo, workspaces: focusOnly ? workspaces : [{ ...workspaces[0], repoName: 'local-name' }, workspaces[1]] }
    }
    try {
      await page.evaluate(() => window.workspaceChanged())
      await page.click('#repoBtn')
      await until(() => page.$eval('.menu', (el) => el.textContent.includes('local-choice')), 'local choice usable before remote lookup', 1000)
      release()
      await new Promise((r) => setTimeout(r, 100))
      if (await page.$eval('.menu', (el) => el.textContent.includes('local-name'))) throw new Error('picker moved while open')
      await page.keyboard.press('Escape')
      await page.evaluate(() => window.workspaceChanged())
      await page.click('#repoBtn')
      await until(() => page.$eval('.menu', (el) => el.textContent.includes('local-name')), 'names shown on next open', 1000)
      if (lookups !== 1) throw new Error('name requests: ' + lookups)
    } finally {
      release()
      handlers['repo.resolve'] = resolve
      await page.keyboard.press('Escape')
    }
  })
  await step('the picker leaves out a plain folder workspace, keeps every other row and the one open now (issue 51)', async () => {
    const resolve = handlers['repo.resolve']
    const bot = path.join(root, 'bot-home')
    mkdirSync(bot, { recursive: true })
    let plain = true
    let focused = repo
    const rows = (named) => [
      { id: 'w-app', kind: 'worktree', path: repo, branch: 'main', ...(named ? { repoName: 'app', main: true } : {}) },
      { id: 'w-other', kind: 'worktree', path: repo2, branch: 'topic', ...(named ? { repoName: 'app', main: false } : {}) },
      { id: 'w-bot', kind: 'folder', path: bot, name: 'bot-home', ...(plain ? { plain: true } : {}) },
      { id: 'w-holder', kind: 'folder', path: root, name: 'holder-folder' },
      { id: 'w-sub', kind: 'folder', path: path.join(repo, 'sub'), name: 'sub-of-app', ...(named ? { repoName: 'app', main: false } : {}) }
    ]
    handlers['repo.resolve'] = async ({ focusOnly }) => ({ focused, workspaces: rows(!focusOnly) })
    const items = () => page.$$eval('.menu button', (b) => b.map((e) => e.textContent.trim()))
    const reopen = async () => {
      await page.keyboard.press('Escape')
      await page.evaluate(() => window.workspaceChanged())
      await new Promise((r) => setTimeout(r, 300))
      await page.click('#repoBtn')
      await until(() => page.$('.menu'), 'menu')
      await new Promise((r) => setTimeout(r, 300))
      return items()
    }
    try {
      let list = await reopen() // the quick list, drawn before names come
      if (list.some((x) => x.includes('bot-home'))) throw new Error('plain folder in the quick menu: ' + JSON.stringify(list))
      list = await reopen() // the named list
      if (list.some((x) => x.includes('bot-home'))) throw new Error('plain folder in the named menu: ' + JSON.stringify(list))
      for (const want of ['main', 'topic', 'holder-folder', 'sub-of-app', 'Follow focused workspace'])
        if (!list.some((x) => x.includes(want))) throw new Error(`row ${want} missing: ` + JSON.stringify(list))
      // the focused workspace is the plain folder: its row stays (it is the one open now)
      focused = bot
      await until(async () => (await reopen()).some((x) => x.includes('bot-home')), 'focused plain folder keeps its row', 4000)
      // it became a repository (git init): shown again without a restart
      focused = repo
      await reopen()
      plain = false
      await until(async () => (await reopen()).some((x) => x.includes('bot-home')), 'a folder made a repository is shown again', 4000)
    } finally {
      handlers['repo.resolve'] = resolve
      await page.keyboard.press('Escape')
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'back on app')
    }
  })
  await step('the picker keeps worktree groups across a focus check', async () => {
    const resolve = handlers['repo.resolve']
    let quick = false, named = false, release
    const held = new Promise((r) => { release = r })
    handlers['repo.resolve'] = async ({ focusOnly }) => {
      if (focusOnly) quick = true
      else if (named) await held
      else named = true
      return { focused: repo, workspaces: [repo, repo2].map((p, i) => ({
        kind: 'worktree', path: p, branch: i ? 'topic' : 'main', ...(focusOnly ? {} : { repoName: 'grouped-repo', main: !i })
      })) }
    }
    try {
      await page.evaluate(() => window.workspaceChanged())
      await page.click('#repoBtn')
      await until(() => named, 'first named list')
      await page.keyboard.press('Escape')
      quick = false
      await switchFocus(repo)
      await until(() => quick, 'focus check')
      await page.click('#repoBtn')
      await until(() => page.$eval('.menu', (el) => el.textContent.includes('main folder')), 'stable group on reopen', 1200)
    } finally {
      release()
      handlers['repo.resolve'] = resolve
      await page.keyboard.press('Escape')
    }
  })
  await step('staging a hunk supersedes an older background status read', async () => {
    const git = handlers.git
    let release, waiting = false
    const held = new Promise((r) => { release = r })
    const staged = '#main [data-path="f1.txt"][data-staged="1"]'
    try {
      await page.click('#main [data-path="f1.txt"]')
      await until(() => page.$('.sheet .hunk-btn, .sheet [aria-label="Stage file"]'), 'stage actions')
      handlers.git = async (input) => {
        const answer = await git(input)
        if (input.op === 'status' && !waiting) {
          waiting = true
          await held
        }
        return answer
      }
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await until(() => waiting, 'old status held')
      // A hovered button temporarily moves its title to data-tip.
      await page.$$eval('.sheet .hunk-btn, .sheet [aria-label="Stage file"]', (buttons) => (buttons.find((b) => b.textContent.trim() === 'Stage') || buttons[0]).click())
      await until(() => page.$(staged), 'staged file drawn before old status returns', 2000)
      release()
      await new Promise((r) => setTimeout(r, 150))
      if (!await page.$(staged)) throw new Error('old status reverted the staged file')
    } finally {
      release()
      handlers.git = git
      await page.keyboard.press('Escape')
      g('restore', '--staged', '--', 'f1.txt')
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
      await until(() => page.$('#main [data-path="f1.txt"][data-staged="0"]'), 'restore unstaged fixture')
    }
  })
  const withPreview = async (body, { pinned = true } = {}) => {
    const saved = await page.evaluate((p, pinned, other) => {
      const view = (path) => 'gitx.view.' + path.replace(/\\/g, '/').toLowerCase()
      const keys = ['gitx.pinnedRepo', 'gitx.snap.' + p, 'gitx.lastRepo', 'gitx.snap.' + other,
        'gitx.tab', view(p), view(other), 'gitx.identityProfiles', 'gitx.reviewsCache', 'gitx.configScope']
      const saved = keys.map((key) => [key, localStorage.getItem(key)])
      localStorage.setItem(keys[0], JSON.stringify(pinned ? p : null))
      localStorage.setItem(keys[1], JSON.stringify({ repo: p, status: { toplevel: p, branch: 'preview' } }))
      localStorage.setItem(keys[2], JSON.stringify(p))
      window.__orcaRequest = () => new Promise(() => {}) // the page about to go asks nothing more: a late read of it would be counted as the new page's
      return saved
    }, repo, pinned, repo2)
    try {
      await body()
    } finally {
      await page.evaluate((saved) => {
        for (const [key, value] of saved) {
          if (value === null) localStorage.removeItem(key)
          else localStorage.setItem(key, value)
        }
      }, saved)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#main textarea'), 'back to following app')
    }
  }
  await step('Changes draws before refs, and late refs cannot unlock a different project', () => withPreview(async () => {
    const release = gate('refs', repo)
    const git = handlers.git
    const reads = []
    let other
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => heldState.refs === 'asked' && page.$('#main textarea'), 'Changes before refs')
      if (!await page.$('.branch-chip[aria-disabled="true"]')) throw new Error('branch picker active without refs')
      await page.evaluate(() => { window.draftBox = document.querySelector('#main textarea') })
      release()
      await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'branch picker ready')
      if (!await page.evaluate(() => window.draftBox === document.querySelector('#main textarea'))) throw new Error('refs replaced Changes')

      const late = gate('refs', repo)
      try {
        await refresh()
        await until(() => heldState.refs === 'asked' && page.$('.branch-chip[aria-disabled="true"]'), 'app refs held')
        handlers.git = (input) => {
          if (input.repo === repo2 && input.op === 'status') reads.push(input.args?.fresh)
          return git(input)
        }
        other = gate('refs', repo2)
        focusedRepo = repo2
        await refresh()
        await until(() => reads.length && heldState.refs === 'asked' && page.evaluate(() =>
          document.querySelector('#repoName').textContent === 'other' && document.querySelector('.branch-chip')?.getAttribute('aria-disabled') === 'true'), 'fresh status on first visit')
        if (reads[0] !== true) throw new Error('Refresh used speculative status')
        late()
        await until(() => late.answered, 'old refs returned')
        await new Promise((r) => setTimeout(r, 150))
        if (!await page.$('.branch-chip[aria-disabled="true"]')) throw new Error('old refs enabled the new picker')
        other()
        await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'new picker ready')
      } finally {
        late()
      }
    } finally {
      release()
      other?.()
      handlers.git = git
      focusedRepo = repo
    }
  }, { pinned: false }))
  const visitTab = (name) => page.evaluate((name) => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes(name)).click(), name)
  await step('a tag named like the checked-out branch opens History without retries', () => withPreview(async () => {
    const git = handlers.git
    let refs = 0, logs = 0
    for (const cmd of [['branch', 'side'], ['tag', 'side', 'HEAD~1']]) g(...cmd)
    await git({ repo, op: 'tagCreate', args: { name: 'main' } })
    handlers.git = (input) => {
      if (input.repo === repo && input.op === 'refs') refs++
      if (input.repo === repo && input.op === 'log') logs++
      return git(input)
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'ambiguous branch ready')
      await visitTab('History')
      await until(() => page.$('#main .commit-row .current[data-ref="heads/main"]'), 'disambiguated HEAD')
      await visitTab('Branches')
      await until(() => page.$('#main .item.current[data-drag-ref="heads/main"]'), 'disambiguated local branch')
      if (refs !== 1 || logs !== 1) throw new Error(`unexpected reads: refs ${refs}, log ${logs}`)
      const menuOf = async (ref) => {
        await page.evaluate((r) => document.querySelector(`#main .item[data-drag-ref="${r}"] [title="More"]`).click(), ref)
        await until(() => page.$('.menu button'), 'menu of ' + ref)
        const text = await page.$$eval('.menu button', (b) => b.map((x) => x.textContent.trim()))
        await page.keyboard.press('Escape')
        await until(async () => !(await page.$('.menu')), 'menu closed')
        return text.join(' | ')
      }
      const own = await menuOf('heads/main')
      if (/Checkout|Delete|Merge|Rebase/.test(own) || !/Push/.test(own)) throw new Error('menu of the checked-out branch: ' + own)
      const other = await menuOf('heads/side')
      if (!/Checkout/.test(other) || !/Delete/.test(other)) throw new Error('menu of another branch: ' + other)
      await page.evaluate(() => document.querySelector('#main .item[data-drag-ref="heads/side"] [title="More"]').click())
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent.trim().startsWith('Merge request')); b?.click(); return !!b }), 'merge request submenu')
      await until(() => page.$$eval('.menu button', (b) => b.some((x) => /^main → side\W*$/.test(x.textContent.trim()))), 'a merge request takes the branch name alone')
      await page.keyboard.press('Escape')
      // the graph's labels are short: what is asked for is still the branch
      const merges = []
      const counted = handlers.git
      handlers.git = (input) => (input.op === 'merge' ? (merges.push(input.args.ref), '') : counted(input))
      await visitTab('History')
      await until(() => page.$('#main .commit-row [data-ref="heads/side"]'), 'label of the other branch')
      await until(async () => (await page.evaluate(() => { const p = document.querySelector('#main .commit-row [data-ref="heads/side"]')?.closest('.ref-more-pop'); if (p?.hidden) p.previousSibling.click() }), await page.evaluate(() => { const l = document.querySelector('#main .commit-row [data-ref="heads/side"]'); const r = l.getBoundingClientRect(); l.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })) }), page.$('.menu button')), 'menu of the label') // three or more labels: open "+N" first, then right-click the label in its list // again when the rows were drawn anew under it
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => /side.*→ main/.test(x.textContent)); b?.click(); return !!b }), 'merge from the label')
      await until(() => page.evaluate(() => { const b = document.querySelector('form.dialog .btn.primary'); b?.click(); return !!b }), 'merge dialog')
      await until(() => merges.length, 'merge asked for')
      if (merges[0] !== 'heads/side') throw new Error('merged ' + merges[0])
    } finally {
      handlers.git = git
      for (const cmd of [['tag', '-d', 'side'], ['branch', '-D', 'side']]) g(...cmd)
      await git({ repo, op: 'tagDelete', args: { name: 'main' } })
    }
  }))
  await step('a remote branch named like a local one: each label merges its own commit', () => withPreview(async () => {
    const git = handlers.git
    const rev = (ref) => execFileSync('git', ['-C', repo, 'rev-parse', ref], { encoding: 'utf8' }).trim()
    g('branch', 'origin/twin', 'HEAD~1')
    g('update-ref', 'refs/remotes/origin/twin', 'HEAD~2')
    const merges = []
    handlers.git = (input) => (input.op === 'merge' ? (merges.push(input.args.ref), '') : git(input))
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'panel ready')
      await visitTab('History')
      for (const [ref, kind, at] of [['remotes/origin/twin', 'remote', 'HEAD~2'], ['heads/origin/twin', 'branch', 'HEAD~1']]) {
        const label = `#main .commit-row [data-ref="${ref}"][data-kind="${kind}"][data-drop-ref="${ref}"]`
        await until(() => page.$(label), 'label ' + ref)
        await until(async () => (await page.click(label, { button: 'right' }), page.$('.menu button')), 'menu of the label')
        await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => /twin.*→/.test(x.textContent)); b?.click(); return !!b }), 'merge from the label')
        await until(() => page.evaluate(() => { const b = document.querySelector('form.dialog .btn.primary'); b?.click(); return !!b }), 'merge dialog')
        await until(() => merges.length, 'merge asked for')
        const asked = merges.pop()
        if (rev(asked) !== rev(at)) throw new Error(`the ${kind} label merged ${asked}`)
        await until(async () => !(await page.$('form.dialog')), 'dialog closed')
      }
      // another branch dropped on the remote one: a local copy is checked out first, then merged into
      g('branch', 'topic', 'HEAD~1')
      const asked = []
      handlers.git = (input) => (['checkout', 'merge'].includes(input.op) ? (asked.push([input.op, input.args.ref, !!input.args.track].join(' ')), input.op === 'merge' ? '' : git(input)) : git(input))
      const dropTopic = async () => {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'panel ready again')
        await visitTab('History')
        await until(async () => (await page.$('#main [data-drag-ref="topic"]')) && page.$('#main [data-drop-ref="remotes/origin/twin"]'), 'both labels')
        await page.evaluate(() => {
          const [from, to] = [document.querySelector('#main [data-drag-ref="topic"]'), document.querySelector('#main [data-drop-ref="remotes/origin/twin"]')]
          const opt = { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: 40, clientY: 40 }
          from.dispatchEvent(new DragEvent('dragstart', opt))
          to.dispatchEvent(new DragEvent('drop', opt))
          from.dispatchEvent(new DragEvent('dragend', opt))
        })
        await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => /^Checkout .* then merge/.test(x.textContent)); b?.click(); return !!b }), 'switch and merge offered')
      }
      await dropTopic()
      await until(() => asked.length || page.evaluate(() => { document.querySelector('form.dialog .btn.primary')?.click() }), 'switch asked for')
      await until(() => asked.length > 1 || page.evaluate(() => { const d = document.querySelector('form.dialog'); if (/Merge/.test(d?.textContent)) d.querySelector('.btn.primary').click() }), 'merge asked for after it')
      if (asked.join() !== 'checkout remotes/origin/twin true,merge topic false') throw new Error('asked for ' + asked.join())
      if (rev('HEAD') !== rev('refs/remotes/origin/twin')) throw new Error('the local copy is not at the remote commit')
      // the local copy and the remote went separate ways: Cancel in that question ends it, nothing is merged
      const far = execFileSync('git', ['-C', repo, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'there'], { encoding: 'utf8' }).trim()
      g('update-ref', 'refs/remotes/origin/twin', far)
      g('commit', '-q', '--allow-empty', '-m', 'here')
      asked.length = 0
      await dropTopic()
      await until(() => page.$('form.dialog select'), 'what to do with the local copy')
      await page.evaluate(() => [...document.querySelectorAll('form.dialog .btn')].find((b) => b.textContent.trim() === 'Cancel').click())
      await new Promise((r) => setTimeout(r, 500))
      if (asked.length || (await page.$('form.dialog'))) throw new Error('went on after Cancel: ' + asked.join())
    } finally {
      handlers.git = git
      g('switch', '-q', 'main')
      for (const b of ['topic', 'twin']) try { g('branch', '-D', b) } catch {}
      g('branch', '-D', 'origin/twin')
      g('update-ref', '-d', 'refs/remotes/origin/twin')
    }
  }))
  await step('Amend: the last message, read late, never replaces what was typed meanwhile', () => withPreview(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'panel ready')
    await visitTab('Changes')
    await until(() => page.$('.commit-box textarea'), 'commit box')
    const amend = () => until(() => page.evaluate(() => {
      const box = [...document.querySelectorAll('.commit-box label.check')].find((l) => l.textContent.includes('Amend last commit'))
      box?.querySelector('input').click()
      return !!box
    }), 'Amend box')
    const value = () => page.$eval('.commit-box textarea', (x) => x.value)
    const type = (text) => page.$eval('.commit-box textarea', (x, text) => { x.value = text; x.dispatchEvent(new Event('input', { bubbles: true })) }, text)
    const asked = gate('lastMessage', repo)
    try {
      await amend()
      await until(() => heldState.lastMessage === 'asked', 'last message asked for')
      await type('mine')
    } finally {
      asked()
    }
    await until(() => heldState.lastMessage !== 'asked', 'last message answered')
    await new Promise((r) => setTimeout(r, 200))
    if ((await value()) !== 'mine') throw new Error('typed text replaced by: ' + (await value()))
    await amend() // off
    await type('')
    await amend()
    await until(async () => (await value()) === g('log', '-1', '--format=%B').trim(), 'the last message, when nothing was typed')
    await amend()
    await type('')
    // Amend belongs to the project it was ticked in
    const late = gate('lastMessage', repo)
    await amend()
    await until(() => heldState.lastMessage === 'asked', 'last message asked for again')
    try {
      await switchFocus(repo2)
      await until(() => page.$eval('#repoName', (e) => e.textContent === 'other'), 'the other project')
      await visitTab('Changes')
      await until(() => page.$('.commit-box textarea'), 'its commit box')
    } finally {
      late()
    }
    await new Promise((r) => setTimeout(r, 300))
    const left = await page.evaluate(() => [document.querySelector('.commit-box input[type=checkbox]').checked, document.querySelector('.commit-box textarea').value])
    await visitTab('History')
    await until(() => page.$('#main .commit-row'), 'its History')
    await visitTab('Changes') // drawn again: also what was kept, not only what the old box shows
    await until(() => page.$('.commit-box textarea'), 'its commit box again')
    left.push(await page.$eval('.commit-box textarea', (x) => x.value))
    if (left.some(Boolean)) throw new Error('Amend went along to the other project: ' + JSON.stringify(left))
    await switchFocus(repo)
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'back to app')
  }, { pinned: false }))
  await step('Settings shows loading rows at once when Git takes a while', () => withPreview(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'panel ready')
    await visitTab('History')
    await until(() => page.$('#main .commit-row'), 'history')
    const go = gate('configList', repo)
    try {
      await visitTab('Settings')
      await until(() => page.$('#main .skeleton-list'), 'loading rows')
    } finally {
      go()
    }
    await until(() => page.$('#main .segmented'), 'the settings')
  }))
  await step('a persistent refs mismatch waits for a changed refs signature or Refresh', () => withPreview(async () => {
    const git = handlers.git
    const old = g('rev-parse', 'HEAD^')
    let reads = 0, fresh = 0, retries = 0, polls = 0, moved = false, fixed = false, ahead = 1
    handlers.git = async (input) => {
      const out = await git(input)
      if (input.repo !== repo) return out
      if (input.op === 'status') {
        if (input.args?.fresh) retries++
        else polls++
        return { ...out, ahead, refsSig: moved ? 'after' : 'before' }
      }
      if (input.op !== 'refs') return out
      reads++
      if (input.args?.fresh) fresh++
      return fixed ? out : { ...out, local: out.local.map((b) => b.current ? { ...b, name: 'heads/main', hash: old } : b) }
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => retries === 1 && reads === 3 && page.$('.branch-chip[aria-disabled="true"]'), 'mismatched commit rejected')
      const before = polls
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await until(() => polls > before, 'unchanged status poll')
      await visitTab('Branches')
      await until(() => page.$eval('#main .empty', (el) => el.textContent.includes('Could not read this repository')), 'Branches read error')
      ahead = 2
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await until(() => page.$eval('[data-op="push"] .tb-count', (el) => el.textContent.includes('2')), 'poll without a ref change')
      if (reads !== 3 || fresh !== 2 || retries !== 1) throw new Error('unexpected retries for unchanged refs')
      moved = true
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await until(() => retries === 2 && reads === 6 && fresh === 4, 'one more bounded retry')
      fixed = true
      await refresh()
      await until(() => page.$('#main .item.current[data-drag-ref="main"]'), 'Refresh recovered refs')
      if (reads !== 7) throw new Error('unexpected refs reads after Refresh')
    } finally {
      handlers.git = git
    }
  }))
  await step('History cannot offer branch actions when both refs reads fail', () => withPreview(async () => {
    const git = handlers.git
    const release = gate('refs', repo)
    let reads = 0
    handlers.git = (input) => {
      if (input.repo === repo && input.op === 'refs') {
        reads++
        throw new Error('refs unavailable')
      }
      return git(input)
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => heldState.refs === 'asked' && page.$('#main textarea'), 'Changes ready')
      await visitTab('History')
      release()
      await until(() => page.$eval('#main .empty', (el) => el.textContent.includes('Could not read this repository')), 'History read error', 2500)
      if (reads !== 2 || await page.$('#main .commit-row, .branch-chip:not([aria-disabled="true"])')) throw new Error('unbounded retry or live controls without refs')
    } finally {
      release()
      handlers.git = git
    }
  }))
  await step('Branches catches up once when status predates both refs reads', () => withPreview(async () => {
    const git = handlers.git
    const statuses = [], refs = []
    handlers.git = async (input) => {
      const out = await git(input)
      if (input.repo !== repo) return out
      if (input.op === 'refs') refs.push(input.args?.fresh)
      if (input.op === 'status') {
        statuses.push(input.args?.fresh)
        if (statuses.length === 1) return { ...out, branch: 'previous' }
      }
      return out
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#main textarea'), 'Changes ready')
      await visitTab('Branches')
      await until(() => page.$('#main .item.current[data-drag-ref="main"]'), 'new current branch', 2500)
      if (statuses.length !== 2 || !statuses[1] || refs.length !== 2 || !refs[1] ||
          !await page.$eval('.branch-chip:not([aria-disabled="true"])', (el) => el.textContent.includes('main'))) throw new Error('expected one fresh refs and status retry')
    } finally {
      handlers.git = git
    }
  }))
  await step('an unchanged poll installs refs after a failed status catch-up', () => withPreview(async () => {
    const git = handlers.git
    let reads = 0, retries = 0, polls = 0
    handlers.git = async (input) => {
      if (input.repo !== repo) return git(input)
      if (input.op === 'status') {
        if (input.args?.fresh) {
          if (++retries === 1) throw new Error('temporary status failure')
        } else polls++
      }
      const out = await git(input)
      if (input.op !== 'refs' || ++reads > 2) return out
      return { ...out, local: out.local.map((b) => b.current ? { ...b, name: 'previous', branch: 'previous' } : b) }
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => retries === 1 && page.$('.branch-chip[aria-disabled="true"]'), 'failed status catch-up')
      if (reads !== 2) throw new Error('unexpected refs retry before poll')
      const before = polls
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await until(() => polls > before && page.$('.branch-chip:not([aria-disabled="true"])'), 'next poll installed refs', 2500)
      if (reads !== 3 || retries !== 1) throw new Error('expected one new refs read on poll')
    } finally {
      handlers.git = git
    }
  }))
  await step('Reflog commit uses the new repository’s local branches before visiting History', () => withPreview(async () => {
    const git = handlers.git
    handlers.git = async (input) => {
      const out = await git(input)
      const name = input.repo === repo ? 'feature/first' : 'feature/second'
      if (input.op === 'refs') return { ...out, local: [...out.local, { name }] }
      if (input.op === 'commitShow' && input.repo === repo2) return { ...out, refs: ['feature/first', 'feature/second'] }
      return out
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'first repository ready')
      await visitTab('History')
      await until(() => page.$('#main .commit-row'), 'first History')
      await visitTab('Changes')
      await page.evaluate((p) => localStorage.removeItem('gitx.view.' + p.replace(/\\/g, '/').toLowerCase()), repo2)
      focusedRepo = repo2
      await refresh()
      await until(() => page.evaluate(() => document.querySelector('#repoName').textContent === 'other' &&
        !!document.querySelector('.branch-chip:not([aria-disabled="true"])')), 'other repository ready')
      await visitTab('Reflog')
      await until(() => page.$('#main .item .rk'), 'reflog ready')
      await page.click('#main .item .rk')
      await until(() => page.$('.sheet .detail .ref'), 'commit labels')
      if (!await page.$('.sheet [data-ref="feature/second"][data-kind="branch"]') ||
          !await page.$('.sheet [data-ref="feature/first"][data-kind="remote"]')) throw new Error('wrong repository’s local names')
    } finally {
      handlers.git = git
      focusedRepo = repo
    }
  }, { pinned: false }))
  for (const change of ['failure', 'commit', 'same-commit switch', 'attach', 'detach']) {
    await step(`Changes retries refs once after a ${change} and Branches agrees with status`, () => withPreview(async () => {
      const git = handlers.git
      const reads = []
      handlers.git = async (input) => {
        const out = await git(input)
        if (input.repo !== repo) return out
        if (input.op === 'status' && change === 'detach') return { ...out, branch: null }
        if (input.op !== 'refs') return out
        reads.push(input.args?.fresh)
        if (reads.length === 1 && change === 'failure') throw new Error('temporary refs failure')
        const local = out.local.map((b) => {
          if (!b.current) return b
          if (reads.length === 1) {
            if (change === 'commit') return { ...b, hash: g('rev-parse', 'HEAD^') }
            if (change === 'same-commit switch') return { ...b, name: 'previous', branch: 'previous' }
            if (change === 'attach') return { ...b, current: false }
          } else if (change === 'detach') return { ...b, current: false }
          return b
        })
        return { ...out, local }
      }
      try {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'picker recovered')
        if (reads.length !== 2 || !reads[1]) throw new Error('expected one fresh refs retry')
        await visitTab('Branches')
        await until(() => page.$('#main [data-drag-ref="main"]'), 'branches ready')
        const current = await page.$$eval('#main .item.current', (rows) => rows.map((r) => r.dataset.dragRef))
        if (change === 'detach' ? current.length : current.length !== 1 || current[0] !== 'main') throw new Error('wrong current branch')
      } finally {
        handlers.git = git
      }
    }))
  }
  await step('refs retries stop after one fresh read and an unchanged poll recovers the picker', () => withPreview(async () => {
    const git = handlers.git
    let reads = 0, logs = 0
    handlers.git = async (input) => {
      if (input.repo === repo && input.op === 'refs' && ++reads <= 2) throw new Error('temporary refs failure')
      const out = await git(input)
      if (input.repo === repo && input.op === 'log') logs++
      return out
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => logs && page.$('#main textarea'), 'History read ahead while Changes remains usable')
      if (reads !== 2 || !await page.$('.branch-chip[aria-disabled="true"]')) throw new Error('unexpected refs retry count or picker state')
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await until(() => page.$('.branch-chip:not([aria-disabled="true"])'), 'unchanged poll recovered refs', 2500)
      await visitTab('History')
      await until(() => page.$('#main .commit-row'), 'warmed History')
      if (reads !== 3 || logs !== 1) throw new Error(`History did not reuse the recovered refs and first page: refs ${reads}, log ${logs}`)
    } finally {
      handlers.git = git
    }
  }))
  for (const trigger of ['poll', 'fetch']) {
    await step(`${trigger} discards an in-flight History page when only refs changed`, () => withPreview(async () => {
      const git = handlers.git
      let release, moved = false, updated = false, logs = 0
      const held = new Promise((resolve) => { release = resolve })
      handlers.git = async (input) => {
        if (input.repo !== repo) return git(input)
        if (input.op === 'fetch') return {}
        const out = await git(input)
        if (input.op === 'status' && moved) return { ...out, refsSig: 'new tag' }
        if (input.op === 'refs' && moved) updated = true
        if (input.op !== 'log') return out
        if (++logs === 1) await held
        else return [{ ...out[0], refs: [...out[0].refs, 'tag: newly-added'] }, ...out.slice(1)]
        return out
      }
      try {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await until(() => logs === 1, 'idle page held')
        moved = true
        if (trigger === 'poll') await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        else await clickCurrent('#toolbar [data-op="fetch"]')
        await until(() => updated, 'refs read after change', 2500)
        await visitTab('History')
        const tagged = () => page.$('#main .commit-row [data-ref="newly-added"]')
        await until(tagged, 'replacement page before old answer', 2500)
        release()
        await visitTab('Changes')
        await until(() => page.$('#main textarea'), 'Changes again')
        await visitTab('History')
        await until(tagged, 'late answer did not replace the new page')
        if (logs !== 2) throw new Error(`expected two first pages, got ${logs}`)
      } finally {
        release()
        handlers.git = git
      }
    }))
  }
  await step('a late server list redraws the reopened picker with its own rows', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    const servers = handlers['servers.repos']
    const release = gate('servers.repos', undefined)
    const first = { id: 'a', kind: 'worktree', path: repo, branch: 'first-row' }
    let workspaces = [first]
    handlers['repo.resolve'] = async () => ({ focused: repo, workspaces })
    handlers['servers.repos'] = async () => ({ repos: [{ path: 'ssh://test/project', name: 'server-row' }] })
    const menuHas = (row) => page.evaluate((s) => document.querySelector('.menu')?.textContent.includes(s), row)
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#main textarea'), 'app ready')
      await picker.openPicker()
      await until(() => heldState['servers.repos'] === 'asked' && menuHas('first-row'), 'server lookup held')
      await page.keyboard.press('Escape')
      workspaces = [{ id: 'b', kind: 'worktree', path: repo2, branch: 'second-row', repoName: 'new-group' }]
      await page.evaluate(() => window.workspaceChanged())
      await picker.openPicker()
      await until(() => menuHas('new-group'), 'new group on reopen')
      release()
      await until(() => menuHas('server-row'), 'server row added')
      if (!await menuHas('new-group') || !await menuHas('second-row') || await menuHas('first-row')) throw new Error('old picker rows restored')
    } finally {
      release()
      handlers['repo.resolve'] = resolve
      handlers['servers.repos'] = servers
      await page.keyboard.press('Escape')
    }
  }, { pinned: false }))
  await step('a partial inbox backs off across 15-second polls, then retries', () => withPreview(async () => {
    const script = await page.evaluateOnNewDocument(() => {
      const interval = window.setInterval
      const timers = []
      window.setInterval = (fn, ms, ...args) => ms === 15000 ? timers.push(fn) : interval(fn, ms, ...args)
      const timeout = window.setTimeout
      window.setTimeout = (fn, ms, ...args) => {
        if (ms === 4000 && fn.name === 'pollReviews') return void (window.firstPoll = fn)
        return timeout(fn, ms, ...args)
      }
      const now = Date.now
      let elapsed = 0
      Date.now = () => now() + elapsed
      window.tickPoll = () => {
        elapsed += 15000
        for (const fn of timers) fn()
        return window.reviewReads.length
      }
    })
    try {
      fakeReviews.scanFailed = true
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#main textarea'), 'app ready')
      await page.evaluate(() => window.firstPoll())
      await until(() => page.$('#tabs .tb-reviews'), 'partial list rendered')
      const counts = await page.evaluate(() => Array.from({ length: 4 }, () => window.tickPoll()))
      if (counts.join() !== '1,1,1,2') throw new Error('inbox reads by poll: ' + counts)
    } finally {
      delete fakeReviews.scanFailed
      await page.removeScriptToEvaluateOnNewDocument(script.identifier)
    }
  }))
  const interruptStartup = async () => {
    const check = handlers['repo.check']
    const inside = gate('repo.inside', repo)
    const fail = gate('repo.check', repo2)
    handlers['repo.check'] = async () => { throw new Error('path refused while hidden') }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => heldState['repo.inside'] === 'asked' && page.$('body.is-loading-repo .repo-loading'), 'startup preview')
      await openPath(picker, repo2)
      await until(() => heldState['repo.check'] === 'asked', 'path check held')
      await setShown(false)
      fail()
      await until(() => page.$eval('#toasts', (e) => e.textContent.includes('path refused while hidden')), 'path failed')
      inside()
      await until(() => heldState['repo.inside'] === 'answered', 'superseded lookup returned')
      if (!await page.$('.repo-loading')) throw new Error('preview replaced while hidden')
    } finally {
      fail()
      inside()
      handlers['repo.check'] = check
    }
  }
  await step('showing the sidebar resumes a pinned preview after Open path failed while hidden', () => withPreview(async () => {
    await interruptStartup()
    await setShown(true)
    await until(() => page.$('#main [data-path="f1.txt"][data-staged="0"]'), 'live changes after showing the sidebar')
    if ((await savedPin()) !== repo) throw new Error('lost the pin')
  }))
  const showStartupOnce = async ({ focus = false, tab = false } = {}) => {
    const resolve = handlers['repo.resolve']
    const release = gate('repo.resolve', true)
    let reads = 0
    handlers['repo.resolve'] = async (input) => input.focusOnly && ++reads === 1 ? null : resolve(input)
    try {
      await setShown(true)
      await until(() => heldState['repo.resolve'] === 'asked', 'startup lookup held')
      if (focus) await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      release()
      if (focus) {
        await until(() => page.$('#main textarea'), 'later focus supersedes failed lookup', 2000)
        // The deliberately refused path from interruptStartup may still have its own toast.
        if (await page.$eval('#toasts', (el) => el.textContent.includes('Could not read this repository'))) throw new Error('superseded failure shown')
      } else await until(() => tab ? page.$('#toasts .toast.error') :
        page.$eval('#main .empty', (el) => el.textContent.includes('Could not read this repository')), 'resumed startup error')
      // Let any focus lookup queued by the same visibility event run.
      await page.evaluate(() => new Promise((done) => setTimeout(done, 0)))
      if (reads !== (focus ? 2 : 1)) throw new Error('focus lookups on show: ' + reads)
    } finally {
      release()
      handlers['repo.resolve'] = resolve
    }
  }
  await step('showing a sidebar resumes startup once and a later focus rechecks once', () => withPreview(async () => {
    await interruptStartup()
    await showStartupOnce({ focus: true })
  }, { pinned: false }))
  await step('window focus during startup rechecks before reading the first live status', () => withPreview(async () => {
    const previous = focusedRepo
    const release = gate('repo.inside', repo)
    try {
      focusedRepo = repo
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => heldState['repo.inside'] === 'asked', 'startup resolved app')
      focusedRepo = repo2
      await page.evaluate(() => {
        const toolbar = document.querySelector('#toolbar')
        const record = () => {
          if (toolbar.querySelector('[data-op="push"]')?.disabled === false) {
            window.firstLiveRepo = document.querySelector('#repoName').textContent
            observer.disconnect()
          }
        }
        const observer = new MutationObserver(record)
        observer.observe(toolbar, { childList: true, subtree: true, attributeFilter: ['disabled'] })
        record()
        window.dispatchEvent(new Event('focus'))
      })
      release()
      await until(() => page.evaluate(() => document.querySelector('#toolbar [data-op="push"]')?.disabled === false),
        'live status before the focus poll', 2500)
      // The path focused first may have been read once while it was still being checked; that answer is never shown:
      // the first status to go live (the first moment Push is enabled) is the new focus's.
      if (!await page.evaluate((p, old) => {
        const reads = window.statusReads || []
        return window.firstLiveRepo === 'other' && reads.filter((r) => r !== old)[0] === p && reads.filter((r) => r === old).length <= 1 && document.querySelector('#repoName').textContent === 'other'
      }, repo2, repo))
        throw new Error('wrong startup repository')
    } finally {
      release()
      focusedRepo = previous
    }
  }, { pinned: false }))
  await step('showing a sidebar hidden at boot wakes the parked startup lookup just once', () => withPreview(async () => {
    const script = await page.evaluateOnNewDocument(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    })
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('.repo-loading'), 'startup parked while hidden')
      await showStartupOnce()
    } finally {
      await page.removeScriptToEvaluateOnNewDocument(script.identifier)
    }
  }, { pinned: false }))
  await step('a startup exception is reported once without an immediate retry', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    let reads = 0
    // A rejected request is handled inside resolveRepo. A malformed answer throws past it.
    handlers['repo.resolve'] = async () => { reads++; return null }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#toasts .toast.error'), 'startup error')
      if (!await page.evaluate(() => {
        const refresh = document.querySelector('#toolbar [data-op="refresh"]')
        return !document.querySelector('body.is-loading-repo, .repo-loading, .skeleton-chip') &&
          document.querySelector('#main .empty')?.textContent.includes('Could not read this repository') &&
          refresh && !refresh.disabled && getComputedStyle(refresh).pointerEvents !== 'none'
      })) throw new Error('startup did not replace the preview with a read error and Refresh')
      if (reads !== 1) throw new Error('startup lookups: ' + reads)
    } finally {
      handlers['repo.resolve'] = resolve
    }
    await clickCurrent('#toolbar [data-op="refresh"]')
    await until(() => page.$('#main [data-path="f1.txt"][data-staged="0"]'), 'live changes after retry')
  }))
  for (const failure of ['malformed', 'rejected', 'unresolved']) {
    await step('Follow keeps a preview read-only after a ' + failure + ' startup answer', () => withPreview(async () => {
      const resolve = handlers['repo.resolve']
      const previous = focusedRepo
      // Run the status and review timers before the independent five-second focus check.
      const script = await page.evaluateOnNewDocument(() => {
        const interval = window.setInterval
        window.setInterval = (fn, ms, ...args) => {
          if (ms === 4000) window.pollNow = fn
          return interval(fn, ms, ...args)
        }
        const timeout = window.setTimeout
        window.setTimeout = (fn, ms, ...args) => {
          if (ms === 4000 && fn.name === 'pollReviews') window.pollReviewsNow = fn
          return timeout(fn, ms, ...args)
        }
      })
      try {
        focusedRepo = repo2
        handlers['repo.resolve'] = async () => {
          if (failure === 'rejected') throw new Error('focus unavailable')
          if (failure === 'unresolved') return { focused: null, workspaces: [], unresolved: true, error: 'Workspace list is unavailable' }
          return null
        }
        await page.reload({ waitUntil: 'domcontentloaded' })
        await until(() => page.$('#toasts .toast.error'), 'startup error')
        await page.evaluate(async () => {
          await window.pollNow()
          window.pollReviewsNow()
          window.reviewsChanged()
          await new Promise((done) => setTimeout(done, 0))
          if (window.reviewReads?.length) throw new Error('unconfirmed review requests: ' + window.reviewReads.join())
        })
        if (!await page.evaluate(() =>
          !window.statusReads?.length &&
          document.querySelector('#main .empty')?.textContent.includes('Could not read this repository') &&
          document.querySelector('#toolbar [data-op="push"]')?.disabled &&
          document.querySelector('#toolbar [data-op="refresh"]')?.disabled === false
        )) throw new Error('unconfirmed preview became live')
        handlers['repo.resolve'] = resolve
        // A real workspace event can also confirm the very path shown in the preview.
        if (failure !== 'rejected') await refresh()
        else await switchFocus(repo)
        await until(() => page.evaluate(() => document.querySelector('#toolbar [data-op="push"]')?.disabled === false),
          'confirmed workspace is live', 3000)
        const statuses = await page.evaluate(() => window.statusReads)
        if (statuses?.[0] !== focusedRepo) throw new Error('wrong first status: ' + statuses)
      } finally {
        handlers['repo.resolve'] = resolve
        focusedRepo = previous
        await page.removeScriptToEvaluateOnNewDocument(script.identifier)
      }
    }, { pinned: false }))
  }
  const unavailable = { focused: null, workspaces: [], unresolved: true, error: 'Workspace list is unavailable' }
  const rejectFocus = async () => { throw new Error('focus unavailable') }
  const readOnly = () => page.evaluate(() => {
    const refresh = document.querySelector('#toolbar [data-op="refresh"]')
    return document.querySelector('#main .empty')?.textContent.includes('Could not read this repository') &&
      document.querySelector('#toolbar [data-op="push"]')?.disabled && refresh && !refresh.disabled &&
      getComputedStyle(refresh).pointerEvents !== 'none'
  })
  await step('reselecting the active folder tab restores live status while focus is unavailable', async () => {
    await pickScene(async () => {
      const resolve = handlers['repo.resolve']
      try {
        focusedRepo = root
        await page.evaluate(() => window.workspaceChanged())
        const tab = '#folderBar .folder-tab.on'
        const child = await page.$eval(tab + ' .folder-tab-name', (el) => el.textContent)
        handlers['repo.resolve'] = async () => unavailable
        await page.evaluate(() => window.workspaceChanged())
        await until(readOnly, 'folder child lost focus confirmation')
        const before = await page.evaluate(() => window.statusReads.length)
        await page.click(tab)
        await until(() => page.$('#main textarea'), 'live status after reselecting the active child', 2000)
        const reads = await page.evaluate((n) => window.statusReads.slice(n), before)
        if (!reads.includes(path.join(root, child))) throw new Error('no fresh status for the selected child')
        await page.evaluate(() => window.workspaceChanged())
        await until(readOnly, 'the folder still follows later workspace changes')
      } finally {
        handlers['repo.resolve'] = resolve
        focusedRepo = repo
      }
    })
  })
  await step('Follow loses confirmation during a status read and recovers on Refresh', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    const release = gate('status', repo)
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => heldState.status === 'asked', 'first status pending')
      handlers['repo.resolve'] = async () => unavailable
      await page.evaluate(() => window.workspaceChanged())
      await until(readOnly, 'read-only after focus changed', 1500)
      release()
      await until(() => heldState.status === 'answered', 'old status returned')
      handlers['repo.resolve'] = rejectFocus
      await refresh()
      await until(() => page.$('#toasts .toast.error'), 'failed retry')
      if (!await readOnly() || await page.evaluate(() => window.statusReads.length !== 1)) throw new Error('stale status became live')
      handlers['repo.resolve'] = resolve
      await refresh()
      await until(() => page.$('#main textarea'), 'live after reconfirming app')
      handlers['repo.resolve'] = rejectFocus
      await page.evaluate(() => window.workspaceChanged())
      if (!await readOnly()) throw new Error('live repository still writable')
    } finally {
      release()
      handlers['repo.resolve'] = resolve
    }
  }, { pinned: false }))
  const openSettingsDraft = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await until(() => page.$('#main textarea'), 'live app')
    await clickCurrent('#tabs .tab:last-child')
    await until(() => page.$('#main .cfg-save'), 'Settings loaded')
    await page.evaluate(() => {
      const field = document.querySelector('#main .form .field input')
      field.value = 'unfinished name'
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  await step('a failed background focus check keeps the Settings draft and open sheet read-only until recovery', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    try {
      await openSettingsDraft()
      await page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true }))
        ;[...document.querySelectorAll('.pal-item')].find((b) => b.textContent.includes('Show git commands')).click()
      })
      await until(() => page.$('.sheet .cmd-log'), 'commands sheet')
      handlers['repo.resolve'] = rejectFocus
      await page.evaluate(() => window.workspaceChanged())
      const kept = (locked) => page.evaluate((locked) =>
        document.querySelector('#main .view[data-editing] .field input')?.value === 'unfinished name' &&
        !!document.querySelector('.sheet .cmd-log') &&
        document.querySelector('#toolbar [data-op="push"]')?.disabled === locked &&
        // a sheet that covers the whole list makes the list inert on its own (round 9): that is not the lock
        !!document.querySelector('#main .cfg-save').closest('[inert]:not([data-covered])') === locked &&
        !!document.querySelector('.sheet .sheet-close').closest('[inert]') === locked &&
        !!document.querySelector('.sheet .cmd-log').closest('[inert]') === locked, locked)
      if (!await kept(true)) throw new Error('draft or sheet lost, or actions still enabled')
      // Only a real pointer press exercises hit testing through inert elements.
      const [x, y] = await page.evaluate(() => {
        const r = document.querySelector('.sheet').getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2]
      })
      await page.mouse.click(x, y)
      if (!await kept(true)) throw new Error('press inside the locked sheet lost the sheet or draft')
      handlers['repo.resolve'] = resolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => kept(false), 'draft and sheet usable again')
    } finally {
      handlers['repo.resolve'] = resolve
    }
  }, { pinned: false }))
  await step('a late Settings scope switch cannot replace a locked draft after Follow loses focus', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    await openSettingsDraft()
    const release = gate('configList', repo)
    try {
      const original = await page.evaluate(() => {
        const scope = document.querySelector('#main .segmented button.on').textContent
        window.scopeReads = []
        document.querySelector('#main .segmented button:not(.on)').click()
        window.scopeReady = Promise.all(window.scopeReads)
        delete window.scopeReads
        return scope
      })
      await until(() => heldState.configList === 'asked', 'scope change pending')
      handlers['repo.resolve'] = rejectFocus
      await page.evaluate(() => window.workspaceChanged())
      const kept = (locked) => page.evaluate((locked, scope) => {
        const draft = document.querySelector('#main .view[data-editing]')
        return draft?.querySelector('.field input')?.value === 'unfinished name' &&
          draft.inert === locked && document.querySelector('#toolbar [data-op="push"]')?.disabled === locked &&
          (locked || (!draft.classList.contains('pending') && draft.querySelector('.segmented button.on').textContent === scope))
      }, locked, original)
      await until(() => kept(true), 'Settings draft locked')
      release()
      // Wait for all scope and identity reads and their render continuations, not just the first answer.
      await page.evaluate(async () => {
        await window.scopeReady
        await new Promise((done) => setTimeout(done, 0))
      })
      if (!await kept(true)) throw new Error('late scope redraw replaced or unlocked the draft')
      handlers['repo.resolve'] = resolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => kept(false), 'draft editable again in its original scope')
    } finally {
      release()
      handlers['repo.resolve'] = resolve
    }
  }, { pinned: false }))
  await step('History reloads changed refs after Follow reconfirms the same repository', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    const git = handlers.git
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#main textarea'), 'live app')
      await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('History')).click())
      await until(() => page.$('.commit-row'), 'initial History')
      // Consume the startup refresh's stale flag before losing confirmation.
      let tag = 'before-focus-loss'
      handlers.git = async (input) => {
        const out = await git(input)
        if (input.op === 'status') return { ...out, refsSig: tag }
        if (input.op === 'log') return [{ ...out[0], refs: [...out[0].refs, 'tag: ' + tag] }, ...out.slice(1)]
        return out
      }
      await refresh()
      await until(() => page.$('.commit-row [data-ref="before-focus-loss"]'), 'settled History')
      handlers['repo.resolve'] = rejectFocus
      await page.evaluate(() => window.workspaceChanged())
      await until(readOnly, 'lost confirmation')
      tag = 'after-focus-loss'
      handlers['repo.resolve'] = resolve
      await page.evaluate(() => window.workspaceChanged())
      await until(() => page.$('.commit-row [data-ref="after-focus-loss"]'), 'new tag without manual refresh', 3000)
    } finally {
      handlers.git = git
      handlers['repo.resolve'] = resolve
    }
  }, { pinned: false }))
  await step('All loads the new repository while the previous merged page is pending', () => withPreview(async () => {
    const more = handlers['reviews.moreMerged']
    const release = gate('reviews.moreMerged', undefined, (i) => i.repo === repo && i.page === 2)
    const pages = []
    handlers['reviews.moreMerged'] = async ({ repo: p, page }) => {
      const title = path.basename(p) + ' merged ' + page
      pages.push(title)
      const number = (p === repo ? 100 : 200) + page
      return { items: [{ ...fakeReviews.items[1], state: 'merged', title, number, url: 'https://github.com/o/r/pull/' + number }], moreMerged: true }
    }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#main textarea'), 'live app')
      const reviews = () => page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('MR / PR')).click())
      await reviews()
      await clickCurrent('.rv-tabs button:last-child')
      await clickCurrent('.rv-more-btn')
      await until(() => heldState['reviews.moreMerged'] === 'asked', 'second merged page held')
      await switchFocus(repo2)
      await until(() => page.evaluate(() => document.querySelector('#repoName').textContent === 'other' && !!document.querySelector('.branch-chip')), 'live other')
      if (!await page.$('.rv-tabs')) await reviews()
      const otherShown = () => page.evaluate(() => [...document.querySelectorAll('.review-title')].some((e) => e.textContent.includes('other merged 1')))
      await until(otherShown, 'other merged page before releasing app', 2500)
      release()
      await until(() => heldState['reviews.moreMerged'] === 'answered', 'late app page returned')
      await clickCurrent('.rv-tabs button:last-child')
      await until(otherShown, 'other merged page retained')
      if (pages.join() !== 'app merged 1,other merged 1,app merged 2') throw new Error('merged pages: ' + pages)
    } finally {
      release()
      focusedRepo = repo
      handlers['reviews.moreMerged'] = more
    }
  }, { pinned: false }))
  await step('without a saved path a rejected focus stays retryable through Refresh and focus checks', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    try {
      await page.evaluate(() => localStorage.removeItem('gitx.lastRepo'))
      handlers['repo.resolve'] = rejectFocus
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(readOnly, 'retryable startup error', 1500)
      await refresh()
      await until(() => page.$('#toasts .toast.error + .toast.error'), 'retry reported')
      await page.evaluate(() => window.workspaceChanged())
      if (!await readOnly()) throw new Error('retry replaced by empty workspace')
    } finally {
      handlers['repo.resolve'] = resolve
    }
  }, { pinned: false }))
  await step('a pin still refreshes with unresolved or rejected focus', () => withPreview(async () => {
    const resolve = handlers['repo.resolve']
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#main textarea'), 'pin ready')
      for (const fail of [async () => unavailable, rejectFocus]) {
        handlers['repo.resolve'] = fail
        const before = await page.evaluate(() => window.statusReads.length)
        await refresh()
        await until(() => page.evaluate(([n, p]) => window.statusReads.length > n && window.statusReads.at(-1) === p &&
          document.querySelector('#toolbar [data-op="push"]:enabled') && !document.querySelector('#toolbar .working'), [before, repo]), 'pin refreshed')
      }
    } finally {
      handlers['repo.resolve'] = resolve
    }
  }))
  for (const failure of ['unresolved', 'rejected']) {
    await step('a focus change supersedes a ' + failure + ' startup lookup immediately', () => withPreview(async () => {
      const resolve = handlers['repo.resolve']
      const release = gate('repo.resolve', true)
      let reads = 0
      try {
        handlers['repo.resolve'] = async () => {
          if (++reads > 1) return { focused: repo2, workspaces: [] }
          return failure === 'rejected' ? rejectFocus() : unavailable
        }
        await page.reload({ waitUntil: 'domcontentloaded' })
        await until(() => heldState['repo.resolve'] === 'asked', 'startup lookup held')
        await page.evaluate(() => window.workspaceChanged())
        release()
        await until(() => page.evaluate((p) => window.statusReads?.[0] === p, repo2), 'new focus before the poll', 2000)
        if (reads !== 2 || await page.$('#toasts .toast.error')) throw new Error('superseded failure surfaced or retried twice')
      } finally {
        release()
        handlers['repo.resolve'] = resolve
      }
    }, { pinned: false }))
  }
  await step('a preview followed by no repository restores the toolbar and tabs', async () => {
    const release = gate('status', repo2)
    const resolve = handlers['repo.resolve']
    try {
      await switchFocus(repo2)
      await until(() => page.$('.repo-loading'), 'preview shown')
      handlers['repo.resolve'] = async () => ({ focused: null, workspaces: [] })
      await switchFocus(null)
      await until(() => page.$eval('#main', (el) => el.textContent.includes('No repository for this workspace')), 'empty workspace')
      if (await page.evaluate(() => document.body.classList.contains('is-loading-repo') || getComputedStyle(document.querySelector('#tabs')).pointerEvents === 'none')) throw new Error('empty workspace controls still blocked')
    } finally {
      release()
      handlers['repo.resolve'] = resolve
      await switchFocus(repo)
      await until(() => page.$('#main textarea'), 'changes restored')
    }
  })
  await step('a second workspace change during resolution follows the latest focus without waiting for a poll', async () => {
    const resolve = handlers['repo.resolve']
    let release, reads = 0
    const held = new Promise((r) => { release = r })
    handlers['repo.resolve'] = async (i) => {
      const answer = await resolve(i)
      if (++reads === 1) await held
      return answer
    }
    try {
      await switchFocus(repo2)
      await until(() => reads === 1, 'first focus lookup')
      await switchFocus(repo)
      await until(() => reads >= 2, 'immediate follow-up lookup', 1200)
      release()
      await new Promise((r) => setTimeout(r, 100))
      await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'latest project shown', 1500)
    } finally {
      release()
      handlers['repo.resolve'] = resolve
    }
  })
  await step('returning to a project shows a read-only preview without waiting for the previous project', async () => {
    const letOther = gate('status', repo2)
    let letApp
    try {
      await switchFocus(repo2)
      await until(() => heldState.status === 'asked', 'other status requested')
      letApp = gate('status', repo)
      await switchFocus(repo)
      await until(() => heldState.status === 'asked', 'return status starts before old read finishes', 1500)
      await until(() => page.$eval('.repo-loading', (el) => el.textContent.includes('f1.txt') && !el.querySelector('button, input, textarea, a')), 'cached file preview with no controls', 1500)
      if (await page.$('#toolbar [data-op="push"]:enabled')) throw new Error('push active before live status')
      letApp()
      await until(() => page.$('#main textarea'), 'live view available', 2000)
      letOther()
      await new Promise((r) => setTimeout(r, 150))
      if (!await page.$eval('#repoName', (e) => e.textContent === 'app')) throw new Error('old answer won')
    } finally {
      letApp?.()
      letOther()
    }
  })
  await step("case-distinct repositories never display each other's preview", async () => {
    const resolve = handlers['repo.resolve']
    const target = '/Work/app'
    const release = gate('status', target)
    try {
      await page.evaluate((path) => {
        const saved = { repo: '/Work/App', status: { toplevel: '/Work/App', files: [{ path: 'wrong-project.txt' }] } }
        localStorage.setItem('gitx.snap.' + path.toLowerCase(), JSON.stringify(saved))
        localStorage.setItem('gitx.snap.' + path, JSON.stringify(saved))
      }, target)
      handlers['repo.resolve'] = async () => ({ focused: target, workspaces: [] })
      rewrite = { from: target, to: repo2 }
      await switchFocus(target)
      await until(() => heldState.status === 'asked', 'status held for case-sensitive path')
      if (await page.$eval('.repo-loading', (el) => el.textContent.includes('wrong-project.txt'))) throw new Error('wrong repository preview')
      release()
      await until(() => page.evaluate(() => JSON.parse(localStorage.getItem('gitx.snap./Work/app'))?.repo === '/Work/app'), 'case preserved in snapshot key', 1500)
    } finally {
      release()
      rewrite = null
      handlers['repo.resolve'] = resolve
      await switchFocus(repo)
      await until(() => page.$('#main [data-path="f1.txt"]'), 'back to app')
    }
  })
  await step('a mixed-case SSH snapshot retires only the obsolete lowercased cache', async () => {
    const resolve = handlers['repo.resolve']
    const target = 'ssh://Host/Work/App'
    try {
      await page.evaluate((path) => {
        localStorage.setItem('gitx.snap.' + path.toLowerCase(), JSON.stringify({ status: { toplevel: path }, refs: {}, commits: [] }))
        localStorage.setItem('gitx.snap.ssh://host/work/other', JSON.stringify({ repo: 'ssh://host/work/other' }))
      }, target)
      handlers['repo.resolve'] = async () => ({ focused: target, workspaces: [] })
      rewrite = { from: target, to: repo2 }
      await switchFocus(target)
      await until(() => page.evaluate((path) => !!localStorage.getItem('gitx.snap.' + path), target), 'new exact SSH snapshot')
      if (!await page.evaluate((path) => !localStorage.getItem('gitx.snap.' + path.toLowerCase()) && !!localStorage.getItem('gitx.snap.ssh://host/work/other'), target)) throw new Error('legacy SSH snapshot cleanup')
    } finally {
      rewrite = null
      handlers['repo.resolve'] = resolve
      await switchFocus(repo)
      await until(() => page.$('#main [data-path="f1.txt"]'), 'back to app')
    }
  })
  await step('switching projects shows a loading skeleton, then the new project; coming back restores the tab', async () => {
    const letStash = gate('stashList', repo) // app's Stash list is still on its way when the project changes
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Stash')).click())
    await until(() => heldState.stashList === 'asked', 'Stash list asked for')
    focusedRepo = repo2
    const letStatus = gate('status', repo2)
    await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
    await until(() => page.$('.repo-loading').then(Boolean), 'skeleton while the other project loads', 4000)
    // the list of the project left behind lands now: it must not draw over the skeleton
    letStash()
    await until(() => heldState.stashList === 'answered', 'Stash list answered')
    await new Promise((r) => setTimeout(r, 200))
    if (!(await page.$('.repo-loading')) || (await page.$('.stash-form'))) throw new Error("the left project's Stash list drew over the loading skeleton")
    letStatus()
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'other'), 'other project shown')
    // the header can name the new project (any redraw of it does) before the slowed status answer clears the skeleton
    await until(() => page.$('.repo-loading').then((x) => !x), 'skeleton gone after loading', 2000)
    focusedRepo = repo
    await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'back to app', 15000)
    await until(() => page.$eval('.tab.active', (t) => t.textContent.includes('Stash')), 'remembered tab (Stash) for app')
  })
  await step("switching projects: the left project's commit list, arriving late, leaves the new project's commits alone", async () => {
    const letLog = gate('log', repo)
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('History')).click())
    await until(() => heldState.log === 'asked', "app's commits asked for")
    focusedRepo = repo2
    await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'other'), 'other project shown')
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('History')).click())
    await until(() => page.$$eval('.commit-row', (r) => r.length), "other's commits listed")
    const rows = await page.$$eval('.commit-row', (r) => r.length)
    letLog()
    await until(() => heldState.log === 'answered', "app's commits answered")
    await new Promise((r) => setTimeout(r, 200))
    const after = await page.$$eval('.commit-row', (r) => r.length)
    if (after !== rows) throw new Error(`other's commits went from ${rows} rows to ${after}`)
    focusedRepo = repo
    await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'back to app', 15000)
  })
  await step('no project in focus: a list still on its way does not draw over the empty page', async () => {
    const letReflog = gate('reflog', repo)
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Reflog')).click())
    await until(() => heldState.reflog === 'asked', 'Reflog asked for')
    const real = handlers['repo.resolve']
    handlers['repo.resolve'] = async (i) => ({ ...(await real(i)), focused: null })
    let drawnOver
    try {
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]').click())
      await until(() => page.$eval('#main', (m) => m.textContent.includes('No repository for this workspace')), 'empty page')
      letReflog()
      await until(() => heldState.reflog === 'answered', 'Reflog answered')
      await new Promise((r) => setTimeout(r, 200))
      drawnOver = !(await page.$eval('#main', (m) => m.textContent.includes('No repository for this workspace')))
    } finally {
      handlers['repo.resolve'] = real
    }
    await page.evaluate(() => window.dispatchEvent(new Event('focus'))) // Refresh is off without a project: the panel looks again on focus
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'back to app', 15000)
    if (drawnOver) throw new Error("the left project's Reflog drew over the empty page")
  })
  await step('Review & MR fits the sidebar: the phone layout (title first, actions below), no sideways scroll', async () => {
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('MR / PR')).click())
    await until(() => page.$$eval('.review-row', (r) => r.length === 2), 'two requests listed')
    // round 6, item 31: the side panel uses the phone's MR row: the title gets the width, the actions a row of their own, all inside the panel
    const rows = await page.$$eval('.review-row', (rs) => rs.map((r) => { const a = r.querySelector('.review-actions').getBoundingClientRect(); const t = r.querySelector('.review-title').getBoundingClientRect(); return { below: a.top >= t.bottom - 1, inside: a.right <= innerWidth + 1 && t.right <= innerWidth + 1 } }))
    if (rows.some((x) => !x.below || !x.inside)) throw new Error('not the phone row: ' + JSON.stringify(rows))
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error('scrolls sideways')
    await page.screenshot({ path: path.join(SHOTS, 'side-reviews.png') })
  })
  await step('partial merged pages retry the first and next page without skipping or duplicating rows', async () => {
    const more = handlers['reviews.moreMerged']
    // The first try of each page number fails (one host missing), every later try answers: background
    // reads of page 1 (the reviews poll, reviews.changed) cannot shift which try fails.
    let tries = {}
    let asked = []
    let refreshes = 0
    let refreshAt = [] // where in asked each in-place refresh of page 1 came (this branch's poll)
    handlers['reviews.moreMerged'] = async ({ page, refresh }) => {
      const item = { ...fakeReviews.items[1], state: 'merged', number: 100 + page, title: 'Merged page ' + page, url: 'https://github.com/o/r/pull/' + (100 + page) }
      if (refresh) return (refreshes++, refreshAt.push(asked.length), { items: [item], moreMerged: true }) // a background reload of the newest page (the reviews poll)
      tries[page] = (tries[page] || 0) + 1
      asked.push(page)
      return { items: [item], scanFailed: tries[page] === 1, moreMerged: true }
    }
    const shown = () => page.evaluate(() => [...document.querySelectorAll('.review-title')].map((e) => e.textContent.match(/Merged page \d+/)?.[0]).filter(Boolean).sort().join())
    const listReload = async () => {
      const lists = await page.evaluate(() => (window.reviewReads ||= []).length)
      await page.evaluate(() => window.reviewsChanged())
      await until(() => page.evaluate((n) => window.reviewReads.length > n, lists), 'background list reload')
    }
    // reload: a background list reload while only page 1 is loaded and page 2 has just failed once
    const run = async (reload) => {
      tries = {}
      asked = []
      refreshAt = []
      try {
        await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('MR / PR')).click())
        await clickCurrent('.rv-tabs button:last-child')
        // page 1 fails first; Try again retries it, unless a background reload of the list has done so already
        await until(async () => tries[1] >= 1 && ((await shown()) === 'Merged page 1' || (await page.evaluate(() => {
          const b = document.querySelector('.rv-more button:not(.rv-more-btn)')
          return b && !b.disabled ? (b.click(), true) : false
        }))), 'first page failed, then Try again')
        await until(async () => (await shown()) === 'Merged page 1' && (await page.$('.rv-more-btn:enabled')), 'first page after its retry')
        await clickCurrent('.rv-more-btn')
        await until(async () => tries[2] === 1 && (await page.$('.rv-more-btn:enabled')), 'second page failed, Show more again')
        if ((await shown()) !== 'Merged page 1') throw new Error('after the failed second page: ' + (await shown()))
        if (reload) {
          // this branch reads page 1 again in place (no spinner on every poll), not as a new list
          const before = tries[1] + refreshes
          await listReload()
          await until(async () => tries[1] + refreshes > before && (await shown()) === 'Merged page 1' && (await page.$('.rv-more-btn:enabled')), 'first page read again after the reload')
        }
        await clickCurrent('.rv-more-btn')
        await until(async () => (await shown()) === 'Merged page 1,Merged page 2', 'two complete pages')
        await new Promise((r) => setTimeout(r, 300))
        const rows = await shown()
        if (rows !== 'Merged page 1,Merged page 2' || !(tries[1] >= 2) || tries[2] !== 2) throw new Error(`rows ${rows}, pages asked ${asked}`)
      } finally {
        // Drop the simulated pages and their error toast before the next run or the branch row.
        await page.reload({ waitUntil: 'domcontentloaded' })
        await until(() => page.$('#branchLine .branch-chip'), 'repository restored')
      }
    }
    try {
      // the real poll may read page 1 again at any time: check what holds whatever it does
      const pagesOk = (reload) => {
        const ones = asked.flatMap((p, i) => (p === 1 ? [i] : []))
        const twos = asked.flatMap((p, i) => (p === 2 ? [i] : []))
        const fine = ones.length >= 2 && twos.length === 2 && asked.every((p) => p === 1 || p === 2) && twos[0] > ones[1] && (!reload || ones.some((i) => i > twos[0] && i < twos[1]) || refreshAt.some((at) => at > twos[0] && at <= twos[1]))
        if (!fine) throw new Error(`merged pages${reload ? ' with a reload' : ''}: ${asked}`)
      }
      await run(false)
      pagesOk(false)
      await run(true)
      pagesOk(true)
    } finally {
      handlers['reviews.moreMerged'] = more
    }
  })
  await step('a background reviews refresh adds the newest merged ones and keeps older pages loaded with Show more', async () => {
    const more = handlers['reviews.moreMerged']
    const pages = []
    let newest = 0 // merged just now: shows up first on the newest page
    handlers['reviews.moreMerged'] = async ({ page, refresh }) => {
      pages.push(refresh ? 'refresh' : page)
      const item = { ...fakeReviews.items[1], state: 'merged', number: 300 + page, title: 'Kept page ' + page, url: 'https://github.com/o/r/pull/' + (300 + page) }
      const fresh = newest ? [{ ...item, number: 399, title: 'Kept page new', url: 'https://github.com/o/r/pull/399' }] : []
      return { items: page === 1 ? fresh.concat(item) : [item], moreMerged: true }
    }
    const kept = () => page.evaluate(() => [...document.querySelectorAll('.review-title')].filter((e) => e.textContent.includes('Kept page')).length)
    try {
      await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('MR / PR')).click())
      await clickCurrent('.rv-tabs button:last-child')
      await until(async () => (await kept()) === 1 && (await page.$('.rv-more-btn:enabled')), 'first merged page')
      await clickCurrent('.rv-more-btn')
      await until(async () => (await kept()) === 2, 'second merged page')
      // what the 15-second poll and a reviews.changed event do: reload the open list in the background
      newest = 1
      const lists = await page.evaluate(() => (window.reviewReads ||= []).length)
      await page.evaluate(() => window.reviewsChanged())
      await until(() => page.evaluate((n) => window.reviewReads.length > n, lists), 'background list reload')
      // the one merged meanwhile shows, and both pages loaded before stay, each once
      await until(async () => (await kept()) === 3, 'newest merged one added, older pages kept')
      await new Promise((r) => setTimeout(r, 500))
      if ((await kept()) !== 3 || pages.join() !== '1,2,refresh') throw new Error(`after the refresh: ${await kept()} rows shown, pages asked ${pages}`)
    } finally {
      handlers['reviews.moreMerged'] = more
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until(() => page.$('#branchLine .branch-chip'), 'repository restored')
    }
  })
  // ---------- the branch row: Create button and merge request pill ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const realResolve = handlers['repo.resolve']
  const mr = { n: 0, answer: { eligible: true, kind: 'gitlab', items: [] }, delay: 0, fail: false, hold: null }
  handlers['mr.branch'] = async () => {
    mr.n++
    const answer = mr.answer
    const held = mr.hold
    mr.hold = null
    const branch = g('branch', '--show-current')
    if (held) return await held.then(() => ({ branch, source: branch, defaultBranch: 'main', eligible: true, kind: 'gitlab', items: [] })) // one answer that comes last
    if (mr.delay) await sleep(mr.delay)
    if (mr.fail) throw ((mr.lastFail = branch), new Error('lookup failed'))
    return { branch, source: branch, defaultBranch: 'main', ...answer }
  }
  const row = () =>
    page.evaluate(() => ({
      chip: !!document.querySelector('#branchLine .branch-chip'),
      overview: !!document.querySelector('#tabs .tab-repos'),
      button: document.querySelector('#branchLine .mr-create-btn')?.textContent.trim() ?? null,
      afterOverview: document.querySelector('#branchLine .branch-chip')?.nextElementSibling?.classList.contains('mr-create-btn') || false,
      pill: document.querySelector('#branchLine .mr-pill')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      branch: document.querySelector('#branchLine .branch-chip .ellipsis')?.textContent ?? null,
      toast: [...document.querySelectorAll('#toasts .toast')].filter((e) => !/^Refreshed/.test(e.textContent)).length // the Refresh button's own tick does not count
    }))
  /** A new answer for the branch the test repository is on, asked for by the toolbar's Refresh. */
  const ask = async (answer, { delay = 0, fail = false } = {}) => {
    Object.assign(mr, { answer, delay, fail })
    const now = g('branch', '--show-current')
    if (now) await rowIs((r) => r.branch === now, 'the row shows ' + now) // the status is in before the lookup is asked
    const before = mr.n
    await refresh()
    await until(() => mr.n > before, 'the lookup was asked')
  }
  const rowIs = (test, label) => until(async () => test(await row()), label)
  await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Changes')).click())
  g('switch', '-qc', 'feature-x')
  g('push', '-qu', 'origin', 'feature-x')
  await step('branch row: create button', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [] })
    await rowIs((r) => r.branch === 'feature-x' && r.button === 'Create MR', 'Create MR on GitLab')
    if (!(await row()).afterOverview) throw new Error('the button is not right after the branch')
    await ask({ eligible: true, kind: 'github', items: [] })
    await rowIs((r) => r.button === 'Create PR', 'Create PR on GitHub')
    await ask({ eligible: true, kind: 'gitlab', defaultBranch: null, items: [] })
    await rowIs((r) => r.button === 'Create MR', 'the button when the default branch is unknown')
  })
  await step('branch row: pill', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 12, draft: false, title: 'Feature x' }] })
    await rowIs((r) => r.pill === 'MR !12' && r.button === null, 'pill !12 and no button')
  })
  await step('branch row: draft pill', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 12, draft: true, title: 'Feature x' }] })
    await rowIs((r) => r.pill === 'MR !12 Draft', 'pill with Draft')
  })
  await step('branch row: +N', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 15, title: 'b' }, { provider: 'gitlab', number: 12, title: 'a' }] })
    await rowIs((r) => r.pill === 'MR !15 +1', 'pill MR !15 +1')
  })
  await step('branch row: a pill closed by hand gives the Create button back, and stays closed', async () => {
    // urls of their own: what is closed here must not hide the pills of the steps below
    const stale = [{ provider: 'gitlab', number: 15, title: 'b', url: 'https://gitlab.example.test/a/b/-/merge_requests/915' }, { provider: 'gitlab', number: 12, title: 'a', url: 'https://gitlab.example.test/a/b/-/merge_requests/912' }]
    const close = () => page.evaluate(() => document.querySelector('#branchLine .mr-pill-x').click())
    await ask({ eligible: true, kind: 'gitlab', items: stale })
    await rowIs((r) => r.pill === 'MR !15 +1', 'pill MR !15 +1')
    const before = mr.n
    await close()
    await rowIs((r) => r.pill === 'MR !12', 'the next one shows')
    await until(() => mr.n > before, 'closing asks the host again')
    mr.delay = 1500
    await close()
    // no Create while the lookup it started still runs (round 6, item 24); its answer brings Create back
    await sleep(100)
    if ((await row()).button === 'Create MR') throw new Error('Create MR offered while the lookup runs')
    mr.delay = 0
    await ask({ eligible: true, kind: 'gitlab', items: stale }) // the host still lists them
    await rowIs((r) => r.pill === null && r.button === 'Create MR', 'Create MR is back')
    await sleep(200)
    const r = await row()
    if (r.pill !== null || r.button !== 'Create MR') throw new Error('a closed pill came back: ' + JSON.stringify(r))
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 16, title: 'c', url: 'https://gitlab.example.test/a/b/-/merge_requests/916' }, ...stale] })
    await rowIs((r) => r.pill === 'MR !16' && r.button === null, 'a new merge request shows its pill')
  })
  await step('branch row: nothing while pending', async () => {
    g('switch', '-qc', 'feature-y')
    await ask({ eligible: true, kind: 'gitlab', items: [] }, { delay: 2000 })
    await sleep(300)
    const r = await row()
    if (r.branch !== 'feature-y' || !r.chip || !r.overview || r.button || r.pill || r.toast) throw new Error('the row waited or drew too early: ' + JSON.stringify(r))
    await rowIs((x) => x.button === 'Create MR', 'the button after the answer')
    g('switch', '-q', 'feature-x')
    await refresh()
    await rowIs((x) => x.branch === 'feature-x', 'back on feature-x')
  })
  await step('branch row: no Create button when the lookup fails', async () => {
    g('switch', '-qc', 'feature-f1') // round 6, item 24: a failed lookup does not say there is nothing open
    await ask({ eligible: true, kind: 'gitlab', items: [], failed: true })
    await sleep(400)
    if ((await row()).button) throw new Error('Create MR offered after a failed lookup')
    if ((await row()).toast) throw new Error('a toast was shown')
    g('switch', '-qc', 'feature-f2')
    await ask({ eligible: false, kind: 'gitlab', items: [], failed: true })
    await rowIs((r) => r.button === null && r.pill === null, 'nothing when not eligible and failed')
    g('switch', '-qc', 'feature-z')
    await ask({ eligible: true, kind: 'gitlab', items: [] }, { fail: true })
    await sleep(500)
    const r = await row()
    if (r.branch !== 'feature-z' || r.button || r.pill || r.toast) throw new Error('the rejected request drew something: ' + JSON.stringify(r))
    g('switch', '-q', 'feature-x')
    mr.fail = false
  })
  await step('branch row: a failed lookup keeps the pill', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 12, draft: false, title: 'Feature x' }] })
    await rowIs((r) => r.pill === 'MR !12', 'pill !12')
    await ask({ eligible: true, kind: 'gitlab', items: [], failed: true })
    await sleep(500)
    const r = await row()
    if (r.pill !== 'MR !12' || r.button) throw new Error('the failed answer replaced the pill: ' + JSON.stringify(r))
    let before = mr.n
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await sleep(800)
    if (mr.n !== before) throw new Error('asked again at once')
    mr.answer = { eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 12, draft: false, title: 'Feature x' }] }
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 31 * 1000 })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await until(() => mr.n > before, 'asked again after 31 seconds')
  })
  await step('branch row: a failed lookup for another project drops the pill', async () => {
    const item = { provider: 'gitlab', number: 12, draft: false, title: 'Feature x' }
    await ask({ eligible: true, kind: 'gitlab', project: 'gitlab.example.test/a/b', items: [item] })
    await rowIs((r) => r.pill === 'MR !12', 'pill !12')
    await ask({ eligible: true, kind: 'gitlab', project: 'gitlab.example.test/other/c', items: [], failed: true })
    await rowIs((r) => r.pill === null && r.button === null, 'neither the old project\'s pill nor Create')
  })
  await step('branch row: not signed in drops the pill and is not asked again soon', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 12, draft: false, title: 'Feature x' }] })
    await rowIs((r) => r.pill === 'MR !12', 'pill !12')
    await ask({ eligible: true, kind: 'gitlab', items: [], failed: true, noLogin: true })
    await rowIs((r) => r.pill === null && r.button === null, 'no pill and no Create after signing out')
    const before = mr.n
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 31 * 1000 })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await sleep(800)
    if (mr.n !== before) throw new Error('asked again after 30 seconds without a sign-in')
  })
  await step('branch row: nothing when not eligible', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [] })
    await rowIs((r) => r.button === 'Create MR', 'button first')
    await ask({ eligible: false, items: [] })
    await rowIs((r) => r.button === null && r.pill === null, 'neither element')
  })
  await step('branch row: follows a switch made outside', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 12, title: 'a' }] })
    await rowIs((r) => r.pill === 'MR !12', 'pill for feature-x')
    Object.assign(mr, { answer: { eligible: true, kind: 'gitlab', items: [] }, delay: 0, fail: false })
    g('switch', '-qc', 'other')
    await rowIs((r) => r.branch === 'other' && r.button === 'Create MR' && r.pill === null, 'other with the button, after the poll')
    // an answer for another branch than the one shown is not drawn
    mr.answer = { eligible: true, kind: 'gitlab', items: [], branch: 'somewhere-else' }
    g('switch', '-qc', 'third')
    await rowIs((r) => r.branch === 'third', 'on third')
    await sleep(500)
    const r = await row()
    if (r.button || r.pill) throw new Error('an answer for another branch was drawn: ' + JSON.stringify(r))
    g('switch', '-q', 'feature-x')
  })
  await step('branch row: asks again after 5 minutes', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [] })
    await rowIs((r) => r.branch === 'feature-x' && r.button === 'Create MR', 'settled')
    await sleep(500)
    let before = mr.n
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await sleep(800)
    if (mr.n !== before) throw new Error('asked again without 5 minutes passing')
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 6 * 60 * 1000 })
    before = mr.n
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await until(() => mr.n === before + 1, 'one more lookup after 6 minutes')
    await sleep(500)
    if (mr.n !== before + 1) throw new Error('more than one lookup: ' + (mr.n - before))
  })
  await step('branch row: asks again after a detached HEAD', async () => {
    await ask({ eligible: true, kind: 'gitlab', items: [{ provider: 'gitlab', number: 12, title: 'a' }] })
    await rowIs((r) => r.pill === 'MR !12', 'pill')
    g('switch', '-q', '--detach')
    await rowIs((r) => r.button === null && r.pill === null, 'nothing on a detached HEAD')
    Object.assign(mr, { answer: { eligible: true, kind: 'gitlab', items: [] }, delay: 0, fail: false })
    const before = mr.n
    g('switch', '-q', 'feature-x')
    await rowIs((r) => r.branch === 'feature-x' && r.button === 'Create MR' && r.pill === null, 'the button, not the old pill')
    if (mr.n <= before) throw new Error('no new lookup after the detached HEAD')
  })
  await page.screenshot({ path: path.join(SHOTS, 'side-branch-row.png') })

  // ---------- the pill opens a working detail sheet ----------
  const { locator } = await import(pathToFileURL(path.join(PLUGIN, 'worker/hosts.mjs')).href)
  const rec = { detail: [], act: [], queue: [] }
  const detailOf = (over = {}) => ({ state: 'open', draft: false, title: 'Feature x', body: 'What changed', source: 'feature-x', target: 'main', author: 'someone', created: Date.now() / 1000, url: 'https://gitlab.example.test/a/b/-/merge_requests/12', headSha: 'abc1234def', commits: [], comments: [], stats: { files: 1, add: 1, del: 0 }, approvals: { required: 1, given: 0 }, reviewers: [], assignees: [], labels: [], myApproved: false, canApprove: true, canUnapprove: false, merge: { ready: false, canAuto: false, ci: 'running', reason: 'The pipeline is running' }, ...over })
  handlers['reviews.detail'] = async (i) => (rec.detail.push(i), detailOf())
  handlers['reviews.act'] = async (i) => (rec.act.push(i), { state: 'open' })
  handlers['reviews.queue'] = async (i) => (rec.queue.push(i), { jobs: [] })
  const mrItem = (over = {}) => ({ provider: 'gitlab', host: 'gitlab.example.test', url: 'https://gitlab.example.test/a/b/-/merge_requests/12', number: 12, projectId: 1, title: 'Feature x', repo: 'a/b', author: 'someone', source: 'feature-x', target: 'main', draft: false, roles: ['repo'], me: 'dev', created: 1, ...over })
  const closeSheets = () => page.evaluate(() => document.querySelectorAll('.sheet-close').forEach((b) => b.click()))
  const reset = () => Object.assign(rec, { detail: [], act: [], queue: [] })
  const pressPill = async (item) => {
    Object.assign(mr, { answer: { eligible: true, kind: 'gitlab', items: [item] }, delay: 0, fail: false })
    await ask(mr.answer)
    await rowIs((r) => r.pill === 'MR !12', 'the pill')
    reset()
    await page.evaluate(() => document.querySelector('#branchLine .mr-pill').click())
  }
  await step('pill: opens the detail sheet', async () => {
    await pressPill(mrItem())
    await until(() => page.$eval('.sheet .mrd-ref', (e) => e.textContent.includes('!12')), 'sheet titled !12')
    await until(() => rec.detail.length >= 1 && page.$('.sheet .mrd-head'), 'detail loaded')
    if (rec.detail[0].number !== 12) throw new Error('detail got ' + JSON.stringify(rec.detail[0]))
    await closeSheets()
  })
  await step('pill: opened again, the last answer is to read only until read again, and Changes waits for that', async () => {
    let release
    const diffs = []
    const realDiff = handlers['reviews.diff']
    handlers['reviews.detail'] = async (i) => (rec.detail.push(i), await new Promise((r) => (release = r)), detailOf())
    handlers['reviews.diff'] = async (i) => (diffs.push(i), Promise.reject(new Error('no diff in this test')))
    try {
      await pressPill(mrItem())
      await until(() => rec.detail.length === 1 && page.$('.sheet .mrd-stale .mrd-head'), 'the last answer, marked as such')
      const locked = await page.evaluate(() => {
        const body = document.querySelector('.sheet .mrd-stale')
        return [...body.children].filter((el) => !el.inert).map((el) => el.className)
      })
      if (locked.length !== 1) throw new Error('only the tab row may be live: ' + JSON.stringify(locked))
      await page.evaluate(() => [...document.querySelectorAll('.sheet .mrd-tab')].find((b) => b.textContent.startsWith('Changes')).click())
      await sleep(300)
      if (diffs.length || rec.detail.length !== 1) throw new Error(`asked before the fresh answer: ${diffs.length} diffs, ${rec.detail.length} details`)
      release()
      await until(() => diffs.length === 1, 'Changes opened by the fresh answer')
      await sleep(400)
      if (diffs.length !== 1) throw new Error('Changes opened ' + diffs.length + ' times')
      // the detail under it is live again
      const live = await page.evaluate(() => !document.querySelector('.mrd-stale') && [...document.querySelector('.mrd-bar').parentElement.children].every((el) => !el.inert))
      if (!live) throw new Error('the detail stayed locked after its fresh answer')
    } finally {
      handlers['reviews.detail'] = async (i) => (rec.detail.push(i), detailOf())
      handlers['reviews.diff'] = realDiff
      await closeSheets()
      await page.evaluate(() => document.querySelectorAll('#toasts .toast').forEach((x) => x.remove()))
    }
  })
  await step('pill: approve works without the list', async () => {
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'domcontentloaded' })
    await rowIs((r) => r.pill === 'MR !12', 'the pill after a fresh page')
    const errs = errors.length
    reset()
    await page.evaluate(() => document.querySelector('#branchLine .mr-pill').click())
    await until(() => page.$('.sheet .mrw-approve'), 'approve button')
    await page.evaluate(() => document.querySelector('.sheet .mrw-approve').click())
    await until(() => rec.act.length === 1, 'one approve')
    await sleep(1500)
    if (errors.length !== errs || (await page.$('#toasts .toast.error'))) throw new Error('an error showed: ' + errors.slice(errs).join(' | '))
    if (rec.act[0].action !== 'approve' || rec.act[0].number !== 12) throw new Error('act got ' + JSON.stringify(rec.act[0]))
    await closeSheets()
  })
  await step('pill: own merge request offers the author\'s actions', async () => {
    const bar = async (item) => {
      await pressPill(item)
      await until(() => page.$('.sheet .mrd-bar'), 'decision bar')
      const out = await page.$eval('.sheet .mrd-bar', (b) => ({ text: b.textContent, buttons: [...b.querySelectorAll('button')].map((x) => x.textContent.trim().replace(/…$/, '')) })) // round 9n: Comment… and Request changes… open dialogs
      await closeSheets()
      return out
    }
    const own = await bar(mrItem({ roles: ['repo', 'mine'] }))
    const other = await bar(mrItem({ roles: ['repo'] }))
    if (!own.text.includes('Your own merge request') || own.buttons.includes('Request changes') || !own.buttons.includes('Comment')) throw new Error('own: ' + JSON.stringify(own))
    if (other.text.includes('Your own') || !other.buttons.includes('Request changes')) throw new Error('other: ' + JSON.stringify(other))
  })
  await step('pill: queued merge works', async () => {
    await pressPill(mrItem())
    await until(() => page.$('.sheet .mrw-merge-btn'), 'merge button')
    await page.evaluate(() => document.querySelector('.sheet .mrw-merge-btn').click())
    await until(() => rec.queue.length === 1, 'one queued merge')
    if (rec.queue[0].items?.[0]?.number !== 12) throw new Error('queue got ' + JSON.stringify(rec.queue[0]))
    await closeSheets()
  })
  await step('pill: requests carry the locator', async () => {
    const LOC = locator('test-host', repo)
    handlers['repo.resolve'] = async () => ({ focused: LOC, workspaces: [{ name: 'main', branch: 'main', path: LOC, repoName: 'app', main: true }] })
    rewrite = { from: LOC, to: repo }
    focusedRepo = repo
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'domcontentloaded' })
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'the server repository is shown')
    Object.assign(mr, { answer: { eligible: true, kind: 'gitlab', items: [mrItem()] }, delay: 0, fail: false })
    await ask(mr.answer)
    await rowIs((r) => r.pill === 'MR !12', 'the pill on the server repository')
    reset()
    await page.evaluate(() => document.querySelector('#branchLine .mr-pill').click())
    await until(() => page.$('.sheet .mrw-approve') && page.$('.sheet .mrw-merge-btn'), 'sheet buttons')
    await page.evaluate(() => document.querySelector('.sheet .mrw-merge-btn').click())
    await until(() => rec.queue.length === 1, 'queued')
    await page.evaluate(() => document.querySelector('.sheet .mrw-approve').click())
    await until(() => rec.act.length === 1, 'approved')
    for (const [name, list] of [['reviews.detail', rec.detail], ['reviews.queue', rec.queue], ['reviews.act', rec.act]]) {
      if (!list.length || list.some((i) => i.locator !== LOC)) throw new Error(`${name} did not carry the locator: ` + JSON.stringify(list.map((i) => i.locator)))
    }
    await closeSheets()
    rewrite = null
    handlers['repo.resolve'] = realResolve
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'domcontentloaded' })
    await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'back on the local repository')
  })
  await page.screenshot({ path: path.join(SHOTS, 'side-pill-sheet.png') })

  // ---------- the dialog opened from the button ----------
  const mi = { calls: [], fn: null }
  const created = []
  handlers['mr.info'] = async (i) => (mi.calls.push(i), mi.fn(i))
  handlers['mr.people'] = async () => ({ via: null, people: [] })
  handlers['mr.create'] = async (i) => (created.push(i), { created: true, number: 12, url: 'https://gitlab.example.test/a/b/-/merge_requests/12' })
  const infoOf = (over = {}) => ({ source: 'feature-x', sourceRef: 'feature-x', oid: 'abc1234', target: 'main', remote: 'origin', upstream: 'origin/feature-x', needsPush: false, reverse: 0, kind: 'gitlab', host: 'gitlab.example.test', path: 'a/b', web: 'https://gitlab.example.test/a/b', commits: ['Add b'], defaults: { title: 'Add b', body: '- Add b', draft: false }, tools: { cli: 'glab', installed: true, signedIn: false, gitLogin: false, canInstall: false, via: 'git' }, defaultBranch: 'main', remoteSource: 'feature-x', targets: ['main', 'develop', 'release'], ...over })
  const route = () =>
    page.evaluate(() => {
      const r = document.querySelector('.mr-dialog .mr-route')
      if (!r) return null
      const refs = [...r.querySelectorAll('.ref-t')].map((e) => e.textContent)
      const tgt = r.querySelector('.mr-target')
      return [refs[0], tgt ? tgt.value || tgt.placeholder : refs[1]]
    })
  const dlg = () =>
    page.evaluate(() => {
      const d = document.querySelector('.mr-dialog')
      if (!d) return null
      const btn = (re) => [...d.querySelectorAll('button')].find((b) => re.test(b.textContent))
      return { notice: d.querySelector('.mr-pair-note')?.textContent || '', create: btn(/Create now|Set up/)?.disabled, link: btn(/Open link/)?.disabled, ai: btn(/Write with AI/)?.disabled, review: btn(/Review with AI first/)?.disabled }
    })
  const closeDialog = async () => {
    await page.evaluate(() => [...document.querySelectorAll('.mr-dialog button')].find((b) => ['Cancel', 'Close'].includes(b.textContent.trim()))?.click())
    await until(async () => !(await page.$('.mr-dialog')), 'dialog closed')
  }
  const openFromButton = async (answer) => {
    mi.fn = typeof answer === 'function' ? answer : () => answer
    mi.calls.length = 0
    created.length = 0
    Object.assign(mr, { answer: { eligible: true, kind: 'gitlab', items: [] }, delay: 0, fail: false })
    await ask(mr.answer)
    await rowIs((r) => r.button === 'Create MR', 'the button')
    await page.evaluate(() => document.querySelector('#branchLine .mr-create-btn').click())
  }
  await step('dialog: opens from the button', async () => {
    await openFromButton(infoOf())
    await until(() => page.$('.mr-dialog'), 'dialog')
    const r = await route()
    if (r[0] !== 'feature-x' || r[1] !== 'main') throw new Error('route ' + JSON.stringify(r))
    if (mi.calls[0].defaultTarget !== true || 'target' in mi.calls[0]) throw new Error('mr.info got ' + JSON.stringify(mi.calls[0]))
    if (created.length) throw new Error('something was created')
    await closeDialog()
  })
  await step('dialog: empty pair opens disabled', async () => {
    await openFromButton(infoOf({ commits: [], reverse: 3 }))
    await until(() => page.$('.mr-dialog'), 'dialog')
    const r = await route()
    const d = await dlg()
    if (r[0] !== 'feature-x' || r[1] !== 'main') throw new Error('route ' + JSON.stringify(r))
    if (!d.notice.includes('nothing to merge into main') || !d.create || !d.link) throw new Error('dialog ' + JSON.stringify(d))
    await sleep(300)
    if (mi.calls.length !== 1) throw new Error('mr.info was asked ' + mi.calls.length + ' times')
    await closeDialog()
  })
  await step('dialog: unknown default asks for a target', async () => {
    await openFromButton(infoOf({ target: null, targetRef: null, defaultBranch: null, commits: [], reverse: 0, defaults: undefined, targets: ['trunk'] }))
    await until(() => page.$('.mr-dialog'), 'dialog')
    const r = await route()
    const d = await dlg()
    if (r[0] !== 'feature-x' || !/Choose a branch/.test(r[1])) throw new Error('route ' + JSON.stringify(r))
    if (!d.notice.includes('Choose the branch to merge into.') || !d.create || !d.link || !d.ai || !d.review) throw new Error('dialog ' + JSON.stringify(d))
    await closeDialog()
  })
  await step('dialog: other entry points unchanged', async () => {
    mi.calls.length = 0
    mi.fn = (i) => (i.target === 'feature-x' ? infoOf({ source: 'main', remoteSource: 'main', target: 'feature-x', commits: ['Back'], reverse: 0 }) : infoOf({ commits: [], reverse: 3 }))
    await page.keyboard.down('Control')
    await page.keyboard.press('Period')
    await page.keyboard.up('Control')
    await until(() => page.$('.overlay input'), 'command list')
    await page.keyboard.type('Merge request')
    await page.keyboard.press('Enter')
    await until(() => page.$('.mr-dialog') && mi.calls.length >= 2, 'the flipped dialog')
    if ('defaultTarget' in mi.calls[0] || mi.calls[1].target !== 'feature-x' || mi.calls[1].source !== 'main') throw new Error('calls ' + JSON.stringify(mi.calls))
    const r = await route()
    if (r[0] !== 'main' || r[1] !== 'feature-x') throw new Error('route ' + JSON.stringify(r))
    await closeDialog()
  })
  for (const race of ['another repository', 'a pending path', 'a focus round trip']) {
    await step(`dialog: stale MR answer dropped after ${race}`, async () => {
      await pickScene(async (sc) => {
        const release = gate('mr.info', undefined)
        let check
        try {
          await openFromButton(infoOf())
          await until(() => heldState['mr.info'] === 'asked', 'mr.info held')
          if (race === 'a pending path') {
            check = gate('repo.check', repo2)
            await openPath(sc, repo2)
            await until(() => heldState['repo.check'] === 'asked', 'newer path held')
          } else {
            focusedRepo = repo2
            if (race === 'another repository') await refresh()
            else await switchFocus(repo2)
            await until(() => page.$eval('#repoName', (e) => e.textContent === 'other'), 'switched to other')
            if (race === 'a focus round trip') {
              await switchFocus(repo)
              await until(() => page.$eval('#repoName', (e) => e.textContent === 'app'), 'returned to app')
            }
          }
          if (!await page.$('#main .loading')) throw new Error('lost progress while mr.info was held')
          release()
          await until(async () => heldState['mr.info'] === 'answered' && !(await page.$('#main .loading')), 'mr.info settled')
          if ((await page.$('.mr-dialog')) || created.length) throw new Error('a dialog opened for the old repository')
          if (check) {
            check()
            await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'newer path opened without dismissing a dialog')
          }
        } finally {
          release()
          check?.()
          focusedRepo = repo
        }
      })
      await rowIs((r) => r.branch === 'feature-x', 'on feature-x again')
    })
  }
  await step('dialog: a focus recheck of the same repository does not lose the merge request click', async () => {
    const release = gate('mr.info', undefined)
    try {
      await openFromButton(infoOf())
      await until(() => heldState['mr.info'] === 'asked', 'mr.info held')
      await page.evaluate(() => window.workspaceChanged())
      await sleep(600) // the recheck resolves to the same repository
      if (await page.$eval('#repoName', (e) => e.textContent) !== 'app') throw new Error('the recheck changed the repository')
      release()
      await until(() => heldState['mr.info'] === 'answered', 'mr.info answered')
      await until(() => page.$('.mr-dialog'), 'the dialog for the same repository', 3000)
      const r = await route()
      if (r[0] !== 'feature-x' || r[1] !== 'main') throw new Error('route ' + JSON.stringify(r))
      await closeDialog()
    } finally {
      release()
    }
  })
  await step('dialog: check again keeps an unknown default', async () => {
    const answer = infoOf({ target: null, targetRef: null, defaultBranch: null, commits: [], reverse: 0, targets: ['trunk'], tools: { cli: 'glab', installed: true, signedIn: false, gitLogin: false, canInstall: false, via: null } })
    await openFromButton(answer)
    await until(() => page.$('.mr-dialog'), 'dialog')
    mi.calls.length = 0
    await page.evaluate(() => [...document.querySelectorAll('.mr-dialog button')].find((b) => /Check again/.test(b.textContent)).click())
    await until(() => mi.calls.length === 1, 'asked again')
    const c = mi.calls[0]
    if (c.defaultTarget !== true || c.target === 'HEAD' || c.target) throw new Error('recheck sent ' + JSON.stringify(c))
    await sleep(300)
    const r = await route()
    if (!/Choose a branch/.test(r[1])) throw new Error('route ' + JSON.stringify(r))
    await closeDialog()
  })
  // ---------- the target field ----------
  const tg = { delays: {}, holds: {}, signed: true }
  const TARGETS = { main: ['Add b'], develop: ['A', 'B'], release: ['R'] }
  const TITLES = { main: 'Add b', develop: 'Feature x', release: 'Rel' }
  const byTarget = async (i) => {
    const name = i.target || 'main'
    if (tg.holds[name]) {
      const h = tg.holds[name]
      delete tg.holds[name]
      await h
    }
    if (tg.delays[name]) await sleep(tg.delays[name])
    const commits = TARGETS[name]
    return infoOf({ target: name, commits, defaults: { title: TITLES[name], body: commits.map((c) => `- ${c}`).join('\n'), draft: false }, reverse: 0, tools: { cli: 'glab', installed: true, signedIn: false, gitLogin: false, canInstall: false, via: tg.signed ? 'git' : null } })
  }
  const field = (sel) => page.$eval(sel, (e) => e.value)
  const listed = () => page.$$eval('.combo-item .combo-value', (e) => e.map((x) => x.textContent))
  const openList = async () => {
    await page.click('.mr-route .combo-caret')
    await until(async () => (await listed()).length > 0, 'the target list')
  }
  const pickTarget = async (name) => {
    await openList()
    await page.evaluate((n) => [...document.querySelectorAll('.combo-item')].find((e) => e.querySelector('.combo-value').textContent === n).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })), name)
  }
  const openTargets = async () => {
    Object.assign(tg, { delays: {}, holds: {}, signed: true })
    await openFromButton(byTarget)
    await until(() => page.$('.mr-dialog .mr-target'), 'the dialog with its target field')
  }
  const dialogPress = (re) => page.evaluate((src) => [...document.querySelectorAll('.mr-dialog button')].find((b) => new RegExp(src).test(b.textContent))?.click(), re.source)
  await step('dialog: target list', async () => {
    await openTargets()
    await openList()
    const l = await listed()
    if (l.join() !== 'main,develop,release') throw new Error('list ' + l.join())
    await page.keyboard.press('Escape')
    await closeDialog()
  })
  await step('dialog: changing the target', async () => {
    await openTargets()
    await pickTarget('develop')
    await until(async () => (await route())[1] === 'develop' && (await field('.mr-title')) === 'Feature x', 'develop with its default title')
    const r = await route()
    if (r[0] !== 'feature-x') throw new Error('route ' + JSON.stringify(r))
    await until(async () => !(await dlg()).create, 'create enabled')
    await dialogPress(/Create now/)
    await until(() => created.length === 1, 'created')
    if (created[0].target !== 'develop') throw new Error('created ' + JSON.stringify(created[0]))
    await closeDialog()
  })
  await step('dialog: edited title survives', async () => {
    await openTargets()
    await page.$eval('.mr-title', (e) => (e.focus(), e.select()))
    await page.keyboard.type('My title')
    await pickTarget('develop')
    await until(async () => (await route())[1] === 'develop' && (await page.$eval('.mr-dialog textarea', (e) => e.value)) === '- A\n- B', 'the untouched description follows the pair')
    if ((await field('.mr-title')) !== 'My title') throw new Error('title became ' + (await field('.mr-title')))
    await page.keyboard.press('Escape')
    await until(() => page.$$eval('.overlay', (o) => o.length >= 2), 'the discard question for the edited title')
    await page.keyboard.press('Escape')
    await closeDialog()
  })
  await step('dialog: no create while the target loads', async () => {
    await openTargets()
    tg.delays.develop = 1000
    await pickTarget('develop')
    await sleep(200)
    const d = await dlg()
    if (!d.create || !d.link) throw new Error('create buttons enabled while loading: ' + JSON.stringify(d))
    await dialogPress(/Create now/)
    await sleep(300)
    if (created.length) throw new Error('created while the target loaded')
    await until(async () => (await route())[1] === 'develop' && !(await dlg()).create, 'enabled after the answer')
    await closeDialog()
  })
  await step('dialog: late target answer ignored', async () => {
    await openTargets()
    let release
    tg.holds.develop = new Promise((res) => (release = res))
    await pickTarget('develop')
    await until(() => mi.calls.some((c) => c.target === 'develop'), 'develop asked')
    await pickTarget('release')
    await until(async () => (await field('.mr-title')) === 'Rel', 'release shown')
    release()
    await sleep(500)
    const r = await route()
    if (r[1] !== 'release' || (await field('.mr-title')) !== 'Rel') throw new Error('late answer replaced the pair: ' + JSON.stringify(r))
    await closeDialog()
  })
  await step('dialog: closes without asking after a target change', async () => {
    await openTargets()
    await pickTarget('develop')
    await until(async () => (await field('.mr-title')) === 'Feature x', 'develop shown')
    await page.keyboard.press('Escape')
    await until(async () => !(await page.$('.mr-dialog')), 'closed without a question')
    await openTargets()
    await page.click('.mr-title')
    await page.keyboard.type('x')
    await page.keyboard.press('Escape')
    await until(() => page.$$eval('.overlay', (o) => o.length >= 2), 'asks about the typed title')
    await page.keyboard.press('Escape')
    await closeDialog()
  })
  await step('dialog: late check-again answer ignored', async () => {
    Object.assign(tg, { delays: {}, holds: {}, signed: false })
    await openFromButton(byTarget)
    await until(() => page.$('.mr-dialog .mr-target'), 'dialog')
    let release
    tg.signed = true
    tg.holds.main = new Promise((res) => (release = res))
    mi.calls.length = 0
    await dialogPress(/Check again/)
    await until(() => mi.calls.length === 1, 'check again asked')
    await pickTarget('develop')
    await until(async () => (await field('.mr-title')) === 'Feature x', 'develop shown')
    release()
    await sleep(500)
    const r = await route()
    if (r[1] !== 'develop') throw new Error('the late answer replaced the pair: ' + JSON.stringify(r))
    created.length = 0
    await until(async () => !(await dlg()).create, 'create enabled after signing in')
    await dialogPress(/Create now/)
    await until(() => created.length === 1, 'created')
    if (created[0].target !== 'develop') throw new Error('created ' + JSON.stringify(created[0]))
    await closeDialog()
  })
  await page.screenshot({ path: path.join(SHOTS, 'side-dialog-target.png') })

  // ---------- the row follows creates, merges, pushes and late answers ----------
  const NONE = { eligible: true, kind: 'gitlab', items: [] }
  const PILL = { eligible: true, kind: 'gitlab', items: [mrItem()] }
  const confirmPress = (text) => until(() => page.evaluate((x) => { const b = [...document.querySelectorAll('.overlay .btn')].find((e) => e.textContent.trim() === x && !e.disabled); return b ? (b.click(), true) : false }, text), 'press ' + text)
  /** `fn` starts something that must end in exactly one more lookup. */
  const oneLookup = async (fn, what) => {
    const before = mr.n
    await fn()
    await until(() => mr.n > before, 'a lookup after ' + what)
    await sleep(1000)
    if (mr.n !== before + 1) throw new Error(`${mr.n - before} lookups after ${what}, not one`)
  }
  await step('row: pill after create', async () => {
    Object.assign(mr, { answer: NONE, delay: 0, fail: false })
    handlers['mr.create'] = async (i) => (created.push(i), (mr.answer = PILL), { created: true, number: 12, url: 'https://gitlab.example.test/a/b/-/merge_requests/12' })
    await openTargets()
    await ask(NONE)
    await rowIs((r) => r.button === 'Create MR', 'the button before')
    await until(async () => !(await dlg()).create, 'create enabled')
    created.length = 0
    await dialogPress(/Create now/)
    await until(() => created.length === 1, 'created')
    await rowIs((r) => r.pill === 'MR !12' && r.button === null, 'the pill after the create')
    await closeDialog()
  })
  await step('row: button after a merge from the sheet', async () => {
    handlers['reviews.detail'] = async (i) => (rec.detail.push(i), detailOf({ merge: { ready: true } }))
    handlers['reviews.act'] = async (i) => (rec.act.push(i), (mr.answer = NONE), { state: 'merged' })
    Object.assign(mr, { answer: PILL })
    await ask(PILL)
    await rowIs((r) => r.pill === 'MR !12', 'the pill')
    reset()
    await page.evaluate(() => document.querySelector('#branchLine .mr-pill').click())
    await until(() => page.$('.sheet .mrw-merge-btn'), 'merge button')
    await page.evaluate(() => document.querySelector('.sheet .mrw-merge-btn').click())
    await confirmPress('Merge')
    await until(() => rec.act.length === 1 && rec.act[0].action === 'merge', 'merged')
    await rowIs((r) => r.button === 'Create MR' && r.pill === null, 'the button after the merge')
    await closeSheets()
  })
  await step('row: late answer ignored', async () => {
    mr.hold = new Promise((res) => (mr.release = res))
    await ask(NONE) // the first lookup: its answer ("none") is held
    await ask(PILL) // the second: answers first
    await rowIs((r) => r.pill === 'MR !12', 'the pill from the newer answer')
    mr.release()
    await sleep(600)
    const r = await row()
    if (r.pill !== 'MR !12' || r.button) throw new Error('the older answer changed the row: ' + JSON.stringify(r))
  })
  await step('row: lookup after push', async () => {
    await oneLookup(async () => {
      await page.evaluate(() => document.querySelector('#toolbar [data-op="push"]').click())
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim() === 'Push'); return b ? (b.click(), true) : false }), 'Push in the menu')
    }, 'the toolbar push')
  })
  await step('row: lookup after a push from the overview', async () => {
    g('commit', '--allow-empty', '-qm', 'Ahead of the remote')
    await page.evaluate(() => document.querySelector('#tabs .tab-repos').click())
    // tick every repository once the overview has loaded them (the Push command shows with a selection)
    await until(async () => {
      if (await page.$('.rov-push-all')) return page.$eval('.rov-push-all', (b) => !b.disabled)
      await page.evaluate(() => { const c = document.querySelector('.rov-pick-all'); if (c && !c.checked) c.click() })
      return false
    }, 'the overview offers Push')
    await oneLookup(async () => {
      await page.evaluate(() => document.querySelector('.rov-push-all').click())
      await confirmPress('Push')
    }, 'the overview push')
    await page.evaluate(() => document.querySelector('#tabs .tab-repos').click())
  })
  await step('row: lookup after refresh', async () => {
    await oneLookup(refresh, 'Refresh')
  })
  await step('row: one lookup per push', async () => {
    g('tag', 'v1')
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Branches')).click())
    await until(() => page.$$eval('#main .item', (r) => r.some((x) => x.textContent.includes('v1'))), 'the tag is listed')
    await oneLookup(async () => {
      await page.evaluate(() => [...document.querySelectorAll('#main .item')].find((r) => r.textContent.includes('v1')).querySelector('[title="More"]').click())
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim() === 'Push tag'); return b ? (b.click(), true) : false }), 'Push tag in the menu')
    }, 'Push tag')
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Changes')).click())
    await until(() => page.$('.commit-box textarea'), 'the commit box')
    await writeMessage('Change f1')
    await oneLookup(async () => {
      await clickNow('.commit-box [title="More commit options"]')
      await until(() => page.evaluate(() => { const b = [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim() === 'Commit & push'); return b ? (b.click(), true) : false }), 'Commit & push in the menu')
      await confirmPress('Commit all').catch(() => {})
    }, 'Commit & push')
  })
  await step('row: plain polls do not ask again', async () => {
    const before = mr.n
    await sleep(9000)
    if (mr.n !== before) throw new Error(`${mr.n - before} lookups from status polls within 5 minutes`)
  })

  // ---------- fixes after review ----------
  const holdCreate = { p: null }
  handlers['mr.create'] = async (i) => (created.push(i), holdCreate.p && (await holdCreate.p), { created: true, number: 12, url: 'https://gitlab.example.test/a/b/-/merge_requests/12' })
  const aiHold = { p: null, calls: 0 }
  handlers['ai.mrDescription'] = async () => (aiHold.calls++, aiHold.p && (await aiHold.p), { title: 'AI title', body: 'AI body' })
  await step('dialog: no second create while creating', async () => {
    await openTargets()
    let release
    holdCreate.p = new Promise((res) => (release = res))
    created.length = 0
    await until(async () => !(await dlg()).create, 'create enabled')
    await dialogPress(/Create now/)
    await until(() => created.length === 1, 'the first create')
    await pickTarget('develop').catch(() => {})
    await dialogPress(/Create now/)
    await dialogPress(/Open link/)
    await sleep(400)
    const d = await dlg()
    d.create = await page.$eval('.mr-form .buttons .btn.primary', (b) => b.disabled)
    const input = await page.$eval('.mr-target', (e) => e.disabled)
    if (created.length !== 1 || !d.create || !d.link || !input) throw new Error('a second create or enabled controls: ' + JSON.stringify({ n: created.length, d, input }))
    release()
    holdCreate.p = null
    await until(() => page.evaluate(() => document.querySelector('.mr-dialog')?.textContent.includes('Merge request created')), 'finished')
    const text = await page.$eval('.mr-dialog', (e) => e.textContent)
    if (!text.includes('feature-x → main')) throw new Error('the result names another pair: ' + text.slice(0, 200))
    await closeDialog()
  })
  await step('dialog: the browser fallback keeps the dialog locked', async () => {
    await openTargets()
    let release
    const calls = []
    const saved = handlers['mr.create']
    handlers['mr.create'] = async (i) => {
      calls.push(i)
      if (calls.length === 1) throw new Error('The saved git login cannot create merge requests.')
      await new Promise((res) => (release = res))
      return { created: false, opened: true }
    }
    try {
      await until(async () => !(await dlg()).create, 'create enabled')
      await dialogPress(/Create now/)
      await until(() => calls.length === 2, 'the web create')
      await sleep(400)
      const locked = await page.evaluate(() => ({ input: document.querySelector('.mr-target').disabled, btns: [...document.querySelectorAll('.mr-form .buttons .btn')].filter((b) => /Create now|Opening/.test(b.textContent)).map((b) => b.disabled) }))
      if (calls.length !== 2 || !calls[1].web || !locked.input || locked.btns.length !== 2 || locked.btns.some((x) => !x)) throw new Error('the dialog unlocked during the web create: ' + JSON.stringify({ n: calls.length, locked }))
    } finally {
      release?.()
      handlers['mr.create'] = saved
    }
    await sleep(300)
    await closeDialog().catch(() => {})
  })
  await step('dialog: choosing the loaded target again cancels the pending one', async () => {
    await openTargets()
    let release
    tg.holds.develop = new Promise((res) => (release = res))
    await pickTarget('develop')
    await until(() => mi.calls.some((c) => c.target === 'develop'), 'develop asked')
    await pickTarget('main')
    await until(async () => (await route())[1] === 'main' && !(await dlg()).create, 'main back, create enabled')
    release()
    await sleep(500)
    const r = await route()
    if (r[1] !== 'main' || (await field('.mr-title')) !== 'Add b') throw new Error('the cancelled answer won: ' + JSON.stringify(r))
    await closeDialog()
  })
  await step('dialog: the target cannot change while the AI writes', async () => {
    await openTargets()
    let release
    aiHold.p = new Promise((res) => (release = res))
    await dialogPress(/Write with AI/)
    await until(() => aiHold.calls >= 1, 'AI asked')
    if (!(await page.$eval('.mr-target', (e) => e.disabled))) throw new Error('the target field is enabled while the AI writes')
    release()
    aiHold.p = null
    await until(async () => (await field('.mr-title')) === 'AI title', 'the AI text is in')
    if (await page.$eval('.mr-target', (e) => e.disabled)) throw new Error('the target field stayed disabled after the AI wrote')
    await closeDialog()
  })
  await step('dialog: a failed create keeps the target locked while the AI writes', async () => {
    await openTargets()
    let release
    aiHold.p = new Promise((res) => (release = res))
    const calls = aiHold.calls
    await dialogPress(/Write with AI/)
    await until(() => aiHold.calls > calls, 'AI asked')
    const saved = handlers['mr.create']
    let failed = 0
    handlers['mr.create'] = async () => { failed++; throw new Error('create refused') }
    await dialogPress(/Create now/)
    await until(() => failed === 1, 'the create failed')
    await sleep(300)
    const enabled = !(await page.$eval('.mr-target', (e) => e.disabled))
    handlers['mr.create'] = saved
    release()
    aiHold.p = null
    if (enabled) throw new Error('the target field is enabled while the AI writes')
    await until(async () => !(await page.$eval('.mr-target', (e) => e.disabled)), 'the target field is back after the AI wrote')
    await closeDialog()
  })
  await step('dialog: the caret opens nothing on a disabled target', async () => {
    await openTargets()
    let release
    holdCreate.p = new Promise((res) => (release = res))
    await until(async () => !(await dlg()).create, 'create enabled')
    await dialogPress(/Create now/)
    await until(async () => (await page.$eval('.mr-target', (e) => e.disabled)) && created.length > 0, 'creating')
    await page.$eval('.mr-route .combo-caret', (e) => e.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })))
    await sleep(200)
    const open = await page.$$eval('.combo-list', (l) => l.filter((e) => !e.hidden).length)
    if (open) throw new Error('a list opened under a disabled field')
    release()
    holdCreate.p = null
    await until(() => page.evaluate(() => document.querySelector('.mr-dialog')?.textContent.includes('Merge request created')), 'finished')
    await closeDialog()
  })
  await step('dialog: Cancel does nothing while creating', async () => {
    await openTargets()
    let release
    holdCreate.p = new Promise((res) => (release = res))
    created.length = 0
    await until(async () => !(await dlg()).create, 'create enabled')
    await dialogPress(/Create now/)
    await until(() => created.length === 1, 'creating')
    await dialogPress(/^Cancel$/)
    await sleep(300)
    const still = !!(await page.$('.mr-dialog'))
    release()
    holdCreate.p = null
    if (!still) throw new Error('Cancel closed the dialog while the create was pending')
    await until(() => page.evaluate(() => document.querySelector('.mr-dialog')?.textContent.includes('Merge request created')), 'finished')
    await closeDialog()
  })
  await step('dialog: Open merge request shows it in the panel', async () => {
    await openTargets()
    created.length = 0
    const before = mr.answer
    mr.answer = PILL // the lookup lists the one just created
    await until(async () => !(await dlg()).create, 'create enabled')
    await dialogPress(/Create now/)
    await until(() => page.evaluate(() => document.querySelector('.mr-dialog')?.textContent.includes('Merge request created')), 'finished')
    await rowIs((r) => r.pill === 'MR !12', 'the row knows it')
    const asked = mr.n
    await dialogPress(/Open merge request/)
    await until(() => page.$eval('.sheet .mrd-ref', (e) => e.textContent.includes('!12')).catch(() => false), 'its sheet, titled !12')
    if (await page.$('.mr-dialog')) throw new Error('the dialog stayed open')
    if (mr.n !== asked) throw new Error('asked the service again for a merge request the row already lists')
    await closeSheets()
    mr.answer = before
  })
  await step('dialog: Enter on a name picks that name, not a longer match', async () => {
    Object.assign(tg, { delays: {}, holds: {}, signed: true })
    await openFromButton(async (i) => ({ ...(await byTarget(i)), targets: ['main', 'pre-release', 'release'] }))
    await until(() => page.$('.mr-dialog .mr-target'), 'the dialog with its target field')
    mi.calls.length = 0
    await page.$eval('.mr-target', (e) => (e.focus(), e.select()))
    await page.keyboard.type('release')
    await page.keyboard.press('Enter')
    await sleep(300)
    const asked = mi.calls.map((c) => c.target)
    if (!asked.includes('release') || asked.includes('pre-release')) throw new Error('asked for ' + asked.join())
    await closeDialog()
  })
  await step('dialog: a branch tracking another name is not refused', async () => {
    await openFromButton(infoOf({ source: 'main', remoteSource: 'feature-x', target: 'main' }))
    await until(() => page.$('.mr-dialog'), 'the dialog opened')
    await closeDialog()
  })
  await step('dialog: swap follows the target', async () => {
    mi.calls.length = 0
    mi.fn = async (i) => (i.target === 'develop' ? infoOf({ target: 'develop', reverse: 0 }) : infoOf({ reverse: 2 }))
    await page.keyboard.down('Control')
    await page.keyboard.press('Period')
    await page.keyboard.up('Control')
    await until(() => page.$('.overlay input'), 'command list')
    await page.keyboard.type('Merge request')
    await page.keyboard.press('Enter')
    await until(() => page.$('.mr-dialog .mr-route .icon-btn'), 'the dialog')
    if (await page.$eval('.mr-route .icon-btn', (b) => b.disabled)) throw new Error('swap should be on for main')
    await pickTarget('develop')
    await until(() => page.$eval('.mr-route .icon-btn', (b) => b.disabled && /Can't swap/.test(b.title)), 'swap off with its title for develop')
    await closeDialog()
  })
  await step('dialog: the target field is not clipped', async () => {
    await openTargets()
    const bad = await page.$eval('.mr-target', (input) => {
      const r = input.getBoundingClientRect()
      const out = []
      for (let e = input.parentElement; e && !e.classList.contains('mr-dialog'); e = e.parentElement) {
        const cs = getComputedStyle(e)
        if (cs.overflow === 'visible') continue
        const b = e.getBoundingClientRect()
        if (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5 || r.left < b.left - 0.5 || r.right > b.right + 0.5) out.push(`${e.className}: input ${Math.round(r.height)}px in ${Math.round(b.height)}px`)
      }
      return { out, h: r.height }
    })
    if (bad.out.length || bad.h < 24) throw new Error('clipped: ' + JSON.stringify(bad))
    await page.screenshot({ path: path.join(SHOTS, 'side-dialog-target-field.png') })
    await closeDialog()
  })
  await step('dialog: a typed branch name is chosen', async () => {
    await openTargets()
    await page.$eval('.mr-target', (e) => (e.focus(), e.select()))
    await page.keyboard.type('develop')
    await page.keyboard.press('Enter')
    await until(async () => (await route())[1] === 'develop' && (await field('.mr-title')) === 'Feature x', 'develop chosen on Enter')
    await page.$eval('.mr-target', (e) => (e.focus(), e.select()))
    await page.keyboard.type('release')
    await page.$eval('.mr-title', (e) => e.focus()) // leaving the field
    await until(async () => (await route())[1] === 'release', 'release chosen on blur')
    await page.$eval('.mr-target', (e) => (e.focus(), e.select()))
    await page.keyboard.type('zzz')
    await until(() => page.$$eval('.combo-list .combo-empty', (e) => e.some((x) => x.textContent.includes('No branch by that name'))), 'the no-match text')
    await page.$eval('.mr-title', (e) => e.focus())
    await until(async () => (await route())[1] === 'release', 'unknown text goes back')
    await closeDialog()
  })
  await step('dialog: a backdrop click with the list open leaves nothing behind', async () => {
    await openTargets()
    await openList()
    await page.mouse.click(2, 2)
    await until(async () => !(await page.$('.mr-dialog')), 'dialog closed')
    if (await page.$('body > .combo-list')) throw new Error('the target list stayed on the page')
  })
  await step('branch row: a failed lookup is tried again after 30 seconds', async () => {
    g('switch', '-qc', 'feature-r')
    Object.assign(mr, { answer: { eligible: true, kind: 'gitlab', items: [] }, delay: 0, fail: true })
    await rowIs((r) => r.branch === 'feature-r', 'on feature-r')
    await until(() => mr.n > 0 && mr.lastFail === 'feature-r', 'the first lookup failed')
    const before = mr.n
    mr.fail = false
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await sleep(800)
    if (mr.n !== before) throw new Error('asked again at once')
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 31 * 1000 })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await rowIs((r) => r.button === 'Create MR', 'the button after the retry')
    g('switch', '-q', 'feature-x')
    await refresh()
    await rowIs((r) => r.branch === 'feature-x', 'back on feature-x')
  })
  await step('row: the lookup after a merge does not wait for the list', async () => {
    slowReviews = 4000
    handlers['reviews.detail'] = async (i) => (rec.detail.push(i), detailOf({ merge: { ready: true } }))
    handlers['reviews.act'] = async (i) => (rec.act.push(i), (mr.answer = { eligible: true, kind: 'gitlab', items: [] }), { state: 'merged' })
    await ask({ eligible: true, kind: 'gitlab', items: [mrItem()] })
    await rowIs((r) => r.pill === 'MR !12', 'the pill')
    await page.evaluate(() => document.querySelector('#branchLine .mr-pill').click())
    await until(() => page.$('.sheet .mrw-merge-btn'), 'merge button')
    await page.evaluate(() => document.querySelector('.sheet .mrw-merge-btn').click())
    await confirmPress('Merge')
    await until(async () => (await row()).button === 'Create MR', 'the button before the slow list answered', 3000)
    slowReviews = 0
    await closeSheets()
  })

  await step('full-tab refresh keeps the scrolled branch list visible and inert until replacement', async () => {
    const git = handlers.git
    let version = 'old', release
    handlers.git = async (input) => {
      const out = await git(input)
      if (input.op !== 'refs') return out
      const rows = Array.from({ length: 50 }, (_, i) => ({ name: version + '/' + i, date: now }))
      return { ...out, local: [...out.local, ...rows] }
    }
    try {
      await page.setViewport({ width: 1200, height: 700 })
      await page.goto('http://tab.gitx.test/graph.html', { waitUntil: 'domcontentloaded' })
      await until(() => page.$('#side [data-drag-ref="old/0"]'), 'initial sidebar')
      await until(() => page.$('#main .commit-row'), 'initial graph')
      const scroll = await page.$eval('#side', (el) => { el.scrollTop = 320; return el.scrollTop })
      if (!scroll) throw new Error('sidebar did not scroll')
      release = gate('refs', repo)
      version = 'new'
      await refresh()
      await until(() => heldState.refs === 'asked' && page.$('#side[inert] [data-drag-ref="old/0"]'), 'inert old sidebar')
      if (!await page.$('#main .view[inert] .commit-row')) throw new Error('old graph still active')
      if (await page.$eval('#side', (el) => el.scrollTop) !== scroll || !await page.$('.branch-chip[aria-disabled="true"]')) throw new Error('sidebar jumped or picker stayed active')
      release()
      await until(() => page.$('#side:not([inert]) [data-drag-ref="new/0"]'), 'live new sidebar')
      if (await page.$eval('#side', (el) => el.scrollTop) !== scroll || await page.$('#side [data-drag-ref="old/0"]')) throw new Error('scroll or branch replacement lost: ' + (await page.$eval('#side', (el) => el.scrollTop + '/' + el.scrollHeight + '/' + el.clientHeight)) + ' want ' + scroll)
    } finally {
      release?.()
      handlers.git = git
      await page.goto('about:blank')
      await page.setViewport({ width: 340, height: 820 })
    }
  })

  const withPendingReviews = async (body, { unbound = false } = {}) => {
    const pending = handlers['ui.pending']
    const release = gate('ui.pending', undefined)
    let consumed = false
    handlers['ui.pending'] = async () => {
      if (consumed) return null
      consumed = true
      return { tab: 'reviews' }
    }
    try {
      await page.goto('http://tab.gitx.test/graph.html' + (unbound ? '?unbound' : ''), { waitUntil: 'domcontentloaded' })
      await until(() => heldState['ui.pending'] === 'asked', 'startup held')
      await body(release)
    } finally {
      release()
      handlers['ui.pending'] = pending
      await page.goto('about:blank')
    }
  }
  const reviewsShown = () => page.$eval('#tabs .tab.active', (el) => el.textContent.includes('MR / PR'))
  await step('a startup Reviews request survives F5 in a Git Control tab', async () => {
    await withPendingReviews(async (release) => {
      await page.keyboard.press('F5')
      await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'F5 resolved the document repository')
      release()
      await until(reviewsShown, 'pending Reviews tab applied')
    })
  })
  for (const order of ['cancel before', 'cancel after', 'fail after']) {
    await step(`Open path: ${order} ui.pending restores the document and Reviews`, async () => {
      await withPendingReviews(async (release) => {
        const target = path.join(root, 'empty-' + order)
        mkdirSync(target)
        const check = handlers['repo.check']
        const fail = order === 'fail after' ? gate('repo.check', target) : null
        if (fail) handlers['repo.check'] = async () => { throw new Error('path check refused') }
        try {
          await openPath(picker, target)
          if (fail) await until(() => heldState['repo.check'] === 'asked', 'path check held')
          else await until(() => page.$eval('.dialog button[type=submit]', (b) => b.textContent === 'git init'), 'init prompt')
          if (order.endsWith('after')) {
            release()
            await until(() => heldState['ui.pending'] === 'answered', 'startup answered')
          }
          if (fail) {
            fail()
            await until(() => page.$eval('#toasts', (el) => el.textContent.includes('path check refused')), 'failure reported')
          } else {
            await page.keyboard.press('Escape')
            await until(async () => !(await page.$('.dialog')), 'init cancelled')
          }
          release()
          await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'document repository loaded')
          await until(reviewsShown, 'Reviews restored')
        } finally {
          fail?.()
          handlers['repo.check'] = check
        }
      })
    })
  }
  const askInit = async (name) => {
    const target = path.join(root, name)
    mkdirSync(target)
    await openPath(picker, target)
    await until(() => page.evaluate(() => document.querySelector('.dialog button[type=submit]')?.textContent === 'git init'), 'init prompt')
  }
  await step('showing an unbound tab resumes interrupted startup once across both visibility listeners', async () => {
    await withPendingReviews(async (release) => {
      await askInit('hidden-unbound-tab')
      release()
      await until(() => heldState['ui.pending'] === 'answered', 'startup answered')
      await setShown(false)
      await clickCurrent('.dialog button[type=button]')
      await until(async () => !(await page.$('.dialog')), 'init cancelled while hidden')
      await showStartupOnce({ tab: true })
    }, { unbound: true })
  })
  await step('cancelling Open path at startup resolves focus for a tab without a document repository', async () => {
    await withPendingReviews(async (release) => {
      await askInit('unbound-tab')
      release()
      await until(() => heldState['ui.pending'] === 'answered', 'startup answered')
      const status = gate('status', repo, (input) => input.args?.fresh)
      try {
        await page.keyboard.press('Escape')
        await until(() => heldState.status === 'asked', 'initial focused status before the focus poll', 2500)
        status()
        await until(reviewsShown, 'Reviews on the focused repository')
        await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'focused repository loaded')
      } finally {
        status()
      }
    }, { unbound: true })
  })
  for (const preview of [false, true]) {
    await step(preview ? 'cancelling Open path resumes the cached document preview' : 'a second cancellation restarts an interrupted document fallback', async () => {
      await withPendingReviews(async (release) => {
        let reads = 0
        const lookup = gate('repo.inside', repo, () => ++reads === 1)
        const status = gate('status', repo, (input) => input.args?.fresh)
        try {
          if (preview) {
            await page.evaluate((p) => localStorage.setItem('gitx.snap.' + p, JSON.stringify({ repo: p, status: { toplevel: p, branch: 'preview' } })), repo)
          } else await askInit('first-cancel')
          release()
          await until(() => heldState['ui.pending'] === 'answered', 'startup answered')
          if (!preview) await page.keyboard.press('Escape')
          await until(() => heldState['repo.inside'] === 'asked', 'document lookup held')
          if (preview && !await page.$('body.is-loading-repo #main .repo-loading')) throw new Error('expected cached preview')
          await askInit(preview ? 'preview-cancel' : 'second-cancel')
          await page.keyboard.press('Escape')
          await until(() => heldState.status === 'asked', 'initial document status resumed')
          lookup()
          await until(() => heldState['repo.inside'] === 'answered', 'superseded lookup finished')
          status()
          await until(() => page.evaluate(() => document.querySelector('#repoName').textContent === 'app'
            && !document.body.classList.contains('is-loading-repo') && !document.querySelector('#main .repo-loading')), 'live document repository')
          await until(reviewsShown, 'startup Reviews preserved')
        } finally {
          lookup()
          status()
        }
      })
    })
  }
  await step('a running clone lets the startup Reviews request through', async () => {
    await withPendingReviews(async (release) => {
      const git = handlers.git
      handlers.git = (input) => input.op === 'clone' ? repo2 : git(input)
      const finish = gate('clone', repo2)
      try {
        await startCreation(picker, 'clone', repo2)
        await until(() => heldState.clone === 'asked', 'clone held')
        release()
        await until(reviewsShown, 'Reviews applied before clone finished')
        await until(() => page.$eval('#repoName', (el) => el.textContent === 'app'), 'document loaded during clone')
        finish()
        await until(() => page.$eval('#repoName', (el) => el.textContent === 'other'), 'clone opened')
      } finally {
        finish()
        handlers.git = git
      }
    })
  })

  if (errors.length) results.push([false, 'page errors: ' + errors.join(' | ')]), console.log('FAIL  page errors', errors)
} catch (e) {
  results.push([false, 'crash'])
  console.log('CRASH', e.stack)
} finally {
  await browser?.close()
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {}
}
const passed = results.filter((r) => r[0]).length
console.log(`${passed}/${results.length} passed`)
process.exit(passed === results.length ? 0 : 1)

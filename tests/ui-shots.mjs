// UI review pictures: the same made-up project as screenshots.mjs (fake GitLab, fake Orca), one PNG per view.
//   node ui-shots.mjs <plugin folder> <output folder>   env: THEME=dark|light  SIZE=1500x900  ONLY=graph,commit,...
// Also prints rows visible in the graph and the Changes list (density).
import { frozenOrca } from './frozen-orca.mjs'
import { atCleanup } from './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { githubFake, bitbucketFake } from './ui-forges.mjs'
import { SETS, scanValues, SCALE, scanScale } from './ui-values.mjs'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'
import { r6Scan, r6Scrollers, r6ScrollTo, r6Untranslated } from './ui-r6.mjs'
import { r7Scan } from './ui-r7.mjs'
import { r8Scan } from './ui-r8.mjs'
import { r9oFit } from './ui-r9o.mjs'
import { rules as uiRules, rEnglish } from './ui-rules.mjs'
import { r9cDialog, r9rUnnamed, r9cRing, r9eFit, r9gTwice, r9iBare, r9iGraph, r9iAxis, r9jLook, r9kLook } from './ui-r9c.mjs'
import { r9vRows, r9vFrame, r9vCut, r9vFields } from './ui-r9v.mjs'
import { r9Taps, r9TabRows, r9Graph, r9Sizes, r9SizeFaults, r9Env, r9Bar, r9MrPage, r9Gaps } from './ui-r9.mjs'
const sizesSeen = {}
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import http from 'node:http'
import puppeteer from 'puppeteer-core'

const PLUGIN = process.argv[2]
const OUT = process.argv[3]
const THEME = process.env.THEME || 'dark'
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null
mkdirSync(OUT, { recursive: true })
// Chrome where each OS puts it (or CHROME=/path/to/chrome)
const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'

// a neutral folder at the drive root, so no real user name or temp path shows in a picture
const fakeStore = {} // round 9u: the fake host's storage (FAKE_SERVER=1)
if (process.env.WHATS_NEW) fakeStore['serverScans.v1'] = {} // round 9v, part 7: an older version left this, so this start is an update
const root = mkdtempSync(path.join(process.env.SHOTS_ROOT || path.parse(process.cwd()).root, 'work-'))
process.env.GIT_CONFIG_GLOBAL = path.join(root, 'global.gitconfig') // never the person's real config
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Kit T.\n\temail = kit@acme.example\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
// Hide gh/glab: nothing may reach a real GitHub/GitLab account.
process.env.PATH = pathWithoutForgeClis()
process.env.GITX_NO_BROWSER = '1'
// AI windows: stand-in agents only, never a real AI CLI or account
const aiDir = mkdtempSync(path.join(tmpdir(), 'gitx-shots-ai-'))
const answer = ['## What changed', 'The checkout steps from feature/checkout-flow join main: address, payment and summary.', '', '## Why', 'Customers can now pay by card with 3-D Secure.', ''].join('\n')
for (const bin of ['claude', 'codex', 'copilot', 'gemini', 'opencode']) writeFileSync(path.join(aiDir, bin + '.mjs'), 'process.stdin.resume();process.stdin.on("end",()=>process.stdout.write(' + JSON.stringify(answer) + '))\n')
process.env.GIT_CONTROL_AI_BIN_DIR = aiDir
process.env.GITX_AI_SCRIPT = fileURLToPath(new URL('./fake-ai-agent.mjs', import.meta.url))

let browser = null
const checkFails = [] // the checks view: any entry makes the run fail
try {
  // ---------- a realistic little project ----------
  const origin = path.join(root, 'origin.git')
  const code = path.join(root, 'code') // the folder the repos live in (Repos overview shows …\code\name)
  mkdirSync(code)
  const repo = path.join(code, 'acme-web')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  execFileSync('git', ['clone', '-q', origin, repo])
  const now = Math.floor(Date.now() / 1000)
  let clock = now - 9 * 86400
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim()
  const write = (f, t) => {
    mkdirSync(path.dirname(path.join(repo, f)), { recursive: true })
    writeFileSync(path.join(repo, f), t)
  }
  const people = [
    ['Kit T.', 'kit@acme.example'],
    ['Mali K.', 'mali@acme.example'],
    ['Niran P.', 'niran@acme.example'],
    ['Ploy S.', 'ploy@acme.example']
  ]
  const commit = (msg, who = 0, step = 3 * 3600) => {
    clock += step
    const [name, email] = people[who]
    execFileSync('git', ['add', '-A'], { cwd: repo })
    execFileSync('git', ['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-qm', msg], { cwd: repo, env: { ...process.env, GIT_AUTHOR_DATE: `${clock} +0700`, GIT_COMMITTER_DATE: `${clock} +0700` } })
  }
  g('config', 'core.autocrlf', 'false')
  write('package.json', '{\n  "name": "acme-web",\n  "version": "1.3.0"\n}\n')
  write('src/app.ts', 'export const app = () => "acme"\n')
  commit('chore: set up the web app with Vite and TypeScript', 0)
  write('src/auth/login.ts', 'export async function login(user: string) {\n  return fetch("/api/login", { method: "POST", body: user })\n}\n')
  commit('feat(auth): sign in with email and password', 1)
  write('src/cart/cart.ts', 'export const cart: string[] = []\n')
  commit('feat(cart): add items to the cart and keep them across reloads', 2)
  g('tag', '-a', 'v1.3.0', '-m', 'v1.3.0')
  g('push', '-q', '-u', 'origin', 'main', '--tags')
  // a finished feature merged back
  g('switch', '-qc', 'feature/checkout-flow')
  write('src/checkout/address.ts', 'export const address = {}\n')
  commit('feat(checkout): shipping address step', 3)
  write('src/checkout/payment.ts', 'export const payment = {}\n')
  commit('feat(checkout): card payment with 3-D Secure', 3)
  write('src/checkout/summary.ts', 'export const summary = {}\n')
  commit('feat(checkout): order summary and confirmation email', 1)
  g('push', '-q', '-u', 'origin', 'feature/checkout-flow')
  g('switch', '-q', 'main')
  write('src/auth/login.ts', 'export async function login(user: string) {\n  return fetch("/api/login", { method: "POST", body: user, signal: AbortSignal.timeout(15000) })\n}\n')
  commit('fix(auth): time out a hanging sign-in after 15 seconds', 2)
  clock += 3600
  execFileSync('git', ['-c', 'user.name=Mali K.', '-c', 'user.email=mali@acme.example', 'merge', '--no-ff', '-q', '-m', "Merge branch 'feature/checkout-flow'", 'feature/checkout-flow'], { cwd: repo, env: { ...process.env, GIT_AUTHOR_DATE: `${clock} +0700`, GIT_COMMITTER_DATE: `${clock} +0700` } })
  write('package.json', '{\n  "name": "acme-web",\n  "version": "1.4.0"\n}\n')
  commit('chore(release): 1.4.0', 0)
  g('tag', '-a', 'v1.4.0', '-m', 'v1.4.0')
  g('push', '-q', 'origin', 'main', '--tags')
  // work in progress on two branches
  g('switch', '-qc', 'feature/search-filters')
  write('src/search/filters.ts', 'export const filters = { price: [0, 100] }\n')
  commit('feat(search): price and brand filters', 0)
  write('src/search/facets.ts', 'export const facets = []\n')
  commit('feat(search): show result counts beside each filter', 0)
  g('push', '-q', '-u', 'origin', 'feature/search-filters')
  write('src/search/url.ts', 'export const toQuery = (f: object) => new URLSearchParams(f as any)\n')
  commit('feat(search): keep the chosen filters in the URL', 0, 5400)
  g('switch', '-q', 'main')
  g('switch', '-qc', 'fix/cart-rounding')
  write('src/cart/total.ts', 'export const total = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100\n')
  commit('fix(cart): round the total to two decimals', 2)
  g('push', '-q', '-u', 'origin', 'fix/cart-rounding')
  g('switch', '-q', 'main')
  write('src/home/hero.tsx', 'export const Hero = () => <h1>Spring sale</h1>\n')
  commit('feat(home): spring sale banner', 1, 4 * 3600)
  g('push', '-q', 'origin', 'main')
  write('src/home/hero.tsx', 'export const Hero = () => <h1>Spring sale: up to 40% off</h1>\n')
  commit('copy(home): say how big the sale is', 3, 2 * 3600)
  // the checked-out branch: search filters, with changes still being made
  g('switch', '-q', 'feature/search-filters')
  if (process.env.LONG_BRANCH) g('switch', '-qc', 'feature/JIRA-12345-' + 'make-the-checkout-page-remember-the-chosen-shipping-option-'.repeat(2).slice(0, 81))
  // round 9k, item 10: a commit whose title is far too long for one line (and a body), to read in full on a phone
  if (process.env.LONG_TITLE) { write('src/search/long.ts', 'export const long = 1\n'); commit('feat(search): ' + 'keep every chosen filter, the sort order and the page in the address so that a shared link opens exactly the same results '.repeat(2).slice(0, 276) + '\n\nThe body says why, in a few lines that also must be readable on a phone.', 1, 1800) }
  if (process.env.MANY_REFS) for (let i = 1; i <= 13; i++) g('branch', 'release/2026-' + String(i).padStart(2, '0'))
  // round 9v, part 6, B3: the pairwise states of the repository itself. conflict: a merge stopped on one file; rebase: a
  // rebase stopped on one file; hook: a pre-commit hook that refuses; gitfail: another Git holds the index lock
  if (['conflict', 'rebase'].includes(process.env.STATE)) {
    const cur = g('branch', '--show-current').trim()
    g('switch', '-qc', 'fix/hero-copy'); write('src/home/hero.tsx', 'export const Hero = () => <h1>Spring sale: 40% off everything</h1>\n'); commit('copy(home): a shorter sale line', 1, 1700)
    g('switch', '-q', cur); write('src/home/hero.tsx', 'export const Hero = () => <h1>Spring sale: up to 40% off, today only</h1>\n'); commit('copy(home): today only', 1, 1600)
    try { execFileSync('git', ['-c', 'user.name=Kit T.', '-c', 'user.email=kit@acme.example', ...(process.env.STATE === 'conflict' ? ['merge', '-q', 'fix/hero-copy'] : ['rebase', '-q', 'fix/hero-copy'])], { cwd: repo, stdio: 'ignore' }) } catch {}
  }
  if (process.env.STATE === 'hook') { const h = path.join(repo, '.git', 'hooks'); mkdirSync(h, { recursive: true }); writeFileSync(path.join(h, 'pre-commit'), '#!/bin/sh\necho "lint: src/search/filters.ts: 3 problems"\nexit 1\n', { mode: 0o755 }) }
  if (process.env.STATE === 'gitfail') writeFileSync(path.join(repo, '.git', 'index.lock'), '')
  // round 6, item 23: the big state (a 120-character branch, 60 branches, 120 changed files, a very long path)
  const STATE = process.env.STATE || ''
  if (STATE === 'bulk') {
    for (let i = 1; i <= 60; i++) g('branch', `topic/${String(i).padStart(2, '0')}-` + 'a-rather-long-topic-name'.slice(0, 6 + (i % 18)))
    g('switch', '-qc', ('feature/PROJ-98765-' + 'make-the-order-summary-show-every-discount-line-and-the-shipping-estimate-'.repeat(2)).slice(0, 120))
    for (let i = 1; i <= 120; i++) write(`src/generated/locales/region-${String(i).padStart(3, '0')}/very/deep/folder/structure/messages-and-labels.json`, '{}\n')
  }
  write('src/search/filters.ts', 'export const filters = {\n  price: [0, 100],\n  brand: [] as string[],\n  inStock: true\n}\n')
  write('src/search/facets.ts', 'export const facets = []\n\nexport function count(name: string) {\n  return facets.filter((f) => f === name).length\n}\n')
  write('src/search/sort.ts', 'export type Sort = "relevance" | "price-asc" | "price-desc" | "newest"\n')
  // looks like a GitLab project; pushes still go to the local test remote
  // STATE=http (round 9b, item 9): the server is reached over plain http on another machine, not allowed yet, so
  // every server view shows 0.28.2's http notice instead of sending the login
  g('remote', 'set-url', 'origin', process.env.STATE === 'http' ? `http://${process.env.FORGE || 'gitlab'}.example.test:8080/acme/web.git` : `https://${process.env.FORGE || 'gitlab'}.example.test/acme/web.git`)
  if (process.env.FORGE) g('config', 'gitcontrol.provider', process.env.FORGE)
  g('remote', 'set-url', '--push', 'origin', origin.replace(/\\/g, '/'))
  g('config', 'credential.helper', '!f() { echo username=kit; echo password=TESTTOKEN; }; f')
  // round 9q, item 10: NOPUB=1 leaves the branch unpublished (no upstream), so the header shows "not published"
  if (process.env.NOPUB) try { g('branch', '--unset-upstream') } catch {} // (no upstream yet: already unpublished)
  const head = g('rev-parse', 'HEAD')

  // ---------- fake GitLab ----------
  const iso = (secAgo) => new Date((now - secAgo) * 1000).toISOString()
  const mrs = [
    { iid: 42, title: 'feat(search): price, brand and stock filters', author: 'mali', source: 'feature/search-filters', role: 'review', ago: 1800 },
    { iid: 41, title: 'fix(cart): round the total to two decimals', author: 'kit', source: 'fix/cart-rounding', role: 'mine', ago: 5400 },
    { iid: 39, title: 'feat(account): order history with reorder button', author: 'mali', source: 'feature/order-history', role: 'assigned', ago: 3 * 86400 }
  ]
  if (STATE === 'bulk' || process.env.LONG_MR_BRANCH) mrs[1].source = ('fix/PROJ-4321-' + 'round-the-cart-total-to-two-decimals-in-every-currency-and-show-the-rounding-line-'.repeat(2)).slice(0, 120) // round 9p, item 16
  if (STATE === 'bulk') mrs[0].title = 'feat(search): ' + 'price, brand, stock, colour, size and rating filters that remember the last choice; '.repeat(2)
  const mrJson = (m) => ({ iid: m.iid, project_id: 7, web_url: `https://gitlab.example.test/acme/web/-/merge_requests/${m.iid}`, title: m.title, author: { username: m.author }, source_branch: m.source, target_branch: 'main', updated_at: iso(m.ago), references: { full: `acme/web!${m.iid}` }, detailed_merge_status: globalThis.__approved ? 'mergeable' : 'not_approved', ...(process.env.ROV_MR && m.iid === 41 ? { has_conflicts: true } : {}) }) // round 9r, item 23: ROV_MR=1, my !41 has conflicts // round 9n: the list says what the page says
  // the project's recent pipelines: one branch's, or every branch's for the Pipelines tab
  const PIPES = [
    // round 9g, item 4 (R9G_NEWER=1): a newer run on the checked-out commit in another state than the chip's (the chip
    // shows the commit's last pipeline, #318 failed): the chip must still open #318
    ...(process.env.R9G_NEWER ? [{ id: 326, status: 'success', ref: 'feature/search-filters', sha: head, source: 'web', at: 120, dur: 300, who: ['kit', 'Kit T.'], title: 'feat(search): price and brand filters (run again)' }] : []),
    { id: 324, status: 'running', ref: 'refs/merge-requests/142/head', sha: 'c52c11e9a8', source: 'merge_request_event', at: 240, who: ['mali', 'Mali K.'], title: 'feat(search): keep the chosen filters in the URL' },
    { id: 321, status: 'success', ref: 'v1.4.0', tag: true, sha: '024b47e1a2', source: 'push', at: 1500, dur: 346, who: ['kit', 'Kit T.'], title: 'chore(release): 1.4.0' },
    { id: 318, status: 'failed', ref: 'feature/search-filters', sha: head, source: 'push', at: 5000, dur: 412, who: ['kit', 'Kit T.'], title: 'feat(search): price and brand filters' },
    { id: 316, status: 'success', ref: 'main', sha: 'fcfb7493b1', source: 'push', at: 9000, dur: 362, who: ['niran', 'Niran P.'], title: 'fix(cart): round the total once, at the end' },
    { id: 314, status: 'success', ref: 'refs/merge-requests/139/head', sha: '4251660c0d', source: 'merge_request_event', at: 15000, dur: 331, who: ['ploy', 'Ploy S.'], title: 'feat(account): order history page' },
    { id: 311, status: 'success', ref: 'feature/search-filters', sha: head, source: 'push', at: 90000, dur: 388, who: ['kit', 'Kit T.'], title: 'feat(search): show result counts beside each filter' },
    { id: 305, status: 'canceled', ref: 'feature/checkout-flow', sha: '2f1080d7e4', source: 'web', at: 170000, dur: 95, who: ['mali', 'Mali K.'], title: 'feat(checkout): card payment with 3-D Secure' }
  ]
  // round 6, item 32: FORGE=github|bitbucket serves the same data as GitHub or Bitbucket would
  const FORGE = process.env.FORGE || 'gitlab'
  const FORGE_HOST = `${FORGE}.example.test`
  const forgeFake = FORGE === 'github' ? githubFake({ mrs, pipes: PIPES, head, iso, host: FORGE_HOST }) : FORGE === 'bitbucket' ? bitbucketFake({ mrs, pipes: PIPES, head, iso, host: FORGE_HOST }) : null
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      if (STATE === 'offline') return req.socket.destroy() // the server cannot be reached
      if (STATE === 'signedout') return (res.writeHead(401, { 'Content-Type': 'application/json' }), res.end(JSON.stringify({ message: '401 Unauthorized' })))
      if (STATE === 'loading') return // never answers: the views stay loading
      // round 9q, item 7: two more states for the state table: the forge answers 504 (a gateway that timed out), or has nothing
      if (STATE === 'timeout') return (res.writeHead(504, { 'Content-Type': 'text/html' }), res.end('<html><body><h1>504 Gateway Time-out</h1></body></html>'))
      if (STATE === 'empty' && req.method === 'GET' && /\/(merge_requests|pipelines|pulls|pullrequests)(\?|$)/.test(req.url.replace(/^\/api\/v4/, ''))) return (res.writeHead(200, { 'Content-Type': 'application/json' }), res.end(FORGE === 'bitbucket' ? '{"values":[]}' : FORGE === 'github' && /pipelines|actions/.test(req.url) ? '{"workflow_runs":[]}' : '[]'))
      const u = new URL(req.url, 'http://x')
      const p = u.pathname.replace(/^\/api\/v4/, '')
      ;(globalThis.__reqLog ||= []).push(`${req.method} ${p}`) // round 9k: what the server was asked to do (keyboard tasks check it)
      const send = (o, code = 200) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(o)))
      if (req.method === 'POST' && /^\/projects\/[^/]+\/merge_requests$/.test(p)) return send({ iid: 99, title: 'kb', web_url: 'https://gitlab.example.test/acme/web/-/merge_requests/99', state: 'opened' }, 201)
      if (forgeFake) return forgeFake(req, u, send, (t) => (res.writeHead(200, { 'Content-Type': 'text/plain' }), res.end(t)))
      if (p === '/user') return send({ id: 1, username: 'kit', login: 'kit', name: 'Kit T.' })
      if (p === '/projects/acme%2Fweb') return send({ id: 7, remove_source_branch_after_merge: true, squash_option: 'default_off' })
      if (p.endsWith('/members/all')) return send([{ id: 1, username: 'kit', name: 'Kit T.' }, { id: 2, username: 'mali', name: 'Mali K.' }, { id: 3, username: 'niran', name: 'Niran P.' }, { id: 4, username: 'ploy', name: 'Ploy S.' }])
      if (/\/merge_requests$/.test(p) && req.method === 'GET') {
        const role = u.search.includes('reviewer_username') ? 'review' : u.search.includes('assignee_username') ? 'assigned' : u.search.includes('author_username') ? 'mine' : 'repo'
        return send(mrs.filter((m) => role === 'repo' || m.role === role).map(mrJson))
      }
      const md = p.match(/^\/projects\/7\/merge_requests\/(\d+)(\/\w+)?$/)
      if (md) {
        const m = mrs.find((x) => x.iid === +md[1]) || mrs[1]
        const sub = md[2] || ''
        if (!sub)
          return send({
            ...mrJson(m),
            state: 'opened',
            description: '## Why\nShoppers asked to narrow long result lists without leaving the page.\n\n## What changed\n- **Price** range, **brand** and **in stock** filters on the results page\n- Each filter shows how many results it leaves\n- Chosen filters stay in the URL, so a search can be shared\n\n## Testing\n- [x] Unit tests for `toQuery` and `count`\n- [x] Manual check on mobile Safari\n- [ ] Product sign-off on the filter order',
            created_at: iso(2 * 86400),
            sha: head,
            labels: ['search', 'frontend'],
            reviewers: [{ username: 'kit' }, { username: 'niran' }],
            assignees: [{ username: 'mali' }],
            changes_count: '6',
            // round 9q, item 8: !42 is the checked-out branch's request: its head pipeline is that commit's newest one (#318,
            // failed), as the header and the Pipelines tab say; the others' pipelines passed
            head_pipeline: m.iid === 42 ? { id: 318, status: 'failed', web_url: 'https://gitlab.example.test/acme/web/-/pipelines/318' } : process.env.ROV_MR && m.iid === 39 ? { id: 324, status: 'running' } : { status: 'success' }, // ROV_MR=1: !39's pipeline still runs
            detailed_merge_status: globalThis.__approved ? 'mergeable' : 'not_approved',
            squash: true,
            force_remove_source_branch: true,
            user: { can_merge: true }
          })
        if (sub === '/approve' && req.method === 'POST') return ((globalThis.__approved = true), send({ approvals_left: 0 }))
        if (sub === '/merge' && req.method === 'PUT') return send({ ...mrJson(m), state: 'merged' })
        if (sub === '/approvals' && process.env.ROV_MR && m.iid === 42 && !globalThis.__approved) return send({ approvals_required: 2, approvals_left: 1, approved_by: [{ user: { username: 'kit' } }], user_has_approved: true, user_can_approve: false }) // ROV_MR=1: I approved !42, not merged
        if (sub === '/approvals') return globalThis.__approved ? send({ approvals_required: 2, approvals_left: 0, approved_by: [{ user: { username: 'niran' } }, { user: { username: 'kit' } }], user_has_approved: true, user_can_approve: false }) : send({ approvals_required: 2, approvals_left: 1, approved_by: [{ user: { username: 'niran' } }], user_has_approved: false, user_can_approve: true })
        // round 9h (0.29.3): MANY_NOTES=n gives the request n comments, a page of 100 at a time with a Link header
        if (sub === '/notes' && process.env.MANY_NOTES) {
          const n = +process.env.MANY_NOTES, pg = +(new URL(req.url, 'http://x').searchParams.get('page') || 1), last = Math.ceil(n / 100)
          const all = Array.from({ length: n }, (_, i) => ({ id: 9000 + i, body: `Comment ${n - i} of ${n}: a reply in a long review.`, author: { username: ['kit', 'mali', 'niran', 'ploy'][i % 4] }, created_at: iso(60 * (i + 1)) }))
          const link = [pg < last && `<http://x${req.url.split('?')[0]}?per_page=100&page=${pg + 1}>; rel="next"`, `<http://x${req.url.split('?')[0]}?per_page=100&page=${last}>; rel="last"`].filter(Boolean).join(', ')
          res.writeHead(200, { 'Content-Type': 'application/json', Link: link })
          return res.end(JSON.stringify(all.slice((pg - 1) * 100, pg * 100)))
        }
        if (sub === '/notes')
          return send([
            { system: true, body: 'added 3 commits', author: { username: 'mali' } },
            { body: 'Nice. The counts make the filters much easier to trust.', author: { username: 'niran' }, created_at: iso(86400) },
            { body: 'Could the brand list be sorted by result count instead of A–Z?', author: { username: 'niran' }, created_at: iso(20000), position: { new_path: 'src/search/facets.ts', new_line: 4 } },
            { body: 'Good idea, done in the latest commit.', author: { username: 'mali' }, created_at: iso(7200) },
            { body: 'Checked on a small screen too: the filter chips wrap nicely.', author: { username: 'kit' }, created_at: iso(6000) },
            { body: 'Should the price slider remember the last range?', author: { username: 'mali' }, created_at: iso(5100) },
            { body: 'Yes, it is in the URL with the rest.', author: { username: 'kit' }, created_at: iso(4200) },
            { body: 'Tests pass locally; waiting for the pipeline.', author: { username: 'mali' }, created_at: iso(3300) },
            { body: 'Looks good to me after the last change.', author: { username: 'kit' }, created_at: iso(2400) }
          ])
        // round 9d: the request's changes (the AI review and the Changes tab read them)
        const fakeChanges = [{ old_path: 'src/search/facets.ts', new_path: 'src/search/facets.ts', diff: '@@ -1,3 +1,4 @@\n export const facets = [\n-  "brand",\n+  "brand",\n+  "price",\n ]\n' }]
        if (sub === '/changes') return send({ ...mrJson(m), description: 'Filters', changes: fakeChanges, overflow: false, diff_refs: { head_sha: head } })
        if (sub === '/diffs') return send(fakeChanges)
        if (sub === '/commits')
          return send([
            { id: head, title: 'feat(search): keep the chosen filters in the URL', author_name: 'Mali K.', created_at: iso(5400) },
            { id: head.slice(0, 12) + 'a'.repeat(28), title: 'feat(search): show result counts beside each filter', author_name: 'Kit T.', created_at: iso(86400) },
            { id: head.slice(0, 12) + 'b'.repeat(28), title: 'feat(search): price and brand filters', author_name: 'Kit T.', created_at: iso(2 * 86400) }
          ])
      }
      const pjson = (x) => ({ id: x.id, status: x.status, ref: x.ref, sha: x.sha, source: x.source, web_url: `https://gitlab.example.test/acme/web/-/pipelines/${x.id}`, created_at: iso(x.at), updated_at: iso(x.at - (x.dur || 0)) })
      const pc = p.match(/\/repository\/commits\/([0-9a-f]+)$/)
      if (pc && pc[1] !== head && PIPES.some((x) => x.sha === pc[1])) return send({ title: PIPES.find((x) => x.sha === pc[1]).title })
      if (/\/repository\/commits\/[0-9a-f]+$/.test(p)) return send({ title: 'feat(search): price and brand filters', last_pipeline: { id: 318, status: 'failed', web_url: 'https://gitlab.example.test/acme/web/-/pipelines/318' } })
      if (/\/pipelines$/.test(p)) return send(PIPES.filter((x) => !u.search.includes('ref=') || u.search.includes('ref=' + encodeURIComponent(x.ref))).map(pjson)) // the fake does not filter by commit (sha=): GitLab does
      const pd = p.match(/\/pipelines\/(\d+)$/)
      if (pd) {
        const x = PIPES.find((y) => y.id === +pd[1]) || PIPES[0]
        return send({ ...pjson(x), user: { username: x.who[0], name: x.who[1] }, duration: x.dur ?? null, finished_at: x.status === 'running' ? null : iso(x.at - (x.dur || 0)), tag: !!x.tag })
      }
      const pj = p.match(/\/pipelines\/(\d+)\/jobs$/)
      if (pj && +pj[1] === 324) return send([{ id: 9105, name: 'deploy preview', stage: 'deploy', status: 'created' }, { id: 9104, name: 'e2e', stage: 'test', status: 'running' }, { id: 9103, name: 'unit tests', stage: 'test', status: 'success' }, { id: 9101, name: 'build', stage: 'build', status: 'success' }])
      if (pj && +pj[1] !== 318) return send([{ id: 9205, name: 'deploy', stage: 'deploy', status: +pj[1] === 305 ? 'canceled' : 'success' }, { id: 9203, name: 'unit tests', stage: 'test', status: 'success' }, { id: 9201, name: 'build', stage: 'build', status: 'success' }])
      if (/\/pipelines\/\d+\/jobs$/.test(p))
        return send([
          { id: 9001, name: 'install', stage: 'build', status: 'success', duration: 41, web_url: 'https://x/j/9001' },
          { id: 9003, name: 'build', stage: 'build', status: 'success', duration: 96, web_url: 'https://x/j/9003' },
          { id: 9002, name: process.env.LONG_JOB ? 'unit tests on node 22 with coverage for every package in the workspace' : 'unit tests', stage: 'test', status: 'failed', duration: 128, web_url: 'https://x/j/9002' },
          { id: 9004, name: 'lint', stage: 'test', status: process.env.TWO_FAILED ? 'failed' : 'success', duration: 37, web_url: 'https://x/j/9004' }, // round 9r, item 19: TWO_FAILED gives two failed jobs
          { id: 9005, name: 'deploy preview', stage: 'deploy', status: 'skipped', duration: null, web_url: 'https://x/j/9005' }
        ])
      if (/\/jobs\/9002\/trace$/.test(p))
        return (res.writeHead(200, { 'Content-Type': 'text/plain' }), res.end(['$ pnpm test --run', '', ' ✓ src/search/url.test.ts (4 tests) 12ms', ' ✓ src/cart/total.test.ts (6 tests) 9ms', ' ✗ src/search/facets.test.ts (3 tests | 1 failed) 21ms', '   × count › counts each brand once', '     AssertionError: expected 2 to be 1', '       at src/search/facets.test.ts:14:27', '', ' Test Files  1 failed | 2 passed (3)', '      Tests  1 failed | 12 passed (13)', 'ERROR: Job failed: exit code 1', ''].join('\n')))
      send([])
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); atCleanup(() => new Promise((r) => server.close(r)))
  process.env.GITX_API_BASE = `http://127.0.0.1:${server.address().port}${({ gitlab: '/api/v4', github: '', bitbucket: '/2.0' })[FORGE]}`

  // ---------- more repositories beside it (Repos overview) ----------
  const sib = (name, branch = 'main') => {
    const bare = path.join(root, `${name}-origin.git`)
    const dir = path.join(code, name)
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
    execFileSync('git', ['clone', '-q', bare, dir])
    const run = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim()
    const put = (f, t) => (mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), writeFileSync(path.join(dir, f), t))
    put('README.md', `# ${name}\n`)
    run('add', '.')
    run('commit', '-qm', 'Initial commit')
    run('push', '-qu', 'origin', 'main')
    if (branch !== 'main') {
      run('switch', '-qc', branch)
      put('src/index.ts', 'export {}\n')
      run('add', '.')
      run('commit', '-qm', `Start ${branch}`)
      run('push', '-qu', 'origin', branch)
    }
    return { dir, bare, run, put }
  }
  const theirs = (repoInfo, branch, n) => {
    const other = path.join(root, path.basename(repoInfo.dir) + '-other')
    execFileSync('git', ['clone', '-q', '-b', branch, repoInfo.bare, other])
    for (let i = 0; i < n; i++) {
      writeFileSync(path.join(other, `change-${i}.md`), `change ${i}\n`)
      execFileSync('git', ['add', '.'], { cwd: other })
      execFileSync('git', ['commit', '-qm', `Teammate change ${i}`], { cwd: other })
    }
    execFileSync('git', ['push', '-q'], { cwd: other })
    rmSync(other, { recursive: true, force: true })
    repoInfo.run('fetch', '-q')
  }
  const api = sib('acme-api', 'feature/checkout-v2')
  theirs(api, 'feature/checkout-v2', 3) // behind by 3
  const admin = sib('acme-admin')
  admin.put('src/orders/table.tsx', 'export const Table = () => null\n')
  admin.run('add', '.')
  admin.run('commit', '-qm', 'Orders table')
  admin.put('src/orders/filters.tsx', 'export const Filters = () => null\n')
  admin.put('README.md', '# acme-admin\n\nOrders and refunds.\n') // 2 changes, 1 to push
  const mobile = sib('acme-mobile', 'release/2.4') // clean
  const ui = sib('shared-ui')
  ui.run('switch', '-qc', 'theme-tokens')
  ui.put('tokens.css', ':root { --brand: teal; }\n')
  ui.run('add', '.')
  ui.run('commit', '-qm', 'Teal brand')
  ui.run('switch', '-q', 'main')
  ui.put('tokens.css', ':root { --brand: indigo; }\n')
  ui.run('add', '.')
  ui.run('commit', '-qm', 'Indigo brand')
  try { ui.run('merge', 'theme-tokens') } catch {} // a merge with a conflict, still open
  sib('acme-docs') // clean
  void mobile

  // made-up Orca Project Groups, so Repo Overview shows its group headings
  const groupsFile = path.join(root, 'groups.json')
  writeFileSync(groupsFile, JSON.stringify({ repos: [[path.join(code, 'acme-web'), 'shop', 0], [path.join(code, 'acme-api'), 'shop', 1], [path.join(code, 'acme-admin'), 'shop', 2], [path.join(code, 'acme-mobile'), 'apps', 0], [path.join(code, 'shared-ui'), 'apps', 1]], groups: [{ id: 'shop', name: 'Shop', order: 0 }, { id: 'apps', name: 'Apps', order: 1 }] }))
  process.env.GITX_GROUPS_JSON = groupsFile

  // ---------- worker + browser ----------
  process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca, gh or glab
  process.env.GITX_FIRST_POLL ??= '300' // main 65: background polls start late; the scenes want them soon after the panel opens
  process.env.FAKE_ORCA_HOSTS = '[]'
  const { default: activate, signTab } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
  const handlers = {}
  handlers['test.sign'] = async (d) => ({ ...d, sig: await signTab(d) }) // the tab file as the worker writes it: signed
  activate(frozenOrca({
    api: { major: 1, minor: 3 },
    log() {},
    panels: { handle: (n, f) => (handlers[n] = f), post() {} },
    commands: { register: () => ({ dispose() {} }) },
    events: { on: () => ({ dispose() {} }) },
    host: {
      has: (m) => m === 'settings.get' || m === 'workspace.list' || ((!!process.env.FAKE_SERVER || !!process.env.WHATS_NEW) && /^storage\./.test(m)),
      // acme-web, acme-api and acme-admin are open in Orca; the others are found by scanning the folder
      // round 9u, item 6: FAKE_SERVER=1 keeps one made-up server (never reached) in the plugin's storage, to remove it
      call: async (m, a = {}) =>
        m === 'storage.get' ? { value: (fakeStore[a.key] ??= a.key === 'servers.v1' ? { manual: ['build.example.test'], prefs: {} } : null) }
        : m === 'storage.set' ? ((fakeStore[a.key] = a.value), {})
        : m === 'workspace.list'
          ? { workspaces: process.env.EMPTY_REPOS ? [] : ['acme-web', 'acme-api', 'acme-admin'].map((n) => ({ name: n, path: path.join(code, n), kind: 'folder', hostId: 'local' })) } // round 9t: EMPTY_REPOS, no repository in Orca
          : { settings: { aiAgent: 'claude', scanFolders: process.env.EMPTY_REPOS ? '' : code } }
    }
  }))
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true }); atCleanup(() => browser?.close())
  const page = await browser.newPage()
  const pageErrors = []
  // Round 9i, items 1, 2 and 4: every picture is checked for leaked values, a graph drawn at the wrong size and an
  // empty or error block whose parts stand on different lines
  const shotRaw = page.screenshot.bind(page)
  const shotSeen = new Set()
  page.screenshot = async (o = {}) => {
    try {
      const name = path.basename(o.path || 'shot')
      if (await page.evaluate(() => !!document.querySelector('.date-float.on')).catch(() => false)) await new Promise((r) => setTimeout(r, 1500))
      for (const [tag, fn] of [['R9i-2', r9iBare], ['R9i-1', r9iGraph], ['R9i-4', r9iAxis], ['R9j', r9jLook], ['R9k', r9kLook]]) {
        const got = await page.evaluate(fn)
        for (const g of got) { const m = `${tag} ${name}: ${g}`; if (!shotSeen.has(m)) { shotSeen.add(m); checkFails.push(m); console.log('CHECK FAIL', m) } }
        if (!got.length && process.env.R9I_OK) console.log('CHECK ok', tag, name)
      }
    } catch {}
    // the checks above may scroll the list (which shows the date hint for a moment): the picture waits until it rests
    if (await page.evaluate(() => !!document.querySelector('.date-float.on')).catch(() => false)) await new Promise((r) => setTimeout(r, 1500))
    const out = await shotRaw(o)
    // Round 9v, part 6, B2: the rules of docs/ui-rules.md on every picture, after it is taken (the Tab walk moves focus)
    await rulesStop(path.basename(o.path || 'shot'))
    return out
  }
  const ruleSeen = new Set(), ruleFound = {}, ruleSigs = new Set()
  // the words the english rule looks for, once per run (the same as the R9u-P2 step's)
  let englishCache = null
  const englishPats = (process.env.LOCALE || 'en') !== 'en' && (() => englishCache || (englishCache = (() => {
    const L = process.env.LOCALE
    const loc = JSON.parse(readFileSync(path.join(PLUGIN, 'panel', 'locales', `${L}.json`), 'utf8'))
    const terms = JSON.parse(readFileSync(path.join(PLUGIN, 'tools', 'terms.json'), 'utf8'))[L] || {}
    const keep = new Set([...(terms.english_ok || []), ...(terms.terms || []).filter((x) => x.use === x.en || (x.avoid || []).length === 0).map((x) => x.en)].map((s) => s.toLowerCase()))
    const pats = Object.entries(loc).filter(([k, v]) => v && v !== k && /[A-Za-z]{4}/.test(k.replace(/\{[^}]+\}/g, '')) && !keep.has(k.toLowerCase()) && !/^[A-Z0-9_.-]+$/.test(k)).map(([k]) => k)
    const mine = Object.values(loc).filter((v) => v && /\{/.test(v))
    const mineAll = Object.values(loc).filter(Boolean).map((v) => v.replace(/\s+/g, ' ').trim())
    return [pats, mine, mineAll]
  })()))
  const rulesStop = async (name) => {
    if (process.env.NO_RULES) return
    if (process.env.RULESHOT && !rulesStop.shooting) { rulesStop.shooting = true; await page.screenshot({ path: path.join(OUT, `rules-${String(name).replace(/[^\w]+/g, '-').slice(0, 60)}.png`) }).catch(() => {}); rulesStop.shooting = false } // a picture of each stop, to look at
    try {
      // one screen is judged once: the same view with the same layers open is not walked again (keeps each run short)
      const sig = await page.evaluate(() => [document.querySelector('#tabs [aria-selected=true], #tabs .on')?.textContent, ...[...document.querySelectorAll('.overlay, .menu, .sheet, .toast, .banner, .mrd-tabs [aria-selected=true], .seg .on')].filter((x) => x.getClientRects().length).map((x) => x.className.toString().split(' ')[0] + ':' + (x.querySelector('h2, h3, [role=heading]')?.textContent || x.textContent).trim().slice(0, 16)), innerWidth, document.documentElement.scrollHeight > 0 && document.querySelector('#main')?.scrollTop > 40].join('|')).catch(() => name)
      if (ruleSigs.has(sig)) return
      ruleSigs.add(sig)
      const got = await uiRules(page, { contrast, english: englishPats && (() => page.evaluate(rEnglish, ...englishPats())), touch: !process.env.MOUSE && VW <= 820, walk: !(await page.evaluate(() => !!document.querySelector('.menu')).catch(() => true)) })
      for (const [rule, list] of Object.entries(got)) for (const g of list) { const k = `${rule}|${g}`; if (ruleSeen.has(k)) continue; ruleSeen.add(k); (ruleFound[rule] ||= []).push(`${name}: ${g}`); if (!process.env.RULES_NOTE) checkFails.push(`RULE ${rule} ${name}: ${g}`); console.log(process.env.RULES_NOTE ? 'RULE' : 'CHECK FAIL RULE', rule, '|', name, '|', g) }
    } catch (e) { console.log('RULES stopped', String(e.message).split('\n')[0]) }
  }
  atCleanup(() => { const ks = Object.keys(ruleFound); if (ks.length) { console.log('RULES SUMMARY'); for (const k of ks) console.log(`RULES ${k}: ${ruleFound[k].length}`) } else console.log('RULES SUMMARY none') })
  page.on('pageerror', (e) => pageErrors.push(String(e.message)) && console.log('PAGEERROR', String(e.message).slice(0, 300), String(e.stack || '').split('\n').slice(1, 5).join(' / ').slice(0, 500)))
  if (process.env.DEBUG_CONSOLE) page.on('console', (m) => console.log('CONSOLE', m.text().slice(0, 300)))
  // The page acts as the tab in front: focused, visible and running, also if Chrome would hide or freeze it.
  const cdp = await page.createCDPSession()
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await cdp.send('Page.enable')
  await cdp.send('Page.setWebLifecycleState', { state: 'active' })
  const [VW, VH] = (process.env.SIZE || '1500x900').split('x').map(Number)
  { const setV = page.setViewport.bind(page); page.setViewport = (v) => setV({ hasTouch: !process.env.MOUSE && v.width <= 820, ...v }) } // round 9: touch up to 820 px, whatever later views set
  await page.setViewport({ width: VW, height: VH, deviceScaleFactor: 1 })
  const reqLog = []
  // GITX_SLOW=<seed>: every reply waits 300-2000 ms (seeded), the way a loaded machine answers.
  let slowState = process.env.GITX_SLOW ? Number(process.env.GITX_SLOW) || 1 : null
  if (slowState !== null) console.log('slow replies, seed', slowState)
  await page.exposeFunction('__orcaRequest', async (name, input) => {
    const entry = [name === 'git' ? 'git:' + input?.op : name, Date.now()]
    reqLog.push(entry)
    if (process.env.CHIP_DEBUG && slowState !== null) console.log('REQ', entry[0], JSON.stringify(input || {}).slice(0, 120))
    if (slowState !== null) {
      slowState = (slowState * 1103515245 + 12345) % 2147483648
      await sleep(300 + (slowState % 1701))
    }
    try {
      return { out: await handlers[name](input) }
    } catch (e) {
      if (process.env.CHIP_DEBUG) console.log('REQERR', name, input?.op, e.message.slice(0, 200))
      return { error: e.message, data: e.data } // Orca passes an error's data on (the http notice needs it)
    }
  })
  // EMPTY_REPO=1: a fresh repository with no commits, for the empty-repository picture
  const emptyRepo = process.env.EMPTY_REPO && path.join(code, 'new-app')
  if (emptyRepo) (mkdirSync(emptyRepo, { recursive: true }), execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: emptyRepo }), writeFileSync(path.join(emptyRepo, 'README.md'), '# new-app\n'))
  const REPO = (emptyRepo || repo).replace(/\\/g, '/')
  // round 9e: the fit rule is called from the dialog rules inside the page
  await page.evaluateOnNewDocument(`window.__r9eFit = ${r9eFit.toString()}`)
  await page.evaluateOnNewDocument((repoPath, theme, loc) => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.classList.add('dark')
      // a light Orca theme passes its colours as --orca-* variables
      if (theme === 'light') for (const [k, v] of [['--orca-background', '#ffffff'], ['--orca-foreground', '#1f2328']]) document.documentElement.style.setProperty(k, v)
    })
    // the language as the globe button keeps it (graph.html carries the translations)
    if (loc !== 'en') try { localStorage.setItem('gitx.lang', loc) } catch {}
    window.__LOC = loc // round 9l: the checks know the language even where the page does not say it
    window.orca = Object.freeze({
      api: { major: 1, minor: 3 },
      locale: loc,
      plugin: {
        request: async (name, input) => {
          const r = await window.__orcaRequest(name, input ?? null)
          if (r.error) throw Object.assign(new Error(r.error), r.data ? { data: r.data } : {})
          return r.out
        }
      },
      document: { get: async () => ({ version: 1, readOnly: false, content: { kind: 'text', text: JSON.stringify((await window.__orcaRequest('test.sign', { repo: repoPath })).out) } }), onDidChange() {} },
      host: { has: () => false, call: async () => ({}) },
      on: () => ({ dispose() {} })
    })
  }, REPO, THEME, process.env.LOCALE || 'en')
  // one colour parser for the measurements: rgb(), color(srgb …) and oklab(), as Chrome reports them
  await page.evaluateOnNewDocument(() => {
    window.__pc = (c) => {
      let m = c.match(/^rgba?\(([^)]+)\)/)
      if (m) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1] }
      m = c.match(/^color\(srgb ([^)]+)\)/)
      if (m) { const p = m[1].split(/[ \/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1] }
      m = c.match(/^oklab\(([^)]+)\)/)
      if (m) {
        const [L, A, B, al] = m[1].split(/[ \/]+/).filter(Boolean).map(Number)
        const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, mm = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
        const lin = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s]
        return lin.map((v) => { v = Math.min(1, Math.max(0, v)); return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) }).concat(al ?? 1)
      }
      return null
    }
  })
  await page.setRequestInterception(true)
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
  page.on('request', (rq) => {
    const u = new URL(rq.url())
    if (u.hostname !== 'gitx.test') return rq.respond({ status: 404, body: '' })
    // the built pages, as Orca loads them: they carry the translations (tab.html/index.html are their sources)
    const f = path.join(PLUGIN, 'panel', ({ '/tab.html': 'graph.html', '/index.html': 'sidebar.html' })[u.pathname] || u.pathname.replace(/^\//, ''))
    try {
      rq.respond({ status: 200, contentType: TYPES[path.extname(f)] || 'text/plain', body: readFileSync(f) })
    } catch {
      rq.respond({ status: 404, body: '' })
    }
  })
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (fn, label, ms = 15000) => {
    const end = Date.now() + ms * (process.env.GITX_SLOW ? 5 : 1)
    while (Date.now() < end) {
      try {
        if (await fn()) return
      } catch {}
      await sleep(150)
    }
    throw new Error('timed out: ' + label)
  }
  // round 9l: a word as the page shows it in the tour's language (the dialog sweeps run in ko and es too)
  const TRL_D = (() => { try { return process.env.LOCALE && !/^(en|qps)$/.test(process.env.LOCALE) ? JSON.parse(readFileSync(path.join(PLUGIN, 'panel', 'locales', process.env.LOCALE + '.json'), 'utf8')) : {} } catch { return {} } })()
  const TRL = (k) => TRL_D[k] || k
  // a tab by its place, in any language (the Thai Pipelines tab reads "Pipeline")
  const TAB_ID = { Graph: 'history', Commit: 'changes', 'MR / PR': 'reviews', Pipelines: 'pipelines', Worktrees: 'worktrees', Stash: 'stash', Reflog: 'reflog', Settings: 'settings' }
  // round 9b, item 6: a tab is pressed the way a person does (a real press moves the focus with it, as el.click() does not)
  const clickTab = (name) => until(async () => {
    const e = await page.evaluateHandle((id, nm) => document.querySelector(`#tabs .tab[data-tab="${id}"]`) || (nm === 'Repo Overview' && document.querySelector('#tabs .tab-repos')) || [...document.querySelectorAll('#tabs .tab')].find((x) => x.textContent.includes(nm)) || null, TAB_ID[name] || '', name)
    const el = e.asElement(); if (!el) return false
    const covered = await el.evaluate((x) => { const r = x.getBoundingClientRect(); if (!r.width) return true; x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const q = x.getBoundingClientRect(); const top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !(top && x.contains(top)) })
    if (covered) await el.evaluate((x) => x.click()); else await el.click()
    return true
  }, `tab ${name}`)
  // round 9h: wait until the page has stopped changing (no DOM change for `calm` ms, at most `max`), not a fixed time
  const quiet = (calm = 300, max = 5000) => page.evaluate((calm, max) => new Promise((done) => {
    const t0 = performance.now(); let last = t0
    const mo = new MutationObserver(() => { last = performance.now() })
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
    const tick = () => { const now = performance.now(); if (now - last >= calm || now - t0 >= max) { mo.disconnect(); done() } else setTimeout(tick, 50) }
    setTimeout(tick, 50)
  }), calm, max)
  // on a time-out it says what the page showed instead (an intermittent "click Pipelines" on the runners)
  const clickText = (sel, text) => until(() => page.$$eval(sel, (els, t) => { const e = els.find((x) => x.textContent.includes(t)); if (e) e.click(); return !!e }, text), `click ${text}`).catch(async (err) => {
    const seen = await page.evaluate((s) => ({ url: location.href, n: document.querySelectorAll(s).length, texts: [...document.querySelectorAll(s)].map((x) => x.textContent.trim().slice(0, 20)).slice(0, 12), overlay: document.querySelector('.overlay')?.innerText.slice(0, 120) || '' }), sel).catch((e) => ({ error: e.message }))
    throw new Error(`${err.message} :: ${JSON.stringify(seen)}`)
  })
  const settle = async () => {
    await page.evaluate(() => document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()))
    await page.mouse.move(VW - 10, VH - 10)
    await sleep(500)
  }
  // text contrast of every visible text element against the background it is drawn on (WCAG ratio)
  const contrast = () => page.evaluate(() => {
    const parse = window.__pc
    const over = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3])).concat(1)
    const bgOf = (el) => {
      const stack = []
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e)
        if (cs.backgroundImage !== 'none' && !cs.backgroundImage.startsWith('linear-gradient(90deg, transparent')) return null // gradients/images: skip
        const c = parse(cs.backgroundColor)
        if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break }
      }
      let bg = [255, 255, 255, 1]
      if (!stack.length || stack[stack.length - 1][3] < 1) bg = parse(getComputedStyle(document.body).backgroundColor)
      for (let i = stack.length - 1; i >= 0; i--) bg = over(stack[i], bg)
      return bg
    }
    const L = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] }
    const out = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const seen = new Set()
    for (let n; (n = walker.nextNode());) {
      const el = n.parentElement
      if (!el || seen.has(el) || !n.textContent.trim()) continue
      seen.add(el)
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
      let hidden = false
      for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity < 0.99 || e.disabled || e.inert) { hidden = true; break } }
      if (hidden) continue
      const cs = getComputedStyle(el)
      const fg = parse(cs.color), bg = bgOf(el)
      if (!fg || !bg) continue
      const col = over(fg, bg)
      const a = L(col), b = L(bg)
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      const px = parseFloat(cs.fontSize), large = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700)
      out.push({ ratio: +ratio.toFixed(2), need: large ? 3 : 4.5, text: n.textContent.trim().slice(0, 40), cls: el.className?.baseVal ?? el.className })
    }
    // round 9n, F3: the edge of an empty checkbox, an empty radio, a switch and the segmented control's frame: 3:1
    for (const el of document.querySelectorAll('input[type=checkbox]:not(:checked), input[type=radio]:not(:checked), [role=switch][aria-checked=false], .segmented')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth || el.disabled) continue
      let hidden = false
      for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity < 0.99 || e.inert) { hidden = true; break } }
      if (hidden) continue
      const cs = getComputedStyle(el)
      const around = el.parentElement && bgOf(el.parentElement)
      if (!around) continue
      // the edge is the border when it has one, else the control's own fill
      const bw = parseFloat(cs.borderTopWidth) || 0
      const ec = bw >= 1 ? parse(cs.borderTopColor) : parse(cs.backgroundColor)
      if (!ec || ec[3] === 0) { out.push({ ratio: 1, need: 3, text: 'edge of ' + (el.type || el.className), cls: 'r9n-edge' }); continue }
      const col = over(ec, around)
      const a = L(col), b = L(around)
      out.push({ ratio: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2), need: 3, text: 'edge of ' + (el.type || String(el.className).split(' ')[0]), cls: 'r9n-edge' })
    }
    return out
  })
  const report = {}
  // keyboard focus: every control in view gets focus as from the keyboard; it must show an outline or ring
  // of at least 2px, at 3:1 or more against what is behind it
  const focusRings = async () => {
    await page.keyboard.press('Shift')
    const r = await page.evaluate(async () => {
      const still = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '*, *::before, *::after { transition: none !important; }' }))
      const parse = window.__pc
      const L = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] }
      const bgAt = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0.9) return c } return parse(getComputedStyle(document.body).backgroundColor) }
      const els = [...document.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 4 && b.height > 4 && b.top >= 0 && b.bottom <= innerHeight && !e.disabled && !e.closest('[inert]') && getComputedStyle(e).visibility !== 'hidden' }).slice(0, 60)
      let without = 0, min = 99, worst = ''
      for (const e of els) {
        e.focus({ focusVisible: true })
        if (document.activeElement !== e) continue
        const cs = getComputedStyle(e)
        let ok = false, ratio = 0
        if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) { const c = parse(cs.outlineColor); if (c) { const a = L(c), b = L(bgAt(e)); ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); ok = true } }
        if (!ok && (e.matches('input, textarea, select') || cs.boxShadow !== 'none')) {
          // a field: its focused edge (and ring); the stronger of the two counts
          const cols = [cs.borderTopColor, ...(cs.boxShadow.match(/(rgba?|color)\([^)]*\)/g) || [])].map(parse).filter((c) => c && c[3] > 0.3)
          const b = L(bgAt(e))
          for (const c of cols) { const a = L(c); ratio = Math.max(ratio, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) }
          ok = ratio > 0
        }
        if (!ok) { without++; worst = worst || [e.className || e.tagName, cs.outlineStyle, cs.outlineWidth, cs.borderTopColor, cs.boxShadow].join(' | ') }
        else if (ratio < min) min = ratio
      }
      document.activeElement?.blur()
      still.remove()
      return { checked: els.length, without, minRatio: +min.toFixed(2), example: worst.slice(0, 200) }
    })
    return r
  }
  const shot = async (name) => {
    if (process.env.EVAL_VIEW) console.log("EVAL_VIEW", name, await page.evaluate(process.env.EVAL_VIEW).catch((e) => e.message))
    if (process.env.SCAN_VIEW) console.log('SCAN_VIEW', name, JSON.stringify(await page.evaluate(scanValues, SETS)))
    await settle()
    // the picture first: measuring focus moves focus (and scrolls a sideways row to the focused button)
    await page.screenshot({ path: path.join(OUT, `${name}.png`) })
    const c = await contrast()
    const bad = c.filter((x) => x.ratio < x.need)
    const rows = await page.evaluate(() => ['#toolbar', '#tabs'].map((s) => document.querySelector(s)?.scrollLeft || 0))
    const focus = await focusRings()
    await page.evaluate((r) => ['#toolbar', '#tabs'].forEach((s, i) => { const e = document.querySelector(s); if (e) e.scrollLeft = r[i] }), rows)
    report[name] = { focus, texts: c.length, failing: bad.length, min: Math.min(...c.map((x) => x.ratio)), worst: bad.sort((a, b) => a.ratio - b.ratio).slice(0, 6) }
    console.log('saved', name)
  }

  const want = (v) => (ONLY ? ONLY.includes(v) : !['features', 'rebase', 'headerfit', 'checks', 'tour', 'states', 'r9o', 'outside', 'focus', 'keys', 'sidekeys', 'tips', 'langlate', 'dialogs', 'panes', 'chipfocus', 'alldialogs', 'r9cb', 'r9f', 'r9hkb', 'r9hsel', 'r9hscale', 'r9hbig', 'r9n', 'r9p', 'r9q', 'r9r', 'whatsnew'].includes(v)) // the feature pictures change the repository (stash): only when asked
  // rows the list can show at this size: its scroll box's height over one row's height
  const capacity = (rowSel) => page.$eval(rowSel, (r) => {
    let box = r.parentElement
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    const rh = r.getBoundingClientRect().height
    const bh = box ? Math.min(box.getBoundingClientRect().bottom, innerHeight) - Math.max(r.getBoundingClientRect().top - box.scrollTop, box.getBoundingClientRect().top) : 0
    return { rowHeight: +rh.toFixed(2), boxHeight: Math.round(bh), rows: Math.floor(bh / rh) }
  })
  const density = {}

  if (process.env.CPU_SLOW) await page.emulateCPUThrottling(+process.env.CPU_SLOW) // like a slow CI runner
  // round 7: the panel never loads itself again while in use (a reload loses what a person typed). Every load the
  // test does itself goes through page.goto or page.reload and is counted; any other one is a failure (R7-reload)
  let ownNavs = 0
  const strayNavs = []
  for (const k of ['goto', 'reload']) { const o = page[k].bind(page); page[k] = (...a) => (ownNavs++, o(...a)) }
  page.on('framenavigated', (f) => { if (f !== page.mainFrame()) return; if (ownNavs > 0) ownNavs--; else strayNavs.push(f.url()) })
  await page.goto(process.env.SIDE ? 'http://gitx.test/index.html' : 'http://gitx.test/tab.html', { waitUntil: 'domcontentloaded' })
  if (emptyRepo) {
    await until(() => page.$('.empty').then(Boolean), 'empty repository view')
    await sleep(1200)
    await shot('empty-repo')
    { // round 9o, item 25: in an empty repository every disabled button says why (tooltip and accessible description)
      const mute = await page.evaluate(() => [...document.querySelectorAll('button:disabled')].filter((b) => b.getClientRects().length && !b.getAttribute('aria-description')).map((b) => (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 30)))
      if (mute.length) { console.log(`CHECK FAIL R9o-25 empty repository: disabled without a reason: ${mute.join(', ')}`); checkFails.push('R9o-25') } else console.log('CHECK ok R9o-25 empty repository: every disabled button says why')
    }
    if (process.env.EVAL) console.log('EVAL', await page.evaluate(process.env.EVAL))
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
    await sleep(800)
    await shot('empty-repo-phone')
    throw Object.assign(new Error('done'), { emptyDone: true })
  }
  await until(() => page.$$eval('.commit-row', (r) => r.length > 8), 'graph')
  await page.evaluate(() => localStorage.clear())
  await sleep(800)
  density.graph = await capacity('.commit-row')
  if (process.env.EVAL) console.log('EVAL', await page.evaluate(process.env.EVAL))
  if (process.env.SCAN) console.log('SCAN', JSON.stringify(await page.evaluate(scanValues, SETS)))
  if (process.env.SCAN) console.log('SCAN', JSON.stringify(await page.evaluate(scanValues, SETS)))
  // ---- round 6: the tour of every screen (ONLY=tour). Each stop is checked at the top, middle and end of its scroll
  // areas (ui-r6.mjs) and for contrast; with FC_PREFIX=d|p it also saves neutral pictures and their key (first-click tests).
  if (want('tour')) {
    const FCP = process.env.FC_PREFIX
    let fcN = +(process.env.FC_START || 1)
    const fcKey = []
    const sizeTag = `${VW}x${VH} ${THEME}`
    // CHECKS_ONLY=R9e|R6-inscreen (a list of rule names): a job that guards one rule counts only its own faults (the others are printed as notes)
    const fail = (m) => (process.env.CHECKS_ONLY && !new RegExp(`^(${process.env.CHECKS_ONLY})`).test(m) ? console.log('NOTE', m) : (checkFails.push(m), console.log('CHECK FAIL', m)))
    const kinds = {} // kind → look → [views]
    let stopNo = 0
    const tabRowsSeen = {} // round 9: how the tab rows break → [views]
    const stop = async (view) => {
      if (process.env.EVAL_VIEW) console.log("EVAL_STOP", view, await page.evaluate(process.env.EVAL_VIEW).catch((e) => e.message))
      // round 9l, item 6: a stop is in the state its name says (staged count, scroll position), and its picture shows that
      // state: the scroll positions are kept and put back after the checks, which scroll the panes
      const st9 = await page.evaluate(() => ({ staged: document.querySelectorAll('.changes-list .item[data-staged="1"]').length, mrTop: document.querySelector('.mr-detail .sheet-body')?.scrollTop ?? -1, atEnd: (() => { const b = document.querySelector('.mr-detail .sheet-body'); return !!b && b.scrollTop >= b.scrollHeight - b.clientHeight - 2 })(), box: (() => { const b = document.querySelector('.mr-detail .mrw, .mr-detail .mrd-merge'); const sb = document.querySelector('.mr-detail .sheet-body'); if (!b || !sb) return null; const r = b.getBoundingClientRect(), q = sb.getBoundingClientRect(); return r.bottom > q.top && r.top < q.bottom })() }))
      const wrongState = /one file staged/.test(view) && st9.staged !== 1 ? `${st9.staged} files staged` : /none staged/.test(view) && st9.staged ? `${st9.staged} files staged` : /scrolled, box out of view/.test(view) && (st9.mrTop <= 0 || (st9.box && !st9.atEnd)) ? `scrollTop ${st9.mrTop}, box ${st9.box ? 'in view' : 'gone'}` : /may be approved/.test(view) && st9.mrTop > 0 ? `scrolled ${st9.mrTop}` : ''
      if (wrongState) fail(`R9l-6 ${sizeTag} · ${view}: the stop is not in its state: ${wrongState}`)
      const keepScroll = await page.evaluate(() => { window.__keep9l = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map((e) => [e, e.scrollTop]); return window.__keep9l.length })
      await page.evaluate(() => document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()))
      // round 7, item 12: the pointer still rests where it clicked: no tooltip may come up over what the click opened
      await sleep(700)
      const tipLeft = await page.evaluate(() => { const t = document.querySelector('.tip.on'); return t ? t.textContent : '' })
      if (tipLeft) fail(`R7-tip ${sizeTag} · ${view}: a tooltip comes up after the click: "${tipLeft.slice(0, 40)}"`)
      // then the pointer leaves the page (a tooltip is for the pointer that rests on a control, not for a picture)
      await page.mouse.move(VW - 2, VH - 2)
      await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: null })))
      await sleep(900)
      if (FCP) {
        const file = `${FCP}${String(fcN++).padStart(2, '0')}.png`
        await page.screenshot({ path: path.join(OUT, file) })
        const controls = await page.evaluate(() => {
          const out = []
          for (const e of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=option], [role=button], [role=group][tabindex], .ref[data-ref], .commit-row, .review-row, .pipe-row, .rov-row, .item[data-path]')) {
            const r = e.getBoundingClientRect()
            if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue
            const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue
            const cx = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), cy = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)
            const t = document.elementFromPoint(cx, cy); if (!t || !(t === e || e.contains(t) || t.contains(e))) continue
            const name = ((e.getAttribute('aria-label') || '').trim() || (e.textContent || '').replace(/\s+/g, ' ').trim() || (e.title || e.dataset.tip || e.placeholder || e.value || '').trim()).slice(0, 80)
            out.push([name || '(' + e.tagName.toLowerCase() + ')', Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)])
          }
          return out
        })
        fcKey.push({ file, view, controls })
        writeFileSync(path.join(OUT, `key-${FCP}.json`), JSON.stringify(fcKey, null, 1))
      }
      const n = await page.evaluate(r6Scrollers)
      const found = { covered: new Set(), small: new Set(), outside: new Set(), cut: new Set(), short: new Set(), edge: new Set(), mono: new Set(), pane: new Set() }
      const f7 = { overlap: new Set(), past: new Set(), drawing: new Set(), count: new Set(), msg: new Set() }
      let first7 = null
      for (const [pos, p] of [['top', 0], ['middle', 0.5], ['end', 1]]) {
        if (pos !== 'top' && !n) break
        await page.evaluate(r6ScrollTo, p)
        await sleep(350)
        const r = await page.evaluate(r6Scan, { phone: VW <= 820, narrow: VW <= 400 })
        for (const k of Object.keys(found)) for (const x of r[k]) found[k].add(`${x} [${pos}]`)
        const r7 = await page.evaluate(r7Scan)
        for (const k of Object.keys(f7)) for (const x of r7[k]) f7[k].add(`${x} [${pos}]`)
        if (pos === 'top') {
          // round 9, item 3: the tab rows break at the same tab at every stop of one width
          const rows = await page.evaluate(r9TabRows); if (rows) { tabRowsSeen[rows] ||= []; tabRowsSeen[rows].push(view) }
          // round 9, items 3 and 6: the first commit high enough on a phone, and no graph label past its row
          { const tf = await page.evaluate(() => { const a = document.activeElement; return a?.matches?.('#tabs .tab:focus-visible') && a.getAttribute('aria-selected') !== 'true' ? a.textContent.trim() : null }); if (tf) fail(`R9-tabfocus ${sizeTag} · ${view}: the focus ring is on ${tf}, not on the open tab`) }
          { const g = await page.evaluate(r9Gaps); if (g.length) fail(`R9-gap ${sizeTag} · ${view}: ${g.join('; ')}`) }
          if (/^Graph/.test(view)) { const g9 = await page.evaluate(r9Graph); const lim = VW <= 340 ? 315 : VW <= 400 ? 275 : null; if (lim && view.endsWith('no commit selected') && g9.first > lim) fail(`R9-first ${sizeTag} · ${view}: the first commit starts at ${g9.first} px (want ${lim} or less)`); if (g9.cut.length) fail(`R9-label ${sizeTag} · ${view}: ${g9.cut.join('; ')}`) }
        }
        if (pos === 'top') { const sz = await page.evaluate(r9Sizes); for (const [k, m] of Object.entries(sz)) for (const [v, who] of Object.entries(m)) ((sizesSeen[k] ||= {})[v] ||= []).push(view + ': ' + who.slice(0, 3).join(', ')); writeFileSync(path.join(OUT, 'sizes.json'), JSON.stringify(sizesSeen, null, 1)); const sf = r9SizeFaults(sz, await page.evaluate(r9Env)); if (sf.length) fail(`R9-sizes ${sizeTag} · ${view}: ${sf.slice(0, 5).join('; ')}${sf.length > 5 ? ` (+${sf.length - 5})` : ''}`) }
        if (pos === 'top') { const b9 = await page.evaluate(r9Bar); if (b9) { const why = []; if (b9.rows > 1) why.push(`the bar takes ${b9.rows} rows`); if (VW >= 1500 && b9.lost.length) why.push(`words dropped: ${b9.lost.join(', ')}`); if (VW >= 1500 && b9.docked && !b9.author && b9.w > 500) why.push(`Author hidden with details docked (rows ${b9.w} px wide)`); if (why.length) fail(`R9-bar ${sizeTag} · ${view}: ${why.join('; ')}`) } }
        if (pos === 'top' && (VW >= 1500 || VW === 390)) { const tw = await page.evaluate(r9gTwice); if (tw.length) fail(`R9g-twice ${sizeTag} · ${view}: ${tw.slice(0, 6).join('; ')}`) }
        if (pos === 'top' && VW <= 820) { const fit = await page.evaluate(r9eFit, null); if (fit.length) fail(`R9e-fit ${sizeTag} · ${view}: ${fit.slice(0, 6).join('; ')}`) }
        if (pos === 'top' && VW <= 820) { const taps = await page.evaluate(r9Taps); if (taps.length) fail(`R9-taps ${sizeTag} · ${view}: ${taps.length} targets under 40x40: ${taps.slice(0, 8).join('; ')}${taps.length > 8 ? ` (+${taps.length - 8})` : ''}`) }
        if (pos === 'top') { const o9 = await page.evaluate(r9oFit); if (o9.length) fail(`R9o-17 ${sizeTag} · ${view}: ${o9.slice(0, 6).join('; ')}${o9.length > 6 ? ` (+${o9.length - 6})` : ''}`) }
        if (pos === 'top') { first7 = r7.first; for (const x of await page.evaluate(r8Scan)) fail(`${x.split(' ')[0]} ${sizeTag} · ${view}: ${x.slice(x.indexOf(' ') + 1)}`) }
        for (const [k, m] of Object.entries(r.kinds)) for (const [v, who] of Object.entries(m)) ((kinds[k] ||= {})[v] ||= new Set()).add(`${view}: ${who.join(', ')}`)
      }
      await page.evaluate(r6ScrollTo, 0)
      const c0 = await contrast()
      if (process.env.DEBUG_EDGE) console.log('EDGES', view, JSON.stringify(c0.filter((x) => x.cls === 'r9n-edge')))
      const c = c0.filter((x) => x.ratio < x.need)
      if (process.env.LOCALE === 'qps') { const raw = await page.evaluate(r6Untranslated); if (raw.length) fail(`R6-words ${sizeTag} · ${view}: not translated: ${raw.slice(0, 10).map((x) => `"${x}"`).join(', ')}${raw.length > 10 ? ` (+${raw.length - 10})` : ''}`) }
      const say = (id, what, set) => process.env.LOCALE !== 'qps' && set.size && fail(`${id} ${sizeTag} · ${view}: ${what}: ${[...set].slice(0, 6).join('; ')}${set.size > 6 ? ` (+${set.size - 6})` : ''}`)
      say('R6-covered', 'centre covered', found.covered)
      say('R6-40px', 'targets under 40 px', found.small)
      say('R6-inscreen', 'outside the screen', found.outside)
      say('R6-cut', 'text cut without …', found.cut)
      say('R6-20ch', 'fewer than 20 characters shown', found.short)
      say('R6-edge', 'field edge under 3:1', found.edge)
      say('R9n-F5', 'a branch name in monospace', found.mono)
      say('R9n-F5', 'buttons of two sizes in one pane', found.pane)
      // round 7
      say('R7-overlap', 'overlapping', f7.overlap)
      say('R7-past', 'reaching past', f7.past)
      say('R7-drawing', 'drawn wrong', f7.drawing)
      say('R7-count', 'count off its text line', f7.count)
      say('R7-msg', 'no message column', f7.msg)
      if (VW === 390 && VH === 844 && first7) for (const [k, y] of Object.entries(first7)) if (y > (/Repo Overview/.test(view) ? 445 : 420) && /MR \/ PR list|Pipelines list|Repo Overview/.test(view)) // round 9k, item 5: the totals line under the counts takes 20 px fail(`R7-first ${sizeTag} · ${view}: the first ${k} row starts at ${y} px (want 420 or less)`)
      if (c.length && process.env.LOCALE !== 'qps') fail(`R6-contrast ${sizeTag} · ${view}: ${c.sort((a, b) => a.ratio - b.ratio).slice(0, 6).map((x) => `"${x.text.slice(0, 24)}" ${x.ratio} (${String(x.cls).slice(0, 30)})`).join('; ')}`)
      if (keepScroll) { await page.evaluate(() => (window.__keep9l || []).forEach(([e, y]) => e.isConnected && e.scrollTop !== y && (e.scrollTop = y))); await sleep(400) }
      for (let i = 0; i < 30 && (await page.evaluate(() => !!document.querySelector('.date-float.on'))); i++) await sleep(100) // the hint of the checks' scrolling goes first
      { stopNo = (stopNo || 0) + 1; await page.screenshot({ path: path.join(OUT, `stop-${String(stopNo).padStart(2, '0')}-${view.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}.png`) }) } // round 9j: every stop can be looked at
      console.log('TOUR', view, Object.entries(found).map(([k, s]) => `${k} ${s.size}`).join(', '), `contrast ${c.length}`)
    }
    const phone = VW <= 820
    const tab = (t) => clickTab(t)
    await stop('Graph, no commit selected')
    { // round 9l, item 1: the date hint, scrolled part way (while scrolling) and at rest: never on text
      const R9L = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
      await page.evaluate(() => { const m = document.querySelector('#main'); m.scrollTop = Math.max(Math.round(m.scrollHeight * 0.35), 200) }); await sleep(150)
      await page.evaluate(() => document.querySelector('#main').dispatchEvent(new Event('scroll'))); await sleep(120)
      const d = await page.evaluate(() => { const c = document.querySelector('.date-float.on'); if (!c) return { on: false }; const r = c.getBoundingClientRect(), m = document.querySelector('#main').getBoundingClientRect(); return { on: true, w: r.width, mw: m.width, bg: getComputedStyle(c).backgroundColor } })
      const f7 = await page.evaluate(r7Scan)
      const room = await page.evaluate(() => document.querySelector('#main').scrollTop)
      if (!d.on && room <= 130) console.log('CHECK ok R9l-1', sizeTag, 'the list has too little room to scroll for a date hint (' + room + ' px)')
      else if (!d.on) R9L(`R9l-1 ${sizeTag}: scrolled part way the date hint does not show (${await page.evaluate(() => { const m = document.querySelector('#main'); return [m.scrollTop, m.scrollHeight, m.clientHeight, !!document.getElementById('dateFloat'), document.getElementById('dateFloat')?.className].join(' ') })})`)
      else if (d.w < d.mw * 0.9 || /rgba\([^)]*, 0\)/.test(d.bg)) R9L(`R9l-1 ${sizeTag}: the date hint is a ${Math.round(d.w)} px chip of ${Math.round(d.mw)} (${d.bg}), not a strip`)
      else if (f7.overlap.length) R9L(`R9l-1 ${sizeTag}: scrolled, text lies on text: ${f7.overlap.slice(0, 3).join('; ')}`)
      else console.log('CHECK ok R9l-1', sizeTag, 'date hint strip while scrolling')
      await sleep(1700)
      if (await page.evaluate(() => !!document.querySelector('.date-float.on'))) R9L(`R9l-1 ${sizeTag}: the date hint stays at rest`)
      await page.evaluate(() => { document.querySelector('#main').scrollTop = 0 }); await sleep(1500)
    }
    await clickText('.commit-row', 'Merge branch')
    await until(() => phone ? page.evaluate(() => document.body.innerText.includes('payment.ts')) : page.$eval('.sheet.dock', (e) => e.textContent.includes('payment')).catch(() => false), 'details')
    await sleep(800)
    if (phone) {
      // round 9b, item 2: on a phone the opened details show their actions and at least three files on the first
      // screen; closing them puts the list back where it was
      const v = await page.evaluate(() => {
        const vh = innerHeight, inl = document.querySelector('#main .commit-inline'); if (!inl) return null
        const inView = (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= vh + 1 }
        return { acts: [...inl.querySelectorAll('.actions-wrap .btn')].filter(inView).length, files: [...inl.querySelectorAll('.item')].filter(inView).length }
      })
      const wantFiles = VH >= 800 ? 3 : 1 // three files at 390x844 (the brief); a shorter phone shows at least the first
      if (!v || v.acts < 3 || v.files < wantFiles) fail(`R9-inline ${sizeTag}: commit details show ${v?.acts ?? 0} actions and ${v?.files ?? 0} files on the first screen (want the actions and ${wantFiles} files)`); else console.log('CHECK ok R9-inline', sizeTag, v.acts, 'actions', v.files, 'files')
      const back = await page.evaluate(async () => { let m = document.querySelector('#main .commit-row')?.parentElement; while (m && !(m.scrollHeight > m.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(m).overflowY))) m = m.parentElement; m = m || document.querySelector('#main'); [...document.querySelectorAll('#main .commit-inline .inline-head button')].at(-1)?.click() /* the last button of the head is Close, in every language */; await new Promise((r) => setTimeout(r, 300)); return m.scrollTop })
      if (back > 2) fail(`R9-inline ${sizeTag}: after closing the details the list stays scrolled (${Math.round(back)} px)`)
      await clickText('.commit-row', 'Merge branch'); await sleep(800)
    }
    await stop('Graph, a commit selected')
    await page.keyboard.press('Escape'); await sleep(400)
    await tab('Commit')
    await until(() => page.$$eval('.changes-list .item', (r) => r.length >= 3), 'changes')
    await sleep(800)
    await stop('Commit tab, 3 changed files, none staged')
    await page.evaluate(() => [...document.querySelectorAll('.changes-list .item')].find((x) => x.textContent.includes('sort.ts'))?.querySelector('.stage-btn, button[title^="Stage"], button[aria-label^="Stage"]')?.click()) // round 9l, item 6: by its class, so it works in every language
    await until(() => page.$('.changes-list .item[data-staged="1"]').then(Boolean), 'staged', 8000).catch(() => console.log('TOUR note: staged marker not found'))
    await sleep(800)
    await stop('Commit tab, one file staged')
    await tab('MR / PR')
    await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list')
    await sleep(800)
    await stop('MR / PR list')
    await clickText('.review-row', 'price, brand and stock')
    await until(() => page.$eval('.mr-detail .mrd-thread', (t) => t.textContent.includes('sorted by result count')).catch(() => false), 'mr detail')
    await sleep(1000)
    await stop('Merge request that may be approved')
    await page.evaluate(() => { const b = document.querySelector('.mr-detail .sheet-body'); b.scrollTop = b.scrollHeight })
    await sleep(600)
    await stop('Merge request scrolled, box out of view')
    // round 9j, item 1 (round 9o, item 19): at every scroll position (steps of 40 px) Approve and Merge are each on screen exactly once:
    // in the box when it is wholly above the bar, else in the bar
    {
      const steps = await page.evaluate(() => { const b = document.querySelector('.mr-detail .sheet-body'); return Math.ceil((b.scrollHeight - b.clientHeight) / 40) })
      const off = []
      for (let i = 0; i <= steps; i++) {
        await page.evaluate((y) => { document.querySelector('.mr-detail .sheet-body').scrollTop = y }, i * 40)
        await sleep(120)
        const n = await page.evaluate((process_dbg) => {
          const sc = document.querySelector('.mr-detail .sheet-body').getBoundingClientRect(), bar = document.querySelector('.mr-detail .mrd-bar')?.getBoundingClientRect()
          const body = document.querySelector('.mr-detail .sheet-body'); const stickTop = Math.max(sc.top, ...[...body.querySelectorAll('*')].filter((e) => e.getClientRects().length && getComputedStyle(e).position === 'sticky' && !e.closest('.mrd-bar') && e.getBoundingClientRect().top <= sc.top + 1).map((e) => e.getBoundingClientRect().bottom))
          const whole = (e, inBar) => { const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || e.closest('[hidden]')) return false; const st = getComputedStyle(e); if (st.visibility === 'hidden' || st.display === 'none') return false; return inBar ? r.top >= (bar?.top ?? 0) - 0.5 && r.bottom <= innerHeight + 0.5 : r.top >= stickTop - 0.5 && r.bottom <= Math.min(sc.bottom, bar ? bar.top : sc.bottom) + 0.5 } // round 9t, part 3: the box's button counts only when it is wholly in view (the bar keeps its copy until then)
          // round 9u, part 4: a button counts when a person can read it (its words, hit at their top, middle and bottom)
          const readable = (b) => { if (!b.getClientRects().length || b.closest('[hidden]')) return false; const rg = document.createRange(); rg.selectNodeContents(b); const rs = [...rg.getClientRects()].filter((q) => q.width > 0.5 && q.height > 0.5); if (!rs.length) return false; const top = Math.min(...rs.map((q) => q.top)), bot = Math.max(...rs.map((q) => q.bottom)), x = (Math.min(...rs.map((q) => q.left)) + Math.max(...rs.map((q) => q.right))) / 2; return [top + 1.5, (top + bot) / 2, bot - 1.5].every((yy) => { if (yy < 0 || yy > innerHeight) return false; const e = document.elementFromPoint(x, yy); return !!e && (e === b || b.contains(e)) }) }
          const count = (sel) => [...document.querySelectorAll(sel)].filter((b) => readable(b)).length
          const dbg = process_dbg ? JSON.stringify({ fn: [...document.querySelectorAll('.sheet-body')].map((e) => !!e._mrdSyncFn + ':' + (e === document.querySelector('.mr-detail .sheet-body'))), k: document.querySelector('.mrd-bar-state')?.dataset.k, sc: [sc.top, sc.bottom], bar: bar && [bar.top, bar.bottom, document.querySelector('.mr-detail .mrd-bar').className], ap: [...document.querySelectorAll('.mr-detail .mrw-approve, .mr-detail .mrd-bar-state [data-of]')].map((e) => { const r = e.getBoundingClientRect(); return [e.className, Math.round(r.top), Math.round(r.bottom)] }) }) : ''; return { dbg, approve: count('.mr-detail .mrw .mrw-approve, .mr-detail .mrd-bar-state [data-of=approve]'), merge: count('.mr-detail .mrw .mrw-merge-btn, .mr-detail .mrd-bar-state [data-of=merge]'), mergeOff: [...document.querySelectorAll('.mr-detail .mrw .mrw-merge-btn')].every((b) => b.disabled) }
        }, !!process.env.DEBUG_R9J)
        if (n.approve !== 1 || (n.merge !== 1 && !(n.mergeOff && n.merge === 0))) console.log('R9JDBG', i * 40, n.dbg), off.push(`${i * 40}px: Approve ${n.approve}, Merge ${n.merge}`)
      }
      if (off.length) fail(`R9j-1 ${sizeTag}: ${off.slice(0, 6).join('; ')}${off.length > 6 ? ` (+${off.length - 6})` : ''}`)
      else console.log(`CHECK ok R9j-1 ${sizeTag} Approve and Merge each on screen once at all ${steps + 1} scroll positions`)
      await page.evaluate(() => { const b = document.querySelector('.mr-detail .sheet-body'); b.scrollTop = b.scrollHeight })
      await sleep(400)
    }
    // round 7, item 6: the bar's reason is whole (no "…"), and its full words are the tooltip and the screen reader's
    {
      const bar = await page.evaluate(() => { const e = document.querySelector('.mrd-bar-t'); if (!e) { const row = document.querySelector('.mrw-merge'); const r = row?.getBoundingClientRect(); return r && r.bottom <= innerHeight && r.top >= 0 ? { inView: true } : null } return { cut: e.scrollWidth > e.clientWidth + 1, text: e.textContent, title: e.title, sr: e.parentElement.querySelector('.sr-only')?.textContent || '' } })
      if (!bar) fail(`R7-bar ${sizeTag}: the bar shows no state when the box is out of view`)
      else if (bar.inView) console.log('CHECK ok R7-bar the box is still in view at this size')
      else if (bar.cut || !bar.title || !bar.sr) fail(`R7-bar ${sizeTag}: the bar's reason ${bar.cut ? 'is cut' : 'has no full words'}: "${bar.text}"`)
      else console.log('CHECK ok R7-bar', bar.text)
    }
    await page.keyboard.press('Escape'); await sleep(500)
    await tab('Pipelines')
    await until(() => page.$$eval('.pipe-list .pipe-row', (r) => r.length >= 6), 'pipelines')
    await sleep(800)
    await stop('Pipelines list with a failed pipeline')
    await page.evaluate(() => [...document.querySelectorAll('.pipe-list .pipe-row')].find((r) => /fail/i.test(r.className + r.textContent))?.click())
    await until(() => page.$('.pipe-failed').then(Boolean), 'failed pipeline')
    await sleep(1000)
    await stop('An opened failed pipeline')
    await page.keyboard.press('Escape'); await sleep(500)
    await clickTab('Repo Overview') // round 9n: at 512x350 the tab may need scrolling into view
    await until(() => page.$$eval('.rov-row', (r) => r.length >= 6), 'overview')
    await sleep(2000)
    await stop('Repo Overview')
    await page.evaluate(() => { const x = document.querySelector('#tabs .tab:last-child'); x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); x.click() })
    await until(() => page.$('.cfg-field').then(Boolean), 'settings')
    await sleep(800)
    await stop('Settings')
    await tab('Commit'); await sleep(800)
    await page.evaluate(() => [...document.querySelectorAll('#toolbar button')].find((b) => b.dataset.op === 'stash')?.click())
    await sleep(700)
    await page.evaluate(() => [...document.querySelectorAll('.overlay button, .dialog button')].find((b) => /^Stash/.test(b.textContent.trim()))?.click())
    await sleep(1500)
    await tab('Stash')
    await until(() => page.$$eval('.changes-list .item, .stash-row, .item:has(.stash-actions)', (r) => r.length >= 1), 'stash', 8000).catch(() => console.log('TOUR note: stash list empty'))
    await sleep(800)
    await stop('Stash tab with one stash')
    await tab('Worktrees'); await sleep(1500)
    await stop('Worktrees')
    await tab('Reflog'); await sleep(1500)
    if (!FCP) await stop('Reflog')
    await page.click('.tab-repos')
    await until(() => page.$$eval('.rov-row', (r) => r.length >= 6), 'overview again')
    await sleep(1500)
    await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click())
    await until(() => page.$('.op-banner').then(Boolean), 'conflict banner')
    await sleep(1500)
    await stop('Merge stopped with conflicts, panel closed')
    await page.evaluate(() => (document.querySelector('.op-banner .btn.primary') || [...document.querySelectorAll('.op-banner button')].find((b) => /Resolve/.test(b.textContent)))?.click())
    await until(() => page.$('.cf-hub').then(Boolean), 'conflict panel')
    await sleep(1500)
    await stop('Merge stopped with conflicts, panel open')
    { // round 9p, item 1: one file left of one: no "Whole merge" row repeating its Current / Incoming / AI; the name is text, not a second Resolve
      const C = await page.evaluate(() => ({ files: document.querySelectorAll('.cf-hub .cf-files .cf-file:not(.cf-ok)').length, whole: [...document.querySelectorAll('.cf-hub .cf-all:not(.cf-all-last)')].some((e) => e.getClientRects().length), nameBtn: [...document.querySelectorAll('.cf-hub .cf-file:not(.cf-ok) .cf-name')].some((e) => e.matches('button, a, [role=button]')) }))
      if (C.files === 1 && C.whole) fail(`R9p-1 ${sizeTag}: one conflicted file, and the Whole merge row repeats its commands`)
      if (C.nameBtn) fail(`R9p-1 ${sizeTag}: the file name is a button that does what Resolve does`)
      if (!(C.files === 1 && C.whole) && !C.nameBtn) console.log(`CHECK ok R9p-1 ${sizeTag}: ${C.files} file(s), no command twice`)
      // round 9p, item 8: Commit merge is primary (dashed while it cannot be used), like Commit all; Abort… in both places is 30/13
      const B = await page.evaluate(() => {
        const look = (b) => b && b.getClientRects().length ? { h: Math.round(b.getBoundingClientRect().height), f: Math.round(parseFloat(getComputedStyle(b).fontSize)), primary: b.classList.contains('primary'), text: b.textContent.trim() } : null
        const sheetBtns = [...document.querySelectorAll('.sheet-head .btn, .sheet .sheet-actions .btn')].filter((b) => b.getClientRects().length)
        return { hub: !!document.querySelector('.cf-hub'), btns: [...document.querySelectorAll('.sheet button')].filter((b) => b.getClientRects().length).map((b) => b.className + ':' + b.textContent.trim().slice(0, 14)).slice(0, 10).join(', '), fine: matchMedia('(pointer: fine)').matches, finish: look(document.querySelector('.cf-finish')), abort: look(document.querySelector('.cf-abort')), banner: look([...document.querySelectorAll('.op-banner .btn')].find((b) => /Abort/.test(b.textContent))) }
      })
      const b8 = []
      if (B.finish && !B.finish.primary) b8.push(`"${B.finish.text}" is not primary`)
      if (!B.finish && B.hub) b8.push(`no Commit merge in the panel (its buttons: ${B.btns})`)
      if (B.fine) for (const [n, x] of Object.entries({ 'Commit merge': B.finish, 'Abort… (panel)': B.abort, 'Abort… (banner)': B.banner })) if (x && (x.h !== 30 || x.f !== 13)) b8.push(`${n} ${x.h}/${x.f}`)
      if (B.abort && !/…⟧?$/.test(B.abort.text)) b8.push(`the panel's "${B.abort.text}" lacks its …`)
      b8.length ? fail(`R9p-8 ${sizeTag}: ${b8.join('; ')}`) : console.log(`CHECK ok R9p-8 ${sizeTag}: Commit merge primary, Abort… 30/13 in both places`)
    }
    // item 26: after "Save & mark resolved" (or "Save & next file") the focus is on a control, not the page body
    if (!FCP && !process.env.LOCALE) { // the buttons are found by their English words
      await page.evaluate(() => { const b = document.querySelector('.cf-file .btn.primary'); b?.focus(); b?.click() })
      await until(() => page.$$eval('.res-block, .resolver', (x) => x.length > 0), 'the resolver', 8000).catch(() => {})
      await sleep(800)
      // round 9t, part 5, E: Accept all shows only from two blocks; with one, its own Current side is the same choice
      await page.evaluate(() => { const all = [...document.querySelectorAll('button')].find((b) => /^Accept all current/.test(b.textContent.trim())); if (all) all.click(); else document.querySelectorAll('.res-block .res-side.current').forEach((s) => s.click()) })
      await sleep(400)
      const saved = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Save & (mark resolved|next file)/.test(x.textContent.trim()) && !x.disabled); if (!b) return false; b.focus(); b.click(); return true })
      if (!saved) fail(`R6-26 ${sizeTag} · Save & mark resolved: no enabled save button after Accept all current`)
      else {
        await sleep(2500)
        const a = await page.evaluate(() => { const e = document.activeElement; return !e || e === document.body ? 'BODY' : (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40) })
        if (a === 'BODY') fail(`R6-26 ${sizeTag} · Save & mark resolved: the focus is lost (on the page body)`)
        else console.log('CHECK ok R6-26 after Save & mark resolved the focus is on', a)
      }
    }
    // round 9, item 3: one way the tab rows break at this width
    if (Object.keys(tabRowsSeen).length > 1) fail(`R9-tabrows ${sizeTag}: the tab rows break in ${Object.keys(tabRowsSeen).length} ways: ${Object.entries(tabRowsSeen).map(([k, v]) => `${k} (${v.slice(0, 2).join('; ')})`).join(' | ')}`)
    else console.log('CHECK ok R9-tabrows', Object.keys(tabRowsSeen)[0])
    // item 19: the same kind looks the same in every view
    for (const [k, m] of Object.entries(kinds)) {
      const looks = Object.keys(m)
      if (looks.length > 1 && process.env.LOCALE !== 'qps') fail(`R6-samekind ${sizeTag} · ${k}: ${looks.length} looks: ${looks.map((v) => `${v} (${[...m[v]].slice(0, 2).join('; ')})`).join(' | ')}`)
      else console.log('CHECK ok R6-samekind', k, looks[0])
    }
  }
  // ---- round 6, item 23: states (STATE=loading|offline|signedout|bulk|gitfail, ONLY=states). One picture per view,
  // and the words each view shows, to read what is going on and what to do next.
  if (want('states')) {
    // round 9n: these checks run in every language: the words come from the locale
    const W_TRY = TRL('Try again'), W_NOOPEN = TRL('No open merge requests'), W_HOW = (TRL(Object.keys(TRL_D).find((k) => k.startsWith('To replace the saved login')) || 'To replace the saved login') || '').slice(0, 12) || 'To replace the saved login'
    const openOf = (host) => TRL('Open {host}').replace('{host}', host)
    const tag = process.env.STATE || 'normal'
    const words = () => page.evaluate(() => [...document.querySelectorAll('.empty, [role=status], [role=alert], .toast, .banner, .rv-error, .err, .error, .rov-err, .note, .dim.pp-note')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.top < innerHeight }).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 6).join(' | '))
    const sfail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const snap = async (view) => {
      await sleep(2500)
      await page.screenshot({ path: path.join(OUT, `state-${tag}-${view}.png`) })
      const wsaid = await words()
      console.log('STATE', tag, view, '::', wsaid)
      // round 9p, item 6: no English sentence in an error box of another language
      if (process.env.LOCALE && process.env.LOCALE !== 'en') { const en = /Could not reach|Check the network|then try again|Could not load|not signed in/i.exec(wsaid); if (en) sfail(`R9p-6 ${process.env.LOCALE} ${tag} ${view}: English words "${en[0]}"`); else console.log('CHECK ok R9p-6', process.env.LOCALE, tag, view) }
      // round 9, item 1: when every server failed, one message and one Try again; no time of an update that did not happen
      if (tag === 'offline' && view === 'mr') { const o = await page.evaluate((W_TRY) => ({ tries: [...document.querySelectorAll('#main button')].filter((b) => b.getClientRects().length && b.textContent.includes(W_TRY)).length, updated: !!document.querySelector('#main .rv-updated'), head: !!document.querySelector('#main .rv-head') }), W_TRY); if (o.tries !== 1 || o.updated || o.head) sfail(`R9-offline ${VW}x${VH} ${THEME}: ${o.tries} Try again buttons${o.updated ? ', an Updated time' : ''}${o.head ? ', a list heading' : ''} (want one Try again only)`); else console.log('CHECK ok R9-offline one message, one Try again') }
      // round 7: the same drawing checks as the tour, in every state
      const r6 = await page.evaluate(r6Scan, { phone: VW <= 820, narrow: VW <= 400 })
      const r7 = await page.evaluate(r7Scan)
      for (const x of await page.evaluate(r8Scan)) sfail(`${x.split(" ")[0]} ${VW}x${VH} ${THEME} · state ${tag} ${view}: ${x.slice(x.indexOf(" ") + 1)}`)
      if (process.env.EVAL_VIEW) console.log("EVAL_VIEW", view, await page.evaluate(process.env.EVAL_VIEW).catch((e) => e.message))
      const at = `${VW}x${VH} ${THEME} · state ${tag} ${view}`
      // round 9h, item 3: while a list loads or has failed, no count for it anywhere and no filter with nothing to filter
      if (/^(loading|offline|signedout)$/.test(tag) && /^(mr|pipelines|overview)$/.test(view)) {
        const c = await page.evaluate((view) => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]') }
          const tabId = { mr: 'reviews', pipelines: 'pipelines' }[view]
          const counts = []
          const scope = document.querySelector('#main')
          const cands = [...(scope?.querySelectorAll('.history-bar .segmented button, .rv-filter button, .section-head, .rov-chip, .rov-nav-btn, h2, h3') || [])]
          if (tabId) cands.push(...document.querySelectorAll(`#tabs .tab[data-tab="${tabId}"]`))
          for (const e of cands.filter(vis)) {
            const n = [...e.querySelectorAll('.count, .rv-n, .tab-count, .n, .badge, .cnt')].filter(vis).map((x) => x.textContent.trim()).filter((x) => /^\d+\+?$/.test(x))
            if (n.length) counts.push((e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30))
          }
          const filters = view === 'overview' ? [] : [...(scope?.querySelectorAll('.rv-tabs button, .rv-filters input, .rv-who button, .rv-filters select, .pipes-tab input[type=text], .pipes-tab .history-bar .segmented button:not(.on)') || [])].filter((e) => vis(e) && !e.disabled).map((e) => (e.getAttribute('aria-label') || e.placeholder || e.textContent || '').trim().slice(0, 24))
          const listed = !!scope?.querySelector('.review-row, .pipe-row, .pp-row, .rov-row')
          return { counts, filters, listed }
        }, view)
        if (!c.listed && (c.counts.length || c.filters.length)) sfail(`R9h-3 ${at}: nothing listed, yet ${[c.counts.length && 'counts: ' + c.counts.join(', '), c.filters.length && 'filters on: ' + c.filters.join(', ')].filter(Boolean).join('; ')}`)
        else console.log(`CHECK ok R9h-3 ${at}`)
      }
      // round 9h, item 4: signed out: one line and one "Open …" link per failing server, the repository's own server first,
      // how to sign in said once, one Try again
      if (tag === 'signedout' && /^(mr|pipelines)$/.test(view)) {
        const p = await page.evaluate((W_TRY, W_HOW, OPEN, CHECK) => {
          const m = document.querySelector('#main')
          const vis = (e) => e.getClientRects().length > 0
          const links = [...m.querySelectorAll('a')].filter(vis).map((a) => a.textContent.trim()).filter((x) => new RegExp('^' + OPEN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{host\\}', '\\S+\\.\\S+')).test(x))
          const text = m.innerText
          return { links, how: text.split(W_HOW).length - 1, tries: [...m.querySelectorAll('button')].filter((b) => vis(b) && b.textContent.includes(W_TRY)).length, cards: [...m.querySelectorAll('.setup-card')].filter(vis).length, checks: [...m.querySelectorAll('.setup-card button')].filter((b) => vis(b) && b.textContent.includes(CHECK)).length, hosts: [...new Set((text.match(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(test|com|org)\b/g) || []))] }
        }, W_TRY, W_HOW, TRL('Open {host}'), TRL('Check again'))
        const bad = []
        if (!p.links.length) bad.push('no Open link')
        else if (!p.cards && p.links[0] !== openOf('gitlab.example.test')) bad.push(`the first link is "${p.links[0]}"`)
        if (new Set(p.links).size !== p.links.length) bad.push(`a link twice: ${p.links.join(', ')}`)
        const failing = p.hosts.filter((x) => !/^(example\.test)$/.test(x))
        for (const host of failing) if (!p.links.includes(openOf(host))) bad.push(`no link for ${host}`)
        if (p.how > 1) bad.push(`how to sign in said ${p.how} times`)
        if (p.cards ? p.checks !== p.cards : p.tries !== 1) bad.push(p.cards ? `${p.checks} Check again for ${p.cards} sign-in cards` : `${p.tries} Try again buttons`)
        if (bad.length) sfail(`R9h-4 ${at}: ${bad.join('; ')} (links: ${p.links.join(', ')})`)
        else console.log(`CHECK ok R9h-4 ${at}: ${p.links.join(', ')}`)
      }
      for (const [id, list] of [['R6-inscreen', r6.outside], ['R6-cut', r6.cut], ['R6-covered', r6.covered], ['R7-overlap', r7.overlap], ['R7-past', r7.past], ['R7-drawing', r7.drawing], ['R7-count', r7.count], ['R7-msg', r7.msg]])
        if (list.length) sfail(`${id} ${at}: ${list.slice(0, 6).join('; ')}${list.length > 6 ? ` (+${list.length - 6})` : ''}`)
    }
    const tab = (t) => clickTab(t)
    if (tag === 'gitfail') {
      execFileSync('git', ['-C', repo, 'remote', 'set-url', 'origin', 'https://nowhere.invalid/acme/web.git'])
      await page.evaluate(() => [...document.querySelectorAll('#toolbar button')].find((b) => b.dataset.op === 'fetch')?.click())
      await sleep(4000)
      // round 7, item 13: what to do next comes before git's own words
      const msg = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map((t) => t.innerText.trim()).join(' | '))
      if (!msg || /^(fatal|error)/i.test(msg)) sfail(`R7-gitfail: the fetch failure starts with git's raw words: "${msg.slice(0, 80)}"`)
      else console.log('CHECK ok R7-gitfail', msg.slice(0, 80))
      // round 9h, item 8: the toast says it once (our words; Git's own text only on request)
      const tw = (await page.evaluate(r9gTwice)).filter((x) => x.startsWith('toast'))
      if (tw.length) sfail(`R9h-8 ${VW}x${VH}: ${tw.join('; ')}`); else console.log('CHECK ok R9h-8 the fetch toast says it once')
      await snap('fetch')
    } else {
      await snap('graph')
      await tab('Commit'); await snap('commit')
      await tab('MR / PR'); await snap('mr')
      if (tag === 'offline' || tag === 'signedout') {
        // round 6, items 24 and 29: a failed lookup says which server and offers Try again; never "nothing open"; no Create MR
        const st = await page.evaluate((W_TRY) => ({ text: document.querySelector('#main')?.innerText || '', retry: [...document.querySelectorAll('#main button')].some((b) => b.textContent.includes(W_TRY)), create: !!document.querySelector('.mr-create-btn'), link: !!document.querySelector('#main a[href^="https://"]') }), W_TRY)
        const bad = []
        if (st.text.includes(W_NOOPEN)) bad.push('says "No open merge requests"')
        const FH = `${process.env.FORGE || 'gitlab'}.example.test` // round 9u, part 5, B: the forge's own host (FORGE=bitbucket, github)
        if (!st.text.includes(FH)) bad.push('does not name the server')
        const card = tag === 'signedout' && await page.evaluate((C, FH) => [...document.querySelectorAll('#main .setup-card')].some((c) => c.getClientRects().length && c.textContent.includes(FH) && [...c.querySelectorAll('button')].some((b) => b.textContent.includes(C))), TRL('Check again'), FH)
        // main 66: a 401 is a login that expired: the page offers Sign in on the server's card (with Check again), not Try again
        if (!st.retry && !card) bad.push('no Try again')
        if (st.create) bad.push('offers Create MR')
        if (tag === 'signedout' && !st.link) bad.push('no link to the web page')
        if (tag === 'signedout' && !card && !st.text.includes(W_HOW)) bad.push('does not say how to replace the saved login')
        if (bad.length) (checkFails.push(`R6-24 ${tag}: ${bad.join(', ')}`), console.log('CHECK FAIL R6-24', tag, bad.join(', '))); else console.log('CHECK ok R6-24', tag)
      }
      if (tag === 'http') {
        // round 9b, item 9: the http notice of 0.28.2 in the new look, in the Create MR dialog too
        const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getClientRects().length && /^(Create MR|New merge request)/.test(x.textContent.trim())); b?.click(); return !!b })
        if (!opened) {
          await page.evaluate(() => [...document.querySelectorAll('#side .item')].find((x) => x.textContent.trim().startsWith('main'))?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 140, clientY: 200 })))
          await clickText('.menu button', 'Merge request').catch(() => {})
          await clickText('.menu button', 'feature/search-filters → main').catch(() => {})
        }
        await until(() => page.$('.mr-dialog').then(Boolean), 'MR dialog', 8000).then(async () => { await sleep(600); return snap('dialog') }, () => sfail('R9b-http: the Create MR dialog did not open'))
        await page.keyboard.press('Escape'); await sleep(400)
      }
      await tab('Pipelines'); await snap('pipelines')
      await page.click('.tab-repos'); await snap('overview')
    }
  }
  // ---- round 6, item 28 (ONLY=outside): a file staged outside the panel, then Commit at once: the panel reads git
  // again and commits that file only; it never asks "Stage all & commit" (which would commit files nobody staged)
  if (want('outside')) {
    await clickTab('Commit')
    await until(() => page.$$eval('.changes-list .item', (r) => r.length >= 3), 'changes')
    await page.$eval('.commit-box textarea', (t) => ((t.value = 'feat(search): sort order only'), t.dispatchEvent(new Event('input', { bubbles: true }))))
    await sleep(300)
    const before = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim()
    execFileSync('git', ['-C', repo, 'add', 'src/search/sort.ts'])
    await page.evaluate(() => [...document.querySelectorAll('.commit-box button')].find((b) => /^Commit/.test(b.textContent.trim()))?.click())
    await sleep(2500)
    const asked = await page.evaluate(() => [...document.querySelectorAll('.overlay, .dialog')].some((d) => /Nothing staged|Stage all|Commit all \d/.test(d.textContent)))
    await page.keyboard.press('Escape')
    const after = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim()
    const files = after !== before ? execFileSync('git', ['-C', repo, 'show', '--name-only', '--format=', 'HEAD']).toString().trim().split('\n') : []
    const bad = []
    if (asked) bad.push('asked "Nothing staged / Stage all & commit"')
    if (after === before) bad.push('made no commit')
    else if (files.join(',') !== 'src/search/sort.ts') bad.push(`committed ${files.join(', ')}`)
    if (bad.length) (checkFails.push(`R6-28: ${bad.join(', ')}`), console.log('CHECK FAIL R6-28', bad.join(', '))); else console.log('CHECK ok R6-28 commits only what was staged outside the panel')
  }
  // ---- round 6, item 26 (ONLY=focus): after every dialog (Escape, Cancel or confirm) and after "Save & mark resolved",
  // the focus is back on the control that opened it, or on a sensible next one; never on the page body
  if (want('focus')) {
    const bad = []
    const active = () => page.evaluate(() => { const a = document.activeElement; return !a || a === document.body ? 'BODY' : ((a.getAttribute('aria-label') || a.textContent || a.title || a.className) + '').trim().slice(0, 30) })
    const trial = async (label, open, close, expect) => {
      try {
        await open()
        await until(() => page.$('.overlay').then(Boolean), label + ' opens', 6000)
        await sleep(300)
        await close()
        await until(() => page.$('.overlay').then((o) => !o), label + ' closes', 8000)
        await sleep(1000)
        const a = await active()
        if (a === 'BODY' || (expect && !expect.test(a))) bad.push(`${label}: focus on ${a}`)
        else console.log('FOCUS ok', label, '→', a)
      } catch (e) { bad.push(`${label}: ${e.message.split('\n')[0]}`) }
    }
    const focusClick = (sel, text) => page.evaluate((s, tx) => { const all = [...document.querySelectorAll(s)].filter((x) => !tx || x.textContent.trim().startsWith(tx) || x.getAttribute('aria-label')?.startsWith(tx)); let b = all.find((x) => x.getClientRects().length) || all[0]; const more = b && !b.getClientRects().length && b.closest('.mrd-bar')?.querySelector(':scope > .mrd-more'); if (more) { more.focus(); more.click(); b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent.trim().startsWith(tx)); b?.click(); return !!b } b?.focus(); b?.click(); return !!b }, sel, text) // round 9n: an action the MR bar put into its … menu is pressed there
    const pressIn = (text) => page.evaluate((tx) => [...document.querySelectorAll('.overlay button')].find((b) => b.textContent.trim().startsWith(tx))?.click(), text)
    const esc = () => page.keyboard.press('Escape')
    await trial('Commands (Escape)', () => focusClick('#toolbar button', 'Commands'), esc, /Commands/)
    await trial('New branch (Escape)', () => focusClick('#side button', 'New branch'), esc, /New branch/)
    await trial('New branch (Cancel)', () => focusClick('#side button', 'New branch'), () => pressIn('Cancel'), /New branch/)
    // the commit details: Branch and Checkout
    await clickText('.commit-row', 'Merge branch')
    await until(() => page.$('.sheet.dock').then(Boolean), 'details')
    await sleep(600)
    await trial('Branch from a commit (Cancel)', () => focusClick('.sheet.dock button', 'Branch'), () => pressIn('Cancel'), /Branch/)
    await trial('Checkout a commit (Cancel)', () => focusClick('.sheet.dock button', 'Checkout'), () => pressIn('Cancel'), /Checkout/)
    await page.keyboard.press('Escape'); await sleep(400)
    // Settings: New profile
    await page.evaluate(() => { const x = document.querySelector('#tabs .tab:last-child'); x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); x.click() }); await sleep(1200)
    await trial('New profile (Escape)', () => focusClick('.view button', 'New profile'), esc, /New profile/)
    // the merge request page: Comment
    await clickTab('MR / PR')
    await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list')
    await clickText('.review-row', 'price, brand and stock')
    await until(() => page.$('.mrd-bar').then(Boolean), 'mr page'); await sleep(800)
    await trial('Comment (Escape)', () => focusClick('.mrd-bar button', 'Comment'), esc, /Comment/)
    await trial('Request changes (Cancel)', () => focusClick('.mrd-bar button', 'Request changes'), () => pressIn('Cancel'), new RegExp(`Request changes|^${TRL('More')}$`))
    await page.keyboard.press('Escape'); await sleep(500)
    // a confirmed dialog: New branch with a name (the view redraws; the focus still lands on a control)
    await clickTab('Graph'); await sleep(800)
    await trial('New branch (confirm)', () => focusClick('#side button', 'New branch'), async () => { await page.keyboard.type('focus-check'); await page.keyboard.press('Enter') }, null)
    if (bad.length) (checkFails.push(`R6-26: ${bad.join('; ')}`), console.log('CHECK FAIL R6-26', bad.join('; '))); else console.log('CHECK ok R6-26 focus comes back after every dialog tried')
  }
  // ---- round 6, item 31 (SIDE=1 SIZE=360x780 ONLY=sidekeys): the side panel driven with the keyboard once
  if (want('sidekeys')) {
    const bad = []
    const act = () => page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const r = a.getBoundingClientRect(); return { name: (a.getAttribute('aria-label') || a.title || a.textContent || a.tagName).trim().replace(/\s+/g, ' ').slice(0, 30), l: r.left, r: r.right, t: r.top, b: r.bottom } })
    // 1. Tab through the page from the top: every stop is fully in view (the page scrolls to it) and none is lost
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
    const seen = []
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press('Tab'); await sleep(60)
      const a = await act()
      if (!a) { if (i < 10) bad.push(`Tab ${i + 1} lands on the page body`); break } // past the last control the browser leaves the page
      seen.push(a.name)
      if (a.l < -1 || a.r > innerW() + 1) bad.push(`"${a.name}" is outside the panel (${Math.round(a.l)}..${Math.round(a.r)})`)
    }
    function innerW() { return VW }
    console.log('SIDEKEYS tab stops:', seen.join(' | '))
    // 2. the tabs: the arrow keys move between them and open the view
    await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"], #tabs .tab.active')?.focus())
    const t0 = await page.evaluate(() => document.activeElement?.textContent.trim())
    await page.keyboard.press('ArrowRight'); await sleep(700)
    const t1 = await page.evaluate(() => document.activeElement?.closest?.('#tabs') ? document.activeElement.textContent.trim() : null)
    if (!t1 || t1 === t0) bad.push('ArrowRight on the tabs does not move')
    await page.keyboard.press('ArrowLeft'); await sleep(700)
    // 3. a graph row: Enter opens its details inline, Shift+F10 opens its menu
    await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')].find((r) => r.tabIndex === 0)?.focus())
    await page.keyboard.press('ArrowDown'); await sleep(200)
    await page.keyboard.down('Shift'); await page.keyboard.press('F10'); await page.keyboard.up('Shift'); await sleep(400)
    if (!(await page.$('.menu'))) bad.push('Shift+F10 on a graph row opens no menu')
    await page.keyboard.press('Escape'); await sleep(300)
    await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')].find((r) => r.tabIndex === 0)?.focus())
    await page.keyboard.press('Enter'); await sleep(900)
    if (!(await page.$('.commit-inline, .sheet.dock'))) bad.push('Enter on a graph row opens no details')
    await page.keyboard.press('Escape'); await sleep(400)
    // 4. a dialog from the toolbar: Escape brings the focus back to its button
    await page.evaluate(() => { const b = [...document.querySelectorAll('#toolbar button')].find((x) => /Commands|More/.test(x.title + x.getAttribute('aria-label') + x.textContent)); b?.focus(); b?.click() })
    await sleep(700)
    await page.keyboard.press('Escape'); await sleep(900)
    const back = await act()
    if (!back) bad.push('the focus is lost after closing the Commands dialog')
    if (bad.length) (checkFails.push(`R6-31: ${bad.join('; ')}`), console.log('CHECK FAIL R6-31', bad.join('; '))); else console.log('CHECK ok R6-31 side panel driven with the keyboard; focus back on', back.name)
  }
  // ---- round 9, item 4 (ONLY=dialogs): every dialog the panel has, opened one after the other. Each must be a modal
  // dialog with a name, keep Tab and Shift+Tab inside, close on Escape, leave the page behind inert while open, and
  // give the focus back to the control that opened it.
  // ---- round 9, item 6 (ONLY=panes): the graph's bar with each pane open over it (commit details, pipeline, job log),
  // at every width: one row, and at 1500 every word kept and Author shown beside docked details
  if (want('panes')) {
    const failP = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    let n = 0
    for (const [w, hh] of [[1500, 900], [1280, 800], [1200, 800], [1024, 768], [820, 900], [390, 844], [320, 700]]) {
      await page.setViewport({ width: w, height: hh, deviceScaleFactor: 1, hasTouch: w <= 820, isMobile: false }); await sleep(600)
      const panes = [
        ['commit details', async () => { await clickTab('Graph'); await sleep(500); await page.evaluate(() => document.querySelectorAll('.commit-row[data-hash]')[2]?.click()) }],
        ['pipeline', async () => { await clickTab('Graph'); await sleep(500); await page.evaluate(() => document.querySelector('#branchLine .ci')?.click()); await until(() => page.$('.sheet'), 'pipeline sheet', 5000).catch(() => {}); await sleep(600); await page.evaluate(() => [...document.querySelectorAll('.sheet button, .sheet [role=button], .sheet .item')].find((b) => /^Failed/.test(b.textContent.trim()))?.click()) }],
        ['job log', async () => { await page.evaluate(() => { const bs = [...document.querySelectorAll('.sheet button')]; (bs.find((b) => /Show the error/.test(b.textContent)) || bs.find((b) => /View log/.test(b.textContent)))?.click() }); await until(() => page.$('.pl'), 'job log', 6000).catch(() => {}); await sleep(400) }]
      ]
      for (const [pane, open] of panes) {
        await open().catch(() => {}); await sleep(900)
        if (pane === 'job log' && w === 1500) {
          // round 9, item 4: the line numbers of error lines reach 4.5:1 (light and dark)
          const c = await page.evaluate(() => { const n = document.querySelector('.pl.bad .pl-n'); if (!n) return null; const p = (c) => c.match(/[\d.]+/g).slice(0, 3).map((v) => (c.startsWith('color(') ? +v * 255 : +v)); const L = (r) => { const a = r.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2] }; const a = L(p(getComputedStyle(n).color)), b = L(p(getComputedStyle(n).backgroundColor)); return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2) })
          if (c == null) failP('R9-lognum: no error line in the job log'); else if (c < 4.5) failP(`R9-lognum ${THEME}: error line numbers at ${c}:1 (want 4.5)`); else console.log('CHECK ok R9-lognum', THEME, c + ':1')
        }
        const b9 = await page.evaluate(r9Bar)
        const sheet = await page.evaluate(() => [...document.querySelectorAll('.sheet')].map((s) => s.className.split(' ').slice(0, 3).join('.')).join(','))
        if (!b9) { console.log('PANES note', w, pane, 'no graph in view', sheet); continue }
        n++
        const why = []
        if (b9.rows > 1) why.push(`the bar takes ${b9.rows} rows`)
        if (w >= 1500 && b9.lost.length) why.push(`words dropped: ${b9.lost.join(', ')}`)
        if (w >= 1500 && b9.docked && !b9.author && b9.w > 500) why.push(`Author hidden beside docked details (graph ${b9.w} px)`)
        if (why.length) failP(`R9-bar ${w} · graph with ${pane} (${sheet}): ${why.join('; ')}`); else console.log('CHECK ok R9-bar', w, pane, sheet, 'graph', b9.w, 'px', b9.docked ? (b9.author ? 'Author shown' : 'Author hidden') : '')
      }
      await page.keyboard.press('Escape'); await sleep(300); await page.keyboard.press('Escape'); await sleep(300); await page.keyboard.press('Escape'); await sleep(300)
      if (w >= 1200) {
        // round 9b, item 1: the merge request page keeps its side column and a one-row bar, at the top and scrolled down
        await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 8000).catch(() => {})
        await page.evaluate(() => [...document.querySelectorAll('.review-row')].find((x) => x.textContent.includes('price, brand and stock'))?.click())
        await until(() => page.$eval('.mr-detail .mrd-thread', (t) => t.textContent.includes('sorted by result count')).catch(() => false), 'mr detail', 8000).catch(() => {})
        await sleep(800)
        for (const where of ['top', 'scrolled']) {
          if (where === 'scrolled') { await page.evaluate(() => { const b = document.querySelector('.mr-detail .sheet-body'); if (b) b.scrollTop = b.scrollHeight }); await sleep(600) }
          const m = await page.evaluate(r9MrPage)
          if (!m) { failP(`R9-mrpage ${w}: the merge request page did not open`); break }
          const why = []
          if (m.rows > (m.allowed || 1)) why.push(`the bar takes ${m.rows} rows (${m.allowed || 1} allowed)`)
          if (w >= 1500 && !m.beside) why.push('the reviewers column is not beside the description')
          if (w >= 1500 && (m.list < 300 || m.list > 420)) why.push(`the list beside it is ${m.list} px (want about 360)`)
          if (why.length) failP(`R9-mrpage ${w} ${where}: ${why.join('; ')} [${m.sw} ${m.mw} ${m.ov}] ${m.items}`); else console.log('CHECK ok R9-mrpage', w, where, 'list', m.list)
        }
        await page.keyboard.press('Escape'); await sleep(300); await page.keyboard.press('Escape'); await sleep(300)
      }
    }
    console.log('PANES measured', n)
  }
  if (want('r9cb')) {
    // round 9c, B: one check for each single fault, each failing on 0f07925
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const touch = VW <= 820
    const tag = `${VW}x${VH}`
    const esc = async () => { for (let i = 0; i < 6 && (await page.$('.overlay, .menu')); i++) { await page.keyboard.press('Escape'); await sleep(250) } if (await page.$('.menu')) { await page.mouse.click(2, VH - 2); await sleep(300) } }
    const closeSheetsAll = async () => { for (let i = 0; i < 4 && (await page.$('.sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
    // B1: New branch from a commit: the short hash, the commit's title beside it; created from the full hash
    if (!touch) {
      await clickTab('Graph'); await until(() => page.$('.commit-row[data-hash]'), 'graph rows')
      const row = await page.evaluate(() => { const r = [...document.querySelectorAll('.commit-row[data-hash]')][2]; const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 60, clientY: b.top + b.height / 2 })); return { hash: r.dataset.hash, subject: r.querySelector('.commit-subject .s, .s')?.textContent.trim() } })
      await until(() => page.$('.menu'), 'row menu')
      await page.evaluate(() => [...document.querySelectorAll('.menu button')].find((b) => /^Create branch here/.test(b.textContent.trim()))?.click())
      await until(() => page.$('.overlay input'), 'new branch dialog')
      await sleep(400)
      const f = await page.evaluate(() => { const ins = [...document.querySelectorAll('.overlay input:not([type=checkbox])')]; const start = ins[1]; start.focus(); start.dispatchEvent(new Event('focus')); return { value: start.value } })
      await sleep(500)
      const opt = await page.evaluate(() => [...document.querySelectorAll('.combo-list [role=option], .combo-list .combo-item')].map((o) => o.textContent.replace(/\s+/g, ' ').trim())[0] || '')
      const want7 = row.hash.slice(0, 7)
      if (f.value !== want7) fail(`R9c-B1 ${tag}: Start from shows "${f.value}", want the short hash ${want7}`)
      else if (row.subject && !opt.includes(row.subject.slice(0, 20))) fail(`R9c-B1 ${tag}: the first suggestion "${opt.slice(0, 80)}" does not carry the commit's title "${row.subject}"`)
      else ok(`R9c-B1 ${tag} ${f.value} · ${opt.slice(0, 60)}`)
      // create it, and see the full hash go to git
      const sent = []
      await page.exposeFunction('__r9cSent', (x) => sent.push(x)).catch(() => {})
      await page.evaluate(() => { const o = window.__orcaRequest; if (o && !o.__r9c) { window.__orcaRequest = Object.assign((...a) => { if (a[0] === 'git' && a[1]?.op === 'branchCreate') window.__r9cSent(JSON.stringify(a[1])); return o(...a) }, { __r9c: true }) } })
      await page.evaluate(() => { const n = document.querySelector('.overlay input:not([type=checkbox])'); n.focus() })
      // the temp repository has changes: create it without switching to it
      await page.evaluate(() => { const c = document.querySelector('.overlay input[type=checkbox]'); if (c?.checked) c.click() })
      await page.keyboard.type('r9c-from-commit'); await page.keyboard.press('Enter')
      const rev = () => { try { return execFileSync('git', ['-C', repo, 'rev-parse', '-q', '--verify', 'refs/heads/r9c-from-commit'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' } }
      await until(() => rev(), 'branch made', 6000).catch(() => {})
      const made = rev()
      if (made !== row.hash) fail(`R9c-B1 ${tag}: the branch points at ${made || 'nothing'}, want ${row.hash} (${await page.evaluate(() => [...document.querySelectorAll('#toasts .toast, .overlay')].map((x) => x.innerText.replace(/\s+/g, ' ').slice(0, 120)).join(' | '))})`)
      else ok(`R9c-B1 ${tag} created from the full hash`)
      try { execFileSync('git', ['-C', repo, 'branch', '-q', '-D', 'r9c-from-commit']) } catch {}
      await esc()
    }
    // B2: on the phone the MR / PR Open/All is the grey segmented control
    if (touch) {
      await clickTab('MR / PR'); await until(() => page.$('.rv-tabs'), 'mr tabs', 8000).catch(() => {})
      const seg = await page.evaluate(() => { const g = document.querySelector('.rv-tabs'); if (!g) return null; const cs = getComputedStyle(g); const b = [...g.querySelectorAll('button')]; return { bg: cs.backgroundColor, borders: b.map((x) => getComputedStyle(x).borderTopWidth), on: b.map((x) => getComputedStyle(x).backgroundColor) } })
      if (!seg) fail(`R9c-B2 ${tag}: no Open/All control`)
      else if (/rgba\(0, 0, 0, 0\)|transparent/.test(seg.bg) || seg.borders.some((w) => parseFloat(w) > 0) || new Set(seg.on).size < 2) fail(`R9c-B2 ${tag}: Open/All is not a grey segmented control (${JSON.stringify(seg)})`)
      else ok(`R9c-B2 ${tag} segmented`)
    }
    // B3: the toolbar keeps its Stash button on the Stash tab: no hole, nothing moves
    {
      // round 9d, item 9: on the Stash tab the toolbar's Stash (the tab's own button twice) and one divider are hidden
      // but keep their place: every other button stays where it was
      const bar = () => page.evaluate(() => [...document.querySelectorAll('#toolbar > button, #toolbar > .tb-sep')].filter((b) => b.getClientRects().length).map((b) => ({ k: b.dataset.op || (b.matches('.tb-sep') ? 'sep' : b.textContent.trim()), x: Math.round(b.getBoundingClientRect().left), v: getComputedStyle(b).visibility })))
      await clickTab('Graph'); await sleep(800); const g = await bar()
      await clickTab('Stash'); await sleep(800); const st = await bar()
      const moved = g.length !== st.length || g.some((b, i) => b.x !== st[i].x || b.k !== st[i].k)
      const hiddenG = g.filter((b) => b.v === 'hidden').length
      const hid = st.filter((b) => b.v === 'hidden').map((b) => b.k)
      const seps = st.filter((b) => b.k === 'sep' && b.v !== 'hidden').length, sepsG = g.filter((b) => b.k === 'sep').length
      if (moved || hiddenG || !hid.includes('stash') || (sepsG && seps !== sepsG - 2)) fail(`R9c-B3 ${tag}: on the Stash tab want the toolbar's Stash and its two dividers hidden in place (round 9k, item 6: no lone divider)\n  Graph ${JSON.stringify(g)}\n  Stash ${JSON.stringify(st)}`)
      else ok(`R9c-B3 ${tag} Stash and its dividers hidden in place`)
    }
    // B5: keyboard hints hidden with a touch screen and no mouse
    if (touch) {
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse) and (not (any-pointer: fine))').matches)
      await clickTab('Commit'); await sleep(800)
      const shown = await page.evaluate(() => {
        const out = []
        const ta = document.querySelector('.commit-box textarea'); if (ta && /Ctrl\+Enter|Ctrl/.test(ta.placeholder)) out.push('commit box: ' + ta.placeholder)
        for (const e of document.querySelectorAll('#main *')) if (e.children.length === 0 && /↑\s*↓ move between files/.test(e.textContent) && e.getClientRects().length) out.push('↑↓ move between files')
        return out
      })
      await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus()); await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control'); await sleep(500)
      const foot = await page.evaluate(() => { const f = document.querySelector('.pal-foot'); return f && f.getClientRects().length ? f.textContent.trim() : '' })
      if (foot) shown.push('palette foot: ' + foot.slice(0, 40))
      await esc()
      if (!coarse) fail(`R9c-B5 ${tag}: the touch run does not match (pointer: coarse) and (not (any-pointer: fine))`)
      else if (shown.length) fail(`R9c-B5 ${tag}: keyboard hints shown on a touch screen: ${shown.join(' | ')}`)
      else ok(`R9c-B5 ${tag} no keyboard hints`)
    }
    // B6: "repository" in English everywhere; only the tab name "Repo Overview" says Repo
    {
      const found = new Set()
      for (const tb of ['Repo Overview', 'Graph', 'Commit', 'Stash', 'Worktrees', 'MR / PR', 'Pipelines', 'Reflog', 'Settings']) {
        await clickTab(tb).catch(() => {}); await sleep(900)
        const hits = await page.evaluate(() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const s = n.textContent.replace(/Repo Overview/g, ''); if (/\brepos?\b/i.test(s) && n.parentElement.getClientRects().length && !n.parentElement.closest('.mono, code, .ref, .rov-name, .wt-path, .file-dir, [data-path]')) out.push(s.trim().slice(0, 60)) } for (const e of document.querySelectorAll('[title], [aria-label], [placeholder]')) for (const a of ['title', 'aria-label', 'placeholder']) { const v = (e.getAttribute(a) || '').replace(/Repo Overview/g, ''); if (/\brepos?\b/i.test(v) && !/github\.com|\/repo/.test(v)) out.push(`${a}: ${v.slice(0, 60)}`) } return out })
        for (const x of hits) found.add(`${tb}: ${x}`)
      }
      if (found.size) fail(`R9c-B6 ${tag}: "repo" in the words: ${[...found].slice(0, 8).join(' | ')}`)
      else ok(`R9c-B6 ${tag} only Repo Overview`)
    }
    // ---- round 9d ----
    // item 1: a toast never lies over an open dialog, menu or bottom bar (it goes to the top; the dialog moves down)
    {
      const fakeToast = () => page.evaluate(() => { const el = document.createElement('div'); el.className = 'toast ok r9d-toast'; el.innerHTML = '<div class="grow">Approved 1 merge request</div>'; document.querySelector('#toasts').append(el) })
      const dropToast = () => page.evaluate(() => document.querySelectorAll('.r9d-toast').forEach((e) => e.remove()))
      const overlaps = (sel) => page.evaluate((sel) => { const t = document.querySelector('.r9d-toast')?.getBoundingClientRect(); const o = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).at(-1)?.getBoundingClientRect(); if (!t || !o) return 'missing ' + (t ? sel : 'toast'); return t.left < o.right && t.right > o.left && t.top < o.bottom && t.bottom > o.top ? `toast ${Math.round(t.top)}-${Math.round(t.bottom)} over ${sel} ${Math.round(o.top)}-${Math.round(o.bottom)}` : '' }, sel)
      const bad = []
      await clickTab('Graph'); await sleep(600)
      // a dialog (Drop stash's kind: a confirm with Cancel and the main button)
      await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus()); await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control'); await sleep(400)
      await page.keyboard.type('Undo the last'); await sleep(300); await page.keyboard.press('Enter')
      await until(() => page.$('.overlay .dialog'), 'a confirm dialog', 4000).catch(() => {})
      await fakeToast(); await sleep(500)
      const o1 = await overlaps('.overlay .dialog'); if (o1) bad.push('dialog: ' + o1)
      await dropToast(); await esc()
      // a menu
      await page.evaluate(() => { const r = document.querySelector('.commit-row[data-hash]'); const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 60, clientY: b.top + b.height / 2 })) })
      await until(() => page.$('.menu'), 'menu', 4000).catch(() => {})
      await fakeToast(); await sleep(400)
      const o2 = await overlaps('.menu'); if (o2 && !/^missing/.test(o2)) bad.push('menu: ' + o2)
      await dropToast(); await esc()
      // the merge request page's bottom bar
      await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 8000).catch(() => {})
      await clickText('.review-row', 'price, brand and stock').catch(() => {}); await until(() => page.$('.mrd-bar'), 'mr bar', 8000).catch(() => {})
      await sleep(600); await fakeToast(); await sleep(400)
      const o3 = await overlaps('.mrd-bar'); if (o3) bad.push('merge request bar: ' + o3)
      await dropToast()
      // round 9e, item 2: on the phone the state, Approve and Merge on the first row, the four actions together on the
      // second, and the fuller "Needs 1 more approval" there
      if (touch) {
        await page.evaluate(() => { const s = document.querySelector('.mrd-scroll, .mrd-body, .sheet-body'); if (s) s.scrollTop = 0 }); await sleep(800)
        const L = await page.evaluate(() => { const st = document.querySelector('.mrd-bar-state'); if (!st || !st.getClientRects().length) return null; const R = (e) => e.getBoundingClientRect(); const acts = [...document.querySelectorAll('.mrd-bar > .btn')].filter((b) => b.getClientRects().length); return { stB: R(st).bottom, tops: [...new Set(acts.map((b) => Math.round(R(b).top)))], above: acts.filter((b) => R(b).top < R(st).bottom - 1).map((b) => b.textContent.trim()), text: st.querySelector('.mrd-bar-t')?.innerText.trim() } })
        if (!L) fail(`R9e-bar ${tag}: no state in the merge request bar`)
        // round 9n replaced 9e's two rows: one row at every width (the state's buttons, Comment, "…"); the words go first
        else if (new Set(L.tops.map((x) => Math.round(x / 6))).size > 1) fail(`R9e-bar ${tag}: actions on ${L.tops.length} rows (one wanted)`)
        else ok(`R9e-bar ${tag} state row, then the four actions; "${L.text}"`)
      }
      // item 5: the bar's reason on one line where there is room
      if (!touch) {
        await page.evaluate(() => { const s = document.querySelector('.mrd-scroll, .mrd-body, .sheet-body'); if (s) s.scrollTop = s.scrollHeight }); await sleep(800)
        const one = await page.evaluate(() => { const e = document.querySelector('.mrd-bar-t'); if (!e || !e.getClientRects().length) return null; const lh = parseFloat(getComputedStyle(e).lineHeight) || 18; return { h: e.getBoundingClientRect().height, lh, cut: e.scrollWidth > e.clientWidth + 1, text: e.textContent } })
        if (one && (one.h > one.lh * 1.5 || one.cut)) fail(`R9d-5 ${tag}: the merge request bar's "${one.text}" ${one.cut ? 'is cut' : 'wraps'} (${Math.round(one.h)} px)`)
        else ok(`R9d-5 ${tag} bar reason on one line ${one ? one.text : '(bar state not shown)'}`)
      }
      await closeSheetsAll()
      if (bad.length) fail(`R9d-1 ${tag}: ${bad.join('; ')}`); else ok(`R9d-1 ${tag} toasts clear of dialogs, menus and bars`)
    }
    // item 2: no visible text holds a full hash outside the commit details and Copy (views, reflog, palette, menus)
    {
      const long = new Set()
      const scan = async (where) => { for (const x of await page.evaluate(() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (/\b[0-9a-f]{40}\b/i.test(n.textContent) && n.parentElement.getClientRects().length && !n.parentElement.closest('dd.mono, .copy-value')) out.push(n.textContent.trim().slice(0, 70)); return out })) long.add(`${where}: ${x}`) }
      for (const tb of ['Graph', 'Commit', 'Stash', 'Reflog', 'Worktrees']) { await clickTab(tb).catch(() => {}); await sleep(800); await scan(tb) }
      await clickTab('Graph'); await sleep(600)
      for (const i of [0, 2, 4]) {
        await page.evaluate((i) => { const r = [...document.querySelectorAll('.commit-row[data-hash]')][i]; if (!r) return; const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 60, clientY: b.top + b.height / 2 })) }, i)
        await sleep(500); await scan(`commit menu ${i}`)
        await page.evaluate(() => [...document.querySelectorAll('.menu button')].find((b) => /^More/.test(b.textContent.trim()))?.click()); await sleep(400); await scan(`commit menu ${i} › More`)
        await esc()
      }
      if (long.size) fail(`R9d-2 ${tag}: a full 40-character hash where a person reads it: ${[...long].slice(0, 5).join(' | ')}`)
      else ok(`R9d-2 ${tag} short hashes only`)
    }
    // item 8: Reset to the commit you are on says what really happens
    {
      await clickTab('Graph'); await sleep(600)
      // Reflog's newest entry is the commit you are on: its Reset here (097)
      await clickTab('Reflog'); await sleep(1200)
      const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('#main button')].find((x) => /^Reset here/.test((x.getAttribute('aria-label') || x.title || x.textContent).trim())); b?.click(); return !!b })
      if (opened) {
        await until(() => page.$('.choice-dialog'), 'reset dialog', 4000).catch(() => {})
        const what = await page.evaluate(() => document.querySelector('.choice-what')?.textContent.trim() || '')
        if (/\b0 commits leave|get the commits back/.test(what)) fail(`R9d-8 ${tag}: Reset to the commit you are on says "${what}"`)
        else ok(`R9d-8 ${tag} ${what.slice(0, 70)}`)
        await esc()
      } else fail(`R9d-8 ${tag}: no Reset here in Reflog`)
    }
    // first-click notes: the details' file rows are buttons the keyboard reaches; Revert stands on the commit where it fits
    if (!touch) {
      await clickTab('Graph'); await sleep(600)
      await page.evaluate(() => [...document.querySelectorAll('.commit-row[data-hash]')][4]?.click()); await until(() => page.$('.actions-wrap'), 'details', 6000).catch(() => {}); await sleep(600)
      const fc = await page.evaluate(() => { const rows = [...document.querySelectorAll('.item[tabindex][aria-label^="Show the changes in"]')]; const rv = document.querySelector('.actions-wrap > .cd-revert'); return { rows: rows.length, tab: rows.every((r) => r.tabIndex === 0), revert: !!rv?.getClientRects().length } })
      const wantRevert = VW >= 1280
      if (!fc.rows || !fc.tab || fc.revert !== wantRevert) fail(`R9d-fc ${tag}: details file rows ${fc.rows} (tab stops ${fc.tab}), Revert on the commit ${fc.revert}, want ${wantRevert}`)
      else ok(`R9d-fc ${tag} file rows are buttons; Revert ${fc.revert ? 'on the commit' : 'in More'}`)
      if (fc.revert) {
        await page.evaluate(() => [...document.querySelectorAll('.actions-wrap > button')].find((b) => /^More/.test(b.textContent.trim()))?.click()); await sleep(600)
        const twice = await page.evaluate(() => [...document.querySelectorAll('.menu button')].some((b) => /^Revert/.test(b.textContent.trim())))
        if (twice) fail(`R9d-fc ${tag}: Revert both on the commit and in More`)
        await esc()
      }
      await closeSheetsAll()
    }
    // B4: conflicts on the phone: Whole merge on one line, the two Accept buttons side by side; a file's actions on one
    // row at 390, two even rows at 320
    if (touch) {
      await clickTab('Repo Overview'); await until(() => page.$$eval('.rov-row', (r) => r.length >= 2), 'overview', 8000).catch(() => {})
      await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click())
      await until(() => page.$('.op-banner'), 'conflict banner', 8000).catch(() => {})
      await until(async () => (await page.$('.cf-hub .cf-file')) || (await page.evaluate(() => void (document.querySelector('.op-banner .btn.primary') || [...document.querySelectorAll('.op-banner button')].find((b) => /Resolve/.test(b.textContent)))?.click()), false), 'conflict panel', 10000).catch(() => {})
      await sleep(800)
      await page.evaluate(`window.__r9eFit = ${r9eFit.toString()}`)
      const L = await page.evaluate(() => {
        const R = (e) => e?.getBoundingClientRect()
        const k = document.querySelector('.cf-all-k'), cur = document.querySelector('.cf-all .cf-cur'), inc = document.querySelector('.cf-all .cf-inc')
        const f = document.querySelector('.cf-hub .cf-file'); const bs = f ? [...f.querySelectorAll(':scope > .btn')] : []
        const tops = [...new Set(bs.map((b) => Math.round(R(b).top)))]
        const lh = k ? parseFloat(getComputedStyle(k).lineHeight) || 20 : 0
        const lone = f ? [...f.children].filter((e) => e.getClientRects().length && R(e).bottom <= R(f.querySelector('.cf-name')).top + 1).map((e) => e.className || e.tagName) : []
        const fit = (typeof window.__r9eFit === 'function' ? window.__r9eFit(document.querySelector('.cf-all')) : null)
        return { fit, lone, k: k && Math.round(R(k).height), lh, curTop: cur && Math.round(R(cur).top), incTop: inc && Math.round(R(inc).top), kBottom: k && Math.round(R(k).bottom), rows: tops.length, perRow: tops.map((t) => bs.filter((b) => Math.round(R(b).top) === t).length), widths: bs.map((b) => Math.round(R(b).width)) }
      })
      shot && (await page.screenshot({ path: path.join(OUT, `r9cb-conflicts-${tag}.png`) }))
      const bad = []
      const cfN = await page.evaluate(() => document.querySelectorAll('.cf-hub .cf-file:not(.cf-ok)').length)
      // round 9p, item 1: one conflicted file has no whole-merge row; its own row is still checked
      if (!L.k && cfN === 1) { if (L.lone.length) bad.push(`something sits alone above the file name (${L.lone})`); if (VW >= 380 && L.rows !== 1) bad.push(`a file's actions take ${L.rows} rows at ${VW}`); if (VW < 380 && !(L.rows === 2 && L.perRow.every((n) => n === 2))) bad.push(`a file's actions are not two rows of two at ${VW} (${L.perRow})`) }
      else if (!L.k) bad.push('no conflicts view')
      else {
        if (L.k > L.lh * 1.5) bad.push(`"Whole merge" wraps (${L.k} px)`)
        if (L.lone.length) bad.push(`something sits alone above the file name (${L.lone})`)
        // round 9e, item 1: at 320 they stand one above the other, and their words fit inside
        if (L.fit && L.fit.length) bad.push(`words wider than the button: ${L.fit.join('; ')}`)
        if (VW > 360 && L.curTop !== L.incTop) bad.push(`the Accept buttons are not side by side above 360 px (${L.curTop} / ${L.incTop})`)
        if (!(L.curTop > L.kBottom - 2)) bad.push('the Accept buttons are not under the title')
        if (VW >= 380 && L.rows !== 1) bad.push(`a file's actions take ${L.rows} rows at ${VW}`)
        if (VW < 380 && !(L.rows === 2 && L.perRow.every((n) => n === 2))) bad.push(`a file's actions are not two rows of two at ${VW} (${L.perRow})`)
      }
      if (bad.length) fail(`R9c-B4 ${tag}: ${bad.join('; ')}`); else ok(`R9c-B4 ${tag} ${JSON.stringify(L)}`)
    }
  }
  if (want('r9hbig')) {
    // 0.29.3, looked at once: a request with many comments (MANY_NOTES=350) and a diff that ends in "… (truncated)"
    const T = (...a) => { try { return execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' } }
    const tag = `${VW}x${VH}-${THEME}`
    await clickTab('MR / PR'); await quiet()
    await clickText('.review-row', 'price, brand and stock')
    await until(() => page.$('.mr-detail').then(Boolean), 'mr detail'); await quiet(500, 8000)
    const act = await page.evaluate(() => ({ n: document.querySelectorAll('.mr-detail .mrd-thread, .mr-detail .mrd-comment, .mr-detail .mrd-note').length, head: [...document.querySelectorAll('.mr-detail .section-head')].map((x) => x.textContent.trim()).join(' | ').slice(0, 200) }))
    console.log('R9H-BIG activity', JSON.stringify(act))
    await page.screenshot({ path: path.join(OUT, `r9h-big-activity-top-${tag}.png`) })
    await page.evaluate(() => { const b = document.querySelector('.mr-detail .sheet-body'); if (b) b.scrollTop = b.scrollHeight / 2 })
    await quiet()
    await page.screenshot({ path: path.join(OUT, `r9h-big-activity-mid-${tag}.png`) })
    await page.keyboard.press('Escape'); await quiet()
    // a one-line file of 9 MB, changed: its diff is cut by the worker and ends in "… (truncated)"
    writeFileSync(path.join(repo, 'big-line.txt'), 'x\n'); T('add', 'big-line.txt'); T('commit', '-q', '-m', 'big line base')
    writeFileSync(path.join(repo, 'big-line.txt'), 'y'.repeat(9 * 1024 * 1024))
    await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await quiet(500)
    await clickTab('Commit'); await quiet()
    await page.evaluate(() => document.querySelector('.item[data-path="big-line.txt"]')?.click()); await quiet(800, 15000)
    console.log('R9H-BIG truncated', JSON.stringify(await page.evaluate(() => (document.querySelector('.diff-pane, .sheet, .dv')?.innerText || '').match(/[^\n]*(truncat|too large|cut)[^\n]*/gi)?.slice(0, 3) || null)))
    await page.screenshot({ path: path.join(OUT, `r9h-big-truncated-${tag}.png`) })
  }
  if (want('r9hscale')) {
    // round 9h, item 7: one scale of icons, heights and radii on every tab, in a sheet and in a dialog
    const all = new Map()
    const look = async (where) => { for (const x of await page.evaluate(scanScale, SCALE)) if (!all.has(x)) all.set(x, where) }
    for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) {
      if (tab === 'Repo Overview') await page.evaluate(() => document.querySelector('.tab-repos')?.click()); else await clickTab(tab).catch(() => {})
      await quiet(); await look(tab)
      if (/^(Repo Overview|MR \/ PR|Graph)$/.test(tab)) await page.screenshot({ path: path.join(OUT, `r9h-7-${tab.replace(/\W+/g, '')}-${VW}x${VH}-${THEME}.png`) })
    }
    await clickTab('Graph'); await quiet()
    await page.evaluate(() => document.querySelector('#main .commit-row[data-hash]')?.click()); await quiet(); await look('commit sheet')
    await page.keyboard.press('Escape'); await quiet(150, 1500)
    const list = [...all].map(([k, w]) => `${w}: ${k}`)
    if (list.length) (checkFails.push(`R9h-7 ${VW}x${VH}: ${list.length} values off the scale: ${list.slice(0, 30).join('; ')}`), console.log('CHECK FAIL R9h-7', VW, list.join('\n  ')))
    else console.log(`CHECK ok R9h-7 ${VW}x${VH} icons, heights and radii on the one scale`)
  }
  if (want('r9hsel')) {
    // round 9h, item 2: every chosen segment, filter, tab, row, tree item and menu item shows its choice by weight 600 and an
    // edge of at least 3:1 against what it sits on, in both themes, and choosing it does not change its width
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const SEL = '.segmented > button.on, .segmented > button[aria-pressed="true"], .rv-filter button.on, .mrd-tab.on, .folder-tab.on, .rov-chip.on, .rov-nav-btn.on, .tm-chip.on, .side-item.on, .pal-item.on, .item.sel, .rov-tile.on, .choice.on, .co-option.on'
    const probe = () => page.evaluate((SEL) => {
      const rgb = (c) => { const k = c.match(/color\(srgb ([^)]+)\)/); if (k) { const v = k[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1] } const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] ?? 1] }
      const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
      const bgUnder = (el) => { let acc = null; for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { if (!acc) acc = c; else acc = acc.map((v, i) => (i < 3 ? v * acc[3] + c[i] * (1 - acc[3]) : 1)); if (acc[3] >= 1 || c[3] >= 1) { if (acc[3] < 1) acc = acc.map((v, i) => (i < 3 ? v * acc[3] + c[i] * (1 - acc[3]) : 1)); return acc } } } return acc || [255, 255, 255, 1] }
      const out = []
      for (const el of document.querySelectorAll(SEL)) {
        const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) continue
        const cs = getComputedStyle(el)
        const name = `${el.className.split(' ')[0]} "${el.textContent.trim().slice(0, 18)}"`
        const bad = []
        if (+cs.fontWeight < 600) bad.push(`weight ${cs.fontWeight}`)
        const sh = cs.boxShadow.match(/(rgba?|color)\([^)]+\)[^,]*inset|inset[^,]*(rgba?|color)\([^)]+\)/)
        const edge = sh ? rgb(sh[0]) : (parseFloat(cs.borderBottomWidth) >= 2 ? rgb(cs.borderBottomColor) : null)
        const under = bgUnder(el.parentElement || el)
        const fill = bgUnder(el)
        if (!edge) bad.push('no edge')
        else { const k = Math.min(ratio(edge, fill), ratio(edge, under)); if (k < 3) bad.push(`edge ${k.toFixed(2)}:1`) }
        // the width does not change with the choice
        const w1 = r.width; el.classList.remove('on', 'sel'); const ap = el.getAttribute('aria-pressed'); if (ap) el.setAttribute('aria-pressed', 'false')
        const w0 = el.getBoundingClientRect().width; el.classList.add(el.matches('.item') ? 'sel' : 'on'); if (ap) el.setAttribute('aria-pressed', ap)
        if (Math.abs(w1 - w0) > 0.5) bad.push(`width ${w0.toFixed(1)} → ${w1.toFixed(1)}`)
        if (bad.length) out.push(`${name}: ${bad.join(', ')}`)
        else out.push('ok ' + name)
      }
      return out
    }, SEL)
    const faults = []; let seen = 0
    // the theme is the host's (THEME=dark|light); CI runs both
    for (const theme of [THEME]) {
      for (const tab of ['Graph', 'Commit', 'MR / PR', 'Pipelines', 'Stash', 'Reflog', 'Settings']) {
        await clickTab(tab).catch(() => {}); await quiet()
        if (tab === 'Commit') await page.evaluate(() => document.querySelector('#changes .item, .changes-list .item')?.click()).catch(() => {})
        for (const x of await probe()) { seen++; if (!x.startsWith('ok ')) faults.push(`${theme} ${tab}: ${x}`) }
        if (/^(MR \/ PR|Commit|Pipelines)$/.test(tab)) await page.screenshot({ path: path.join(OUT, `r9h-2-${tab.replace(/\W+/g, '')}-${VW}x${VH}-${theme}.png`) })
      }
    }
    if (faults.length) fail(`R9h-2 ${VW}x${VH}: ${faults.length} of ${seen} choices do not show themselves: ${[...new Set(faults)].slice(0, 20).join('; ')}`)
    else ok(`R9h-2 ${VW}x${VH} ${THEME}: ${seen} choices, weight 600 and an edge of at least 3:1, width held`)
  }
  if (want('r9hkb')) {
    // round 9h, item 1: the everyday tasks by keyboard alone; after every key the focus is a real control on screen with a ring
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const T = (...a) => { try { return execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' } }
    const lost = []
    const trail = []
    let task = ''
    const where = () => page.evaluate(() => {
      const a = document.activeElement
      if (!a || a === document.body || a === document.documentElement) return { bad: 'on <body>' }
      const r = a.getBoundingClientRect()
      const name = (a.getAttribute('aria-label') || a.title || a.textContent || a.className || '').trim().replace(/\s+/g, ' ').slice(0, 60)
      if (r.width < 1 || r.height < 1) return { bad: 'not drawn', name }
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return { bad: 'off screen', name }
      const cs = getComputedStyle(a)
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || /\dpx/.test(cs.boxShadow) || a.matches('input, textarea, select')
      if (!ring) return { bad: 'no visible ring', name }
      return { name, tag: a.tagName }
    })
    const key = async (k, { shift } = {}) => {
      if (shift) await page.keyboard.down('Shift')
      await page.keyboard.press(k)
      if (shift) await page.keyboard.up('Shift')
      await sleep(120)
      // a redraw may hold the focus for a frame or two: judge where it lands (at most 1.5 s), not the frame in between
      let w = await where()
      for (let i = 0; w.bad === 'on <body>' && i < 15; i++) { await sleep(100); w = await where() }
      if (w.bad && process.env.KBDEBUG) console.log('KBSTATE', task, k, JSON.stringify(await page.evaluate(() => window.__kbState?.())))
      if (w.bad) lost.push(`${task}: after ${shift ? 'Shift+' : ''}${k} ${w.bad}${w.name ? ' (' + w.name + ')' : ''} [${trail.slice(-3).join(' > ')}]`)
      trail.push(w.name || w.bad)
      return w
    }
    // Tab (or Shift+Tab) until the focused control matches; every stop on the way is checked
    const tabTo = async (pred, label, max = 160) => {
      for (let i = 0; i < max; i++) {
        const hit = await page.evaluate(pred)
        if (hit) return true
        await key('Tab')
      }
      lost.push(`${task}: Tab never reached ${label} [${[...new Set(trail.slice(-40))].join(' > ').slice(0, 600)}]`)
      return false
    }
    const isBtn = (re) => new Function(`const a = document.activeElement; if (!a) return false; const n = (a.getAttribute('aria-label') || a.title || a.textContent || '').trim(); return ${re}.test(n)`)
    const settleK = async () => { await quiet(); const w = await where(); if (w.bad) lost.push(`${task}: after the action ${w.bad}${w.name ? ' (' + w.name + ')' : ''} [${trail.slice(-3).join(' > ')}]`) }
    const done = []
    const run = async (name, fn) => {
      task = name
      const before = lost.length
      try { await fn() } catch (e) { lost.push(`${name}: ${e.message.slice(0, 120)}`) }
      await page.keyboard.press('Escape'); await quiet(150, 1500); await page.keyboard.press('Escape'); await quiet(150, 1500)
      done.push(`${name}${lost.length > before ? ' ✗' : ''}`)
    }
    const goTab = async (id) => {
      // a person reaches the tab row with keys: one Tab first, so the focus keeper knows the focus was moved on purpose
      await key('Tab')
      await page.evaluate(() => document.querySelector('#tabs .tab')?.focus())
      for (let i = 0; i < 12; i++) {
        if (await page.evaluate((x) => document.activeElement?.dataset?.tab === x, id)) break
        await key('ArrowRight')
      }
      await key('Enter'); await quiet()
    }
    // 13. every tab by keyboard
    await run('reach every tab', async () => {
      const ids = await page.$$eval('#tabs .tab', (x) => x.map((e) => e.dataset.tab).filter(Boolean))
      for (const id of ids) {
        await goTab(id)
        if (!(await page.evaluate((x) => document.querySelector(`#tabs .tab[data-tab="${x}"]`)?.getAttribute('aria-selected') === 'true' || document.querySelector(`#tabs .tab[data-tab="${x}"]`)?.classList.contains('active'), id))) lost.push(`reach every tab: ${id} not opened`)
      }
    })
    // 1. stage one file and commit
    writeFileSync(path.join(repo, 'kb-one.txt'), 'one\n'); writeFileSync(path.join(repo, 'kb-two.txt'), 'two\n')
    await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await quiet(500)
    await run('stage one file and commit', async () => {
      await goTab('changes')
      await tabTo(() => !!document.activeElement?.closest?.('.item[data-path="kb-one.txt"]'), 'the kb-one.txt row')
      await tabTo(isBtn('/^Stage kb-one\\.txt$/'), 'Stage kb-one.txt', 12)
      await key('Enter'); await settleK()
      await page.screenshot({ path: path.join(OUT, `r9h-1-after-stage-${VW}x${VH}-${THEME}.png`) })
      if (!T('diff', '--cached', '--name-only').includes('kb-one.txt')) lost.push('stage one file and commit: kb-one.txt not staged')
      await tabTo(() => document.activeElement?.matches?.('textarea'), 'the message box')
      await page.keyboard.type('kb: one file')
      await key('Tab')
      await tabTo(isBtn('/^Commit/'), 'Commit', 200)
      await key('Enter'); await settleK()
      for (let i = 0; i < 25 && !/kb: one file/.test(T('log', '-1', '--format=%s')); i++) await sleep(200) // round 9p: Git may take a moment on a busy machine
      if (!/kb: one file/.test(T('log', '-1', '--format=%s'))) lost.push('stage one file and commit: no commit [' + trail.slice(-6).join(' > ') + ']')
    })
    // 2. commit all and push
    await run('commit all and push', async () => {
      await goTab('changes')
      await tabTo(() => document.activeElement?.matches?.('textarea'), 'the message box')
      await page.keyboard.type('kb: all')
      await key('Tab')
      await tabTo(isBtn('/^Commit/'), 'Commit', 200)
      await key('Enter'); await settleK()
      if (await page.$('.overlay .dialog')) { await tabTo(isBtn('/^Commit all$/'), 'Commit all', 20); await key('Enter'); await settleK() }
      for (let i = 0; i < 25 && !/kb: all/.test(T('log', '-1', '--format=%s')); i++) await sleep(200)
      if (!/kb: all/.test(T('log', '-1', '--format=%s'))) lost.push('commit all and push: no commit')
      await page.evaluate(() => document.querySelector('#toolbar button')?.focus())
      await tabTo(isBtn('/^Push/'), 'Push', 200)
      await key('Enter'); await settleK()
    })
    // 3. switch branch, 4. branch from an older commit
    await run('switch branch', async () => {
      await page.evaluate(() => (document.querySelector('#side .item[tabindex="0"]') || document.querySelector('#side .item'))?.focus())
      await key('ArrowDown'); await key('Enter'); await settleK()
    })
    await run('branch from an older commit', async () => {
      await goTab('history')
      await page.evaluate(() => document.querySelector('#main .commit-row[tabindex="0"]')?.focus())
      await key('ArrowDown'); await key('ArrowDown')
      await key('F10', { shift: true }); await quiet(150, 1500)
      for (let i = 0; i < 30 && !(await page.evaluate(isBtn('/branch/i'))); i++) await key('ArrowDown')
      await key('Escape')
    })
    await run('pull', async () => { await page.evaluate(() => document.querySelector('#toolbar button')?.focus()); await tabTo(isBtn('/^Pull/'), 'Pull', 200); await key('Enter'); await settleK() })
    writeFileSync(path.join(repo, 'kb-stash.txt'), 'stash\n'); T('add', 'kb-stash.txt')
    await run('stash and pop', async () => {
      await page.evaluate(() => document.querySelector('#toolbar button')?.focus()); await tabTo(isBtn('/^Stash/'), 'Stash', 200); await key('Enter'); await settleK()
      if (await page.$('.overlay .dialog')) { await tabTo(isBtn('/^Stash/'), 'Stash in the dialog', 200); await key('Enter'); await settleK() }
      await goTab('stash')
      await tabTo(() => !!document.activeElement?.closest?.('.item, .stash-row'), 'a stash row')
      await tabTo(isBtn('/^(Pop|Apply and remove)/'), 'Pop', 200); await key('Enter'); await settleK()
    })
    await run('set the Git name for this repository', async () => {
      await goTab('settings')
      await tabTo(isBtn('/^New profile/'), 'New profile')
      await key('Enter'); await settleK()
      await tabTo(() => document.activeElement?.matches?.('input') && /name/i.test((document.activeElement.getAttribute('aria-label') || '') + (document.activeElement.placeholder || '') + (document.activeElement.closest('label, .field')?.textContent || '')), 'the name box', 30)
    })
    await run('open another repository', async () => {
      await page.evaluate(() => document.querySelector('header button, header select')?.focus())
      await tabTo(isBtn('/repositor|acme-web/i'), 'the repository menu', 200); await key('Enter'); await settleK()
    })
    await run('find why a pipeline failed', async () => {
      await goTab('pipelines')
      await tabTo(() => !!document.activeElement?.closest?.('.pipe-row, .item'), 'a run row')
      await page.screenshot({ path: path.join(OUT, `r9h-1-row-focus-${VW}x${VH}-${THEME}.png`) })
      await key('Enter'); await settleK()
    })
    await run('review a file in an MR', async () => {
      await goTab('reviews')
      await tabTo(isBtn('/^Open !\\d+$/'), 'Open !42', 200)
      await key('Enter'); await settleK()
      await tabTo(isBtn('/^(Changes|Files)/'), 'the Changes tab of the MR', 200)
      await key('Enter'); await settleK()
      await tabTo(() => !!document.activeElement?.closest?.('.sheet .item, .sheet .cmp-file, .sheet [data-path]') || /^Open src\//.test(document.activeElement?.getAttribute('aria-label') || document.activeElement?.title || ''), 'a file of the MR', 200)
      await key('Enter'); await settleK()
    })
    // round 9p, item 15b: in the MR's file, a line takes a comment by keyboard: reach it, Enter, write, Comment
    await run('leave a comment on a line of an MR file', async () => {
      for (let i = 0; i < 4 && (await page.$('.overlay, .sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) }
      await goTab('reviews')
      await tabTo(isBtn('/^Open !42/'), 'Open !42', 200)
      await key('Enter'); await settleK()
      await tabTo(isBtn('/^(Changes|Files)/'), 'the Changes tab of the MR', 200)
      await key('Enter'); await settleK(); await sleep(1200)
      if (process.env.KBDEBUG) console.log('KBC', await page.evaluate(() => [document.querySelectorAll('.commentable').length, document.querySelectorAll('.commentable[tabindex="0"]').length, document.querySelector('.sheet:last-of-type .sheet-title')?.textContent].join(' | ')))
      await tabTo(() => !!document.activeElement?.classList?.contains('commentable'), 'a line of the MR file', 300)
      await key('ArrowDown'); await key('Enter'); await settleK()
      await until(() => page.$('.overlay .dialog textarea'), 'the comment box', 5000).catch(() => lost.push('leave a comment: Enter on a line opened no comment box'))
      await page.keyboard.type('Keyboard only: please keep the sort stable.', { delay: 5 })
      await tabTo(() => { const a = document.activeElement; return a?.tagName === 'BUTTON' && !!a.closest('.overlay') && /^Comment$/.test((a.getAttribute('aria-label') || a.textContent || '').trim()) }, 'Comment in the box', 20); await key('Enter'); await settleK(); await sleep(800)
      if (process.env.KBDEBUG) console.log('KBPOST', (globalThis.__reqLog || []).filter((x) => !x.startsWith('GET')).slice(-6).join(' ; '), await page.evaluate(() => [...document.querySelectorAll('.toast')].map((e) => e.textContent).join(' | ')))
      if (!(globalThis.__reqLog || []).some((x) => /^POST .*merge_requests\/\d+\/(discussions|notes)/.test(x))) lost.push('leave a comment on a line of an MR file: the server never got the comment')
      await page.keyboard.press('Escape'); await sleep(300); await page.keyboard.press('Escape'); await sleep(300)
    })
    await run('approve and merge an MR', async () => {
      await goTab('reviews')
      await tabTo(() => !!document.activeElement?.closest?.('.mr-row, .item, .review-row'), 'an MR row')
      await key('Enter'); await settleK()
      await tabTo(isBtn('/^Approve/'), 'Approve', 200); await key('Enter'); await settleK()
      await tabTo(isBtn('/^Merge/'), 'Merge', 200); await key('Enter'); await settleK()
      if (await page.$('.overlay .dialog')) { await tabTo(isBtn('/^Merge/'), 'Merge in the dialog', 30); await key('Enter'); await settleK() }
    })
    await run('server: approve and merge were sent', async () => {
      const log = globalThis.__reqLog || []
      if (!log.some((x) => /^POST .*merge_requests\/\d+\/approve$/.test(x))) lost.push('approve and merge an MR: the server never got an approve')
      if (!log.some((x) => /^PUT .*merge_requests\/\d+\/merge$/.test(x))) lost.push('approve and merge an MR: the server never got a merge')
    })
    const mrHome = T('rev-parse', '--abbrev-ref', 'HEAD')
    await run('create an MR', async () => {
      T('checkout', '-q', '-b', 'kb-mr'); writeFileSync(path.join(repo, 'kb-mr.txt'), 'mr\n'); T('add', 'kb-mr.txt'); T('commit', '-q', '-m', 'kb mr')
      await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await quiet(500)
      await goTab('history')
      await tabTo(isBtn('/^Commands/'), 'Commands', 80); await key('Enter'); await quiet(300)
      await page.keyboard.type('Merge request'); await quiet(300)
      await key('Enter'); await settleK()
      await page.waitForSelector('.mr-dialog', { timeout: 8000 }).catch(() => {})
      if (!(await page.$('.mr-dialog'))) { lost.push(`create an MR: the dialog did not open (${await page.evaluate(() => [document.querySelector('.overlay')?.className, document.querySelector('.pal-input')?.value, document.activeElement?.className, [...document.querySelectorAll('.toast')].map((x) => x.textContent).join(' / ')].join(' | '))})`); return }
      await tabTo(() => { const a = document.activeElement; return !!a?.closest?.('.mr-dialog') && /^(Create now|Set up)/.test((a.textContent || '').trim()) }, 'Create now', 60)
      await key('Enter'); await quiet(1500)
      if (!(globalThis.__reqLog || []).some((x) => /^POST .*\/merge_requests$/.test(x))) lost.push('create an MR: the server never got the new request')
    })
    T('checkout', '-q', mrHome)
    await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await quiet(500)
    await run('resolve a conflict and finish the merge', async () => {
      const home = T('rev-parse', '--abbrev-ref', 'HEAD')
      writeFileSync(path.join(repo, 'kb-c.txt'), 'base\n'); T('add', 'kb-c.txt'); T('commit', '-q', '-m', 'kb c base')
      T('checkout', '-q', '-b', 'kb-c'); writeFileSync(path.join(repo, 'kb-c.txt'), 'theirs\n'); T('commit', '-q', '-am', 'kb c theirs')
      T('checkout', '-q', home); writeFileSync(path.join(repo, 'kb-c.txt'), 'ours\n'); T('commit', '-q', '-am', 'kb c ours'); T('merge', 'kb-c')
      await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await quiet(500)
      await goTab('changes')
      await tabTo(() => !!document.activeElement?.closest?.('.item[data-path="kb-c.txt"]'), 'the conflicted row')
      await tabTo(isBtn('/^Resolve kb-c/'), 'Resolve kb-c.txt', 12)
      await key('Enter'); await settleK()
      await tabTo(isBtn('/(Accept|Take|Use|Keep).*(incoming|current|theirs|ours|both)|incoming|current/i'), 'a way to take one side', 120)
      await key('Enter'); await settleK()
      if (await page.$('.overlay .dialog')) { await key('Enter'); await settleK() }
      await tabTo(() => { const a = document.activeElement; return !!a && !a.closest('#tabs, nav, header') && a.tagName === 'BUTTON' && /^(Commit merge|Commit|Continue)/.test((a.getAttribute('aria-label') || a.textContent || '').trim()) }, 'Commit the merge', 200)
      if (process.env.KBDEBUG) await page.evaluate(() => { window.__tl = []; const t0 = performance.now(); const tick = () => { const a = document.activeElement; window.__tl.push(Math.round(performance.now() - t0) + ':' + (a === document.body ? 'BODY' : (a.className || a.tagName) + '/' + (a.textContent || '').trim().slice(0, 14) + (a.disabled ? '(dis)' : ''))); if (performance.now() - t0 < 1500) setTimeout(tick, 25) }; tick() })
      await key('Enter'); await settleK()
      if (process.env.KBDEBUG) console.log('KBTL', (await page.evaluate(() => window.__tl)).join(' '))
      if (await page.$('.overlay .dialog')) { await tabTo(isBtn('/^(Commit|Continue)/'), 'Commit in the dialog', 30); await key('Enter'); await settleK() }
      // a slow machine: the commit may still be running when the keys are done; up to 8 s for it to end
      for (let i = 0; i < 16 && T('rev-parse', '-q', '--verify', 'MERGE_HEAD'); i++) await sleep(500)
      if (T('rev-parse', '-q', '--verify', 'MERGE_HEAD')) lost.push(`resolve a conflict and finish the merge: the merge is still under way (${T('status', '--short').replace(/\n/g, ' ')}) [${trail.slice(-14).join(' > ')}]`)
    })
    console.log('R9h-kb tasks:', done.join(' | '))
    const uniq = [...new Set(lost)]
    if (uniq.length) fail(`R9h-1 ${VW}x${VH}: ${uniq.length} keyboard faults: ${uniq.slice(0, 25).join('; ')}`)
    else ok(`R9h-1 ${VW}x${VH} ${done.length} tasks by keyboard, the focus always on a control on screen with a ring`)
  }
  if (want('r9f')) {
    // round 9f: Resolve with AI in the banner for every operation; one list of runs on the Pipelines tab; the short
    // list on one line; the failed job named once; the Commit tab's button while an operation is under way
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const tag = `${VW}x${VH}`
    const T = (...a) => { try { return execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' } }
    const refresh = async () => { await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await sleep(1500) }
    const shotF = (n) => page.screenshot({ path: path.join(OUT, `r9f-${n}-${tag}.png`) })
    await page.evaluate(`window.__r9eFit = ${r9eFit.toString()}`)
    // ---- 1 and 5: each operation with a conflict left, then with none
    const home = { branch: T('rev-parse', '--abbrev-ref', 'HEAD'), sha: T('rev-parse', 'HEAD') }
    const real = handlers['ai.resolve']
    let asked = 0
    handlers['ai.resolve'] = async () => (asked++, { agent: 'Claude Code' })
    for (const op of ['merge', 'rebase', 'cherry-pick', 'revert']) {
      T('checkout', '-q', '-f', home.branch); T('reset', '-q', '--hard', home.sha)
      writeFileSync(path.join(repo, 'r9f.txt'), 'line\n'); T('add', 'r9f.txt'); T('commit', '-q', '-m', 'r9f base')
      const base = T('rev-parse', 'HEAD')
      T('checkout', '-q', '-b', 'r9f-b'); writeFileSync(path.join(repo, 'r9f.txt'), 'theirs\n'); T('commit', '-q', '-am', 'r9f theirs')
      T('checkout', '-q', home.branch); writeFileSync(path.join(repo, 'r9f.txt'), 'ours\n'); T('commit', '-q', '-am', 'r9f ours')
      if (op === 'merge') T('merge', 'r9f-b')
      if (op === 'rebase') T('rebase', 'r9f-b')
      if (op === 'cherry-pick') T('cherry-pick', 'r9f-b')
      if (op === 'revert') { const ours = T('rev-parse', 'HEAD'); writeFileSync(path.join(repo, 'r9f.txt'), 'ours again\n'); T('commit', '-q', '-am', 'r9f again'); T('revert', '--no-edit', ours) }
      await clickTab('Graph'); await refresh()
      await until(() => page.$('.op-banner'), 'banner', 8000).catch(() => {})
      // round 9g, item 6: both side chips say which is which in words, for a screen reader and on screen
      const S6 = await page.evaluate(() => [...document.querySelectorAll('.op-banner .side-chip')].map((c) => ({ aria: c.getAttribute('aria-label') || '', title: c.title, word: !!c.querySelector('.side-k')?.getClientRects().length })))
      if (S6.length !== 2 || !S6.every((c) => /^(Incoming|Current): ./.test(c.aria) && /^(Incoming|Current): ./.test(c.title) && c.word)) fail(`R9g-6 ${tag} ${op}: the side chips ${JSON.stringify(S6)}`)
      else ok(`R9g-6 ${tag} ${op} chips say ${S6.map((c) => c.aria.split(':')[0]).join(' and ')}`)
      const B = await page.evaluate(() => { const b = document.querySelector('.op-banner'); if (!b) return null; const ai = b.querySelector('.op-ai'); const btns = [...b.querySelectorAll('.op-actions button')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()); return { ai: !!ai?.getClientRects().length, title: ai?.title || '', btns, wide: b.scrollWidth > b.clientWidth + 1, fit: window.__r9eFit(b) } })
      const bad = []
      if (!B) bad.push('no banner')
      else {
        if (!B.ai) bad.push(`no Resolve with AI (${B.btns.join(', ')})`)
        else if (B.btns[1] !== 'Resolve with AI') bad.push(`Resolve with AI is not second: ${B.btns.join(', ')}`)
        if (!/terminal/i.test(B.title)) bad.push(`its title does not say what it does: "${B.title}"`)
        if (B.wide || B.fit.length) bad.push(`the banner does not fit: ${B.fit.join('; ') || 'wider than its box'}`)
        const n0 = asked
        await page.evaluate(() => document.querySelector('.op-banner .op-ai')?.click()); await sleep(900)
        if (asked !== n0 + 1) bad.push('a press did not send ai.resolve')
        const toastT = await page.evaluate(() => document.querySelector('#toasts')?.textContent || '')
        const want = op === 'merge' ? 'Commit merge' : 'Continue'
        if (!toastT.includes(`press ${want}`)) bad.push(`the toast names "${toastT.slice(0, 90)}", want "press ${want}"`)
      }
      await shotF(`banner-${op}`)
      // 5: the Commit tab's big button waits while the operation is under way
      await clickTab('Commit'); await sleep(900)
      const C = await page.evaluate(() => { const b = document.querySelector('.commit-box .split > .btn.primary, .split > .btn.primary'); return b && { text: b.textContent.trim(), dis: b.disabled, title: b.title } })
      if (!C || C.text !== 'Commit' || !C.dis || !/Resolve the conflicts first/.test(C.title)) bad.push(`Commit tab with conflicts left: ${JSON.stringify(C)}`)
      await shotF(`commit-${op}-conflicts`)
      // no conflict left: one clear next step
      writeFileSync(path.join(repo, 'r9f.txt'), 'both\n'); T('add', 'r9f.txt'); await refresh()
      const C2 = await page.evaluate(() => { const b = document.querySelector('.split > .btn.primary'); const ban = [...document.querySelectorAll('.op-banner .op-actions button')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()); return b && { text: b.textContent.trim(), dis: b.disabled, title: b.title, ban } })
      const next = op === 'merge' ? 'Commit merge' : 'Continue'
      // round 9g, item 2: the hint names the same step as the button
      const hint = await page.evaluate(() => document.querySelector('.op-banner .op-hint')?.textContent.trim() || '')
      const wantHint = op === 'merge' ? 'No conflicts left. Commit the merge to finish.' : 'No conflicts left. Continue to finish.'
      if (hint !== wantHint) fail(`R9g-2 ${tag} ${op}: the banner says "${hint}", want "${wantHint}"`); else ok(`R9g-2 ${tag} ${op}: "${hint}"`)
      if (!C2 || C2.text !== 'Commit' || !C2.dis || !C2.title.includes(next) || C2.ban[0] !== next) bad.push(`no conflict left: ${JSON.stringify(C2)}`)
      else console.log(`R9f-5 ${tag} ${op} resolved: banner ${C2.ban.join(' · ')}; Commit says "${C2.title}"`)
      await shotF(`commit-${op}-resolved`)
      for (const a of [['merge', '--abort'], ['rebase', '--abort'], ['cherry-pick', '--abort'], ['revert', '--abort']]) T(...a)
      T('checkout', '-q', '-f', home.branch); T('reset', '-q', '--hard', home.sha); T('branch', '-D', 'r9f-b')
      try { rmSync(path.join(repo, 'r9f.txt'), { force: true }) } catch {}
      if (bad.length) fail(`R9f-1/5 ${tag} ${op}: ${bad.join(' | ')}`); else ok(`R9f-1/5 ${tag} ${op}: Resolve with AI second, sends ai.resolve, toast names ${next}; Commit waits`)
    }
    handlers['ai.resolve'] = real
    await refresh()
    // ---- 2 and 4: the Pipelines tab keeps one list
    const listed = () => page.evaluate(() => { const names = [...document.querySelectorAll('.pipe-row')].filter((r) => r.getClientRects().length).map((r) => (r.querySelector('b')?.textContent || '').trim()); const twice = names.filter((n, i) => n && names.indexOf(n) !== i); const sh = document.querySelector('.sheet:last-of-type'); return { twice: [...new Set(twice)], crumbs: sh ? [...sh.querySelectorAll('.crumb')].map((c) => c.textContent.trim()) : [], title: sh?.querySelector('.sheet-title')?.textContent.trim() || '' } })
    await clickTab('Pipelines'); await until(() => page.$$eval('.pipe-row', (r) => r.length >= 3), 'pipelines', 8000).catch(() => {})
    const b2 = []
    // a run from the tab's list, opened by the keyboard (focus comes back to its row)
    await page.evaluate(() => [...document.querySelectorAll('.pipe-row')].find((r) => r.classList.contains('pr-failed'))?.focus()); await page.keyboard.press('Enter')
    await until(() => page.$('.sheet .pd-bar'), 'run', 8000).catch(() => {}); await sleep(600)
    let L2 = await listed()
    // round 9g, item 1: the number once: in the title, not again in the bar
    const facts1 = await page.evaluate(() => document.querySelector('.sheet .pd-facts')?.textContent || '')
    if (/#\d+/.test(facts1)) fail(`R9g-1 ${tag}: the run's bar repeats its number: "${facts1.trim().slice(0, 60)}"`); else ok(`R9g-1 ${tag} the run's bar: "${facts1.trim().slice(0, 50)}"`)
    if (L2.twice.length) b2.push(`after opening a run, listed twice: ${L2.twice.join(', ')}`)
    if (L2.crumbs.includes('Pipelines')) b2.push('the run has a "Pipelines ›" link')
    if (!/^Pipeline #\d+/.test(L2.title)) b2.push(`the sheet is titled "${L2.title}"`)
    // 4: the failed job named once in its pane
    const F4 = await page.evaluate(() => { const a = document.querySelector('.sheet .pipe-failed'); if (!a) return null; const s = a.querySelector('.btn.primary'); const jobs = [...document.querySelectorAll('.sheet .pipe-job-name')].map((j) => j.firstChild?.textContent.trim()); return { text: a.textContent, title: s?.title || '', aria: s?.getAttribute('aria-label') || '', jobs } })
    if (!F4) fail(`R9f-4 ${tag}: no failed alert`)
    else { const named = F4.jobs.filter((j) => j && F4.text.includes(j)); if (named.length || !F4.title.includes('unit tests') || !F4.aria.includes('unit tests')) fail(`R9f-4 ${tag}: alert names ${named.join(', ') || 'none'}; title "${F4.title}"`); else ok(`R9f-4 ${tag} the job named once; the button says "${F4.title}"`) }
    await shotF('pipeline-run')
    // a job's log: the link goes back to the run
    await page.evaluate(() => document.querySelector('.sheet .pipe-job-name')?.closest('button, [role=button], .pipe-job')?.click()); await sleep(1500)
    L2 = await listed()
    // round 9i, item 3 (replaces 9g item 1): a log has one head from both doors, in the body: the way back to the run
    // ("Pipeline #318 ›"), the job's state and its name once; from the tab no "Pipelines ›" link
    const log1 = await page.evaluate(() => { const sh = document.querySelector('.sheet:last-of-type'); const bar = sh?.querySelector('.pipe-jobhead'); const way = sh?.querySelector('.sheet-title'); const job = bar?.querySelector('.pj-job')?.textContent.trim() || ''; const crumbs = [...(way?.querySelectorAll('.crumb') || [])].map((c) => c.textContent.trim()); const txt = bar?.textContent || ''; return { crumbs, job, times: job ? txt.split(job).length - 1 : 0, title: sh?.querySelector('.sheet-title')?.textContent.trim() || '' } })
    if (!log1.crumbs.length || !/^Pipeline #\d+/.test(log1.crumbs.at(-1)) || log1.crumbs.includes('Pipelines') || !log1.job || log1.times !== 1) fail(`R9g-1 ${tag}: the log's head: way back ${log1.crumbs.join(' › ') || 'none'}, job "${log1.job}" ${log1.times}x`)
    else ok(`R9g-1 ${tag} the log's head: ${log1.crumbs.join(' › ')} › ${log1.job}, the job once`)
    if (L2.twice.length) b2.push(`after a log, listed twice: ${L2.twice.join(', ')}`)
    await shotF('pipeline-log')
    await page.keyboard.press('Escape'); await sleep(600)
    if (await page.$('.sheet .pd-bar, .sheet .pipe-crumbs')) { await page.keyboard.press('Escape'); await sleep(600) }
    const back = await page.evaluate(() => !!document.activeElement?.closest?.('.pipe-row'))
    if (!back) b2.push('focus did not come back to the row')
    // the CI chip pressed over the tab: straight to its run
    await page.evaluate(() => document.querySelector('#branchLine .ci, header .ci')?.click()); await sleep(2500)
    L2 = await listed()
    const chipSheet = await page.evaluate(() => { const sh = document.querySelector('.sheet:last-of-type'); return sh ? { list: !!sh.querySelector('.pipe-list'), run: !!sh.querySelector('.pd-bar') } : null })
    if (chipSheet && (chipSheet.list || !chipSheet.run)) b2.push(`the chip opened ${chipSheet.list ? 'a second list' : 'no run'}`)
    // round 9g, item 4: the chip's state is the state of the run it opened, at every width
    const st4 = await page.evaluate(() => ({ chip: [...(document.querySelector('#branchLine .ci, header .ci')?.classList || [])].find((c) => /^ci-/.test(c)), run: [...(document.querySelector('.sheet:last-of-type .pd-facts .pipe-state')?.classList || [])].find((c) => /^ci-/.test(c)), title: document.querySelector('.sheet:last-of-type .sheet-title')?.textContent.trim() }))
    if (!st4.chip || st4.chip !== st4.run) fail(`R9g-4 ${tag}: the chip shows ${st4.chip}, the sheet it opened (${st4.title}) is ${st4.run}`); else ok(`R9g-4 ${tag} the chip and its run are both ${st4.chip} (${st4.title})`)
    const chipRun = await page.evaluate(() => { const sh = document.querySelector('.sheet:last-of-type .pd-facts'); const head = document.querySelector('#branchLine .ci, header .ci')?.title || ''; const m = head.match(/for ([0-9a-f]{7})/); return { facts: sh?.textContent || '', sha: m?.[1] || '' } })
    if (chipRun.sha && !chipRun.facts.includes(chipRun.sha)) b2.push(`the chip for ${chipRun.sha} opened another commit's run (${chipRun.facts.slice(0, 40)})`)
    if (L2.twice.length) b2.push(`after the chip, listed twice: ${L2.twice.join(', ')}`)
    await shotF('pipeline-chip')
    await page.keyboard.press('Escape'); await sleep(600)
    if (b2.length) fail(`R9f-2 ${tag}: ${b2.join(' | ')}`); else ok(`R9f-2 ${tag} one list of runs: the run titled by itself, no Pipelines link, the chip to its run, focus back`)
    // ---- 3: the short list from elsewhere, one line per row
    await clickTab('Graph'); await sleep(600)
    await page.evaluate(() => document.querySelector('#branchLine .ci, header .ci')?.click()); await until(() => page.$('.sheet .pipe-list .pipe-row'), 'short list', 8000).catch(() => {}); await sleep(800)
    const R3 = await page.evaluate(() => [...document.querySelectorAll('.sheet .pipe-list .pipe-row')].map((r) => { const R = (e) => e.getBoundingClientRect(); const kids = [...r.children].filter((k) => k.getClientRects().length); const tops = kids.map((k) => R(k).top + R(k).height / 2); const spread = Math.max(...tops) - Math.min(...tops); const time = r.querySelector(':scope > .mono'); const lh = time ? parseFloat(getComputedStyle(time).lineHeight) || 16 : 16; return { spread: Math.round(spread), timeH: time ? Math.round(R(time).height) : 0, lh: Math.round(lh), right: kids.at(-1) ? Math.round(r.getBoundingClientRect().right - R(kids.at(-1)).right) : 99 } }))
    // round 9g, item 3: a merge request's run says !142, the age is whole, the branch takes the …
    const R3b = await page.evaluate(() => { const rows = [...document.querySelectorAll('.sheet .pipe-list .pipe-row')]; const txt = rows.map((r) => r.textContent).join(' | '); const when = rows.map((r) => r.querySelector('.pipe-when')).filter(Boolean); return { refs: /refs\/merge-requests/.test(txt), mr: /!\d+/.test(txt), age: when.length === rows.length && when.every((w) => w.scrollWidth <= w.clientWidth + 1 && /ago|now/.test(w.textContent)), cut: rows.flatMap((r) => [...r.querySelectorAll('.pipe-meta > *')]).filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis' && !e.querySelector('.ellipsis')).length } })
    if (R3b.refs || !R3b.mr || !R3b.age || R3b.cut) fail(`R9g-3 ${tag}: short list ${JSON.stringify(R3b)}`); else ok(`R9g-3 ${tag} short list: !142, the age whole, nothing cut without …`)
    const bad3 = R3.filter((x) => x.spread > 6 || x.timeH > x.lh * 1.5 || x.right > 20)
    if (!R3.length) fail(`R9f-3 ${tag}: no short list`)
    else if (bad3.length) fail(`R9f-3 ${tag}: rows not on one line: ${JSON.stringify(bad3.slice(0, 3))}`)
    else ok(`R9f-3 ${tag} ${R3.length} rows, each on one line, the chevron at the right`)
    await shotF('pipeline-short')
    await page.keyboard.press('Escape'); await sleep(500)
  }
  if (want('alldialogs')) {
    // round 9c, rule A: every dialog, chooser, palette and popover the app can show, reached the way a person reaches
    // them (every palette command, every item of every menu and every button of every view), each checked by the
    // same eight rules (tests/ui-r9c.mjs) and photographed. Items that act at once (no dialog) are left alone when
    // they would change the repository without asking; everything else is pressed.
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const touch = VW <= 820
    const tag = `${VW}x${VH}`
    const cancelWords = await page.evaluate(() => [window.__t?.('Cancel'), window.__t?.('Close')].filter(Boolean)).catch(() => [])
    const CANCEL = cancelWords.length ? cancelWords : ['Cancel', 'Close', 'Don’t change', "Don't change", 'Bring changes along', 'Go back']
    // acts at once and changes the repository or a server, with no dialog by design: not pressed
    const SKIP = /^(Fetch|Pull|Push( tag| \{|$)|Stage|Unstage|Refresh|Copy|Cherry-pick|Revert without|Cherry-pick without|Pop$|Apply$|Apply and|Approve$|Approve \{|Merge now|Retry|Load more|Stop|Wrap|Unified|Split|Previous|Next|Back|Select|Clear|Swap|Show (only|all|the|with|base|more)|Hide|Mark (good|bad|as resolved|resolved)|Lock|Unlock|Accept|Use this|Keep|Save|Generate|Regenerate|Start review|Review again|Write with AI|Explain|Open( in| link| file|$)|View here|Switch Orca|Set global|Use for|Assign to me|Add me|Check again|Try again|Undo$|Prune$|Fetch & prune|Garbage collect|Update all|Clean untracked|Abort$|Continue$|Skip$|Commit|Amend|Empty commit|Stage all|Unstage all|Rescan|Search again|Show in the menu|Hide from the menu|English|ไทย|Español|日本語|한국어|中文)/
    const seen = new Map() // title -> where
    const menusSeen = new Set()
    let shotN = 0
    const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
    const overlayInfo = () => page.evaluate(() => {
      const ov = [...document.querySelectorAll('.overlay')].at(-1); if (!ov) return null
      const box = ov.querySelector('.palette, [role=dialog], .dialog') || ov.firstElementChild
      const title = (box?.getAttribute('aria-label') || box?.querySelector('h3, h2, .ai-title, .sheet-title')?.textContent || box?.querySelector('input')?.placeholder || '').replace(/\s+/g, ' ').trim()
      return { title: title || '(untitled)', palette: !!ov.querySelector('.palette') }
    })
    const settle = async (n = 3) => { for (let i = 0; i < n; i++) { if (!(await page.$('.overlay, .menu'))) break; await page.keyboard.press('Escape'); await sleep(250) } if (await page.$('.overlay, .menu')) { await page.evaluate((words) => { const ov = [...document.querySelectorAll('.overlay')].at(-1); const b = ov && [...ov.querySelectorAll('button')].reverse().find((x) => words.includes(x.textContent.trim()) || x.getAttribute('aria-label') === 'Close'); b ? b.click() : document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) }, CANCEL); await sleep(300) } if (await page.$('.overlay')) console.log('CRAWL note: left open', await page.evaluate(() => document.querySelector('.overlay').innerText.slice(0, 60))) }
    const closeSheets = async () => { for (let i = 0; i < 3 && (await page.$('.sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
    // a native dialog would stop the page: dismissed and counted as a fault
    page.on('dialog', (d) => { fail(`R9c-native ${tag}: a browser dialog opened: ${d.message().slice(0, 80)}`); d.dismiss().catch(() => {}) })
    // no single check may hold the run: 90 s, then a fault and on
    let dlgNo = 0
    const check = (kind, title, where) => {
      let timer
      const late = new Promise((r) => (timer = setTimeout(() => (fail(`R9c-${kind} ${tag} · ${title} (${where}): the check did not finish in 5 minutes`), r('')), 300000)))
      return Promise.race([check0(kind, title, where), late]).finally(() => clearTimeout(timer))
    }
    const check0 = async (kind, title, where) => {
      // measured at rest: a dialog opens with a short scale animation
      await page.evaluate(async () => { for (let i = 0; i < 20; i++) { const run = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity); if (!run.length) break; await Promise.race([Promise.all(run.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 300))]) } })
      dlgNo = (dlgNo || 0) + 1; await page.screenshot({ path: path.join(OUT, `dlg-${String(dlgNo).padStart(3, '0')}-${kind}-${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}.png`) }) // round 9j: one picture per dialog and menu
      const bad = await page.evaluate(r9cDialog, { touch, cancelWords: CANCEL })
      // 3: the ring on every Tab stop (up to 24)
      if (kind === 'dialog') {
        const cut = new Set()
        for (let i = 0; i < 24; i++) { await page.keyboard.press('Tab'); const c = await page.evaluate(r9cRing); if (c) cut.add(c) }
        if (cut.size) bad.push(`3 focus ring cut: ${[...cut].slice(0, 4).join('; ')}`)
      }
      shotN++
      const file = `${String(shotN).padStart(3, '0')}-${kind}-${slug(title)}.png`
      await page.screenshot({ path: path.join(OUT, file) })
      if (bad.length) fail(`R9c-${kind} ${tag} · ${title} (${where}): ${bad.join(' | ')}`); else console.log('CHECK ok R9c', kind, tag, title)
      return file
    }
    // one item of a menu (by its words), then what it opens: a dialog, a submenu, or nothing
    const pressItem = async (open, words, where, depth) => {
      await settle(); await closeSheets()
      if (!(await open().then(() => true, (e) => (console.log('CRAWL note', where, words, e.message), false)))) return
      const got = await until(() => page.evaluate((w) => { const b = [...document.querySelectorAll('.menu button, .menu [role=menuitem], .palette .pal-item')].filter((x) => x.getClientRects().length).find((x) => x.textContent.replace(/\s+/g, ' ').trim() === w); if (!b) return false; b.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); b.click(); return true }, words), words, 4000).then(() => true, () => false)
      if (!got) return
      // a dialog may first read what it shows (New merge request): up to 3 s, unless a submenu opened
      await sleep(400)
      await until(() => page.evaluate((n0) => !!document.querySelector('.overlay') || [...document.querySelectorAll('.menu')].filter((m) => m.getClientRects().length).length > n0, depth + 1), 'dialog', 3000).catch(() => {})
      await sleep(300)
      const ov = await overlayInfo()
      dots(where, words, ov)
      if (ov && !ov.palette) {
        if (!seen.has(ov.title)) { seen.set(ov.title, `${where} › ${words}`); console.log('DIALOG', ov.title, '<-', where, '›', words); await check('dialog', ov.title, `${where} › ${words}`) }
        // a dialog that opens a chooser of its own (a combo, a select) stays as it is: Escape closes it
        await settle()
        return
      }
      // a submenu ("More", "Copy"): its items too
      const sub = await page.evaluate(() => { const ms = [...document.querySelectorAll('.menu')].filter((m) => m.getClientRects().length); return ms.length > 1 ? [...ms.at(-1).querySelectorAll('button, [role=menuitem]')].filter((b) => !b.disabled && b.getClientRects().length).map((b) => b.textContent.replace(/\s+/g, ' ').trim()) : null })
      if (sub && depth < 2) {
        const key = `${where} › ${words}`
        if (!menusSeen.has(key)) { menusSeen.add(key); await check('menu', key, key) }
        for (const w of sub) if (!SKIP.test(w)) await pressItem(async () => { await open(); await page.evaluate((w0) => { const b = [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].find((x) => x.textContent.replace(/\s+/g, ' ').trim() === w0); b?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); b?.click() }, words); await sleep(400) }, w, key, depth + 1)
      }
      await settle(); await closeSheets()
    }
    const crawlMenu = async (where, before, open) => {
      await settle(); await closeSheets(); await restore()
      if (before) await before().catch((e) => console.log('CRAWL note', where, e.message))
      const go = async () => { await open(); await sleep(400) }
      // the list redraws after a refresh: a press on a row being replaced opens nothing, so up to three tries
      for (let k = 0; k < 3; k++) { await go().catch((e) => k === 2 && console.log('CRAWL note', where, e.message)); if (await page.$('.menu, .palette')) break; await sleep(800); if (before) await before().catch(() => {}) }
      const items = await page.evaluate(() => [...document.querySelectorAll('.menu button, .menu [role=menuitem], .palette .pal-item')].filter((b) => !b.disabled && !b.matches('[aria-disabled=true]') && b.getClientRects().length).map((b) => b.textContent.replace(/\s+/g, ' ').trim()))
      if (!items.length) { console.log('CRAWL note', where, 'no menu'); return }
      if (!menusSeen.has(where)) { menusSeen.add(where); await check(where === 'palette' ? 'palette' : 'menu', where, where) }
      for (const w of [...new Set(items)]) {
        if (SKIP.test(w)) continue
        await pressItem(async () => { if (before) await before().catch(() => {}); await go() }, w, where, 0)
      }
    }
    const ctx = (sel, text) => page.evaluate((sel, text) => { const e = [...document.querySelectorAll(sel)].find((x) => !text || x.textContent.includes(text)); if (!e) throw new Error('no ' + sel + ' ' + text); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + Math.min(60, r.width / 2), clientY: r.top + r.height / 2 })) }, sel, text)
    const press = (sel, re) => page.evaluate((sel, re) => { const b = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && (!re || new RegExp(re).test((x.getAttribute('aria-label') || x.title || x.textContent).trim()))); if (!b) throw new Error('no ' + sel + ' ' + re); b.click() }, sel, re)
    const tabGo = (name) => async () => { if (name === 'MR page') { if (await page.$('.menu')) { await page.keyboard.press('Escape'); await sleep(300) } await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 10000).catch(() => {}); await clickText('.review-row', 'price, brand and stock').catch(() => {}); await until(() => page.$('.mr-detail .mrd-thread'), 'mr page', 8000).catch(() => {}); await sleep(800); return } await clickTab(name); await sleep(700); if (name === 'Graph') await until(() => page.$('.commit-row[data-hash]'), 'graph rows', 8000).catch(() => {}); if (name === 'Commit') await until(() => page.$('#main [data-path]'), 'changed files', 8000).catch(() => {}) }
    const sideOpen = async () => { if (touch) await page.evaluate(() => document.querySelector('#sideToggle, .side-toggle, header [aria-label="Branches"]')?.click()); await sleep(300) }
    const openSide = async (n) => { await page.evaluate((n) => { const hd = document.querySelectorAll('#side .side-head')[n]; if (hd && !(hd.nextElementSibling && !hd.nextElementSibling.matches('.side-head'))) hd.click() }, n); await sleep(400) }
    const palette = async () => { await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus()); await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control'); await until(() => page.$('.palette'), 'palette', 4000) }
    // a stash, so the Stash tab has a row and its menu
    try { writeFileSync(path.join(repo, 'stash-me.txt'), 'kept aside\n'); execFileSync('git', ['-C', repo, 'stash', 'push', '-u', '-q', '-m', 'wip: price slider', '--', 'stash-me.txt']) } catch {}
    // Some items act at once (switch to a branch, apply a stash). Before each source the temp repository is put back:
    // its branch, its commit, no merge or rebase under way, and one changed file so the Commit tab has a row.
    const git = (...a) => { try { return execFileSync('git', ['-C', repo, ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' } }
    const home = { branch: git('rev-parse', '--abbrev-ref', 'HEAD'), sha: git('rev-parse', 'HEAD') }
    const restore = async () => {
      for (const op of [['merge', '--abort'], ['rebase', '--abort'], ['cherry-pick', '--abort'], ['revert', '--abort'], ['bisect', 'reset']]) git(...op)
      git('checkout', '-q', '-f', home.branch); git('reset', '-q', '--hard', home.sha)
      try { writeFileSync(path.join(repo, 'notes-r9c.md'), '# fake notes\n') } catch {}
      await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await sleep(1200)
    }
    const SOURCES = [
      ['palette', tabGo('Graph'), palette],
      ['commit row (HEAD)', tabGo('Graph'), () => ctx('.commit-row[data-hash]', '')],
      ['commit row (merge)', tabGo('Graph'), () => ctx('.commit-row[data-hash]', 'Merge branch')],
      ['commit row (older)', tabGo('Graph'), () => page.evaluate(() => { const rows = [...document.querySelectorAll('.commit-row[data-hash]')]; const e = rows[Math.min(4, rows.length - 1)]; const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + r.height / 2 })) })],
      ['branch chip', null, () => press('#branchLine .branch-chip')],
      ['pull menu', null, () => press('#toolbar button[data-op="pull"]')],
      ['push menu', null, () => press('#toolbar button[data-op="push"]')],
      ['repository menu', null, () => press('#repoBtn')],
      ['branches: current', async () => { await tabGo('Graph')(); await sideOpen() }, () => ctx('#side .item, .view .item', 'feature/search-filters')],
      ['branches: other local', async () => { await tabGo('Graph')(); await sideOpen() }, () => ctx('#side .item, .view .item', 'fix/cart-rounding')],
      ['branches: remote', async () => { await tabGo('Graph')(); await sideOpen(); await openSide(1) }, () => ctx('#side .item', 'origin/')],
      ['branches: tag', async () => { await tabGo('Graph')(); await sideOpen(); await openSide(2) }, () => page.evaluate(() => { const hd = document.querySelectorAll('#side .side-head')[2]; const e = hd?.nextElementSibling?.querySelector('.item'); if (!e) throw new Error('no tag row'); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + r.height / 2 })) })],
      ['commit tab: file', tabGo('Commit'), () => ctx('#main .item[data-path]', '')],
      ['overview row', async () => { await tabGo('Repo Overview')(); await until(() => page.$('.rov-row-more'), 'overview rows', 8000) }, () => press('.rov-row-more')]
    ]
    const PART = process.env.PART || 'all' // base: menus, palette and views; scenes: the round 9d set-ups
    // round 9m, item 4: SLICE=i/n takes every n-th menu, view and scene (from i), so a sweep splits into parts of
    // under 25 minutes; a part that throws is written down as a fault and the sweep goes on to the next
    const [sliceI, sliceN] = (process.env.SLICE || '0/1').split('/').map(Number)
    let sliceAt = 0
    const mine = () => sliceAt++ % sliceN === sliceI
    // round 9n: a button or menu entry that opens a dialog says so with …
    const DATA_NAME = /^(main|(feature|fix|release|origin|r9c)[\w./-]*|theme-tokens|v\d[\w.]*)$/ // a branch or tag picked from a list is data, not a command
    const dots = (where, words, ov) => { if (ov && !ov.palette && words && words !== '-' && !/…/.test(words) && !DATA_NAME.test(words.trim()) && words.trim() !== TRL('Checkout') && !where.includes(TRL('Checkout') + '›')) fail(`R9n-dots ${tag}: "${words.slice(0, 40)}" (${where}) opens the dialog "${ov.title.slice(0, 40)}" without …`) }
    const unitFail = (name, e) => { const m = `R9m-sweep "${name}" stopped: ${String(e?.message || e).split('\n')[0]}`; checkFails.push(m); console.log('CHECK FAIL', m) }
    if (PART !== 'scenes') for (const [where, before, open] of SOURCES) { if (mine()) await crawlMenu(where, before, open).catch((e) => unitFail(where, e)) }
    // the buttons of every view that open something
    const VIEWS = [['MR page', '.mr-detail'], ['Commit', '#main'], ['Stash', '#main'], ['Worktrees', '#main'], ['Settings', '#main'], ['Repo Overview', '#main'], ['MR / PR', '#main'], ['Pipelines', '#main'], ['Reflog', '#main'], ['Graph', 'header, #side']]
    for (const [tabName, scope] of PART === 'scenes' ? [] : VIEWS) {
      if (!mine()) continue
      try {
      await settle(); await closeSheets(); await restore(); await tabGo(tabName)()
      const labels = await page.evaluate((scope) => [...document.querySelectorAll(scope.split(',').map((s) => `${s.trim()} button`).join(','))].filter((b) => !b.disabled && b.getClientRects().length && !b.closest('.menu, nav#tabs, #toolbar, #branchLine')).map((b) => (b.getAttribute('aria-label') || b.title || b.textContent).replace(/\s+/g, ' ').trim()).filter(Boolean), scope)
      for (const w of [...new Set(labels)]) {
        if (SKIP.test(w)) continue
        await settle(); await closeSheets(); await tabGo(tabName)()
        const ok0 = await page.evaluate((scope, w) => { const b = [...document.querySelectorAll(scope.split(',').map((s) => `${s.trim()} button`).join(','))].find((x) => !x.disabled && x.getClientRects().length && (x.getAttribute('aria-label') || x.title || x.textContent).replace(/\s+/g, ' ').trim() === w); if (!b) return false; b.click(); return b.textContent.replace(/\s+/g, ' ').trim() || '-' }, scope, w)
        if (!ok0) continue
        await sleep(900)
        const ov = await overlayInfo()
        dots(`${tabName} › ${w}`, ok0, ov)
        if (ov && !seen.has(ov.title)) { seen.set(ov.title, `${tabName} › ${w}`); console.log('DIALOG', ov.title, '<-', tabName, '›', w); await check(ov.palette ? 'palette' : 'dialog', ov.title, `${tabName} › ${w}`) }
        else if (!ov && (await page.$('.menu'))) { const key = `${tabName} › ${w}`; if (!menusSeen.has(key)) { menusSeen.add(key); await check('menu', key, key) } }
      }
      } catch (e) { unitFail(tabName, e) }
    }
    // ---- round 9d: the scenes that reach the rest (each puts the temp repository back first) ----
    // a press inside a part of the page, then whatever it opens is checked like everything else
    const crawlButtons = async (name, prep, scope, opts = {}) => {
      if (PART === 'base' || (process.env.SCENE && !new RegExp(process.env.SCENE).test(name)) || !mine()) return
      await settle(); await closeSheets(); await restore()
      if (await prep().then(() => true, async (e) => (console.log('SCENE note', name, e.message), await page.screenshot({ path: path.join(OUT, `scene-fail-${slug(name)}.png`) }), false))) {
        const labels = await page.evaluate((scope) => [...document.querySelectorAll(scope.split(',').map((s) => `${s.trim()} button`).join(','))].filter((b) => !b.disabled && b.getClientRects().length && !b.closest('.menu')).map((b) => (b.getAttribute('aria-label') || b.title || b.textContent).replace(/\s+/g, ' ').trim()).filter(Boolean), scope)
        console.log('SCENE', name, labels.length, 'buttons', process.env.SCENE ? JSON.stringify(labels) : '')
        for (const w of [...new Set(labels)]) {
          if (SKIP.test(w) && !(opts.allow && opts.allow.test(w))) continue
          await settle(); await closeSheets(); await restore()
          if (!(await prep().then(() => true, () => false))) continue
          const okp = await page.evaluate((scope, w) => { const b = [...document.querySelectorAll(scope.split(',').map((s) => `${s.trim()} button`).join(','))].find((x) => !x.disabled && x.getClientRects().length && (x.getAttribute('aria-label') || x.title || x.textContent).replace(/\s+/g, ' ').trim() === w); if (!b) return false; b.click(); return b.textContent.replace(/\s+/g, ' ').trim() || '-' }, scope, w)
          if (!okp) { process.env.SCENE && console.log('SCENE note', name, 'not found again:', w); continue }
          await sleep(400)
          await until(() => page.evaluate(() => !!document.querySelector('.overlay, .menu')), 'opened', 3000).catch(() => {})
          await sleep(300)
          const ov = await overlayInfo()
          dots(`${name} › ${w}`, okp, ov)
          if (ov && !seen.has(ov.title)) { seen.set(ov.title, `${name} › ${w}`); console.log('DIALOG', ov.title, '<-', name, '›', w); await check(ov.palette ? 'palette' : 'dialog', ov.title, `${name} › ${w}`) }
          else if (!ov && (await page.$('.menu'))) { const key = `${name} › ${w}`; if (!menusSeen.has(key)) { menusSeen.add(key); await check('menu', key, key) } }
        }
      }
    }
    const one = async (name, open) => {
      if (PART === 'base' || (process.env.SCENE && !new RegExp(process.env.SCENE).test(name)) || !mine()) return
      await settle(); await closeSheets(); await restore()
      await open().catch((e) => console.log('SCENE note', name, e.message))
      await until(() => page.$('.overlay'), name, 6000).catch(() => {})
      await sleep(400)
      const ov = await overlayInfo()
      if (ov && !seen.has(ov.title)) { seen.set(ov.title, name); console.log('DIALOG', ov.title, '<-', name); await check('dialog', ov.title, name) }
      else if (!ov) { console.log('SCENE note', name, 'opened nothing'); await page.screenshot({ path: path.join(OUT, `scene-nothing-${slug(name)}.png`) }) }
    }
    const pick = (n) => page.evaluate((n) => { const ps = [...document.querySelectorAll('.rov-row .rov-pick:not(:disabled)')]; for (const p of ps.slice(0, n)) if (!p.checked) p.click() }, n)
    // Settings for this repository: remotes, its own entries
    await crawlButtons('Settings (this repository)', async () => { await tabGo('Settings')(); await page.evaluate(() => [...document.querySelectorAll('#main .segmented button, #main button')].find((b) => b.textContent.trim() === 'This repository')?.click()); await sleep(800) }, '#main')
    // Repo Overview with two repositories ticked: Switch all, Pull all, Push all, New branch in several, Tag
    await crawlButtons('Repo Overview (two ticked)', async () => { await tabGo('Repo Overview')(); await until(() => page.$$eval('.rov-row', (r) => r.length >= 3), 'overview rows', 20000); await pick(2); await until(() => page.$('.rov-selbar button:not(:disabled)'), 'selection bar', 4000) }, '.rov-selbar', { allow: /^(Pull|Push|Fetch)/ })
    // a diff's own buttons: discard this hunk and the like
    await crawlButtons('Diff of a changed file', async () => { await tabGo('Commit')(); await page.evaluate(() => document.querySelector('#main .item[data-path]')?.click()); await until(() => page.$('.diff-pane .dv, .dv'), 'diff', 6000) }, '.diff-pane, .dv')
    // a commit with a secret in a staged file: Before you commit
    await one('Commit with a secret staged', async () => { writeFileSync(path.join(repo, '.env'), 'API_TOKEN=fake-test-value\n'); git('add', '.env'); await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await tabGo('Commit')(); await sleep(1200); await page.click('.commit-box textarea'); await page.keyboard.type('add the deploy settings'); await page.evaluate(() => [...document.querySelectorAll('#main .commit-box .btn.primary')].find((b) => !b.title && !b.disabled && b.textContent.trim())?.click()) }) // round 9m: the commit button by its place, not its English word
    // nothing staged, Commit staged pressed from the keyboard
    await one('Commit with nothing staged', async () => { git('reset', '-q'); await tabGo('Commit')(); await page.click('.commit-box textarea'); await page.keyboard.type('a message'); await page.evaluate(() => [...document.querySelectorAll('#main .commit-box .btn.primary')].find((b) => !b.title && !b.disabled && b.textContent.trim())?.click()) }) // round 9m: Commit all asks first (any language)
    // a second worktree with changes of its own: removing it asks; switching to its branch says where it is open
    const wtDir = path.join(path.dirname(repo), 'r9c-worktree')
    await one('Remove a worktree with changes', async () => { git('worktree', 'add', '-q', '-b', 'r9c-wt', wtDir); writeFileSync(path.join(wtDir, 'half-done.txt'), 'not yet\n'); await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await tabGo('Worktrees')(); await sleep(1500); await page.evaluate(() => { const card = [...document.querySelectorAll('[data-wt]')].find((c) => c.dataset.wt.replace(/\\/g, '/').endsWith('r9c-worktree')); const b = card && ([...card.querySelectorAll('button')].find((x) => /^Remove/.test((x.getAttribute('aria-label') || x.title || x.textContent).trim())) || [...card.querySelectorAll('button')].at(-1)); b?.click() }); await sleep(500); await page.evaluate((rm) => [...document.querySelectorAll('.menu button')].find((x) => x.textContent.trim().startsWith('Remove') || x.textContent.trim().startsWith(rm))?.click(), TRL('Remove').replace(/…$/, '')) })
    await one('Switch to a branch open in another worktree', async () => { await palette(); await page.keyboard.type(TRL('Switch branch…').replace(/…$/, '')); await sleep(300); await page.keyboard.press('Enter'); await sleep(700); await page.evaluate(() => [...document.querySelectorAll('.combo-list [role=option], .combo-list .combo-item, .menu button')].find((x) => /r9c-wt/.test(x.textContent))?.click()) })
    try { git('worktree', 'remove', '--force', wtDir); git('branch', '-q', '-D', 'r9c-wt') } catch {}
    // a running pipeline: Cancel pipeline
    await crawlButtons('A running pipeline', async () => { await tabGo('Pipelines')(); await until(() => page.$('.pipe-row'), 'pipelines', 8000); await page.evaluate((w) => [...document.querySelectorAll('.pipe-row')].find((r) => r.querySelector('.ci-running, [data-status=running]') || /Running/i.test(r.textContent) || r.textContent.includes(w))?.click(), TRL('running')); await until(() => page.$('.sheet'), 'pipeline sheet', 6000) }, '.sheet', { allow: /^(Cancel|Stop)/ })
    // the merge request page: Merge now asks; a line of its Changes takes a comment
    await crawlButtons('Merge request page (merge)', async () => { await tabGo('MR page')() }, '.mr-detail, .mrd-bar', { allow: /^Merge now|^Merge$/ })
    await crawlButtons('Merge request changes', async () => { await tabGo('MR page')(); await page.evaluate(() => [...document.querySelectorAll('.mrd-tabs button, .mr-detail [role=tab]')].find((b) => /^Changes/.test(b.textContent.trim()))?.click()); await sleep(1200); await page.evaluate(() => document.querySelector('.mr-detail .cmp-file, .mr-detail .dv-file, .mr-detail [data-path]')?.click()); await sleep(1500) }, '.sheet:last-of-type .dv, .sheet:last-of-type .diff-pane, .dv')
    // the AI's verdict marks one of Comment / Request changes / Approve: the footer rule holds then too
    for (const [verdict, words] of PART === 'base' || (process.env.SCENE && !/AI/.test(process.env.SCENE)) || !mine() ? [] : [['changes', 'Request changes'], ['comment', 'Comment'], ['approve', 'Approve']]) {
      const answerV = `Verdict: ${words.toLowerCase()}\n\n## Summary\nThe filters work; ${verdict === 'changes' ? 'one guard is missing' : 'nothing blocks it'}.\n`
      for (const bin of ['claude', 'codex', 'copilot', 'gemini', 'opencode']) writeFileSync(path.join(aiDir, bin + '.mjs'), 'process.stdin.resume();process.stdin.on("end",()=>process.stdout.write(' + JSON.stringify(answerV) + '))\n')
      await settle(); await closeSheets(); await restore()
      await tabGo('MR page')()
      // round 9o: on a phone AI review is an icon in the page's header (named); the bar's "…" is gone
      if (!(await page.evaluate((w) => { const b = [...document.querySelectorAll('.mr-detail button, .mrd-bar button')].find((x) => x.getClientRects().length && (x.textContent.trim() || x.getAttribute('aria-label') || '').trim().startsWith(w)); b?.click(); return !!b }, TRL('AI review')))) {
        await page.evaluate(() => document.querySelector('.menu') || document.querySelector('.mrd-bar .mrd-more')?.click()) // a menu already open stays (a press would close it)
        await until(() => page.$('.menu'), 'bar menu', 3000).catch(() => {})
        await page.evaluate((w) => [...document.querySelectorAll('.menu button')].find((x) => x.textContent.trim().startsWith(w))?.click(), TRL('AI review'))
      }
      await until(() => page.$('.ai-review-dialog'), 'AI review', 6000).catch(() => {})
      if (process.env.DEBUG_AIR) console.log('AIRDBG', await page.evaluate(() => JSON.stringify({ tab: document.querySelector('.tab.active, [role=tab][aria-selected=true]')?.textContent, rows: [...document.querySelectorAll('.review-row')].map((r) => r.textContent.slice(0, 40)), main: document.querySelector('#main')?.innerText.slice(0, 200), ov: [...document.querySelectorAll('.overlay [role=dialog]')].map((d) => d.className + ':' + d.textContent.slice(0, 60)), bar: [...document.querySelectorAll('.mrd-bar > *')].map((b) => b.className + '|' + b.textContent.trim().slice(0, 20) + '|' + b.getClientRects().length), menu: [...document.querySelectorAll('.menu button')].map((b) => b.textContent.trim()) })))
      await page.evaluate((w) => [...document.querySelectorAll('.ai-review-dialog button')].find((b) => b.textContent.trim().startsWith(w))?.click(), TRL('Start review'))
      await until(() => page.evaluate((w) => !!document.querySelector('.ai-review-dialog .ai-result')?.value.trim() && ![...document.querySelectorAll('.ai-review-dialog button')].some((b) => b.textContent.trim().startsWith(w)), TRL('Stop')), 'review done', 20000).catch(async () => (console.log('SCENE note: the review did not finish'), await page.screenshot({ path: path.join(OUT, `scene-review-${verdict}.png`) })))
      await sleep(500)
      const key = `AI review, verdict ${verdict}`
      seen.set(key, 'MR page › AI review › Start review'); console.log('DIALOG', key); await check('dialog', key, 'MR page › AI review › Start review')
    }
    for (const bin of ['claude', 'codex', 'copilot', 'gemini', 'opencode']) writeFileSync(path.join(aiDir, bin + '.mjs'), 'process.stdin.resume();process.stdin.on("end",()=>process.stdout.write(' + JSON.stringify(answer) + '))\n')
    // a merge under way (shared-ui): its banner, the conflicts view and the resolver; last, as it leaves this repository
    await crawlButtons('Resolver', async () => { await tabGo('Repo Overview')(); await until(() => page.$$eval('.rov-row', (r) => r.length >= 3), 'overview rows', 20000); await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click()); await until(() => page.$('.op-banner'), 'merge banner', 8000); await page.evaluate(() => (document.querySelector('.op-banner .btn.primary'))?.click()); await until(() => page.$('.cf-file .cf-name'), 'conflicts', 8000); await page.evaluate(() => document.querySelector('.cf-file .cf-name')?.click()); await sleep(1500) }, '.sheet:last-of-type', { allow: /^Save|^Mark|^AI merges/ })
    await crawlButtons('Merge under way', async () => { await tabGo('Repo Overview')(); await until(() => page.$$eval('.rov-row', (r) => r.length >= 3), 'overview rows', 20000); await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click()); await until(() => page.$('.op-banner'), 'merge banner', 8000); await until(async () => (await page.$('.cf-hub')) || (await page.evaluate(() => void (document.querySelector('.op-banner .btn.primary') || [...document.querySelectorAll('.op-banner button')].find((b) => /Resolve/.test(b.textContent)))?.click()), false), 'conflicts', 8000) }, '.op-banner, .sheet:last-of-type', { allow: /^Abort|^AI merges|^Let AI|^Resolve$/ })
    await settle(); await closeSheets()
    // what the code can open, by its title, against what the run opened
    const src = readFileSync(path.join(PLUGIN, 'panel', 'app.js'), 'utf8')
    const titles = new Set()
    for (const re of [/dialog\(\{\s*title:\s*t\('((?:[^'\\]|\\.)+)'/g, /confirmBox\(\s*t\('((?:[^'\\]|\\.)+)'/g, /class: '[^']*dialog[^']*'[\s\S]{0,400}?h\('h3'[^)]*?t\('((?:[^'\\]|\\.)+)'/g]) for (const m of src.matchAll(re)) titles.add(m[1])
    const asRe = (s) => new RegExp('^' + s.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\\{[^}]*\\\}|\{[^}]*\}/g, '.+'))
    const got = [...seen.keys()]
    const reached = [...titles].filter((x) => got.some((g) => asRe(x).test(g)))
    const missed = [...titles].filter((x) => !reached.includes(x))
    // an error in the page while dialogs open and close is a fault too (a sheet closed before its answer came)
    if (pageErrors.length) fail(`R9c-pageerror ${tag}: ${[...new Set(pageErrors)].slice(0, 3).join(' | ')}`)
    console.log(`ALLDIALOGS ${tag}: opened ${seen.size} dialogs and ${menusSeen.size} menus/palettes; of ${titles.size} titles in the code ${reached.length} reached`)
    console.log('NOT REACHED', JSON.stringify(missed))
    writeFileSync(path.join(OUT, `alldialogs-${tag}.json`), JSON.stringify({ seen: Object.fromEntries(seen), menus: [...menusSeen], titles: [...titles], missed }, null, 1))
  }
  if (want('dialogs')) {
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const shotsD = process.env.DIALOG_SHOTS
    // each one is opened the way a person does: from the palette, a row's menu or its button; the opener has the focus
    const focusClick = (sel, re) => page.evaluate((sel, re) => { const all = [...document.querySelectorAll(sel)].filter((x) => !re || new RegExp(re).test(x.getAttribute('aria-label') || x.title || x.textContent)); const b = all.find((x) => x.getClientRects().length) || all[0]; if (!b) return null; const more = !b.getClientRects().length && b.closest('.mrd-bar')?.querySelector(':scope > .mrd-more'); if (more) { more.focus(); more.click(); const item = [...document.querySelectorAll('.menu button')].find((x) => new RegExp(re).test(x.textContent)); item?.click(); return item ? (more.getAttribute('aria-label') || more.title).trim() : null } b.focus(); b.click(); return (b.getAttribute('aria-label') || b.title || b.textContent).trim() }, sel, re || null)
    const viaPalette = async (words) => {
      await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus())
      await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control')
      await until(() => page.$('.palette input'), 'palette', 4000)
      await page.keyboard.type(words); await sleep(300); await page.keyboard.press('Enter')
      return null
    }
    const rowMenu = async (i, re) => {
      // i counts from the checked-out commit (HEAD)
      i += await page.evaluate(() => [...document.querySelectorAll('.commit-row[data-hash]')].findIndex((r) => r.querySelector('.ref.head')))
      // with the keyboard: the row has the focus, Shift+F10 opens its menu
      // the list's one Tab stop, then the arrows to the row
      const at = await page.evaluate(() => { const rows = [...document.querySelectorAll('.commit-row[data-hash]')]; const stop = rows.find((r) => r.tabIndex === 0) || rows[0]; stop.focus(); return rows.indexOf(stop) })
      for (let k = at; k < i; k++) { await page.keyboard.press('ArrowDown'); await sleep(120) }
      for (let k = at; k > i; k--) { await page.keyboard.press('ArrowUp'); await sleep(120) }
      await until(() => page.evaluate((i) => document.activeElement === document.querySelectorAll('.commit-row[data-hash]')[i], i), 'row focused', 3000).catch(() => {})
      await page.keyboard.down('Shift'); await page.keyboard.press('F10'); await page.keyboard.up('Shift')
      await until(() => page.$('.menu'), 'menu', 4000)
      const name = await page.evaluate((i) => (document.querySelectorAll('.commit-row[data-hash]')[i].getAttribute('aria-label') || '').trim(), i)
      const pick = (re) => page.evaluate((re) => { const b = [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].reverse().find((x) => new RegExp(re).test(x.textContent.trim())); b?.click(); return !!b }, re)
      if (!(await pick(re))) { await pick('^More'); for (let k = 0; k < 20 && !(await pick(re)); k++) await sleep(150) }
      return name
    }
    const onTab = (name) => async () => { await clickTab(name); await sleep(900) }
    const DIALOGS = [
      ['New branch (a prompt)', () => viaPalette('New branch')],
      ['Merge request', async () => { await clickTab('Graph'); await sleep(600); await page.evaluate(() => { const b = [...document.querySelectorAll('#side .item')].find((x) => x.textContent.trim().startsWith('fix/cart-rounding')); b.focus(); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 140, clientY: 160 })) }); await until(() => page.$('.menu'), 'menu', 4000); await page.evaluate(() => [...document.querySelectorAll('.menu button')].find((x) => /^Merge request/.test(x.textContent.trim()))?.click()); await sleep(500); await page.evaluate(() => [...document.querySelectorAll('.menu button')].reverse().find((x) => /→/.test(x.textContent))?.click()); return null }],
      ['Undo the last action', () => viaPalette('Undo the last')],
      ['Keyboard shortcuts', () => viaPalette('Keyboard shortcuts')],
      ['Commands (palette)', async () => { await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control'); return null }],
      ['Reword last commit', () => rowMenu(0, '^Reword'), onTab('Graph')],
      ['Squash later commits', () => rowMenu(2, '^Squash'), onTab('Graph')],
      ['Interactive rebase', () => rowMenu(2, '^Interactive rebase'), onTab('Graph')],
      ['Reset to a commit', () => rowMenu(1, '^Reset'), onTab('Graph')],
      ['Clean up branches', () => focusClick('#side button', 'Clean up merged')],
      ['Confirm (Discard all changes)', () => focusClick('button', '^Discard all changes'), onTab('Commit')],
      ['AI commit message', () => focusClick('button', 'Generate a commit message'), onTab('Commit')],
      ['AI review of local changes', () => focusClick('.ai-review-btn'), onTab('Commit')],
      ['Checkout with changes', async () => { await viaPalette('Switch branch'); await sleep(600); await page.evaluate(() => [...document.querySelectorAll('.combo-list [role=option], .combo-list button, .menu button')].find((x) => x.textContent.trim().replace(/^Switch to /, '') === 'main')?.click()); return null }, onTab('Commit')],
      ['Tag several repositories', () => focusClick('.rov-row button', '^Tag '), async () => { await clickTab('Repo Overview'); await until(() => page.$$eval('.rov-row', (r) => r.length >= 2), 'overview') }],
      ['AI review of a merge request', () => focusClick('.mr-detail button', 'AI review'), async () => { await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list'); await clickText('.review-row', 'price, brand and stock'); await until(() => page.$('.mr-detail .mrd-thread'), 'mr page'); await sleep(800) }],
      ['Commit checks (a secret in a staged file)', async () => { writeFileSync(path.join(repo, '.env'), 'API_TOKEN=fake-test-value\n'); execFileSync('git', ['-C', repo, 'add', '.env']); await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await sleep(2500); await page.click('.commit-box textarea'); await page.keyboard.type('add the deploy settings'); await sleep(300); return focusClick('.commit-box .btn.primary, #main .btn.primary', '^Commit') }, onTab('Commit')]
    ]
    let ok = 0
    for (const [name, open, before] of DIALOGS) {
      await page.keyboard.press('Escape'); await sleep(200)
      if (before) await before().catch((e) => console.log('DIALOG note', name, e.message))
      let openerName = await open().catch((e) => (console.log('DIALOG note', name, e.message), null))
      let opened = await until(() => page.$('.overlay'), name, 12000).then(() => true, () => false)
      // a row menu opened while the list was still settling: once more, the same way (the second miss is a fault)
      if (!opened) { console.log('DIALOG note', name, 'opened again'); await page.keyboard.press('Escape'); await sleep(400); if (before) await before().catch(() => {}); await open().catch(() => null); opened = await until(() => page.$('.overlay'), name, 12000).then(() => true, () => false) }
      if (!opened) { fail(`R9-dialog ${name}: did not open (${await page.evaluate(() => [...document.querySelectorAll('#toasts .toast, .menu')].map((x) => x.matches('.menu') ? [...x.querySelectorAll('button')].map((b) => b.textContent.trim().slice(0, 24)).join(', ') : x.innerText.replace(/\s+/g, ' ').slice(0, 80)).join(' | '))})`); continue }
      await sleep(500)
      const info = await page.evaluate(() => {
        const ov = [...document.querySelectorAll('.overlay')].at(-1), box = ov.querySelector('[role=dialog]')
        const name = box && (box.getAttribute('aria-label') || document.getElementById(box.getAttribute('aria-labelledby') || '')?.textContent || '').trim()
        const behind = [...document.body.children].filter((e) => e !== ov && !e.matches('#toasts, .tip, script, style') && !e.inert && e.getClientRects().length).map((e) => e.id || e.className || e.tagName)
        return { dialog: !!box, modal: box?.getAttribute('aria-modal') === 'true', name, behind }
      })
      const bad = []
      if (!info.dialog) bad.push('no role="dialog"')
      if (!info.modal) bad.push('no aria-modal')
      if (!info.name) bad.push('no name')
      if (info.behind.length) bad.push(`not inert behind: ${info.behind.join(', ')}`)
      const inside = () => page.evaluate(() => { const ov = [...document.querySelectorAll('.overlay')].at(-1); return !!ov && ov.contains(document.activeElement) })
      for (const [key, n] of [['Tab', 14], ['Shift+Tab', 14]]) {
        for (let i = 0; i < n; i++) {
          if (key === 'Tab') await page.keyboard.press('Tab'); else { await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift') }
          if (!(await inside())) { bad.push(`${key} ×${i + 1} leaves the dialog`); break }
        }
      }
      // round 9b, item 4: no coloured icon tile in a dialog's title; the footer's buttons sit on even rows, each inside
      // the dialog and the window, with 12 px or more below the last row
      const foot = await page.evaluate(() => {
        const ov = [...document.querySelectorAll('.overlay')].at(-1); const d = ov?.querySelector('.dialog, .palette, [role=dialog]'); if (!d) return null
        const tile = [...d.querySelectorAll('.ai-title > span, [class*="-badge"]')].filter((e) => e.querySelector('svg') && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').length
        const bs = [...(d.querySelector(':scope > .buttons, .buttons')?.querySelectorAll(':scope > .btn, :scope > button') || [])].filter((b) => b.getClientRects().length)
        if (!bs.length) return { tile, gap: null }
        d.scrollTop = d.scrollHeight
        const db = d.getBoundingClientRect(), low = Math.max(...bs.map((b) => b.getBoundingClientRect().bottom))
        const out = bs.filter((b) => { const r = b.getBoundingClientRect(); return r.left < db.left - 1 || r.right > db.right + 1 || r.bottom > innerHeight + 1 }).length
        return { tile, gap: Math.round(db.bottom - low), out }
      })
      if (foot?.tile) bad.push('a coloured icon tile in the title')
      if (foot?.gap != null && (foot.gap < 12 || foot.out)) bad.push(`its buttons: ${foot.out} outside, ${foot.gap} px below the last row (want 12 or more)`)
      if (shotsD) await page.screenshot({ path: path.join(OUT, `dialog-${String(ok + 1).padStart(2, '0')}.png`) })
      await page.keyboard.press('Escape')
      const closed = await until(() => page.$('.overlay').then((o) => !o), `${name} closes`, 4000).then(() => true, () => false)
      if (!closed) { bad.push('Escape does not close it'); await page.evaluate(() => document.querySelectorAll('.overlay').forEach((o) => o.remove())) }
      await sleep(1000)
      const back = await page.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? (a.getAttribute('aria-label') || a.title || a.textContent).trim().slice(0, 40) : null })
      if (!back) bad.push('the focus is lost when it closes')
      else if (openerName && !back.includes(openerName.slice(0, 8))) bad.push(`the focus goes to "${back}", not to "${openerName}"`)
      if (bad.length) fail(`R9-dialog ${name}: ${bad.join('; ')}`); else { ok++; console.log('CHECK ok R9-dialog', name) }
    }
    console.log('DIALOGS', ok, 'of', DIALOGS.length)
    // round 9, item 4: a menu opened from the keyboard takes the focus, Escape gives it back to its opener
    {
      await page.keyboard.press('Escape'); await sleep(200)
      const bad = []
      for (const [what, sel] of [['branch picker', '.branch-chip'], ['repository picker', '#repoBtn']]) {
        const ok0 = await page.evaluate((sel) => { const b = document.querySelector(sel); if (!b) return false; b.focus(); return document.activeElement === b }, sel)
        if (!ok0) { console.log('MENU note', what, 'no opener'); continue }
        await page.keyboard.press('Enter'); await sleep(500)
        const inMenu = await page.evaluate(() => !!document.activeElement?.closest('.menu'))
        if (!inMenu) bad.push(`${what}: the focus is not in its menu`)
        await page.keyboard.press('Escape'); await sleep(300)
        const back = await page.evaluate((sel) => !!document.activeElement?.matches(sel), sel)
        if (!back) bad.push(`${what}: Escape does not give the focus back`)
      }
      // a row's menu (Shift+F10) gives the focus back to the row
      await clickTab('Graph'); await sleep(600)
      await page.evaluate(() => { const rows = [...document.querySelectorAll('.commit-row[data-hash]')]; (rows.find((r) => r.tabIndex === 0) || rows[0])?.focus() })
      await page.keyboard.down('Shift'); await page.keyboard.press('F10'); await page.keyboard.up('Shift'); await sleep(500)
      if (!(await page.evaluate(() => !!document.activeElement?.closest('.menu')))) bad.push('row menu: the focus is not in it')
      await page.keyboard.press('Escape'); await sleep(300)
      if (!(await page.evaluate(() => !!document.activeElement?.matches('.commit-row')))) bad.push('row menu: Escape does not give the focus back to the row')
      // a short confirmation toast lets a press through to the button under it (report A: it hid Merge now after Approve)
      await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]')?.click())
      await until(() => page.$('#toasts .toast.ok'), 'Refreshed toast', 6000).catch(() => {})
      const pe = await page.evaluate(() => { const t = document.querySelector('#toasts .toast.ok'); if (!t) return 'none'; const r = t.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t.contains(at) ? 'catches' : 'through' })
      if (pe !== 'through') bad.push(`a confirmation toast ${pe === 'none' ? 'did not show' : 'catches presses meant for what is under it'}`)
      if (bad.length) fail(`R9-menu ${bad.join('; ')}`); else console.log('CHECK ok R9-menu keyboard menus take and give back the focus')
    }
    // main 0.29.0: New branch's Start from list. Escape closes the list first, the dialog second; Tab stays in the dialog
    {
      await page.keyboard.press('Escape'); await sleep(200)
      await viaPalette('New branch')
      await until(() => page.$('.overlay .combo input'), 'Start from', 8000).catch(() => {})
      const bad = []
      const openList = await page.evaluate(() => { const i = [...document.querySelectorAll('.overlay .combo input')].at(-1); if (!i) return false; i.focus(); return true })
      if (!openList) bad.push('no Start from list')
      else {
        await page.keyboard.press('ArrowDown')
        await until(() => page.$('.combo-list:not([hidden]) .combo-item'), 'Start from items', 5000).catch(() => {})
        const st = () => page.evaluate(() => ({ list: !!document.querySelector('.combo-list:not([hidden])'), dialog: !!document.querySelector('.overlay'), rows: [...document.querySelectorAll('.combo-list:not([hidden]) .combo-item')].slice(0, 3).map((r) => Math.round(r.getBoundingClientRect().height)) }))
        const a = await st()
        if (!a.list) bad.push('the list does not open')
        if (VW <= 820 && a.rows.some((h) => h < 40)) bad.push('rows under 40 px: ' + a.rows.join(', '))
        await page.keyboard.press('Escape'); await sleep(300)
        const b = await st()
        if (b.list || !b.dialog) bad.push(`first Escape: list ${b.list ? 'still open' : 'closed'}, dialog ${b.dialog ? 'open' : 'closed'}`)
        await page.keyboard.press('Escape'); await sleep(500)
        const c = await st()
        if (c.dialog) bad.push('second Escape leaves the dialog open')
      }
      if (bad.length) fail(`R9-dialog Start from list: ${bad.join('; ')}`); else console.log('CHECK ok R9-dialog Start from list (Escape: list, then dialog)')
    }
  }
  // ---- round 7 (ONLY=langlate): Git Control's stored language differs and its answer comes late, after the person
  // started typing: the panel keeps what was typed (no reload) and offers Reload in a toast instead
  // ---- round 9v, part 7 (ONLY=whatsnew WHATS_NEW=1): the What's new card after an update: shown without taking the
  // focus, reached and closed with the keyboard, closed for good (a reload), opened again from the palette and Settings
  if (want('whatsnew')) {
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const loc = process.env.LOCALE && process.env.LOCALE !== 'en' ? JSON.parse(readFileSync(path.join(PLUGIN, 'panel/locales', process.env.LOCALE + '.json'), 'utf8')) : {}
    const L = (k) => loc[k] || k
    const card = () => page.evaluate(() => { const c = document.querySelector('#whatsNew .wn-card'); return c && c.getClientRects().length ? { lines: c.querySelectorAll('li').length, focus: c.contains(document.activeElement), head: c.querySelector('h2')?.textContent, at: document.activeElement === c.querySelector('h2'), label: c.getAttribute('aria-labelledby') && document.getElementById(c.getAttribute('aria-labelledby'))?.textContent } : null })
    const got = await until(card, 'the card', 8000).then(() => card(), () => null)
    if (!got) fail('R9v-7: no What\'s new card after an update')
    else {
      ok(`R9v-7: the card shows after an update (${got.lines} lines): ${got.head}`)
      if (got.lines > 4 || got.lines < 1) fail(`R9v-7: ${got.lines} lines (at most four)`)
      if (got.focus) fail('R9v-7: the card took the focus')
      if (!got.label) fail('R9v-7: the card has no name for a screen reader')
      await rulesStop('whats-new card')
      await shot('whats-new')
      // the keyboard reaches Got it
      await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus())
      let reached = false
      for (let i = 0; i < 60 && !reached; i++) {
        await page.keyboard.press('Tab')
        reached = await page.evaluate(() => !!document.activeElement?.closest('#whatsNew') && document.activeElement.classList.contains('primary'))
      }
      if (!reached) fail('R9v-7: Tab does not reach Got it')
      else {
        await page.keyboard.press('Enter')
        await sleep(600)
        if (await card()) fail('R9v-7: Got it did not close the card')
        else if (!fakeStore['whatsNew.v1']?.closed?.length) fail('R9v-7: closing was not kept by the worker: ' + JSON.stringify(fakeStore['whatsNew.v1']))
        else ok('R9v-7: Got it closes it, and the worker keeps that')
        if (!(await page.evaluate(() => document.activeElement && document.activeElement !== document.body))) fail('R9v-7: the focus was lost after Got it')
      }
      await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
      await until(() => page.$('#tabs .tab').then(Boolean), 'tabs')
      await sleep(3000)
      if (await card()) fail('R9v-7: the closed card came back after a reload')
      else ok('R9v-7: closed, it stays closed after a reload')
      await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus()); await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control')
      await until(() => page.$('.palette'), 'palette', 4000).catch(() => {})
      await page.keyboard.type(L("What's new"))
      await sleep(300)
      await page.keyboard.press('Enter')
      const again = await until(card, 'the card again', 5000).then(() => card(), () => null)
      if (!again) fail('R9v-7: the palette did not open the card')
      else if (!again.at) fail('R9v-7: opened from the palette, the focus is not on the card')
      else ok('R9v-7: the palette opens it again, with the focus on it')
      await page.evaluate(() => document.querySelector('#whatsNew .btn.primary')?.click())
      await sleep(400)
      await page.evaluate(() => document.querySelector('#tabs .tab[data-tab="settings"]')?.click())
      const btn = await until(() => page.evaluate((w) => { const b = [...document.querySelectorAll('#main button')].find((x) => x.textContent.trim() === w); return b ? (b.scrollIntoView(), true) : false }, L("Show what's new")), 'Settings button', 8000).then(() => true, () => false)
      if (!btn) fail("R9v-7: no Show what's new at the end of Settings")
      else {
        await page.evaluate((w) => [...document.querySelectorAll('#main button')].find((x) => x.textContent.trim() === w).click(), L("Show what's new"))
        if (!(await until(card, 'the card from Settings', 5000).then(() => true, () => false))) fail('R9v-7: Settings did not open the card')
        else (ok('R9v-7: Settings opens it again'), await rulesStop('whats-new card in Settings'))
      }
    }
  }
  if (want('langlate')) {
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const real = handlers['ui.language']
    handlers['ui.language'] = async (input) => (input?.lang ? real(input) : (await sleep(2500), { lang: 'es' }))
    await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
    await until(() => page.$('#tabs .tab').then(Boolean), 'tabs')
    await page.mouse.click(VW / 2, VH - 5)
    await page.keyboard.press('Shift')
    const before = strayNavs.length
    await sleep(4000)
    const toastText = await page.$eval('#toasts', (t) => t.innerText).catch(() => '')
    if (strayNavs.length > before) (strayNavs.length = before, fail('R7-langlate: the panel reloaded after the person had started'))
    else if (!/Reload/.test(toastText)) fail('R7-langlate: no Reload offered: ' + JSON.stringify(toastText))
    else console.log('R7-langlate ok:', toastText.replace(/\s+/g, ' '))
    handlers['ui.language'] = real
    await page.evaluate(() => localStorage.removeItem('gitx.lang'))
  }
  // ---- round 7, item 12 (ONLY=tips): a real pointer clicks; the tooltip stays away until it has left; none on touch
  if (want('tips')) {
    const bad = []
    const tipOn = () => page.evaluate(() => document.querySelector('.tip.on')?.textContent || '')
    const centre = (sel, text) => page.evaluate((s, tx) => { const e = [...document.querySelectorAll(s)].find((x) => !tx || x.textContent.includes(tx)); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }, sel, text)
    // 1. click Repo Overview, then rest: the redraw must not bring a tooltip over the counts
    let p = await centre('.tab-repos')
    await page.mouse.move(p[0], p[1]); await sleep(700)
    const before = await tipOn()
    await page.mouse.click(p[0], p[1]); await sleep(1500)
    if (await tipOn()) bad.push(`after a click on Repo Overview: "${await tipOn()}"`)
    // moving inside the pressed control: still none; leaving it and coming back: the tooltip may show again
    await page.mouse.move(p[0] + 2, p[1]); await sleep(700)
    if (await tipOn()) bad.push('a tooltip while the pointer is still on the control it pressed')
    // 2. a tab whose words say the same as its title: none
    p = await centre('#tabs .tab', 'Graph'); await page.mouse.move(p[0], p[1]); await sleep(800)
    const g = await tipOn(); if (g && /^Graph$/.test(g.trim())) bad.push('the Graph tab repeats its own words in a tooltip')
    // 3. touch: a tap never brings a tooltip
    await page.mouse.move(5, 5); await sleep(300)
    const q = await centre('#toolbar button[title]')
    if (q) {
      await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: x, clientY: y })); e.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: x, clientY: y })) }, q)
      await sleep(800)
      if (await tipOn()) bad.push(`a tooltip after a touch: "${await tipOn()}"`)
    }
    console.log('TIPS before the click:', JSON.stringify(before))
    if (bad.length) (checkFails.push(`R7-tip: ${bad.join('; ')}`), console.log('CHECK FAIL R7-tip', bad.join('; '))); else console.log('CHECK ok R7-tip tooltips stay away after a click and on touch')
  }
  // ---- round 6, item 27 (ONLY=keys): graph rows and the branch list with the keyboard and a screen reader
  // ---- round 9b, item 3 (ONLY=chipfocus): switch branches from the keyboard 20 times with every git reply slowed
  // (300-2000 ms): the focus is sampled every 30 ms and must never fall to the page body; it ends on the branch button
  if (want('chipfocus')) {
    const failC = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    await clickTab('Graph'); await sleep(800)
    slowState = 7
    let lost = 0, ok = 0
    if (process.env.CHIP_DEBUG) await page.evaluate(() => {
      window.__flog = []
      const note = (what, node) => { const a = document.activeElement; if (a && a !== document.body && node && (node === a || node.contains?.(a))) window.__flog.push(`${what} ${a.className}: ${new Error().stack.split('\n').slice(2, 7).map((l) => l.trim()).join(' < ')}`) }
      for (const [proto, name] of [[Element.prototype, 'remove'], [Element.prototype, 'replaceWith'], [Element.prototype, 'replaceChildren'], [Node.prototype, 'removeChild'], [Node.prototype, 'replaceChild'], [Node.prototype, 'appendChild'], [Element.prototype, 'append'], [Element.prototype, 'before'], [Element.prototype, 'after'], [Element.prototype, 'prepend']]) {
        const orig = proto[name]
        proto[name] = function (...args) { if (name === 'remove' || name === 'replaceWith' || name === 'replaceChildren') note(name, name === 'replaceChildren' ? this : this); else for (const x of args) note(name + '(move)', x instanceof Node ? x : null); if (name === 'removeChild' || name === 'replaceChild') note(name, args.at(-1)); return orig.apply(this, args) }
      }
      const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'inert')
      Object.defineProperty(HTMLElement.prototype, 'inert', { set(v) { if (v) note('inert', this); d.set.call(this, v) }, get() { return d.get.call(this) } })
      const dd = Object.getOwnPropertyDescriptor(HTMLButtonElement.prototype, 'disabled')
      Object.defineProperty(HTMLButtonElement.prototype, 'disabled', { set(v) { if (v) note('disabled', this); dd.set.call(this, v) }, get() { return dd.get.call(this) } })
      const bl = HTMLElement.prototype.blur; HTMLElement.prototype.blur = function () { note('blur', this); return bl.call(this) }
      const tc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent'); Object.defineProperty(Node.prototype, 'textContent', { set(v) { note('textContent', this); tc.set.call(this, v) }, get() { return tc.get.call(this) } })
      const ih = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML'); Object.defineProperty(Element.prototype, 'innerHTML', { set(v) { note('innerHTML', this); ih.set.call(this, v) }, get() { return ih.get.call(this) } })
    })
    for (let i = 0; i < (+process.env.CHIP_N || 20); i++) {
      await until(() => page.$('#branchLine .branch-chip:not([disabled]):not([aria-disabled="true"])'), 'branch button ready', 30000).catch(() => {})
      const before = await page.$eval('#branchLine .branch-chip .ellipsis', (e) => e.textContent)
      await page.focus('#branchLine .branch-chip'); await page.keyboard.press('Enter')
      const opened = await until(() => page.evaluate(() => document.activeElement?.closest('.menu') ? true : null), 'menu takes the focus', 15000).then(() => true, () => false)
      if (!opened) { failC(`R9-chipfocus switch ${i + 1}: the branch menu did not take the focus (${await page.evaluate(() => [document.activeElement?.outerHTML.slice(0, 120), !!document.querySelector('.menu'), document.querySelector('#branchLine')?.innerHTML.slice(0, 200)].join(' :: '))})`); await page.keyboard.press('Escape'); continue }
      // go back and forth between two branches the tour repository can switch between, choosing by arrow keys as a person would
      const target = before === 'main' ? 'feature/search-filters' : 'main'
      for (let k = 0; k < 12 && await page.evaluate((t) => !(document.activeElement?.textContent || '').trim().startsWith(t), target); k++) await page.keyboard.press('ArrowDown')
      const picked = await page.evaluate(() => (document.activeElement?.textContent || '').trim() + ' in ' + (document.activeElement?.closest('.menu') ? 'menu' : document.activeElement?.className))
      await page.keyboard.press('Enter')
      const end = Date.now() + 40000
      let where = '', bodyAt = 0, done = false, confirmed = false, last = null; const seen = []
      while (Date.now() < end) {
        // the tour's repository has local changes: Checkout with changes asks first, answered from the keyboard
        if (await page.evaluate(() => !!document.activeElement?.closest('.overlay button.primary'))) { if (!confirmed || Date.now() - confirmed > 1500) { confirmed = Date.now(); await sleep(120); await page.keyboard.press('Enter') } }
        const f = await page.evaluate((b) => ({ was: (window.__was = document.activeElement === document.body ? window.__was : (document.activeElement?.className || document.activeElement?.tagName) + ':' + (document.activeElement?.textContent || '').trim().slice(0, 30)), body: document.activeElement === document.body || !document.activeElement, chip: document.activeElement?.classList.contains('branch-chip') ?? false, name: document.querySelector('#branchLine .branch-chip .ellipsis')?.textContent, ready: !document.querySelector('#branchLine .branch-chip')?.matches('[disabled],[aria-disabled="true"]') }), before)
        last = f
        const ov = await page.evaluate(() => document.querySelector('.overlay')?.textContent.trim().slice(0, 160)); if (ov && !seen.includes(ov)) seen.push(ov)
        if (f.body && !bodyAt) bodyAt = Date.now()
        if (!f.body) bodyAt = 0
        if (bodyAt) { if (process.env.CHIP_DEBUG) console.log('FLOG', (await page.evaluate(() => window.__flog.splice(0))).slice(-6).join('\n   ')); where = `the page body (it was on ${f.was}; overlay ${await page.evaluate(() => !!document.querySelector('.overlay'))}, menu ${await page.evaluate(() => !!document.querySelector('.menu'))})`; break }
        if (f.name !== before && f.ready && f.chip) { done = true; break }
        await sleep(30)
      }
      // the first switch went through the Checkout-with-changes dialog; its stash may not come back cleanly. Clean the
      // temporary repository so the other switches are plain ones (the dialog's focus was checked once above)
      if (i === 0) { for (const a of [['reset', '-q', '--hard'], ['clean', '-qfd'], ['stash', 'clear']]) execFileSync('git', a, { cwd: repo }); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await sleep(1500) }
      if (where) { lost++; failC(`R9-chipfocus switch ${i + 1}: the focus fell to ${where}`) } else if (!done) failC(`R9-chipfocus switch ${i + 1}: the switch did not end on the branch button (${before} -> ${last?.name}, ready ${last?.ready}, focus on the button ${last?.chip}, was ${last?.was}; picked ${picked}; dialogs ${seen.join(' // ')}; ${await page.evaluate(() => [...document.querySelectorAll('.toast, .toasts *')].map((e) => e.textContent.trim()).filter(Boolean).slice(-2).join(' / ').slice(0, 300))})`); else ok++
    }
    slowState = null
    console.log('CHIPFOCUS', ok, 'of 20 kept the focus,', lost, 'lost it')
  }
  if (want('keys')) {
    const bad = []
    for (const [label, sel] of [['graph', '#main .commit-row[data-hash]'], ['branches', '#side .item']]) {
      const info = await page.evaluate((s) => { const rows = [...document.querySelectorAll(s)]; return { n: rows.length, stops: rows.filter((r) => r.tabIndex === 0).length, roles: rows.filter((r) => r.getAttribute('role')).length, names: rows.filter((r) => (r.getAttribute('aria-label') || '').trim()).length } }, sel)
      if (!info.n) { bad.push(`${label}: no rows`); continue }
      if (info.stops !== 1) bad.push(`${label}: ${info.stops} Tab stops (want 1)`)
      if (info.roles < info.n) bad.push(`${label}: ${info.n - info.roles} rows without a role`)
      if (info.names < info.n) bad.push(`${label}: ${info.n - info.names} rows without a name`)
      await page.evaluate((s) => [...document.querySelectorAll(s)].find((r) => r.tabIndex === 0)?.focus(), sel)
      const first = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '')
      await page.keyboard.press('ArrowDown'); await sleep(300)
      const second = await page.evaluate((s) => document.activeElement?.matches?.(s) ? document.activeElement.getAttribute('aria-label') : null, sel)
      if (!second || second === first) bad.push(`${label}: ArrowDown does not move the focus to the next row`)
      await page.keyboard.down('Shift'); await page.keyboard.press('F10'); await page.keyboard.up('Shift'); await sleep(400)
      if (!(await page.$('.menu'))) bad.push(`${label}: Shift+F10 opens no menu`)
      await page.keyboard.press('Escape'); await sleep(300)
      if (await page.$('.menu')) await page.keyboard.press('Escape')
      if (label === 'graph') {
        await page.evaluate((s) => [...document.querySelectorAll(s)].find((r) => r.tabIndex === 0)?.focus(), sel)
        await page.keyboard.press('Enter'); await sleep(900)
        if (!(await page.$('.sheet.dock, .commit-inline'))) bad.push('graph: Enter opens no details')
        await page.keyboard.press('Escape'); await sleep(400)
        // Tab from the graph bar reaches the rows (it went to the page body before)
        await page.evaluate(() => document.querySelector('.history-bar .density-btn, .history-bar button:last-of-type')?.focus())
        await page.keyboard.press('Tab'); await sleep(200)
        const onRow = await page.evaluate(() => !!document.activeElement?.closest?.('.commit-row, .graph-head, #main'))
        if (!onRow) bad.push('graph: Tab after the graph bar leaves the graph')
      }
    }
    if (bad.length) (checkFails.push(`R6-27: ${bad.join('; ')}`), console.log('CHECK FAIL R6-27', bad.join('; '))); else console.log('CHECK ok R6-27 graph rows and branches: one stop, arrows, Enter, Shift+F10, names and roles')
  }
  if (want('phonefit') && VW <= 820) {
    // round 5, point 6 (run at 390x844 with the usual branch name)
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    // 6. phone: the graph starts no lower than 276 px, and every control in the header, toolbar, tabs and graph bar is a 40 px target
    const phone = await page.evaluate(() => {
      const first = document.querySelector('.commit-row')?.getBoundingClientRect().top ?? 9999
      const small = []
      for (const e of document.querySelectorAll('header button, header select, #toolbar button, #tabs [role=tab], #tabs button, .history-bar button, .history-bar input')) {
        const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || r.right < 0 || r.left > innerWidth) continue
        // the target may be larger than the look (a transparent ::before): what a finger hits counts
        const hit = (x, y) => { const t = document.elementFromPoint(x, y); return t && (t === e || e.contains(t)) }
        const cx = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), cy = r.top + r.height / 2
        if (r.height < 39.5 && !(hit(cx, cy - 19.5) && hit(cx, cy + 19.5))) small.push(`${(e.getAttribute('aria-label') || e.title || e.textContent || e.className).trim().slice(0, 20)} ${Math.round(r.height)}px`)
      }
      return { first: Math.round(first), small }
    })
    {
      const lim56 = VW <= 340 ? 315 : 276 /* round 9i, item 5: at 320 px the tabs take one row more, the same limit as R9-first */; if (phone.first > lim56) fail(`R5-6. phone: the graph starts at ${phone.first} px (no lower than ${lim56})`); else ok(`R5-6. graph starts at ${phone.first} px`)
      if (phone.small.length) fail('R5-6. phone targets under 40 px: ' + phone.small.slice(0, 8).join(', ')); else ok('R5-6. 40 px targets')
    }
  }
  if (want('checks')) {
    // round 4 checks: each pushes a failure; the run exits 1 if any failed
    const fail = (m) => (checkFails.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    // ---- round 5 checks (points 3, 5, 6, 7, 10 of the scoring) ----
    {
      // 7. names, roles and states: every visible control has a name; the main tabs are a tab list with one selected tab; segmented parts say pressed
      const a11y = await page.evaluate(() => {
        const out = []
        const named = (e) => (e.getAttribute('aria-label') || '').trim() || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent.trim()) || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.textContent.trim()) || e.closest('label')?.textContent.trim() || (e.title || '').trim() || (e.dataset.tip || '').trim() || (e.matches('button, [role=tab]') && e.textContent.trim())
        for (const e of document.querySelectorAll('button, input:not([type=hidden]), select, textarea, [role=tab]')) {
          const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue
          if (!named(e)) out.push('no name: ' + e.tagName.toLowerCase() + '.' + [...e.classList].slice(0, 2).join('.'))
        }
        const list = document.querySelector('#tabs')
        if (list?.getAttribute('role') !== 'tablist') out.push('main tabs are not a tablist')
        const tabs = [...(list?.querySelectorAll('.tab') || [])]
        if (!tabs.length || tabs.some((t) => t.getAttribute('role') !== 'tab')) out.push('a main tab has no tab role')
        if (tabs.filter((t) => t.getAttribute('aria-selected') === 'true').length !== 1) out.push('not exactly one selected tab')
        for (const b of document.querySelectorAll('.segmented > button')) if (!b.hasAttribute('aria-pressed')) { out.push('segmented part without aria-pressed: ' + b.textContent.trim()); break }
        if (!document.querySelector('#toasts[aria-live], #toasts[role=status]')) out.push('toasts are not announced')
        return out
      })
      if (a11y.length) fail('R5-7. ' + a11y.slice(0, 8).join('; ')); else ok('R5-7. names, tab roles, pressed states, announced toasts')
      // 7. arrow keys move between the main tabs
      // round 6, item 25: every tab with ArrowRight, ArrowLeft, Home and End (real key presses; the tabs may be on two rows)
      const keys = await (async () => {
        const where = () => page.evaluate(() => { const tabs = [...document.querySelectorAll('#tabs .tab')]; return { n: tabs.length, focus: tabs.indexOf(document.activeElement), sel: tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'), body: document.activeElement === document.body } })
        const press = async (k) => { await page.keyboard.press(k); await sleep(450); return where() }
        await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus())
        let w = await press('Home')
        const bad = []
        if (w.focus !== 0 || w.sel !== 0) bad.push(`Home: focus ${w.body ? 'body' : w.focus}, selected ${w.sel}`)
        w = await press('Home') // Home on the first tab, already chosen
        if (w.focus !== 0) bad.push(`Home on the first tab: focus ${w.body ? 'body' : w.focus}`)
        for (let k = 1; k < w.n; k++) { const x = await press('ArrowRight'); if (x.focus !== k || x.sel !== k) bad.push(`ArrowRight to ${k}: focus ${x.body ? 'body' : x.focus}, selected ${x.sel}`) }
        w = await press('ArrowRight'); if (w.focus !== 0) bad.push(`ArrowRight from the last: focus ${w.focus}`)
        w = await press('End'); if (w.focus !== w.n - 1 || w.sel !== w.n - 1) bad.push(`End: focus ${w.focus}`)
        for (let k = w.n - 2; k >= 0; k--) { const x = await press('ArrowLeft'); if (x.focus !== k || x.sel !== k) bad.push(`ArrowLeft to ${k}: focus ${x.body ? 'body' : x.focus}, selected ${x.sel}`) }
        await page.evaluate(() => [...document.querySelectorAll('#tabs .tab')].find((t) => /Graph/.test(t.textContent))?.click())
        await sleep(500)
        return bad.slice(0, 6).join('; ')
      })()
      if (keys) fail('R5-7. ' + keys); else ok('R5-7. arrow keys on the tabs')
      await until(() => page.$$eval('.commit-row', (r) => r.length > 8), 'graph after the tab keys').catch(() => {})
      // 5. type, weight, radius, padding and gap of everything on screen are inside the reduced sets
      const values = await page.evaluate(scanValues, SETS)
      if (values.length) fail('R5-5. values outside the sets: ' + values.slice(0, 8).map((v) => `${v.what} ${v.value} (${v.sel[0]})`).join(', ')); else ok('R5-5. values inside the reduced sets')
      // 3. one door: no settings button in the header or toolbar beside the Settings tab
      const doors = await page.evaluate(() => [...document.querySelectorAll('header button, #toolbar button, #branchLine button')].filter((b) => /settings/i.test((b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.dataset.tip || ''))).map((b) => b.title || b.getAttribute('aria-label')))
      if (doors.length) fail('R5-3. Settings has a second door: ' + doors.join(', ')); else ok('R5-3. one door to Settings')
      // 10. nothing lost: every command of main's palette, every main tab and every toolbar action is on the branch
      const MAIN_TABS = ['Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings', 'Repo Overview']
      const MAIN_OPS = ['fetch', 'pull', 'push', 'stash', 'refresh', 'undo']
      const MAIN_COMMANDS = ['Fetch all', 'Repo Overview', 'Pull with rebase', 'Stash changes', 'Switch branch…', 'New branch…', 'Merge request…', 'Go to the checked-out commit', 'Search commits', 'Undo the last action', 'Undo history: go back to any earlier point', 'Refresh', 'Keyboard shortcuts', 'Show git commands']
      const have = await page.evaluate(async () => {
        const tabs = [...document.querySelectorAll('#tabs .tab')].map((t) => (t.querySelector('.tab-t, .rov-nav-t, span:not(.badge):not(.tb-changes)')?.textContent || t.textContent).replace(/\s*\d+\s*$/, '').trim())
        const ops = [...document.querySelectorAll('#toolbar [data-op]')].map((b) => b.dataset.op)
        const pal = [...document.querySelectorAll('#toolbar button')].find((b) => /^Commands/.test(b.title || b.dataset.tip || b.getAttribute('aria-label') || ''))
        pal?.click(); await new Promise((r) => setTimeout(r, 400))
        const cmds = [...document.querySelectorAll('.pal-item')].map((i) => i.textContent.trim())
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        document.querySelector('.overlay')?.remove()
        return { tabs, ops, cmds }
      })
      const lost = [...MAIN_TABS.filter((t) => !have.tabs.some((x) => x.startsWith(t))).map((t) => 'tab ' + t), ...MAIN_OPS.filter((o) => !have.ops.includes(o)).map((o) => 'toolbar ' + o), ...MAIN_COMMANDS.filter((c) => !have.cmds.some((x) => x.includes(c))).map((c) => 'command ' + c)]
      if (lost.length) fail('R5-10. lost from main: ' + lost.join(', ')); else ok(`R5-10. all ${MAIN_TABS.length} tabs, ${MAIN_OPS.length} toolbar actions and ${MAIN_COMMANDS.length} commands of main are here`)
    }
    const contrastOf = () => page.evaluate(() => {
      const e = document.querySelector('#__probe'); const cs = getComputedStyle(e); const p = window.__pc
      const L = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] }
      const a = L(p(cs.color)), b = L(p(cs.backgroundColor)); return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2)
    })
    // 1. a solid red button keeps readable text on hover
    await page.evaluate(() => document.querySelector('header').append(Object.assign(document.createElement('button'), { id: '__probe', className: 'btn danger solid', textContent: 'Delete branch' })))
    await page.mouse.move(0, 0); await sleep(250)
    const rest = await contrastOf()
    await page.hover('#__probe'); await sleep(250)
    const hover = await contrastOf()
    if (process.env.CLOSEUPS) { const b = await page.$eval('#__probe', (e) => { const r = e.getBoundingClientRect(); return { x: r.x - 12, y: r.y - 10, width: r.width + 24, height: r.height + 20 } }); await page.screenshot({ path: path.join(OUT, 'closeup-red-hover.png'), clip: b }) }
    if (hover < 4.5 || hover < rest - 1) fail(`1. solid red button: text ${rest}:1 at rest, ${hover}:1 on hover`); else ok(`1. solid red ${rest} → ${hover}`)
    await page.evaluate(() => document.querySelector('#__probe').remove())
    // 3. disabled is clear for every button kind: its own shape, quiet text at full opacity, a no-entry cursor (round 9q, item 17: no dashed box)
    const kinds = ['btn', 'btn sm', 'btn primary', 'btn sm primary', 'btn danger', 'btn danger solid', 'btn sm ai-gen', 'icon-btn', 'hunk-btn']
    // the real themes: Orca passes its colours as --orca-* variables and the page picks light or dark from them
    const setTheme = async (light) => {
      await page.evaluate((light) => { const st = document.documentElement.style; for (const [k, v] of [['--orca-background', '#ffffff'], ['--orca-foreground', '#1f2328']]) light ? st.setProperty(k, v) : st.removeProperty(k) }, light)
      await until(() => page.evaluate((light) => document.documentElement.classList.contains('light') === light, light), light ? 'light theme' : 'dark theme')
      await sleep(150)
    }
    const startedLight = await page.evaluate(() => document.documentElement.classList.contains('light'))
    for (const light of [false, true]) {
      await setTheme(light)
      const r = await page.evaluate((kinds, light) => {
        const box = document.querySelector('#toolbar')
        const out = []
        for (const k of kinds) {
          const b = Object.assign(document.createElement('button'), { className: k + ' __dis', textContent: 'Merge', disabled: true })
          box.append(b)
          const cs = getComputedStyle(b)
          if (cs.borderTopStyle === 'dashed' || cs.cursor !== 'not-allowed' || parseFloat(cs.opacity) < 1) out.push(`${k} (${light ? 'light' : 'dark'}: ${cs.borderTopStyle}, ${cs.cursor})`)
        }
        if (!window.__keepDis) document.querySelectorAll('.__dis').forEach((b) => b.remove())
        return out
      }, kinds, light)
      if (r.length) fail('3. disabled not clear: ' + r.join(', ')); else ok(`3. disabled ${light ? 'light' : 'dark'}`)
      if (process.env.CLOSEUPS) {
        await page.evaluate((kinds) => { const row = Object.assign(document.createElement('div'), { id: '__disrow' }); row.style.cssText = 'position:fixed;left:10px;top:200px;z-index:99;display:flex;flex-wrap:wrap;gap:8px;padding:12px;width:360px;background:var(--surface)'; for (const k of kinds) { const on = Object.assign(document.createElement('button'), { className: k, textContent: k.includes('icon') ? '' : 'Merge' }); const off = on.cloneNode(true); off.disabled = true; if (k.includes('icon')) on.textContent = off.textContent = '⟳'; row.append(on, off) } document.body.append(row) }, kinds)
        const b = await page.$eval('#__disrow', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })
        await page.screenshot({ path: path.join(OUT, `closeup-disabled-${light ? 'light' : 'dark'}.png`), clip: b })
        await page.evaluate(() => document.getElementById('__disrow').remove())
      }
    }
    await setTheme(startedLight)
    // 9. the commit box fits the phone with a long branch name, and with "Push 1 commit"
    const commitFits = async (label) => {
      for (const w of [320, 360, 390]) {
        await page.setViewport({ width: w, height: 760 }); await sleep(300)
        const r = await page.evaluate(() => {
          const box = document.querySelector('.commit-box'); if (!box) return 'no commit box'
          const over = [...box.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1 }).map((e) => String(e.textContent || e.className).trim().slice(0, 20))
          return over.length ? 'past the edge: ' + [...new Set(over)].slice(0, 4).join(', ') : ''
        })
        if (r) fail(`9. commit box at ${w}px (${label}): ${r}`); else ok(`9. commit box ${w} ${label}`)
      }
    }
    await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => /Commit/.test(t.textContent))?.click())
    await until(() => page.$('.commit-box'), 'commit box')
    await commitFits('changes')
    // 5. phone diff bar: nothing runs into anything
    await page.setViewport({ width: 390, height: 844 }); await sleep(300)
    await clickText('.changes-list .item', 'filters.ts')
    await until(() => page.$('.dv-bar'), 'diff bar')
    await page.evaluate(() => [...document.querySelectorAll('.dv-bar .segmented button')].find((b) => b.textContent.trim() === 'Split')?.click())
    await sleep(400)
    const bar = await page.evaluate(() => {
      const bar = document.querySelector('.dv-bar'); const bb = bar.getBoundingClientRect()
      const items = [...bar.querySelectorAll(':scope > *, :scope > .dv-open-slot > *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && !e.classList.contains('grow') && !e.classList.contains('dv-open-slot') })
      const out = []
      for (let i = 0; i < items.length; i++) { const a = items[i].getBoundingClientRect(); if (a.right > bb.right + 1) out.push(items[i].textContent.trim().slice(0, 12) + ' past the edge')
        if (items[i].scrollWidth > items[i].clientWidth + 1) out.push(items[i].textContent.trim().slice(0, 12) + ' spills out of its box')
        for (let j = i + 1; j < items.length; j++) { const b = items[j].getBoundingClientRect(); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > -4 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${items[i].textContent.trim().slice(0, 12)} × ${items[j].textContent.trim().slice(0, 12)}`) } }
      return out
    })
    if (bar.length) fail('5. diff bar at 390px: ' + bar.join(', ')); else ok('5. diff bar')
    // 2. a tab row scrolled by hand stays put through a redraw (a file count change), and so does the toolbar
    await page.keyboard.press('Escape').catch(() => {})
    const before = await page.evaluate(() => { const n = document.querySelector('#tabs'), tb = document.querySelector('#toolbar'); n.scrollLeft = n.scrollWidth; tb.scrollLeft = tb.scrollWidth; return [n.scrollLeft, tb.scrollLeft] })
    writeFileSync(path.join(root, 'code', 'acme-web', 'src', 'new-note.md'), 'a new file\n')
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true })))
    await until(() => page.evaluate(() => /4/.test(document.querySelector('.tab .badge.tb-changes')?.textContent || '')), 'Commit count changes to 4', 15000).catch(() => fail('2. the Commit count did not change after a new file'))
    await sleep(500)
    const after = await page.evaluate(() => [document.querySelector('#tabs').scrollLeft, document.querySelector('#toolbar').scrollLeft])
    if (Math.abs(after[0] - before[0]) > 2) fail(`2. tab row jumped from ${before[0]} to ${after[0]} on a redraw`); else ok('2. tabs kept')
    if (Math.abs(after[1] - before[1]) > 2) fail(`2. toolbar jumped from ${before[1]} to ${after[1]} on a redraw`); else ok('2. toolbar kept')
    // 9 again, with nothing left to commit: "Push 1 commit"
    execFileSync('git', ['add', '-A'], { cwd: path.join(root, 'code', 'acme-web') })
    execFileSync('git', ['commit', '-qm', 'wip: everything'], { cwd: path.join(root, 'code', 'acme-web') })
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true })))
    await until(() => page.evaluate(() => /Push|Publish/.test(document.querySelector('.commit-box')?.textContent || '')), 'Push N commits in the commit box', 15000).catch(() => fail('9. no Push button in the commit box after committing'))
    await commitFits('push')
    // put the changes back for the views after this one
    execFileSync('git', ['reset', '-q', 'HEAD~1'], { cwd: path.join(root, 'code', 'acme-web') })
    await page.setViewport({ width: VW, height: VH })
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true })))
    await sleep(1500)
    if (process.env.DBG) console.log('DBG', await page.evaluate(() => { let e = document.querySelector('.commit-box textarea'), o = []; while (e && e !== document.body) { const cs = getComputedStyle(e); o.push(String(e.className || e.tagName).slice(0, 24) + ':' + Math.round(e.getBoundingClientRect().width) + ':' + cs.display + ':' + cs.minWidth); e = e.parentElement } return o.join(' < ') }))
  }
  if (want('headerfit')) {
    // header at every width: no two controls overlap, and the branch name keeps room
    const bad = []
    for (let w = 760; w <= 1500; w += 20) {
      await page.setViewport({ width: w, height: 800 })
      await sleep(120)
      const measure = () => page.evaluate(() => {
        const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && getComputedStyle(e).visibility !== 'hidden' }
        const items = [document.querySelector('#repoBtn'), ...document.querySelectorAll('#branchLine > *, #toolbar > button')].filter((e) => e && vis(e))
        const out = []
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
          const a = items[i].getBoundingClientRect(), b = items[j].getBoundingClientRect()
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${(items[i].textContent || items[i].className).trim().slice(0, 14)} × ${(items[j].textContent || items[j].className).trim().slice(0, 14)}`)
        }
        const chip = document.querySelector('#branchLine .branch-chip')
        const name = chip?.querySelector('.ellipsis') || chip
        if (!chip || !vis(chip) || name.getBoundingClientRect().width < 40) out.push('branch name hidden')
        // round 6, item 15: all nine tabs in view, on at most two rows, none cut, the row never scrolls sideways
        const tabs = [...document.querySelectorAll('#tabs .tab')].filter(vis)
        if (tabs.length < 9) out.push(`only ${tabs.length} tabs shown`)
        for (const e of tabs) { const b = e.getBoundingClientRect(); if (b.right > innerWidth + 0.5 || b.left < -0.5) out.push(`tab ${e.textContent.trim().slice(0, 14)} outside`); if (e.scrollWidth > e.clientWidth + 1) out.push(`tab ${e.textContent.trim().slice(0, 14)} cut`) }
        const rows = new Set(tabs.map((e) => Math.round(e.getBoundingClientRect().top / 8)))
        if (rows.size > 2) out.push(`tabs on ${rows.size} rows`)
        const nav = document.querySelector('#tabs'); if (nav && nav.scrollWidth > nav.clientWidth + 1) out.push('tab row scrolls sideways')
        for (const e of items) if (e.getBoundingClientRect().right > innerWidth + 1 && !['auto', 'scroll'].includes(getComputedStyle(e.parentElement).overflowX)) out.push(`${(e.textContent || '').trim().slice(0, 14)} past the edge`)
        return out
      })
      // the header fits itself over a few frames after a resize (a slow machine: up to 600 ms more)
      let r = await measure(); if (r.length) { await sleep(600); r = await measure() }
      if (r.length) bad.push(`${w}: ${r.join(', ')}`), checkFails.push(`4. header at ${w}px: ${r.join(', ')}`)
    }
    console.log('HEADERFIT', process.env.LOCALE || 'en', bad.length ? bad.join(' | ') : 'ok')
  }
  if (want('panel')) await shot('panel')
  if (want('scrolled')) {
    // the phone rows scrolled part way: the fades show there is more on both sides
    await page.evaluate(() => { for (const [sel, x] of [['#toolbar', 140], ['#tabs', 160]]) { const e = document.querySelector(sel); if (e) e.scrollLeft = x } })
    await sleep(400)
    await shot('scrolled')
    await page.evaluate(() => { for (const sel of ['#toolbar', '#tabs']) { const e = document.querySelector(sel); if (e) e.scrollLeft = 0 } })
  }

  if (want('graph')) {
    await clickText('.commit-row', 'Merge branch')
    await until(() => page.evaluate(() => [...document.querySelectorAll('.sheet, .inline-body')].some((e) => e.textContent.includes('payment'))), 'commit details') // docked from 1000 px, inline or a sheet below (round 9i, item 5)
    await shot('graph')
    await page.keyboard.press('Escape')
  }
  if (want('menu')) {
    // the branch menu: right-click a branch in the graph's sidebar
    await page.evaluate(() => [...document.querySelectorAll('#side .item')].find((x) => x.textContent.trim().startsWith('main'))?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 140, clientY: 200 })))
    await until(() => page.$('.menu').then(Boolean), 'menu')
    await shot('menu')
    await page.keyboard.press('Escape')
  }
  if (want('dialog')) {
    await page.evaluate(() => [...document.querySelectorAll('#side .item')].find((x) => x.textContent.trim().startsWith('main'))?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 140, clientY: 200 })))
    await clickText('.menu button', 'Merge request')
    await clickText('.menu button', 'feature/search-filters → main')
    await until(() => page.$('.mr-dialog').then(Boolean), 'MR dialog')
    await sleep(1500)
    await shot('dialog')
    await page.keyboard.press('Escape')
  }
  const headerOnly = ONLY && ONLY.every((v) => v === 'headerfit' || v === 'phonefit' || v === 'tour' || v === 'states' || v === 'outside' || v === 'focus' || v === 'keys' || v === 'sidekeys' || v === 'tips' || v === 'langlate' || v === 'chipfocus' || v === 'alldialogs' || v === 'r9cb' || v === 'r9f' || v === 'r9hkb' || v === 'r9hsel' || v === 'r9hscale' || v === 'r9hbig') // the header check needs no other view (and its tab names are translated)
  if (!headerOnly) {
    await clickTab('Commit')
    await until(() => page.$$eval('.changes-list .item', (r) => r.length >= 3), 'changes listed')
    await sleep(400)
    density.changes = await capacity('.changes-list .item')
  }
  if (want('commit')) {
    await clickText('.changes-list .item', 'filters.ts')
    await until(() => page.$('.diff-pane .dv .l').then(Boolean), 'diff shown')
    await page.$eval('.commit-box textarea', (t) => ((t.value = 'feat(search): in-stock filter and sort order'), t.dispatchEvent(new Event('input', { bubbles: true }))))
    await shot('commit')
  }
  if (want('merge-request')) {
    await clickTab('MR / PR')
    await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'merge requests listed')
    await clickText('.review-row', 'price, brand and stock')
    await until(() => page.$eval('.mr-detail .mrd-thread', (t) => t.textContent.includes('sorted by result count')).catch(() => false), 'detail page')
    await shot('merge-request')
    await page.keyboard.press('Escape')
  }
  if (want('pipeline')) {
    await clickTab('Graph')
    await until(() => page.$('.ci.ci-failed').then(Boolean), 'CI badge')
    await page.$eval('.ci.ci-failed', (b) => b.click())
    await until(() => page.$$eval('.pipe-row', (r) => r.length >= 2), 'pipelines')
    await clickText('.pipe-row', '#318')
    await until(() => page.$('.pipe-failed').then(Boolean), 'failed jobs')
    await clickText('.pipe-failed .btn', 'Show the error')
    await until(() => page.$('.pipe-log .pl.cur').then(Boolean), 'error line')
    await shot('pipeline')
    await page.keyboard.press('Escape')
  }
  if (want('r9jfocus')) {
    // round 9j, item 15: real mouse clicks (page.mouse) and keys; after each the focus is in the region that was used (or
    // the dialog or sheet it opened), never the page's first control, and after a mouse click no ring shows except in
    // a text field
    const REG = '.overlay, .sheet, .menu, header, #tabs, #side, #sidebar, #banner, #main'
    const bad = []
    const where = (sel, pick) => page.evaluate((sel, pick, REG) => {
      const els = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight })
      const e = pick === 'last' ? els.at(-1) : els[pick || 0]
      if (!e) return null
      e.scrollIntoView({ block: 'nearest' })
      const r = e.getBoundingClientRect(); const reg = e.closest(REG)
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, reg: reg ? (reg.id ? '#' + reg.id : reg.matches('.sheet') ? '.sheet' : reg.matches('header') ? 'header' : reg.className.split(' ')[0]) : 'body', name: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24) }
    }, sel, pick, REG)
    const judge = async (what, w, mouse) => {
      await sleep(900)
      const f = await page.evaluate((REG) => {
        const a = document.activeElement
        if (!a || a === document.body) return { none: true }
        const reg = a.closest(REG)
        const first = [...document.querySelectorAll('button, a[href], input, [tabindex="0"]')].find((x) => x.getBoundingClientRect().width > 0)
        return { reg: reg ? (reg.id ? '#' + reg.id : reg.matches('.sheet') ? '.sheet' : reg.matches('header') ? 'header' : reg.className.split(' ')[0]) : 'body', ring: a.matches(':focus-visible'), field: a.matches('input:not([type=checkbox]):not([type=radio]), textarea, select'), first: a === first, name: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 24) }
      }, REG)
      const opened = ['.overlay', '.sheet', '.menu'].includes(f.reg)
      if (f.none) return
      if (f.first && w.reg !== 'header') bad.push(`${what}: focus went to the page's first control "${f.name}"`)
      else if (f.reg !== w.reg && !opened && !(w.reg === '.sheet' && ['#main', '#side', '#tabs'].includes(f.reg))) bad.push(`${what}: used ${w.reg} "${w.name}", focus in ${f.reg} "${f.name}"`)
      if (mouse && f.ring && !f.field) bad.push(`${what}: a ring on "${f.name}" after a mouse click`)
    }
    const mclick = async (what, sel, pick) => { const w = await where(sel, pick); if (!w) return console.log('R9J-15 note: not found', what); await page.mouse.click(w.x, w.y); await judge(what, w, true) }
    const key = async (what, k, sel) => { const w = sel ? await where(sel) : { reg: '#main', name: '' }; await page.keyboard.press(k); await judge(what, w, false) }
    const tab = (id) => page.$eval(`.tab[data-tab=${id}]`, (b) => b.click()).catch(() => {})
    await tab('history'); await sleep(800)
    await mclick('graph: a commit', '#main .commit-row:not(.selected):not(:has(.ref))', 1)
    await mclick('graph: close the details', '.sheet .sheet-close, .inline-detail .icon-btn[aria-label="Close"], .inline-head .icon-btn:last-child')
    await mclick('tabs: Commit', '.tab[data-tab=changes]')
    await sleep(600)
    await mclick('commit: stage a file', '#main .changes-list .item [aria-label^="Stage"]')
    await mclick('commit: unstage it', '#main .changes-list .item [aria-label^="Unstage"]')
    await mclick('commit: a file', '#main .changes-list .item', 0)
    await mclick('commit: close the diff', '.diff-pane .icon-btn[aria-label="Close"], .sheet .sheet-close')
    await mclick('tabs: MR / PR', '.tab[data-tab=reviews]')
    await sleep(1500)
    await mclick('MR: open one', '#main .review-row', 0)
    await sleep(1200)
    await mclick('MR: close it', '.sheet .sheet-close, .sheet [aria-label="Close"]')
    await mclick('tabs: Pipelines', '.tab[data-tab=pipelines]')
    await sleep(1500)
    await mclick('pipelines: open one', '#main .pipe-row', 0)
    await sleep(1200)
    await key('pipelines: Escape closes it', 'Escape')
    await mclick('tabs: Settings', '.tab[data-tab=settings]')
    // the keyboard: Tab to a control in the view, Enter, the focus stays in the view (with its ring)
    await tab('changes'); await sleep(800)
    await page.evaluate(() => document.querySelector('#main .changes-list .item [aria-label^="Stage"]')?.focus())
    await key('commit: Enter on Stage', 'Enter', '#main .changes-list .item [aria-label^="Stage"], #main .changes-list .item')
    await page.screenshot({ path: path.join(OUT, `r9j-focus-${VW}.png`) })
    if (bad.length) (checkFails.push(`R9j-15 ${VW}x${VH}: ${bad.slice(0, 8).join('; ')}`), console.log('CHECK FAIL R9j-15', VW, bad.slice(0, 8).join('; ')))
    else console.log(`CHECK ok R9j-15 ${VW}x${VH} after each mouse click and key the focus stays in the region used, no stray ring`)
  }
  if (want('r9k')) {
    // Round 9k: the checks that need clicks and keys. Every picture also runs r9kLook.
    const bad = []
    const say = (m) => (bad.push(m), console.log('CHECK FAIL', m))
    const tabEl = (k) => page.evaluateHandle((k) => document.querySelector(`#tabs .tab[data-tab="${k}"]`) || [...document.querySelectorAll('#tabs .tab')].find((x) => x.dataset.id === k), k)
    const goTab = async (label) => { await clickText('#tabs .tab', label); await sleep(900) }
    // 1, 10, 4, 17: open a commit with the mouse (the long one with LONG_TITLE)
    await goTab('Graph')
    await until(() => page.$$eval('#main .commit-row', (r) => r.length > 3), 'graph rows')
    const row = await page.evaluate(() => { const r = [...document.querySelectorAll('#main .commit-row')].find((x) => /keep every chosen filter/.test(x.textContent)) || [...document.querySelectorAll('#main .commit-row')].find((x) => !x.querySelector('.ref')); r.scrollIntoView({ block: 'center' }); const b = r.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 200), y: b.top + b.height / 2 } })
    await page.mouse.click(row.x, row.y)
    await sleep(1500)
    await page.screenshot({ path: path.join(OUT, `r9k-commit-${VW}.png`) })
    const det = await page.evaluate(() => { const d = [...document.querySelectorAll('.commit-inline, .sheet.dock, .sheet')].find((e) => e.getClientRects().length); if (!d) return null; const r = d.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight } })
    if (!det) say(`R9k-17 ${VW}x${VH}: no details opened`)
    else if (det.top > det.h - 40 || det.bottom < 40) say(`R9k-17 ${VW}x${VH}: the details start at ${Math.round(det.top)} px, out of sight (window ${det.h} px)`)
    else console.log(`CHECK ok R9k-17 ${VW}x${VH} the details start in sight (${Math.round(det.top)} px)`)
    if (process.env.LONG_TITLE) {
      const whole = await page.evaluate(() => { const want = [...document.querySelectorAll('#main .commit-row')].map((x) => x.querySelector('.commit-subject, .subject')?.title || '').find((t) => /keep every chosen filter/.test(t)) || ''; const d = [...document.querySelectorAll('.commit-inline, .sheet.dock, .sheet')].find((e) => e.getClientRects().length); if (!d) return 'none'; const els = [...d.querySelectorAll('*')].filter((e) => e.childNodes.length && [...e.childNodes].every((n) => n.nodeType === 3) && /keep every chosen filter/.test(e.textContent)); const ok = els.some((e) => e.textContent.trim().length >= 250 && e.scrollWidth <= e.clientWidth + 1 && e.getClientRects().length); return ok ? '' : els.map((e) => e.textContent.trim().length + ':' + e.scrollWidth + '/' + e.clientWidth).join(' ') || 'not shown' })
      if (whole) say(`R9k-10 ${VW}x${VH}: the long subject cannot be read in full in the details (${whole})`)
      else console.log(`CHECK ok R9k-10 ${VW}x${VH} the whole subject shows, wrapped`)
    }
    for (let i = 0; i < 3 && (await page.$('.sheet, .commit-inline')); i++) { await page.keyboard.press('Escape'); await sleep(300) }
    // 8: Enter and Space on every button of every view do what a click does: no container swallows them
    const keySweep = async (view) => page.evaluate((view) => {
      const out = []
      const btns = [...document.querySelectorAll('#main button, .sheet button')].filter((b) => !b.disabled && b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').slice(0, 80)
      for (const b of btns) for (const key of ['Enter', ' ']) {
        let atTarget = null
        const own = (e) => { atTarget = e.defaultPrevented }
        const last = (e) => { if (e.target === b && e.defaultPrevented && !atTarget) out.push(`${view}: "${(b.getAttribute('aria-label') || b.title || b.textContent).trim().slice(0, 30)}" (${key === ' ' ? 'Space' : key})`); e.stopImmediatePropagation() }
        b.addEventListener('keydown', own)
        addEventListener('keydown', last, { once: true })
        const realClick = b.click
        b.click = () => {} // only the key's way is under test: nothing runs
        try { b.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : 'Enter', bubbles: true, cancelable: true })) } finally { b.click = realClick; b.removeEventListener('keydown', own); removeEventListener('keydown', last) }
      }
      return [...new Set(out)]
    }, view)
    for (const [label, view] of [['Commit', 'Commit'], ['Graph', 'Graph'], ['MR / PR', 'MR list'], ['Pipelines', 'Pipelines'], ['Stash', 'Stash'], ['Worktrees', 'Worktrees'], ['Reflog', 'Reflog'], ['Settings', 'Settings'], ['Repo Overview', 'Repo Overview']]) {
      await goTab(label)
      const got = await keySweep(view)
      for (const g of got) say(`R9k-8 ${VW}x${VH} Enter/Space swallowed: ${g}`)
    }
    if (!bad.some((m) => m.startsWith('R9k-8'))) console.log(`CHECK ok R9k-8 ${VW}x${VH} Enter and Space reach every button of every view`)
    // 15: with nothing staged the question matches the button ("Commit all")
    await goTab('Commit')
    await page.evaluate(() => { const ta = document.querySelector('#main textarea'); ta.value = 'chore: try'; ta.dispatchEvent(new Event('input', { bubbles: true })) })
    await sleep(300)
    const btnText = await page.evaluate(() => { const b = [...document.querySelectorAll('#main button')].find((x) => /^Commit all/.test(x.textContent.trim())); if (b) b.click(); return b ? b.textContent.trim() : '' })
    if (btnText) {
      await until(() => page.$('.overlay .dialog').then(Boolean), 'commit question').catch(() => {})
      await sleep(300)
      const q = await page.evaluate(() => document.querySelector('.overlay .dialog')?.innerText || '')
      if (!/Commit all/.test(q.split('\n')[0] || '')) say(`R9k-15 ${VW}x${VH}: the button says "${btnText}" but the question says "${(q.split('\n')[0] || '').trim()}"`)
      else console.log(`CHECK ok R9k-15 ${VW}x${VH} the question says "${q.split('\n')[0].trim()}"`)
      await page.keyboard.press('Escape'); await sleep(300)
    } else console.log('R9K note: no Commit all button')
    // 2, 7: Settings: "Unsaved changes" only while something is unsaved; a focused segment's ring is whole
    await goTab('Settings')
    await until(() => page.$('.cfg-save').then(Boolean), 'settings')
    const note0 = await page.evaluate(() => document.querySelector('.cfg-save')?.innerText.replace(/Save/g, '').trim())
    await page.evaluate(() => { const i = document.querySelector('.form .cfg-field input'); i.value += ' x'; i.dispatchEvent(new Event('input', { bubbles: true })) })
    await sleep(200)
    const note1 = await page.evaluate(() => document.querySelector('.cfg-save')?.innerText.replace(/Save/g, '').trim())
    if (note0) say(`R9k-2 ${VW}x${VH}: the save bar says "${note0}" with nothing unsaved`)
    if (!/Unsaved changes/.test(note1)) say(`R9k-2 ${VW}x${VH}: the save bar does not say "Unsaved changes" after an edit ("${note1}")`)
    if (!note0 && /Unsaved changes/.test(note1)) console.log(`CHECK ok R9k-2 ${VW}x${VH} the save bar speaks only while something is unsaved`)
    await page.evaluate(() => { const i = document.querySelector('.form .cfg-field input'); i.value = i.value.replace(/ x$/, ''); i.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.evaluate(() => document.querySelector('.cfg-scope .segmented > button')?.focus())
    await page.keyboard.press('Tab')
    const ring = await page.evaluate(() => { const a = document.activeElement; if (!a?.closest('.segmented')) return 'none'; const cs = getComputedStyle(a); return parseFloat(cs.outlineOffset) <= 0 || (cs.zIndex !== 'auto' && +cs.zIndex > 0) ? '' : `offset ${cs.outlineOffset}, z ${cs.zIndex}` })
    if (ring && ring !== 'none') say(`R9k-7 ${VW}x${VH}: the focused segment's ring can hide under its neighbour (${ring})`)
    else console.log(`CHECK ok R9k-7 ${VW}x${VH} a focused segment's ring is whole (${ring || 'ok'})`)
    // 3: no action lost: Use for this repository, edit, delete and new stay one click away in the Global scope
    const acts = await page.evaluate(() => ({ use: [...document.querySelectorAll('button')].some((b) => b.getClientRects().length && /Use for this repository/.test(b.textContent)), edit: !!document.querySelector('[title="Edit profile"], [aria-label="Edit profile"]'), del: !!document.querySelector('[title^="Delete profile"], [aria-label^="Delete profile"]'), add: !!document.querySelector('[title="New profile"], [aria-label="New profile"]') }))
    const lost = Object.entries(acts).filter(([, v]) => !v).map(([k]) => k)
    if (lost.length) say(`R9k-3 ${VW}x${VH}: identity actions not one click away: ${lost.join(', ')}`)
    else console.log(`CHECK ok R9k-3 ${VW}x${VH} every identity action is there`)
    await page.screenshot({ path: path.join(OUT, `r9k-settings-${VW}.png`) })
    // round 9l, item 2: one Identity section (badge, actions and New profile in its head), "Other profiles" only when
    // there are others, nothing lost, with 0, 1 and 3 profiles, in both scopes
    {
      const who = await page.evaluate(() => { const v = (re) => [...document.querySelectorAll('.cfg-field')].find((f) => re.test(f.textContent))?.querySelector('input')?.value || ''; return { name: v(/user\.name|^\s*Name/i), email: v(/user\.email|Email/i) } })
      const sets = { 0: [], 1: [{ id: 'p1', label: '', ...who }], 3: [{ id: 'p1', label: '', ...who }, { id: 'p2', label: 'Work', name: 'Work Person', email: 'work@company.test' }, { id: 'p3', label: 'Client', name: 'Client Person', email: 'client@client.test' }] }
      for (const [n, list] of Object.entries(sets)) for (const sc of [0, 1]) {
        await page.evaluate((l) => localStorage.setItem('gitx.identityProfiles', JSON.stringify(l)), list)
        await goTab('Graph'); await goTab('Settings'); await until(() => page.$('.cfg-save').then(Boolean), 'settings')
        await page.evaluate((i) => document.querySelectorAll('.cfg-scope .segmented > button')[i]?.click(), sc); await sleep(700)
        const v = await page.evaluate(() => {
          const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
          const bad = []
          const grp = document.querySelector('.cfg-group.idp-group')
          if (!grp || !vis(grp.querySelector('[title="New profile"], [aria-label="New profile"]'))) bad.push('New profile is not in the Identity head')
          if ([...document.querySelectorAll('#main *')].some((e) => e.children.length === 0 && vis(e) && e.textContent.trim() === 'Identity profiles')) bad.push('an "Identity profiles" heading')
          for (const hd of document.querySelectorAll('#main .section-head')) { if (!vis(hd)) continue; let nx = hd.nextElementSibling; while (nx && !vis(nx)) nx = nx.nextElementSibling; if (!nx || nx.matches('.section-head, .cfg-group')) bad.push(`"${hd.textContent.trim().slice(0, 30)}" is a heading with nothing under it`) }
          const others = [...document.querySelectorAll('.idp-others')].filter(vis).length, cards = [...document.querySelectorAll('.idp')].filter(vis).length
          if (!!others !== !!cards) bad.push(`"Other profiles" ${others ? 'shows' : 'missing'} with ${cards} other profiles`)
          return { bad, cards, edit: [...document.querySelectorAll('[title="Edit profile"], [aria-label="Edit profile"]')].filter(vis).length, del: [...document.querySelectorAll('[title^="Delete profile"], [aria-label^="Delete profile"]')].filter(vis).length }
        })
        const want = +n === 3 ? 3 : +n === 1 ? 1 : 0
        if (want && (v.edit < want - (v.edit ? 0 : 1) || v.edit !== v.del)) v.bad.push(`edit ${v.edit} / delete ${v.del} for ${n} profiles`)
        if (+n === 3 && v.edit < 2) v.bad.push(`only ${v.edit} profiles can be edited of 3`)
        if (v.bad.length) say(`R9l-2 ${VW}x${VH} ${n} profiles, ${sc ? 'repository' : 'global'} scope: ${v.bad.join('; ')}`)
        else console.log(`CHECK ok R9l-2 ${VW}x${VH} ${n} profiles, ${sc ? 'repository' : 'global'} scope: one Identity section`)
        if (+n === 3) await page.screenshot({ path: path.join(OUT, `r9l-settings-3-${sc ? 'repo' : 'global'}-${VW}.png`) })
      }
      await page.evaluate(() => localStorage.removeItem('gitx.identityProfiles'))
    }
    checkFails.push(...bad)
  }
  if (want('r9igraph')) {
    // round 9i, item 1: the graph drawn in the two places that draw it (the Graph tab, a branch's history); every picture
    // runs R9i-1 (size, row height, the dot, no gap between rows). commitList() draws one too, but nothing calls it
    await clickTab('Graph')
    await until(() => page.$$eval('svg.graph', (s) => s.length > 3), 'graph')
    await sleep(400)
    // round 9j, item 7: no date hint on a fresh page, nor once the list has rested after scrolling
    const hint = () => page.evaluate(() => { const c = document.querySelector('.date-float'); return c && c.classList.contains('on') && +getComputedStyle(c).opacity > 0.05 ? c.textContent : '' })
    const h0 = await hint()
    await page.evaluate(() => { const m = document.querySelector('#main'); m.scrollTop = Math.min(m.scrollHeight, 400); m.dispatchEvent(new Event('scroll')) })
    await sleep(1800)
    const h1 = await hint()
    await page.evaluate(() => { const m = document.querySelector('#main'); m.scrollTop = 0 })
    await sleep(400)
    if (h0 || h1) (checkFails.push(`R9j-7 ${VW}x${VH}: the date hint shows ${h0 ? 'on a fresh page' : 'at rest after scrolling'} ("${h0 || h1}")`), console.log('CHECK FAIL R9j-7', VW, h0 || h1))
    else console.log(`CHECK ok R9j-7 ${VW}x${VH} no date hint at rest`)
    await page.screenshot({ path: path.join(OUT, `r9i-graph-tab-${VW}.png`) })
    const g1 = await page.evaluate(r9iGraph)
    await page.evaluate(() => [...document.querySelectorAll('#side .item')].find((x) => x.textContent.trim().startsWith('main'))?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 140, clientY: 200 })))
    if (!(await page.$('.menu'))) { await page.evaluate(() => document.querySelector('#sideToggle, [aria-label="Branches"], header .side-toggle')?.click()); await sleep(400); await page.evaluate(() => [...document.querySelectorAll('#side .item')].find((x) => x.textContent.trim().startsWith('main'))?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 140, clientY: 200 }))) }
    await until(() => page.$('.menu').then(Boolean), 'branch menu')
    await clickText('.menu button', 'Show history')
    await until(() => page.$$eval('.sheet svg.graph', (s) => s.length > 1), 'branch history graph')
    await sleep(500)
    await page.screenshot({ path: path.join(OUT, `r9i-graph-branch-${VW}.png`) })
    const g2 = await page.evaluate(r9iGraph)
    const n = await page.$$eval('svg.graph', (s) => s.length)
    if (g1.length || g2.length || n < 2) console.log('CHECK FAIL R9i-1', VW, [...g1, ...g2].join('; '))
    else console.log(`CHECK ok R9i-1 ${VW}x${VH} the graph in the tab and in a branch's history: sized, joined, dots inside`)
    for (let i = 0; i < 3 && (await page.$('.sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) }
  }
  if (want('r9ilog')) {
    // round 9i, item 3: a failed job's log from both doors (the CI chip, the Pipelines tab) has one head, and nothing on
    // it lies on another or is cut. The tour never opened a job's log, and the 'pipeline' picture ran no scan
    const scan = async (door) => {
      await until(() => page.$('.pipe-log .pl').then(Boolean), 'job log ' + door)
      await sleep(500)
      const r7 = await page.evaluate(r7Scan)
      const r6 = await page.evaluate(r6Scan, { phone: VW <= 820, narrow: VW <= 400 })
      const head = await page.evaluate(() => {
        const bar = document.querySelector('.sheet:last-of-type .pipe-jobhead') || document.querySelector('.pipe-jobhead')
        if (!bar) return { missing: true }
        const parts = [...bar.querySelectorAll(':scope > *, :scope > * > button, :scope > * > b, :scope > * > .pill, :scope > * > [class*=badge]')].filter((e) => e.getBoundingClientRect().width > 0)
        const bad = []
        const bb = bar.getBoundingClientRect()
        const leaf = parts.filter((e) => !parts.some((o) => o !== e && e.contains(o)))
        for (let i = 0; i < leaf.length; i++) for (let j = i + 1; j < leaf.length; j++) { const a = leaf[i].getBoundingClientRect(); const b = leaf[j].getBoundingClientRect(); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(`"${leaf[i].textContent.trim().slice(0, 16)}" on "${leaf[j].textContent.trim().slice(0, 16)}"`) }
        for (const e of leaf) { const r = e.getBoundingClientRect(); if (r.right > Math.min(bb.right, innerWidth) + 1 || r.left < bb.left - 1) bad.push(`"${e.textContent.trim().slice(0, 16)}" past the edge`); if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis') bad.push(`"${e.textContent.trim().slice(0, 16)}" cut`) }
        const job = bar.querySelector('.pj-job'); const st = bar.querySelector('.pj-name > :first-child')
        if (!job || job.scrollWidth > job.clientWidth + 1) bad.push('job name not whole')
        if (!st || !st.getBoundingClientRect().width) bad.push('job state not shown')
        return { bad, sig: [...bar.children].map((e) => e.className.split(' ')[0] || e.tagName).join(' ') + '|' + (document.querySelector('.sheet:last-of-type .sheet-title')?.textContent.replace(/^.*?(?=#)/, '') || '') }
      })
      // round 9j, item 6: the log's first line high enough on a phone (measured once fonts and the fitted parts are settled)
      await page.evaluate(() => document.fonts?.ready); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); await sleep(300)
      const geo = await page.evaluate(() => { const r = (s) => { const e = document.querySelector('.sheet:last-of-type ' + s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)] }; return { title: r('.sheet-head, .sheet-title'), head: r('.pipe-jobhead'), bar: r('.pipe-logbar'), log: r('.pipe-log') } })
      console.log('LOGGEO', VW, door, JSON.stringify(geo))
      const lim6 = VW === 390 && VH === 844 ? 440 : VW === 320 && VH === 700 ? 520 : null
      const logAt = geo.log ? Math.max(geo.log[0], geo.bar?.[1] || 0) : 9999 // the first line shown, below the pinned bars
      if (lim6 && logAt > lim6) (checkFails.push(`R9j-6 ${VW}x${VH} ${door}: the log starts at ${logAt} px (no lower than ${lim6})`), console.log('CHECK FAIL R9j-6', VW, door, logAt))
      else if (lim6) console.log(`CHECK ok R9j-6 ${VW}x${VH} ${door}: the log starts at ${logAt} px`)
      const sheetBar = await page.evaluate(() => [...document.querySelectorAll('.sheet .history-bar')].filter((e) => e.getBoundingClientRect().width).length)
      const all = [...(head.missing ? ['no job head'] : head.bad), ...r7.overlap.map((x) => 'overlap ' + x), ...r7.past.map((x) => 'past ' + x), ...r6.cut.map((x) => 'cut ' + x)]
      await page.screenshot({ path: path.join(OUT, `r9i-log-${door}-${VW}.png`) })
      if (all.length) (checkFails.push(`R9i-3 ${VW}x${VH} ${door}: ${all.slice(0, 8).join('; ')}`), console.log('CHECK FAIL R9i-3', VW, door, all.slice(0, 8).join('; ')))
      else console.log(`CHECK ok R9i-3 ${VW}x${VH} ${door}: the job's head whole, nothing on another or cut`)
      return { sig: head.sig, bars: sheetBar }
    }
    await page.$eval('.tab[data-tab=history]', (b) => b.click())
    await until(() => page.$('.ci.ci-failed').then(Boolean), 'CI badge')
    await page.$eval('.ci.ci-failed', (b) => b.click())
    await until(() => page.$$eval('.pipe-row', (r) => r.length >= 2), 'pipelines')
    await clickText('.pipe-row', '#318')
    await until(() => page.$('.pipe-failed').then(Boolean), 'failed jobs')
    await page.$eval('.pipe-failed .btn.primary', (b) => b.click())
    const a = await scan('chip')
    for (let i = 0; i < 4 && (await page.$('.sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) }
    await page.$eval('.tab[data-tab=pipelines]', (b) => b.click())
    await until(() => page.$$eval('.pipe-list .pipe-row', (r) => r.length >= 6), 'pipelines tab')
    await clickText('.pipe-list .pipe-row', '#318')
    await until(() => page.$('.pipe-failed').then(Boolean), 'failed jobs (tab)')
    await page.$eval('.pipe-failed .btn.primary', (b) => b.click())
    const b = await scan('tab')
    if (a.sig.split('|')[0] !== b.sig.split('|')[0] || a.sig.split('|')[1] !== b.sig.split('|')[1]) (checkFails.push(`R9i-3 ${VW}x${VH}: two heads: chip ${a.sig}, tab ${b.sig}`), console.log('CHECK FAIL R9i-3 two heads', a.sig, '/', b.sig))
    else console.log(`CHECK ok R9i-3 ${VW}x${VH} one head from both doors`)
    for (let i = 0; i < 4 && (await page.$('.sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) }
  }
  if (want('r9n')) {
    // Round 9n: what two fresh scorers found. Every check here fails on 703a2a2.
    const bad = []
    const say = (m) => (bad.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const tg = `${VW}x${VH}${process.env.MOUSE ? ' mouse' : ''}${process.env.LOCALE ? ' ' + process.env.LOCALE : ''}`
    const step = async (name, fn) => { try { await fn() } catch (e) { say(`R9n ${name} ${tg}: the check stopped: ${String(e.message).split('\n')[0]}`) } }
    const esc = async (n = 3) => { for (let i = 0; i < n && (await page.$('.overlay, .menu, .sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
    // P10-1: row height and the density button follow the pointer, not the width
    await step('P10-1', async () => {
      await clickTab('Graph'); await until(() => page.$$eval('#main .commit-row', (r) => r.length > 3), 'graph rows')
      const P = await page.evaluate(() => ({ coarse: matchMedia('(pointer: coarse)').matches, rowH: document.querySelector('#main .commit-row')?.getBoundingClientRect().height || 0, dense: [...document.querySelectorAll('.density-btn')].some((b) => b.getClientRects().length) }))
      await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control'); await until(() => page.$('.palette'), 'palette', 4000)
      const pal = await page.evaluate((w) => [...document.querySelectorAll('.palette .pal-item')].some((x) => w.some((k) => x.textContent.includes(k))), [TRL('Compact rows'), TRL('Comfortable rows')])
      await esc()
      const f = []
      // round 9p, item 2 (replaces 9n): touch offers density too, in the palette always and in the bar from 560 px; compact keeps 40 px
      if (P.coarse) { if (!pal) f.push('no density entry in the palette on a touch screen'); if (VW >= 600 && !P.dense) f.push('no density button on a touch screen with room'); if (P.rowH < 39) f.push(`touch rows are ${P.rowH} px`) }
      else { if (P.rowH > 34.5) f.push(`mouse rows are ${P.rowH} px at ${VW} px wide`); if (!P.dense) f.push('no density button with a mouse'); if (!pal) f.push('no density entry in the palette with a mouse') }
      f.length ? say(`R9n-P10-1 ${tg}: ${f.join('; ')}`) : ok(`R9n-P10-1 ${tg} ${P.coarse ? 'touch' : 'mouse'}: rows ${P.rowH} px, density ${P.dense ? 'offered' : 'not offered'}`)
    })
    // +N: the label list shows every label whole, and says when more are below
    await step('more-labels', async () => {
      await clickTab('Graph'); await until(() => page.$$eval('#main .commit-row', (r) => r.length > 3), 'graph rows')
      const has = await page.evaluate(() => { const b = document.querySelector('#main .commit-row .ref-more'); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true })
      if (!has) return console.log('NOTE R9n-more no +N label in the graph')
      await sleep(400)
      const M = await page.evaluate(() => { const p = document.querySelector('.ref-more-pop:not([hidden])'); if (!p) return null; const pr = p.getBoundingClientRect(); const cut = [...p.children].filter((c) => { const r = c.getBoundingClientRect(); return c.scrollHeight > c.clientHeight + 1 || r.height < 12 }).map((c) => c.textContent.trim()); const more = p.scrollHeight > p.clientHeight + 1; const lastR = p.lastElementChild.getBoundingClientRect(); return { cut, more, hint: p.classList.contains('more-below') || p.classList.contains('more-b') || getComputedStyle(p).maskImage !== 'none', lastCut: !more && lastR.bottom > pr.bottom + 0.5 } })
      await esc()
      if (!M) return say(`R9n-more ${tg}: the +N list did not open`)
      const f = []
      if (M.cut.length) f.push(`labels squeezed: ${M.cut.slice(0, 3).join(', ')}`)
      if (M.lastCut) f.push('the last label is cut')
      if (M.more && !M.hint) f.push('more labels below with nothing that says so')
      f.length ? say(`R9n-more ${tg}: ${f.join('; ')}`) : ok(`R9n-more ${tg}: every label whole${M.more ? ', more below shown' : ''}`)
    })
    // Revert…: the commit details' Revert opens a question
    await step('dots', async () => {
      await clickTab('Graph'); await until(() => page.$$eval('#main .commit-row', (r) => r.length > 3), 'graph rows')
      await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][2]?.click()); await until(() => page.$('.cd-revert'), 'details', 5000)
      const txt = await page.evaluate(() => document.querySelector('.cd-revert')?.textContent.trim())
      await esc()
      ;/…$/.test(txt || '') ? ok(`R9n-dots ${tg}: "${txt}"`) : say(`R9n-dots ${tg}: the details' Revert opens a question but reads "${txt}"`)
    })
    // F2: Esc in a row's menu opened from the keyboard gives the focus back to that row
    await step('F2', async () => {
      const LISTS = [['Graph', '#main .commit-row[data-hash]'], ['Commit', '#main .item[data-path]'], ['Stash', '#main [data-stash], #main .stash-row'], ['Worktrees', '#main [data-wt]'], ['MR / PR', '#main .review-row'], ['Pipelines', '#main .pipe-row'], ['Reflog', '#main .reflog-row, #main [data-hash]']]
      const f = []
      for (const [tabName, sel] of LISTS) {
        await esc(); await clickTab(tabName); await sleep(1200)
        await until(() => page.$(sel), tabName + ' rows', 8000).catch(() => {})
        const k = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'center' }); const target = e.matches('[tabindex], button, a') ? e : e.querySelector('[tabindex], button') || e; if (!target.hasAttribute('tabindex') && !target.matches('button, a')) target.setAttribute('tabindex', '-1'); target.focus(); window.__r9nRow = e; return (e.textContent || '').trim().slice(0, 30) }, sel)
        if (!k) { console.log('NOTE R9n-F2', tabName, 'no row'); continue }
        // a list whose rows have no menu (no right-click menu either) has nothing to check
        const hasMenu = await page.evaluate(() => { const e = window.__r9nRow; const b = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + Math.min(60, b.width / 2), clientY: b.top + b.height / 2, button: 2 })); return new Promise((r) => setTimeout(() => r(!!document.querySelector('.menu')), 500)) })
        if (!hasMenu) { console.log('NOTE R9n-F2', tabName, 'rows have no menu'); continue }
        await esc(1); await page.evaluate(() => { const e = window.__r9nRow; const t = e.matches('[tabindex], button, a') ? e : e.querySelector('[tabindex], button') || e; t.focus() })
        await page.keyboard.down('Shift'); await page.keyboard.press('F10'); await page.keyboard.up('Shift')
        await until(() => page.$('.menu'), 'menu', 2500).catch(() => {})
        if (!(await page.$('.menu'))) {
          // no Shift+F10 here: the row's own menu button, opened with Enter
          const mb = await page.evaluate(() => { const b = [...window.__r9nRow.querySelectorAll('button')].find((x) => x.getClientRects().length && (x.getAttribute('aria-haspopup') || /more|…/i.test((x.getAttribute('aria-label') || x.title || '') + x.className))); if (!b) return false; b.focus(); return true })
          if (mb) { await page.keyboard.press('Enter'); await until(() => page.$('.menu'), 'menu', 2500).catch(() => {}) }
          if (!(await page.$('.menu'))) { f.push(`${tabName}: no row menu opens from the keyboard`); continue }
        }
        await page.keyboard.press('Escape'); await sleep(600)
        const back = await page.evaluate((sel) => { const a = document.activeElement; const was = window.__r9nRow; const keyOf = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) for (const k of ['data-hash', 'data-url', 'data-path', 'data-wt', 'data-stash', 'data-id']) if (x.hasAttribute?.(k)) return k + '=' + x.getAttribute(k); return '' }; if (!a || a === document.body) return 'the page body'; if (was.contains(a) || (keyOf(a) && keyOf(a) === keyOf(was))) return ''; return (a.getAttribute('aria-label') || a.className || a.tagName).toString().slice(0, 40) }, sel)
        if (back) f.push(`${tabName}: the focus went to ${back}`)
      }
      f.length ? say(`R9n-F2 ${tg}: Esc in a row menu: ${f.join('; ')}`) : ok(`R9n-F2 ${tg}: Esc gives the focus back to the row in every list`)
    })
    // F1: a filter that matches nothing: the Pipelines tab's words, no check mark, the counts stay the totals
    await step('F1', async () => {
      const f = []
      const tryList = async (tabName, inputSel, label) => {
        await esc(); await clickTab(tabName); await sleep(1500)
        await until(() => page.$(inputSel), label + ' filter', 8000)
        const before = await page.evaluate(() => [...document.querySelectorAll('#main .segmented button, #main .rv-tabs button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join('|'))
        await page.evaluate((s) => { const i = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length); i.focus(); i.value = '' }, inputSel)
        await page.keyboard.type('zzqxnothing'); await sleep(900)
        const E = await page.evaluate(() => { const e = [...document.querySelectorAll('#main .empty')].find((x) => x.getClientRects().length); return e ? { text: e.textContent.replace(/\s+/g, ' ').trim(), check: !!e.querySelector('[data-i=check]') } : null })
        const after = await page.evaluate(() => [...document.querySelectorAll('#main .segmented button, #main .rv-tabs button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join('|'))
        await page.evaluate((s) => { const i = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })) }, inputSel); await sleep(400)
        if (!E) return f.push(`${label}: nothing says the filter hides every row`)
        if (!E.text.includes(TRL('Nothing matches'))) f.push(`${label}: "${E.text.slice(0, 60)}"`)
        if (E.check) f.push(`${label}: a check mark over nothing found`)
        if (before !== after) f.push(`${label}: the counts changed with the filter (${before} → ${after})`)
      }
      await tryList('MR / PR', '#main input.rv-search', 'MR / PR')
      await tryList('Pipelines', '#main input.rv-search', 'Pipelines')
      await tryList('Repo Overview', '#main input.rov-search', 'Repo Overview')
      f.length ? say(`R9n-F1 ${tg}: ${f.join('; ')}`) : ok(`R9n-F1 ${tg}: MR / PR, Pipelines and Repo Overview say "Nothing matches", no check mark, totals kept`)
    })
    // P3-1: a branch's pipelines (MR page, View pipeline): each row is the commit title and the number once
    await step('P3-1', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 8000)
      await clickText('.review-row', 'price, brand and stock'); await until(() => page.$('.mr-detail'), 'mr page', 8000); await sleep(800)
      // round 9s, item 18: the Pipeline tab (the box's View pipeline, which did the same, is gone)
      const pressed = await page.evaluate((w) => { const b = [...document.querySelectorAll('.mr-detail .mrd-tab')].find((x) => x.textContent.trim().startsWith(w)); b?.click(); return !!b }, TRL('Pipeline'))
      if (!pressed) return say(`R9n-P3-1 ${tg}: no Pipeline tab on the MR page`)
      await until(() => page.$('.sheet .pipe-row'), 'branch pipelines', 8000)
      await sleep(500)
      const rows = await page.evaluate(() => [...document.querySelectorAll('.sheet .pipe-row')].filter((r) => r.getClientRects().length).map((r) => ({ title: r.querySelector('.pipe-title')?.textContent.trim() || '', text: r.textContent })))
      const f = rows.filter((r) => /^#\d+$/.test(r.title) || (r.text.match(/#\d+/g) || []).length !== 1).map((r) => `"${r.title}" (${(r.text.match(/#\d+/g) || []).join(' ')})`)
      await esc()
      f.length ? say(`R9n-P3-1 ${tg}: ${f.length} of ${rows.length} rows: ${f.slice(0, 2).join('; ')}`) : ok(`R9n-P3-1 ${tg}: ${rows.length} rows, each its commit title and the number once`)
    })
    // the MR page's bottom bar: one row at every width (Approve, Merge, Comment, "…")
    await step('mr-bar', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 8000)
      await clickText('.review-row', 'price, brand and stock'); await until(() => page.$('.mrd-bar'), 'mr bar', 8000); await sleep(900)
      const f = []
      for (const at of ['top', 'end']) {
        await page.evaluate((at) => { const sc = document.querySelector('.mrd-bar')?.closest('.sheet-body, #main, .mr-detail'); if (sc) sc.scrollTop = at === 'top' ? 0 : 99999 }, at); await sleep(700)
        const B = await page.evaluate(() => { const bar = document.querySelector('.mrd-bar'); const els = [...bar.querySelectorAll('button')].filter((b) => b.getClientRects().length); const rows = new Set(els.map((b) => Math.round(b.getBoundingClientRect().top / 8))).size; const out = els.filter((b) => b.getBoundingClientRect().right > bar.getBoundingClientRect().right + 1 || b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()); for (let i = 1; i < els.length; i++) { const a = els[i - 1].getBoundingClientRect(), c = els[i].getBoundingClientRect(); if (Math.abs(a.top - c.top) < 8 && a.right > c.left + 1) out.push(`${els[i - 1].textContent.trim() || '…'} over ${els[i].textContent.trim() || '…'}`) } return { cls: bar.className + ' ' + [...bar.children].map((c) => c.className + ':' + Math.round(c.getBoundingClientRect().left) + '-' + Math.round(c.getBoundingClientRect().right) + ':' + getComputedStyle(c).display).join(' | '), rows, out, n: els.length, words: els.map((b) => b.textContent.trim() || b.getAttribute('aria-label')).join(', ') } })
        if (process.env.DEBUG_R9N) console.log('MRBAR', at, B.cls)
        if (B.rows > 1) f.push(`${at}: ${B.rows} rows (${B.words})`)
        if (B.out.length) f.push(`${at}: cut ${B.out.join(', ')}`)
      }
      await page.screenshot({ path: path.join(OUT, `r9n-mrbar-${VW}.png`) })
      await esc()
      f.length ? say(`R9n-mrbar ${tg}: ${f.join('; ')}`) : ok(`R9n-mrbar ${tg}: the bar is one row`)
    })
    // "Merge now": the list and the page agree; a merge request the page calls blocked has no Merge now in the list
    await step('merge-now', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 8000); await sleep(600)
      const rows = await page.evaluate((w) => [...document.querySelectorAll('.review-row:not(.rv-done)')].map((r) => ({ t: r.querySelector('.review-title, .rv-title')?.textContent.trim() || r.textContent.trim().slice(0, 40), now: [...r.querySelectorAll('.rv-merge')].some((b) => b.getClientRects().length && b.textContent.includes(w)), blocked: !!r.querySelector('.rv-blocked'), why: r.querySelector('.rv-blocked')?.getAttribute('aria-label') || '' })), TRL('Merge now'))
      await clickText('.review-row', 'price, brand and stock'); await until(() => page.$('.mr-detail, .mrw'), 'mr page', 8000); await sleep(1200)
      const pageBlocked = await page.evaluate((w) => document.body.textContent.includes(w), TRL('Merge blocked'))
      await esc()
      const r42 = rows.find((r) => /price, brand and stock/.test(r.t))
      if (!r42) return say(`R9n-mergenow ${tg}: no !42 row`)
      if (pageBlocked && r42.now) say(`R9n-mergenow ${tg}: the !42 page says Merge blocked, its row offers Merge now`)
      else if (pageBlocked && !r42.blocked) say(`R9n-mergenow ${tg}: the !42 page says Merge blocked, its row does not`)
      else if (r42.blocked && !/:\s*\S/.test(r42.why)) say(`R9n-mergenow ${tg}: the Merge blocked pill does not name its reason without hover ("${r42.why}")`)
      else ok(`R9n-mergenow ${tg}: list and page agree (${pageBlocked ? 'blocked' : 'mergeable'}); rows offering Merge now: ${rows.filter((r) => r.now).length}`)
    })
    // F6: a long branch name: the commit box's placeholder fits (short words, Ctrl+Enter kept with a keyboard)
    await step('F6', async () => {
      const long = 'feature/a-really-long-branch-name-for-the-commit-box-check'
      const g = (...a) => { try { return execFileSync('git', ['-C', repo, ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' } }
      const was = g('rev-parse', '--abbrev-ref', 'HEAD')
      g('checkout', '-q', '-b', long)
      try {
        await esc(); await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await sleep(1200)
        await clickTab('Commit'); await until(() => page.$('.commit-box textarea'), 'commit box', 8000); await sleep(800)
        const P = await page.evaluate(() => { const el = document.querySelector('.commit-box textarea'); const cs = getComputedStyle(el); const c = document.createElement('canvas').getContext('2d'); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return { ph: el.placeholder, w: c.measureText(el.placeholder).width, room: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), coarse: matchMedia('(pointer: coarse)').matches } })
        const f = []
        if (P.w > P.room + 1) f.push(`"${P.ph}" is ${Math.round(P.w)} px in ${Math.round(P.room)} px`)
        if (!P.coarse && !/Ctrl\+Enter/.test(P.ph)) f.push(`"${P.ph}" lost Ctrl+Enter`)
        f.length ? say(`R9n-F6 ${tg}: ${f.join('; ')}`) : ok(`R9n-F6 ${tg}: "${P.ph}" fits`)
      } finally { g('checkout', '-q', was); g('branch', '-q', '-D', long); await page.evaluate(() => document.querySelector('#toolbar button[data-op="refresh"]')?.click()); await sleep(800) }
    })
    // F4: in a short window the MR page shows its title and first lines of the description on the first screen
    if (VH <= 420) await step('F4', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 8000)
      await clickText('.review-row', 'price, brand and stock'); await until(() => page.$('.mrd-bar'), 'mr page', 8000); await sleep(1000)
      const F = await page.evaluate(() => { const bar = document.querySelector('.mrd-bar').getBoundingClientRect(); const seen = (e) => { if (!e) return 0; const r = e.getBoundingClientRect(); return Math.max(0, Math.min(r.bottom, bar.top) - Math.max(r.top, 0)) }; const title = [...document.querySelectorAll('.mr-detail h2, .mrd-title, .sheet h2')].find((e) => e.getClientRects().length); const desc = [...document.querySelectorAll('.mrd-desc *')].find((e) => !e.closest('.mrd-label') && !e.children.length && e.textContent.trim() && e.getClientRects().length); return { title: seen(title), desc: seen(desc) } })
      await page.screenshot({ path: path.join(OUT, `r9n-f4-mr-${VW}x${VH}.png`) })
      await esc()
      F.title >= 14 && F.desc >= 14 ? ok(`R9n-F4 ${tg}: title ${Math.round(F.title)} px, description ${Math.round(F.desc)} px on the first screen`) : say(`R9n-F4 ${tg}: on the first screen: title ${Math.round(F.title)} px, description ${Math.round(F.desc)} px`)
    })
    // P3-2: with the conflicts panel open, "theme-tokens → main" shows once (the panel's head), not in the banner too
    await step('P3-2', async () => {
      await esc(); await clickTab('Repo Overview'); await until(() => page.$$eval('.rov-row', (r) => r.length >= 3), 'overview', 15000)
      await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click())
      await until(() => page.$('.op-banner'), 'conflict banner', 10000); await sleep(1000)
      await page.evaluate(() => document.querySelector('.op-banner .btn.primary')?.click())
      await until(() => page.$('.sheet.cf-sheet'), 'conflicts panel', 8000); await sleep(800)
      const n = await page.evaluate(() => [...document.querySelectorAll('.op-banner .cf-route, .sheet.cf-sheet .sheet-title')].filter((e) => e.getClientRects().length && /theme-tokens/.test(e.textContent) && /main/.test(e.textContent)).length)
      await page.screenshot({ path: path.join(OUT, `r9n-conflicts-${VW}.png`) })
      await esc()
      n === 1 ? ok(`R9n-P3-2 ${tg}: the two sides are named once`) : say(`R9n-P3-2 ${tg}: "theme-tokens → main" shows ${n} times with the conflicts panel open`)
    })
    checkFails.push(...bad)
  }
  if (want('r9o')) {
    // Round 9o: twelve small things from the pictures of 6e69ca7, and four from the first reviewer. Every check here fails on 6e69ca7.
    const bad = []
    const say = (m) => (bad.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const tg = `${VW}x${VH}${process.env.LOCALE ? ' ' + process.env.LOCALE : ''}${STATE ? ' ' + STATE : ''}`
    const step = async (name, fn) => { try { await fn() } catch (e) { say(`R9o ${name} ${tg}: the check stopped: ${String(e.message).split('\n')[0]}`) } }
    const esc = async (n = 3) => { for (let i = 0; i < n && (await page.$('.overlay, .menu, .sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
    const cutJs = 'e => !!e && e.getClientRects().length > 0 && e.scrollWidth > e.clientWidth + 1'
    // 3 and 13: in the wide header the repository's and the branch's names (up to 24 characters) are whole while a shorter form is still left
    // 5: on a phone the branch has the repository row; Language sits on the pills' row
    await step('header', async () => {
      await clickTab('Graph'); await sleep(800)
      const H = await page.evaluate((cutS) => {
        const cut = eval(cutS), vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'
        const repo = document.querySelector('#repoBtn .ellipsis'), chip = document.querySelector('#branchLine .branch-chip'), chipT = chip?.querySelector('.ellipsis')
        const lang = [...document.querySelectorAll('.lang-pick')].find(vis)
        return { wide: document.body.classList.contains('wide') && innerWidth > 820, repoCut: cut(repo), chipCut: cut(chipT) && (chipT.textContent.length <= 24), chipName: chipT?.textContent,
          shorter: [vis(document.querySelector('#toolbar [data-op="stash"] > .tb-label')) && 'Stash word', vis(lang?.querySelector('.lang-code')) && 'language code', vis(document.querySelector('#branchLine .ci .ci-words')) && 'CI words'].filter(Boolean),
          chipY: chip ? Math.round(chip.getBoundingClientRect().top) : null, langY: lang ? Math.round(lang.getBoundingClientRect().top) : null, langAlt: !!lang?.classList.contains('lang-pick-alt'), pills: !!document.querySelector('#branchLine .mr-pill-wrap, #branchLine .ci') }
      }, cutJs)
      if (H.wide) {
        if ((H.repoCut || H.chipCut) && H.shorter.length) say(`R9o-3 ${tg}: ${H.repoCut ? 'the repository name' : `the branch "${H.chipName}"`} is cut while ${H.shorter.join(', ')} still show`)
        else ok(`R9o-3 ${tg}: the names are whole, or every shorter form is used (${H.shorter.join(', ') || 'none left'})`)
      } else if (VW <= 420 && H.langAlt && H.pills) {
        if (H.langY != null && H.chipY != null && Math.abs(H.langY - H.chipY) < 12) say(`R9o-5 ${tg}: Language sits beside the branch on the repository row while the pills' row has room`)
        else ok(`R9o-5 ${tg}: Language is on the pills' row`)
      }
    })
    // 17: the details of each kind of commit: no button narrower than its words, nothing over another control
    await step('commits', async () => {
      await esc(); await clickTab('Graph'); await until(() => page.$$eval('.commit-row[data-hash]', (r) => r.length > 8), 'graph', 10000); await sleep(500)
      const kinds = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.commit-row[data-hash]')].map((r) => ({ hash: r.dataset.hash, refs: [...r.querySelectorAll('.ref[data-ref]')].map((x) => x.dataset.ref), n: r.querySelectorAll('.ref, .ref-remote').length, head: !!r.querySelector('.ref.head, .ref.current, .ref.checked-out'), text: r.textContent }))
        const pick = {}
        const head = rows.find((r) => r.head) || rows.find((r) => r.refs.includes('feature/search-filters')); if (head) pick.HEAD = head.hash
        const other = rows.find((r) => r.refs.some((x) => /fix\/cart-rounding/.test(x))); if (other) pick['another branch'] = other.hash
        const tag = rows.find((r) => r.refs.some((x) => /^tag|^v\d/.test(x))); if (tag) pick.tag = tag.hash
        const many = [...rows].sort((a, b) => b.n - a.n)[0]; if (many?.n > 1) pick['many labels'] = many.hash
        const merge = rows.find((r) => /Merge branch/.test(r.text)); if (merge) pick.merge = merge.hash
        pick.first = rows[rows.length - 1].hash
        return pick
      })
      for (const [kind, hash] of Object.entries(kinds)) {
        await esc()
        await page.evaluate((h) => { const r = document.querySelector(`.commit-row[data-hash="${h}"]`); r.scrollIntoView({ block: 'center' }); r.click() }, hash)
        await until(() => page.evaluate(() => [...document.querySelectorAll('.cd-acts')].some((e) => e.getClientRects().length)), 'details', 8000).catch(() => {})
        await sleep(700)
        await page.evaluate(() => document.querySelector('.cd-acts')?.scrollIntoView({ block: 'nearest' }))
        await sleep(300)
        const f = await page.evaluate(r9oFit)
        if (f.length) { say(`R9o-17 ${tg} · commit details, ${kind}: ${f.slice(0, 5).join('; ')}`); await page.screenshot({ path: path.join(OUT, `r9o-commit-${kind.replace(/\W+/g, '-')}.png`) }) }
        else ok(`R9o-17 ${tg} · commit details, ${kind}: every control holds its content`)
      }
      await esc()
    })
    // 18 and 19: the MR page's bar: Explain, AI review, Comment and Request changes are one click each wherever the page
    // is scrolled (in one row, 40 px on touch, nothing behind "…"); a box's Approve or Merge is never on screen twice
    if (!STATE) await step('mr-bar', async () => {
      const WANT = [TRL('Explain'), TRL('AI review…'), TRL('Comment…'), TRL('Request changes…')]
      for (const mr of ['price, brand and stock', 'order history', 'round the total']) {
        await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 10000).catch(() => {})
        await clickText('.review-row', mr); await until(() => page.$('.mr-detail .mrd-thread'), 'mr page', 8000); await sleep(900)
        const H = await page.evaluate(() => { const sc = document.querySelector('.mr-detail .sheet-body'); return sc.scrollHeight - sc.clientHeight })
        const f18 = new Set(), f19 = new Set()
        for (let y = 0; y <= H + 40; y += 40) {
          await page.evaluate((y) => { document.querySelector('.mr-detail .sheet-body').scrollTop = y }, y); await sleep(260)
          const R = await page.evaluate((WANT, coarse) => {
            const out = { miss: [], small: [], more: false, rows: 0, twice: [], words: false }
            const sheet = document.querySelector('.mr-detail'), sc = sheet.querySelector('.sheet-body'), bar = sheet.querySelector('.mrd-bar')
            const vis = (b) => { if (!b.getClientRects().length || b.closest('[hidden]')) return null; const r = b.getBoundingClientRect(); return r.width > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth ? r : null }
            const named = (b) => (b.getAttribute('aria-label') || b.textContent).replace(/\s+/g, ' ').trim()
            const shown = [...sheet.querySelectorAll('.mrd-bar .btn, .sheet-head .btn, .mrd-head .btn')].filter(vis)
            for (const w of WANT) { const b = shown.find((x) => named(x) === w); if (!b) { if (w.startsWith('Request') || w.startsWith('Comment') ? [...sheet.querySelectorAll('.mrd-bar .btn')].some((x) => named(x) === w) || true : true) out.miss.push(w) } else if (coarse) { const r = b.getBoundingClientRect(); if (r.width < 39.5 || r.height < 39.5) out.small.push(`${w} ${Math.round(r.width)}x${Math.round(r.height)}`) } }
            out.more = [...bar.querySelectorAll('.mrd-more')].some(vis)
            out.rows = new Set([...bar.querySelectorAll('.btn')].filter(vis).map((c) => { const r = c.getBoundingClientRect(); return Math.round((r.top + r.height / 2) / 12) })).size
            const sr = sc.getBoundingClientRect(), bt = Math.min(sr.bottom, bar.getBoundingClientRect().top)
            const inBox = (b) => { const r = b.getBoundingClientRect(); return r.height > 0 && r.bottom > sr.top + 1 && r.top < bt - 1 }
            // round 9t, part 3: a box's Approve or Merge counts as shown only when the whole button is in view (the bar keeps its own until then)
            const stickTop = Math.max(sr.top, ...[...sc.querySelectorAll('*')].filter((e) => e.getClientRects().length && getComputedStyle(e).position === 'sticky' && !e.closest('.mrd-bar') && e.getBoundingClientRect().top <= sr.top + 1).map((e) => e.getBoundingClientRect().bottom))
            const whole = (b) => { const r = b.getBoundingClientRect(); return r.height > 0 && r.top >= stickTop - 1 && r.bottom <= bt + 1 }
            const count = {}
            // round 9u, part 4: counted when readable (the words hit at their top, middle and bottom), in the box and in the bar
            const readable = (b) => { if (!b.getClientRects().length || b.closest('[hidden]')) return false; const rg = document.createRange(); rg.selectNodeContents(b); const rs = [...rg.getClientRects()].filter((q) => q.width > 0.5 && q.height > 0.5); if (!rs.length) return false; const top = Math.min(...rs.map((q) => q.top)), bot = Math.max(...rs.map((q) => q.bottom)), x = (Math.min(...rs.map((q) => q.left)) + Math.max(...rs.map((q) => q.right))) / 2; return [top + 1.5, (top + bot) / 2, bot - 1.5].every((yy) => { if (yy < 0 || yy > innerHeight) return false; const e = document.elementFromPoint(x, yy); return !!e && (e === b || b.contains(e)) }) }
            for (const b of sheet.querySelectorAll('.mrw .mrw-approve, .mrw .mrw-merge-btn')) if (!b.disabled && readable(b)) count[b.textContent.trim()] = (count[b.textContent.trim()] || 0) + 1
            for (const b of bar.querySelectorAll('.mrd-bar-state .btn')) if (readable(b)) count[b.textContent.trim()] = (count[b.textContent.trim()] || 0) + 1
            out.twice = Object.entries(count).filter(([, n]) => n > 1).map(([k]) => k)
            // round 9u, item 1: a row under the sticky heading is not in sight
            const t = bar.querySelector('.mrd-bar-t'); out.words = !!(t && vis(t) && [...sheet.querySelectorAll('.mrw .mrw-row')].some((b) => { const r = b.getBoundingClientRect(); return r.height > 0 && r.bottom > stickTop + 1 && r.top < bt - 1 })) ? t.textContent.trim().slice(0, 30) : false
            return out
          }, WANT, !!process.env.MOUSE ? false : VW <= 820)
          R.miss.forEach((w) => f18.add(`"${w}" is not one click`)); R.small.forEach((w) => f18.add(`${w} under 40 px`))
          if (R.more) f18.add('a "…" in the bar'); if (R.rows > 1) f18.add(`the bar takes ${R.rows} rows`)
          R.twice.forEach((w) => f19.add(`two "${w}" at ${y} px`)); if (R.words) f19.add(`the bar's "${R.words}" beside the box's state at ${y} px`)
        }
        const own = mr === 'round the total' // the author's own: no Request changes
        if (own) for (const x of [...f18]) if (x.includes(TRL('Request changes…'))) f18.delete(x)
        f18.size ? say(`R9o-18 ${tg} · ${mr}: ${[...f18].slice(0, 5).join('; ')}`) : ok(`R9o-18 ${tg} · ${mr}: the four are one click each, one row, at every scroll`)
        f19.size ? say(`R9o-19 ${tg} · ${mr}: ${[...f19].slice(0, 5).join('; ')}`) : ok(`R9o-19 ${tg} · ${mr}: no button twice on screen, no words twice`)
        if (f18.size || f19.size) await page.screenshot({ path: path.join(OUT, `r9o-mr-bar-${mr.split(' ')[0]}.png`) })
      }
      await esc()
    })
    // 20: section headings in one style, in every tab and in Settings
    await step('headings', async () => {
      const seen = {}
      const look = async (where) => {
        const W = await page.evaluate(() => [...document.querySelectorAll('.side-head, .section-head, .cfg-group, .fold-head .fold-btn, .rv-repo-head, .rov-group-head')].filter((e) => e.getClientRects().length).map((e) => {
          const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && (!n.textContent.trim() || n.parentElement.closest('.count, .badge, button:not(.fold-btn):not(.side-fold)') && !n.parentElement.closest('.fold-btn, .side-fold'))); 
          return n ? [n.textContent.trim().slice(0, 20), getComputedStyle(n.parentElement).fontWeight] : null
        }).filter(Boolean))
        for (const [txt, wt] of W) (seen[wt] ||= new Set()).add(`${where}: ${txt}`)
      }
      for (const tb of ['Commit', 'Worktrees', 'Stash', 'Reflog', 'Settings', 'Repo Overview']) { await esc(); await clickTab(tb).catch(() => {}); await sleep(900); await look(tb) }
      const ws = Object.keys(seen)
      ws.length > 1 ? say(`R9o-20 ${tg}: section headings in ${ws.length} weights: ${ws.map((w) => `${w} (${[...seen[w]].slice(0, 4).join(', ')})`).join('; ')}`) : ok(`R9o-20 ${tg}: every section heading has weight ${ws[0]}`)
    })
    // 21: Repo Overview's filter has the other fields' background (the MR list's filter, the Graph's search)
    await step('fields', async () => {
      await esc(); await clickTab('MR / PR'); await sleep(900)
      const mr = await page.evaluate(() => { const e = [...document.querySelectorAll('.rv-search-wrap')].find((x) => x.getClientRects().length); return e && getComputedStyle(e).backgroundColor })
      await esc(); await clickTab('Repo Overview'); await sleep(900)
      const rov = await page.evaluate(() => { const e = [...document.querySelectorAll('.rov-search')].find((x) => x.getClientRects().length); return e && getComputedStyle(e).backgroundColor })
      !mr || !rov ? ok(`R9o-21 ${tg}: a filter is not on screen (${mr}, ${rov})`) : mr === rov ? ok(`R9o-21 ${tg}: the filters share ${rov}`) : say(`R9o-21 ${tg}: Repo Overview's filter is ${rov}, the MR list's ${mr}`)
    })
    // 22: on touch the sidebar's fold buttons fill their 40 px row
    await step('folds', async () => {
      const F = await page.evaluate(() => matchMedia('(pointer: coarse)').matches ? [...document.querySelectorAll('.side-head > .side-fold')].filter((e) => e.getClientRects().length).map((e) => [e.textContent.trim().slice(0, 14), Math.round(e.getBoundingClientRect().height)]) : null)
      if (!F) ok(`R9o-22 ${tg}: no touch here`)
      else { const low = F.filter(([, hh]) => hh < 39.5); low.length ? say(`R9o-22 ${tg}: fold buttons under 40 px high: ${low.map(([n, hh]) => `${n} ${hh}`).join(', ')}`) : ok(`R9o-22 ${tg}: fold buttons ${F.map(([, hh]) => hh).join(', ')} px high`) }
    })
    // 23: on the open Repo Overview tab Enter and Space do nothing
    await step('rov-keys', async () => {
      await esc(); await clickTab('Repo Overview'); await sleep(900)
      const left = []
      for (const k of ['Enter', 'Space']) {
        await page.evaluate(() => document.querySelector('#tabs .tab-repos, .tab.tab-repos')?.focus()); await page.keyboard.press(k); await sleep(700)
        if (!(await page.evaluate(() => !!document.querySelector('.tab.tab-repos.on, .tab.tab-repos.active')))) { left.push(k); await clickTab('Repo Overview'); await sleep(700) }
      }
      left.length ? say(`R9o-23 ${tg}: ${left.join(' and ')} on the open Repo Overview tab leave it`) : ok(`R9o-23 ${tg}: Enter and Space keep Repo Overview open`)
    })
    // 24: Pipelines' stage marks: canceled and pending each their own mark (as in the status pill), not two empty rings
    await step('stage-marks', async () => {
      await esc(); await clickTab('Pipelines'); await until(() => page.$('.pc-dot'), 'stages', 10000).catch(() => {}); await sleep(800)
      const M = await page.evaluate(() => { const o = {}; for (const d of document.querySelectorAll('.pc-dot')) { const st = [...d.classList].find((c) => c.startsWith('st-'))?.slice(3); if (st && !(st in o)) o[st] = d.querySelector('[data-i]')?.dataset.i || (d.querySelector('.spinner') ? 'spinner' : '') } return o })
      const empty = Object.entries(M).filter(([st, m]) => ['canceled', 'pending'].includes(st) && !m).map(([st]) => st)
      const same = M.canceled && M.pending && M.canceled === M.pending
      empty.length || same ? say(`R9o-24 ${tg}: stage marks without their own sign: ${empty.join(', ') || 'canceled and pending alike'} (${JSON.stringify(M)})`) : ok(`R9o-24 ${tg}: stage marks ${JSON.stringify(M)}`)
    })
    // 25: Commit without a message says why it is disabled
    await step('why-off', async () => {
      await esc(); await clickTab('Commit'); await until(() => page.$('.commit-box textarea'), 'commit box', 8000); await sleep(500)
      await page.evaluate(() => { const ta = document.querySelector('.commit-box textarea'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })) }); await sleep(400)
      const mute = await page.evaluate(() => [...document.querySelectorAll('.commit-box button:disabled, #toolbar button:disabled, header button:disabled')].filter((b) => b.getClientRects().length && !b.getAttribute('aria-description')).map((b) => (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 30)))
      mute.length ? say(`R9o-25 ${tg}: disabled without a reason: ${mute.join(', ')}`) : ok(`R9o-25 ${tg}: the disabled Commit says why`)
    })
    // 27: offline or signed out, a repository that lives only on GitLab does not name github.com
    if (STATE === 'offline' || STATE === 'signedout') await step('implied', async () => {
      await esc(); await clickTab('MR / PR'); await sleep(2500)
      const gh = await page.evaluate(() => document.querySelector('.view, #main')?.innerText.includes('github.com'))
      gh ? say(`R9o-27 ${tg}: the MR tab names github.com, where no repository is`) : ok(`R9o-27 ${tg}: only the repository's own host is named`)
    })
    // 14: the branch list says the short age; "… ago" in its tooltip and name
    await step('ages', async () => {
      const A = await page.evaluate(() => [...document.querySelectorAll('#side .item .meta-right, .view .item .meta-right')].filter((e) => e.getClientRects().length).map((e) => { const a = e.querySelector('.br-age'); return { t: (a || e).textContent.trim(), title: a?.title || '' } }).slice(0, 6))
      const long = A.filter((a) => !a.title || a.t.length > 9)
      if (!A.length) ok(`R9o-14 ${tg}: no branch list on screen`)
      else if (long.length) say(`R9o-14 ${tg}: the branch list says the long age: ${long.map((a) => `"${a.t}"`).join(', ')}`)
      else ok(`R9o-14 ${tg}: short ages (${A.map((a) => a.t).join(', ')}), the long one in the tooltip`)
    })
    // 1 and 4: the Merge blocked pill: a gap after the lock, a short label; the row keeps its branches
    await step('mr-list', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 10000).catch(() => {}); await sleep(600)
      await page.screenshot({ path: path.join(OUT, `r9o-mr-list.png`) })
      const M = await page.evaluate(() => {
        const out = { gap: null, routeOut: [] }
        const pill = [...document.querySelectorAll('.rv-blocked')].find((e) => e.getClientRects().length)
        if (pill) { const svg = pill.querySelector('svg'); const tn = [...pill.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); if (svg && tn) { const r = document.createRange(); r.selectNodeContents(tn); out.gap = Math.round(r.getBoundingClientRect().left - svg.getBoundingClientRect().right) } }
        for (const row of document.querySelectorAll('.review-row')) { const rr = row.getBoundingClientRect(); if (!row.querySelector('.rv-route')) { out.routeOut.push(row.querySelector('.rv-title, .review-title')?.textContent.slice(0, 30) || '?'); continue } for (const c of row.querySelectorAll('.rv-route .ref-name, .rv-route')) { const q = c.getBoundingClientRect(); const pr = c.closest('.rv-route').parentElement.getBoundingClientRect(); if (!q.width || q.right > Math.min(rr.right, pr.right) + 1 || q.bottom > rr.bottom + 1 || c.scrollWidth > c.clientWidth + 1 || getComputedStyle(c).display === 'none') { out.routeOut.push(row.querySelector('.rv-title, .review-title')?.textContent.slice(0, 30)); break } } }
        return out
      })
      if (M.gap == null) ok(`R9o-1 ${tg}: no Merge blocked pill on screen`)
      else M.gap >= 3 ? ok(`R9o-1 ${tg}: ${M.gap} px between the lock and the word`) : say(`R9o-1 ${tg}: the lock touches the word (${M.gap} px)`)
      if (VW < 700) ok(`R9o-4 ${tg}: narrow rows wrap their meta line`)
      else M.routeOut.length ? say(`R9o-4 ${tg}: the branches fall out of the row: ${M.routeOut.join(', ')}`) : ok(`R9o-4 ${tg}: every row keeps its branches`)
      // 6: on a phone the MR page's browser button is its icon
      if (VW <= 420) {
        await clickText('.review-row', 'price, brand and stock').catch(() => {}); await until(() => page.$('.mr-detail .mrd-thread'), 'mr page', 8000).catch(() => {}); await sleep(800)
        const w = await page.evaluate(() => [...document.querySelectorAll('.mrd-open .btn-words')].some((b) => b.getClientRects().length > 0 && b.getBoundingClientRect().width > 0))
        w ? say(`R9o-6 ${tg}: the MR page's browser button keeps its words beside the heading`) : ok(`R9o-6 ${tg}: the browser button is its icon`)
        await esc()
      }
    })
    // 2 and 15: Pipelines: the status column holds the longest status and time; the time in this language's units
    await step('pipelines', async () => {
      await esc(); await clickTab('Pipelines'); await until(() => page.$('.pipe-row'), 'pipelines', 10000).catch(() => {}); await sleep(1200)
      const P = await page.evaluate(() => [...document.querySelectorAll('.pipe-list .pipe-row')].filter((r) => r.getClientRects().length).map((r) => { const t = r.querySelector('.pc-time'), m = r.querySelector('.pc-main, .pc-id'); const tr = t?.getBoundingClientRect(), mr = m?.getBoundingClientRect(); let tx = 0; if (t) { const g = document.createRange(); g.selectNodeContents(t); tx = Math.max(...[...g.getClientRects()].map((q) => q.right)) } return { time: t?.textContent.trim() || '', gap: m && t ? Math.round(mr.left - tx) : 99 } }))
      const tight = P.filter((p) => p.gap < 4)
      if (!P.length || VW <= 900) ok(`R9o-2 ${tg}: no status column (narrow layout)`)
      else tight.length ? say(`R9o-2 ${tg}: the time runs into the pipeline: ${tight.slice(0, 3).map((p) => `"${p.time}" (${p.gap} px)`).join(', ')}`) : ok(`R9o-2 ${tg}: the status column holds its times`)
      const raw = (process.env.LOCALE || 'en') !== 'en' ? P.filter((p) => /\b\d+m \d+s\b|\b\d+s\b|\b\d+h \d+m\b/.test(p.time)) : []
      raw.length ? say(`R9o-15 ${tg}: durations in English units: ${raw.slice(0, 2).map((p) => `"${p.time}"`).join(', ')}`) : ok(`R9o-15 ${tg}: durations in this language's units`)
      // 11: signed out, Pipelines says what the MR tab says
      if (STATE === 'signedout') {
        // round 9p, item 5: one box, the same in Pipelines and the MR tab, naming only this host's tool
        const box = () => page.evaluate(() => [...document.querySelectorAll('#main .setup-card')].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' | '))
        const pipesBox = await box()
        await esc(); await clickTab('MR / PR'); await sleep(1500)
        const mrBox = await box()
        const both = [pipesBox, mrBox].join(' ')
        // round 9q, item 7: the boxes are one but for the sentence that says what the tab shows (pipelines / merge requests)
        const PURPOSE = ['See its pipelines here. Needs {cli}, set up once.', 'See and approve its pull requests here. Needs {cli}, set up once.', 'See and approve its merge requests here. Needs {cli}, set up once.', 'See its pipelines here, with the login Git keeps for {host}: create a Bitbucket API token (repositories and pipelines), then save your Bitbucket user name and the token in Git once.', 'See and approve its pull requests here, with the login Git keeps for {host}: create a Bitbucket API token (repositories and pull requests), then save your Bitbucket user name and the token in Git once.']
        const purposeless = (x) => PURPOSE.reduce((o, k) => o.replace(new RegExp(TRL(k).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(cli|host)\\?\}/g, '\\S+?')), '§'), x)
        const two = /credential manager|gh auth login|Administrador de credenciales/i.test(both) || (/glab/.test(both) && /\bgh\b/.test(both))
        !pipesBox ? say(`R9o-11 ${tg}: Pipelines has no sign-in box (the MR tab has "${mrBox.slice(0, 80)}")`) : purposeless(pipesBox) !== purposeless(mrBox) ? say(`R9p-5 ${tg}: two boxes: Pipelines "${pipesBox.slice(0, 80)}", MR tab "${mrBox.slice(0, 80)}"`) : two ? say(`R9p-5 ${tg}: the box sends people two ways: "${both.slice(0, 160)}"`) : ok(`R9o-11 R9p-5 ${tg}: one box in both tabs, one tool`)
      }
    })
    // 10: offline, Repo Overview says quietly that the merge requests could not be loaded, with Try again
    if (STATE === 'offline') await step('overview', async () => {
      await esc(); await clickTab('Repo Overview'); await until(() => page.$$eval('.rov-row', (r) => r.length >= 2), 'overview', 10000).catch(() => {}); await sleep(4000)
      const O = await page.evaluate((w, tr) => ({ unread: document.body.innerText.includes(w) || [...document.querySelectorAll('.rov-mr-unread')].some((e) => e.getClientRects().length && e.textContent.trim().length > 8) /* round 9q, item 7: in the MR tab's words */, again: [...document.querySelectorAll('.rov-summary button, .rov-page button')].some((b) => b.textContent.includes(tr) && b.getClientRects().length) }), TRL('Merge requests could not be loaded'), TRL('Try again'))
      O.unread && O.again ? ok(`R9o-10 ${tg}: the overview says the merge requests could not be loaded, with Try again`) : say(`R9o-10 ${tg}: offline, the overview drops the merge request counts and says nothing`)
    })
    checkFails.push(...bad)
  }
  if (want('r9p')) {
    // Round 9p: the checks of points 2-13 and 16 that need a page. Every check here fails on 9fd5ca0.
    const bad = []
    const say = (m) => (bad.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const TOUCH = !process.env.MOUSE && VW <= 820
    const tg = `${VW}x${VH}${TOUCH ? ' touch' : ' mouse'}${process.env.SIDE ? ' side' : ''}${process.env.LOCALE ? ' ' + process.env.LOCALE : ''}${STATE ? ' ' + STATE : ''} ${THEME}`
    const step = async (name, fn) => { try { await fn() } catch (e) { say(`R9p ${name} ${tg}: the check stopped: ${String(e.message).split('\n')[0]}`) } }
    const esc = async (n = 3) => { for (let i = 0; i < n && (await page.$('.overlay, .menu, .sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
    // 7: the graph's This branch / All branches switch: each button inside its frame, one frame around the search
    await step('scope', async () => {
      await esc(); await clickTab('Graph'); await sleep(900)
      const S = await page.evaluate(() => {
        const seg = [...document.querySelectorAll('.history-bar .segmented')].find((e) => e.getClientRects().length)
        if (!seg) return null
        const r = seg.getBoundingClientRect(), out = []
        for (const b of seg.querySelectorAll('button')) { const q = b.getBoundingClientRect(); if (q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5) out.push(`"${b.textContent.trim()}" ${Math.round(q.height)} px in a ${Math.round(r.height)} px frame`) }
        const sb = [...document.querySelectorAll('.history-bar input[type=search], .history-bar .search input')].find((e) => e.getClientRects().length)
        let frames = 0
        if (sb) { for (let e = sb; e && !e.classList.contains('history-bar'); e = e.parentElement) { const cs = getComputedStyle(e); if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && cs.borderTopColor !== 'rgba(0, 0, 0, 0)') frames++ } }
        return { out, frames }
      })
      if (!S) return ok(`R9p-7 ${tg}: no scope switch on screen`)
      S.out.length ? say(`R9p-7 ${tg}: the scope switch's buttons hang out of its frame: ${S.out.join('; ')}`) : ok(`R9p-7 ${tg}: the scope buttons sit in their frame`)
      S.frames > 1 ? say(`R9p-7 ${tg}: the graph search has ${S.frames} frames`) : ok(`R9p-7 ${tg}: one frame around the search`)
    })
    // 2: row density is in the palette always, and in the graph bar where there is room; touch rows 40 px compact, higher comfortable
    await step('density', async () => {
      const D = await page.evaluate(() => ({ btn: [...document.querySelectorAll('.history-bar .density-btn')].some((e) => e.getClientRects().length), bar: Math.round(document.querySelector('.history-bar')?.getBoundingClientRect().width || 0) }))
      if (VW >= 600 && !process.env.SIDE && !D.btn) say(`R9p-2 ${tg}: no row density button in a ${D.bar} px graph bar`)
      else ok(`R9p-2 ${tg}: density button ${D.btn ? 'shown' : 'not shown (no room)'}`)
      await page.evaluate(() => document.querySelector('.tb-cmds, .tb-cmds-alt') && [...document.querySelectorAll('.tb-cmds, .tb-cmds-alt')].find((b) => b.getClientRects().length)?.click()); await sleep(500)
      const words = [TRL('Compact rows'), TRL('Comfortable rows')]
      const hit = await page.evaluate((w) => [...document.querySelectorAll('.palette .pal-item')].map((e) => e.textContent.trim()).filter((x) => w.some((y) => x.includes(y))), words)
      await esc()
      hit.length ? ok(`R9p-2 ${tg}: the palette offers ${hit[0]}`) : say(`R9p-2 ${tg}: the palette has no row density command`)
      const rh = await page.evaluate(() => { const r = [...document.querySelectorAll('.commit-row[data-hash]')].find((e) => e.getClientRects().length); return r ? Math.round(r.getBoundingClientRect().height) : 0 })
      if (TOUCH && rh && rh < 40) say(`R9p-2 ${tg}: touch commit rows are ${rh} px (want 40 or more)`)
      else ok(`R9p-2 ${tg}: commit rows ${rh} px`)
    })
    // 11, 10, 8: the CI badge: its title names the commit, it keeps a word or its own mark, its icon is 12 px
    await step('ci', async () => {
      const C = await page.evaluate(() => {
        const b = [...document.querySelectorAll('#branchLine .ci, header .ci')].find((e) => e.getClientRects().length)
        if (!b) return null
        const w = b.querySelector('.ci-words'), wv = !!w && w.getClientRects().length > 0 && getComputedStyle(w).display !== 'none' && w.getBoundingClientRect().width > 4
        const svg = b.querySelector('svg'), mark = b.querySelector('.ci-mark')
        return { title: b.title || b.dataset.tip || '', words: wv, mark: !!mark && mark.getClientRects().length > 0, icon: svg ? Math.round(parseFloat(getComputedStyle(svg).width)) : 0, cls: b.className }
      })
      if (!C) return ok(`R9p-11 ${tg}: no CI badge on screen`)
      ;/[0-9a-f]{7}/.test(C.title) ? ok(`R9p-11 ${tg}: the CI badge title names the commit ("${C.title.slice(0, 60)}")`) : say(`R9p-11 ${tg}: the CI badge title "${C.title}" does not name the commit`)
      C.words || C.mark ? ok(`R9p-10 ${tg}: the CI badge keeps a word or its mark`) : say(`R9p-10 ${tg}: the CI badge (${C.cls}) is a bare icon`)
      C.icon === 12 ? ok(`R9p-8 ${tg}: the CI badge icon is 12 px`) : say(`R9p-8 ${tg}: the CI badge icon is ${C.icon} px (want 12)`)
    })
    // 13: a long branch label leaves room for the start of its commit's subject
    await step('label', async () => {
      const L = await page.evaluate(() => {
        const out = []
        for (const r of document.querySelectorAll('.commit-row[data-hash]')) {
          if (!r.getClientRects().length || !r.querySelector('.ref')) continue
          const s = r.querySelector('.commit-subject > .s'); if (!s || !s.textContent.trim()) continue
          const w = s.getBoundingClientRect().width
          if (w < 60) out.push(`${r.dataset.hash.slice(0, 7)} subject ${Math.round(w)} px`)
        }
        return out
      })
      await page.screenshot({ path: path.join(OUT, `r9p-graph-${VW}-${THEME}.png`) })
      L.length ? say(`R9p-13 ${tg}: branch labels leave no room for the subject: ${L.slice(0, 3).join(', ')}`) : ok(`R9p-13 ${tg}: every labelled row keeps the start of its subject`)
    })
    // 16: the MR list keeps the source and target branches; a long name is cut, never dropped
    await step('route', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 10000).catch(() => {}); await sleep(700)
      const R = await page.evaluate(() => {
        const out = []
        for (const row of document.querySelectorAll('.review-row')) {
          if (!row.getClientRects().length) continue
          const rr = row.getBoundingClientRect(), refs = [...row.querySelectorAll('.rv-route .ref')]
          if (refs.length < 2) { out.push(`${row.querySelector('.review-title')?.textContent.slice(0, 24)}: no branches`); continue }
          for (const c of refs) { const q = c.getBoundingClientRect(); const box = c.closest('.review-meta') || row; const br = box.getBoundingClientRect(); if (q.width < 24 || q.right > Math.min(rr.right, br.right) + 1 || q.left < rr.left - 1) out.push(`"${c.textContent.slice(0, 24)}" ${Math.round(q.width)} px wide, ${Math.round(q.right - br.right)} px past its line`) }
        }
        return out
      })
      await page.screenshot({ path: path.join(OUT, `r9p-mr-${VW}-${THEME}.png`) })
      R.length ? say(`R9p-16 ${tg}: ${R.slice(0, 4).join('; ')}`) : ok(`R9p-16 ${tg}: every MR row shows both branches`)
    })
    // 9: an open MR at 1024 and wider: the bar's and the heading's actions show their names, one Approve on screen
    if (VW >= 1024 && !process.env.SIDE && !STATE) await step('mr-names', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 10000)
      await clickText('.review-row', 'price, brand')
      await until(() => page.$('.mr-detail .mrd-bar'), 'mr detail', 10000); await sleep(1500)
      await page.screenshot({ path: path.join(OUT, `r9p-mr-open-${VW}-${THEME}.png`) })
      const N = await page.evaluate(() => {
        const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
        const bare = []
        for (const b of document.querySelectorAll('.mr-detail .mrd-bar button, .mr-detail .mrd-head button, .mr-detail .sheet-head button, .mr-detail .mrd-title-row button')) {
          if (!vis(b) || !b.querySelector('svg')) continue
          const words = [...b.childNodes].some((n) => (n.nodeType === 3 && n.textContent.trim()) || (n.nodeType === 1 && !n.querySelector('svg') && n.tagName !== 'svg' && vis(n) && n.textContent.trim()))
          const name = b.getAttribute('aria-label') || b.title || ''
          if (!words && !/^(Close|More|Back|Cerrar|閉じる|닫기|ปิด|关闭)/i.test(name) && !b.classList.contains('sheet-close') && !b.closest('.sheet-tools')) bare.push(name.split('\n')[0] || b.className)
        }
        const approve = [...document.querySelectorAll('.mr-detail button')].filter((b) => vis(b) && /^\s*(Approve|Aprobar|承認|승인|อนุมัติ|批准)\s*$/.test(b.textContent) && (() => { const r = b.getBoundingClientRect(); if (!(r.bottom > 0 && r.top < innerHeight && r.width > 0)) return false; const at = document.elementFromPoint(r.left + r.width / 2, Math.min(innerHeight - 1, r.top + r.height / 2)); return !!at && b.contains(at) })()).length
        return { bare, approve }
      })
      N.bare.length ? say(`R9p-9 ${tg}: bare icons where names fit: ${N.bare.join(', ')}`) : ok(`R9p-9 ${tg}: every MR action shows its name`)
      N.approve > 1 ? say(`R9p-9 ${tg}: ${N.approve} Approve buttons on screen`) : ok(`R9p-9 ${tg}: ${N.approve} Approve on screen`)
      await esc()
    })
    // 8: one role, one look (mouse): a pane header's or bar's button is 30 px with 13 px words, a list row's 24 px with 12 px
    // round 9v, part 6, A4: at 820 px and under a mouse window has the touch sizes too (one touch query), so 30/24 is for wider mouse windows
    if (!TOUCH && VW > 820) await step('roles', async () => {
      const off = []
      for (const v of process.env.SIDE ? ['MR / PR'] : ['Graph', 'Changes', 'MR / PR', 'Pipelines']) {
        await esc(); await clickTab(v).catch(() => {}); await sleep(1000)
        off.push(...(await page.evaluate((v) => {
          const out = []
          const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
          const look = (b) => { const cs = getComputedStyle(b); return [Math.round(b.getBoundingClientRect().height), Math.round(parseFloat(cs.fontSize))] }
          for (const b of document.querySelectorAll('.history-bar > .btn, .history-bar > * > .btn:not(.sm), .sheet-head .btn, .op-banner .btn')) { if (!vis(b)) continue; const [hh, fs] = look(b); if (hh !== 30 || fs !== 13) out.push(`${v} bar "${b.textContent.trim().slice(0, 20)}" ${hh}/${fs}`) }
          for (const b of document.querySelectorAll('.review-row .btn, .item .btn, .pipe-row .btn, .rov-row .btn')) { if (!vis(b)) continue; const [hh, fs] = look(b); if (hh !== 24 || fs !== 12) out.push(`${v} row "${b.textContent.trim().slice(0, 20)}" ${hh}/${fs}`) }
          return out
        }, v)))
      }
      off.length ? say(`R9p-8 ${tg}: ${[...new Set(off)].slice(0, 8).join('; ')}`) : ok(`R9p-8 ${tg}: bars 30/13, rows 24/12`)
    })
    // 20: an open MR's heading is whole at every width (a short form where the word does not fit)
    if (!STATE && !process.env.SIDE) await step('mr-heading', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 2), 'mr list', 10000)
      await clickText('.review-row', 'price, brand'); await until(() => page.$('.mr-detail .mrd-bar'), 'mr detail', 10000); await sleep(1200)
      const H = await page.evaluate(() => { const e = [...document.querySelectorAll('.mr-detail .sheet-title')].find((x) => x.getClientRects().length); return e ? { cut: e.scrollWidth > e.clientWidth + 1, text: e.textContent } : null })
      if (H) H.cut ? say(`R9p-20 ${tg}: the MR heading is cut ("${H.text}")`) : ok(`R9p-20 ${tg}: the MR heading is whole ("${H.text}")`)
      await esc()
    })
    // 3: every input, select and textarea on the screen shows the focus ring when focused
    await step('focus', async () => {
      const views = process.env.SIDE ? ['MR / PR'] : ['Graph', 'Changes', 'MR / PR', 'Pipelines', 'Settings']
      const miss = []
      for (const v of views) {
        await esc(); await clickTab(v).catch(() => {}); await sleep(900)
        const n = await page.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')].filter((e) => e.getClientRects().length && !e.disabled).length)
        for (let i = 0; i < n; i++) {
          const r = await page.evaluate((i) => {
            const e = [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')].filter((e) => e.getClientRects().length && !e.disabled)[i]
            if (!e) return null
            e.focus({ focusVisible: true })
            const ring = (x) => { const cs = getComputedStyle(x); return (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none') }
            let any = ring(e)
            for (let p = e.parentElement, k = 0; p && k < 3 && !any; p = p.parentElement, k++) any = p.matches(':focus-within') && ring(p)
            const name = e.getAttribute('aria-label') || e.placeholder || e.className || e.tagName
            e.blur()
            return { any, name }
          }, i)
          if (r && !r.any) miss.push(`${v}: ${r.name}`)
        }
      }
      miss.length ? say(`R9p-3 ${tg}: no focus ring on ${miss.slice(0, 6).join('; ')}`) : ok(`R9p-3 ${tg}: every field shows its focus`)
    })
    // 4: signed out, Repo Overview says it is not signed in, with a way to sign in
    if (STATE === 'signedout' && !process.env.SIDE) await step('overview', async () => {
      await esc(); await clickTab('Repo Overview'); await until(() => page.$$eval('.rov-row', (r) => r.length >= 1), 'overview', 10000).catch(() => {}); await sleep(4000)
      // round 9u, part 5, B: the MR tab's own sign-in box, with its buttons
      const O = await page.evaluate(() => !!document.querySelector('.rov-mr-out') && [...document.querySelectorAll('.rov-mr-out button, .rov-mr-out a')].some((b) => b.getClientRects().length))
      await page.screenshot({ path: path.join(OUT, `r9p-overview-${STATE}.png`) })
      O ? ok(`R9p-4 ${tg}: the overview says it is not signed in, with the MR tab's ways in`) : say(`R9p-4 ${tg}: signed out, the overview says nothing about the merge request counts`)
    })
    checkFails.push(...bad)
  }
  if (want('r9q')) {
    // Round 9q: the page checks of points 2, 3, 9-20. Every check here fails on 4c49e95.
    const bad = []
    const say = (m) => (bad.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const TOUCH = !process.env.MOUSE && VW <= 820
    const tg = `${VW}x${VH}${TOUCH ? ' touch' : ' mouse'}${process.env.SIDE ? ' side' : ''}${process.env.LOCALE ? ' ' + process.env.LOCALE : ''}${STATE ? ' ' + STATE : ''} ${THEME}`
    const step = async (name, fn) => { try { await fn() } catch (e) { say(`R9q ${name} ${tg}: the check stopped: ${String(e.message).split('\n')[0]}`) } }
    const esc = async (n = 3) => { for (let i = 0; i < n && (await page.$('.overlay, .menu, .sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
    const VIEWS = process.env.SIDE ? ['Graph', 'MR / PR'] : ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Settings']
    const only = (process.env.R9Q || '').split(',').filter(Boolean)
    const doing = (k) => !only.length || only.includes(k)
    // 15-17: controls in the same bar have one height and one text size; a disabled button has no box of its own and keeps 3:1
    if (doing('bars')) await step('bars', async () => {
      const out = []
      for (const v of VIEWS) {
        await esc(); await clickTab(v).catch(() => {}); await sleep(1200)
        const r = await page.evaluate(() => {
          const res = []
          const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return 0; const [r, g, b] = m.slice(0, 3).map((x) => { x = +x / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
          const bgOf = (e) => { for (let p = e; p; p = p.parentElement) { const c = getComputedStyle(p).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c) && !/, 0\)$/.test(c)) return c } return getComputedStyle(document.body).backgroundColor }
          const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
          for (const bar of document.querySelectorAll('#main .history-bar, #main .rov-counts, #main .rov-selbar, #main .rv-bar, #main .pd-bar, header #toolbar, header .toolbar')) {
            if (!bar.getClientRects().length) continue
            const ctl = [...bar.querySelectorAll(':scope > button, :scope > .btn, :scope > * > button.btn, :scope > .segmented, :scope > .branch-chip, :scope > .graph-search-wrap, :scope > .rv-search-wrap, :scope > input')].filter((e) => e.getClientRects().length && !e.closest('.menu') && !e.matches('.rov-pick, label') && getComputedStyle(e).visibility !== 'hidden')
            const btns = ctl.filter((e) => e.matches('button, .btn') && !e.matches('.icon-btn, .rov-count, .tab, .search-clear') && e.textContent.trim())
            const hs = new Map(), fs = new Map()
            for (const e of ctl.filter((e) => !e.matches('.icon-btn, .rov-count, .search-clear'))) { const h = Math.round(e.getBoundingClientRect().height); (hs.get(h) || hs.set(h, []).get(h)).push(e.textContent.trim().slice(0, 14) || e.className.split(' ')[0]) }
            for (const e of btns) { const f = getComputedStyle(e).fontSize; (fs.get(f) || fs.set(f, []).get(f)).push(e.textContent.trim().slice(0, 14)) }
            const nm = bar.className.split(' ')[0] || bar.id
            if (hs.size > 1) res.push(`${nm}: heights ${[...hs].map(([h, w]) => `${h} (${w.join(', ')})`).join(' / ')}`)
            if (fs.size > 1) res.push(`${nm}: text sizes ${[...fs].map(([f, w]) => `${f} (${w.join(', ')})`).join(' / ')}`)
            for (const e of bar.querySelectorAll('button:disabled, button[aria-disabled=true]')) {
              if (!e.getClientRects().length) continue
              const cs = getComputedStyle(e)
              if (cs.borderTopStyle === 'dashed' || cs.borderTopStyle === 'dotted') res.push(`${nm}: disabled "${e.textContent.trim().slice(0, 14)}" has a ${cs.borderTopStyle} box`)
              const op = parseFloat(cs.opacity) || 1
              const c = ratio(cs.color, bgOf(e))
              if (c * op < 3 && c < 3) res.push(`${nm}: disabled "${e.textContent.trim().slice(0, 14)}" at ${c.toFixed(1)}:1`)
              if (!e.title && !e.getAttribute('aria-describedby') && !e.closest('[title]')) res.push(`${nm}: disabled "${e.textContent.trim().slice(0, 14)}" gives no reason`)
            }
          }
          return res
        })
        for (const x of r) out.push(`${v}: ${x}`)
      }
      out.length ? say(`R9q-15 ${tg}: ${out.slice(0, 8).join('; ')}`) : ok(`R9q-15 ${tg}: one height and text size per bar; disabled buttons quiet with a reason`)
    })
    // 14: one frame around the graph search (the field inside draws none)
    if (doing('frame')) await step('frame', async () => {
      await esc(); await clickTab('Graph'); await sleep(900)
      if (await page.evaluate(() => !!document.querySelector('.history-bar:not(.search-open) .graph-search-btn')?.getClientRects().length)) await page.evaluate(() => document.querySelector('.graph-search-btn').click())
      await sleep(300)
      const n = await page.evaluate(() => {
        const sb = [...document.querySelectorAll('.history-bar .graph-search')].find((e) => e.getClientRects().length)
        if (!sb) return -1
        let frames = 0
        const drawn = (cs, pre) => { const w = parseFloat(cs.borderTopWidth); return w > 0 && cs.borderTopStyle !== 'none' && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.borderTopColor) && (!pre || (cs.content && cs.content !== 'none' && cs.content !== 'normal')) }
        for (let e = sb; e && !e.classList.contains('history-bar'); e = e.parentElement) { if (drawn(getComputedStyle(e))) frames++; if (drawn(getComputedStyle(e, '::before'), true)) frames++ }
        return frames
      })
      n < 0 ? ok(`R9q-14 ${tg}: no graph search on screen`) : n === 1 ? ok(`R9q-14 ${tg}: one frame around the search`) : say(`R9q-14 ${tg}: the graph search has ${n} frames (a second line inside)`)
    })
    // 2: every shortcut the shortcuts dialog lists does what it says, at every width and in the side panel
    if (doing('keys')) await step('keys', async () => {
      await esc(); await clickTab('Graph'); await until(() => page.$('.commit-row[data-hash]'), 'graph rows', 8000).catch(() => {}); await sleep(600)
      const off = async () => { await page.evaluate(() => { document.activeElement?.blur?.(); window.__r9qMark = 1 }); await sleep(100) }
      const out = []
      await off(); await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control'); await sleep(500)
      if (!(await page.evaluate(() => !!document.querySelector('.palette')?.getClientRects().length))) out.push('Ctrl+. opened no command palette')
      await esc()
      await off()
      const sel = () => page.evaluate(() => (document.querySelector('#main .commit-row.kbd') || document.querySelector('#main .commit-row.selected, #main .commit-row[aria-selected=true]'))?.dataset.hash || '')
      const s0 = await sel(); await page.keyboard.press('j'); await sleep(300); const s1 = await sel(); await page.keyboard.press('ArrowDown'); await sleep(300); const s2 = await sel()
      if (!s1 || s1 === s0 || !s2 || s2 === s1) out.push(`j / ↓ did not move through the graph (${s0.slice(0, 7) || '-'} → ${s1.slice(0, 7) || '-'} → ${s2.slice(0, 7) || '-'})`)
      await page.keyboard.press('Enter'); await sleep(900)
      const open = await page.evaluate(() => !![...document.querySelectorAll('.cd-acts, .commit-inline')].find((e) => e.getClientRects().length))
      if (!open) { out.push('Enter did not open the commit'); await page.screenshot({ path: path.join(OUT, `r9q-enter-${VW}.png`) }) }
      await page.keyboard.press('Escape'); await sleep(500)
      if (open && (await page.evaluate(() => !!document.querySelector('.sheet .cd-acts')?.getClientRects().length))) out.push('Esc did not close the commit')
      await off(); await page.keyboard.press('/'); await sleep(500)
      const sl = await page.evaluate(() => { const a = document.activeElement; return !!a && a.matches('.graph-search, input') && a.getClientRects().length > 0 && a.getBoundingClientRect().width > 40 })
      if (!sl) out.push('/ did not open and focus the search')
      await off(); await page.keyboard.press('F5'); await sleep(800)
      if (!(await page.evaluate(() => window.__r9qMark === 1))) out.push('F5 reloaded the page instead of refreshing')
      out.length ? say(`R9q-2 ${tg}: ${out.join('; ')}`) : ok(`R9q-2 ${tg}: every listed shortcut works`)
    })
    // 3: tabbing forwards and backwards, the focused control is never under a sticky or fixed bar
    if (doing('focus')) await step('focus', async () => {
      const out = []
      for (const v of VIEWS) {
        await esc(); await clickTab(v).catch(() => {}); await sleep(1000)
        await page.evaluate(() => { document.activeElement?.blur?.(); document.querySelector('#tabs .tab[aria-selected="true"]')?.focus() })
        for (const key of ['Tab', 'Shift+Tab']) {
          for (let i = 0; i < 45; i++) {
            if (key === 'Tab') await page.keyboard.press('Tab'); else { await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift') }
            await sleep(60)
            const c = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
              const a = document.activeElement
              if (!a || a === document.body || a.closest('.overlay, .menu, .sheet, header, #tabs')) return done(null)
              const r = a.getBoundingClientRect()
              if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return done(null)
              const pts = [[r.left + r.width / 2, r.top + Math.min(r.height / 2, 6)], [r.left + r.width / 2, r.bottom - Math.min(r.height / 2, 6)]]
              for (const [x, y] of pts) {
                if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) continue
                const top = document.elementFromPoint(x, y)
                if (!top || a.contains(top) || top.contains(a)) continue
                for (let p = top; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p).position; if ((ps === 'sticky' || ps === 'fixed') && !p.contains(a)) return done(`${(a.getAttribute('aria-label') || a.textContent || a.placeholder || a.className).trim().slice(0, 24)} under ${p.className.split(' ')[0] || p.tagName}`) }
              }
              done(null)
            }))))
            if (c) out.push(`${v} (${key}): ${c}`)
          }
        }
      }
      const u = [...new Set(out)]
      u.length ? say(`R9q-3 ${tg}: ${u.slice(0, 6).join('; ')}`) : ok(`R9q-3 ${tg}: no focused control is covered, forwards and backwards`)
    })
    // 9-13: no visible text is cut without an ellipsis; none is an ellipsis after fewer than four letters while something
    // beside it has room; no two neighbours overlap; no separator ends a wrapped line; a switch's choice is one line
    if (doing('cut')) await step('cut', async () => {
      const out = []
      for (const v of VIEWS) {
        await esc(); await clickTab(v).catch(() => {}); await sleep(v === 'Repo Overview' ? 4500 : 1300)
        const r = await page.evaluate(() => {
          const res = []
          const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.menu, .overlay, [aria-hidden=true], .sr-only, .fit-icon')
          const root = document.querySelector('#main') || document.body
          const scope = [...root.querySelectorAll('*'), ...document.querySelectorAll('header *')]
          for (const e of scope) {
            if (!vis(e) || !e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
            if (e.matches('input, textarea, select, option, pre, code, .diff *, .log *, .cm-line, .dv *')) continue
            const cs = getComputedStyle(e)
            const r = e.getBoundingClientRect()
            if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
            const txt = e.textContent.trim()
            const cut = e.scrollWidth > e.clientWidth + 1 && cs.overflowX !== 'visible'
            if (cut && !/auto|scroll/.test(cs.overflowX) && (cs.textOverflow !== 'ellipsis' || /flex|grid/.test(cs.display))) res.push(`"${txt.slice(0, 20)}" cut without an ellipsis${cs.textOverflow === 'ellipsis' ? ' (a flex box draws none)' : ''}`)
            // its text runs out of its own box (overflow visible), under whatever follows
            if (!cut && cs.overflowX === 'visible' && !/^inline$|contents/.test(cs.display) && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && cs.whiteSpace !== 'normal') {
              const n = e.nextElementSibling, nb = n && n.getClientRects().length && n.getBoundingClientRect()
              if (nb && Math.abs(nb.top - r.top) < r.height && nb.left < r.left + e.scrollWidth - 2 && nb.left >= r.right - 2) res.push(`"${txt.slice(0, 20)}" runs out of its box under "${n.textContent.trim().slice(0, 14)}"`)
            }
            // cut hard by its box: the text runs past an ancestor that clips (no ellipsis there)
            if (!cut) {
              for (let a = e.parentElement, k = 0; a && k < 4 && a !== root; a = a.parentElement, k++) {
                const as = getComputedStyle(a)
                if (/auto|scroll/.test(as.overflowX)) break
                if (as.overflowX === 'hidden' || as.overflowX === 'clip') {
                  const q = a.getBoundingClientRect()
                  if (r.right > q.right + 2 && r.left < q.right - 2 && as.textOverflow !== 'ellipsis') res.push(`"${txt.slice(0, 20)}" is cut hard by its box`)
                  break
                }
              }
            }
            if (cut && cs.textOverflow === 'ellipsis') {
              const fs = parseFloat(cs.fontSize) || 12
              const wide = /[\u2e80-\u9fff\uac00-\ud7af]/.test(txt) ? fs : fs * 0.58
              const kept = Math.floor(Math.max(0, e.clientWidth - fs) / wide)
              if (kept < 4 && [...txt].length >= 4) {
                const p = e.parentElement, pr = p.getBoundingClientRect()
                const used = [...p.children].filter((c) => c.getClientRects().length && getComputedStyle(c).position !== 'absolute').reduce((w, c) => w + c.getBoundingClientRect().width, 0)
                const gp = getComputedStyle(p)
                const room = p.clientWidth - used - (parseFloat(gp.paddingLeft) + parseFloat(gp.paddingRight)) - (parseFloat(gp.columnGap) || 0) * Math.max(0, p.children.length - 1)
                const sib = [...p.children].find((c) => c !== e && c.getClientRects().length && c.textContent.trim() && (c.scrollWidth <= c.clientWidth ? c.getBoundingClientRect().width > 80 : c.clientWidth > Math.max(fs * 6, e.clientWidth * 3)))
                const part = e.closest('.ref, .sync, .rv-route, .fit-part')
                if (room > 24 || sib || part) res.push(`"${txt.slice(0, 20)}" shows ${kept} letters while ${room > 24 ? Math.round(room) + ' px beside it are free' : sib ? 'its neighbour "' + sib.textContent.trim().slice(0, 14) + '" keeps its room' : 'a part of a name shows its letters, not its icon'}`)
              }
            }
          }
          // neighbours that overlap (a pill cut by the next one)
          for (const p of root.querySelectorAll('.sync, .pill, .ref, .chip, .rv-chip')) {
            const n = p.nextElementSibling
            if (!n || !vis(p) || !vis(n) || getComputedStyle(n).position === 'absolute') continue
            const a = p.getBoundingClientRect(), b = n.getBoundingClientRect()
            if (Math.abs(a.top - b.top) < 4 && a.right > b.left + 1.5 && a.left < b.left) res.push(`"${p.textContent.trim().slice(0, 16)}" runs under "${n.textContent.trim().slice(0, 16)}"`)
          }
          // a separator at a line's end or start
          for (const s of root.querySelectorAll('.rov-count-sep')) {
            if (!s.getClientRects().length || getComputedStyle(s).display === 'none') continue // (it is aria-hidden: not the text filter)
            const mid = (x) => { const q = x.getBoundingClientRect(); return (q.top + q.bottom) / 2 }
            const a = s.previousElementSibling, b = s.nextElementSibling
            if (!a || !b || !vis(b) || Math.abs(mid(a) - mid(s)) > 6 || Math.abs(mid(b) - mid(s)) > 6) res.push('a separator ends or starts a line of the counts')
          }
          // a switch's choice on one line
          for (const b of root.querySelectorAll('.segmented > button')) {
            if (!vis(b)) continue
            const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT)
            for (let n = tw.nextNode(); n; n = tw.nextNode()) {
              if (!n.textContent.trim()) continue
              const rs = document.createRange(); rs.selectNodeContents(n)
              const lines = new Set([...rs.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top / 4)))
              if (lines.size > 1) { res.push(`the switch's "${b.textContent.trim()}" wraps onto ${lines.size} lines`); break }
            }
          }
          return [...new Set(res)]
        })
        for (const x of r) out.push(`${v}: ${x}`)
      }
      out.length ? say(`R9q-9 ${tg}: ${out.slice(0, 8).join('; ')}${out.length > 8 ? ` (+${out.length - 8})` : ''}`) : ok(`R9q-9 ${tg}: no text cut hard, none squeezed under four letters beside room, no overlap, no separator at a line's end`)
    })
    // 7: the state table: each view's words for this state, logged for the report; one wording per state
    if (doing('states') && STATE && !process.env.SIDE) await step('states', async () => {
      const rows = {}
      for (const v of ['Repo Overview', 'MR / PR', 'Pipelines']) {
        await esc(); await clickTab(v).catch(() => {}); await sleep(v === 'Repo Overview' ? 4500 : 2500)
        rows[v] = await page.evaluate((v) => {
          const sel = v === 'Repo Overview' ? '.rov-counts [class*="rov-mr"], .rov-mr-out, .rov-mr-http, .rov-mr-err' : '#main .banner, #main .empty, #main .signin-card, #main .setup-card, #main .pipes-problem, #main [role=alert], #main [role=status]'
          return [...new Set([...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))].join(' | ').slice(0, 400)
        }, v)
        await page.screenshot({ path: path.join(OUT, `r9q-state-${STATE}-${v.replace(/\W+/g, '')}.png`) })
      }
      rows.header = await page.evaluate(() => [...document.querySelectorAll('#branchLine .ci, #branchLine .rv-chip, #branchLine .mr-pill, #branchLine [class*="mr-"]')].filter((e) => e.getClientRects().length).map((e) => (e.title || e.innerText).replace(/\s+/g, ' ').trim()).join(' | ').slice(0, 200))
      for (const [k, x] of Object.entries(rows)) console.log(`STATE-TABLE ${STATE} | ${k} | ${x || '(nothing)'}`)
      const out = []
      if (STATE === 'signedout' && /merge request/i.test(rows.Pipelines)) out.push('signed out, Pipelines speaks of merge requests')
      if (STATE === 'http' && !/http/i.test(rows['Repo Overview'])) out.push('http not yet allowed, Repo Overview does not say why')
      if (STATE === 'offline') {
        const reach = Object.entries(rows).filter(([k]) => k !== 'header').map(([k, x]) => [k, (x.match(/Could not reach[^.]*\./) || [''])[0]]).filter(([, s]) => s)
        if (new Set(reach.map(([, s]) => s)).size > 1) out.push(`offline is said in ${new Set(reach.map(([, s]) => s)).size} wordings`)
      }
      out.length ? say(`R9q-7 ${tg}: ${out.join('; ')}`) : ok(`R9q-7 ${tg}: one wording for ${STATE}`)
    })
    // 18: the commit's More menu leaves out what has a button beside it, and names no commit again
    if (doing('more') && VW >= 1024 && !process.env.SIDE) await step('more', async () => {
      await esc(); await clickTab('Graph'); await until(() => page.$('.commit-row[data-hash]'), 'graph rows', 8000).catch(() => {})
      await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][3]?.click()); await sleep(1200)
      const opened = await page.evaluate((more) => { const b = [...document.querySelectorAll('.cd-acts button')].find((x) => x.getClientRects().length && ((x.getAttribute('aria-label') || '') === more || /more/i.test(x.getAttribute('aria-label') || ''))); b?.click(); return !!b }, TRL('More'))
      await sleep(500)
      const M = await page.evaluate(() => {
        const m = document.querySelector('.menu'); if (!m) return null
        const besides = [...document.querySelectorAll('.cd-acts > .btn')].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim())
        return { head: !!m.querySelector(':scope > .label'), items: [...m.querySelectorAll(':scope > button, :scope > .item, :scope > [role=menuitem]')].map((b) => b.textContent.trim()), besides }
      })
      await esc()
      if (!opened || !M) return say(`R9q-18 ${tg}: the commit's More menu did not open`)
      const out = []
      if (M.head) out.push('it starts with a line naming the commit')
      const ck = TRL('Checkout'), br = TRL('Create branch here…')
      if (M.besides.includes(ck) && M.items.some((x) => x === ck)) out.push('Checkout is a button beside it and in it')
      if (M.besides.includes(TRL('Branch')) && M.items.some((x) => x === br)) out.push('Create branch is a button beside it and in it')
      out.length ? say(`R9q-18 ${tg}: ${out.join('; ')}`) : ok(`R9q-18 ${tg}: More holds only what has no button beside it`)
    })
    // 19: one file's +/− is shown once, on its own header (MR file view, Commit, Compare)
    if (doing('stat') && !process.env.SIDE) await step('stat', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 1), 'mr list', 10000).catch(() => {})
      await page.evaluate(() => document.querySelector('.review-row')?.click()); await until(() => page.$('.mr-detail'), 'mr page', 8000).catch(() => {}); await sleep(800)
      await page.evaluate(() => [...document.querySelectorAll('.mrd-tabs button, .mr-detail [role=tab]')].find((b) => /^(Changes|⟦Changes)/.test(b.textContent.trim()) || b.dataset.tab === 'changes')?.click()); await sleep(1200)
      await page.evaluate(() => document.querySelector('.mr-detail .cmp-file, .mr-detail [data-path]')?.click()); await sleep(1500)
      const S = await page.evaluate(() => {
        const files = [...document.querySelectorAll('.dv-file')].filter((e) => e.getClientRects().length)
        const bar = [...document.querySelectorAll('.dv-bar .dv-count')].filter((e) => e.getClientRects().length && e.textContent.trim())
        return { files: files.length, bar: bar.length }
      })
      if (!S.files) return ok(`R9q-19 ${tg}: no file view on screen`)
      S.files === 1 && S.bar ? say(`R9q-19 ${tg}: one file, and its +/− is in the bar and on its header`) : ok(`R9q-19 ${tg}: +/− once (${S.files} file(s))`)
    })
    // 8: the header's CI state and MR !42's pipeline say the same (one source in the fake data)
    if (doing('ci') && !process.env.SIDE && VW >= 1024 && !STATE) await step('ci', async () => {
      await esc()
      const hd = await page.evaluate(() => { const c = [...document.querySelectorAll('#branchLine .ci')].find((e) => e.getClientRects().length); return c ? ((c.className.match(/\bci-(\w+)/) || [])[1] || '') : '' })
      await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 1), 'mr list', 10000).catch(() => {})
      await page.evaluate(() => [...document.querySelectorAll('.review-row')].find((r) => /!42\b/.test(r.textContent))?.click()); await until(() => page.$('.mr-detail'), 'mr page', 8000).catch(() => {}); await sleep(1500)
      const mr = await page.evaluate(() => { const d = document.querySelector('.mr-detail'); if (!d) return ''; const c = [...d.querySelectorAll('.mrw-row')].map((e) => (e.className.match(/\bci-(failed|success|passed|running|pending|canceled|skipped|manual)\b/) || [])[1]).find(Boolean); return c || '' })
      await esc()
      const same = (x) => ({ success: 'passed' }[x] || x)
      if (!hd || !mr) ok(`R9q-8 ${tg}: header CI "${hd || '-'}", MR !42 "${mr || '-'}" (one of them not shown)`)
      else same(hd) === same(mr) ? ok(`R9q-8 ${tg}: the header and MR !42 both say ${same(hd)}`) : say(`R9q-8 ${tg}: the header says CI ${hd} while MR !42 says ${mr}`)
    })
    // 20: after a confirm that starts work, the button that asked is busy from the click on
    if (doing('busy') && !process.env.SIDE && VW >= 1024) await step('busy', async () => {
      const g = (...x) => { try { return execFileSync('git', ['-C', repo, ...x], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' } }
      const head0 = g('rev-parse', 'HEAD')
      g('reset', '-q')
      await esc(); await clickTab('Commit'); await until(() => page.$('#main [data-path]'), 'changed files', 8000).catch(() => {}); await sleep(600)
      await page.evaluate(() => { const ta = document.querySelector('.commit-box textarea'); if (ta) { ta.focus(); ta.value = 'chore: r9q busy check'; ta.dispatchEvent(new Event('input', { bubbles: true })) } }); await sleep(300)
      const btn = await page.evaluateHandle(() => [...document.querySelectorAll('.commit-box .btn.primary')].find((b) => b.getClientRects().length && !b.title))
      if (!btn.asElement()) return say(`R9q-20 ${tg}: no commit button`)
      await btn.asElement().click()
      await until(() => page.$('.overlay .dialog'), 'confirm', 6000).catch(() => {})
      const okBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.overlay .dialog button')].reverse().find((b) => b.classList.contains('primary')))
      if (!okBtn.asElement()) { await esc(); return ok(`R9q-20 ${tg}: no confirm asked (something was staged)`) }
      // watch from before the click: a fast commit can be done before any one look would catch it busy
      await page.evaluate(() => { window.__r9qBusy = { btn: false, bar: false }; const look = () => { if ([...document.querySelectorAll('.commit-box .btn.primary')].some((b) => b.getAttribute('aria-busy') === 'true')) window.__r9qBusy.btn = true; if (document.querySelector('.loading')) window.__r9qBusy.bar = true }; window.__r9qObs?.disconnect(); window.__r9qObs = new MutationObserver(look); window.__r9qObs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-busy', 'class'] }) })
      await okBtn.asElement().click()
      await sleep(1500)
      const busy = await page.evaluate(() => { window.__r9qObs?.disconnect(); return window.__r9qBusy })
      await sleep(3500)
      if (g('rev-parse', 'HEAD') !== head0) { g('reset', '-q', '--soft', head0); g('reset', '-q') }
      busy.btn ? ok(`R9q-20 ${tg}: Commit all is busy from the confirm on${busy.bar ? ', with the loading bar' : ''}`) : say(`R9q-20 ${tg}: after "Commit all" is confirmed nothing shows it is working`)
    })
    checkFails.push(...bad)
  }
  if (want('r9r')) {
    // Round 9r: the page checks of points 1, 2, 3 and 5. Every check here fails on e0a3ceb.
    const bad = []
    const say = (m) => (bad.push(m), console.log('CHECK FAIL', m))
    const ok = (m) => console.log('CHECK ok', m)
    const TOUCH = !process.env.MOUSE && VW <= 820
    const tg = `${VW}x${VH}${TOUCH ? ' touch' : ' mouse'}${process.env.SIDE ? ' side' : ''}${process.env.LOCALE ? ' ' + process.env.LOCALE : ''}${STATE ? ' ' + STATE : ''} ${THEME}`
    const step = async (name, fn) => { try { await fn() } catch (e) { say(`R9r ${name} ${tg}: the check stopped: ${String(e.message).split('\n')[0]}`) } }
    const esc = async (n = 3) => { for (let i = 0; i < n && (await page.$('.overlay, .menu, .sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
    const only = (process.env.R9R || '').split(',').filter(Boolean)
    const doing = (k) => !only.length || only.includes(k)
    // 2, 3: a remote part and "not published" show their whole word or only their icon; the branch keeps ~12 letters first
    if (doing('parts')) await step('parts', async () => {
      const out = []
      // first right after a fresh load (the fonts and the panes settle with no DOM change), then in each view
      await page.reload(); await until(() => page.$('.commit-row[data-hash]'), 'graph after reload', 15000).catch(() => {}); await sleep(2500)
      for (const v of process.env.SIDE ? ['Graph'] : ['(after load)', 'Graph', 'Graph, a commit open', 'Graph, the merge open', 'Graph, after a resize', 'Repo Overview', 'Commit']) {
        if (v === 'Graph, a commit open') { await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][7]?.click()); await sleep(1500) }
        else if (v === 'Graph, after a resize') { await esc(); const vp = page.viewport(); await page.setViewport({ ...vp, width: vp.width + 600 }); await sleep(800); await page.setViewport(vp); await sleep(1200) }
        else if (v === 'Graph, the merge open') { await esc(); await clickTab('Graph').catch(() => {}); await sleep(800); await clickText('.commit-row', 'Merge branch').catch(() => {}); await sleep(1500) }
        else if (v !== '(after load)') { await esc(); await clickTab(v).catch(() => {}); await sleep(1200) }
        const r = await page.evaluate(() => {
          const res = []
          const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
          for (const t of document.querySelectorAll('.ref-remote, .sync-unpub, .fit-part')) {
            if (!vis(t) || t.classList.contains('fit-icon')) continue
            const w = t.querySelector(':scope > .fit-t') || t
            const box = t.parentElement?.closest('.ref, .chip, .sync, .rov-branch') || t.parentElement
            let clip = false; for (let p = t.parentElement; p && !p.matches('.commit-row, body'); p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible' && t.getBoundingClientRect().right > p.getBoundingClientRect().right + 1) { clip = true; break }
            const tw = document.createRange(); tw.selectNodeContents(w); const textR = tw.getBoundingClientRect().right
            for (let p = w; p && !p.matches('.commit-row, body'); p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible' && textR > p.getBoundingClientRect().right + 1) { clip = true; break }
            const natural = (() => { const c = document.createElement('span'); const cs = getComputedStyle(w); c.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font};letter-spacing:${cs.letterSpacing}`; c.textContent = w.textContent; document.body.append(c); const x = c.getBoundingClientRect().width; c.remove(); return x })()
            const room = w.getBoundingClientRect().width - (parseFloat(getComputedStyle(w).paddingLeft) || 0) - (parseFloat(getComputedStyle(w).paddingRight) || 0)
            if (w !== t && natural > room + 0.25) clip = true
            const cut = clip || w.scrollWidth > w.clientWidth + 1 || (w.getBoundingClientRect().right > t.getBoundingClientRect().right + 1) || (box && getComputedStyle(box).overflowX !== 'visible' && t.getBoundingClientRect().right > box.getBoundingClientRect().right + 1)
            if (cut) res.push(`"${w.textContent.trim()}" is cut (${Math.round(w.clientWidth)} of ${w.scrollWidth} px)`)
          }
          const unpub = [...document.querySelectorAll('.sync-unpub')].find(vis)
          const name = [...document.querySelectorAll('#branchLine .branch-chip .ellipsis, header .branch-chip .ellipsis')].find(vis)
          if (unpub && !unpub.classList.contains('fit-icon') && name && name.scrollWidth > name.clientWidth + 1) {
            const fs = parseFloat(getComputedStyle(name).fontSize) || 12
            const kept = Math.floor(name.clientWidth / (fs * 0.58))
            if (kept < 12) res.push(`"not published" keeps its word while the branch keeps about ${kept} letters`)
          }
          return [...new Set(res)]
        })
        for (const x of r) out.push(`${v}: ${x}`)
      }
      const u = [...new Set(out)]
      u.length ? say(`R9r-2 ${tg}: ${u.slice(0, 6).join('; ')}`) : ok(`R9r-2 ${tg}: whole words or icons; the branch name first`)
    })
    // 1: offline, timed out, signed out, http: MR / PR and Pipelines show the same notice parts, in the same order and place
    if (doing('notice') && STATE && !['bulk', 'loading', 'empty', 'gitfail'].includes(STATE) && !process.env.SIDE) await step('notice', async () => {
      const sig = async (v) => {
        await esc(); await clickTab(v).catch(() => {}); await sleep(2500)
        // a slow runner draws the notice later: wait up to 8 s more for one to show
        await until(() => page.evaluate(() => [...document.querySelectorAll('#main .banner, #main .setup-card, #main .pipes-problem, #main .srv-problems, #main .http-notice')].some((e) => e.getClientRects().length)), 'a notice', 8000).catch(() => {})
        return page.evaluate(() => {
          const out = []
          const kids = [...document.querySelectorAll('#main .banner, #main .setup-card, #main .pipes-problem, #main .srv-problems, #main .http-notice')].filter((e) => e.getClientRects().length && !e.parentElement.closest('.banner, .setup-card, .pipes-problem, .srv-problems'))
          for (const e of kids) {
            const nested = !!e.querySelector('.setup-card, .banner')
            const btns = [...e.querySelectorAll('button, a')].filter((b) => b.getClientRects().length).map((b) => `${b.tagName}.${[...b.classList].filter((c) => /^(btn|sm|primary|linkish|link)$/.test(c)).sort().join('.')}`)
            const r = e.getBoundingClientRect()
            out.push(`${e.className.split(' ')[0]}${nested ? '[nested]' : ''}(${btns.join(',')})@${Math.round(r.left)}`)
          }
          // round 9s, item 15: no second message below a notice ("Could not load … Fix the problem above")
          const second = [...document.querySelectorAll('#main .empty')].filter((e) => e.getClientRects().length && /\bempty\b/.test(e.className) && e.querySelector('[data-i="alert"]'))
          if (kids.length && second.length) out.push('[second message: ' + second[0].textContent.trim().slice(0, 50) + ']')
          return out.join(' ')
        })
      }
      const mr = await sig('MR / PR'), pp = await sig('Pipelines')
      mr === pp && mr && !/nested/.test(mr) ? ok(`R9r-1 ${tg}: one notice in both tabs: ${mr}`) : say(`R9r-1 ${tg}: MR / PR shows "${mr}", Pipelines "${pp}"`)
    })
    // 5: every text field of a dialog is one field: border, corner, text size and height (the people picker's too)
    // round 9r, row 28: the MR sheet's title is never cut, in any language (it wraps or becomes the short !42)
    if (doing('sheet') && !process.env.SIDE) await step('sheet', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 1), 'mr list', 8000)
      await page.evaluate(() => [...document.querySelectorAll('.review-row')].find((x) => x.textContent.includes('price, brand and stock'))?.click())
      await until(() => page.evaluate(() => [...document.querySelectorAll('.sheet-title')].some((e) => e.getClientRects().length && /!\d|Merge|Solicitud|マージ|머지|合并|Merge/i.test(e.textContent))), 'mr sheet', 8000).catch(() => {})
      await sleep(900)
      const r = await page.evaluate(() => {
        const out = []
        for (const e of document.querySelectorAll('.sheet-title')) {
          if (!e.getClientRects().length) continue
          const cs = getComputedStyle(e), c = document.createElement('span')
          c.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font};letter-spacing:${cs.letterSpacing}`; c.textContent = e.textContent; document.body.append(c)
          const nat = c.getBoundingClientRect().width; c.remove()
          const room = e.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
          if (cs.whiteSpace === 'nowrap' && nat > room + 0.25) out.push(`"${e.textContent}" is cut (${nat.toFixed(1)} in ${room.toFixed(1)} px)`)
          else out.push('ok:' + e.textContent)
        }
        return out
      })
      const cut = r.filter((x) => !x.startsWith('ok:'))
      !r.length ? say(`R9r-28 ${tg}: no sheet title found`) : cut.length ? say(`R9r-28 ${tg}: ${cut.join('; ')}`) : ok(`R9r-28 ${tg}: the sheet title is whole (${r.map((x) => x.slice(3)).join(', ')})`)
    })
    // round 9r, item 15: at 390 and 320 a list row that opens something below or beside it shows that thing's first
    // lines without a scroll (Commit's diff opened at y 683 of 844, only its toolbar seen)
    if (doing('opened') && !process.env.SIDE) await step('opened', async () => {
      const LISTS = [['Graph', '#main .commit-row[data-hash]'], ['Commit', '#main .changes-list .item[data-path], #main .item[data-path]'], ['Stash', '#main [data-stash], #main .stash-row'], ['Worktrees', '#main [data-wt]'], ['MR / PR', '#main .review-row'], ['Pipelines', '#main .pipe-row'], ['Reflog', '#main .reflog-row']]
      const f = [], seen = []
      for (const [tabName, sel] of LISTS) {
        await esc(); await esc(); await clickTab(tabName).catch(() => {}); await sleep(1200)
        const clicked = await page.evaluate((sel) => { const r = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && e.getBoundingClientRect().top < innerHeight - 40); if (!r) return false; r.scrollIntoView({ block: 'nearest' }); r.click(); return true }, sel)
        if (!clicked) continue
        await sleep(1600)
        const r = await page.evaluate(() => {
          const vis = (e) => e && e.getClientRects().length
          const el = [...document.querySelectorAll('.sheet, .inline-detail, .commit-inline, .inline-commit, .diff-pane:has(.dv)')].filter(vis).pop()
          if (!el) return { dbg: [...document.querySelectorAll('[class*=dv-], .segmented')].filter(vis).slice(0, 3).map((e) => { let p = e, o = []; for (let i = 0; i < 6 && p; i++, p = p.parentElement) o.push(p.className + '@' + Math.round(p.getBoundingClientRect().top)); return o.join(' < ') }).join(' || ') }
          const body = el.querySelector('.sheet-body, .inline-body') || el
          const first = [...body.querySelectorAll('.dl, .diff-line, tr, .item, .row, p, .pl, .kv, h3, .commit-msg, .commit-subject')].find((x) => vis(x) && x.getBoundingClientRect().height > 4)
          const top = el.getBoundingClientRect().top, ft = first ? first.getBoundingClientRect().top : body.getBoundingClientRect().top
          return { top: Math.round(top), first: Math.round(ft), vh: innerHeight, focusIn: el.contains(document.activeElement) }
        })
        if (!r || r.dbg !== undefined) { seen.push(`${tabName}: nothing opened below ${r?.dbg || ''}`); continue }
        seen.push(`${tabName} ${r.top}/${r.first}`)
        if (r.first > r.vh - 48 || r.top > r.vh * 0.5) f.push(`${tabName}: opened at y ${r.top}, its first line at ${r.first} of ${r.vh}`)
      }
      f.length ? say(`R9r-15 ${tg}: ${f.join('; ')}`) : ok(`R9r-15 ${tg}: what a row opens shows its first lines (${seen.join(', ')})`)
    })
    // round 9r, item 14: Split where both sides have room (about 600 px), shown as Unified below it (the button says why),
    // and Split comes back by itself when the pane is wide again
    if (doing('split') && !process.env.SIDE) await step('split', async () => {
      await esc(); await clickTab('Commit'); await sleep(1000)
      await page.evaluate(() => [...document.querySelectorAll('#main .item[data-path]')].find((e) => e.getClientRects().length)?.click())
      await until(() => page.$('#main .dv .segmented'), 'diff bar', 8000)
      await page.evaluate(() => [...document.querySelectorAll('#main .dv .segmented button')].find((b) => /Split/.test(b.textContent))?.click())
      await sleep(900)
      const probe = () => page.evaluate(() => {
        const dv = document.querySelector('#main .dv'), host = dv?.parentElement
        const sb = [...document.querySelectorAll('#main .dv .segmented button')].find((b) => /Split/.test(b.textContent))
        return { w: Math.round(host?.clientWidth || 0), split: !!dv?.classList.contains('dv-split'), over: dv ? dv.scrollWidth > dv.clientWidth + 2 : false, title: sb?.title || '' }
      })
      const a = await probe()
      const out = []
      if (a.w < 600 && (a.split || !a.title)) out.push(`pane ${a.w} px: Split ${a.split ? 'kept' : 'shown as Unified'}${a.title ? '' : ', the button does not say why'}`)
      if (a.w >= 600 && !a.split) out.push(`pane ${a.w} px: Split not shown though there is room`)
      if (a.over) out.push(`pane ${a.w} px: the diff is wider than its pane`)
      // the other way: wider, and Split is back
      const vp = page.viewport()
      if (a.w < 600) { await page.setViewport({ ...vp, width: 1900 }); await sleep(900); const b = await probe(); if (b.w >= 600 && !b.split) out.push(`widened to ${b.w} px: Split did not come back`); await page.setViewport(vp); await sleep(600) }
      await page.evaluate(() => [...document.querySelectorAll('#main .dv .segmented button')].find((b) => /Unified/.test(b.textContent))?.click())
      out.length ? say(`R9r-14 ${tg}: ${out.join('; ')}`) : ok(`R9r-14 ${tg}: Split where it has room (pane ${a.w} px, ${a.split ? 'split' : 'unified, ' + JSON.stringify(a.title)})`)
    })
    // round 9r, item 16: an opened pipeline's "Open in browser" keeps its place beside the others, or its word
    if (doing('pipeopen') && !process.env.SIDE) await step('pipeopen', async () => {
      await esc(); await clickTab('Pipelines'); await until(() => page.$$eval('#main .pipe-row', (r) => r.length >= 1), 'pipelines', 8000)
      for (const want of ['failed', null]) {
        await page.evaluate((want) => { const rows = [...document.querySelectorAll('#main .pipe-row')].filter((e) => e.getClientRects().length); (rows.find((r) => want && r.querySelector('.ci-failed, [class*=failed]')) || rows[0])?.click() }, want)
        await until(() => page.$('.pd-open'), 'pipeline open', 8000).catch(() => {})
        await sleep(900)
        const r = await page.evaluate(() => {
          const o = [...document.querySelectorAll('.pd-open')].find((e) => e.getClientRects().length); if (!o) return null
          const f = o.parentElement.firstElementChild, words = o.querySelector('.btn-words')
          return { alone: f !== o && o.offsetTop > f.offsetTop + 4, words: !!words && getComputedStyle(words).display !== 'none', n: o.parentElement.children.length }
        })
        if (!r) { say(`R9r-16 ${tg}: no opened pipeline`); return }
        if (r.alone && !r.words) { say(`R9r-16 ${tg}: "Open in browser" wraps alone as a bare icon (${r.n} buttons)`); return }
        await esc(); await clickTab('Pipelines'); await sleep(800)
      }
      ok(`R9r-16 ${tg}: "Open in browser" beside the others or with its word`)
    })
    // round 9r, item 19: one failed job: only "Retry failed"; two or more: each failed job has its own retry icon as well
    if (doing('retry') && !process.env.SIDE) await step('retry', async () => {
      await esc(); await clickTab('Pipelines'); await until(() => page.$$eval('#main .pipe-row', (r) => r.length >= 1), 'pipelines', 8000)
      await page.evaluate(() => [...document.querySelectorAll('#main .pipe-row')].find((r) => /#318/.test(r.textContent) || /^Failed/.test(r.textContent.trim()))?.click())
      await until(() => page.$('.pd-bar'), 'pipeline open', 8000)
      await sleep(1200)
      const r = await page.evaluate(() => ({
        all: [...document.querySelectorAll('.pd-acts .btn')].map((b) => b.textContent.trim()),
        icons: [...document.querySelectorAll('button.icon-btn')].filter((b) => b.getClientRects().length && /Retry this job/.test(b.title)).length,
        failed: [...document.querySelectorAll('.job-row, [data-job], .pj-row')].filter((e) => /failed/.test(e.className + e.innerHTML)).length
      }))
      const want = process.env.TWO_FAILED ? 2 : 0
      const retry = r.all.some((x) => /Retry failed/.test(x))
      retry && r.icons === want ? ok(`R9r-19 ${tg}: ${want ? 'two failed jobs, each with its own retry and "Retry failed" above' : 'one failed job: only "Retry failed"'}`) : say(`R9r-19 ${tg}: "Retry failed" ${retry ? 'shown' : 'missing'}, ${r.icons} job retry icons (want ${want})`)
    })
    // round 9r, item 20: the merge box gives the count ("1 of 2 approvals") and names only approvers who are not in the
    // reviewers' list beside it (niran is ticked there)
    if (doing('approvals') && !process.env.SIDE) await step('approvals', async () => {
      await esc(); await clickTab('MR / PR'); await until(() => page.$$eval('.review-row', (r) => r.length >= 1), 'mr list', 8000)
      await page.evaluate(() => [...document.querySelectorAll('.review-row')].find((x) => x.textContent.includes('price, brand and stock'))?.click())
      await until(() => page.$('.mrw'), 'merge box', 10000)
      await sleep(800)
      const r = await page.evaluate(() => ({ box: [...document.querySelectorAll('.mrw-row')].map((e) => e.textContent).find((x) => /approv/i.test(x)) || '', people: document.body.textContent.includes('niran') }))
      !/niran|kit/.test(r.box) && /1 of 2 approvals/.test(r.box) ? ok(`R9r-20 ${tg}: the box counts (${r.box.trim().slice(0, 60)})`) : say(`R9r-20 ${tg}: the box says "${r.box.trim().slice(0, 80)}"`)
    })
    // round 9r, item 21: the row density button is in the Graph bar at every width and in the side panel; all targets
    // 40x40 on touch, nothing wraps, nothing passes the edge
    if (doing('gbar')) await step('gbar', async () => {
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(1000)
      const r = await page.evaluate(() => {
        const bar = [...document.querySelectorAll('.history-bar')].find((b) => b.getClientRects().length && b.querySelector('.density-btn, .segmented'))
        if (!bar) return { none: true }
        const kids = [...bar.children].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
        const d = bar.querySelector('.density-btn')
        const touch = matchMedia('(pointer: coarse)').matches
        const small = [...bar.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => [b, b.closest('.segmented')?.getBoundingClientRect() || b.getBoundingClientRect()]).filter(([, r]) => touch && (r.width < 39.5 || r.height < 39.5)).map(([b, r]) => `${(b.textContent.trim() || b.title || b.className).slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`)
        const minBottom = Math.min(...kids.map((e) => e.getBoundingClientRect().bottom))
        const tops = { size: kids.some((e) => e.getBoundingClientRect().top >= minBottom - 1) ? 2 : 1 }
        const br = bar.getBoundingClientRect()
        const past = kids.filter((e) => e.getBoundingClientRect().right > br.right + 1 || e.getBoundingClientRect().left < br.left - 1).map((e) => e.className)
        const cut = [...bar.querySelectorAll('.segmented button')].filter((b) => b.getClientRects().length && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent)
        return { density: !!d && !!d.getClientRects().length && getComputedStyle(d).display !== 'none', small, rows: tops.size, past, cut, words: [...bar.querySelectorAll('.segmented button')].map((b) => b.innerText.trim()).join(' | '), kids: kids.map((e) => `${e.className.split(' ')[0]}@${Math.round(e.getBoundingClientRect().top)}/${Math.round(e.getBoundingClientRect().width)}`).join(' ') + ' w' + Math.round(br.width) }
      })
      if (r.none) { say(`R9r-21 ${tg}: no graph bar`); return }
      const f = []
      if (!r.density) f.push('no density button')
      if (r.small.length) f.push(`under 40x40: ${r.small.join(', ')}`)
      if (r.rows > 1) f.push(`the bar wraps onto ${r.rows} lines (${r.kids})`)
      if (r.past.length) f.push(`past the edge: ${r.past.join(', ')}`)
      if (r.cut.length) f.push(`cut: ${r.cut.join(', ')}`)
      f.length ? say(`R9r-21 ${tg}: ${f.join('; ')}`) : ok(`R9r-21 ${tg}: density button in a one-line bar (${r.words})`)
    })
    // round 9r, item 23 (ROV_MR=1): Repo Overview's merge request row says what main's tile said: approved and waiting
    // to be merged, pipeline still running, conflicts
    if (doing('rovmr') && !process.env.SIDE) await step('rovmr', async () => {
      await esc(); await clickTab('Repo Overview'); await until(() => page.$$eval('.rov-mr-i', (r) => r.length >= 3), 'mr counts', 15000).catch(() => {})
      await sleep(1500)
      const txt = await page.evaluate(() => [...document.querySelectorAll('.rov-mr-i')].filter((e) => e.getClientRects().length).map((e) => e.textContent.replace(/\s+/g, ' ').trim()))
      const want = [/approved, not merged/, /pipeline running/, /with conflicts/]
      const miss = want.filter((w) => !txt.some((x) => w.test(x)))
      miss.length ? say(`R9r-23 ${tg}: missing ${miss.map(String).join(', ')} (shown: ${txt.join(' | ')})`) : ok(`R9r-23 ${tg}: ${txt.join(' | ')}`)
    })
    // round 9r, item 29: an entry whose name is what was typed comes first, in every language
    if (doing('palrank')) await step('palrank', async () => {
      await esc()
      const want = TRL('Go to {tab}').replace('{tab}', TRL('Commit'))
      await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus())
      await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control')
      await until(() => page.$('.pal-input'), 'palette', 4000)
      await page.evaluate((v) => { const i = document.querySelector('.pal-input'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })) }, want)
      await sleep(400)
      const first = await page.evaluate(() => document.querySelector('.pal-list .pal-item')?.textContent.trim() || '')
      await esc()
      first === want ? ok(`R9r-29 ${tg}: "${want}" comes first`) : say(`R9r-29 ${tg}: typed "${want}", first is "${first}"`)
      // round 9s, item 16: the tab's name alone puts "Go to <tab>" first (its own object is the word typed), for every tab
      const f16 = []
      for (const tab of ['Commit', 'Graph', 'Stash', 'Reflog', 'Settings', 'Pipelines', 'Worktrees']) {
        const word = TRL(tab), want16 = TRL('Go to {tab}').replace('{tab}', word)
        await page.evaluate(() => document.querySelector('#tabs .tab[aria-selected="true"]')?.focus())
        await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control')
        await until(() => page.$('.pal-input'), 'palette', 4000)
        await page.evaluate((v) => { const i = document.querySelector('.pal-input'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })) }, word)
        await sleep(300)
        const got = await page.evaluate(() => document.querySelector('.pal-list .pal-item')?.textContent.trim() || '')
        await esc()
        if (got !== want16) f16.push(`"${word}" → "${got}"`)
      }
      f16.length ? say(`R9s-16 ${tg}: ${f16.join(', ')}`) : ok(`R9s-16 ${tg}: each tab's name puts its Go to first`)
    })
    // round 9r, item 28: the pipelines beside an opened pipeline: every title starts at one x, whatever the state pill
    if (doing('pipex') && !process.env.SIDE) await step('pipex', async () => {
      await esc(); await clickTab('Pipelines'); await until(() => page.$$eval('#main .pipe-row', (r) => r.length >= 3), 'pipelines', 8000)
      await page.evaluate(() => [...document.querySelectorAll('#main .pipe-row')].find((e) => e.getClientRects().length)?.click())
      await until(() => page.$('.pd-bar'), 'pipeline open', 8000).catch(() => {})
      await sleep(1000)
      const r = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.pipe-row')].filter((e) => e.getClientRects().length)
        return rows.map((row) => {
          const ttl = row.querySelector('.pipe-title, .pc-title, .pipe-msg, b, .grow')
          return ttl ? Math.round(ttl.getBoundingClientRect().left) : null
        }).filter((x) => x !== null)
      })
      if (process.env.SHOT) await page.screenshot({ path: path.join(OUT, 'pipex.png') })
      const xs = [...new Set(r)]
      r.length < 3 ? say(`R9r-28 ${tg}: only ${r.length} rows measured`) : xs.length === 1 ? ok(`R9r-28 ${tg}: ${r.length} titles start at x ${xs[0]}`) : say(`R9r-28 ${tg}: titles start at x ${xs.join(', ')}`)
    })
    // round 9r, items 25 and 26: into the sheets and views too, not only the dialogs: every control a 40x40 target on touch
    // (measured with elementFromPoint, as the dialogs are) and every field and button with a name
    if (doing('audit') && !process.env.SIDE) await step('audit', async () => {
      const touchNow = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
      const f = [], seen = []
      const look = async (where, root) => {
        const bad = (await page.evaluate(r9cDialog, { touch: touchNow, cancelWords: [], root })).filter((b) => /^(1|10) /.test(b))
        seen.push(where)
        for (const b of bad) f.push(`${where}: ${b}`)
      }
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) {
        await esc(); await esc(); await clickTab(tab).catch(() => {}); await sleep(1100)
        await look(tab, '#main')
      }
      // the sheets a row opens
      const open = async (tab, sel, where, wait) => {
        await esc(); await esc(); await clickTab(tab).catch(() => {}); await sleep(1000)
        const hit = await page.evaluate((sel) => { const r = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length); r?.click(); return !!r }, sel)
        if (!hit) return
        await until(() => page.$(wait), where, 8000).catch(() => {})
        await sleep(1200)
        await look(where, '.sheet, .diff-pane:has(.dv)')
      }
      await open('Graph', '#main .commit-row[data-hash]', 'commit details', '.sheet, .cd-acts')
      await open('MR / PR', '#main .review-row', 'merge request', '.sheet .mrw, .sheet')
      await open('Pipelines', '#main .pipe-row', 'pipeline', '.pd-bar')
      await open('Commit', '#main .item[data-path]', 'diff', '.dv')
      // the Tag dialog (its fields and its Message toggle)
      await esc(); await esc(); await clickTab('Repo Overview').catch(() => {}); await sleep(1000)
      if (await page.evaluate(() => { const b = [...document.querySelectorAll('#main .rov-tag-one, #main .rov-tag')].find((e) => e.getClientRects().length); b?.click(); return !!b })) {
        await until(() => page.$('.tag-many-dialog .tm-branch-in'), 'Tag dialog', 8000).catch(() => {})
        await sleep(1200)
        if (await page.$('.tag-many-dialog')) await look('Tag dialog', '.tag-many-dialog'); else f.push('the Tag dialog did not open')
      } else f.push('no Tag button in Repo Overview')
      await esc()
      f.length ? say(`R9r-25/26 ${tg}: ${f.slice(0, 8).join(' | ')}${f.length > 8 ? ` (+${f.length - 8})` : ''}`) : ok(`R9r-25/26 ${tg}: targets and names in ${seen.join(', ')}`)
    })
    // round 9r, item 24 (STATE=bulk): no two file rows show the same visible text (120 files in region-NNN folders)
    if (doing('samerows')) await step('samerows', async () => {
      // round 9s, item 12: what is painted is read (each letter's rectangle against the boxes that clip it, so an ellipsis drawn by
      // CSS hides the letters it covers), at every width, in the Commit list and commit details, again after a resize
      const f = [], seen0 = []
      const read = () => page.evaluate(() => {
        const painted = (el) => {
          if (!el) return ''
          let clip = el.getBoundingClientRect(); const clipR = [clip.left, clip.right]
          for (let p = el; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis') { const r = p.getBoundingClientRect(); clipR[0] = Math.max(clipR[0], r.left); clipR[1] = Math.min(clipR[1], r.right) } }
          // an ellipsis drawn by CSS takes about one letter at the end of the box
          const cut = el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === 'ellipsis'
          const right = clipR[1] - (cut ? parseFloat(getComputedStyle(el).fontSize) * 0.9 : 0)
          let out = ''
          const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const rg = document.createRange()
          for (let n; (n = w.nextNode()); ) for (let i = 0; i < n.data.length; i++) { rg.setStart(n, i); rg.setEnd(n, i + 1); const r = rg.getBoundingClientRect(); if (r.width === 0 && n.data[i] !== ' ') continue; if (r.right <= right + 0.5 && r.left >= clipR[0] - 0.5) out += n.data[i] }
          return out.trim() + (cut ? '…' : '')
        }
        const rows = [...document.querySelectorAll('#main .item, .sheet .item, .cmp-file')].filter((e) => e.getClientRects().length && e.querySelector('.file-dir, .cmp-dir'))
        const seen = new Map(), bad = []
        const narrow = innerWidth <= 600
        for (const row of rows) {
          const nm = row.querySelector('.file-name, .cmp-name'), dir = row.querySelector('.file-dir, .cmp-dir')
          const v = `${painted(nm)} | ${painted(dir)}`; seen.set(v, (seen.get(v) || 0) + 1)
          if (narrow && nm && dir && dir.textContent.trim()) {
            const a = nm.getBoundingClientRect(), b = dir.getBoundingClientRect()
            if (b.top < a.bottom - 2) bad.push(`"${v}" folder beside the name`)
            else if (parseFloat(getComputedStyle(dir).fontSize) >= parseFloat(getComputedStyle(nm).fontSize)) bad.push(`"${v}" folder not smaller`)
          }
        }
        return { n: rows.length, bad, twins: [...seen].filter(([, c]) => c > 1).map(([v, c]) => `${c}× "${v}"`), sample: [...seen.keys()].filter((k) => /region/.test(k)).slice(0, 2) }
      })
      const judge = (where, r) => {
        if (r.n < 3) f.push(`${where}: only ${r.n} rows`)
        else if (r.twins.length) f.push(`${where}: ${r.twins.length} texts shown twice or more: ${r.twins.slice(0, 2).join(', ')}`)
        else if (r.bad.length) f.push(`${where}: ${r.bad.length} rows: ${r.bad.slice(0, 2).join(', ')}`)
        else seen0.push(`${where} ${r.n} rows (${r.sample.join(' / ')})`)
      }
      await esc(); await clickTab('Commit').catch(() => {}); await sleep(1500)
      judge('Commit', await read())
      await sleep(300); if (process.env.SHOT) await page.screenshot({ path: path.join(OUT, `samerows-${tg.replace(/\W+/g, '-')}.png`) })
      // after a resize (narrower, then back)
      const vp = page.viewport(); await page.setViewport({ ...vp, width: Math.max(320, vp.width - 300) }); await sleep(900); await page.setViewport(vp); await sleep(1200)
      judge('Commit after a resize', await read())
      // with a file's diff open beside the list (the list narrows with no window resize)
      await page.evaluate(() => [...document.querySelectorAll('#main .item[data-path]')].find((e) => e.getClientRects().length && /region/.test(e.textContent))?.click()); await sleep(1500)
      judge('Commit, a diff open', await read())
      await esc()
      f.length ? say(`R9r-24 ${tg}: ${f.join('; ')}`) : ok(`R9r-24 ${tg}: every row reads differently: ${seen0.join(', ')}`)
    })
    // round 9s, item 1: Repo Overview's top, its groups and its rows' red dots count the same, after the CI states and the
    // merge requests have come in late (the group was drawn once, before them). Looked at twice: early and settled
    if (doing('rovcounts') && !process.env.SIDE) await step('rovcounts', async () => {
      await esc(); await clickTab('Repo Overview').catch(() => {})
      const read = () => page.evaluate(() => {
        const top = document.querySelector('.rov-count[data-k=attention]')
        const n = top ? parseInt(top.textContent.replace(/\D+/g, ' ').trim(), 10) || 0 : 0
        const grps = [...document.querySelectorAll('.rov-grp')].map((g) => { const e = g.querySelector('.rov-grp-need'); return e && !e.hidden && e.getClientRects().length ? parseInt(e.textContent.replace(/\D+/g, ' ').trim(), 10) || 0 : 0 })
        const dots = [...document.querySelectorAll('.rov-row .rov-dot.bad')].filter((d) => d.getClientRects().length).length
        return { top: n, groups: grps.reduce((a, b) => a + b, 0), hasGroups: grps.length > 0, dots }
      })
      await sleep(400); const early = await read()
      await sleep(6000); const late = await read()
      const f = []
      for (const [w, r] of [['early', early], ['settled', late]]) if (r.top !== r.dots || (r.hasGroups && r.groups !== r.dots)) f.push(`${w}: top ${r.top}, groups ${r.groups}, red dots ${r.dots}`)
      if (!late.dots) f.push('no repository needs attention in the fake data: nothing was compared')
      if (!late.hasGroups) f.push('no groups shown')
      f.length ? say(`R9s-1 ${tg}: ${f.join('; ')}`) : ok(`R9s-1 ${tg}: top, groups and red dots all count ${late.dots}`)
    })
    // round 9s, item 3: the longer Explain (ja AIで説明, ko AI 설명) is whole on its buttons: the merge request's header and
    // box, a commit's details, and the Explain sheet's title, at every width
    if (doing('explain') && !process.env.SIDE) await step('explain', async () => {
      const f = [], seen = []
      const whole = (where) => page.evaluate((where) => {
        const out = []
        const W = innerWidth
        for (const b of document.querySelectorAll('.mrd-hdr-ai, .mrd-ai, .btn.ai-gen, .sheet-title')) {
          if (!b.getClientRects().length) continue
          if (b.matches('.sheet-title') && !/説明|설명|Explain/.test(b.textContent)) continue
          const r = b.getBoundingClientRect()
          const words = [...b.querySelectorAll('.btn-words, span:not([data-i])')].filter((e) => e.getClientRects().length)
          let cut = [b, ...words].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible')
          if (b.matches('.sheet-title')) {
            // a sheet's title may end cut (the merge request's own title after it): the Explain word at its start must show whole
            const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n, hit = null
            while ((n = tw.nextNode())) { const i = n.data.search(/AI で説明|AI 설명|Explain/); if (i >= 0) { hit = [n, i, n.data.match(/AI で説明|AI 설명|Explain/)[0].length]; break } }
            if (hit) { const rg = document.createRange(); rg.setStart(hit[0], hit[1]); rg.setEnd(hit[0], hit[1] + hit[2]); const wr = rg.getBoundingClientRect(); cut = wr.right > r.right - 12 }
          }
          const text = b.textContent.trim()
          if (cut) out.push(`${where}: "${text}" cut`)
          if (r.right > W + 0.5 || r.left < -0.5) out.push(`${where}: "${text}" past the screen`)
          if (text && !b.matches('.sheet-title') && !b.getAttribute('aria-label') && !text.length) out.push(`${where}: empty`)
          out.push('#seen ' + where + ': ' + (text || b.getAttribute('aria-label')))
        }
        return out
      }, where)
      const take = (xs) => { for (const x of xs) x.startsWith('#seen ') ? seen.push(x.slice(6)) : f.push(x) }
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(1000)
      await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((e) => e.getClientRects().length)?.click())
      await until(() => page.$('.mrd-hdr-ai, .mrd-ai'), 'merge request', 8000).catch(() => {}); await sleep(1200)
      take(await whole('merge request'))
      await page.evaluate(() => [...document.querySelectorAll('.mrd-ai, .mrd-hdr-ai')].find((e) => e.getClientRects().length)?.click())
      await until(() => page.evaluate(() => [...document.querySelectorAll('.sheet-title')].some((e) => /説明|설명|Explain/.test(e.textContent))), 'explain sheet', 8000).catch(() => {}); await sleep(800)
      take(await whole('Explain sheet'))
      await esc(); await esc(); await clickTab('Graph').catch(() => {}); await sleep(800)
      await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][2]?.click()); await sleep(1500)
      take(await whole('commit details'))
      await esc()
      if (!seen.length) f.push('no Explain button found')
      f.length ? say(`R9s-3 ${tg}: ${f.join(' | ')}`) : ok(`R9s-3 ${tg}: Explain whole: ${seen.join('; ')}`)
    })
    // round 9s, item 6: every icon drawn on a filled shape keeps 3:1 against it, in light and dark: a mark inside the icon's
    // own disc (HEAD's check), and an icon on a filled button, chip or pill
    if (doing('marks') && !process.env.SIDE) await step('marks', async () => {
      const f = [], seen = new Set()
      if (process.env.MDBG) await page.evaluate(() => { window.__mdbg = true })
      const scan = (where) => page.evaluate((where) => {
        const cv = document.createElement('canvas').getContext('2d')
        const rgb = (c) => {
          if (!c || c === 'none' || c === 'transparent') return null
          let m = c.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/)
          if (m) return [m[1], m[2], m[3]].map((v) => Math.round(+v * 255)).concat(m[4] === undefined ? 1 : +m[4])
          m = c.match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:,? \/? ?([\d.]+))?\)/)
          if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]
          cv.fillStyle = '#010203'; cv.fillStyle = c; if (cv.fillStyle === '#010203') return null
          m = cv.fillStyle.match(/^#(..)(..)(..)$/); return m ? [1, 2, 3].map((i) => parseInt(m[i], 16)).concat(1) : null
        }
        const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
        const out = []
        for (const svg of document.querySelectorAll('[data-i] > svg')) {
          const r = svg.getBoundingClientRect(); if (r.width < 4 || r.bottom < 0 || r.top > innerHeight || getComputedStyle(svg).visibility === 'hidden') continue
          const cs = getComputedStyle(svg), ink = rgb(cs.color)
          const name = svg.parentElement.dataset.i
          // a mark inside the icon's own filled shape
          const disc = [...svg.querySelectorAll('[fill="currentColor"]')][0]
          if (disc) for (const p of svg.querySelectorAll('path, polyline, line')) {
            const sa = p.getAttribute('stroke'); if (!sa || sa === 'currentColor' || sa === 'none' || p.getAttribute('fill') === 'currentColor') continue
            const st = rgb(getComputedStyle(p).stroke); if (!st || !ink) continue
            const k = ratio(st, ink); if (k < 3) out.push(`${where}: ${name} mark ${k.toFixed(2)}:1 on its disc`)
          }
          // the icon on a filled box: the nearest ancestor (3 up) with a background
          let a = svg.parentElement, bg = null, box = null
          for (let i = 0; i < 4 && a && !bg; i++, a = a.parentElement) { const c = rgb(getComputedStyle(a).backgroundColor); if (c && c[3] > 0.5) { bg = c; box = a } }
          // filled: the box stands out from what is behind it (a filled button, chip or pill), not a pane's own background
          let under = null
          for (let u = box?.parentElement; u && !under; u = u.parentElement) { const c = rgb(getComputedStyle(u).backgroundColor); if (c && c[3] > 0.5) under = c }
          under ||= rgb(getComputedStyle(document.body).backgroundColor) || [0, 0, 0, 1]
          if (bg && ratio(bg, under) < 1.25) bg = null
          a = box
          if (bg && ink && a && a !== document.body && !a.matches('#main, .view, .sheet, .overlay, .dialog, .menu, header, body, html, .history-bar, .toolbar, .side-panel')) {
            const k = ratio(ink, bg); if (k < 3) out.push(`${where}: ${name} ${k.toFixed(2)}:1 on ${(a.className || a.tagName).toString().split(' ')[0]}`); if (window.__mdbg && ratio(ink, bg) < 3) out.push(`dbg ink ${ink} bg ${bg} ${a.outerHTML.slice(0, 160)}`)
          }
        }
        return out
      }, where)
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) {
        await esc(); await clickTab(tab).catch(() => {}); await sleep(900)
        for (const x of await scan(tab)) { const k = x.replace(/^[^:]+: /, ''); if (!seen.has(k)) { seen.add(k); f.push(x) } }
      }
      f.length ? say(`R9s-6 ${tg}: ${f.slice(0, 8).join(' | ')}${f.length > 8 ? ` (+${f.length - 8})` : ''}`) : ok(`R9s-6 ${tg}: every icon on a filled shape at 3:1 or more`)
    })
    // round 9s, item 7: the icon buttons of the Graph bar share one look (background, border, colour); a box only where a
    // button is pressed (aria-pressed=true)
    if (doing('barlook')) await step('barlook', async () => {
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(900)
      await page.mouse.move(2, 2)
      const r = await page.evaluate(() => {
        const bar = document.querySelector('#main .history-bar'); if (!bar) return null
        const icons = [...bar.querySelectorAll('button')].filter((b) => b.getClientRects().length && !b.closest('.segmented') && b.getAttribute('aria-pressed') !== 'true' && (b.matches('.icon-btn') || !b.querySelector('.btn-words') || getComputedStyle(b.querySelector('.btn-words')).display === 'none'))
        return icons.map((b) => { const c = getComputedStyle(b); return { n: b.getAttribute('aria-label') || b.title || b.className, look: `${c.backgroundColor} ${c.borderTopColor === 'rgba(0, 0, 0, 0)' || c.borderTopWidth === '0px' ? 'none' : c.borderTopColor}` } })
      })
      if (!r) return say(`R9s-7 ${tg}: no Graph bar`)
      const looks = [...new Set(r.map((x) => x.look))]
      looks.length > 1 ? say(`R9s-7 ${tg}: the bar's icon buttons in ${looks.length} looks: ${looks.map((l) => `${l} (${r.filter((x) => x.look === l).map((x) => x.n.slice(0, 20)).join(', ')})`).join(' | ')}`) : ok(`R9s-7 ${tg}: ${r.length} icon buttons, one look`)
    })
    // round 9s, item 8: the language button says its code in every view or in none, at one width (a conflict in the header
    // dropped it at 1024). The views, then the same with a merge stopped in conflict (STATE=conflict in the suite)
    if (doing('langcode') && !process.env.SIDE) await step('langcode', async () => {
      const seen = new Map()
      const views = async (pre) => {
        for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) {
          await esc(); await clickTab(tab).catch(() => {}); await sleep(700)
          const v = await page.evaluate(() => { const c = [...document.querySelectorAll('.lang-pick .lang-code')].find((e) => e.closest('.lang-pick').getClientRects().length); return c ? (c.getClientRects().length ? 'word' : 'globe') : 'none' })
          seen.set(pre + tab, v)
        }
      }
      await views('')
      // the same views with a merge stopped in conflict (the fake shared-ui repository)
      await esc(); await clickTab('Repo Overview').catch(() => {}); await sleep(900)
      if (await page.evaluate(() => { const b = [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open'); b?.click(); return !!b })) {
        await until(() => page.$('.op-banner').then(Boolean), 'conflict banner', 8000).catch(() => {}); await sleep(1000)
        await views('conflict, ')
      }
      const kinds = [...new Set(seen.values())].filter((x) => x !== 'none')
      const want = VW >= 1200 ? 'word' : 'globe'
      const off = [...seen].filter(([, v]) => v !== 'none' && v !== want)
      off.length ? say(`R9s-8 ${tg}: the language button wants ${want} at ${VW}, shows ${off.map(([t, v]) => `${v} in ${t}`).join(', ')}`) : ok(`R9s-8 ${tg}: the language button shows ${kinds.join('/') || 'nothing'} in every view`)
    })
    // round 9s, item 9: the toolbar shows its words wherever the row has room, in the side panel as in the tab
    if (doing('tbwords')) await step('tbwords', async () => {
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(900)
      const r = await page.evaluate(() => {
        const tb = document.querySelector('header .toolbar, #toolbar'); if (!tb) return null
        const ops = ['fetch', 'pull', 'push', 'stash'].map((op) => { const b = tb.querySelector(`[data-op="${op}"]`); const l = b?.querySelector('.tb-label'); return { op, shown: !!b?.getClientRects().length, word: !!(l && l.getClientRects().length && l.getBoundingClientRect().width > 4) } }).filter((x) => x.shown)
        const row = tb.parentElement.getBoundingClientRect(), last = [...tb.children].filter((e) => e.getClientRects().length).pop()
        const free = row.right - (last ? last.getBoundingClientRect().right : row.left)
        return { ops, free: Math.round(free) }
      })
      if (!r) return say(`R9s-9 ${tg}: no toolbar`)
      const bare = r.ops.filter((x) => !x.word).map((x) => x.op)
      // room: more than 200 px free on the row would hold the missing words
      bare.length && r.free > 200 ? say(`R9s-9 ${tg}: ${bare.join(', ')} are icons only with ${r.free} px free on the row`) : ok(`R9s-9 ${tg}: words where there is room (${r.ops.map((x) => x.op + (x.word ? '' : ' icon')).join(', ')}; ${r.free} px free)`)
    })
    // round 9s, item 10: Repo Overview's first repository and its Open button are on the first screen; counts that do not
    // fit are one row with a fade that says there is more
    if (doing('rovfirst') && !process.env.SIDE) await step('rovfirst', async () => {
      await esc(); await clickTab('Repo Overview').catch(() => {}); await sleep(1500)
      const r = await page.evaluate(() => {
        const row = [...document.querySelectorAll('.rov-row')].find((e) => e.getClientRects().length)
        const open = row?.querySelector('.rov-open')
        const c = document.querySelector('.rov-counts')
        const over = c ? c.scrollWidth > c.clientWidth + 2 : false
        return { row: row ? Math.round(row.getBoundingClientRect().top) : null, open: open ? Math.round(open.getBoundingClientRect().bottom) : null, H: innerHeight, over, hint: c ? c.classList.contains('more-r') || c.classList.contains('more-l') : false, counts: c ? Math.round(c.getBoundingClientRect().height) : 0 }
      })
      const f = []
      if (r.row == null) f.push('no repository row')
      else if (r.open == null || r.open > r.H) f.push(`the first repository's Open button ends at ${r.open} (screen ${r.H}; row at ${r.row}, counts ${r.counts} px high)`)
      if (r.over && !r.hint) f.push('counts scroll sideways with no hint')
      f.length ? say(`R9s-10 ${tg}: ${f.join('; ')}`) : ok(`R9s-10 ${tg}: first repository at ${r.row}, its Open ends at ${r.open}; counts ${r.counts} px${r.over ? ', scrolling with a fade' : ''}`)
    })
    // round 9s, item 11: a real touch (a finger's radius, through the browser's target adjustment) on every edge pixel of a
    // field's frame goes to its field: nothing beside it is ticked, discarded or opened
    if (doing('frametap') && !process.env.SIDE) await step('frametap', async () => {
      const cdp = await page.target().createCDPSession()
      const touch = async (x, y) => {
        const p = [{ x, y, radiusX: 11, radiusY: 11, force: 1, id: 1 }]
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      const state = () => page.evaluate(() => JSON.stringify({ ticked: [...document.querySelectorAll('#main input[type=checkbox]')].filter((c) => c.checked).length, sheets: document.querySelectorAll('.sheet, .overlay, .menu').length, sel: [...document.querySelectorAll('#main .rv-selbar, #main .rov-selbar')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim().slice(0, 30)), tab: document.querySelector('#tabs .tab.on, .tab.active')?.textContent.trim() }))
      const f = []
      for (const tab of ['MR / PR', 'Repo Overview', 'Graph', 'Pipelines']) {
        await esc(); await clickTab(tab).catch(() => {}); await page.evaluate(() => { scrollTo(0, 0); for (const e of document.querySelectorAll('#main, .wide-main, .wide-body')) e.scrollTop = 0 }); await sleep(1200)
        const frames = await page.evaluate(() => [...document.querySelectorAll('#main .rv-search-wrap, #main .graph-search-wrap, #main .pp-box')].filter((e) => e.getClientRects().length && e.querySelector('input')).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cls: e.className.split(' ')[0] } }).filter((r) => r.y > 0 && r.y + r.h < innerHeight))
        for (const fr of frames) {
          const pts = []
          const L = Math.ceil(fr.x) + 1, R = Math.floor(fr.x + fr.w) - 2, T = Math.ceil(fr.y) + 1, B = Math.floor(fr.y + fr.h) - 2
          for (let y = T; y <= B; y += 2) pts.push([L, y], [L + 2, y], [R, y], [R - 2, y])
          for (let x = L; x <= R; x += 3) pts.push([x, T], [x, B])
          const s0 = await state()
          let bad = 0, first = ''
          for (const [x, y] of pts) {
            await touch(x, y); await sleep(30)
            const s1 = await state()
            if (s1 !== s0) { bad++; if (!first) first = `(${x},${y}) ${s1.slice(0, 140)}`; await esc(); await page.evaluate(() => { for (const c of document.querySelectorAll('#main input[type=checkbox]')) if (c.checked) c.click() }); await sleep(200) }
          }
          if (bad && process.env.FTDBG) console.log('FTDBG', tab, JSON.stringify(fr), await page.evaluate((fx) => [...document.querySelectorAll('button, a, input, [role=button], .pipe-row, .review-row, .rov-row, label, summary')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [e.tagName + '.' + (e.className || '').toString().split(' ')[0] + ' ' + (e.getAttribute('aria-label') || e.textContent.trim()).slice(0, 20), Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] }).filter(([, l, t, r, b]) => r > fx.x - 14 && l < fx.x + fx.w + 14 && b > fx.y - 14 && t < fx.y + fx.h + 14), fr))
          if (bad) f.push(`${tab} ${fr.cls}: ${bad} of ${pts.length} taps on the frame changed something, first ${first}`)
        }
      }
      await cdp.detach().catch(() => {})
      f.length ? say(`R9s-11 ${tg}: ${f.join(' | ')}`) : ok(`R9s-11 ${tg}: every tap on a field's frame stays with its field`)
    })
    // round 9s, item 11: a control that selects, discards, deletes, approves or merges keeps 8 px from every other target on
    // touch, in every view and in what a row opens
    if (doing('dangergap') && !process.env.SIDE) await step('dangergap', async () => {
      const f = []
      if (process.env.DGDBG) await page.evaluate(() => { window.__dg = 1 })
      const scan = (where) => page.evaluate((where) => {
        // on screen and not covered by another pane (what is under an opened sheet cannot be tapped)
        const vis = (e) => { const r = e.getBoundingClientRect(); if (!(r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden')) return false; const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)); const at = document.elementFromPoint(x, y); return !!at && (e.contains(at) || at.contains(e) || at.closest('label') === e.closest('label') && !!e.closest('label')) }
        const RISK = /^(select|discard|delete|drop|approve|merge|remove|revoke)/i
        const all = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], .rv-search-wrap, .graph-search-wrap, .pp-box')].filter(vis)
        // the target is the outermost of nested ones (a field and its frame are one)
        const tg = all.filter((e) => !all.some((o) => o !== e && o.contains(e) && !o.matches('.rv-search-wrap, .graph-search-wrap, .pp-box') ? false : o !== e && o.contains(e)))
        const name = (e) => (e.getAttribute('aria-label') || e.title || e.textContent || e.className || '').toString().trim().replace(/\s+/g, ' ').slice(0, 24)
        // a control that asks first (a confirm, a dialog: data-asks, a name ending in …, a menu) changes nothing on a wrong tap
        const risky = tg.filter((e) => (e.matches('input[type=checkbox]') || RISK.test(name(e)) || e.matches('.danger, .btn.danger')) && !e.disabled && !e.matches('[data-asks], [aria-haspopup]') && !/…$/.test(name(e)))
        const out = []
        for (const a of risky) {
          const ra = a.getBoundingClientRect()
          for (const b of tg) {
            if (b === a || a.contains(b) || b.contains(a) || b.disabled) continue
            const rb = b.getBoundingClientRect()
            const dx = Math.max(0, rb.left - ra.right, ra.left - rb.right), dy = Math.max(0, rb.top - ra.bottom, ra.top - rb.bottom)
            const gap = Math.hypot(dx, dy)
            // a checkbox's own words (its label) are the same target
            if (b.matches('label') && b.contains(a)) continue
            if (a.closest('label') && a.closest('label') === b.closest('label')) continue
            if (gap < 7.5) out.push(`${where}: "${name(a)}" ${gap.toFixed(1)} px from "${name(b)}"` + (window.__dg ? ` [${a.parentElement.className} | ${b.parentElement.className} ${Math.round(ra.bottom)}/${Math.round(rb.top)}]` : ''))
          }
        }
        return out
      }, where)
      const seen = new Set()
      const take = (xs) => { for (const x of xs) { if (!seen.has(x)) { seen.add(x); f.push(x) } } }
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) { await esc(); await clickTab(tab).catch(() => {}); await sleep(1000); take(await scan(tab)) }
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(900)
      await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((e) => e.getClientRects().length)?.click()); await sleep(1800); take(await scan('merge request'))
      await esc()
      if (process.env.DGDBG) console.log('DGDBG\n' + f.join('\n'))
      f.length ? say(`R9s-11b ${tg}: ${f.length} risky controls too close: ${f.slice(0, 6).join(' | ')}`) : ok(`R9s-11b ${tg}: every control that selects, discards, deletes, approves or merges keeps 8 px from the next`)
    })
    // round 9s, item 14: no view and no dialog scrolls sideways (Settings did by 4-11 px: .cfg-save wider than its pane).
    // Sideways scrollers by design are named: the tab row, Repo Overview's counts below 400 px, code, diffs and logs
    // round 9t, item 1: Repo Overview keeps every message and command of 1500 on screen at every width: the server's notice
    // whole and above the first repository, Select all, Fetch every repository and the filter; only the counts scroll
    if (doing('rovreach')) await step('rovreach', async () => {
      await esc(); await clickTab('Repo Overview').catch(() => {}); await sleep(1800)
      const r = await page.evaluate(() => {
        const seen = (e) => { if (!e || !e.getClientRects().length) return 0; const b = e.getBoundingClientRect(); let L = Math.max(0, b.left), T = Math.max(0, b.top), R = Math.min(innerWidth, b.right), B = Math.min(innerHeight, b.bottom); for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const q = p.getBoundingClientRect(); L = Math.max(L, q.left); T = Math.max(T, q.top); R = Math.min(R, q.right); B = Math.min(B, q.bottom) } } return R > L && B > T ? ((R - L) * (B - T)) / (b.width * b.height) : 0 }
        const f = []
        const notes = [...document.querySelectorAll('#main .rov [role="alert"], #main .rov .banner, #main .rov .rov-mr-unread')].filter((e) => e.getClientRects().length)
        for (const n of notes) { const v = seen(n); if (v < 0.99) f.push(`the notice "${n.textContent.trim().slice(0, 40)}" is ${Math.round(v * 100)}% on screen`); const a = n.querySelector('button'); if (a && seen(a) < 0.99) f.push(`its ${a.textContent.trim().slice(0, 24)} is out of sight`) }
        const first = [...document.querySelectorAll('#main .rov-row')].find((e) => e.getClientRects().length)
        for (const n of notes) if (first && n.getBoundingClientRect().top > first.getBoundingClientRect().top) f.push('the notice stands below the first repository')
        const need = { 'Select all': '.rov-sel-hint, .rov-pick-all, .rov-selbar input[type=checkbox]', 'Fetch every repository': '.rov-fetch-all', 'the filter': '.rov-search-wrap' }
        for (const [k, sel] of Object.entries(need)) { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length); if (!e) f.push(`${k}: not there`); else if (seen(e) < 0.99) f.push(`${k}: ${Math.round(seen(e) * 100)}% on screen`) }
        const fa = document.querySelector('.rov-fetch-all'); if (fa && !(fa.getAttribute('aria-label') || fa.textContent.trim())) f.push('Fetch every repository has no name')
        return { f, notes: notes.map((n) => n.textContent.trim().slice(0, 30)) }
      })
      r.f.length ? say(`R9t-1 ${tg}: ${r.f.join(' | ')}`) : ok(`R9t-1 ${tg}: notice${r.notes.length ? ` "${r.notes[0]}"` : ' none'}, Select all, Fetch every repository and the filter on screen`)
    })
    // round 9t, item 2: one notice in MR / PR and Pipelines: http, offline and timed out are the same bar (the edge, plain
    // text) with their one action at the same place
    if (doing('notices') && process.env.STATE) await step('notices', async () => {
      const f = [], seen = []
      for (const tab of ['MR / PR', 'Pipelines', 'Repo Overview']) {
        await esc(); await clickTab(tab).catch(() => {}); await sleep(2200)
        const r = await page.evaluate(() => {
          const n = [...document.querySelectorAll('#main [role="alert"], #main .banner, #main .http-notice, #main .srv-problems')].filter((e) => e.getClientRects().length && !e.closest('.setup-card, .sign-in-card'))[0]
          if (!n) return null
          const box = n.classList.contains('banner') ? n : n.closest('.banner') || n
          const cs = getComputedStyle(box), txt = box.querySelector('.grow, span, div') || box, tc = getComputedStyle(txt).color, body = getComputedStyle(document.body).color
          const b = box.querySelector('button'), br = b?.getBoundingClientRect(), bx = box.getBoundingClientRect()
          return { cls: box.className, edge: parseFloat(cs.borderLeftWidth), plain: tc === body || tc === getComputedStyle(document.querySelector('#main')).color, tc, btn: b ? b.textContent.trim().slice(0, 30) : '', right: b ? Math.round(bx.right - br.right) : null }
        })
        if (!r) continue
        seen.push(`${tab} ${r.edge}px ${r.right}`)
        if (r.edge < 3) f.push(`${tab}: the notice has no coloured edge (${r.cls})`)
        if (!r.plain) f.push(`${tab}: the notice's text is coloured (${r.tc})`)
        if (!r.btn) f.push(`${tab}: the notice has no action`)
        else if (r.right > 24) f.push(`${tab}: its ${r.btn} stands ${r.right} px from the right edge`)
      }
      f.length ? say(`R9t-2 ${tg}: ${f.join(' | ')}`) : ok(`R9t-2 ${tg}: one notice bar (${seen.join(', ')})`)
    })
    // round 9t, item 4: the Settings Save bar reaches both edges of the view
    if (doing('savebar')) await step('savebar', async () => {
      await esc(); await clickTab('Settings').catch(() => {}); await sleep(1200)
      const r = await page.evaluate(() => { const b = document.querySelector('.cfg-save'), v = b?.closest('.view') || document.querySelector('#main'); if (!b) return null; const x = b.getBoundingClientRect(), y = v.getBoundingClientRect(); return { l: Math.round(x.left - y.left), r: Math.round(y.left + v.clientWidth - x.right), over: document.scrollingElement.scrollWidth - innerWidth, vs: v.scrollWidth - v.clientWidth } })
      if (!r) return say(`R9t-4 ${tg}: no Save bar`)
      const f = []
      if (Math.abs(r.l) > 1 || Math.abs(r.r) > 1) f.push(`the Save bar starts ${r.l} px in on the left and ends ${r.r} px before the right edge`)
      if (r.over > 1 || r.vs > 1) f.push(`it makes the page scroll sideways by ${Math.max(r.over, r.vs)} px`)
      f.length ? say(`R9t-4 ${tg}: ${f.join(' | ')}`) : ok(`R9t-4 ${tg}: the Save bar goes from edge to edge`)
    })
    // round 9t, item 8: scrolled in steps of 8 px, exactly one whole Approve (and one Merge, where it can be pressed) is on screen at
    // every step: the box's when all of it is in view, else the bar's
    // round 9u, item 1: the bar's words ("1 more approval") show whenever they fit: after the page has settled, at the top,
    // scrolled and at the end, and after a change of width; hidden only when measuring shows no room for them
    if (doing('barwords')) await step('barwords', async () => {
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(1200)
      await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((x) => /price, brand and stock/.test(x.textContent))?.click())
      await until(() => page.$('.mr-detail .mrw .mrw-approve'), 'merge box', 12000); await sleep(1500)
      const f = []
      const probe = (y) => page.evaluate(async (y) => {
        const sc = document.querySelector('.mr-detail .sheet-body')
        if (sc) sc.scrollTop = y < 0 ? sc.scrollHeight : y
        await new Promise((k) => setTimeout(k, 900))
        const bar = document.querySelector('.mr-detail .mrd-bar'); if (!bar) return { none: true }
        const st = bar.querySelector('.mrd-bar-state'), words = st?.querySelector('.mrd-bar-t')
        if (!st || st.hidden || !words) return { skip: 'no state ' + !!st + ' ' + st?.hidden + ' ' + !!words }
        const off = words.classList.contains('mrd-t-off')
        // the box's own state line in sight: the bar's words stand aside by design (round 9o, item 19)
        const sr = sc.getBoundingClientRect(), top = Math.min(sr.bottom, bar.getBoundingClientRect().top)
        const stick = Math.max(sr.top, ...[...sc.querySelectorAll('*')].filter((e) => e.getClientRects().length && getComputedStyle(e).position === 'sticky' && !e.closest('.mrd-bar') && e.getBoundingClientRect().top <= sr.top + 60).map((e) => e.getBoundingClientRect().bottom))
        const boxSeen = [...document.querySelectorAll('.mr-detail .mrw .mrw-row')].some((r) => { const q = r.getBoundingClientRect(); return q.height > 0 && q.bottom > stick + 0.5 && q.top < top - 0.5 })
        if (boxSeen) return { skip: 'box seen' }
        const shown = !off && words.getClientRects().length && !bar.classList.contains('acts-notext')
        if (shown) return { ok: true }
        // measure: the bar without the classes that took the words away, on one row and nothing cut?
        const had = [...bar.classList].filter((k) => /^acts-/.test(k)); bar.classList.remove(...had); words.classList.remove('mrd-t-off')
        const kids = [...bar.children].filter((c) => c.getClientRects().length).map((c) => c.getBoundingClientRect()).filter((r) => r.height > 1)
        const room = bar.scrollWidth <= bar.clientWidth + 1 && kids.every((r) => kids.every((q) => r.top < q.bottom - 1 && r.bottom > q.top + 1)) && words.scrollWidth <= words.clientWidth + 1
        bar.classList.add(...had); if (off) words.classList.add('mrd-t-off')
        return { room, had: had.join(' '), w: bar.clientWidth }
      }, y)
      for (const y of [0, 200, 400, -1]) { const r = await probe(y); if (r.none) { f.push('no bar'); break } if (r.room) f.push(`at ${y < 0 ? 'the end' : y + ' px'}: the words are hidden (${r.had || 'off'}) with room for them in ${r.w} px`) }
      // a change of width, then back: the answer follows the width
      const vp = page.viewport(); await page.setViewport({ ...vp, width: Math.max(320, Math.round(vp.width * 0.6)) }); await sleep(900); await page.setViewport(vp); await sleep(1200)
      for (const y of [200, -1]) { const r = await probe(y); if (r.room) f.push(`after a change of width, at ${y < 0 ? 'the end' : y + ' px'}: the words are hidden (${r.had || 'off'}) with room`) }
      await esc()
      f.length ? say(`R9u-1 ${tg}: ${f.join(' | ')}`) : ok(`R9u-1 ${tg}: the bar's words show wherever they fit`)
    })
    // round 9u, item 2: a Repo Overview row on the phone keeps one distance between its lines (within 8 px), touch targets
    // 40 px through their hit area, not their height; the quiet words of a row ("clean", "no tags") one size
    if (doing('rovgaps')) await step('rovgaps', async () => {
      await esc(); await clickTab('Repo Overview').catch(() => {}); await until(() => page.$$eval('.rov-row', (r) => r.length >= 3), 'overview', 15000).catch(() => {}); await sleep(1500)
      const R = await page.evaluate(() => {
        window.__dbgrow = true; const out = [], quiet = {}
        const painted = (e) => { const cs = getComputedStyle(e); const a = (c) => { if (!c || c === 'transparent') return 0; const s = c.match(/\/\s*([\d.]+)/); if (s) return +s[1]; const m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(',').map(Number); return p.length > 3 ? p[3] : 1 } return /^color\(/.test(c) ? 1 : 0 }; return a(cs.backgroundColor) > 0.05 || (parseFloat(cs.borderTopWidth) > 0 && a(cs.borderTopColor) > 0.05 && cs.borderTopStyle !== 'none') }
        for (const row of document.querySelectorAll('.rov-row')) {
          if (!row.getClientRects().length) continue
          const rr = row.getBoundingClientRect(); if (rr.bottom < 0 || rr.top > innerHeight * 3) continue
          const boxes = []
          const walk = (e) => {
            for (const k of e.childNodes) {
              if (k.nodeType === 3) { if (!k.textContent.trim()) continue; const g = document.createRange(); g.selectNodeContents(k); for (const r of g.getClientRects()) if (r.height > 1) boxes.push([r.top, r.bottom]) }
              else if (k.nodeType === 1) { const cs = getComputedStyle(k); if (cs.display === 'none' || cs.visibility === 'hidden' || !k.getClientRects().length) continue; if (k.matches('svg')) { const r = k.getBoundingClientRect(); if (r.height > 1) boxes.push([r.top, r.bottom]); continue } if (k !== row && painted(k) && !k.matches('.rov-row')) { const r = k.getBoundingClientRect(); if (r.height > 1 && r.height < 60) { boxes.push([r.top, r.bottom]); continue } } walk(k) }
            }
          }
          walk(row)
          boxes.sort((a, b) => a[0] - b[0])
          const lines = []
          for (const b of boxes) { const l = lines.at(-1); if (l && b[0] < l[1] - 1) l[1] = Math.max(l[1], b[1]); else lines.push([b[0], b[1]]) }
          const gaps = lines.slice(1).map((l, i) => Math.round(l[0] - lines[i][1]))
          const name = row.querySelector('.rov-name, .rov-title, strong')?.textContent.trim().slice(0, 16) || '?'
          if (gaps.length > 1 && Math.max(...gaps) - Math.min(...gaps) > 8) out.push(`${name}: gaps ${gaps.join("/")}${window.__dbgrow ? " lines " + lines.map((l) => Math.round(l[0]) + "-" + Math.round(l[1])).join(",") : ""}`)
          for (const q of row.querySelectorAll('.dim')) { const t = q.textContent.trim(); if (/^(clean|no tags|up to date|not published)$/.test(t) && q.getClientRects().length) quiet[getComputedStyle(q).fontSize] = t }
        }
        if (Object.keys(quiet).length > 1) out.push(`quiet words in ${Object.keys(quiet).length} sizes: ${Object.entries(quiet).map(([s, t]) => t + ' ' + s).join(', ')}`)
        return out
      })
      if (process.env.DBGROW) console.log('ACTDBG', await page.evaluate(() => [...document.querySelector('.rov-row .rov-actions').querySelectorAll('*')].slice(0, 8).map((e) => e.tagName + '.' + e.className.baseVal + (typeof e.className === 'string' ? e.className : '') + ' ' + Math.round(e.getBoundingClientRect().top) + '/' + Math.round(e.getBoundingClientRect().height) + ' ' + getComputedStyle(e).alignItems + ' pt' + getComputedStyle(e).paddingTop).join(' ; ') + ' || row ' + Math.round(document.querySelector('.rov-row .rov-actions').getBoundingClientRect().top)))
      if (process.env.DBGROW) console.log('ROWDBG', await page.evaluate(() => { const b = document.querySelector('.rov-row .rov-branch'), cs = getComputedStyle(b); return [cs.backgroundColor, cs.borderTopWidth, cs.borderTopColor, cs.borderTopStyle, cs.boxShadow, cs.outline].join(' | ') }), await page.evaluate(() => [...document.querySelector('.rov-row .rov-cells').children].map((e) => e.className + ' ' + Math.round(e.getBoundingClientRect().top) + '/' + Math.round(e.getBoundingClientRect().height) + ' [' + [...e.children].map((k) => k.className + ' ' + Math.round(k.getBoundingClientRect().top) + '/' + Math.round(k.getBoundingClientRect().height)).join(', ') + ']').join(' ; ')))
      R.length ? say(`R9u-2 ${tg}: ${R.slice(0, 6).join(' | ')}`) : ok(`R9u-2 ${tg}: every row's lines one distance apart, quiet words one size`)
    })
    // round 9u, item 4: no header or toolbar row holds one lone icon (the language button alone on a row), here and in a
    // repository that is in a merge
    if (doing('loneicon')) await step('loneicon', async () => {
      const f = []
      const look = (where) => page.evaluate((where) => {
        const items = [...document.querySelectorAll('header button, header .sync, header .pill, header .ci, header .mr-pill, header .branch-chip, #toolbar > *')].filter((e) => { if (!e.getClientRects().length || getComputedStyle(e).visibility === 'hidden' || e.closest('[hidden]')) return false; const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 })
          .filter((e, i, a) => !a.some((o) => o !== e && o.contains(e)))
        const rows = []
        for (const e of items) { const r = e.getBoundingClientRect(); const row = rows.find((w) => r.top < w.b - 4 && r.bottom > w.t + 4); if (row) { row.e.push(e); row.t = Math.min(row.t, r.top); row.b = Math.max(row.b, r.bottom) } else rows.push({ t: r.top, b: r.bottom, e: [e] }) }
        return rows.filter((w) => w.e.length === 1 && !w.e[0].innerText.trim().replace(/[▾▴]/g, '')).map((w) => `${where}: ${w.e[0].getAttribute('aria-label') || w.e[0].className} alone on a header row`)
      }, where)
      f.push(...await look('here'))
      await esc(); await clickTab('Repo Overview').catch(() => {}); await until(() => page.$$eval('.rov-row', (r) => r.length >= 4), 'overview', 12000).catch(() => {}); await sleep(800)
      if (await page.evaluate(() => { const b = [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open'); b?.click(); return !!b })) { await until(() => page.$('.op-banner'), 'merge banner', 12000).catch(() => {}); await sleep(1500); f.push(...await look('in a merge')) }
      // back to acme-web, for the steps after this one
      await esc(); await clickTab('Repo Overview').catch(() => {}); await sleep(1200)
      if (await page.evaluate(() => { const b = [...document.querySelectorAll('.rov-row')].find((r) => /acme-web/.test(r.querySelector('.rov-name, strong')?.textContent || ''))?.querySelector('.rov-open'); b?.click(); return !!b })) await sleep(2500)
      f.length ? say(`R9u-4 ${tg}: ${[...new Set(f)].join(' | ')}`) : ok(`R9u-4 ${tg}: no header row holds a lone icon`)
    })
    // round 9u, item 5 (the full sweep is alldialogs): the AI review dialog's buttons keep their words on one line
    if (doing('reviewdlg')) await step('reviewdlg', async () => {
      await esc(); await clickTab('Commit').catch(() => {}); await sleep(1200)
      // the branch's review (its next step is Create merge request): a menu's Review with AI, else the commit box's
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(1200)
      await page.evaluate(() => { const r = [...document.querySelectorAll('#main .commit-row')].find((x) => /fix\/cart-rounding/.test(x.textContent)); if (!r) return; const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 60, clientY: b.top + 10 })) }); await sleep(800)
      const fromMenu = await page.evaluate(() => { const i = [...document.querySelectorAll('.menu .ai-item')].find((x) => x.getClientRects().length); i?.click(); return !!i })
      if (fromMenu) { await sleep(600); if (!(await page.$('.overlay'))) await page.evaluate(() => { const ms = [...document.querySelectorAll('.menu')].filter((m) => m.getClientRects().length); [...(ms.at(-1)?.querySelectorAll('button, [role=menuitem]') || [])].find((b) => b.getClientRects().length)?.click() }) }
      if (!fromMenu) { await esc(); await page.evaluate(() => [...document.querySelectorAll('#main button')].find((b) => b.classList.contains('ai-review-btn'))?.click()) }
      await until(() => page.$('.overlay .dialog, .overlay [role=dialog]'), 'review dialog', 8000).catch(() => {}); await sleep(900)
      const bad = (await page.evaluate(r9cDialog, { touch: VW <= 820, cancelWords: ['Cancel', 'Close'] })).filter((x) => /R9u-5/.test(x))
      const names = await page.evaluate(() => [...document.querySelectorAll('.overlay button')].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()).filter(Boolean).join(', '))
      await esc(); await esc()
      // round 9u, part 5, H: the New merge request dialog too (its "Review with AI first" broke at 320)
      await esc(); await page.evaluate(() => document.querySelector('.drawer-close, .side-close')?.click?.()); await esc()
      await clickTab('Graph').catch(() => {}); await sleep(900)
      await page.evaluate(() => { const r = [...document.querySelectorAll('#main .commit-row')].find((x) => /fix\/cart-rounding/.test(x.textContent)) || document.querySelector('#main .commit-row'); if (!r) return; const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: b.left + 60, clientY: b.top + 6 })) }); await sleep(700)
      await page.evaluate(() => [...document.querySelectorAll('.menu .mr-item')].find((x) => x.getClientRects().length)?.click()); await sleep(700)
      if (!(await page.$('.overlay .mr-dialog'))) await page.evaluate(() => { const ms = [...document.querySelectorAll('.menu')].filter((m) => m.getClientRects().length); [...(ms.at(-1)?.querySelectorAll('.mr-item, button') || [])].find((x) => x.getClientRects().length)?.click() })
      await until(() => page.$('.overlay .mr-dialog'), 'new merge request dialog', 8000).catch(() => {}); await sleep(900)
      if (await page.$('.overlay .mr-dialog')) { const b2 = (await page.evaluate(r9cDialog, { touch: VW <= 820, cancelWords: ['Cancel', 'Close'] })).filter((x) => /R9u-5/.test(x)); bad.push(...b2.map((x) => 'New merge request: ' + x)) } else bad.push('the New merge request dialog did not open')
      await esc()
      bad.length ? say(`R9u-5 ${tg}: ${bad.join(' | ')}`) : ok(`R9u-5 ${tg}: the review and New merge request dialogs' buttons on one line each (${names.slice(0, 80)})`)
    })
    if (doing('dumpbtns')) await step('dumpbtns', async () => { await esc(); await clickTab(process.env.TAB || 'Commit').catch(() => {}); await sleep(1800); console.log('DUMP', await page.evaluate((s) => [...document.querySelectorAll(s)].slice(0, 3).map((e) => e.className + ' {' + [...e.querySelectorAll('button, [role=button]')].map((b) => (b.getAttribute('aria-label') || b.title || b.textContent).trim().slice(0, 30) + (b.getClientRects().length ? '' : '(hid)')).join(' | ') + '}').join(' ;; '), process.env.SEL || '#main')) })
    // round 9u, part 4: exactly one READABLE Approve and one readable Merge at every scroll position: the words of a button
    // (Range.getClientRects of its text) are readable when elementFromPoint at their centre, top and bottom hits the button
    // itself. Every 4 px down, then up, then jumps; after a resize, a theme change and a language change; no flip-flop
    // (the bar's copy never comes and goes while nothing moves)
    // round 9v, part 5, item 1: exactly one Approve, one "Merge now…" and one Merge drawn at any time: a button counts
    // when any pixel of it is drawn (its boxes, clipped by every scrolling or clipping parent, less the sticky heading
    // and the bar that lie over it; visibility and opacity too). Every 2 px down and up, with jumps, on !42, !39 and
    // !41, before and after approving
    if (doing('onedraw')) await step('onedraw', async () => {
      const f = []
      const drawn = () => page.evaluate(() => {
        const sc = window.__sc
        const vis = (b) => { for (let x = b; x; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || +cs.opacity === 0) return false } return getComputedStyle(b).visibility === 'visible' && !b.closest('[hidden]') }
        const area = (b) => {
          let rs = [...b.getClientRects()].map((q) => ({ l: q.left, t: q.top, r: q.right, b: q.bottom }))
          const cut = (q, c) => ({ l: Math.max(q.l, c.left), t: Math.max(q.t, c.top), r: Math.min(q.r, c.right), b: Math.min(q.b, c.bottom) })
          for (let x = b.parentElement; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') rs = rs.map((q) => cut(q, x.getBoundingClientRect())) }
          rs = rs.map((q) => cut(q, { left: 0, top: 0, right: innerWidth, bottom: innerHeight })).filter((q) => q.r - q.l > 0.5 && q.b - q.t > 0.5)
          // what lies over it: the bar (for a box button) and the sticky parts of the page (for both)
          const over = [...document.querySelectorAll('.mrd-bar, .mr-detail *')].filter((e) => !e.contains(b) && !b.contains(e) && e.getClientRects().length && (e.matches('.mrd-bar') || (getComputedStyle(e).position === 'sticky' && !e.closest('.mrd-bar'))))
          for (const o of over) { const c = o.getBoundingClientRect(); rs = rs.filter((q) => !(c.left <= q.l && c.right >= q.r && c.top <= q.t && c.bottom >= q.b)).map((q) => (c.left <= q.l && c.right >= q.r ? (c.top <= q.t && c.bottom > q.t ? { ...q, t: c.bottom } : c.bottom >= q.b && c.top < q.b ? { ...q, b: c.top } : q) : q)).filter((q) => q.b - q.t > 0.5) }
          return rs.length > 0
        }
        const out = {}
        for (const b of document.querySelectorAll('.mr-detail button, .mrd-bar button')) {
          const w = b.textContent.replace(/\s+/g, ' ').trim()
          const k = /^(Approve|Merge now…|Merge)$/.test(w) ? w : b.matches('.mrw-approve, [data-of="approve"]') ? 'Approve' : b.matches('.mrw-merge-btn, [data-of="merge"]') ? 'Merge' : null
          if (!k || b.disabled || b.getAttribute('aria-disabled') === 'true') continue
          out[k] = out[k] || 0
          if (vis(b) && area(b)) out[k]++
        }
        return { y: Math.round(sc?.scrollTop || 0), out }
      })
      const at = async (y) => { await page.evaluate(async (y) => { window.__sc.scrollTop = y; for (let i = 0; i < 2; i++) await new Promise((k) => requestAnimationFrame(k)) }, y); return drawn() }
      const judge = (r, how) => { for (const [k, n] of Object.entries(r.out)) if (n !== 1) f.push(`${how} at ${r.y} px: ${n} ${k} drawn`) }
      for (const mr of ['price, brand and stock', 'order history', 'round the total']) for (const when of ['before', 'after']) {
        await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(1000)
        const found = await page.evaluate((mr) => { const r = [...document.querySelectorAll('#main .review-row')].find((x) => x.textContent.includes(mr)); r?.click(); return !!r }, mr)
        if (!found) { f.push(`${mr}: not in the list`); continue }
        await until(() => page.$('.mr-detail .mrw'), 'merge box', 12000).catch(() => {}); await sleep(1200)
        if (when === 'after') { const did = await page.evaluate(() => { const b = document.querySelector('.mr-detail .mrw .mrw-approve'); if (!b || b.disabled) return false; b.click(); return true }); if (!did) continue; await sleep(1500) }
        const max = await page.evaluate(() => { const b = document.querySelector('.mr-detail .mrw') || document.querySelector('.mr-detail'); let sc = b?.parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; window.__sc = sc || document.scrollingElement; return window.__sc.scrollHeight - window.__sc.clientHeight })
        const how = `!${mr} ${when} approving`
        for (let y = 0; y <= max + 2; y += 2) judge(await at(y), `${how}, down`)
        for (let y = max; y >= 0; y -= 2) judge(await at(y), `${how}, up`)
        for (const y of [0, max, Math.round(max / 2), 0, Math.round(max * 0.8), Math.round(max * 0.2), max]) judge(await at(y), `${how}, jump`)
      }
      console.log('LIST R9v-P5-1', tg, f.length, '\n  ' + f.join('\n  '))
      f.length ? say(`R9v-P5-1 ${tg}: ${f.length} places without exactly one: ${f.slice(0, 10).join('; ')}`) : ok(`R9v-P5-1 ${tg}: exactly one Approve, Merge now… and Merge drawn at every 2 px`)
    })
    if (doing('approvescroll')) await step('approvescroll', async () => {
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(1200)
      await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((x) => /price, brand and stock/.test(x.textContent))?.click())
      await until(() => page.$('.mr-detail .mrw .mrw-approve'), 'merge box', 12000); await sleep(1500)
      const f = [], N = {}
      const setup = () => page.evaluate(() => { const b = document.querySelector('.mr-detail .mrw'); let sc = b?.parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; window.__sc = sc || document.scrollingElement; return window.__sc.scrollHeight - window.__sc.clientHeight })
      let max = await setup()
      const look = (y) => page.evaluate(async (y) => {
        const sc = window.__sc; if (y != null) sc.scrollTop = y
        for (let i = 0; i < 3; i++) await new Promise((k) => requestAnimationFrame(k))
        const readable = (b) => {
          if (!b.getClientRects().length || b.closest('[hidden]')) return false
          const rg = document.createRange(); rg.selectNodeContents(b)
          const rs = [...rg.getClientRects()].filter((q) => q.width > 0.5 && q.height > 0.5)
          if (!rs.length) return false
          const top = Math.min(...rs.map((q) => q.top)), bot = Math.max(...rs.map((q) => q.bottom)), l = Math.min(...rs.map((q) => q.left)), r = Math.max(...rs.map((q) => q.right))
          const x = (l + r) / 2
          return [top + 1.5, (top + bot) / 2, bot - 1.5].every((yy) => { if (yy < 0 || yy > innerHeight || x < 0 || x > innerWidth) return false; const e = document.elementFromPoint(x, yy); return !!e && (e === b || b.contains(e)) })
        }
        const out = {}
        for (const [k, box, inBar] of [['Approve', '.mrw .mrw-approve', '.mrd-bar button[data-of="approve"]'], ['Merge', '.mrw .mrw-merge-btn', '.mrd-bar button[data-of="merge"]']]) {
          const bx = [...document.querySelectorAll(box)].filter((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true')
          if (!bx.length) continue
          const inbox = bx.filter(readable).length
          const bars = [...document.querySelectorAll(inBar)].filter((b) => !b.hidden)
          out[k] = { inbox, bb: bars.filter(readable).length, copy: bars.length }
        }
        return { y: Math.round(sc.scrollTop), out }
      }, y)
      if (process.env.APDBG) for (const y of process.env.APDBG.split(',').map(Number)) (await page.evaluate(async (y) => { window.__sc.scrollTop = y; for (let i = 0; i < 3; i++) await new Promise((k) => requestAnimationFrame(k)) }, y), await page.screenshot({ path: path.join(OUT, `apedge-${tg.replace(/\W+/g, '-')}-${y}.png`) })), console.log('APDBG', y, await page.evaluate(async (y) => { const sc = window.__sc; sc.scrollTop = y; for (let i = 0; i < 3; i++) await new Promise((k) => requestAnimationFrame(k)); const b = document.querySelector('.mrw .mrw-approve'); const rg = document.createRange(); rg.selectNodeContents(b); const q = rg.getBoundingClientRect(); const x = (q.left + q.right) / 2; const hit = (yy) => { const e = document.elementFromPoint(x, yy); return (e?.className || e?.tagName || '').toString().slice(0, 30) + '@' + Math.round(yy) }; const bar = document.querySelector('.mrd-bar').getBoundingClientRect(); const sticky = [...document.querySelectorAll('.mr-detail *')].filter((e) => getComputedStyle(e).position === 'sticky' || getComputedStyle(e).position === 'fixed').map((e) => e.className.toString().slice(0, 20) + ':' + Math.round(e.getBoundingClientRect().top) + '-' + Math.round(e.getBoundingClientRect().bottom)); return JSON.stringify({ st: Math.round(sc.scrollTop), words: [Math.round(q.top), Math.round(q.bottom)], bar: Math.round(bar.top), sc: Math.round(sc.getBoundingClientRect().top), hits: [hit(q.top + 1), hit((q.top + q.bottom) / 2), hit(q.bottom - 1)], copy: document.querySelectorAll('.mrd-bar button[data-of]:not([hidden])').length, sticky }) }, y))
      const judge = (r, how) => { for (const [k, v] of Object.entries(r.out)) { N[k] = (N[k] || 0) + 1; const n = v.inbox + v.bb; if (n !== 1) f.push(`${k} ${how} at ${r.y} px: ${n} readable (box ${v.inbox}, bar ${v.bb})`) } }
      const sweep = async (how) => {
        for (let y = 0; y <= max + 4; y += 4) judge(await look(y), `${how} down`)
        for (let y = max; y >= 0; y -= 4) judge(await look(y), `${how} up`)
        const jumps = [0, max, Math.round(max / 2), 0, Math.round(max * 0.8), Math.round(max * 0.2), max, Math.round(max * 0.6)]
        for (const y of jumps) judge(await look(y), `${how} jump`)
        // no flip-flop: at rest, five looks give one answer, at a few places near each edge of the box
        for (const y of [Math.round(max * 0.3), Math.round(max * 0.5), Math.round(max * 0.7)]) {
          const seen = new Set(); for (let i = 0; i < 5; i++) { const r = await look(i ? null : y); seen.add(JSON.stringify(r.out)) }
          if (seen.size > 1) f.push(`${how}: the bar's copy comes and goes at ${y} px with nothing moving`)
        }
      }
      await sweep('scroll')
      // a resize: narrower and back
      const vp = page.viewport()
      await page.setViewport({ ...vp, width: Math.max(320, vp.width - 120), height: vp.height - 60 }); await sleep(900); max = await setup(); await sweep('after a resize')
      await page.setViewport(vp); await sleep(900); max = await setup()
      // a theme change
      await page.evaluate(() => { const d = document.documentElement; const dark = d.classList.contains('dark') || document.body.classList.contains('dark') || d.dataset.theme === 'dark'; d.dataset.theme = dark ? 'light' : 'dark'; d.classList.toggle('dark', !dark); d.classList.toggle('light', dark); document.body.classList.toggle('dark', !dark); document.body.classList.toggle('light', dark) }); await sleep(700); max = await setup()
      for (const y of [0, Math.round(max / 3), Math.round(max * 2 / 3), max]) judge(await look(y), 'after a theme change')
      // a language change, with the language button
      const navsBefore = strayNavs.length
      const lang = await page.evaluate(() => { const b = document.querySelector('.lang-pick-alt, .lang-pick, [data-lang-pick]'); b?.click(); return !!b }); await sleep(600)
      if (lang) { await page.evaluate(() => { const m = [...document.querySelectorAll('.menu')].at(-1); const it = [...(m?.querySelectorAll('button, [role=menuitem], [role=menuitemradio]') || [])].find((x) => /Español/.test(x.textContent)); it?.click() }); await sleep(1500) }
      // the panel loads again in the new language, as the person asked (not a stray load): R7-reload does not count it
      strayNavs.length = navsBefore
      // the MR page may close with the change: open it again, in the new language
      if (lang && !(await page.$('.mr-detail .mrw .mrw-approve'))) { await esc(); await page.evaluate(() => document.querySelector('#tabs .tab[data-tab="reviews"]')?.click()); await sleep(1200); await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((x) => /price, brand and stock/.test(x.textContent))?.click()); await until(() => page.$('.mr-detail .mrw .mrw-approve'), 'merge box after the language change', 12000).catch(() => {}); await sleep(1500) }
      if (process.env.APDBG) console.log('APLANG', strayNavs.length, navsBefore, !!(await page.$('.mr-detail .mrw .mrw-approve')), await page.evaluate(() => document.documentElement.lang))
      if (lang && !(await page.$('.mr-detail .mrw .mrw-approve'))) f.push('the MR page could not be opened again after the language change')
      if (await page.$('.mr-detail .mrw .mrw-approve')) { max = await setup(); for (const y of [0, Math.round(max / 3), Math.round(max * 2 / 3), max]) judge(await look(y), 'after a language change') }
      await esc()
      const u = [...new Set(f)]
      console.log('APPROVESCROLL ' + JSON.stringify(u.slice(0, 60)) + ' total ' + u.length)
      u.length ? say(`R9u-P4 ${tg}: ${u.slice(0, 6).join(' | ')}${u.length > 6 ? ` (+${u.length - 6})` : ''}`) : ok(`R9u-P4 ${tg}: one readable ${Object.keys(N).join(' and one ')} at each of ${Object.values(N)[0] || 0} looks (4 px down and up, jumps, resize, theme, language)`)
    })
    // round 9t, part 4, item 1: in every view, sheet and settings pane, filled and EMPTY (no servers, remotes, profiles, stashes,
    // worktrees, merge requests, pipelines or repositories: STATE=empty EMPTY_REPOS=1), no command is offered by two visible
    // buttons at once. A list's rows may each have their own (Open on every row); the same name twice outside rows fails
    if (doing('emptydoors')) await step('emptydoors', async () => {
      const f = [], seen = []
      if (process.env.STATE === 'empty') { // nothing of each kind: no remote, no stash, no worktree, no profile
        for (const a of [['remote', 'remove', 'origin'], ['stash', 'clear'], ['worktree', 'prune']]) { try { execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore' }) } catch {} }
        await page.evaluate(() => localStorage.setItem('gitx.identityProfiles', '[]')); await page.reload(); await sleep(2500)
      }
      const scan = (where) => page.evaluate((where) => {
        const vis = (e) => { if (!e.getClientRects().length) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return cs.visibility !== 'hidden' && r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight }
        const ROW = '.item, .commit-row, .review-row, .pipe-row, .rov-row, .wt-row, .stash-row, .reflog-row, .pj-row, .job-row, .side-item, .branch-row, .ref-row, .mrd-commit, .note, .cf-file, .srv-row, .server-row, .idp-card, .remote-row, .cfg-remote, tr, li, .menu'
        const top = document.querySelector('.sheet, .overlay .dialog') || document.querySelector('#main')
        const btns = [...top.querySelectorAll('button, a.btn, [role="button"]')].filter((b) => vis(b) && !b.closest(ROW) && !b.closest('#tabs, .tabs, header, .mrd-tabs, .segmented, [role="tablist"]'))
        const name = (b) => (b.getAttribute('aria-label') || b.textContent || b.title || '').replace(/\s+/g, ' ').replace(/…$/, '').trim().toLowerCase()
        const by = new Map()
        for (const b of btns) { const n = name(b); if (!n || n.length < 2) continue; (by.get(n) || by.set(n, []).get(n)).push(b) }
        return [...by].filter(([, l]) => l.length > 1).map(([n, l]) => `${where}: "${n}" ${l.length} times (${l.map((b) => (b.className || b.tagName).toString().split(' ')[0]).join(', ')})`)
      }, where)
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) { await esc(); await clickTab(tab).catch(() => {}); await sleep(1400); seen.push(tab); f.push(...await scan(tab)) }
      // the Servers sheet, from the repository menu
      await esc(); await page.click('#repoBtn').catch(() => {}); await sleep(500)
      if (await page.evaluate(() => { const m = [...document.querySelectorAll('.menu [role="menuitem"], .menu button, .menu .mi')].find((x) => x.querySelector('[data-i="server"]') && !x.disabled); m?.click(); return !!m })) { await until(() => page.$('.servers-sheet'), 'Servers', 6000).catch(() => {}); await sleep(900); seen.push('Servers'); f.push(...await scan('Servers')) } else f.push('no Servers… in the repository menu')
      await esc()
      const u = [...new Set(f)]
      u.length ? say(`R9t-P4-1 ${tg}: ${u.join(' | ')}`) : ok(`R9t-P4-1 ${tg}: no command twice in ${seen.length} views and sheets`)
    })
    // round 9t, part 4, item 2: during a merge with unmerged files, Stash, Pull and Switch branch are refused by Git: the toolbar,
    // the Stash tab and the palette all say so (disabled with the reason, or left out of the palette), none offers it enabled
    if (doing('unmerged')) await step('unmerged', async () => {
      await esc(); await clickTab('Repo Overview').catch(() => {}); await until(() => page.$$eval('.rov-row', (r) => r.length >= 4), 'overview', 12000).catch(() => {}); await sleep(900)
      await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click())
      await until(() => page.$('.op-banner'), 'conflict banner', 12000); await sleep(1500)
      const f = []
      const tb = await page.evaluate(() => ['stash', 'pull'].map((op) => { const b = document.querySelector(`#toolbar [data-op="${op}"]`) || [...document.querySelectorAll('#toolbar button')].find((x) => x.querySelector(`[data-i="${op}"]`)); return b ? { op, dis: b.disabled || b.getAttribute('aria-disabled') === 'true', why: b.title || b.getAttribute('aria-description') || '' } : { op, none: 1 } }))
      for (const x of tb) if (!x.none && (!x.dis || !/conflict/i.test(x.why))) f.push(`toolbar ${x.op}: ${x.dis ? 'disabled' : 'enabled'}${x.why ? ` (${x.why})` : ''}`)
      await clickTab('Stash').catch(() => {}); await sleep(1200)
      const sb = await page.evaluate(() => { const b = document.querySelector('.stash-form .btn.primary'); return b ? { dis: b.disabled, why: b.title || '' } : null })
      if (!sb) f.push('Stash tab: no Stash changes button'); else if (!sb.dis || !/conflict/i.test(sb.why)) f.push(`Stash tab: Stash changes is ${sb.dis ? 'disabled' : 'enabled'}${sb.why ? ` (${sb.why})` : ' with no reason'}`)
      await esc(); await page.keyboard.down('Control'); await page.keyboard.press('Period'); await page.keyboard.up('Control'); await sleep(700)
      const pal = await page.evaluate(() => [...document.querySelectorAll('.palette .item, .palette [role="option"], .overlay .pal-item, .overlay li')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()))
      for (const w of ['Stash changes', 'Pull', 'Pull with rebase', 'Switch branch']) if (pal.some((x) => x === w || x.startsWith(w + '…') || x.startsWith(w + ' ('))) f.push(`palette offers ${w}`)
      if (!pal.length) f.push('the palette did not open')
      await esc()
      f.length ? say(`R9t-P4-2 ${tg}: ${f.join(' | ')}`) : ok(`R9t-P4-2 ${tg}: Stash, Pull and Switch branch say "resolve the conflicts first" at every door`)
    })
    // round 9t, part 5, E: in a conflict the pair "Accept all current / incoming" shows only from two blocks; while the
    // conflicts panel or the resolver is open the banner has no Resolve conflicts and is one line, two at most
    if (doing('conflicts5')) await step('conflicts5', async () => {
      await esc(); await clickTab('Repo Overview').catch(() => {}); await until(() => page.$$eval('.rov-row', (r) => r.length >= 4), 'overview', 12000).catch(() => {}); await sleep(900)
      await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click())
      await until(() => page.$('.op-banner'), 'conflict banner', 12000); await sleep(1200)
      const f = []
      const ban = () => page.evaluate(() => { const b = document.querySelector('.op-banner'); if (!b) return null; const s = b.querySelector('strong'); const lh = s ? s.getBoundingClientRect().height : 18; const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); const inner = r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom); const res = [...b.querySelectorAll('button')].some((x) => x.getClientRects().length && /Resolve conflicts/.test(x.textContent)); return { lines: Math.round(inner / Math.max(lh, 16)), h: Math.round(r.height), res } })
      if (!(await ban())?.res) f.push('closed: the banner has no Resolve conflicts to open the panel')
      await page.evaluate(() => document.querySelector('.op-banner .op-open')?.click())
      await until(() => page.$('.cf-hub .cf-file'), 'conflicts panel', 10000).catch(() => {}); await sleep(900)
      let B = await ban(); if (!B) f.push('panel open: no banner'); else { if (B.res) f.push('panel open: the banner still offers Resolve conflicts'); if (B.lines > 2) f.push(`panel open: the banner is ${B.lines} lines (${B.h}px)`) }
      const names = await page.evaluate(() => [...document.querySelectorAll('.cf-hub .cf-file .cf-name')].map((e) => e.textContent.trim()))
      let seen = 0
      for (const n of names.slice(0, 4)) {
        await page.evaluate((n) => [...document.querySelectorAll('.cf-hub .cf-file')].find((e) => e.querySelector('.cf-name')?.textContent.trim() === n)?.querySelector(':scope > .btn:last-of-type')?.click(), n)
        if (!(await until(() => page.$('.resolver .res-block'), 'resolver', 8000).then(() => true, () => false))) continue
        await sleep(600); seen++
        const R = await page.evaluate(() => ({ blocks: document.querySelectorAll('.resolver .res-block').length, all: [...document.querySelectorAll('.resolver button')].filter((b) => b.getClientRects().length && /Accept all/.test(b.textContent)).length }))
        if (R.blocks < 2 && R.all) f.push(`${n}: ${R.blocks} block and Accept all shown`)
        if (R.blocks >= 2 && R.all !== 2) f.push(`${n}: ${R.blocks} blocks and ${R.all} Accept all buttons`)
        B = await ban(); if (B?.res) f.push(`${n}: resolver open and the banner offers Resolve conflicts`); if (B && B.lines > 2) f.push(`${n}: resolver open and the banner is ${B.lines} lines`)
        await esc(); await sleep(500)
        if (!(await page.$('.cf-hub'))) { await page.evaluate(() => document.querySelector('.op-banner .op-open')?.click()); await until(() => page.$('.cf-hub .cf-file'), 'conflicts panel', 8000).catch(() => {}) }
      }
      if (!seen) f.push('no file opened in the resolver: ' + JSON.stringify(names))
      await esc()
      f.length ? say(`R9t-P5-E ${tg}: ${f.join(' | ')}`) : ok(`R9t-P5-E ${tg}: Accept all only from two blocks; the banner one line with no Resolve conflicts while the panel is open (${seen} files)`)
    })
    // round 9t, part 5, F: a hovered or focused graph row's action icons cover the whole date or none of it
    if (doing('rowdate')) await step('rowdate', async () => {
      await esc(); await clickTab('Graph').catch(() => {}); await until(() => page.$('.commit-row .row-actions'), 'graph rows', 12000).catch(() => {}); await sleep(800)
      const f = []
      const look = (i) => page.evaluate((i) => {
        const row = document.querySelectorAll('.commit-row')[i]; const a = row?.querySelector('.row-actions'); const d = row?.querySelector('.col-date')
        if (!a || !d || !a.getClientRects().length) return { shown: false }
        if (!d.getClientRects().length || getComputedStyle(d).visibility === 'hidden') return { shown: true, cut: false }
        const A = a.getBoundingClientRect(); const rg = document.createRange(); rg.selectNodeContents(d); const D = rg.getBoundingClientRect()
        const over = Math.max(0, Math.min(A.right, D.right) - Math.max(A.left, D.left))
        return { shown: true, cut: over > 0.5 && over < D.width - 0.5, over: Math.round(over), w: Math.round(D.width) }
      }, i)
      for (const i of [0, 2, 4]) {
        const r = await page.$$('.commit-row'); if (!r[i]) continue
        await r[i].hover(); await sleep(250)
        const L = await look(i); if (!L.shown) f.push(`row ${i} hovered: no action icons`); else if (L.cut) f.push(`row ${i} hovered: the icons cover ${L.over} of ${L.w} px of the date`)
      }
      await page.mouse.move(2, 2); await page.evaluate(() => document.querySelector('.commit-row')?.closest('[tabindex]')?.focus() || document.querySelector('.commit-list, .graph-list')?.focus())
      await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await sleep(300)
      const k = await page.evaluate(() => [...document.querySelectorAll('.commit-row')].findIndex((r) => r.classList.contains('kbd')))
      if (k >= 0) { const L = await look(k); if (L.cut) f.push(`row ${k} focused: the icons cover ${L.over} of ${L.w} px of the date`) }
      f.length ? say(`R9t-P5-F ${tg}: ${f.join(' | ')}`) : ok(`R9t-P5-F ${tg}: a hovered or focused row's icons cover the whole date or none of it${k < 0 ? ' (no keyboard row)' : ''}`)
    })
    if (doing('shot')) await step('shot', async () => { if (process.env.TAB) { await esc(); await clickTab(process.env.TAB).catch(() => {}) } await sleep(2500); await page.screenshot({ path: path.join(OUT, `shot-${tg.replace(/\W+/g, '-')}.png`) }); console.log('TBHTML', await page.evaluate(() => { const b = [...document.querySelectorAll('#toolbar button')].find((x) => x.querySelector('[data-i="push"]')); return b ? b.outerHTML.replace(/<svg.*?<\/svg>/g, '') + ' | ' + [...b.querySelectorAll('*')].map((e) => e.className + ':' + Math.round(e.getBoundingClientRect().top) + '/' + Math.round(e.getBoundingClientRect().height)).join(' ') + ' | fine=' + matchMedia('(pointer: fine)').matches : '' })) })
    // round 9t, part 5, A: three states: no remote with commits, no remote and no commits (an orphan branch), a remote on a
    // server that is none of GitHub, GitLab or Bitbucket. No text names a server the repository does not use; with no remote
    // MR / PR and Pipelines show the one notice with Add a remote…, and Fetch, Pull and Push are refused at every door
    if (doing('noremote')) await step('noremote', async () => {
      const kind = process.env.NOREMOTE || 'commits'
      const gitr = (...a) => { try { execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore' }) } catch {} }
      if (kind === 'other') gitr('remote', 'set-url', 'origin', 'https://git.other.test/acme/web.git')
      else { gitr('remote', 'remove', 'origin'); if (kind === 'empty') gitr('checkout', '-q', '--orphan', 'fresh') }
      await page.reload(); await sleep(3000)
      const f = [], none = kind !== 'other'
      const FOREIGN = ['gitlab.example.test', 'github.com', 'bitbucket.org', 'glab', 'gh auth']
      const look = (where) => page.evaluate((where, FOREIGN, none) => {
        const out = []
        const text = [...document.querySelectorAll('#main, header, .sheet, .overlay, .menu')].map((e) => e.innerText).join('\n')
        for (const w of FOREIGN) if (text.includes(w)) out.push(`${where} names ${w}`)
        if (none && /MR|Pipelines/.test(where)) {
          const n = document.querySelector('#main .no-remote')
          if (!n) out.push(`${where}: no "has no remote" notice`)
          else { const b = [...n.querySelectorAll('button')]; if (b.length !== 1 || !/remote/i.test(b[0].textContent)) out.push(`${where}: the notice's actions are ${b.map((x) => x.textContent.trim()).join(', ') || 'none'}`) }
          if ([...document.querySelectorAll('#main button')].some((b) => b.getClientRects().length && /^(Try again|Sign in)/.test(b.textContent.trim()))) out.push(`${where}: offers Try again or Sign in, which cannot help`)
        }
        return out
      }, where, FOREIGN, none)
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) { await esc(); await clickTab(tab).catch(() => {}); await sleep(1500); f.push(...await look(tab)) }
      if (none) {
        const tb = await page.evaluate(() => ['fetch', 'pull', 'push'].map((op) => { const b = [...document.querySelectorAll('#toolbar button')].find((x) => x.querySelector(`[data-i="${op}"]`)); return b ? { op, dis: b.disabled || b.getAttribute('aria-disabled') === 'true', why: b.title || b.getAttribute('aria-description') || '' } : { op, gone: 1 } }))
        // Push publishes and asks for the remote itself: enabled (with commits), and it opens where a remote is added
        for (const x of tb.filter((x) => x.op === 'push' && kind !== 'empty')) if (x.dis) f.push(`toolbar push disabled${x.why ? ` (${x.why})` : ''}: it should ask for a remote`)
        if (kind !== 'empty' && tb.some((x) => x.op === 'push' && !x.dis)) { await page.evaluate(() => [...document.querySelectorAll('#toolbar button')].find((x) => x.querySelector('[data-i="push"]'))?.click()); await sleep(1500); const d = await page.evaluate(() => [...document.querySelectorAll('.overlay .dialog, .sheet, dialog')].filter((e) => e.getClientRects().length).map((e) => e.textContent).join(' ')); if (!/remote/i.test(d)) f.push('Push with no remote does not open where a remote is added'); await esc() }
        for (const x of tb.filter((x) => x.op !== 'push' || kind === 'empty')) if (!x.gone && (!x.dis || !(kind === "empty" ? /no remote|no commits/i : /no remote/i).test(x.why))) f.push(`toolbar ${x.op} ${x.dis ? 'disabled' : 'enabled'}${x.why ? ` (${x.why})` : ''}`)
        await esc(); await page.keyboard.down('Control'); await page.keyboard.press('Period'); await page.keyboard.up('Control'); await sleep(700)
        const pal = await page.evaluate(() => [...document.querySelectorAll('.palette .item, .palette [role="option"], .overlay .pal-item, .overlay li')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()))
        for (const w of ['Fetch all', 'Pull', 'Pull with rebase', 'Merge request']) if (pal.some((x) => x === w || x.startsWith(w + '…') || x.startsWith(w + ' ('))) f.push(`palette offers ${w}`)
        await esc()
      }
      const u = [...new Set(f)]
      u.length ? say(`R9t-P5-A ${kind} ${tg}: ${u.join(' | ')}`) : ok(`R9t-P5-A ${kind} ${tg}: nothing names another server${none ? '; one notice with Add a remote…, Fetch and Pull refused, Push asks for a remote' : ''}`)
    })
    // round 9t, part 5, B: actions done with the keyboard whose button goes away or changes: afterwards the focus is never on
    // the body and stays in the same box, row or list (after Approve: on Merge now, or Revoke)
    if (doing('focusafter')) await step('focusafter', async () => {
      const f = [], done = []
      const LIST = '.changes-list, .rv-list, .stash-view, .wt-list, .side-section, .mrw, .mrd-pane, .sheet-body, .cfg, .commit-box'
      const press = async (name, sel, wantSel) => {
        const before = await page.evaluate((sel, LIST) => { const b = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && !e.disabled); if (!b) return null; b.focus(); const l = b.closest(LIST); return { list: l ? l.className.split(' ')[0] : '' } }, sel, LIST)
        if (!before) return f.push(`${name}: no button`)
        await page.keyboard.press('Enter'); await sleep(400)
        if (await page.$('.overlay .dialog')) { await page.keyboard.press('Enter'); await sleep(300) }
        await sleep(2200)
        const r = await page.evaluate((LIST, wantSel) => { const a = document.activeElement; if (!a || a === document.body) return { body: 1 }; const l = a.closest(LIST); return { list: l ? l.className.split(' ')[0] : '', what: (a.className || a.tagName).toString().split(' ')[0] + ':' + a.textContent.trim().slice(0, 16), want: wantSel ? a.matches(wantSel) : true } }, LIST, wantSel)
        done.push(name)
        if (r.body) f.push(`${name}: the focus fell to the page`)
        else if (before.list && r.list !== before.list) f.push(`${name}: the focus left ${before.list} for ${r.list || 'elsewhere'} (${r.what})`)
        else if (!r.want) f.push(`${name}: the focus is on ${r.what}, not the next step`)
      }
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(1200)
      await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((x) => /price, brand and stock/.test(x.textContent))?.click())
      await until(() => page.$('.mr-detail .mrw .mrw-approve'), 'merge box', 12000).catch(() => {}); await sleep(1200)
      await press('Approve', '.mrw .mrw-approve', '.mrw-merge-btn, .mrw-revoke')
      await press('Revoke', '.mrw .mrw-revoke', '.mrw-approve, .mrw button')
      await esc(); await clickTab('Commit').catch(() => {}); await sleep(1500)
      await press('Stage', '.changes-list .item .stage-btn')
      await press('Unstage', '.changes-list .item .unstage-btn, .changes-list .item [aria-label^="Unstage"]')
      await clickTab('Stash').catch(() => {}); await sleep(1200)
      await press('Stash changes', '.stash-form .btn.primary')
      await press('Apply', '.stash-actions .btn:nth-child(1)')
      await press('Pop', '.stash-actions .btn:nth-child(2)')
      await esc()
      f.length ? say(`R9t-P5-B ${tg}: ${f.join(' | ')}`) : ok(`R9t-P5-B ${tg}: focus stays in its box after ${done.join(', ')}`)
    })
    // round 9u, item 6: the rest of part 5 B's list, with the keyboard: after each action the focus is never on the page
    // and stays in the same box, row or list (or, where that box goes away with the action, in the view it was in)
    if (doing('focusmore')) await step('focusmore', async () => {
      const f = [], done = [], absent = []
      const LISTS = '.changes-list, .rv-list, .stash-view, .wt-list, .wt-view, .side-section, .mrw, .mrd-pane, .mrd-bar, .mr-detail, .pipe-detail, .pd-bar, .pipe-list, .sheet-body, .cfg, .commit-box, .cf-hub, .op-banner, #side, #main'
      const act = async (name, t) => {
        const before = await page.evaluate((t, L) => {
          const named = (b) => (b.getAttribute('aria-label') || b.title || b.textContent).replace(/\s+/g, ' ').trim()
          let scope = [...document.querySelectorAll(t.scope)].filter((e) => e.getClientRects().length)
          if (t.row) scope = scope.filter((e) => new RegExp(t.row).test(e.textContent))
          const b = scope.flatMap((s) => [...s.querySelectorAll('button, [role=button]')]).find((x) => !x.disabled && new RegExp(t.re).test(named(x)) && (x.getClientRects().length || x.closest('.hover-actions')))
          if (!b) return null
          if (!b.getClientRects().length) { const row = b.closest('.item, .side-item, .wt-row, .srv-row') || b.parentElement; const q = row.getBoundingClientRect(); return { hover: [q.left + q.width / 2, q.top + q.height / 2] } }
          b.focus()
          const l = b.closest(L); return { list: l ? (l.id ? '#' + l.id : '.' + l.className.split(' ')[0]) : '', btn: named(b) }
        }, t, LISTS)
        if (before?.hover) { await page.mouse.move(before.hover[0], before.hover[1]); await sleep(300); return act(name, { ...t, hovered: true }) }
        if (!before) return absent.push(name)
        await page.keyboard.press(t.key || 'Enter'); await sleep(500)
        if (t.menu) {
          const ok = await page.evaluate((re) => { const ms = [...document.querySelectorAll('.menu')].filter((m) => m.getClientRects().length); const i = [...(ms.at(-1)?.querySelectorAll('button, [role=menuitem]') || [])].find((x) => x.getClientRects().length && new RegExp(re).test(x.textContent.trim())); i?.focus(); return !!i }, t.menu)
          if (!ok) { if (process.env.MENUDBG) console.log('MENUDBG', name, JSON.stringify(before), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200) + ' ## ' + [...document.querySelectorAll('.menu, .sheet-menu, [role=menu]')].map((m) => m.className + ':' + m.getClientRects().length + ':' + m.textContent.slice(0, 200)).join(' || '))); await esc(); return absent.push(name + ' (menu)') }
          await page.keyboard.press('Enter'); await sleep(500)
        }
        for (let i = 0; i < 2 && (await page.$('.overlay .dialog, .overlay [role=dialog]')); i++) {
          if (t.type) { await page.evaluate(() => document.querySelector('.overlay textarea, .overlay input[type=text], .overlay input:not([type])')?.focus()); await page.keyboard.type(t.type); await sleep(200) }
          const pressed = await page.evaluate((re) => { const d = [...document.querySelectorAll('.overlay')].at(-1); const bs = [...d.querySelectorAll('button')].filter((b) => b.getClientRects().length && !b.disabled); const b = (re && bs.find((x) => new RegExp(re).test(x.textContent.trim()))) || bs.find((x) => x.matches('.danger, .primary, [type=submit]')); b?.focus(); return !!b }, t.confirm || '')
          if (!pressed) break
          await page.keyboard.press('Enter'); await sleep(700)
        }
        await sleep(2500)
        const r = await page.evaluate((L) => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected) return { body: 1 }; const l = a.closest(L); return { list: l ? (l.id ? '#' + l.id : '.' + l.className.split(' ')[0]) : '', what: (a.getAttribute('aria-label') || a.textContent || a.className).trim().slice(0, 20) } }, LISTS)
        done.push(name)
        if (r.body) f.push(`${name}: the focus fell to the page`)
        else if (!t.gone && before.list && r.list !== before.list) f.push(`${name}: the focus left ${before.list} for ${r.list || 'elsewhere'} (${r.what})`)
        await esc()
      }
      const tab = async (n) => { await esc(); await clickTab(n).catch(() => {}); await sleep(1400) }
      const openMr = async () => { await tab('MR / PR'); await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((x) => /price, brand and stock/.test(x.textContent))?.click()); await until(() => page.$('.mr-detail .mrw'), 'merge box', 12000).catch(() => {}); await sleep(1500) }
      // the merge request: a comment, then Approve and Merge now
      await openMr()
      await act('send a comment', { scope: '.mr-detail', re: '^Comment…?$', type: 'Looks good', confirm: '^Comment$|^Post|^Send' })
      await openMr()
      if (await page.$('.mrw .mrw-approve:not([disabled])')) { await page.evaluate(() => document.querySelector('.mrw .mrw-approve')?.focus()); await page.keyboard.press('Enter'); await sleep(2500) }
      await act('merge', { scope: '.mr-detail .mrw', re: '^Merge( now)?…?$', confirm: '^Merge', gone: true })
      // a pipeline: retry its failed jobs, cancel a running one
      await tab('Pipelines')
      await page.evaluate(() => [...document.querySelectorAll('#main .pipe-row')].find((x) => /fail/i.test(x.className + x.textContent))?.click()); await sleep(1800)
      await act('retry a pipeline', { scope: '.pipe-detail, .sheet, #main', re: '^Retry failed$' })
      await tab('Pipelines')
      await page.evaluate(() => [...document.querySelectorAll('#main .pipe-row')].find((x) => /running/i.test(x.className + x.textContent))?.click()); await sleep(1800)
      await act('cancel a pipeline', { scope: '.pipe-detail, .sheet, #main', re: '^Cancel( pipeline|…)', confirm: '^Cancel pipeline' })
      // changes: discard a file, commit
      await tab('Commit')
      await act('discard', { scope: '.changes-list .item', re: '^Discard (changes|file)', confirm: '^Discard' })
      await page.evaluate(() => document.querySelector('.commit-box textarea')?.focus()); await page.keyboard.type('Tidy the filters'); await sleep(300)
      await act('commit', { scope: '.commit-box', re: '^Commit( all| \\d)?', confirm: '^Commit' })
      // a stash: made, then dropped
      writeFileSync(path.join(code, 'acme-web', 'scratch.txt'), 'a note\n'); await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]')?.click()); await sleep(1500)
      await tab('Stash')
      await page.evaluate(() => document.querySelector('.stash-form .btn.primary')?.click()); await sleep(2500)
      await act('drop a stash', { scope: '.stash-view', re: '^Drop$', confirm: '^Drop' })
      // a branch and a tag, from their rows' More menu
      await tab('Graph')
      // on the phone the branches are a drawer: open it first (the ☰ button)
      const openSide = () => page.evaluate(() => { const s = document.getElementById('sideToggle'); if (s && s.getClientRects().length && !document.body.classList.contains('side-open') && !document.querySelector('#side.open')) s.click() })
      await openSide(); await sleep(600)
      await act('delete a branch', { scope: '#side .item', row: 'fix/cart-rounding', re: '^More', menu: '^Delete', confirm: '^Delete' })
      await page.evaluate(() => [...document.querySelectorAll('#side .side-fold, #side .side-head button')].find((b) => /^Tags/.test(b.textContent.trim()) && b.getAttribute('aria-expanded') === 'false')?.click()); await sleep(800)
      await openSide(); await sleep(600)
      await act('delete a tag', { scope: '#side .item', row: 'v1\\.', re: '^More', menu: '^Delete', confirm: '^Delete' })
      await page.evaluate(() => [...document.querySelectorAll('#side .side-fold, #side .side-head button')].find((b) => /^Remotes/.test(b.textContent.trim()) && b.getAttribute('aria-expanded') === 'false')?.click()); await sleep(800)
      // a worktree, a remote, a profile, a server
      try { execFileSync('git', ['-C', path.join(code, 'acme-web'), 'worktree', 'add', '-q', '-b', 'wt-extra', path.join(code, 'acme-web-extra')], { stdio: 'ignore' }) } catch {}
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]')?.click()); await sleep(1500)
      await tab('Worktrees')
      await page.evaluate(() => document.body.classList.contains('side-open') && document.getElementById('sideToggle')?.click()); await sleep(600)
      await act('remove a worktree', { scope: '#main', re: '^More', menu: '^Remove', confirm: '^Remove' })
      await tab('Settings')
      await page.evaluate(() => [...document.querySelectorAll('#main button')].find((b) => /^This repository$/.test(b.textContent.trim()))?.click()); await sleep(1500)
      await act('remove a remote', { scope: '#main', re: '^Remove remote', confirm: '^Remove' })
      await act('remove a profile', { scope: '#main', re: '^Delete profile', confirm: '^Delete' })
      await esc(); await page.evaluate(() => document.querySelector('#repoBtn')?.click()); await sleep(700)
      await page.evaluate(() => [...document.querySelectorAll('.menu [role="menuitem"], .menu button')].find((x) => x.querySelector('[data-i="server"]') && !x.disabled)?.click()); await until(() => page.$('.servers-sheet'), 'servers', 6000).catch(() => {}); await sleep(1200)
      await act('remove a server', { scope: '.servers-sheet', re: '^More', menu: '^Remove$', confirm: '^Remove' })
      // a merge stopped in conflict: abort it; started again, resolved and continued
      await tab('Repo Overview'); await until(() => page.$$eval('.rov-row', (r) => r.length >= 4), 'overview', 12000).catch(() => {})
      await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click())
      await until(() => page.$('.op-banner'), 'merge banner', 12000).catch(() => {}); await sleep(1200)
      await act('abort', { scope: '.op-banner', re: '^Abort', confirm: '^Abort', gone: true })
      try { execFileSync('git', ['-C', path.join(code, 'shared-ui'), 'merge', 'theme-tokens'], { stdio: 'ignore' }) } catch {}
      await page.evaluate(() => document.querySelector('#toolbar [data-op="refresh"]')?.click()); await until(() => page.$('.op-banner .op-open'), 'the merge again', 12000).catch(() => {}); await sleep(1200)
      await page.evaluate(() => document.querySelector('.op-banner .op-open')?.click()); await until(() => page.$('.cf-hub .cf-file'), 'conflicts', 10000).catch(() => {}); await sleep(800)
      await page.evaluate(() => [...document.querySelectorAll('.cf-hub .cf-file .btn')].find((b) => /^Current$/.test(b.textContent.trim()))?.click()); await sleep(2500); await esc()
      await act('continue', { scope: '.op-banner, .cf-hub', re: '^(Commit merge|Continue)$', gone: true })
      const miss = absent.length ? ` (not found in the fake data: ${absent.join(', ')})` : ''
      f.length ? say(`R9u-6 ${tg}: ${f.join(' | ')}${miss}`) : (absent.length ? say(`R9u-6 ${tg}: focus kept after ${done.join(', ')}, but${miss}`) : ok(`R9u-6 ${tg}: focus kept after ${done.join(', ')}`))
    })
    // round 9t, part 5, C: on touch every icon-only button is at least 40x40 and is what a finger at its centre reaches
    // (elementFromPoint), in every view, commit details and the merge request page; every menu a view opens fades where it
    // scrolls and never scrolls sideways
    if (doing('touchsweep')) await step('touchsweep', async () => {
      const f = []
      const icons = (where) => page.evaluate((where) => {
        const out = []
        for (const b of document.querySelectorAll('#main button, header button, .sheet button, .overlay button')) {
          if (!b.getClientRects().length || b.closest('.menu, [inert], [hidden]')) continue
          const txt = [...b.childNodes].some((n) => (n.nodeType === 3 && n.textContent.trim()) || (n.nodeType === 1 && n.tagName !== 'svg' && n.getClientRects().length && n.textContent.trim()))
          if (txt || !b.querySelector('svg')) continue
          const r = b.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
          const nm = b.getAttribute('aria-label') || b.title || b.className
          if (r.width < 39.5 || r.height < 39.5) out.push(`${where}: "${nm}" ${Math.round(r.width)}x${Math.round(r.height)}`)
          const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)), hit = document.elementFromPoint(x, y)
          if (hit && !b.contains(hit) && !hit.closest('.toast, .menu') ) out.push(`${where}: "${nm}" is covered by ${(hit.className || hit.tagName).toString().split(' ')[0]}`)
        }
        return out
      }, where)
      const menus = async (where) => {
        const n = await page.evaluate(() => [...document.querySelectorAll('#main [aria-haspopup="menu"], #main [aria-haspopup="true"], #main [aria-label="More"], header [aria-haspopup="menu"], header [aria-haspopup="true"]')].filter((b) => b.getClientRects().length && !b.disabled).length)
        for (let i = 0; i < Math.min(n, 6); i++) {
          await page.evaluate((i) => [...document.querySelectorAll('#main [aria-haspopup="menu"], #main [aria-haspopup="true"], #main [aria-label="More"], header [aria-haspopup="menu"], header [aria-haspopup="true"]')].filter((b) => b.getClientRects().length && !b.disabled)[i]?.click(), i); await sleep(500)
          const m = await page.evaluate(() => [...document.querySelectorAll('.menu')].filter((e) => e.getClientRects().length).map((e) => ({ over: e.scrollHeight > e.clientHeight + 2, fade: e.classList.contains('more-b') || e.classList.contains('more-t'), side: e.scrollWidth > e.clientWidth + 1, first: e.textContent.trim().slice(0, 20) })))
          for (const x of m) { if (x.over && !x.fade) f.push(`${where}: the menu "${x.first}" scrolls with no fade`); if (x.side) f.push(`${where}: the menu "${x.first}" scrolls sideways`) }
          await page.keyboard.press('Escape'); await sleep(250); await esc()
        }
      }
      const views = process.env.SIDE ? ['Graph', 'Commit', 'MR / PR'] : ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']
      for (const tab of views) { await esc(); await clickTab(tab).catch(() => {}); await sleep(1200); f.push(...await icons(tab)); await menus(tab) }
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(800); await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][2]?.click()); await sleep(1500); f.push(...await icons('commit details')); await menus('commit details')
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(900); await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((e) => e.getClientRects().length)?.click()); await sleep(1800); f.push(...await icons('merge request')); await menus('merge request')
      await esc()
      const u = [...new Set(f)]
      u.length ? say(`R9t-P5-C ${tg}: ${u.slice(0, 10).join(' | ')}${u.length > 10 ? ` (+${u.length - 10})` : ''}`) : ok(`R9t-P5-C ${tg}: every icon-only button 40x40 and reachable, every scrolling menu fades`)
    })
    // round 9t, part 5, D: at 1500 with a mouse every visible control, chip, icon and date of every view and pane falls in a kind
    // of the sizes table (docs/ui-rules.md): a button in a bar, pane head, box or dialog 30 px / 13 px, in a list row 24 / 12,
    // a tag chip 18 / 11, icons 12, 14 or 28; a control that fits no kind fails; dates have one pattern (no 12/25/2026)
    if (doing('kinds')) await step('kinds', async () => {
      const f = []
      const scan = (where) => page.evaluate((where) => {
        const out = []
        const vis = (e) => { if (!e.getClientRects().length || e.closest('.menu, [hidden], [inert], .toast')) return false; const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden' }
        const ROW = '.item, .commit-row, .review-row, .pipe-row, .rov-row, .wt-row, .stash-row, .reflog-row, .pj-row, .job-row, .side-item, .branch-row, .ref-row, .mrd-commit, .note, .cf-file, .srv-row, .idp-card, .tm-row, .pp-chip, .mr-people li, tr'
        const SKIP = '[role="tab"], .tab, .rov-tag, .linkish, .link-btn, .ci, .mr-pill *, .mr-pill-x, .rv-repo-head, .pipe-row, .branch-chip, .rov-count, .segmented > button, .ref, .pill, .chip, .rov-chip, .fold-sum, summary, .dv *, .diff *, .graph-canvas *, .md *, .cf-hub *, .rov-pick-hit, .side-fold, .density-btn, .combo *, .pp-box *, .mrd-tabs *, .hunk *, .close-x, .sheet-close, .toast *, .cmp-nav *'
        const seen = {}, touch = matchMedia('(pointer: coarse)').matches || innerWidth <= 820
        for (const b of document.querySelectorAll('#main button, header button, .sheet button, .overlay .dialog button, #toolbar button')) {
          if (!vis(b) || b.matches(SKIP) || b.closest(SKIP)) continue
          const cs = getComputedStyle(b), r = b.getBoundingClientRect(), h = Math.round(r.height), fs = parseFloat(cs.fontSize)
          const row = !!b.closest(ROW), iconOnly = !b.innerText.trim() // words hidden (the language code on a phone) are no words
          const kind = row ? [24, 12] : b.matches('.fold-btn, .side-fold') ? [30, 12] : [30, 13] // a folding group's heading: 30 high, 12 px as every group heading
          // round 9u, item 2: on touch (a coarse pointer or 820 px and less) every control is 40 high; the toolbar's words 12
          if (touch) { kind[0] = 40; if (b.closest('#toolbar')) kind[1] = 12 }
          const okH = touch ? h >= 40 && h <= 44 : h === kind[0] || (row && h <= 24 && iconOnly) || (!row && iconOnly && (h === 30 || h === 24 && !!b.closest('.section-head, .side-head') === false))
          const okF = iconOnly || Math.abs(fs - kind[1]) < 0.5
          if (!okH || !okF) { const k = `${(b.className || 'button').toString().split(' ').slice(0, 2).join('.')} h${h} fs${fs}${row ? ' (row)' : ''}`; (seen[k] ||= []).push(b.getAttribute('aria-label') || b.textContent.trim().slice(0, 18)) }
        }
        for (const [k, v] of Object.entries(seen)) out.push(`${where}: ${k} [${[...new Set(v)].slice(0, 2).join(', ')}]`)
        for (const c of document.querySelectorAll('#main .ref.tag')) if (vis(c)) { const r = c.getBoundingClientRect(), fs = parseFloat(getComputedStyle(c).fontSize); if (Math.round(r.height) !== 18 || fs !== 11) { out.push(`${where}: tag chip ${c.className.split(' ').join('.')} h${Math.round(r.height)} fs${fs}`); break } }
        const bad = new Set()
        for (const i of document.querySelectorAll('#main [data-i] svg, header [data-i] svg, .sheet [data-i] svg, .md-task svg')) { if (!vis(i) || i.closest('.spinner, .graph-canvas')) continue; const w = parseFloat(getComputedStyle(i).width); if (![12, 14, 28].includes(Math.round(w)) && !(w >= 12 && i.closest('.ref, .pill, .tm-chip, .rov-dot'))) bad.add(`${i.parentElement.dataset.i || i.closest('[class]').className.split(' ')[0]} ${w}`) }
        if (bad.size) out.push(`${where}: icons ${[...bad].slice(0, 4).join(', ')}`)
        const txt = document.querySelector('#main')?.innerText || ''
        if (/\b\d{1,2}\/\d{1,2}\/\d{4}\b/.test(txt) || [...document.querySelectorAll('#main [title]')].some((e) => /\b\d{1,2}\/\d{1,2}\/\d{4}\b/.test(e.title))) out.push(`${where}: a date in numbers (12/25/2026), not the panel's one pattern`)
        return out
      }, where)
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) { await esc(); await clickTab(tab).catch(() => {}); await sleep(1200); f.push(...await scan(tab)) }
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(800); await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][2]?.click()); await sleep(1500); f.push(...await scan('commit details'))
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(900); await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((x) => /price, brand and stock/.test(x.textContent))?.click()); await sleep(1800); f.push(...await scan('merge request'))
      await esc()
      const u = [...new Set(f)]
      console.log('KINDS ' + JSON.stringify(u))
      u.length ? say(`R9t-P5-D ${tg}: ${u.slice(0, 12).join(' | ')}${u.length > 12 ? ` (+${u.length - 12})` : ''}`) : ok(`R9t-P5-D ${tg}: every control, chip, icon and date in a kind of the sizes table`)
    })
    // round 9u: one tour of the views, their row menus, the toolbar's dialogs and menus, the palette, Settings' panes, a commit,
    // a commit row's menu, the merge request page and its tabs, a pipeline, the branches, the repository menu and Servers,
    // reached by language-neutral selectors; scan(where) runs at each stop
    const tourAll = async (scan0) => {
      const scan = async (w) => { await rulesStop(w); await scan0(w) }
      const escAll = async () => { for (let i = 0; i < 4 && (await page.$('.overlay, .menu, .sheet')); i++) { await page.keyboard.press('Escape'); await sleep(250) } }
        const clickAll = async (where, sel, n = 12) => {
          const count = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length).length, sel)
          for (let i = 0; i < Math.min(count, n); i++) {
            const did = await page.evaluate((sel, i) => { const b = [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length)[i]; if (!b || b.disabled) return ''; b.click(); return b.getAttribute('aria-label') || b.title || b.textContent.trim().slice(0, 20) }, sel, i)
            if (!did) continue
            await sleep(700)
            if (await page.$('.overlay, .menu')) await scan(`${where} › ${did}`)
            await escAll()
          }
        }
        for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) {
          await escAll(); await clickTab(tab).catch(() => {}); await sleep(1300)
          await scan(tab)
          // its row menus (More) and the toolbar's buttons that open a dialog, a menu or the palette
          await clickAll(`${tab} more`, '#main button.icon-btn:has([data-i="more"]), #main .more-btn', 4)
          if (tab === 'Graph' || tab === 'Settings') await clickAll(`${tab} toolbar`, '#toolbar button:not([data-op="fetch"]):not([data-op="pull"]):not([data-op="push"]):not([data-op="refresh"]):not([data-op="undo"]), header button:not(#sideToggle)', 24)
          if (tab === 'Settings') await clickAll('Settings', '#main .segmented button', 6).then(() => scan('Settings pane'))
        }
        await escAll(); await clickTab('Graph').catch(() => {}); await sleep(800)
        await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][2]?.click()); await sleep(1500); await scan('commit details')
        await escAll(); await page.evaluate(() => { const r = [...document.querySelectorAll('#main .commit-row[data-hash]')][1]; const q = r?.getBoundingClientRect(); q && r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: q.left + 40, clientY: q.top + 6 })) }); await sleep(700); await scan('commit row menu')
        await escAll(); await clickTab('MR / PR').catch(() => {}); await sleep(900); await page.evaluate(() => document.querySelector('#main .review-row')?.click()); await sleep(1800); await scan('merge request')
        for (const sub of [1, 2, 3]) { await page.evaluate((i) => [...document.querySelectorAll('.mr-detail [role=tab], .mrd-tabs button')][i]?.click(), sub); await sleep(900); await scan(`merge request tab ${sub + 1}`) }
        await escAll(); await clickTab('Pipelines').catch(() => {}); await sleep(900); await page.evaluate(() => document.querySelector('#main .pipe-row')?.click()); await sleep(1500); await scan('pipeline')
        await escAll(); await page.evaluate(() => document.getElementById('sideToggle')?.getClientRects().length && document.getElementById('sideToggle').click()); await sleep(500); await scan('branches')
        await escAll(); await page.evaluate(() => document.querySelector('#repoBtn')?.click()); await sleep(700); await scan('repository menu')
        await page.evaluate(() => document.querySelector('.menu [data-i="server"]')?.closest('button, [role=menuitem]')?.click()); await sleep(900); await scan('servers')
        await escAll()
    }
    // round 9v, part 1, points 2, 4 and 5 on the shared tour: one centre line in a row (R9v-2), a text cut only when its
    // row has no room (R9v-4, at 1024 and wider), the fields of one row with one top (R9v-5, at 1024 and wider)
    // round 9v, part 6, B3: the pairwise runs: the whole tour, the rules of docs/ui-rules.md at every stop (through tourAll)
    if (doing('rules')) await step('rules', async () => {
      await tourAll(async () => {})
      ok(`rules ${tg}: the tour ran; each rule that found something failed above`)
    })
    if (doing('align9v')) await step('align9v', async () => {
      const F = { rows: new Map(), cut: new Map(), fields: new Map() }
      const add = (m, where, list) => { for (const x of list) if (!m.has(x)) m.set(x, where) }
      const scan = async (where) => {
        add(F.rows, where, await page.evaluate(r9vRows))
        if (VW >= 1024) { add(F.cut, where, await page.evaluate(r9vCut)); add(F.fields, where, await page.evaluate(r9vFields)) }
      }
      await tourAll(scan)
      const show = (m) => [...m].map(([x, w]) => `${w}: ${x}`)
      const L = process.env.LOCALE || 'en'
      for (const [id, key, what] of [['R9v-2', 'rows', 'one centre line in every row'], ['R9v-4', 'cut', 'no text cut while its row has room'], ['R9v-5', 'fields', 'the fields of one row have one top']]) {
        if (key !== 'rows' && VW < 1024) continue
        const u = show(F[key])
        console.log(`LIST ${id} ${tg} ${L} ${u.length}\n  ` + u.join('\n  '))
        u.length ? say(`${id} ${tg} ${L}: ${u.length}: ${u.slice(0, 10).join(' | ')}${u.length > 10 ? ` (+${u.length - 10})` : ''}`) : ok(`${id} ${tg} ${L}: ${what}`)
      }
    })
    // a probe for the row fixes (env-gated): where each row's first line of words stands and how high its side items are
    // round 9v, part 3, item 3: choosing a tab, a segment or an MR sub-tab moves no neighbour (the bold width is held)
    if (doing('boldw')) await step('boldw', async () => {
      const f = []
      const groups = async (where) => {
        const n = await page.evaluate(() => (window.__bw = [...document.querySelectorAll('nav.tabs, .segmented, .mrd-tabs, .rv-filter')].filter((g) => g.getClientRects().length && g.querySelectorAll(':scope > button, :scope > [role=tab]').length > 1)).length)
        for (let gi = 0; gi < n; gi++) {
          const res = await page.evaluate(async (gi) => {
            const g = window.__bw[gi]; if (!g || !g.isConnected) return null
            const btns = () => [...g.querySelectorAll(':scope > button, :scope > [role=tab]')].filter((b) => b.getClientRects().length)
            const lefts = () => btns().map((b) => [b.textContent.trim().slice(0, 16), b.getBoundingClientRect().left, b.getBoundingClientRect().width])
            const was = btns().findIndex((b) => b.classList.contains('on') || b.classList.contains('active') || b.getAttribute('aria-selected') === 'true')
            const out = []
            const base = lefts()
            for (let i = 0; i < btns().length && i < 8; i++) {
              const b = btns()[i]; if (!b || b.disabled) continue
              // the look of the choice only: the class a chosen one has, not its action (which could redraw the view)
              for (const x of btns()) { x.classList.remove('on', 'active'); x.removeAttribute('aria-selected') }
              b.classList.add(g.matches('nav.tabs') ? 'active' : 'on')
              await new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(k)))
              const now = lefts()
              for (let j = 0; j < now.length; j++) if (j !== i && base[j] && Math.abs(now[j][1] - base[j][1]) > 0.5) out.push(`choosing "${now[i][0]}" moves "${now[j][0]}" by ${(now[j][1] - base[j][1]).toFixed(1)} px`)
            }
            for (const x of btns()) { x.classList.remove('on', 'active') }
            if (was >= 0) btns()[was].classList.add(g.matches('nav.tabs') ? 'active' : 'on')
            return { name: g.className.toString().split(' ')[0] || g.tagName, out }
          }, gi)
          if (res) for (const x of res.out) f.push(`${where}, ${res.name}: ${x}`)
        }
      }
      await tourAll(groups)
      const u = [...new Set(f)]
      console.log('LIST R9v-P3-3', tg, u.length, '\n  ' + u.join('\n  '))
      u.length ? say(`R9v-P3-3 ${tg}: ${u.length} moves: ${u.slice(0, 10).join('; ')}`) : ok(`R9v-P3-3 ${tg}: no neighbour moves when another tab, segment or MR sub-tab is chosen`)
    })
    // round 9v, part 5, item 3 (the counts rule): a count opens exactly what it counted. Repo Overview's merge request
    // counts and the MR tab's own counts: the number pressed equals the rows then shown
    if (doing('counts9v')) await step('counts9v', async () => {
      const f = []
      const rows = () => page.evaluate(() => [...document.querySelectorAll('#main .review-row')].filter((r) => r.getClientRects().length).length)
      await esc(); await clickTab('Repo Overview').catch(() => {}); await until(() => page.$('.rov-row'), 'overview', 15000).catch(() => {}); await sleep(2500)
      const n = await page.evaluate(() => document.querySelectorAll('.rov-mr-i').length)
      for (let i = 0; i < n; i++) {
        await clickTab('Repo Overview').catch(() => {}); await sleep(1500)
        const c = await page.evaluate((i) => { const b = document.querySelectorAll('.rov-mr-i')[i]; if (!b) return null; const v = { n: +b.querySelector('b').textContent, label: b.textContent.trim() }; b.click(); return v }, i)
        if (!c) continue
        await until(() => page.$('#main .review-row'), 'MR list', 12000).catch(() => {}); await sleep(1200)
        const got = await rows()
        if (got !== c.n) f.push(`Repo Overview "${c.label}": pressed ${c.n}, the list shows ${got}`)
      }
      await clickTab('MR / PR').catch(() => {}); await sleep(1500)
      const segs = await page.evaluate(() => [...document.querySelectorAll('.rv-tabs > button, .rv-who > button')].map((b) => b.textContent.trim()))
      for (const label of segs) {
        const v = await page.evaluate((label) => { const b = [...document.querySelectorAll('.rv-tabs > button, .rv-who > button')].find((x) => x.textContent.trim() === label); if (!b) return null; const m = b.textContent.match(/(\d+)\s*$/); b.click(); return m ? +m[1] : null }, label)
        await sleep(1200)
        if (v == null) continue
        const got = await rows()
        if (got !== v) f.push(`MR / PR "${label}": pressed ${v}, the list shows ${got}`)
      }
      console.log('LIST R9v-P5-3', tg, f.length, '\n  ' + f.join('\n  '))
      f.length ? say(`R9v-P5-3 ${tg}: ${f.join('; ')}`) : ok(`R9v-P5-3 ${tg}: every count opens as many rows as it says`)
    })
    if (doing('sz9v')) await step('sz9v', async () => {
      await sleep(1200); await clickTab('Pipelines').catch(() => {}); await sleep(1500)
      await page.evaluate(() => document.querySelector('#main .pipe-row')?.click()); await sleep(2000)
      console.log('SZ', await page.evaluate(() => ['html', 'body', '.wide-body', '.wide-main', '.sheet-host', '.sheet', '.sheet-body', '#main'].map((q) => { const e = document.querySelector(q); if (!e) return q + ':-'; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return `${q}:${Math.round(r.top)}+${Math.round(r.height)} ov=${cs.overflowY} sh=${e.scrollHeight}` }).join(' | ')))
    })
    if (doing('hdr9v')) await step('hdr9v', async () => {
      await sleep(1500)
      const l = await page.evaluate(() => [...document.querySelectorAll('header button, header a[href], header [tabindex="0"]')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => { const r = b.getBoundingClientRect(); return `${(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 18)}@${Math.round(r.left)},${Math.round(r.top)}` }))
      console.log('HDR', tg, l.join(' | '))
    })
    if (doing('probe9v')) await step('probe9v', async () => {
      const probe = (where) => page.evaluate((where, process_sel) => {
        const sels = (process_sel || '.review-row, .pipe-row, .rov-row, .stash-row, .item, .idp, .mrd-comment, .reflog-row, .inline-head, .toast, .repo-btn, .rov-cells, .stash-meta, .mrw-row, .mrd-tabs, .history-bar').split(', ')
        const out = []
        for (const sel of sels) { const row = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && x.getBoundingClientRect().top >= 0 && x.getBoundingClientRect().bottom <= innerHeight); if (!row) continue
          const rr = row.getBoundingClientRect(), cs = getComputedStyle(row)
          const kids = [...row.children].filter((k) => k.getClientRects().length).map((k) => { const r = k.getBoundingClientRect(); const w = document.createTreeWalker(k, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? 1 : 2) }); const n = w.nextNode(); let L = ''; if (n) { const g = document.createRange(); g.selectNodeContents(n); const q = g.getClientRects()[0]; if (q) L = ` line@${(q.top - rr.top).toFixed(1)}+${q.height.toFixed(1)}(c${((q.top + q.bottom) / 2 - rr.top).toFixed(1)})` } const sv = k.matches('svg') ? k : k.querySelector(':scope > svg, :scope > span > svg'); const S = sv ? ` svg@${(sv.getBoundingClientRect().top - rr.top).toFixed(1)}h${sv.getBoundingClientRect().height.toFixed(1)}` : ''; return `${k.tagName}.${(k.className || '').toString().split(' ')[0]} @${(r.top - rr.top).toFixed(1)} h${r.height.toFixed(1)} c${((r.top + r.bottom) / 2 - rr.top).toFixed(1)} as${getComputedStyle(k).alignSelf}${L}${S}` })
          out.push(`${where} ${sel} [${cs.display} ai=${cs.alignItems} pt=${cs.paddingTop} h=${rr.height.toFixed(1)} x${Math.round(rr.left)}-${Math.round(rr.right)}] ` + kids.join(' | ') + ' || X ' + [...row.children].filter((k) => k.getClientRects().length).map((k) => { const r = k.getBoundingClientRect(); return `${k.className || k.tagName}:${Math.round(r.left)}-${Math.round(r.right)} sw${k.scrollWidth} cw${k.clientWidth} fl${getComputedStyle(k).flex}` }).join(' , ')) }
        return out
      }, where, process.env.PROBESEL || '')
      await tourAll(async (where) => { if (/^(commit row menu|Repo Overview|Graph|Commit|MR \/ PR|Pipelines|Stash|Reflog|Settings pane|commit details|merge request)$/.test(where)) for (const l of await probe(where)) console.log('PROBE', l) })
    })
    // round 9v, part 1, point 3: every focusable thing in every menu, dialog and view, focused by the keyboard, shows its
    // frame whole: not cut by what clips it, not covered (a sticky heading), the first and the last item and after the
    // arrows scrolled the list both ways
    if (doing('frames9v')) await step('frames9v', async () => {
      const bad = new Map()
      const judge = async (where) => { const r = await page.evaluate(r9vFrame); if (r && r.faults?.length) for (const f of r.faults) { const k = `"${r.name}" ${f}`; if (!bad.has(k)) bad.set(k, where) } }
      const scan = async (where) => {
        await page.keyboard.press('Shift')
        if (await page.$('.menu')) {
          const n = await page.evaluate(() => { const m = [...document.querySelectorAll('.menu')].filter((x) => x.getClientRects().length).at(-1); const it = [...m.querySelectorAll('button:not([disabled]), [role=menuitem], [role=menuitemradio], [role=option], a[href]')].filter((x) => x.getClientRects().length); it[0]?.focus(); return it.length })
          await judge(where)
          for (let i = 1; i < Math.min(n, 40); i++) { await page.keyboard.press('ArrowDown'); await sleep(40); await judge(`${where} (down ${i})`) }
          for (let i = 1; i < Math.min(n, 40); i++) { await page.keyboard.press('ArrowUp'); await sleep(40); await judge(`${where} (up ${i})`) }
          return
        }
        const inDlg = !!(await page.$('.overlay .dialog, .sheet'))
        await page.evaluate((d) => { const root = d ? [...document.querySelectorAll('.overlay .dialog, .sheet')].at(-1) : document.querySelector('#main'); const f = root && [...root.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select, textarea, [tabindex="0"], summary')].find((x) => x.getClientRects().length); f?.focus() }, inDlg)
        for (let i = 0; i < (inDlg ? 30 : 40); i++) {
          const inside = await page.evaluate((d) => { const a = document.activeElement; return !!a && !!a.closest(d ? '.overlay, .sheet' : '#main') }, inDlg)
          if (!inside) break
          await judge(where); await page.keyboard.press('Tab'); await sleep(30)
        }
      }
      await tourAll(scan)
      const u = [...bad].map(([k, w]) => `${w}: ${k}`)
      const L = process.env.LOCALE || 'en'
      console.log(`LIST R9v-3 ${tg} ${L} ${u.length}\n  ` + u.join('\n  '))
      u.length ? say(`R9v-3 ${tg} ${L}: ${u.length} frames cut or covered: ${u.slice(0, 10).join(' | ')}${u.length > 10 ? ` (+${u.length - 10})` : ''}`) : ok(`R9v-3 ${tg} ${L}: every focus frame whole, in menus (both ways), dialogs and views`)
    })
    // round 9u, part 5, C and D: the kinds check closes the list. Every visible text element of every view, dialog and menu on
    // the tour belongs to one kind of the table in docs/ui-rules.md (Text kinds) and has that kind's size, weight, height and
    // corners; what belongs to no kind fails. A badge (a short text on its own filled or framed shape, not a control) is a pill:
    // 18 px high, 11 px / 500, round ends
    if (doing('textkinds')) await step('textkinds', async () => {
      const f = new Map()
      const scan = async (where) => {
        const got = await page.evaluate(() => {
          const out = []
          const touch = matchMedia('(pointer: coarse)').matches || innerWidth <= 820
          const vis = (e) => { if (!e.getClientRects().length) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05 && r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth }
          // code, diffs, logs, a commit's own text, the graph, Markdown from the server and the AI's words have their own look
          const FREE = '.dv, .diff, .dv-line, pre, code, .mono, .pj-log, .log, .graph-canvas, .md, .note-body, svg, .sr-only, .kbd, kbd, .res-code, .cf-hub, .tm-table code, .hunk, .cmp-file pre, input, textarea, select, .pal-input, .empty svg, .zoom-badge, .spinner'
          const root = [...document.querySelectorAll('.overlay')].at(-1) || document.body
          const els = [...root.querySelectorAll('*'), ...[...document.querySelectorAll('.menu')].flatMap((m) => [...m.querySelectorAll('*')])]
          const seen = new Set()
          for (const e of els) {
            if (seen.has(e)) continue; seen.add(e)
            if (e.closest(FREE) || !vis(e)) continue
            const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
            if (!own) continue
            const cs = getComputedStyle(e), fs = parseFloat(cs.fontSize), fw = parseInt(cs.fontWeight) || 400
            const mono = /mono|consol|courier|menlo/i.test(cs.fontFamily)
            if (mono) continue
            const cls = (e.className || e.tagName).toString().split(' ').filter(Boolean).slice(0, 2).join('.') || e.tagName
            // round 9u, part 5, H: a button, a badge, a chip or a pill never breaks its words onto two lines
            // (and a short status of at most three words standing as an item of a row: "not published", "up to date")
            const pd = e.parentElement && getComputedStyle(e.parentElement).display
            const shortItem = /flex|grid/.test(pd || '') && e.textContent.trim().split(/\s+/).length <= 3 && e.textContent.trim().length <= 24
            if ((shortItem || e.closest('button, .btn, .pill, .chip, .ref, .ci, .rov-tag, .badge, .tag')) && !e.closest('.menu, .review-title, .commit-text, .mrd-title, .sheet-title, .note, .md, .empty, p')) {
              const rs = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).flatMap((n) => { const rg = document.createRange(); rg.selectNodeContents(n); return [...rg.getClientRects()].filter((q) => q.width > 1) })
              const tops = rs.map((q) => q.top)
              if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > fs * 0.8) out.push(`"${e.textContent.trim().slice(0, 24)}" (${cls}) breaks onto two lines`)
            }
            // the kinds of text: 11 px (chips, tags, counts, pills, a menu's group label), 12 px (hints, secondary lines,
            // row buttons, group headings), 13 px (body, buttons, headers, fields), 16 px (a text field on touch),
            // 15 px for the one title of a sheet or dialog; weights 400 / 500 / 600
            const KIND = { 11: [400, 500, 600], 12: [400, 500, 600], 13: [400, 500, 600], 16: [600] }
            const k = Math.round(fs * 2) / 2
            if (!KIND[k] || !KIND[k].includes(fw)) { out.push(`text ${cls} ${fs}px/${fw}: no kind`); continue }
            if (k === 16 && !e.closest('.mrd-title, .sheet-title, .cd-title, h1, h2')) { out.push(`text ${cls} 16px: only a detail page's title`); continue }
            // 11 px: chips, tags, counts, pills, a menu's group label, a time or an age at a row's end
            if (k === 11 && !e.closest('.pill, .chip, .ref, .tab, .tab-count, .count, .badge, .menu .label, .ci, .rov-tag, time, .br-age, .pc-time, .stash-when, .meta-right, .rv-when, .c-when, .date, .when, .rv-appr, .mrd-state, .host-badge, .tag, .tb-count, .tb-arrow, .lang-code, .rov-group-n, .rv-n, .mrd-avatar, .avatar, .rk') && !(fw === 600 && e.closest('.graph-head, .col-head, .pc-head, thead, .th, [role=columnheader], [class^=col-], [class*=" col-"]'))) { out.push(`text ${cls} (in ${(e.parentElement?.className || '').toString().split(' ').slice(0, 2).join('.')}) "${e.textContent.trim().slice(0, 12)}" 11px/${fw}: a hint or a secondary line is 12 px`); continue }
            // a badge: a short text on its own filled or framed shape that is not a control
            if (e.matches('button, a, [role=button], [role=tab], label, summary') || e.closest('button, a, [role=button], [role=tab], summary')) continue
            const bg = cs.backgroundColor, bw = parseFloat(cs.borderTopWidth) || 0
            const filled = bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg) && !/ 0\)$/.test(bg)
            const r = e.getBoundingClientRect()
            if ((filled || bw > 0) && r.height < 26 && r.width < 200 && cs.display.includes('inline') && e.textContent.trim().length <= 24) {
              const h = Math.round(r.height), rad = parseFloat(cs.borderTopLeftRadius) || 0
              if (h !== 18 || fs !== 11 || fw !== 500 || rad < h / 2 - 0.5) out.push(`badge ${cls} "${e.textContent.trim().slice(0, 14)}": ${h}px ${fs}px/${fw} corners ${rad}, not the pill (18 px, 11/500, round)`)
            }
          }
          return out
        })
        for (const s of got) if (!f.has(s)) f.set(s, where)
      }
      await tourAll(scan)
      await esc()
      // the MR page's sub-tabs are as high as the main tabs
      await clickTab('MR / PR').catch(() => {}); await sleep(900)
      await page.evaluate(() => document.querySelector('#main .review-row')?.click()); await sleep(1800)
      const hh = await page.evaluate(() => { const a = [...document.querySelectorAll('#tabs .tab')].find((t) => t.getClientRects().length), b = document.querySelector('.mrd-tabs .mrd-tab'); return a && b ? [Math.round(a.getBoundingClientRect().height), Math.round(b.getBoundingClientRect().height)] : null })
      if (hh && hh[0] !== hh[1]) f.set(`the MR page's tabs are ${hh[1]} px high, the main tabs ${hh[0]}`, 'merge request')
      await esc()
      const u = [...f].map(([s, w]) => `${w}: ${s}`)
      console.log('TEXTKINDS ' + JSON.stringify(u))
      u.length ? say(`R9u-P5-D ${tg}: ${u.slice(0, 16).join(' | ')}${u.length > 16 ? ` (+${u.length - 16})` : ''}`) : ok(`R9u-P5-D ${tg}: every text element on the tour is of one kind of the table, every badge the pill`)
    })
    // round 9u, part 5, G: the repository menu leaves out a heading with the same name as its only item
    if (doing('repomenu')) await step('repomenu', async () => {
      await esc(); await page.click('#repoBtn').catch(() => {}); await sleep(900)
      const r = await page.evaluate(() => {
        const m = [...document.querySelectorAll('.menu')].at(-1); if (!m) return null
        const kids = [...m.children].filter((e) => e.getClientRects().length)
        const bad = [], heads = []
        kids.forEach((e, i) => {
          if (!e.matches('.label')) return
          heads.push(e.textContent.trim())
          const items = []; for (let j = i + 1; j < kids.length && !kids[j].matches('.label, hr'); j++) items.push(kids[j])
          const name = (b) => (b.querySelector('.grow, .mi-label, span:not(.dim):not([data-i])')?.textContent || b.textContent).trim()
          if (items.length === 1 && name(items[0]) === e.textContent.trim()) bad.push(e.textContent.trim())
        })
        return { bad, heads }
      })
      await esc()
      if (!r) return say(`R9u-P5-G ${tg}: the repository menu did not open`)
      r.bad.length ? say(`R9u-P5-G ${tg}: a heading over its only item of the same name: ${r.bad.join(', ')}`) : ok(`R9u-P5-G ${tg}: no heading repeats its only item (headings: ${r.heads.join(', ')})`)
    })
    // round 9u, part 5, F: one number of changed files everywhere (Repo Overview, the tab's count, the Commit heading, the
    // side panel's), and it is git status --porcelain -uall's
    if (doing('counts')) await step('counts', async () => {
      const want = execFileSync('git', ['-C', repo, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).split('\n').filter(Boolean).length
      const got = {}
      await esc(); await clickTab('Repo Overview').catch(() => {}); await until(() => page.$$eval('.rov-row', (r) => r.length >= 3), 'overview', 20000).catch(() => {}); await sleep(1500)
      got['Repo Overview'] = await page.evaluate((name) => { const r = [...document.querySelectorAll('.rov-row')].find((x) => x.querySelector('.rov-title')?.textContent.includes(name)); const t = r?.querySelector('.rov-changes')?.textContent || ''; const m = t.replace(/[,.\s]/g, '').match(/\d+/); return m ? +m[0] : null }, path.basename(repo))
      got['the tab count'] = await page.evaluate(() => { const t = document.querySelector('#tabs .tab[data-tab="changes"]'); const c = t?.querySelector('.count, .tab-count, .badge')?.textContent || ''; return /\+/.test(c) ? c : c ? +c.replace(/\D/g, '') : null })
      await clickTab('Commit').catch(() => {}); await sleep(1500)
      // the Commit tab's headings: Conflicts, Staged and Changes, each with its count (a file staged and changed again is in both)
      got['the Commit headings'] = await page.evaluate(() => { const cs = [...document.querySelectorAll('#main .fold-head .count, #main .section-head .count, #main .fold-btn .count')].filter((e) => e.getClientRects().length); return cs.length ? cs.reduce((s, e) => s + (+e.textContent.replace(/\D/g, '') || 0), 0) : null })
      const f = []
      for (const [k, v] of Object.entries(got)) {
        if (v == null) { f.push(`${k}: no count found`); continue }
        if (typeof v === 'string') { if (want <= 99) f.push(`${k} says ${v}, git says ${want}`); continue } // "99+" stands for more than 99
        if (v !== want) f.push(`${k} says ${v}, git status -uall says ${want}`)
      }
      console.log('COUNTS ' + JSON.stringify({ want, got }))
      f.length ? say(`R9u-P5-F ${tg}: ${f.join(' | ')}`) : ok(`R9u-P5-F ${tg}: ${want} changed files in every place (${Object.keys(got).join(', ')})`)
    })
    // round 9u, part 5, B: in a failure state (STATE=signedout, offline, timeout, http, empty; FORGE=gitlab, github,
    // bitbucket), every failure notice of MR / PR, Pipelines, Repo Overview, Settings and the merge request page says what
    // happened in one sentence (and at most one more for what to do), holds no shell command and no "HTTP 401" outside a
    // fold, and offers at least one thing to press
    if (doing('failnotes')) await step('failnotes', async () => {
      const f = [], seen = []
      const scan = (where) => page.evaluate((where, st) => {
        const out = []
        const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
        const must = /^(signedout|offline)$/.test(st) && /^(MR \/ PR|Pipelines|Repo Overview)$/.test(where)
        const notes = [...document.querySelectorAll('#main .banner[role=alert], #main .setup-card, #main .rov-mr-err, #main .rv-error, #main .empty, #main .srv-problems, .sheet .banner[role=alert], .sheet .empty')].filter(vis).filter((n) => !n.parentElement.closest('.banner[role=alert], .setup-card, .srv-problems'))
        for (const n of notes) {
          const q = n.getBoundingClientRect(); if (q.right > innerWidth + 1 || q.left < -1) { out.push(`${where}: a notice stands off the screen (at ${Math.round(q.left)} px)`); continue }
          // the words a person reads: without folds, buttons and links
          const copy = n.cloneNode(true); for (const x of copy.querySelectorAll('details, button, a, .sr-only, [hidden], svg')) x.remove()
          const said = copy.textContent.replace(/\s+/g, ' ').trim()
          const isFailure = n.matches('[role=alert], .setup-card, .rov-mr-err, .rv-error, .srv-problems') || /\b(could not|cannot|can't|refused|failed|not signed in|did not answer)\b/i.test(said)
          if (!isFailure || !said) continue
          const sentences = said.split(/(?<=[.!?。])\s+/).filter((s) => /\p{L}{2}/u.test(s))
          if (sentences.length > 2) out.push(`${where}: ${sentences.length} sentences: "${said.slice(0, 80)}…"`)
          if (/\bgit (config|credential)\b|--global|\$ |\brun: /i.test(said)) out.push(`${where}: a shell command in the notice: "${said.slice(0, 80)}"`)
          if (/HTTP \d{3}: \d{3}|\(HTTP \d{3}[^)]*\)/.test(said) && n.matches('.setup-card')) out.push(`${where}: the server's answer in the sentence: "${said.slice(0, 80)}"`)
          const acts = [...n.querySelectorAll('button:not(:disabled), a[href]')].filter(vis).length + (n.nextElementSibling && vis(n.nextElementSibling) && n.nextElementSibling.matches('button:not(:disabled)') ? 1 : 0)
          if (!acts) out.push(`${where}: nothing to press beside "${said.slice(0, 60)}"`)
        }
        if (must && !notes.some((n) => { const q = n.getBoundingClientRect(); return q.right <= innerWidth + 1 && q.left >= -1 })) out.push(`${where}: ${st}, yet no notice on the screen says so`)
        return out
      }, where, process.env.STATE || '')
      for (const tab of ['MR / PR', 'Pipelines', 'Repo Overview', 'Settings']) { await esc(); await clickTab(tab).catch(() => {}); await sleep(tab === 'Repo Overview' ? 5000 : 3000); seen.push(tab); f.push(...await scan(tab)) }
      // the merge request page, where one is listed
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(1500)
      if (await page.evaluate(() => { const r = document.querySelector('#main .review-row'); r?.click(); return !!r })) { await sleep(2500); seen.push('merge request'); f.push(...await scan('merge request')) }
      await esc()
      const u = [...new Set(f)]
      const tag2 = `${process.env.FORGE || 'gitlab'} ${process.env.STATE || 'normal'}`
      u.length ? say(`R9u-P5-B ${tg} ${tag2}: ${u.join(' | ')}`) : ok(`R9u-P5-B ${tg} ${tag2}: every failure in ${seen.join(', ')} says what happened in one sentence and offers something to press`)
    })
    // round 9u: pictures of every view, menu and dialog round 9u changed (PICS=1 runs, to look at)
    if (doing('pics9u')) await step('pics9u', async () => {
      const k = `${tg.replace(/\W+/g, '-')}`
      const snap = async (n) => { await sleep(700); await page.screenshot({ path: path.join(OUT, `p9u-${k}-${n}.png`) }) }
      await esc(); await clickTab('Repo Overview').catch(() => {}); await sleep(4000); await snap('overview')
      if (process.env.TAPDBG) console.log('TAPDBG', await page.evaluate(() => { const b = document.querySelector('.rov-fetch'); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + 3); const pr = e?.getBoundingClientRect(); return JSON.stringify({ b: [r.top, r.height], hit: e?.tagName + '.' + e?.className, hr: pr && [pr.top, pr.height], txt: (e?.textContent || '').slice(0, 40), pe: e && getComputedStyle(e).pointerEvents }) }))
      if (process.env.MENUDBG) console.log('ROVDBG', await page.evaluate(() => { const e = document.querySelector('.rov-mr-out'); if (!e) return 'none'; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); const p = e.parentElement; return JSON.stringify({ r: [r.top, r.height, r.left, r.width], vis: cs.visibility, op: cs.opacity, disp: cs.display, parent: p.className, pr: [p.getBoundingClientRect().height, getComputedStyle(p).overflow, getComputedStyle(p).height], html: e.outerHTML.slice(0, 300) }) }))
      await page.click('#repoBtn').catch(() => {}); await snap('repomenu'); await esc()
      await clickTab('Graph').catch(() => {}); await sleep(900)
      await page.evaluate(() => { const r = document.querySelector('#main .commit-row[data-hash]'); const q = r?.getBoundingClientRect(); q && r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: q.left + 40, clientY: q.top + 6 })) }); await snap('rowmenu')
      if (process.env.MENUDBG) console.log('MENUDBG', await page.evaluate(() => { const m = [...document.querySelectorAll('.menu')].at(-1); const r = m.getBoundingClientRect(); const cs = getComputedStyle(m); const e = document.elementFromPoint(150, innerHeight - 10); return JSON.stringify({ r: [r.top, r.bottom, r.left, r.right], ih: innerHeight, mask: cs.maskImage, wmask: cs.webkitMaskImage, op: cs.opacity, bg: cs.backgroundColor, cls: m.className, at: (e?.className || e?.tagName || '').toString().slice(0, 40), inMenu: m.contains(e), anc: (() => { const o = []; for (let x = m.parentElement; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.opacity !== '1' || (s.maskImage && s.maskImage !== 'none')) o.push(x.tagName + '.' + x.className + ':' + s.opacity + ':' + s.maskImage) } return o })(), after: getComputedStyle(m, '::after').background.slice(0, 120) }) }))
      if (process.env.MENUDBG) { await page.evaluate(() => { const m = [...document.querySelectorAll('.menu')].at(-1); m.scrollTop = m.scrollHeight }); await snap('rowmenu-end'); console.log('MENUITEMS', await page.evaluate(() => [...[...document.querySelectorAll('.menu')].at(-1).children].slice(-6).map((e) => e.tagName + '.' + e.className + ':' + e.textContent.trim().slice(0, 40) + '@' + Math.round(e.getBoundingClientRect().top)).join(' | '))) }
      await esc()
      await page.evaluate(() => window.__toast?.("fatal: Unable to create '/w/.git/index.lock': File exists.\n\nAnother git process seems to be running in this repository, e.g.\nan editor opened by 'git commit'. Please make sure all processes\nare terminated then try again.", 'error', 60000)); await snap('toast-lock')
      await page.evaluate(() => window.__toast?.('error: ' + 'something nobody knows, said by Git at length over many lines. '.repeat(8), 'error', 60000)); await snap('toast-long'); await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()))
      await clickTab('MR / PR').catch(() => {}); await sleep(1500); await snap('mrlist')
      await page.evaluate(() => document.querySelector('#main .review-row')?.click()); await sleep(2500); await snap('mrpage'); await esc()
      await clickTab('Pipelines').catch(() => {}); await sleep(2000); await snap('pipelines')
      await clickTab('Settings').catch(() => {}); await sleep(1500); await snap('settings')
      await clickTab('Graph').catch(() => {}); await sleep(900)
      await page.evaluate(() => { const r = [...document.querySelectorAll('#main .commit-row')].find((x) => /fix\/cart-rounding/.test(x.textContent)) || document.querySelector('#main .commit-row'); const b = r?.getBoundingClientRect(); b && r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: b.left + 60, clientY: b.top + 6 })) }); await sleep(600)
      await page.evaluate(() => [...document.querySelectorAll('.menu .mr-item')].find((x) => x.getClientRects().length)?.click()); await sleep(600)
      if (!(await page.$('.overlay .mr-dialog'))) await page.evaluate(() => { const ms = [...document.querySelectorAll('.menu')].filter((m) => m.getClientRects().length); [...(ms.at(-1)?.querySelectorAll('.mr-item, button') || [])].find((x) => x.getClientRects().length)?.click() })
      await sleep(2000); await snap('newmr'); await esc(); await esc()
      if (process.env.FORGE === 'bitbucket') { await clickTab('MR / PR').catch(() => {}); await sleep(2500); await page.evaluate(() => [...document.querySelectorAll('.setup-card .btn.primary')].find((b) => b.getClientRects().length)?.click()); await sleep(1200); await snap('replace-login'); await esc() }
      ok(`pics9u ${tg}`)
    })
    // round 9u, part 2, item 1: no English left in another language. Every visible text, title, aria-label,
    // aria-description, placeholder and alt, in every view, sheet, menu and dialog reached here (disabled controls
    // included), is held against the English texts this language translates. Allowed: what the language keeps in
    // English (tools/terms.json english_ok and the Git nouns it keeps), repository and server data.
    if (doing('english')) await step('english', async () => {
      const L = process.env.LOCALE || 'en'
      if (L === 'en') return ok(`R9u-P2 ${tg}: English is the panel's own language`)
      const loc = JSON.parse(readFileSync(path.join(PLUGIN, 'panel', 'locales', `${L}.json`), 'utf8'))
      const terms = JSON.parse(readFileSync(path.join(PLUGIN, 'tools', 'terms.json'), 'utf8'))[L] || {}
      const keep = new Set([...(terms.english_ok || []), ...(terms.terms || []).filter((x) => x.use === x.en || (x.avoid || []).length === 0).map((x) => x.en)].map((s) => s.toLowerCase()))
      // the English texts this language says otherwise: a value that differs from its key
      const pats = Object.entries(loc).filter(([k, v]) => v && v !== k && /[A-Za-z]{4}/.test(k.replace(/\{[^}]+\}/g, '')) && !keep.has(k.toLowerCase()) && !/^[A-Z0-9_.-]+$/.test(k)).map(([k]) => k)
      const mine = Object.values(loc).filter((v) => v && /\{/.test(v))
      const mineAll = Object.values(loc).filter(Boolean).map((v) => v.replace(/\s+/g, ' ').trim())
      const f = new Map()
      const scan = async (where) => {
        const got = await page.evaluate(rEnglish, pats, mine, mineAll)
        for (const s of got) if (!f.has(s)) f.set(s, where)
      }
      await tourAll(scan)
      await esc()
      const u = [...f].map(([s, w]) => `${w}: ${s}`)
      console.log('ENGLISH ' + JSON.stringify(u))
      u.length ? say(`R9u-P2 ${tg} ${L}: English left: ${u.slice(0, 14).join(' | ')}${u.length > 14 ? ` (+${u.length - 14})` : ''}`) : ok(`R9u-P2 ${tg} ${L}: no English text, title or name left in what was reached`)
    })
    // round 9u, part 5, A: a floating box (menu, list, toast, dialog, popover, palette) is opaque: no mask-image on it or
    // its ancestors, and with a bright marker drawn under it no pixel inside it changes. A box that scrolls shows a fade
    // (an overlay that takes no clicks) at the edge where more follows, gone at the end
    if (doing('floatfade')) await step('floatfade', async () => {
      const f = []
      const FLOAT = '.menu, .ref-more-pop, .toast, .overlay .dialog, .palette, .combo-list, .pal-list'
      const masks = () => page.evaluate((FLOAT) => [...document.querySelectorAll(FLOAT)].filter((e) => e.getClientRects().length).flatMap((e) => { const out = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); const m = cs.maskImage || cs.webkitMaskImage; if (m && m !== 'none') out.push(`${(e.className || '').toString().split(' ')[0]}: mask-image on ${(x.className || x.tagName).toString().split(' ').slice(0, 2).join('.')}`) } return out }), FLOAT)
      // the marker test: the same picture of the box with and without a magenta block under it
      const marker = async (sel, where) => {
        const q = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.getClientRects().length).at(-1); if (!e) return null; const r = e.getBoundingClientRect(); const k = Math.ceil(Math.max(2, parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0)) + 1; return { x: Math.max(0, Math.floor(r.left) + k), y: Math.max(0, Math.floor(r.top) + k), width: Math.floor(Math.min(r.width, innerWidth - r.left)) - 2 * k, height: Math.floor(Math.min(r.height, innerHeight - r.top)) - 2 * k, z: String(Math.min(...[...document.querySelectorAll('.menu, .ref-more-pop, .toast, .overlay, .palette, .combo-list')].filter((x) => x.getClientRects().length).map((x) => parseInt(getComputedStyle(x).zIndex) || 1))), menus: document.querySelectorAll('.menu').length } }, sel) // under every open box (a submenu may be open too)
        if (!q || q.width < 8 || q.height < 8) return f.push(`${where}: no ${sel} to test`)
        // the box must stand still: its animations end first, and a picture after the marker is gone must match the one before;
        // then the box is pictured over a magenta and over a green marker, and no pixel may show either
        let diff = { n: 0, first: null }, lastShots = null
        // a blinking text cursor is no see-through box
        await page.evaluate(() => { if (!document.getElementById('__nocaret')) document.head.append(Object.assign(document.createElement('style'), { id: '__nocaret', textContent: '*{caret-color:transparent!important}' })) })
        for (let attempt = 0; attempt < 3; attempt++) {
          await page.evaluate(() => Promise.race([Promise.all(document.getAnimations().map((x) => x.finished.catch(() => {}))), new Promise((k) => setTimeout(k, 1500))]))
          await sleep(200)
          const a = await page.screenshot({ clip: { x: q.x, y: q.y, width: q.width, height: q.height }, encoding: 'base64' })
          await page.evaluate((q) => { const m = document.createElement('div'); m.id = '__marker'; Object.assign(m.style, { position: 'fixed', left: q.x + 'px', top: q.y + 'px', width: q.width + 'px', height: q.height + 'px', background: '#ff00ff', zIndex: String(Math.max(0, (parseInt(q.z) || 1) - 1)), pointerEvents: 'none' }); document.body.append(m) }, q)
          await sleep(150)
          const b = await page.screenshot({ clip: { x: q.x, y: q.y, width: q.width, height: q.height }, encoding: 'base64' })
          // the marker in a second colour: what reacts to a new element is the same in both pictures, only see-through differs
          await page.evaluate(() => { const m = document.getElementById('__marker'); if (m) m.style.background = '#00ff00' }); await sleep(150)
          const b2 = await page.screenshot({ clip: { x: q.x, y: q.y, width: q.width, height: q.height }, encoding: 'base64' })
          lastShots = { a, b, b2, page: await page.screenshot({ encoding: 'base64' }) }
          await page.evaluate(() => document.getElementById('__marker')?.remove())
          const cmp = (a, b) => page.evaluate(async (a, b) => {
            const load = (s) => new Promise((k) => { const i = new Image(); i.onload = () => k(i); i.src = 'data:image/png;base64,' + s })
            const [ia, ib] = await Promise.all([load(a), load(b)])
            const px = (i) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data }
            const da = px(ia), db = px(ib); let n = 0, first = null
            for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 12) { n++; if (!first) first = [(i / 4) % ia.width, Math.floor(i / 4 / ia.width)] }
            return { n, first }
          }, a, b)
          const c = await page.screenshot({ clip: { x: q.x, y: q.y, width: q.width, height: q.height }, encoding: 'base64' })
          const still = (await cmp(a, c)).n === 0
          // see-through: a pixel that turns toward magenta over the magenta marker and toward green over the green one
          // (the CI renderer tints text a little with what is under its layer; that moves no pixel both ways)
          diff = await page.evaluate(async (a, b, b2) => {
            const load = (s) => new Promise((k) => { const i = new Image(); i.onload = () => k(i); i.src = 'data:image/png;base64,' + s })
            const im = await Promise.all([load(a), load(b), load(b2)])
            const px = (i) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data }
            const [da, dm, dg] = im.map(px); let n = 0, first = null
            for (let i = 0; i < da.length; i += 4) {
              const toM = dm[i] - da[i] > 6 && dm[i + 2] - da[i + 2] > 6 && dm[i + 1] - da[i + 1] < 3
              const toG = dg[i + 1] - da[i + 1] > 6 && dg[i] - da[i] < 3 && dg[i + 2] - da[i + 2] < 3
              if (toM && toG) { n++; if (!first) first = [(i / 4) % im[0].width, Math.floor(i / 4 / im[0].width)] }
            }
            return { n, first }
          }, a, b, b2)
          if (still || attempt === 2) { if (!still && diff.n) diff.first = `${diff.first}, the box never stood still`; break }
        }
        if (diff.n && lastShots) for (const [k, v] of Object.entries(lastShots)) writeFileSync(path.join(OUT, `marker-${where.replace(/\W+/g, '-')}-${k}.png`), Buffer.from(v, 'base64'))
        if (diff.n && Array.isArray(diff.first)) console.log('MARKERDBG', where, q.menus, q.z, JSON.stringify(await page.evaluate((x, y) => { const out = []; for (let e = document.elementFromPoint(x, y); e && e !== document.documentElement; e = e.parentElement) { const cs = getComputedStyle(e); out.push(`${e.tagName}.${(e.className || '').toString().slice(0, 40)} bg=${cs.backgroundColor} op=${cs.opacity} z=${cs.zIndex} pos=${cs.position} filt=${cs.backdropFilter || ''}`) } return out.slice(0, 8) }, q.x + diff.first[0], q.y + diff.first[1])))
        if (diff.n) f.push(`${where}: ${diff.n} pixels inside the box change with a marker under it (first at ${diff.first})`)
      }
      // the commit row menu (HEAD), taller than a phone's screen
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(900)
      await page.evaluate(() => { const r = document.querySelector('#main .commit-row[data-hash]'); const q = r?.getBoundingClientRect(); q && r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: q.left + 40, clientY: q.top + 6 })) }); await sleep(800)
      f.push(...await masks())
      const st = await page.evaluate(() => { const m = [...document.querySelectorAll('.menu')].at(-1); if (!m) return null; const sc = m.scrollHeight > m.clientHeight + 2; const a = getComputedStyle(m, '::after'); return { sc, fade: m.classList.contains('more-b') && a.content !== 'none' && a.pointerEvents === 'none' } })
      if (!st) f.push('no commit row menu')
      else {
        if (st.sc && !st.fade) f.push('the row menu scrolls but shows no fade (or the fade catches clicks)')
        await marker('.menu', 'row menu')
        if (st.sc) { await page.evaluate(() => { const m = [...document.querySelectorAll('.menu')].at(-1); m.scrollTop = m.scrollHeight }); await sleep(300); if (await page.evaluate(() => { const m = [...document.querySelectorAll('.menu')].at(-1); return m.classList.contains('more-b') || getComputedStyle(m, '::after').content !== 'none' })) f.push('the fade stays at the end of the scroll'); await marker('.menu', 'row menu at its end') }
      }
      await esc()
      // a long error toast (Git's words) and the palette
      await page.evaluate(() => window.__toast?.('error: ' + 'a long line of what Git said. '.repeat(30), 'error'))
      await sleep(400)
      if (await page.$('.toast')) { f.push(...await masks()); const tf = await page.evaluate(() => { const b = document.querySelector('.toast .toast-body'); return b ? { sc: b.scrollHeight > b.clientHeight + 2, fade: b.classList.contains('more-b') } : null }); if (tf?.sc && !tf.fade) f.push('a toast that scrolls shows no fade'); await marker('.toast', 'toast') }
      await page.evaluate(() => document.querySelector('.toast')?.remove())
      await page.evaluate(() => document.querySelector('.tb-cmds, .tb-cmds-alt')?.click()); await sleep(600)
      if (await page.$('.palette')) { f.push(...await masks()); await marker('.palette', 'palette') }
      await esc()
      // the sweep: no mask on any floating box in the style sheet
      const css = readFileSync(path.join(PLUGIN, 'panel', 'style.css'), 'utf8')
      for (const m of css.matchAll(/([^{}]+)\{[^}]*\bmask-image:\s*(?!none)[^;}]+/g)) if (/\.(menu|toast|dialog|palette|pal-list|combo-list|ref-more-pop|popover|pop\b)/.test(m[1])) f.push(`style.css: mask-image on ${m[1].trim().slice(0, 60)}`)
      const u = [...new Set(f)]
      u.length ? say(`R9u-P5-A ${tg}: ${u.join(' | ')}`) : ok(`R9u-P5-A ${tg}: floating boxes are opaque (marker test), no mask on any; a scrolling menu and toast show a fade that takes no clicks and ends with the scroll`)
    })
    // round 9t, item 5: the first box under the tabs starts at one place in every tab, with no hairline above it of its own
    if (doing('tabstart')) await step('tabstart', async () => {
      const rows = []
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) {
        await esc(); await clickTab(tab).catch(() => {}); await sleep(1000)
        if (process.env.SHOT && /MR|Pipe/.test(tab)) { await page.screenshot({ path: path.join(OUT, `tabstart-${tab.replace(/\W+/g, '')}-${tg.replace(/\W+/g, '-')}.png`) }); console.log('CARDHTML', tab, await page.evaluate(() => document.querySelector('#main .view > .card')?.outerHTML.replace(/<svg.*?<\/svg>/g, '').slice(0, 1500))) }
        rows.push(await page.evaluate((tab) => {
          const tabs = document.querySelector('#tabs, .tabs'); const tb = tabs ? tabs.getBoundingClientRect().bottom : 0
          const main = document.querySelector('#main'); const m = main.getBoundingClientRect()
          // the first painted box in the left column of the view: the first element below the tabs with a border, background or text
          const els = [...main.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.left > m.left + m.width / 2 || r.bottom <= tb) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && ((parseFloat(cs.borderTopWidth) && !/rgba\(.*, 0\)$/.test(cs.borderTopColor) && r.height > 12) || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) })
          const first = els.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0]
          // a hairline: a box 0-2 px high, or a border-top / box-shadow line, between the tabs and the first box
          const ft = first ? first.getBoundingClientRect().top : 1e9
          // a line of its own: a painted box that ends above the first box (an empty bar with a border or a shadow line)
          const hair = [...main.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); if (!r.width || r.top < tb - 0.5 || r.bottom > ft + 0.5 || r.width < m.width / 3) return false; if (e.contains(first)) return false; const cs = getComputedStyle(e); return parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0 || (cs.boxShadow !== 'none' && !e.textContent.trim()) || (r.height <= 2 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') })
          const kids = [...(document.querySelector('#main > .view') || main).children].map((e) => (e.className || e.tagName).toString().split(' ')[0] + (e.getClientRects().length ? '' : '(hidden)')).join(','); return { kids, tab, gap: first ? Math.round(first.getBoundingClientRect().top - tb) : null, what: first ? (first.className || first.tagName).toString().split(' ')[0] : '', hair: hair.map((e) => (e.className || e.tagName).toString().split(' ')[0]).slice(0, 3), hairHtml: hair[0]?.outerHTML.slice(0, 300), chain: (() => { const o = []; for (let e = first; e && e !== main; e = e.parentElement) { const cs = getComputedStyle(e); o.push((e.className || e.tagName).toString().split(' ')[0] + ':' + cs.paddingTop + '/' + cs.marginTop) } return o.join(' < ') })() }
        }, tab))
      }
      const f = []
      const ref = rows.find((r) => r.tab === 'Pipelines')
      // MR / PR and Pipelines start alike in every state; with no problem to show every tab's first box is 8 px under the tabs
      for (const r of rows) {
        if (r.hair.length) f.push(`${r.tab}: a line above the first box (${r.hair.join(', ')})`)
        if (r.tab === 'MR / PR' && ref && Math.abs(r.gap - ref.gap) > 1) f.push(`MR / PR: the first box (${r.what}) starts ${r.gap} px under the tabs, Pipelines ${ref.gap}`)
        if ((!process.env.STATE || r.what === 'banner') && r.gap != null && Math.abs(r.gap - 8) > 1) f.push(`${r.tab}: the first box (${r.what}) starts ${r.gap} px under the tabs, not 8`)
      }
      console.log('TABSTART', JSON.stringify(rows))
      f.length ? say(`R9t-5 ${tg}: ${f.join(' | ')}`) : ok(`R9t-5 ${tg}: every tab's first box starts ${ref?.gap} px under the tabs, no line above it`)
    })
    if (doing('hscroll')) await step('hscroll', async () => {
      const f = []
      const scan = (where) => page.evaluate((where) => {
        const OK = '#tabs, .tabs, .tab-row, .rov-counts, pre, code, .dv, .diff, .diff-pane .dv-body, .pipe-log, .pl, .graph-canvas, .hunk, .blame, .file-history .dv, .md table, .table-wrap, .history-bar .segmented'
        const out = []
        const se = document.scrollingElement
        if (se.scrollWidth > innerWidth + 1) out.push(`${where}: the page is ${se.scrollWidth - innerWidth} px wider than the window`)
        for (const e of document.querySelectorAll('#main *, .sheet *, .overlay *, header *, #main, .sheet, .overlay .dialog')) {
          if (!e.getClientRects().length || e.closest(OK)) continue
          const cs = getComputedStyle(e)
          if (!/(auto|scroll)/.test(cs.overflowX) && !(cs.overflowX === 'visible' && e === document.querySelector('#main'))) continue
          const over = e.scrollWidth - e.clientWidth
          if (over > 1) out.push(`${where}: ${(e.className || e.tagName).toString().split(' ')[0]} scrolls sideways by ${over} px${[...e.querySelectorAll('*')].filter((c) => c.getBoundingClientRect().right > e.getBoundingClientRect().right + 1).slice(0, 1).map((c) => ' (' + (c.className || c.tagName).toString().split(' ')[0] + ')').join('')}`)
        }
        return out
      }, where)
      const views = process.env.SIDE ? ['Graph', 'Commit', 'Settings', 'MR / PR'] : ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']
      for (const tab of views) { await esc(); await clickTab(tab).catch(() => {}); await sleep(900); f.push(...await scan(tab)) }
      // what a row opens, and a dialog
      await esc(); await clickTab('MR / PR').catch(() => {}); await sleep(900); await page.evaluate(() => [...document.querySelectorAll('#main .review-row')].find((e) => e.getClientRects().length)?.click()); await sleep(1600); f.push(...await scan('merge request'))
      await esc(); await clickTab('Graph').catch(() => {}); await sleep(800); await page.evaluate(() => [...document.querySelectorAll('#main .commit-row[data-hash]')][2]?.click()); await sleep(1400); f.push(...await scan('commit details'))
      await esc()
      const u = [...new Set(f)]
      u.length ? say(`R9s-14 ${tg}: ${u.slice(0, 6).join(' | ')}${u.length > 6 ? ` (+${u.length - 6})` : ''}`) : ok(`R9s-14 ${tg}: nothing scrolls sideways`)
    })
    // round 9s, item 2: every fold (details/summary) shows a chevron, also where its summary is a flex box (no marker)
    if (doing('folds') && !process.env.SIDE) await step('folds', async () => {
      const f = []
      const look = async (where) => {
        const r = await page.evaluate(() => [...document.querySelectorAll('details > summary')].filter((s) => s.getClientRects().length).map((s) => {
          const cs = getComputedStyle(s), mk = getComputedStyle(s, '::marker'), be = getComputedStyle(s, '::before'), af = getComputedStyle(s, '::after')
          const marker = cs.display === 'list-item' && mk.content !== 'none' && cs.listStyleType !== 'none'
          const pseudo = [be, af].some((p) => p.content && p.content !== 'none' && p.content !== 'normal' && (parseFloat(p.width) > 4 || p.borderRightWidth !== '0px' || /[▸▾›⌄]/.test(p.content)))
          const svg = !!s.querySelector('.fold-chev, [data-i="chevron"], [data-i="chevron-right"], [data-i="chevron-down"]')
          return marker || pseudo || svg ? null : s.textContent.trim().slice(0, 24) || s.className
        }).filter(Boolean))
        for (const x of r) f.push(`${where}: "${x}"`)
      }
      for (const tab of ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']) { await esc(); await clickTab(tab).catch(() => {}); await sleep(900); await look(tab) }
      await esc(); await clickTab('Repo Overview').catch(() => {}); await sleep(800)
      if (await page.evaluate(() => { const b = [...document.querySelectorAll('#main .rov-tag-one, #main .rov-tag')].find((e) => e.getClientRects().length); b?.click(); return !!b })) {
        await until(() => page.$('.tag-many-dialog'), 'Tag dialog', 8000).catch(() => {}); await sleep(800); await look('Tag dialog')
      } else f.push('no Tag button')
      await esc()
      f.length ? say(`R9s-2 ${tg}: a fold without a chevron: ${f.join(' | ')}`) : ok(`R9s-2 ${tg}: every fold has its chevron`)
    })
    // round 9r, item 27: one thing, one look. Buttons: 30 px / 13 px in a bar, a pane header, a box or a dialog; 24 px /
    // 12 px in a list row; 40 px high on touch. And one look each for tag chips, tab counts, text links, hints, segmented
    // switches and icons. LOOKS=1 prints what it measured
    if (doing('looks') && !process.env.SIDE) await step('looks', async () => {
      const f = [], all = []
      const measure = (where) => page.evaluate((where) => {
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight }
        const touch = matchMedia('(pointer: coarse)').matches
        const cs = (e) => getComputedStyle(e)
        const ROW = '.item, .commit-row, .review-row, .pipe-row, .rov-row, .wt-row, .stash-row, .reflog-row, .pj-row, .job-row, .side-item, .branch-row, .ref-row, .mrd-commit, .note, .cf-file'
        const out = []
        for (const b of document.querySelectorAll('.btn')) {
          if (!vis(b) || b.matches('.icon-btn, .crumb, .linkish') || b.closest('.segmented, .menu, .pal-list, .tabs, #tabs')) continue
          const inRow = !!b.closest(ROW)
          const r = b.getBoundingClientRect(), fs = parseFloat(cs(b).fontSize)
          const wantFs = inRow ? 12 : 13, wantH = touch ? 40 : inRow ? 24 : 30
          if (Math.abs(fs - wantFs) > 0.2 || Math.abs(r.height - wantH) > 0.6) out.push(`button "${b.textContent.trim().slice(0, 18)}" ${fs}px/${Math.round(r.height)} (want ${wantFs}/${wantH}${inRow ? ', a row' : ''})`)
        }
        const groups = []
        const group = (name, sel, props) => {
          for (const e of [...document.querySelectorAll(sel)].filter(vis)) groups.push([name, props.map((p) => p === 'height' ? Math.round(e.getBoundingClientRect().height) + 'h' : cs(e)[p].split(',')[0]).join(' '), (e.textContent.trim() || e.className).slice(0, 14)])
        }
        group('tag chip', '.ref.tag, .ref-tag, .chip.tag', ['fontSize', 'height'])
        group('tab count', '#tabs .tab .badge, .mrd-count, .rv-tabs .rv-n, .tb-count', ['fontSize', 'fontWeight', 'fontFamily'])
        group('text link', '.linkish', ['fontWeight'])
        group('hint', '.hint, .field-hint, .dialog-hint, .rov-sel-hint, .tm-fetch-note, .cb-hint', ['fontSize'])
        group('segmented switch', '.segmented', ['height'])
        // round 9s, item 13: every text field is 16 px on touch (a phone zooms the page on a smaller one); with a mouse one height,
        // 30 like the buttons beside it (its frame where it has one)
        for (const fi of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]):not([type=color]), textarea, select')) {
          if (!vis(fi) || fi.closest('.pal-list')) continue
          const fs = parseFloat(cs(fi).fontSize)
          if (touch && Math.abs(fs - 16) > 0.2) out.push(`field "${(fi.getAttribute('aria-label') || fi.placeholder || fi.className).slice(0, 20)}" ${fs}px on touch (want 16)`)
          if (!touch && fi.tagName !== 'TEXTAREA') {
            const box = fi.closest('.rv-search-wrap, .graph-search-wrap, .pp-box, .combo') || fi
            const hh = Math.round(box.getBoundingClientRect().height)
            if (Math.abs(hh - 30) > 0.6 && !fi.closest('.palette, .pal, .overlay .pal-input')) out.push(`field "${(fi.getAttribute('aria-label') || fi.placeholder || fi.className).slice(0, 20)}" ${hh}px high (want 30)`)
          }
        }
        group('dialog field', '.overlay input[type=text], .overlay input:not([type]), .overlay select, .overlay textarea', ['fontSize', 'fontWeight', 'fontFamily'])
        const sizes = new Map()
        for (const s of document.querySelectorAll('[data-i] > svg')) { if (!vis(s)) continue; const w = Math.round(parseFloat(getComputedStyle(s).width)); sizes.set(w, (sizes.get(w) || 0) + 1); if (![12, 14, 28].includes(w)) out.push(`icon ${w}px: ${s.parentElement.dataset.i} in ${(s.parentElement.parentElement.className || s.parentElement.parentElement.tagName).toString().split(' ')[0]}`) }
        return { out, sizes: [...sizes], groups }
      }, where)
      const views = ['Repo Overview', 'Graph', 'Commit', 'MR / PR', 'Pipelines', 'Worktrees', 'Stash', 'Reflog', 'Settings']
      const isz = new Map(), gs = []
      for (const v of views) {
        await esc(); await esc(); await clickTab(v).catch(() => {}); await sleep(1100)
        const r = await measure(v); for (const x of r.out) f.push(`${v}: ${x}`); for (const [k, n] of r.sizes) isz.set(k, (isz.get(k) || 0) + n); gs.push(...r.groups.map((g) => [...g, v]))
      }
      for (const [tab, sel, wait] of [['Graph', '#main .commit-row[data-hash]', '.cd-acts'], ['MR / PR', '#main .review-row', '.mrw'], ['Pipelines', '#main .pipe-row.pr-failed, #main .pipe-row', '.pd-bar']]) {
        await esc(); await esc(); await clickTab(tab).catch(() => {}); await sleep(900)
        await page.evaluate((sel) => [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length)?.click(), sel)
        await until(() => page.$(wait), wait, 8000).catch(() => {}); await sleep(1000)
        const r = await measure(tab + ' opened'); for (const x of r.out) f.push(`${tab} opened: ${x}`); for (const [k, n] of r.sizes) isz.set(k, (isz.get(k) || 0) + n); gs.push(...r.groups.map((g) => [...g, tab + ' opened']))
      }
      // one look per group across every view
      const byG = new Map()
      for (const [g, sig, sample, v] of gs) { const m = byG.get(g) || byG.set(g, new Map()).get(g); if (!m.has(sig)) m.set(sig, `${sample} in ${v}`) }
      for (const [g, m] of byG) if (m.size > 1) f.push(`${g} in ${m.size} looks: ${[...m].map(([k, w]) => `${k} (${w})`).join(' | ')}`)
      const ICONS = [12, 14, 28]
      const odd = [...isz].filter(([k]) => !ICONS.includes(k))
      if (process.env.LOOKS) console.log('LOOKS icons', JSON.stringify([...isz].sort((a, b) => a[0] - b[0])))
      if (odd.length) f.push(`icon sizes outside ${ICONS.join('/')}: ${odd.map(([k, n]) => `${k}px×${n}`).join(', ')}`)
      const u = [...new Set(f)]
      if (process.env.LOOKS) for (const x of u) console.log('LOOKS', x)
      u.length ? say(`R9r-27 ${tg}: ${u.length} faults: ${u.slice(0, 6).join(' | ')}`) : ok(`R9r-27 ${tg}: one look for buttons, chips, counts, links, hints, switches and icons`)
    })
    if (doing('fields') && !process.env.SIDE) await step('fields', async () => {
      await esc()
      const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getClientRects().length && /^(Create MR|New merge request)/.test(x.textContent.trim())); b?.click(); return !!b })
      if (!opened) {
        await page.evaluate(() => [...document.querySelectorAll('#side .item')].find((x) => x.textContent.trim().startsWith('main'))?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 140, clientY: 200 })))
        await sleep(400)
        await page.evaluate(() => { const m = [...document.querySelectorAll('.menu button')].find((b) => /Merge request|merge request|MR/.test(b.textContent)); m?.click() }); await sleep(400)
        await page.evaluate(() => { const ms = [...document.querySelectorAll('.menu')]; const m = [...(ms[ms.length - 1]?.querySelectorAll('button') || [])].find((b) => /→/.test(b.textContent)); m?.click() })
      }
      await until(() => page.$('.mr-dialog'), 'MR dialog', 8000)
      await sleep(1500)
      const F = await page.evaluate(() => {
        const d = document.querySelector('.mr-dialog')
        const frames = [...d.querySelectorAll('input[type=text]:not(.pp-input), input:not([type]), select, textarea, .pp-box')]
        return frames.filter((e) => e.getClientRects().length).map((e) => {
          const cs = getComputedStyle(e), inner = e.matches('.pp-box') ? e.querySelector('input') : e
          return { name: (e.getAttribute('aria-label') || inner?.placeholder || e.className).slice(0, 24), tag: e.tagName, b: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, r: cs.borderTopLeftRadius, fs: getComputedStyle(inner || e).fontSize, h: e.tagName === 'TEXTAREA' ? null : Math.round(e.getBoundingClientRect().height) }
        })
      })
      await esc()
      const diff = []
      for (const k of ['b', 'r', 'fs', 'h']) { const vals = new Map(); for (const f of F) if (f[k] != null) (vals.get(f[k]) || vals.set(f[k], []).get(f[k])).push(f.name); if (vals.size > 1) diff.push(`${k}: ${[...vals].map(([v, n]) => `${v} (${n.join(', ')})`).join(' / ')}`) }
      !F.length ? say(`R9r-5 ${tg}: no fields found in the MR dialog`) : diff.length ? say(`R9r-5 ${tg}: the MR dialog's fields differ: ${diff.join('; ')}`) : ok(`R9r-5 ${tg}: ${F.length} fields, one look`)
    })
    checkFails.push(...bad)
  }
  if (want('pipelines')) {
    await clickTab('Pipelines')
    await until(() => page.$$eval('.pipe-list .pipe-row', (r) => r.length >= 6), 'pipelines tab')
    await sleep(600)
    await shot('pipelines')
    // round 9h, item 5: the title takes the free width; Branch, Stages and Started by take what they need. A title may be
    // cut only when no other column has room to spare, and Stages and Started by are never cut or squeezed
    const P = await page.evaluate(() => {
      const bad = []
      const rows = [...document.querySelectorAll('.pipe-list > .pipe-row')]
      if (!rows.length || getComputedStyle(rows[0]).gridTemplateColumns.split(' ').length < 6) return { bad, skipped: true }
      const natural = (c) => { const s = c.style.width; c.style.width = 'max-content'; const w = c.getBoundingClientRect().width; c.style.width = s; return w }
      const slack = { '.pc-ref': 0, '.pc-stages': 0, '.pc-by': 0 }
      const need = { '.pc-ref': 0, '.pc-stages': 0, '.pc-by': 0 }
      for (const r of rows) for (const sel of Object.keys(need)) { const c = r.querySelector(sel); if (c) need[sel] = Math.max(need[sel], natural(c)) }
      const r0 = rows[0]
      for (const sel of Object.keys(need)) { const c = r0.querySelector(sel); slack[sel] = c.getBoundingClientRect().width - Math.min(need[sel], sel === '.pc-ref' ? 220 : 1e9) }
      for (const r of rows) {
        for (const sel of ['.pc-stages', '.pc-by']) { const c = r.querySelector(sel); if (c && natural(c) > c.getBoundingClientRect().width + 1) bad.push(`#${r.textContent.match(/#(\d+)/)?.[1]} ${sel.slice(4)} squeezed (${Math.round(c.getBoundingClientRect().width)} of ${Math.round(natural(c))} px)`) }
        const ti = r.querySelector('.pc-title')
        if (ti && ti.scrollWidth > ti.clientWidth + 1) { const spare = Object.entries(slack).filter(([, v]) => v > 16).map(([k, v]) => `${k.slice(4)} +${Math.round(v)}`); if (spare.length) bad.push(`#${r.textContent.match(/#(\d+)/)?.[1]} title cut while ${spare.join(', ')} px spare`) }
      }
      return { bad }
    })
    if (P.bad.length) (checkFails.push(`R9h-5 ${VW}x${VH}: ${P.bad.slice(0, 8).join('; ')}`), console.log('CHECK FAIL R9h-5', VW, P.bad.slice(0, 8).join('; ')))
    else console.log(`CHECK ok R9h-5 ${VW}x${VH} the Pipelines table: title takes the free width${P.skipped ? ' (stacked here)' : ''}`)
  }
  if (want('settings')) {
    await page.evaluate(() => { const x = document.querySelector('#tabs .tab:last-child'); x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); x.click() })
    await sleep(1500)
    await shot('settings')
  }
  if (want('repos-overview')) {
    await page.click('.tab-repos, .rov-nav-btn')
    await until(() => page.$$eval('.rov-row', (r) => r.length >= 6), 'repos overview', 40000)
    await until(() => page.$('.rov-row .ci').then(Boolean), 'CI on acme-web', 20000).catch(() => {})
    await sleep(600)
    await shot('repos-overview')
    await page.click('.tab-repos, .rov-nav-btn')
  }
  if (want('features') || want('rebase')) {
    // one picture of each main feature working, in this look (each step on its own: one failing does not stop the rest)
    const step = async (name, fn) => { try { await fn(); await shot('feature-' + name) } catch (e) { console.log('SKIP', name, e.message.split('\n')[0]) } await page.keyboard.press('Escape').catch(() => {}); await sleep(300) }
    const menuOn = async (sel, text) => { const at = await page.evaluate((sel, text) => { const r = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text)).getBoundingClientRect(); return [r.left + 60, r.top + r.height / 2] }, sel, text); await page.mouse.click(at[0], at[1], { button: 'right' }) }
    await clickTab('Graph')
    await until(() => page.$$eval('.commit-row', (r) => r.length > 8), 'graph')
    await step('stage-and-commit', async () => {
      await clickTab('Commit')
      await until(() => page.$$eval('.changes-list .item', (r) => r.length >= 3), 'changes')
      await page.evaluate(() => [...document.querySelectorAll('.changes-list .item')].find((x) => x.textContent.includes('sort.ts'))?.querySelector('button[title^="Stage"]')?.click())
      await sleep(1000)
      await page.$eval('.commit-box textarea', (t) => ((t.value = 'feat(search): sort order'), t.dispatchEvent(new Event('input', { bubbles: true }))))
      await sleep(1200)
    })
    await step('diff-split', async () => {
      await clickText('.changes-list .item', 'filters.ts')
      await until(() => page.$('.diff-pane .dv .l').then(Boolean), 'diff')
      await clickText('.diff-pane button', 'Split')
      await sleep(800)
    })
    await clickTab('Graph')
    await until(() => page.$$eval('.commit-row', (r) => r.length > 8), 'graph')
    await step('ai-explain', async () => {
      await clickText('.commit-row', 'Merge branch')
      await until(() => page.$('.sheet.dock').then(Boolean), 'dock')
      await clickText('.sheet.dock button', 'Explain')
      await until(() => page.evaluate(() => document.body.innerText.includes('3-D Secure.')), 'AI answer', 20000)
      await sleep(600)
    })
    await page.keyboard.press('Escape')
    await step('interactive-rebase', async () => {
      await menuOn('.commit-row', 'price and brand filters')
      await clickText('.menu button', 'More')
      await clickText('.menu button', 'Interactive rebase')
      await sleep(1500)
    })
    await step('compare', async () => {
      await menuOn('#side .item', 'main')
      await clickText('.menu button', 'Compare with')
      await sleep(2500)
    })
    await step('worktrees', async () => { await clickTab('Worktrees'); await sleep(1200) })
    await step('reflog', async () => { await clickTab('Reflog'); await sleep(1200) })
    await step('notification-stash', async () => {
      await clickTab('Commit')
      await sleep(600)
      await page.evaluate(() => [...document.querySelectorAll('.toolbar .icon-btn')].find((b) => b.textContent.includes('Stash'))?.click())
      await sleep(700)
      await page.evaluate(() => [...document.querySelectorAll('.overlay button, .dialog button')].find((b) => /^Stash/.test(b.textContent.trim()))?.click())
      await until(() => page.$('#toasts .toast').then(Boolean), 'toast', 8000)
      await page.screenshot({ path: path.join(OUT, 'feature-notification.png') })
      await clickTab('Stash')
      await sleep(1200)
    })
    await step('conflict-resolver', async () => {
      await page.click('.tab-repos, .rov-nav-btn')
      await until(() => page.$$eval('.rov-row', (r) => r.length >= 6), 'overview')
      await page.evaluate(() => [...document.querySelectorAll('.rov-row')].find((r) => r.textContent.includes('shared-ui'))?.querySelector('.rov-open')?.click())
      await sleep(2500)
      await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Resolve/.test(b.textContent))?.click())
      await sleep(2500)
    })
  }
  if (want('tag-many')) {
    await page.click('.tab-repos, .rov-nav-btn')
    await until(() => page.$$eval('.rov-row', (r) => r.length >= 6), 'repos overview')
    await sleep(2500)
    await page.evaluate(() => { for (const r of document.querySelectorAll('.rov-row')) if (/acme-(web|api|admin)/.test(r.textContent)) r.querySelector('.rov-pick')?.click() })
    await sleep(500)
    await until(() => page.$('.rov-tag-btn').then(Boolean), 'tag button')
    await until(() => page.evaluate(() => { document.querySelector('.rov-tag-btn')?.click(); return !!document.querySelector('.tag-many-dialog') }), 'tag window open')
    await until(() => page.$$eval('.tag-many-dialog .tm-name', (i) => i.length >= 2), 'tag window', 30000)
    await sleep(800)
    await shot('tag-many')
    await page.keyboard.press('Escape')
    await sleep(300)
    await page.click('.tab-repos, .rov-nav-btn')
  }
  if (want('focus')) {
    // keyboard focus and hover states: a focused toolbar button, a hovered tab
    await clickTab('Graph')
    await sleep(500)
    await page.focus('#toolbar [data-op="fetch"]')
    await page.keyboard.press('Tab')
    await page.hover('#tabs .tab:nth-child(4)')
    await sleep(300)
    await page.screenshot({ path: path.join(OUT, 'focus-hover.png') })
  }
  if (want('sidebar')) {
    // the right-sidebar panel, at sidebar width (or the phone size given)
    await page.evaluate(() => localStorage.clear())
    if (!process.env.SIZE) await page.setViewport({ width: 360, height: 900 })
    await page.goto('http://gitx.test/index.html', { waitUntil: 'domcontentloaded' })
    await until(() => page.$$eval('#main .item', (r) => r.length >= 2), 'sidebar changes', 20000).catch(() => {})
    await sleep(1500)
    await shot('sidebar')
    if (want('all-repos')) {
      // a multi-repository Orca task, as Orca's CLI would describe it, so Changes offers All repositories
      handlers['repo.task'] = async () => ({ path: code, task: true, children: [{ name: 'acme-web', path: repo, branch: 'feature/search-filters' }, { name: 'acme-admin', path: path.join(code, 'acme-admin'), branch: 'main' }] })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await sleep(2500)
      try {
        await clickTab('Commit')
        await clickText('.changes-scope button', 'All repositories')
        await sleep(2500)
        await shot('all-repos')
      } catch (e) { console.log('SKIP all-repos', e.message) }
    }
  }
  if (strayNavs.length) (checkFails.push('R7-reload'), console.log('CHECK FAIL R7-reload: the page loaded again by itself:', strayNavs.join(', ')))
  if (checkFails.length) (console.log('CHECKS FAILED', checkFails.length), (process.exitCode = 1))
  console.log('DENSITY', JSON.stringify(density))
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ theme: THEME, size: [VW, VH], density, contrast: report }, null, 1))
  for (const [k, v] of Object.entries(report)) console.log('CONTRAST', k, v.texts, 'texts,', v.failing, 'below,', 'min', v.min.toFixed(2), '| focus', JSON.stringify(v.focus))
} catch (e) {
  if (!e.emptyDone) (console.log('FAILED', e.stack), (process.exitCode = 1))
} finally {
  await browser?.close()
  try { rmSync(root, { recursive: true, force: true }); rmSync(aiDir, { recursive: true, force: true }) } catch {}
  process.exit(process.exitCode || 0)
}

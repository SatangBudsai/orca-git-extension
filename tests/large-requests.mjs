// Large pull and merge requests against a fake GitHub and GitLab: node tests/large-requests.mjs
// Lists over one page (GitHub's per_page tops out at 100) are read page by page, the newest kept past
// the cap; a GitHub diff too large for its diff media type (HTTP 406) comes from the files instead;
// GitLab's merge request diffs come from /diffs, page by page, and from /changes only on a server
// that does not know /diffs. Each check runs with the saved Git login and with the CLI (gh / glab),
// each in its own process: node tests/large-requests.mjs <github|gitlab> <git|cli>
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const [KIND, VIA] = process.argv.slice(2)

if (!KIND) {
  let failed = 0
  for (const kind of ['github', 'gitlab'])
    for (const via of ['git', 'cli']) {
      const r = spawnSync(process.execPath, [path.join(ROOT, 'large-requests.mjs'), kind, via], { encoding: 'utf8', timeout: 240_000 })
      process.stdout.write(r.stdout + r.stderr)
      if (r.status !== 0) failed++
    }
  console.log(`large-requests: ${failed ? failed + ' runs failed' : 'all passed'}`)
  process.exit(failed ? 1 : 0)
}

const CLI = VIA === 'cli'
const W = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', `gitx-large-${KIND}-${VIA}-`))
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n`)
Object.assign(process.env, { GIT_CONFIG_GLOBAL: gcfg, GIT_CONFIG_NOSYSTEM: '1', GITX_NO_BROWSER: '1', GITX_API_KIND: KIND })

let fails = 0
const ok = (cond, name, extra = '') => {
  if (!cond) fails++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${KIND} ${VIA} ${name}${extra && !cond ? ' :: ' + extra : ''}`)
}

// ---- the fake service ----
const at = (i) => new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1))
const GH = {
  // 250 reviews: ann asks for changes first, approves last (on page 3)
  reviews: range(250, (i) => ({ user: { login: i === 1 || i === 250 ? 'ann' : 'bob' }, state: i === 1 ? 'CHANGES_REQUESTED' : i === 250 ? 'APPROVED' : 'COMMENTED', body: i === 1 || i === 250 ? '' : 'review ' + i, submitted_at: at(i) })),
  issueComments: range(150, (i) => ({ user: { login: 'p' }, body: 'comment ' + i, created_at: at(1000 + i) })),
  lineComments: range(100, (i) => ({ user: { login: 'p' }, body: 'line ' + i, path: 'x.js', line: i, created_at: at(2000 + i) })),
  commits: range(1100, (i) => ({ sha: 'c' + i, commit: { message: 'commit ' + i, author: { name: 'A', date: at(i) } } })),
  files: range(250, (i) => (i === 7 ? { filename: 'big.bin', status: 'modified', changes: 9000 } : { filename: `f${i}.txt`, status: i === 3 ? 'added' : 'modified', changes: 2, patch: `@@ -1 +1 @@\n-old ${i}\n+new ${i}` })),
  assignees: range(120, (i) => ({ id: i, login: 'u' + i })),
  jobs: range(130, (i) => ({ id: i, name: 'job ' + i, workflow_name: 'CI', status: 'completed', conclusion: 'success' }))
}
const GL = {
  notes: range(130, (i) => ({ id: i, body: 'note ' + (131 - i), author: { username: 'p' }, created_at: at(131 - i) })), // newest first, as asked
  diffs: range(150, (i) => (i === 9 ? { old_path: 'huge.txt', new_path: 'huge.txt', diff: '', too_large: true } : { old_path: `f${i}.txt`, new_path: `f${i}.txt`, diff: `@@ -1 +1 @@\n-old ${i}\n+new ${i}\n` })),
  jobs: range(120, (i) => ({ id: i, name: 'job ' + i, stage: 'test', status: 'success' }))
}
let ghDiffRefused = true // GitHub refuses the diff media type (too large)
let noLast = false // lists answer only rel="next", with a cursor (GitLab past 10,000, keyset lists)
let updatedAt = at(1) // the request's updated_at
let busy = 0 // pages of lists being answered now, and the most at once
let busyMax = 0
const log = []
const smallLog = [] // pull request 2 / merge request 5: what was asked and answered, in order
const server = http.createServer((rq, rs) => {
  const u = new URL(rq.url, 'http://x')
  log.push(rq.url)
  const send = (code, obj, headers = {}) => (rs.writeHead(code, { 'Content-Type': 'application/json', ...headers }), rs.end(typeof obj === 'string' ? obj : JSON.stringify(obj)))
  // a page of a list, with GitHub's / GitLab's Link header when it has more than one
  const page = (all, wrap = (x) => x) => {
    const per = Math.min(100, +(u.searchParams.get('per_page') || (KIND === 'github' ? 30 : 20)))
    const n = +(u.searchParams.get('page') || u.searchParams.get('cursor')?.replace(/^c/, '') || 1)
    const last = Math.max(1, Math.ceil(all.length / per))
    const link = (p, rel) => `<http://127.0.0.1:${port}${u.pathname}?per_page=${per}&${noLast ? 'cursor=c' : 'page='}${p}>; rel="${rel}"`
    const rels = noLast ? [n < last && link(n + 1, 'next')].filter(Boolean) : [n < last && link(n + 1, 'next'), n < last && link(last, 'last'), n > 1 && link(1, 'first'), n > 1 && link(n - 1, 'prev')].filter(Boolean)
    busyMax = Math.max(busyMax, ++busy)
    setTimeout(() => (busy--, send(200, wrap(all.slice((n - 1) * per, n * per)), rels.length ? { Link: rels.join(', ') } : {})), 25)
  }
  const p = u.pathname
  if (KIND === 'github') {
    if (rq.headers.authorization !== 'Bearer TESTTOKEN') return send(401, { message: 'Bad credentials' })
    if (p === '/user') return send(200, { login: 'me', id: 1 })
    // pull request 2: small lists, and the request itself answers late (does the detail wait for it?)
    if (p === '/repos/o/r/pulls/2') return (smallLog.push('request asked'), setTimeout(() => (smallLog.push('request answered'), send(200, { number: 2, title: 'Small', body: '', state: 'open', user: { login: 'dev' }, head: { ref: 'f', sha: 'abc1234567' }, base: { ref: 'main' }, requested_reviewers: [], updated_at: at(1) })), 300))
    if (/^\/repos\/o\/r\/(pulls|issues)\/2\/(reviews|comments|commits)$/.test(p)) return smallLog.push('list asked'), setTimeout(() => send(200, []), 100)
    if (p === '/repos/o/r/pulls/1') {
      if (rq.headers.accept === 'application/vnd.github.diff')
        return ghDiffRefused ? send(406, { message: 'Sorry, the diff exceeded the maximum number of files (300). Consider using \'List pull requests files\' API or locally cloning the repository instead.', errors: [{ resource: 'PullRequest', field: 'diff', code: 'too_large' }] }) : send(200, 'diff --git a/x b/x\n', { 'Content-Type': 'text/plain' })
      return send(200, { number: 1, title: 'Big', body: '', state: 'open', user: { login: 'dev' }, head: { ref: 'feature', sha: 'abc1234567', repo: { full_name: 'o/r' } }, base: { ref: 'main' }, requested_reviewers: [], changed_files: 250, updated_at: updatedAt })
    }
    if (p === '/repos/o/r/pulls/1/reviews') return page(GH.reviews)
    if (p === '/repos/o/r/issues/1/comments') return page(GH.issueComments)
    if (p === '/repos/o/r/pulls/1/comments') return page(GH.lineComments)
    if (p === '/repos/o/r/pulls/1/commits') return page(GH.commits)
    if (p === '/repos/o/r/pulls/1/files') return page(GH.files)
    if (p === '/repos/o/r/assignees') return page(GH.assignees)
    if (p === '/repos/o/r/actions/runs/5/jobs') return page(GH.jobs, (jobs) => ({ total_count: GH.jobs.length, jobs }))
    if (p === '/search/issues') return send(200, { items: /is:open/.test(u.searchParams.get('q')) ? [{ html_url: `http://127.0.0.1:${port}/o/r/pull/1`, number: 1, title: 'Big', repository_url: `http://127.0.0.1:${port}/repos/o/r`, user: { login: 'dev' }, updated_at: at(1), state: 'open', draft: false }] : [] })
  } else {
    if (rq.headers['private-token'] !== 'TESTTOKEN') return send(401, { message: '401 Unauthorized' })
    const mr = (n, project) => ({ iid: n, project_id: project, title: 'Big', description: 'D', state: 'opened', author: { username: 'dev' }, source_branch: 'feature', target_branch: 'main', sha: 'abc1234567', source_project_id: project, diff_refs: { base_sha: 'b1000000', start_sha: 'a1000000', head_sha: 'abc1234567' }, reviewers: [], updated_at: updatedAt })
    if (p === '/api/v4/user') return send(200, { username: 'me' })
    if (p === '/api/v4/projects/42/merge_requests/3') return send(200, mr(3, 42))
    if (p === '/api/v4/projects/42/merge_requests/5') return (smallLog.push('request asked'), setTimeout(() => (smallLog.push('request answered'), send(200, mr(5, 42))), 300))
    if (/^\/api\/v4\/projects\/42\/merge_requests\/5\/(notes|commits)$/.test(p)) return smallLog.push('list asked'), setTimeout(() => send(200, []), 100)
    if (p === '/api/v4/projects/42/merge_requests/3/diffs') return page(GL.diffs)
    // the deprecated one gives up on this large one: its first 100 files, overflow
    if (p === '/api/v4/projects/42/merge_requests/3/changes') return send(200, { ...mr(3, 42), changes: GL.diffs.slice(0, 100), overflow: true })
    if (p === '/api/v4/projects/42/merge_requests/3/notes') return page(GL.notes)
    if (p === '/api/v4/projects/42/merge_requests/3/commits') return page([{ id: 'c1', title: 'one', author_name: 'A', created_at: at(1) }])
    if (p === '/api/v4/projects/42/merge_requests/3/approvals') return send(200, { approved_by: [] })
    // a GitLab before 15.7 (project 77 stands in for it): no /diffs
    if (p === '/api/v4/projects/77/merge_requests/4') return send(200, mr(4, 77))
    if (p === '/api/v4/projects/77/merge_requests/4/changes') return send(200, { ...mr(4, 77), changes: [{ old_path: 'old.txt', new_path: 'old.txt', diff: '@@ -1 +1 @@\n-a\n+b\n' }] })
    if (p === '/api/v4/projects/group%2Fproj/pipelines/9/jobs') return page(GL.jobs)
  }
  send(404, { message: '404 Not Found' })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const host = `127.0.0.1:${port}`
process.env.GITX_API_BASE = KIND === 'github' ? `http://${host}` : `http://${host}/api/v4`
const none = path.join(W, 'none')
process.env.GIT_CONTROL_ORCA_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.FAKE_ORCA_HOSTS = '[]'
process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = none
if (CLI) Object.assign(process.env, { GIT_CONTROL_GH_BIN: path.join(ROOT, 'fake-forge-cli.mjs'), GIT_CONTROL_GLAB_BIN: path.join(ROOT, 'fake-forge-cli.mjs'), FAKE_FORGE_KIND: KIND, FAKE_FORGE_URL: `http://${host}` })
else fs.appendFileSync(gcfg, `[credential "http://${host}"]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n`)

// a throwaway repository whose remote is the fake service
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const repo = path.join(W, 'repo')
g(W, 'init', '-q', repo)
fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
g(repo, 'add', '.')
g(repo, 'commit', '-qm', 'first')
g(repo, 'remote', 'add', 'origin', `http://${host}/${KIND === 'github' ? 'o/r' : 'group/proj'}.git`)

const handlers = {}
const orca = { panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} }
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(mod)(orca)
const call = (n, a) => handlers[n](a)
const asked = (re) => log.filter((x) => re.test(x.split('?')[0]))

try {
  if (KIND === 'github') {
    const it = { provider: 'github', host, protocol: 'http', url: `http://${host}/o/r/pull/1` }
    // a small request: everything asked together, the lists before the request itself has answered
    {
      const t0 = Date.now()
      await call('reviews.detail', { ...it, url: `http://${host}/o/r/pull/2` })
      const ms = Date.now() - t0
      console.log('a small request opens in', ms, 'ms (the request itself answers after 300 ms, each list after 100 ms)')
      // a request that is not there: an error, and the worker goes on (no unhandled rejection of its updated_at)
      const missing = await call('reviews.detail', KIND === 'github' ? { ...it, url: `http://${host}/o/r/pull/999` } : { ...it, number: 999 }).then(() => null, (e) => e)
      await new Promise((r) => setTimeout(r, 200))
      ok(!!missing, 'a request that is not there is an error, and the worker keeps running')
      ok(smallLog.indexOf('list asked') >= 0 && smallLog.indexOf('list asked') < smallLog.indexOf('request answered'), 'a small request: the lists are asked before the request itself has answered', smallLog.join(', '))
    }
    log.length = 0
    const d = await call('reviews.detail', it)
    const bodies = d.comments.map((c) => c.body)
    ok(!d.commentsUnavailable, 'the comments were read')
    ok(bodies.filter((b) => /^comment /.test(b)).length === 150 && bodies.includes('comment 150'), 'two pages: all 150 comments, the newest among them', `${bodies.filter((b) => /^comment /.test(b)).length}`)
    ok(asked(/\/issues\/1\/comments$/).length === 2, 'two pages: two requests', asked(/\/issues\/1\/comments$/).join(' '))
    ok(bodies.filter((b) => /^line /.test(b)).length === 100 && asked(/\/pulls\/1\/comments$/).length === 1, 'exactly 100: one request, all of them', asked(/\/pulls\/1\/comments$/).join(' '))
    const ann = d.reviewers.find((r) => r.name === 'ann')
    ok(ann?.state === 'approved' && d.approvals.given === 1, 'the latest review decides: ann approved on page 3', JSON.stringify(d.reviewers))
    const shas = d.commits.map((c) => c.sha)
    ok(shas.length === 1000 && shas.includes('c1100') && !shas.includes('c100') && shas.includes('c101'), 'over the cap (1,100 commits, 10 pages): the newest 1,000 kept', `${shas.length} ${shas[0]} ${shas.at(-1)}`)
    ok(asked(/\/pulls\/1\/commits$/).length === 11, 'over the cap: 11 requests, not 12', asked(/\/pulls\/1\/commits$/).length)
    console.log('pages at once, detail:', busyMax)
    ok(busyMax <= 5 && busyMax >= 2, 'at most 5 pages asked at once', busyMax)
    // read again (the panel's poll), unchanged: only the first page of each list
    log.length = 0
    const again = await call('reviews.detail', it)
    ok(again.commits.length === 1000 && again.comments.length === d.comments.length && asked(/\/pulls\/1\/commits$/).length === 1 && asked(/\/issues\/1\/comments$/).length === 1, 'unchanged: the later pages are not read again', `${asked(/\/pulls\/1\/commits$/).length} ${asked(/\/issues\/1\/comments$/).length}`)
    updatedAt = at(5000)
    log.length = 0
    await call('reviews.detail', it)
    ok(asked(/\/pulls\/1\/commits$/).length === 11, 'changed (updated_at): read again in full', asked(/\/pulls\/1\/commits$/).length)
    // a comment on page 2 edited, updated_at the same: shown after a Refresh, and after 5 minutes
    const newest = (x) => x.comments.find((c) => /^comment 150/.test(c.body) || /^edited/.test(c.body))?.body
    GH.issueComments[149] = { ...GH.issueComments[149], body: 'edited once' }
    const kept = newest(await call('reviews.detail', it))
    const refreshed = newest(await call('reviews.detail', { ...it, fresh: true }))
    ok(kept === 'comment 150' && refreshed === 'edited once', 'an edited comment on page 2 shows after a Refresh', JSON.stringify([kept, refreshed]))
    GH.issueComments[149] = { ...GH.issueComments[149], body: 'edited twice' }
    await call('git', { op: 'status', repo, args: { fresh: true } }) // the Refresh of the other tabs
    const afterGit = newest(await call('reviews.detail', it))
    GH.issueComments[149] = { ...GH.issueComments[149], body: 'edited thrice' }
    const soon = newest(await call('reviews.detail', it))
    mod.testHooks.now = () => Date.now() + 5 * 60_000 + 1000
    const later = newest(await call('reviews.detail', it))
    delete mod.testHooks.now
    GH.issueComments[149] = { ...GH.issueComments[149], body: 'comment 150' }
    ok(afterGit === 'edited twice', 'a Refresh elsewhere (fresh) drops them too', afterGit)
    ok(soon === 'edited twice' && later === 'edited thrice', 'kept 5 minutes at most', JSON.stringify([soon, later]))
    // as the tab does: a read every 2 minutes, updated_at the same; the edit shows by the read after 5 minutes
    for (const next of [false, true]) {
      noLast = next
      let clock = Date.now()
      mod.testHooks.now = () => clock
      GH.issueComments[149] = { ...GH.issueComments[149], body: 'edited before' }
      await call('reviews.detail', { ...it, fresh: true })
      GH.issueComments[149] = { ...GH.issueComments[149], body: 'edited after' }
      const seen = []
      for (let m = 2; m <= 8; m += 2) {
        clock += 2 * 60_000
        seen.push(newest(await call('reviews.detail', it)))
      }
      delete mod.testHooks.now
      ok(seen[2] === 'edited after', `a read every 2 minutes (${next ? 'rel="next"' : 'rel="last"'}): the edit shows by the read at 6 minutes`, JSON.stringify(seen))
    }
    noLast = false
    GH.issueComments[149] = { ...GH.issueComments[149], body: 'comment 150' }
    // no rel="last", only rel="next" with a cursor: followed page by page
    noLast = true
    updatedAt = at(6000)
    log.length = 0
    const nx = await call('reviews.detail', it)
    ok(nx.comments.filter((c) => /^comment /.test(c.body)).length === 150 && asked(/\/issues\/1\/comments$/).length === 2 && log.some((x) => x.includes('cursor=c2')), 'only rel="next": both pages, by its cursor', asked(/\/issues\/1\/comments$/).join(' '))
    ok(nx.commits.length === 1000 && asked(/\/pulls\/1\/commits$/).length === 10, 'only rel="next": up to the cap (10 pages)', `${nx.commits.length} ${asked(/\/pulls\/1\/commits$/).length}`)
    noLast = false
    GH.issueComments[149] = { ...GH.issueComments[149], body: 'comment 150' }

    // the diff: refused as too large (406), then read from the files
    log.length = 0
    const diff = await call('reviews.diff', it).catch((e) => ({ diff: '', cutFiles: [], failed: e.message }))
    ok(diff.diff.includes('+++ b/f250.txt') && diff.diff.includes('+new 250') && diff.diff.includes('new file mode') && diff.diff.split('diff --git').length - 1 === 250, 'a diff too large (406): every file from pulls/1/files', diff.diff.slice(0, 200))
    ok(JSON.stringify(diff.cutFiles) === '["big.bin"]' && diff.cut === false, 'a file without a patch is listed as too large', JSON.stringify([diff.cutFiles, diff.cut]))
    ok(asked(/\/pulls\/1\/files$/).length === 3, 'the files: three pages of 100', asked(/\/pulls\/1\/files$/).length)
    console.log('pages at once, files:', busyMax)
    ok(busyMax <= 5, 'the files: at most 5 pages at once', busyMax)
    // a pull request 406 that does not exist: not taken for "too large"
    log.length = 0
    const gone = await call('reviews.diff', { ...it, url: `http://${host}/o/r/pull/406` }).then(() => null, (e) => e)
    ok(gone && !asked(/\/pulls\/406\/files$/).length, 'a missing pull request 406 is an error, not a diff too large', JSON.stringify([gone?.message, log]))
    ghDiffRefused = false
    log.length = 0
    const small = await call('reviews.diff', it)
    ok(small.diff === 'diff --git a/x b/x\n' && !asked(/\/files$/).length, 'a diff that is not refused: the files are not asked', JSON.stringify(small.diff))

    // the reviewer picker, the jobs of a run, the approval count of the list
    const people = await call('mr.people', { repo })
    ok(people.people.length === 120, 'the reviewer picker: all 120 people (two pages)', people.people.length)
    const jobs = await call('git', { op: 'pipelineJobs', repo, args: { id: 5 } })
    ok(jobs.length === 130 && jobs.at(-1).name === 'job 130', 'the jobs of a run: all 130 (two pages)', jobs.length)
    // (the list through gh searches with `gh search`, which the stand-in does not answer: the saved login only)
    if (!CLI) {
      const list = await call('reviews.list', { repo })
      const row = list.items.find((x) => x.number === 1)
      ok(row?.approvedCount === 1, 'the list counts ann\'s approval from page 3', JSON.stringify(row && { approvedCount: row.approvedCount, errors: list.errors }))
    }
  } else {
    const it = { provider: 'gitlab', host, protocol: 'http', projectId: 42, number: 3, url: `http://${host}/group/proj/-/merge_requests/3` }
    // a small request: everything asked together, the lists before the request itself has answered
    {
      const t0 = Date.now()
      await call('reviews.detail', { ...it, number: 5, url: `http://${host}/group/proj/-/merge_requests/5` })
      const ms = Date.now() - t0
      console.log('a small request opens in', ms, 'ms (the request itself answers after 300 ms, each list after 100 ms)')
      // a request that is not there: an error, and the worker goes on (no unhandled rejection of its updated_at)
      const missing = await call('reviews.detail', KIND === 'github' ? { ...it, url: `http://${host}/o/r/pull/999` } : { ...it, number: 999 }).then(() => null, (e) => e)
      await new Promise((r) => setTimeout(r, 200))
      ok(!!missing, 'a request that is not there is an error, and the worker keeps running')
      ok(smallLog.indexOf('list asked') >= 0 && smallLog.indexOf('list asked') < smallLog.indexOf('request answered'), 'a small request: the lists are asked before the request itself has answered', smallLog.join(', '))
    }
    const d = await call('reviews.detail', it)
    const notes = d.comments.map((c) => c.body)
    ok(notes.length === 130 && notes.includes('note 130') && notes.includes('note 1'), 'two pages of notes: all 130, newest and oldest', notes.length)
    noLast = true
    updatedAt = at(7000)
    log.length = 0
    const nx = await call('reviews.detail', it)
    ok(nx.comments.length === 130 && asked(/\/notes$/).length === 2 && log.some((x) => x.includes('cursor=c2')), 'only rel="next": both pages of notes, by its cursor', JSON.stringify([nx.comments.length, asked(/\/notes$/)]))
    noLast = false
    GH.issueComments[149] = { ...GH.issueComments[149], body: 'comment 150' }
    busyMax = 0
    log.length = 0
    const diff = await call('reviews.diff', it).catch((e) => ({ diff: '', cutFiles: [], failed: e.message }))
    console.log('pages at once, diffs:', busyMax)
    ok(busyMax <= 5 && busyMax >= 1, 'at most 5 pages at once', busyMax)
    ok(diff.diff.split('diff --git').length - 1 === 150 && diff.diff.includes('+new 150') && diff.cut === false, '/diffs, two pages: all 150 files', `${diff.diff.split('diff --git').length - 1} cut=${diff.cut}`)
    ok(JSON.stringify(diff.cutFiles) === '["huge.txt"]', 'a file GitLab marks too large is listed so', JSON.stringify(diff.cutFiles))
    ok(asked(/\/diffs$/).length === 2 && !asked(/\/changes$/).length, 'the deprecated /changes is not asked', log.join(' '))
    // a GitLab before /diffs: its 404, then /changes, and /diffs not asked again
    const old = { ...it, projectId: 77, number: 4, url: `http://${host}/group/old/-/merge_requests/4` }
    log.length = 0
    const o1 = await call('reviews.diff', old)
    ok(o1.diff.includes('b/old.txt') && asked(/\/77\/merge_requests\/4\/changes$/).length === 1, 'an old GitLab (404 on /diffs): the diff from /changes', JSON.stringify([o1.diff, log]))
    log.length = 0
    await call('reviews.diff', old)
    ok(!asked(/\/diffs$/).length && asked(/\/changes$/).length === 1, 'the old server is remembered: /diffs not asked again', log.join(' '))
    const jobs = await call('git', { op: 'pipelineJobs', repo, args: { id: 9 } })
    ok(jobs.length === 120 && jobs.at(-1).name === 'job 120', 'the jobs of a pipeline: all 120 (two pages)', jobs.length)
  }
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
}
console.log(`${KIND} ${VIA}: ${fails ? fails + ' failed' : 'all passed'}`)
server.close()
try {
  fs.rmSync(W, { recursive: true, force: true })
} catch {}
process.exit(fails ? 1 : 0)

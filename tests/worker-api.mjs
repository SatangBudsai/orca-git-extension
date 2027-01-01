// Worker test against a fake GitHub/GitLab/Bitbucket Cloud API: node tests/worker-api.mjs github|gitlab|bitbucket
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import http from 'node:http'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const KIND = process.argv[2]
let failComments = false // the comment reads of the detail page fail
let glReviewers = null // when set, the fake GitLab MR keeps the reviewers its last PUT wrote
const CLI = process.argv[3] === 'cli' // the child process that checks the lookup through gh or glab (see the end of the checks)
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const W = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-api-' + KIND + '-'))
fs.rmSync(W, { recursive: true, force: true })
fs.mkdirSync(W, { recursive: true })
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_API_KIND = KIND
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()

let fails = 0
const ok = (cond, name, extra = '') => {
  if (!cond) fails++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${KIND} ${name}${extra && !cond ? ' :: ' + extra : ''}`)
}

// ---- fake server ----
const HEAD_SHA = { github: 'abc1234567890', bitbucket: 'abc123456789', gitlab: '1234567890abcdef' }[KIND]
const BASE_REPO = { github: 'o/r', bitbucket: 'ws/repo', gitlab: '42' }[KIND]
const FORK_REPO = { github: 'forker/r', bitbucket: 'forkws/repo', gitlab: '99' }[KIND]
const SPECIAL_PATH = 'src/a file#1 100%é.txt'
const SPECIAL_ENC = KIND === 'gitlab' ? encodeURIComponent(SPECIAL_PATH) : SPECIAL_PATH.split('/').map(encodeURIComponent).join('/')
const LATIN1_BYTES = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]) // "café\n" in ISO-8859-1 (invalid UTF-8)
const hashObject = (buf) => execFileSync('git', ['hash-object', '--stdin'], { input: buf, encoding: 'utf8' }).trim()

const log = []
let deny = false
let emailOnly = false // bitbucket: an Atlassian API token, taken only with the account's email
let branchMrs = [] // what the list-by-source-branch query answers (the service's own objects, see mrRaw)
let createExists = false // creating answers "already exists"
let holdUser = false // the call that says who is signed in never answers
let diffOverride = null // string (GitHub/Bitbucket diff text) or object (GitLab /changes response)
let prHeadRepo = undefined // override head/source repo on PR/MR (null = deleted fork)
let oldGitLab = null // GitLab before 12.x (issue #21): the lists answer these, with no references.full
// the source and target branch names inside one of the service's own merge request objects
const BRANCHES = { github: (m) => [m.head.ref, m.base.ref], bitbucket: (m) => [m.source.branch.name, m.destination.branch.name], gitlab: (m) => [m.source_branch, m.target_branch] }
/** The branchMrs of one source branch (and target, when asked), as the service filters them. */
const branchList = (source, target) => branchMrs.filter((m) => BRANCHES[KIND](m)[0] === source && (!target || BRANCHES[KIND](m)[1] === target))
const server = http.createServer((rq, rs) => {
  let body = ''
  rq.on('data', (d) => (body += d))
  rq.on('end', () => {
    const e = { method: rq.method, url: rq.url, auth: rq.headers.authorization, pt: rq.headers['private-token'], accept: rq.headers.accept, ua: rq.headers['user-agent'], body: body ? JSON.parse(body) : null }
    log.push(e)
    const send = (code, obj, type = 'application/json') => {
      rs.writeHead(code, { 'Content-Type': type })
      rs.end(typeof obj === 'string' ? obj : JSON.stringify(obj))
    }
    const serveFile = (repoId, rawEncPath, ref) => {
      if (ref !== HEAD_SHA) return send(404, { message: 'unknown ref ' + ref })
      if (rawEncPath === SPECIAL_ENC && repoId === BASE_REPO) {
        rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        return rs.end(Buffer.from('line1\nline2\n'))
      }
      if (rawEncPath === 'latin1.txt' && repoId === BASE_REPO) {
        rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        return rs.end(LATIN1_BYTES)
      }
      if (rawEncPath === 'fork.txt') {
        if (repoId === FORK_REPO) {
          rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
          return rs.end(Buffer.from('from fork\n'))
        }
        return send(404, { message: 'Not Found' })
      }
      if (rawEncPath === 'missing.txt') return send(404, { message: 'Not Found' })
      if (rawEncPath === 'err500.txt') {
        if (repoId === BASE_REPO) return send(500, { message: 'Internal boom' })
        rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        return rs.end(Buffer.from('should not be asked\n'))
      }
      if (rawEncPath === '404.txt') {
        if (repoId === BASE_REPO) return send(500, { message: 'failed reading 404.txt' })
        rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        return rs.end(Buffer.from('should not be asked\n'))
      }
      if (rawEncPath === 'bin.dat' && repoId === BASE_REPO) {
        rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        return rs.end(Buffer.from([0x41, 0x00, 0x42]))
      }
      if (rawEncPath === 'manylines.txt' && repoId === BASE_REPO) {
        rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        return rs.end(Buffer.from('a\n'.repeat(20_001)))
      }
      if (rawEncPath === 'huge.txt' && repoId === BASE_REPO) {
        rs.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        const chunk = Buffer.alloc(64 * 1024, 0x61)
        let sent = 0
        let closed = false
        rs.on('close', () => (closed = true))
        rs.on('error', () => (closed = true))
        const pump = () => {
          if (closed || rs.destroyed || rs.writableEnded) return
          if (sent >= 48) return rs.end()
          sent++
          if (rs.write(chunk)) setImmediate(pump)
          else rs.once('drain', pump)
        }
        pump()
        return
      }
      return send(404, { message: 'no file ' + rawEncPath })
    }
    // gitlab: only PRIVATE-TOKEN works (tests the fallback); bitbucket: only Basic user:token (an app password)
    const authed = KIND === 'github' ? e.auth === 'Bearer TESTTOKEN' : KIND === 'bitbucket' ? e.auth === 'Basic ' + Buffer.from((emailOnly ? 't@e' : 'u') + ':TESTTOKEN').toString('base64') : e.pt === 'TESTTOKEN'
    if (deny || !authed) return send(deny === 403 ? 403 : 401, { message: deny === 403 ? 'Resource not accessible by personal access token' : 'Bad credentials' })
    if (holdUser && /\/user$/.test(rq.url.split('?')[0])) return
    const u = rq.url
    const B = `http://127.0.0.1:${port}`
    if (KIND === 'github') {
      if (e.method === 'POST' && u === '/repos/o/r/pulls') return createExists ? send(422, { message: 'Validation Failed', errors: [{ message: 'A pull request already exists for o:feature.' }] }) : send(201, { html_url: `${B}/o/r/pull/7`, number: 7 })
      if (e.method === 'GET' && u.startsWith('/repos/o/r/pulls?') && u.includes('head=')) {
        const sp = new URL(u, B).searchParams
        if (sp.get('state') !== 'open') return send(400, { message: 'bad query ' + u })
        return send(200, branchList(sp.get('head').replace(/^o:/, ''), sp.get('base')))
      }
      if (u === '/user') return send(200, { login: 'me' })
      if (u.startsWith('/search/issues')) {
        const q = decodeURIComponent(u.split('q=')[1])
        return send(200, { items: [{ html_url: `${B}/o/r/pull/7`, number: 7, title: 'PR ' + q, repository_url: `${B}/repos/o/r`, user: { login: 'me' }, updated_at: '2026-01-01T00:00:00Z', draft: false }] })
      }
      if (u === '/repos/o/r/pulls/7') {
        const headRepoObj = prHeadRepo === undefined ? { full_name: 'o/r' } : prHeadRepo ? { full_name: prHeadRepo } : null
        return e.accept === 'application/vnd.github.diff'
          ? send(200, typeof diffOverride === 'string' ? diffOverride : 'diff --git a/x b/x\n', 'text/plain')
          : send(200, { title: 'T', body: 'B', state: 'open', mergeable: true, mergeable_state: 'clean', user: { login: 'dev' }, head: { ref: 'feature', sha: HEAD_SHA, repo: headRepoObj }, base: { ref: 'main', repo: { full_name: 'o/r' } } })
      }
      const cm = e.method === 'GET' && u.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/([^?]+)\?ref=([^&]+)$/)
      if (cm) {
        if (e.accept !== 'application/vnd.github.raw+json') return send(406, { message: 'raw accept header required' })
        return serveFile(cm[1], cm[2], cm[3])
      }
      if (e.method === 'POST' && u === '/repos/o/r/pulls/7/reviews') return send(200, { id: 1 })
      if (e.method === 'PUT' && u === '/repos/o/r/pulls/7/merge') return send(200, { merged: true, sha: 'm1' })
      if (e.method === 'DELETE' && u === '/repos/o/r/git/refs/heads/feature') return send(204, '')
      if (e.method === 'GET' && u.startsWith('/repos/o/r/pulls/7/reviews')) return send(200, [{ user: { login: 'ann' }, state: 'CHANGES_REQUESTED', body: 'Fix x', submitted_at: '2026-01-01T00:00:00Z' }, { user: { login: 'ann' }, state: 'APPROVED', body: '', submitted_at: '2026-01-02T00:00:00Z' }, { user: { login: 'bob' }, state: 'COMMENTED', body: 'hm', submitted_at: '2026-01-02T00:00:00Z' }])
      if (failComments && e.method === 'GET' && /^\/repos\/o\/r\/(issues|pulls)\/7\/comments/.test(u)) return send(500, { message: 'down' })
      if (e.method === 'GET' && u.startsWith('/repos/o/r/issues/7/comments')) return send(200, [{ user: { login: 'bob' }, body: 'Nice', created_at: '2026-01-01T01:00:00Z' }])
      if (e.method === 'GET' && u.startsWith('/repos/o/r/pulls/7/comments')) return send(200, [{ user: { login: 'bob' }, body: 'rename', path: 'x.js', line: 4, created_at: '2026-01-01T02:00:00Z' }])
      if (e.method === 'GET' && u.startsWith('/repos/o/r/pulls/7/commits')) return send(200, [{ sha: 'c0ffee1234', commit: { message: 'Do it\n\nbody', author: { name: 'Me', date: '2026-01-01T00:00:00Z' } } }])
      if (e.method === 'POST' && u === '/repos/o/r/pulls/7/comments') return send(201, { id: 2 })
      // pipelines (R15): run 7 is in the recent list, run 8 only by its id
      const run = (id, status, conclusion) => ({ id, name: 'CI', display_title: 'Add b', status, conclusion, head_branch: 'feature', head_sha: HEAD_SHA, event: 'push', actor: { login: 'me' }, run_started_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:05:00Z', html_url: `${B}/o/r/actions/runs/${id}` })
      if (e.method === 'GET' && u.startsWith('/repos/o/r/actions/runs?')) return send(200, { workflow_runs: [run(7, 'completed', 'failure')] })
      if (e.method === 'GET' && u === '/repos/o/r/actions/runs/8') return send(200, run(8, 'completed', 'success'))
      if (e.method === 'GET' && u.startsWith('/repos/o/r/actions/runs/7/jobs')) return send(200, { jobs: [{ id: 9, name: 'build', workflow_name: 'CI', status: 'completed', conclusion: 'failure', html_url: `${B}/o/r/actions/runs/7/job/9`, steps: [] }] })
      // as GitHub does: a redirect to signed storage on another origin, which takes no login
      if (e.method === 'GET' && u === '/repos/o/r/actions/jobs/9/logs') return rs.writeHead(302, { Location: `http://127.0.0.1:${blobPort}/job-logs/9?sig=abc` }), rs.end()
      if (e.method === 'POST' && u === '/repos/o/r/actions/runs/7/rerun') return send(201, {})
      if (/\/commits\/\w+\/check-runs$/.test(u)) return send(200, { check_runs: [{ conclusion: 'success' }] })
      if (/\/commits\/\w+\/status$/.test(u)) return send(200, { statuses: [] })
    } else if (KIND === 'bitbucket') {
      const P = '/2.0'
      const R = `${P}/repositories/ws/repo`
      const meU = { uuid: '{me-1}', nickname: 'me', display_name: 'Me' }
      const html = `${B}/ws/repo/pull-requests/5`
      const srcRepoObj = prHeadRepo === undefined ? { full_name: 'ws/repo' } : prHeadRepo ? { full_name: prHeadRepo } : null
      const pr = { id: 5, title: 'PR', state: 'OPEN', description: 'D', author: meU, reviewers: [meU, { uuid: '{bob-1}', nickname: 'bob' }], participants: [{ user: { uuid: '{ann-1}', nickname: 'ann' }, role: 'PARTICIPANT', approved: true }, { user: { uuid: '{bob-1}', nickname: 'bob' }, role: 'REVIEWER', approved: false }], source: { branch: { name: 'feature' }, commit: { hash: HEAD_SHA }, repository: srcRepoObj }, destination: { branch: { name: 'main' }, repository: { full_name: 'ws/repo' } }, links: { html: { href: html } }, updated_on: '2026-01-01T00:00:00Z', created_on: '2026-01-01T00:00:00Z', comment_count: 1, close_source_branch: false }
      const path0 = u.split('?')[0]
      if (e.method === 'POST' && u === `${R}/pullrequests`) return send(201, { id: 5, links: { html: { href: html } } })
      if (u === `${P}/user`) return send(200, meU)
      if (path0 === `${R}/pullrequests` && /source\.branch\.name/.test(u)) {
        const sp = new URL(u, B).searchParams
        const q = sp.get('q')
        if (sp.get('pagelen') !== '50' || !/ AND state="OPEN"/.test(q) || !/\+values\.draft/.test(sp.get('fields') || '')) return send(400, { message: 'bad query ' + u })
        return send(200, { values: branchList(q.match(/source\.branch\.name="([^"]*)"/)[1], q.match(/destination\.branch\.name="([^"]*)"/)?.[1]) })
      }
      if (path0 === `${R}/pullrequests` || path0 === `${P}/pullrequests/${encodeURIComponent('{me-1}')}`) return send(200, { values: /state=MERGED/.test(u) ? [] : [pr] })
      if (path0.startsWith(`${P}/user/permissions/repositories`)) return send(200, { values: [{ permission: 'write' }] })
      if (u === `${R}/pullrequests/5`) return send(200, pr)
      if (path0 === `${R}/pullrequests/5/statuses`) return send(200, { values: [{ state: 'SUCCESSFUL' }] })
      if (e.method === 'POST' && u === `${R}/pullrequests/5/approve`) return send(200, { approved: true })
      if (e.method === 'DELETE' && u === `${R}/pullrequests/5/approve`) return send(204, '')
      if (e.method === 'POST' && u === `${R}/pullrequests/5/request-changes`) return send(200, {})
      if (e.method === 'POST' && u === `${R}/pullrequests/5/comments`) return send(201, { id: 9 })
      if (e.method === 'POST' && u === `${R}/pullrequests/5/merge`) return send(200, { ...pr, state: 'MERGED' })
      if (failComments && path0 === `${R}/pullrequests/5/comments`) return send(500, { error: { message: 'down' } })
      if (path0 === `${R}/pullrequests/5/comments`) return send(200, { values: [{ content: { raw: 'Nice' }, user: { nickname: 'bob' }, created_on: '2026-01-01T01:00:00Z', inline: { path: 'b.txt', to: 1 } }, { deleted: true, content: { raw: 'gone' }, user: { nickname: 'bob' } }] })
      if (path0 === `${R}/pullrequests/5/commits`) return send(200, { values: [{ hash: 'c0ffee1234', message: 'Do it\n\nbody', author: { raw: 'Me <m@e>' }, date: '2026-01-01T00:00:00Z' }] })
      if (path0 === `${R}/pullrequests/5/diffstat`) return send(200, { values: [{ lines_added: 1, lines_removed: 0 }] })
      if (u === `${R}/pullrequests/5/diff`) return send(200, typeof diffOverride === 'string' ? diffOverride : 'diff --git a/b.txt b/b.txt\n', 'text/plain')
      const sm = e.method === 'GET' && u.match(/^\/2\.0\/repositories\/([^/]+\/[^/]+)\/src\/([^/]+)\/([^?]+)$/)
      if (sm) {
        if (e.accept !== '*/*') return send(406, { message: '*/* accept header required' })
        return serveFile(sm[1], sm[3], sm[2])
      }
      if (/\/commit\/\w+\/statuses/.test(path0)) return send(200, { values: [{ state: 'FAILED' }] })
      // pipelines (R15): one recent run, and run {aaaaaaaa-0000-0000-0000-000000000008} only by its id
      const bbRun = (uuid, n) => ({ uuid, build_number: n, state: { name: 'COMPLETED', result: { name: 'SUCCESSFUL' } }, target: { type: 'pipeline_ref_target', ref_name: 'feature', commit: { hash: HEAD_SHA } }, trigger: { name: 'PUSH' }, creator: meU, created_on: '2026-01-01T00:00:00Z', completed_on: '2026-01-01T00:05:00Z', duration_in_seconds: 300 })
      if (e.method === 'GET' && path0 === `${R}/pipelines/`) return send(200, { values: [bbRun('{aaaaaaaa-0000-0000-0000-000000000007}', 7)] })
      if (e.method === 'GET' && u === `${R}/pipelines/${encodeURIComponent('{aaaaaaaa-0000-0000-0000-000000000008}')}`) return send(200, bbRun('{aaaaaaaa-0000-0000-0000-000000000008}', 8))
    } else {
      const P = '/api/v4'
      const mr = { web_url: `${B}/group/sub/proj/-/merge_requests/3`, iid: 3, project_id: 42, title: 'MR', references: { full: 'group/sub/proj!3' }, author: { username: 'me' }, updated_at: '2026-01-01T00:00:00Z' }
      if (e.method === 'POST' && u === `${P}/projects/group%2Fsub%2Fproj/merge_requests`) return createExists ? send(409, { message: 'Another open merge request already exists for this source branch: !3' }) : send(201, mr)
      if (e.method === 'GET' && u.startsWith(`${P}/projects/group%2Fsub%2Fproj/merge_requests?`) && u.includes('source_branch=')) {
        const sp = new URL(u, B).searchParams
        if (sp.get('state') !== 'opened') return send(400, { message: 'bad query ' + u })
        return send(200, branchList(sp.get('source_branch'), sp.get('target_branch')))
      }
      if (u === `${P}/user`) return send(200, { username: 'me' })
      if (u.startsWith(`${P}/merge_requests?`) || u.startsWith(`${P}/projects/group%2Fsub%2Fproj/merge_requests?`)) return send(200, oldGitLab || [mr])
      if (u === `${P}/projects/42/merge_requests/3/changes?access_raw_diffs=true`) return send(200, diffOverride)
      if (u === `${P}/projects/42/merge_requests/3/changes`) {
        if (diffOverride && typeof diffOverride === 'object') return send(200, diffOverride)
        const srcProj = prHeadRepo === undefined ? 42 : prHeadRepo === null ? null : +prHeadRepo
        return send(200, { title: 'MR', description: 'D', source_branch: 'feature', target_branch: 'main', source_project_id: srcProj, changes: [{ old_path: 'a.txt', new_path: 'b.txt', diff: '@@ -1 +1 @@\n-a\n+b\n' }], diff_refs: { base_sha: 'b1000000', start_sha: 'a1000000', head_sha: HEAD_SHA } })
      }
      const fm = e.method === 'GET' && u.match(/^\/api\/v4\/projects\/([^/]+)\/repository\/files\/([^/]+)\/raw\?ref=([^&]+)$/)
      if (fm) return serveFile(fm[1], fm[2], fm[3])
      if (e.method === 'POST' && u === `${P}/projects/42/merge_requests/3/notes`) return send(201, { id: 1 })
      if (e.method === 'POST' && u === `${P}/projects/42/merge_requests/3/approve`) return send(201, {})
      if (e.method === 'PUT' && u === `${P}/projects/42/merge_requests/3/merge`) return send(200, { state: 'merged' })
      if (e.method === 'POST' && u === `${P}/projects/42/merge_requests/3/unapprove`) return send(404, { message: '404 Not Found' })
      if (e.method === 'POST' && u === `${P}/projects/42/merge_requests/3/discussions`) return send(201, { id: 'x' })
      if (u === `${P}/metadata`) return send(200, { enterprise: !CLI })
      if (u.startsWith(`${P}/projects/42/members/all?`)) return send(200, [{ id: 4, username: 'qa', name: 'Reviewer' }, { id: 5, username: 'blocked', state: 'blocked' }])
      if (e.method === 'PUT' && u === `${P}/projects/42/merge_requests/3` && e.body?.reviewer_ids) {
        const reviewers = e.body.reviewer_ids.slice(0, 1).map((id) => ({ id, username: 'qa' }))
        if (glReviewers) glReviewers = reviewers
        return send(200, { reviewers })
      }
      if (u === `${P}/projects/42/merge_requests/3`) return send(200, { head_pipeline: { status: 'success' }, title: 'MR', description: 'D', state: 'opened', author: { username: 'me' }, source_branch: 'feature', target_branch: 'main', sha: HEAD_SHA, reviewers: glReviewers || [{ id: 2, username: 'ann' }, { id: 3, username: 'bob' }], assignees: [], labels: ['x'], changes_count: '1' })
      if (u === `${P}/projects/42/merge_requests/3/approvals`) return send(200, { approvals_required: 1, approved_by: [{ user: { username: 'ann' } }] })
      if (u.startsWith(`${P}/projects/42/merge_requests/3/notes?`)) return send(200, [{ system: true, body: 'changed', author: { username: 'me' } }, { body: 'Nice', author: { username: 'bob' }, created_at: '2026-01-01T00:00:00Z', position: { new_path: 'b.txt', new_line: 1 } }])
      if (u.startsWith(`${P}/projects/42/merge_requests/3/commits`)) return send(200, [{ id: 'c0ffee1234', title: 'Do it', author_name: 'Me', created_at: '2026-01-01T00:00:00Z' }])
      if (u.startsWith(`${P}/projects/group%2Fsub%2Fproj/repository/commits/`)) return send(200, { last_pipeline: { status: 'failed', web_url: 'x' } })
      // pipelines (R15): pipeline 7 is in the recent list, pipeline 8 only by its id
      const GP = `${P}/projects/group%2Fsub%2Fproj`
      const pipe = (id, status) => ({ id, status, ref: 'feature', sha: HEAD_SHA, source: 'push', name: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:05:00Z', web_url: `${B}/group/sub/proj/-/pipelines/${id}`, user: { username: 'me' } })
      if (e.method === 'GET' && u.startsWith(`${GP}/pipelines?`)) return send(200, [pipe(7, 'failed')])
      if (e.method === 'GET' && u === `${GP}/pipelines/8`) return send(200, pipe(8, 'success'))
      if (e.method === 'GET' && u.startsWith(`${GP}/pipelines/7/jobs`)) return send(200, [{ id: 9, name: 'build', stage: 'test', status: 'failed', web_url: `${B}/group/sub/proj/-/jobs/9` }])
      if (e.method === 'GET' && u === `${GP}/jobs/9/trace`) return send(200, 'building\nerror: boom\n', 'text/plain')
      if (e.method === 'POST' && u === `${GP}/pipelines/7/retry`) return send(201, {})
    }
    send(404, { message: 'no route ' + u })
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
// GitHub's signed storage for job logs and artifacts: another origin, which must never see the login
const blobSeen = []
const blob = http.createServer((rq, rs) => {
  blobSeen.push({ url: rq.url, auth: rq.headers.authorization, pt: rq.headers['private-token'] })
  rs.writeHead(200, { 'Content-Type': 'text/plain' })
  rs.end('building\nerror: boom\n')
})
await new Promise((r) => blob.listen(0, '127.0.0.1', r))
const blobPort = blob.address().port
// Only this host has a login. Otherwise the implied GitHub inbox returns the same PR URL under a different host.
if (!CLI) fs.appendFileSync(gcfg, `[credential "http://127.0.0.1:${port}"]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n`)
process.env.GITX_API_BASE = KIND === 'github' ? `http://127.0.0.1:${port}` : KIND === 'bitbucket' ? `http://127.0.0.1:${port}/2.0` : `http://127.0.0.1:${port}/api/v4`

// ---- repo: pushed to a local bare remote, then the remote URL points at the fake server ----
const bare = path.join(W, 'remote.git')
const repo = path.join(W, 'repo')
g(W, 'init', '--bare', bare)
g(W, 'init', repo)
fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
g(repo, 'add', '.')
g(repo, 'commit', '-m', 'first')
g(repo, 'remote', 'add', 'origin', bare)
g(repo, 'push', '-u', 'origin', 'main')
g(repo, 'switch', '-c', 'feature')
fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n')
g(repo, 'add', '.')
g(repo, 'commit', '-m', 'Add b')
g(repo, 'push', '-u', 'origin', 'feature')
const remotePath = { github: 'o/r', bitbucket: 'ws/repo' }[KIND] || 'group/sub/proj'
g(repo, 'remote', 'set-url', 'origin', `http://127.0.0.1:${port}/${remotePath}.git`)

/** One open merge request in the service's own shape, as its list query answers it. */
const mrRaw = ({ n, source = 'feature', target = 'main', author = 'dev', draft = false, created = '2026-02-01T00:00:00Z' }) => {
  const B = `http://127.0.0.1:${port}`
  if (KIND === 'github') return { html_url: `${B}/o/r/pull/${n}`, number: n, title: `PR ${n}`, state: 'open', user: { login: author }, created_at: created, updated_at: created, draft, head: { ref: source }, base: { ref: target, repo: { full_name: 'o/r' } } }
  if (KIND === 'bitbucket') return { id: n, title: `PR ${n}`, state: 'OPEN', author: { uuid: author === 'me' ? '{me-1}' : '{dev-1}', nickname: author }, source: { branch: { name: source } }, destination: { branch: { name: target }, repository: { full_name: 'ws/repo' } }, links: { html: { href: `${B}/ws/repo/pull-requests/${n}` } }, created_on: created, updated_on: created, draft }
  return { web_url: `${B}/group/sub/proj/-/merge_requests/${n}`, iid: n, project_id: 42, title: `MR ${n}`, state: 'opened', references: { full: `group/sub/proj!${n}` }, author: { username: author }, created_at: created, updated_at: created, draft, source_branch: source, target_branch: target }
}

// ---- worker with a fake Orca ----
// HTTP tests have no CLI. Only the CLI child uses stand-ins and has no saved Git login.
process.env.GIT_CONTROL_ORCA_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.GIT_CONTROL_GH_BIN = path.join(W, 'no-gh')
process.env.GIT_CONTROL_GLAB_BIN = path.join(W, 'no-glab')
const cliLog = path.join(W, 'cli.log')
if (CLI) Object.assign(process.env, { GIT_CONTROL_GH_BIN: path.join(ROOT, 'fake-forge-cli.mjs'), GIT_CONTROL_GLAB_BIN: path.join(ROOT, 'fake-forge-cli.mjs'), FAKE_FORGE_KIND: KIND, FAKE_FORGE_URL: `http://127.0.0.1:${port}`, FAKE_FORGE_CLI_LOG: cliLog, FAKE_FORGE_CLI_HOST_LOG: path.join(W, 'cli-host.log') })
const handlers = {}
let scanFolders = '' // the Scan folders setting, for reviews.checkout only
// the plugin's storage, for the one key a restarted worker reads its hosts' facts from (every other key stays absent)
const kept = new Map()
const FACTS = 'forge.facts'
const hostCall = async (m, a) =>
  m === 'settings.get' && scanFolders ? { settings: { scanFolders } }
    : m === 'storage.get' && a?.key === FACTS ? { value: kept.get(FACTS) }
      : m === 'storage.set' && a?.key === FACTS ? (kept.set(FACTS, structuredClone(a.value)), {}) : {}
const orca = { panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: (m) => m === 'storage.get' || m === 'storage.set', call: hostCall }, commands: { register() {} }, events: { on() {} }, log() {} }
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(mod)(orca)
const call = (n, a) => handlers[n](a)
const callFull = async (n, a) => {
  const out = await call(n, a)
  if (!out || typeof out !== 'object' || !out.__parts) return out
  let text = out.part
  for (let index = 1; index < out.__parts.count; index++) text += (await call('answer.part', { id: out.__parts.id, index })).part
  return JSON.parse(text)
}
const op = (o, args = {}) => handlers.git({ op: o, repo, args })

if (CLI) {
  branchMrs = [mrRaw({ n: 11 })]
  const r = await call('mr.branch', { repo }).catch((e) => ({ items: [], failed: e.message }))
  const asked = fs.existsSync(cliLog) ? fs.readFileSync(cliLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((a) => a[0] === 'api') : []
  ok(r.items.length === 1 && r.items[0].via === 'cli' && r.items[0].number === 11 && r.failed === false && asked.some((a) => a.at(-1).includes('feature') && /pulls|merge_requests/.test(a.at(-1))), 'mr.branch through the command-line tool', JSON.stringify([r, asked]))
  // reviews.diff and reviews.fileText through gh / glab
  const cliItem =
    KIND === 'github'
      ? { provider: 'github', host: `127.0.0.1:${port}`, protocol: 'http', url: `http://127.0.0.1:${port}/o/r/pull/7`, number: 7, repo: 'o/r', via: 'cli' }
      : { provider: 'gitlab', host: `127.0.0.1:${port}`, protocol: 'http', url: `http://127.0.0.1:${port}/group/sub/proj/-/merge_requests/3`, number: 3, projectId: 42, repo: 'group/sub/proj', via: 'cli' }
  if (KIND === 'gitlab') {
    const { people: members, singleReviewer } = await call('reviews.members', cliItem)
    ok(singleReviewer === true, 'GitLab Community Edition identifies the single reviewer limit')
    log.length = 0
    const refused = await call('reviews.setReviewers', { ...cliItem, previous: [2, 3], ids: [3, 4] }).then(() => false, () => true)
    ok(refused && !log.some((e) => e.method === 'PUT'), 'a second reviewer is blocked before a Community Edition write')
    await call('reviews.setReviewers', { ...cliItem, previous: [2, 3], ids: [4] })
    ok(members[0]?.username === 'qa' && log.at(-1).method === 'PUT' && log.at(-1).body?.reviewer_ids?.[0] === 4, 'glab reads members and sends reviewer IDs as JSON')
  }
  if (KIND === 'gitlab') {
    // issue #22: glab api takes a host with a port from GITLAB_HOST (its --hostname refuses one);
    // a host without a port is still passed with --hostname
    const hostLog = path.join(W, 'cli-host.log')
    const apiCalls = () => fs.readFileSync(hostLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((c) => c.args[0] === 'api')
    fs.writeFileSync(hostLog, '')
    const withPort = await call('reviews.members', cliItem).catch((e) => ({ failed: e.message }))
    const portCalls = apiCalls()
    ok(withPort.people?.length > 0 && portCalls.length > 0 && portCalls.every((c) => !c.args.includes('--hostname') && c.GITLAB_HOST === `127.0.0.1:${port}`), 'glab api gets a host with a port through GITLAB_HOST', JSON.stringify([withPort, portCalls]))
    fs.writeFileSync(hostLog, '')
    await call('reviews.members', { ...cliItem, host: 'gitlab.example.com', protocol: 'https', url: 'https://gitlab.example.com/group/sub/proj/-/merge_requests/3' }).catch(() => null)
    const plainCalls = apiCalls()
    ok(plainCalls.length > 0 && plainCalls.every((c) => c.args[c.args.indexOf('--hostname') + 1] === 'gitlab.example.com' && c.args.includes('--hostname') && c.GITLAB_HOST === null), 'glab api keeps --hostname for a host without a port', JSON.stringify(plainCalls))
  }
  prHeadRepo = FORK_REPO
  const cdFork = await call('reviews.diff', cliItem)
  ok(cdFork.cut === false && cdFork.head?.sha === HEAD_SHA && cdFork.head?.repo === FORK_REPO && cdFork.head?.pinned === (KIND === 'gitlab'), 'cli reviews.diff fork head', JSON.stringify(cdFork.head))
  prHeadRepo = null
  const cdGone = await call('reviews.diff', cliItem)
  ok(cdGone.head?.sha === HEAD_SHA && cdGone.head?.repo === null, 'cli reviews.diff gone fork head.repo is null', JSON.stringify(cdGone.head))
  prHeadRepo = undefined
  fs.writeFileSync(cliLog, '')
  log.length = 0
  const cft = await call('reviews.fileText', { ...cliItem, path: SPECIAL_PATH, head: { sha: HEAD_SHA, repo: BASE_REPO } })
  const cliCalls = fs.readFileSync(cliLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const rawHeaderOk = KIND !== 'github' || cliCalls.some((a) => a[0] === 'api' && a.includes('-H') && a.includes('Accept: application/vnd.github.raw+json'))
  ok(cft.text === 'line1\nline2\n' && cft.bytes === 12 && cft.id === hashObject(Buffer.from('line1\nline2\n')) && rawHeaderOk && log.length === 1 && log[0].url.includes(SPECIAL_ENC) && log[0].url.includes(`ref=${HEAD_SHA}`), 'cli reviews.fileText content, raw header and encoding', JSON.stringify([cft, cliCalls, log.map((x) => x.url)]))
  // 404 on base -> retry on fork
  log.length = 0
  const cfk = await call('reviews.fileText', { ...cliItem, path: 'fork.txt', head: { sha: HEAD_SHA, repo: FORK_REPO } })
  ok(cfk.text === 'from fork\n' && log.length === 2 && log[0].url.includes(BASE_REPO) && log[1].url.includes(FORK_REPO), 'cli reviews.fileText 404 falls back to fork', JSON.stringify([cfk, log.map((x) => x.url)]))
  // non-404 error must not retry on fork
  log.length = 0
  const ce5 = await call('reviews.fileText', { ...cliItem, path: 'err500.txt', head: { sha: HEAD_SHA, repo: FORK_REPO } }).then(() => null, (e) => e)
  ok(ce5 && /500|Internal boom/.test(ce5.message) && log.length === 1, 'cli reviews.fileText non-404 is not retried on fork', JSON.stringify([ce5?.message, log.map((x) => x.url)]))
  // HTTP 500 whose message mentions "404.txt" must not be mistaken for HTTP 404
  log.length = 0
  const ce5404 = await call('reviews.fileText', { ...cliItem, path: '404.txt', head: { sha: HEAD_SHA, repo: FORK_REPO } }).then(() => null, (e) => e)
  ok(ce5404 && /500|404\.txt/.test(ce5404.message) && log.length === 1, 'cli reviews.fileText HTTP 500 mentioning 404.txt is not retried on fork', JSON.stringify([ce5404?.message, log.map((x) => x.url)]))
  // 3 MB response stops past 2 MB
  const cbig = await call('reviews.fileText', { ...cliItem, path: 'huge.txt', head: { sha: HEAD_SHA, repo: BASE_REPO } })
  ok(cbig.tooLarge === true && !('text' in cbig), 'cli reviews.fileText 3 MB gives tooLarge', JSON.stringify(cbig))
  console.log(`${KIND}: ${fails ? fails + ' failed' : 'all passed'}`)
  process.exit(fails ? 1 : 0)
}

try {
  // mr.info
  const info = await call('mr.info', { repo, target: 'main' })
  ok(info.kind === KIND && info.path === remotePath && info.host === `127.0.0.1:${port}` && info.protocol === 'http', 'mr.info remote parsed', JSON.stringify(info))
  ok(info.tools.gitLogin === true && info.tools.via === 'git' && info.tools.signedIn === false, 'mr.info tools.gitLogin', JSON.stringify(info.tools))
  ok(!info.needsPush, 'no push needed')
  // web fallback
  const web = await call('mr.create', { repo, target: 'main', title: 'Hello', body: 'Body', web: true })
  ok(KIND === 'github' ? web.url.includes(`/${remotePath}/compare/main...feature?`) : KIND === 'bitbucket' ? web.url.endsWith(`/${remotePath}/pull-requests/new?source=feature&dest=main`) : web.url.includes(`/${remotePath}/-/merge_requests/new?`), 'web url', web.url)
  // create via git login
  log.length = 0
  const cr = await call('mr.create', { repo, target: 'main', title: 'Hello', body: 'Body', draft: true })
  const post = log.find((x) => x.method === 'POST')
  ok(cr.created && cr.number === ({ github: 7, bitbucket: 5 }[KIND] ?? 3) && cr.via === 'git' && /^http/.test(cr.url), 'create result', JSON.stringify(cr))
  if (KIND === 'github') {
    ok(post.auth === 'Bearer TESTTOKEN' && post.ua === 'git-control' && post.accept === 'application/vnd.github+json', 'github headers')
    ok(JSON.stringify(post.body) === JSON.stringify({ title: 'Hello', body: 'Body', head: 'feature', base: 'main', draft: true }), 'github body', JSON.stringify(post.body))
  } else if (KIND === 'bitbucket') {
    const posts = log.filter((x) => x.method === 'POST')
    ok(posts.length === 1 && /^Basic /.test(posts[0].auth || ''), 'bitbucket: Basic user:token, one request', JSON.stringify(posts))
    ok(JSON.stringify(post.body) === JSON.stringify({ title: 'Hello', description: 'Body', source: { branch: { name: 'feature' } }, destination: { branch: { name: 'main' } }, draft: true }), 'bitbucket body', JSON.stringify(post.body))
  } else {
    const posts = log.filter((x) => x.method === 'POST')
    // earlier calls found that this host takes PRIVATE-TOKEN (Bearer was refused once): sent that way at once
    ok(posts.length === 1 && posts[0].pt === 'TESTTOKEN' && !posts[0].auth, 'PRIVATE-TOKEN remembered: one request, no refused Bearer first', JSON.stringify(posts))
    if (!CLI) {
      // a restarted worker knows it too: kept in the plugin's storage, without the token
      const facts = kept.get(FACTS)
      ok(Object.values(facts?.auth || {}).includes('pat') && !JSON.stringify(facts).includes('TESTTOKEN'), 'how the host takes its token is kept, never the token', JSON.stringify(facts))
      const users = { 'git|https|other.example': 'reviewer' }
      kept.set(FACTS, { auth: { ...facts.auth, 'https://other.example': 'pat' }, users })
      const again = {}
      const restarted = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href + '?restarted')
      frozenActivate(restarted)({ ...orca, panels: { handle: (n, f) => (again[n] = f), post() {} } })
      log.length = 0
      await again['mr.create']({ repo, target: 'main', title: 'Again', body: 'Body' })
      ok(log.length > 0 && log.every((x) => x.pt === 'TESTTOKEN' && !x.auth), 'after a restart the first request is sent the way the host takes it', JSON.stringify(log.map((x) => [x.method, x.url, !!x.auth, !!x.pt])))

      await again['reviews.list']({ repo })
      const saved = kept.get(FACTS)
      ok(saved.users[`git|http|${info.host}`] === 'me' && saved.users['git|https|other.example'] === 'reviewer' && saved.auth['https://other.example'] === 'pat', 'saving a new user keeps the other host’s facts')

      // Setup during activation must keep other facts and must not let a late read restore the cleared style.
      const cold = {}
      let release
      const loading = new Promise((resolve) => { release = resolve })
      const setup = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href + '?setup')
      frozenActivate(setup)({
        ...orca, panels: { handle: (n, f) => (cold[n] = f), post() {} },
        host: { ...orca.host, call: (m, a) => m === 'storage.get' && a.key === FACTS ? loading : hostCall(m, a) }
      })
      const clearing = cold['reviews.setup']({ step: 'glab-login', host: info.host })
      await new Promise((resolve) => setImmediate(resolve)) // let setup reach the pending storage read
      release({ value: saved })
      await clearing
      const cleared = kept.get(FACTS)
      ok(!Object.keys(cleared.auth).length && cleared.users['git|https|other.example'] === 'reviewer', 'setup waits for stored facts and keeps other users')
      log.length = 0
      await cold['mr.create']({ repo, target: 'main', title: 'After setup', body: 'Body' })
      ok(log[0]?.auth === 'Bearer TESTTOKEN' && log.some((x) => x.pt === 'TESTTOKEN'), 'a late load cannot undo setup')
    }
    ok(JSON.stringify(posts[posts.length - 1].body) === JSON.stringify({ source_branch: 'feature', target_branch: 'main', title: 'Draft: Hello', description: 'Body' }), 'gitlab body', JSON.stringify(posts[posts.length - 1].body))
  }
  // denied
  deny = true
  const err = await call('mr.create', { repo, target: 'main', title: 'Hello', body: '' }).then(() => null, (e) => e)
  // 401: GitHub and GitLab say the login expired, to sign in again (not a missing scope); Bitbucket keeps its text
  const expired = KIND === 'bitbucket' ? /refused the saved Git login \(HTTP 401/ : /saved Git login .* refused \(HTTP 401.*expired or was revoked\. Sign in again\.$/
  ok(err && expired.test(err.message) && !(KIND !== 'bitbucket' && /scope/.test(err.message)) && err.data?.kind === 'git-login-denied' && err.status === 401, '401 → the login expired, sign in again', err?.message)
  // the inbox: a login that expired is not signed in, so the page offers Sign in (as Bitbucket's refused login)
  const expiredInbox = await call('reviews.list', { repo, fresh: true })
  const expiredProv = expiredInbox.providers.find((p) => p.host === `127.0.0.1:${port}`)
  ok(expiredProv && expiredProv.signedIn === false && expiredProv.via === null && !expiredInbox.errors?.some((x) => x.includes(`127.0.0.1:${port}`)), '401 in the inbox → not signed in, no error line', JSON.stringify([expiredProv, expiredInbox.errors]))
  // 403 stays a refusal for this (a missing scope), and the provider stays signed in
  deny = 403
  const err403 = await call('mr.create', { repo, target: 'main', title: 'Hello', body: '' }).then(() => null, (e) => e)
  ok(err403 && (KIND === 'bitbucket' ? /refused the saved Git login \(HTTP 403/ : /saved Git login .* not allowed to do this \(HTTP 403.*It may lack the API scope/).test(err403.message) && err403.data?.kind === 'git-login-denied' && err403.status === 403, '403 → the missing-scope text, as before', err403?.message)
  if (KIND !== 'bitbucket') {
    const scoped = await call('reviews.list', { repo, fresh: true })
    const scopedProv = scoped.providers.find((p) => p.host === `127.0.0.1:${port}`)
    ok(scopedProv?.signedIn === true && scoped.errors?.some((x) => x.includes('HTTP 403')), '403 in the inbox → still signed in, the error shown', JSON.stringify([scopedProv, scoped.errors]))
  }
  deny = false
  ok(!JSON.stringify(err?.message || '').includes('TESTTOKEN'), 'token not leaked')
  // inbox
  const inbox = await call('reviews.list', { repo, fresh: true }) // fresh: the reads above (a refused login) are not the answer now
  const prov = inbox.providers.find((p) => p.host === `127.0.0.1:${port}`)
  ok(prov && prov.via === 'git' && prov.signedIn, 'inbox provider via git', JSON.stringify(inbox.providers))
  const it = inbox.items.find((x) => x.host === `127.0.0.1:${port}`)
  ok(it && (KIND === 'bitbucket' ? ['review', 'mine', 'repo'] : ['review', 'assigned', 'mine', 'repo']).every((r) => it.roles.includes(r)), 'inbox roles', JSON.stringify(inbox))
  if (KIND === 'bitbucket') {
    ok(it.provider === 'bitbucket' && it.number === 5 && it.repo === 'ws/repo' && it.source === 'feature' && it.target === 'main' && it.author === 'me', 'bitbucket item fields', JSON.stringify(it))
    ok(it.approvedCount === 1 && it.myApproved === false && it.canMerge === true, 'bitbucket approvals and permission', JSON.stringify([it.approvedCount, it.myApproved, it.canMerge]))
  }
  ok(inbox.items.every((x) => x.host === prov.host), 'only the test host supplies inbox items')
  ok(it?.ci === 'passed', 'inbox item CI', it?.ci)
  ok(it?.me === 'me' && typeof it.approvedCount === 'number', 'inbox item knows me and approvals', JSON.stringify([it?.me, it?.approvedCount, it?.myApproved]))
  if (KIND === 'gitlab') {
    // issue #21: GitLab 10.x answers without references.full; the project comes from web_url, in the
    // older form (no /-/) too; a missing or foreign link gives no project rather than a wrong one
    const B = `http://127.0.0.1:${port}`
    const old = (iid, web_url) => ({ ...mr0, iid, web_url, references: null })
    const mr0 = { iid: 3, project_id: 42, title: 'MR', state: 'opened', author: { username: 'me' }, updated_at: '2026-01-01T00:00:00Z', source_branch: 'feature', target_branch: 'main' }
    oldGitLab = [
      old(3, `${B}/group/sub/proj/merge_requests/3`),
      { ...old(4, `${B}/a.b/c-d/e_f/-/merge_requests/4/`), project_id: 43 },
      { ...old(5, `${B}/team/%E5%B0%8F-app/merge_requests/5`), project_id: 44 },
      { ...old(6, 'not a link'), project_id: 45 },
      { ...old(7, undefined), project_id: 46 },
      { ...old(8, `${B}/solo/merge_requests/8`), project_id: 47 },
      { ...old(9, `${B}/team/app/-/issues/9`), project_id: 48 },
      { ...old(10, `${B}/team/%2Fetc/merge_requests/10`), project_id: 49 }
    ]
    const ol = await call('reviews.list', { repo, fresh: true })
    oldGitLab = null
    const byN = new Map(ol.items.filter((x) => x.host === `127.0.0.1:${port}`).map((x) => [x.number, x]))
    const repoOf = (n) => byN.get(n)?.repo
    ok(repoOf(3) === 'group/sub/proj' && byN.get(3).roles.includes('repo'), 'old GitLab: the project from a link without /-/', JSON.stringify(byN.get(3)))
    ok(repoOf(4) === 'a.b/c-d/e_f', 'old GitLab: nested groups from a link with /-/', repoOf(4))
    ok(repoOf(5) === 'team/小-app', 'old GitLab: encoded characters are decoded', repoOf(5))
    ok([6, 7, 8, 9, 10].every((n) => byN.has(n) && repoOf(n) === ''), 'old GitLab: a missing or odd link gives no project', JSON.stringify([6, 7, 8, 9, 10].map((n) => [n, repoOf(n)])))
  }
  // review actions
  for (const action of ['approve', 'changes', 'comment']) {
    log.length = 0
    const r = await call('reviews.act', { ...it, action, body: action === 'approve' ? '' : 'Looks off' }).catch((e) => e)
    ok(r?.ok, `review ${action}`, r?.message)
    if (KIND === 'github') ok(log.find((x) => x.url.endsWith('/reviews'))?.body?.event === { approve: 'APPROVE', changes: 'REQUEST_CHANGES', comment: 'COMMENT' }[action], `github ${action} event`)
    if (KIND === 'bitbucket') {
      const sent = log.filter((x) => x.method !== 'GET').map((x) => `${x.method} ${x.url.replace(/^.*\/pullrequests\/5/, '')}`)
      const want = { approve: ['POST /approve'], changes: ['POST /comments', 'DELETE /approve', 'POST /request-changes'], comment: ['POST /comments'] }[action]
      ok(JSON.stringify(sent) === JSON.stringify(want), `bitbucket ${action} calls`, JSON.stringify(sent))
    }
  }
  // merge with options; GitLab: revoke approval too
  log.length = 0
  const mg = await call('reviews.act', { ...it, action: 'merge', options: { squash: true, removeSource: true } }).catch((e) => e)
  ok(mg?.ok && mg.state === 'merged', 'merge', mg?.message)
  const put = log.find((x) => x.method === 'PUT')
  if (KIND === 'github') {
    ok(put?.url === '/repos/o/r/pulls/7/merge' && put.body?.merge_method === 'squash' && put.body?.sha === HEAD_SHA, 'github merge request', JSON.stringify(put))
    ok(log.some((x) => x.method === 'DELETE' && x.url === '/repos/o/r/git/refs/heads/feature'), 'github deletes the head branch')
    const un = await call('reviews.act', { ...it, action: 'unapprove' }).then(() => null, (e) => e)
    ok(un && /GitHub does not let you take back/.test(un.message), 'github revoke explains')
  } else if (KIND === 'bitbucket') {
    const mpost = log.find((x) => x.method === 'POST' && x.url.endsWith('/merge'))
    ok(JSON.stringify(mpost?.body) === JSON.stringify({ type: 'pullrequest_merge_parameters', merge_strategy: 'squash', close_source_branch: true }), 'bitbucket merge request', JSON.stringify(mpost))
    log.length = 0
    const un = await call('reviews.act', { ...it, action: 'unapprove' }).catch((e) => e)
    ok(un?.ok && log.some((x) => x.method === 'DELETE' && x.url.endsWith('/pullrequests/5/approve')), 'bitbucket takes back an approval', un?.message)
  } else {
    // the merge request's own settings are made to match first, then it is merged with them
    const upd = log.find((x) => x.method === 'PUT' && x.url.endsWith('/merge_requests/3'))
    const mput = log.find((x) => x.method === 'PUT' && x.url.endsWith('/merge_requests/3/merge'))
    ok(!upd || (upd.body?.remove_source_branch === true && upd.body?.squash === true), 'gitlab: its own settings follow the choice', JSON.stringify(upd))
    ok(mput && mput.body?.squash === true && mput.body?.should_remove_source_branch === true && !mput.body.merge_when_pipeline_succeeds, 'gitlab merge request', JSON.stringify(mput))
    log.length = 0
    await call('reviews.act', { ...it, action: 'merge', options: { auto: true } }).catch(() => null)
    ok(log.find((x) => x.method === 'PUT')?.body?.merge_when_pipeline_succeeds === true, 'gitlab auto-merge flag')
  }
  const noText = await call('reviews.act', { ...it, action: 'changes', body: '' }).then(() => null, (e) => e)
  ok(noText && /comment first/.test(noText.message), 'changes requires text')
  // the detail page: description, reviewers with their state, approvals, comments, commits
  const det = await call('reviews.detail', it)
  ok(!det.commentsUnavailable, 'comments read: not marked unavailable')
  failComments = true
  const detDown = await call('reviews.detail', it).catch((e) => e)
  failComments = false
  if (KIND !== 'gitlab') ok(detDown?.commentsUnavailable === true, 'a failed comment read is reported, so a refresh keeps the shown comments', JSON.stringify(detDown?.comments ?? detDown?.message))
  ok(det.title && det.source === 'feature' && det.target === 'main', 'detail basics', JSON.stringify([det.title, det.source, det.target]))
  ok(det.commits.length === 1 && det.commits[0].subject === 'Do it' && det.commits[0].sha === 'c0ffee1234', 'detail commits', JSON.stringify(det.commits))
  const ann = det.reviewers.find((x) => x.name === 'ann')
  ok(ann?.state === 'approved', 'reviewer state from the latest review', JSON.stringify(det.reviewers))
  ok(det.approvals.given === 1, 'approvals given', JSON.stringify(det.approvals))
  ok(det.me === 'me' && det.merge && typeof det.merge.ready === 'boolean', 'detail merge info', JSON.stringify([det.me, det.merge]))
  if (KIND === 'github') {
    ok(!det.reviewers.some((x) => x.name === 'bob'), 'a comment-only review is not a reviewer state', JSON.stringify(det.reviewers))
    ok(det.comments.some((c) => c.file === 'x.js' && c.line === 4) && det.comments.some((c) => c.kind === 'changes'), 'github comments (line + review)', JSON.stringify(det.comments))
  } else if (KIND === 'bitbucket') {
    ok(det.reviewers.find((x) => x.name === 'bob')?.state === 'pending' && det.body === 'D' && det.headSha === HEAD_SHA && det.stats.add === 1, 'bitbucket waiting reviewer, body, head, stats', JSON.stringify([det.reviewers, det.body, det.headSha, det.stats]))
    ok(det.comments.length === 1 && det.comments[0].file === 'b.txt' && det.comments[0].line === 1, 'bitbucket comments without deleted ones', JSON.stringify(det.comments))
    ok(det.commits[0].author === 'Me', 'bitbucket commit author from raw', JSON.stringify(det.commits))
  } else {
    ok(det.approvals.required === 1 && det.reviewers.find((x) => x.name === 'bob')?.state === 'pending', 'gitlab approvals and waiting reviewer', JSON.stringify([det.approvals, det.reviewers]))
    ok(log.some((e) => e.url.includes('/notes?sort=desc&order_by=created_at')), 'GitLab includes the latest notes even with more than one page')
    ok(det.reviewers[0].id === 2, 'assigned reviewers keep their GitLab IDs')
    const { people, singleReviewer } = await call('reviews.members', { ...it, query: 'qa' })
    ok(singleReviewer === false && people.length === 1 && people[0].id === 4 && log.some((e) => e.url.includes('query=qa')), 'allow multiple reviewers on other editions and omit blocked accounts')
    log.length = 0
    for (const ids of [[4], []]) {
      await call('reviews.setReviewers', { ...it, previous: [2, 3], ids })
      const write = log.at(-1)
      ok(write.method === 'PUT' && write.url.endsWith('/projects/42/merge_requests/3') && JSON.stringify(write.body) === JSON.stringify({ reviewer_ids: ids }), 'set only the requested reviewers: ' + ids)
    }
    const partial = await call('reviews.setReviewers', { ...it, previous: [2, 3], ids: [4, 3] }).catch((e) => e)
    ok(partial.partial && partial.reviewers?.[0]?.id === 4 && partial.reviewers.length === 1, 'report the reviewer GitLab kept after partial acceptance')
    // two saves at once from the same list: the second must see the first one's write and refuse
    glReviewers = [{ id: 2, username: 'ann' }, { id: 3, username: 'bob' }]
    const both = await Promise.allSettled([call('reviews.setReviewers', { ...it, previous: [2, 3], ids: [4] }), call('reviews.setReviewers', { ...it, previous: [2, 3], ids: [5] })])
    glReviewers = null
    ok(both.filter((r) => r.status === 'fulfilled').length === 1, 'concurrent reviewer saves: one wins, the other is refused', JSON.stringify(both.map((r) => r.status)))
    log.length = 0
    for (const args of [{ ids: [0], previous: [2, 3] }, { previous: [2, 3] }, { ids: [], previous: [3] }]) {
      const rejected = await call('reviews.setReviewers', { ...it, ...args }).then(() => false, () => true)
      ok(rejected && !log.some((e) => e.method === 'PUT'), 'invalid or stale reviewer edit does not write', JSON.stringify(args))
    }
    ok(det.comments.length === 1 && det.comments[0].file === 'b.txt', 'gitlab notes without system notes', JSON.stringify(det.comments))
  }
  // diff + line comment + whole file content
  const d = await call('reviews.diff', it)
  ok(d.diff.includes('diff --git') && d.cut === false && Array.isArray(d.cutFiles) && d.cutFiles.length === 0 && d.head?.sha === HEAD_SHA && d.head?.repo === BASE_REPO && d.head?.pinned === (KIND === 'gitlab'), 'reviews.diff returns diff, cut, cutFiles and head', JSON.stringify(d))
  // 1,500,001-char diff sets cut: true and survives answer.part chunking
  diffOverride =
    KIND === 'gitlab'
      ? { title: 'MR', description: 'D', source_branch: 'feature', target_branch: 'main', source_project_id: 42, changes: [{ old_path: 'x.txt', new_path: 'x.txt', diff: '@@ -1 +1 @@\n+' + 'a'.repeat(1_500_001) }], diff_refs: { base_sha: 'b1000000', start_sha: 'a1000000', head_sha: HEAD_SHA } }
      : 'diff --git a/x b/x\n' + 'a'.repeat(1_500_001)
  const bigD = await callFull('reviews.diff', it)
  diffOverride = null
  ok(bigD.cut === true && bigD.diff.length === 1_500_000 && bigD.head?.sha === HEAD_SHA, 'reviews.diff over 1,500,000 chars sets cut: true (chunked)', JSON.stringify({ cut: bigD.cut, len: bigD.diff.length, head: bigD.head }))
  if (KIND === 'gitlab') {
    diffOverride = { title: 'MR', description: 'D', source_branch: 'feature', target_branch: 'main', source_project_id: 42, overflow: true, changes: [{ old_path: 'a.txt', new_path: 'a.txt', diff: '@@ -1 +1 @@\n-a\n+b\n' }], diff_refs: { base_sha: 'b1000000', start_sha: 'a1000000', head_sha: HEAD_SHA } }
    const ov = await call('reviews.diff', it)
    ok(ov.cut === true, 'gitlab overflow sets cut: true', JSON.stringify(ov))
    diffOverride = {
      title: 'MR',
      description: 'D',
      source_branch: 'feature',
      target_branch: 'main',
      source_project_id: 42,
      overflow: false,
      changes: [
        { old_path: 'new.txt', new_path: 'new.txt', new_file: true, diff: '@@ -0,0 +1 @@\n+hi\n' },
        { old_path: 'mid-big.txt', new_path: 'mid-big.txt', too_large: true, diff: '' },
        { old_path: 'mid-col.txt', new_path: 'mid-col.txt', collapsed: true, diff: '' },
        { old_path: 'del.txt', new_path: 'del.txt', deleted_file: true, diff: '@@ -1 +0,0 @@\n-bye\n' },
        { old_path: 'old-only.txt', new_path: 'new-only.txt', renamed_file: true, diff: '' },
        { old_path: 'dir/q"b\\c\té.txt', new_path: 'dir/q"b\\c\té.txt', diff: '@@ -1 +1 @@\n-1\n+2\n' }
      ],
      diff_refs: { base_sha: 'b1000000', start_sha: 'a1000000', head_sha: HEAD_SHA }
    }
    const gl = await call('reviews.diff', it)
    const patchInput = { ...it, head: gl.head, diffRefs: gl.diffRefs, path: 'mid-col.txt' }
    ok(JSON.stringify(gl.collapsedFiles) === '["mid-col.txt"]' && gl.diffRefs?.base_sha === 'b1000000', 'only recoverable GitLab files advertise a pinned patch')
    const rawRefs = diffOverride.diff_refs
    diffOverride = { diff_refs: { ...rawRefs, base_sha: 'cafebabe' }, changes: [] }
    const pinned = { ...patchInput, diffRefs: { ...rawRefs, base_sha: 'deadbeef' } }
    log.length = 0
    const stale = await call('reviews.filePatch', pinned).catch((e) => e)
    await call('reviews.filePatch', pinned).catch(() => {})
    ok(stale.changed && log.length === 1, 'a changed merge base blocks recovery without repeated downloads')
    diffOverride = { changes: [{ diff: 'x'.repeat(16 * 1024 * 1024) }] }
    const oversized = { ...patchInput, diffRefs: { ...rawRefs, base_sha: 'deadcafe' } }
    log.length = 0
    const large = await call('reviews.filePatch', oversized).catch((e) => e)
    await call('reviews.filePatch', oversized).catch(() => {})
    ok(large.tooLarge && log.length === 1, 'an oversized raw response stays cut without repeated downloads')
    diffOverride = { diff_refs: rawRefs, changes: [
      { new_path: 'first.txt', new_file: true, diff: '@@ -0,0 +1 @@\n+' + 'x'.repeat(1_550_000) },
      { new_path: 'mid-col.txt', new_file: true, diff: '@@ -0,0 +1 @@\n+restored' },
      { new_path: 'last.txt', diff: '@@ -1 +1 @@\n-before\n+after' }
    ] }
    log.length = 0
    const [restored, last] = await Promise.all([patchInput, { ...patchInput, path: 'last.txt' }].map((a) => call('reviews.filePatch', a)))
    ok(restored.diff.endsWith('+restored') && restored.diff.length < 200 && last.diff.endsWith('+after') &&
      log.filter((r) => r.url.endsWith('access_raw_diffs=true')).length === 1, 'concurrent selections share one raw diff and receive only their own patch beyond the panel cap')
    diffOverride = null
    ok(gl.cut === false && JSON.stringify(gl.cutFiles) === JSON.stringify(['mid-big.txt', 'mid-col.txt']), 'gitlab too_large and collapsed listed in cutFiles while cut stays false', JSON.stringify([gl.cut, gl.cutFiles]))
    ok(
      gl.diff.includes('new file mode 100644\n--- /dev/null\n+++ b/new.txt') &&
        gl.diff.includes('deleted file mode 100644\n--- a/del.txt\n+++ /dev/null') &&
        gl.diff.includes('diff --git a/old-only.txt b/new-only.txt\nrename from old-only.txt\nrename to new-only.txt') &&
        gl.diff.includes('diff --git "a/dir/q\\"b\\\\c\\t\\303\\251.txt" "b/dir/q\\"b\\\\c\\t\\303\\251.txt"'),
      'gitlab headers for new, deleted, renamed (empty diff) and git-quoted path',
      gl.diff
    )
  }
  // reviews.fileText: encoding, ref, git blob id (UTF-8 and Latin-1), fork fallback, gone fork, non-404, validation, 3 MB, binary, 20k lines
  log.length = 0
  const ft = await call('reviews.fileText', { ...it, path: SPECIAL_PATH, head: d.head })
  const wantUrl =
    KIND === 'github'
      ? `/repos/o/r/contents/${SPECIAL_ENC}?ref=${HEAD_SHA}`
      : KIND === 'gitlab'
        ? `/api/v4/projects/42/repository/files/${SPECIAL_ENC}/raw?ref=${HEAD_SHA}`
        : `/2.0/repositories/ws/repo/src/${HEAD_SHA}/${SPECIAL_ENC}`
  ok(
    ft.text === 'line1\nline2\n' &&
      ft.bytes === 12 &&
      ft.id === hashObject(Buffer.from('line1\nline2\n')) &&
      log.length === 1 &&
      log[0].url === wantUrl &&
      (KIND !== 'github' || log[0].accept === 'application/vnd.github.raw+json') &&
      (KIND !== 'bitbucket' || log[0].accept === '*/*'),
    'reviews.fileText content, exact path encoding, ref and blob id',
    JSON.stringify([ft, log[0]?.url, wantUrl, log[0]?.accept])
  )
  const l1 = await call('reviews.fileText', { ...it, path: 'latin1.txt', head: d.head })
  ok(l1.id === hashObject(LATIN1_BYTES) && l1.bytes === LATIN1_BYTES.length, 'reviews.fileText id matches git hash-object for Latin-1 non-UTF-8 bytes', JSON.stringify([l1.id, hashObject(LATIN1_BYTES), l1.bytes]))
  log.length = 0
  const fk = await call('reviews.fileText', { ...it, path: 'fork.txt', head: { sha: HEAD_SHA, repo: FORK_REPO, pinned: KIND === 'gitlab' } })
  ok(fk.text === 'from fork\n' && log.length === 2 && log[0].url.includes(BASE_REPO) && log[1].url.includes(FORK_REPO), 'reviews.fileText asks base first then fork on 404', JSON.stringify([fk, log.map((x) => x.url)]))
  log.length = 0
  const gn = await call('reviews.fileText', { ...it, path: 'missing.txt', head: { sha: HEAD_SHA, repo: null } }).then(() => null, (e) => e)
  ok(gn && /404|Not Found/.test(gn.message) && log.length === 1, 'reviews.fileText gone fork asks base only and rejects', JSON.stringify([gn?.message, log.map((x) => x.url)]))
  log.length = 0
  const e5 = await call('reviews.fileText', { ...it, path: 'err500.txt', head: { sha: HEAD_SHA, repo: FORK_REPO } }).then(() => null, (e) => e)
  ok(e5 && /Internal boom/.test(e5.message) && log.length === 1, 'reviews.fileText non-404 error is not retried on fork', JSON.stringify([e5?.message, log.map((x) => x.url)]))
  log.length = 0
  const badPaths = ['', '/a', 'a//b', 'a/./b', 'a/../b', 'a/', 'a\0b', 'a\nb']
  const badShas = ['', 'abc123', 'g'.repeat(10), '-abc1234', 'a'.repeat(65), null]
  const badRepos = KIND === 'gitlab' ? ['0', '-1', 'abc', '42/foo', 0, ''] : ['onlyone', 'a/b/c', '../b', 'a/..', '-a/b', 'a/b?x=1', '']
  let rejectedAll = true
  for (const p of badPaths) if (await call('reviews.fileText', { ...it, path: p, head: d.head }).then(() => true, () => false)) rejectedAll = false
  for (const s of badShas) if (await call('reviews.fileText', { ...it, path: 'a.txt', head: { sha: s, repo: BASE_REPO } }).then(() => true, () => false)) rejectedAll = false
  for (const r of badRepos) if (await call('reviews.fileText', { ...it, path: 'a.txt', head: { sha: HEAD_SHA, repo: r } }).then(() => true, () => false)) rejectedAll = false
  ok(rejectedAll && log.length === 0, 'reviews.fileText rejects invalid path, head.sha and head.repo before any request', JSON.stringify([rejectedAll, log.map((x) => x.url)]))
  const big = await call('reviews.fileText', { ...it, path: 'huge.txt', head: d.head })
  ok(big.tooLarge === true && !('text' in big), 'reviews.fileText 3 MB answer gives tooLarge', JSON.stringify(big))
  const bin = await call('reviews.fileText', { ...it, path: 'bin.dat', head: d.head })
  ok(bin.binary === true && !('text' in bin), 'reviews.fileText binary NUL gives binary', JSON.stringify(bin))
  const ml = await call('reviews.fileText', { ...it, path: 'manylines.txt', head: d.head })
  ok(ml.tooLarge === true && !('text' in ml), 'reviews.fileText over 20,000 lines gives tooLarge', JSON.stringify(ml))
  log.length = 0
  const stale = await call('reviews.lineComment', { item: it, path: 'b.txt', line: 1, side: 'new', body: 'nit', headSha: 'f'.repeat(40) }).then(() => null, (e) => e)
  ok(stale && !log.some((x) => x.method === 'POST'), 'a line comment on a revision that is no longer the head is refused', stale?.message || JSON.stringify(log.map((x) => x.method + ' ' + x.url)))
  log.length = 0
  const lc = await call('reviews.lineComment', { item: it, path: 'b.txt', line: 1, side: 'new', body: 'nit', headSha: d.head?.sha }).catch((e) => e)
  ok(lc?.ok, 'line comment', lc?.message)
  const lcPost = log.find((x) => x.method === 'POST')
  if (KIND === 'github') ok(lcPost?.body?.commit_id === HEAD_SHA && lcPost.body.path === 'b.txt' && lcPost.body.side === 'RIGHT', 'github line comment body', JSON.stringify(lcPost))
  else if (KIND === 'bitbucket') ok(JSON.stringify(lcPost?.body) === JSON.stringify({ content: { raw: 'nit' }, inline: { path: 'b.txt', to: 1 } }), 'bitbucket line comment body', JSON.stringify(lcPost))
  else ok(lcPost?.body?.position?.old_path === 'a.txt' && lcPost.body.position.new_line === 1, 'gitlab renamed old_path', JSON.stringify(lcPost))
  if (KIND === 'bitbucket') {
    // an Atlassian API token: Git signs in with the user name, the API only with the email (Git's user.email here)
    emailOnly = true
    const viaEmail = 'Basic ' + Buffer.from('t@e:TESTTOKEN').toString('base64')
    log.length = 0
    const d1 = await call('reviews.detail', it).catch((e) => e)
    ok(d1?.title === 'PR' && log.some((x) => x.auth === viaEmail), 'bitbucket: API token with the Git email', d1?.message || JSON.stringify(log.map((x) => x.auth)))
    log.length = 0
    await call('reviews.detail', it)
    ok(log.length && log.every((x) => x.auth === viaEmail), 'bitbucket: the email way is remembered (no refused requests first)', JSON.stringify(log.map((x) => x.auth)))
    emailOnly = false
  }
  // CI for the repo
  const ci = await op('ciStatus', {})
  ok(ci.state === (KIND === 'github' ? 'passed' : 'failed'), 'ciStatus', JSON.stringify(ci))
  if (KIND === 'bitbucket') {
    // Bitbucket Pipelines through the same login (tests/bitbucket.mjs covers them in full)
    log.length = 0
    await op('pipelines', {}).catch(() => null)
    ok(log.some((x) => x.method === 'GET' && x.url.startsWith('/2.0/repositories/ws/repo/pipelines/?') && x.url.includes('target.branch=')), 'bitbucket pipelines asked of Bitbucket', JSON.stringify(log.map((x) => x.url)))
  }
  // pipelines read from and act on only the project they were opened for (R15)
  {
    const PROJ = { provider: KIND, host: `127.0.0.1:${port}`, path: remotePath }
    const listed = await op('pipelines', { branch: 'feature' }).catch((e) => ({ failed: e.message }))
    ok(listed.project?.provider === PROJ.provider && listed.project?.host === PROJ.host && listed.project?.path === PROJ.path, 'pipelines says which project it read', JSON.stringify(listed.project || listed))
    const ids = KIND === 'bitbucket' ? { run: '{aaaaaaaa-0000-0000-0000-000000000007}', only: '{aaaaaaaa-0000-0000-0000-000000000008}', unknown: '{aaaaaaaa-0000-0000-0000-000000000404}' } : { run: 7, only: 8, unknown: 404404, job: 9 }
    const four = [
      ['pipelines', { branch: 'feature' }],
      ['pipelineJobs', { id: ids.run }],
      ['jobLog', { id: ids.job ?? `${ids.run}~{bbbbbbbb-0000-0000-0000-000000000001}` }],
      ['pipelineAct', { id: ids.run, action: 'retry' }]
    ]
    if (KIND !== 'bitbucket') {
      log.length = 0
      const sent = []
      for (const [o, a] of four) sent.push(await op(o, { ...a, project: PROJ }).then(() => 'ok', (e) => e.message))
      ok(sent.every((x) => x === 'ok') && log.some((x) => x.method === 'POST'), 'list, jobs, log and retry with the remote\'s own project are sent', JSON.stringify([sent, log.map((x) => x.method + ' ' + x.url)]))
    }
    if (KIND === 'github') {
      blobSeen.length = 0
      const text = await op('jobLog', { id: 9, project: PROJ }).catch((e) => ({ failed: e.message }))
      ok(JSON.stringify(text).includes('error: boom') && blobSeen.length === 1 && !blobSeen[0].auth && !blobSeen[0].pt, 'github job log: the redirect to signed storage on another origin is followed, without the login', JSON.stringify([text, blobSeen]))
    }
    const one = await op('pipeline', { id: ids.only, project: PROJ }).catch((e) => ({ failed: e.message }))
    ok(String(one.item?.id) === String(ids.only) && one.item?.state === 'passed' && one.project?.path === PROJ.path, 'pipeline reads a run that is no longer in the recent list', JSON.stringify(one))
    const miss = await op('pipeline', { id: ids.unknown, project: PROJ }).then(() => null, (e) => e.message)
    ok(miss === 'not found', 'pipeline says not found for a run the forge does not have', String(miss))
    // the remote now points at another project: nothing reaches the forge (R15-S2)
    const here = g(repo, 'remote', 'get-url', 'origin')
    g(repo, 'remote', 'set-url', 'origin', here.replace(remotePath, KIND === 'gitlab' ? 'group/other' : remotePath.split('/')[0] + '/other'))
    log.length = 0
    const refused = []
    for (const [o, a] of [...four, ['pipeline', { id: ids.only }]]) refused.push(await op(o, { ...a, project: PROJ }).then(() => 'sent', (e) => e.message))
    g(repo, 'remote', 'set-url', 'origin', here)
    ok(refused.every((x) => x === 'The original project cannot be reached') && !log.length, 'after the remote moved to another project, the pipeline calls are refused and nothing is sent (R15-S2)', JSON.stringify([refused, log.map((x) => x.url)]))
  }
  // the open merge requests of the checked-out branch
  {
    const lookup = (items) => ((branchMrs = items), call('mr.branch', { repo }))
    const urls = () => log.map((x) => x.url)
    // a second create answered "already exists": the one to the asked target is reported
    branchMrs = [mrRaw({ n: 12, target: 'develop', created: '2026-03-01T00:00:00Z' }), mrRaw({ n: 11, target: 'main', created: '2026-02-01T00:00:00Z' })]
    if (KIND !== 'bitbucket') {
      createExists = true
      const ex = await call('mr.create', { repo, target: 'main', title: 'Hello', body: '' }).catch((e) => e)
      createExists = false
      ok(ex?.created === false && ex.exists === true && ex.number === 11, 'mr.create finds the existing one', JSON.stringify(ex?.message || ex))
    }
    let r = await lookup([])
    ok(r.eligible === true && r.failed === false && r.items.length === 0 && r.defaultBranch === 'main' && r.branch === 'feature' && r.source === 'feature' && r.kind === KIND && /\/.+/.test(r.project) && r.noLogin === false, 'mr.branch none open', JSON.stringify(r))
    log.length = 0
    r = await lookup([mrRaw({ n: 11, author: 'dev' })])
    const it1 = r.items[0]
    const asked = urls().find((x) => /source_branch=|head=|source\.branch\.name/.test(decodeURIComponent(x)))
    ok(KIND === 'bitbucket' ? /pagelen=50/.test(asked) : /per_page=100/.test(asked), 'mr.branch asks for one full page', asked)
    ok(r.items.length === 1 && it1.number === 11 && /^http/.test(it1.url) && it1.title && it1.source === 'feature' && it1.target === 'main' && it1.draft === false && it1.state === 'open' && it1.provider === KIND && it1.host === `127.0.0.1:${port}` && it1.protocol === 'http' && it1.via === 'git' && (KIND !== 'gitlab' || it1.projectId === 42) && JSON.stringify(it1.roles) === '["repo"]' && it1.me === 'me', 'mr.branch one open', JSON.stringify(r))
    // one from a fork whose branch has the same name is not this branch's (GitHub's query names the owner)
    if (KIND !== 'github') {
      const fork = mrRaw({ n: 13, created: '2026-04-01T00:00:00Z' })
      if (KIND === 'bitbucket') fork.source.repository = { full_name: 'someone/repo' }
      else Object.assign(fork, { source_project_id: 99, target_project_id: 42 })
      r = await lookup([fork, mrRaw({ n: 11 })])
      ok(r.items.length === 1 && r.items[0].number === 11, 'mr.branch leaves out a fork\'s request', JSON.stringify(r.items.map((x) => x.number)))
      // a fork that was deleted since leaves a request without a source project: not this branch's either
      const gone = mrRaw({ n: 14, created: '2026-05-01T00:00:00Z' })
      if (KIND === 'bitbucket') gone.source.repository = null
      else Object.assign(gone, { source_project_id: null, target_project_id: 42 })
      r = await lookup([gone, mrRaw({ n: 11 })])
      ok(r.items.length === 1 && r.items[0].number === 11, 'mr.branch leaves out a deleted fork\'s request', JSON.stringify(r.items.map((x) => x.number)))
    }
    r = await lookup([mrRaw({ n: 11, author: 'me' })])
    ok(JSON.stringify(r.items[0]?.roles) === '["repo","mine"]', 'mr.branch my own is marked mine', JSON.stringify(r.items))
    r = await lookup([mrRaw({ n: 11, draft: true })])
    ok(r.items.length === 1 && r.items[0].draft === true, 'mr.branch a draft', JSON.stringify(r.items))
    r = await lookup([mrRaw({ n: 20, created: '2026-01-01T00:00:00Z' }), mrRaw({ n: 21, target: 'develop', created: '2026-03-01T00:00:00Z' })])
    ok(r.items.map((x) => x.number).join() === '21,20', 'mr.branch newest first', JSON.stringify(r.items.map((x) => x.number)))
    // a local branch with another name than its upstream, for someone whose git pushes to the upstream: the upstream's name is asked
    g(repo, 'switch', '-c', 'work')
    g(repo, 'branch', '--set-upstream-to=origin/feature')
    g(repo, 'config', 'push.default', 'upstream')
    log.length = 0
    r = await lookup([mrRaw({ n: 11 })])
    g(repo, 'config', '--unset', 'push.default')
    ok(r.branch === 'work' && r.source === 'feature' && r.items.length === 1 && !decodeURIComponent(urls().join(' ')).includes('work'), 'mr.branch upstream has another name', JSON.stringify([r.branch, r.source, urls()]))
    // a name with a slash and non-ASCII characters is encoded in the query and shown as it is
    const odd = 'feat/ünï'
    g(repo, 'switch', '-c', odd, 'feature')
    g(repo, 'update-ref', `refs/remotes/origin/${odd}`, 'HEAD')
    g(repo, 'branch', `--set-upstream-to=origin/${odd}`)
    log.length = 0
    r = await lookup([mrRaw({ n: 11, source: odd })])
    ok(r.items.length === 1 && r.items[0].source === odd && urls().some((x) => x.includes(encodeURIComponent(odd))), 'mr.branch slash and non-ASCII name', JSON.stringify([urls(), r.items.map((x) => x.source)]))
    // not signed in, or the service failed: the branch is still eligible
    g(repo, 'switch', 'feature')
    deny = true
    r = await lookup([mrRaw({ n: 11 })])
    deny = false
    ok(r.eligible === true && r.kind === KIND && r.items.length === 0 && r.failed === true && r.noLogin === false && r.branch === 'feature', 'mr.branch a failed lookup', JSON.stringify(r))
    // nothing to ask: the default branch, a detached HEAD
    g(repo, 'switch', 'main')
    log.length = 0
    r = await lookup([mrRaw({ n: 11 })])
    ok(r.eligible === false && r.items.length === 0 && log.length === 0, 'mr.branch default branch asks nothing', JSON.stringify([r, urls()]))
    g(repo, 'switch', '--detach', 'feature')
    r = await lookup([mrRaw({ n: 11 })])
    ok(r.eligible === false && r.items.length === 0 && r.branch === null && log.length === 0, 'mr.branch detached HEAD asks nothing', JSON.stringify([r, urls()]))
    g(repo, 'switch', 'feature')
    g(repo, 'branch', '-D', 'work', odd)
    g(repo, 'update-ref', '-d', `refs/remotes/origin/${odd}`)
    branchMrs = []
    if (KIND !== 'bitbucket') {
      const child = spawnSync(process.execPath, [path.join(ROOT, 'worker-api.mjs'), KIND, 'cli'], { encoding: 'utf8' })
      ok(child.status === 0, 'mr.branch through the command-line tool', child.stdout + child.stderr)
    }
    await call('mr.branch', { repo }) // the checkouts above came within the short memory of the branch: later checks read the present one
  }
  // the create dialog's starting target, the target list and the source's name on the remote
  {
    const same = (a, b) => {
      try {
        assert.deepStrictEqual(a, b)
        return true
      } catch {
        return false
      }
    }
    const web = `http://127.0.0.1:${port}/${remotePath}`
    const oid = g(repo, 'rev-parse', 'HEAD')
    // what mr.info answered before the dialog could start on the default branch (the tools differ per machine)
    const before = (target, commits, defaults) => ({ source: 'feature', sourceRef: 'refs/heads/feature', oid, target, remote: 'origin', upstream: 'origin/feature', needsPush: false, reverse: 0, host: `127.0.0.1:${port}`, hostname: '127.0.0.1', path: remotePath, kind: KIND, protocol: 'http', web, commits, defaults })
    const old = async (a, ...want) => {
      const { defaultBranch, remoteSource, setUpstream, targets, tools, ...rest } = await call('mr.info', a)
      return same(rest, before(...want)) && tools
    }
    ok(await old({ repo }, 'HEAD', [], { title: 'Feature', body: '', draft: false }), 'mr.info without the flag is unchanged', 'no target')
    ok(await old({ repo, target: 'main' }, 'main', ['Add b'], { title: 'Add b', body: '- Add b', draft: false }), 'mr.info with a target is unchanged')
    // a tag of the branch's name, on another commit: the branch is what is merged
    g(repo, 'tag', 'feature', 'main')
    for (const a of [{ repo, target: 'main' }, { repo, target: 'main', source: 'feature' }])
      ok(await old(a, 'main', ['Add b'], { title: 'Add b', body: '- Add b', draft: false }), 'mr.info beside a tag of that name' + (a.source ? ', source given' : ''))
    const beside = await call('mr.branch', { repo })
    ok(beside.branch === 'feature' && beside.eligible === true, 'mr.branch beside a tag of that name', JSON.stringify(beside))
    g(repo, 'tag', '-d', 'feature')
    // the default branch is the target to start on
    g(repo, 'update-ref', 'refs/remotes/origin/develop', 'HEAD')
    g(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    let i = await call('mr.info', { repo, defaultTarget: true })
    ok(i.target === 'main' && i.defaultBranch === 'main' && i.remoteSource === 'feature' && i.commits.length === 1, 'mr.info default target', JSON.stringify(i))
    ok(same(i.targets, ['main', 'develop']), 'mr.info targets', JSON.stringify(i.targets))
    // a remote branch really named origin/release can be chosen, else the remote's name in front is dropped
    g(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD')
    g(repo, 'update-ref', 'refs/remotes/origin/origin/release', 'HEAD')
    i = await call('mr.info', { repo, target: 'origin/release' })
    const asWritten = i.target
    g(repo, 'update-ref', '-d', 'refs/remotes/origin/origin/release')
    i = await call('mr.info', { repo, target: 'origin/release' })
    ok(asWritten === 'origin/release' && i.target === 'release', 'mr.info a target is taken as written first', JSON.stringify([asWritten, i.target]))
    for (const n of ['release', 'develop', 'HEAD']) g(repo, 'update-ref', '--no-deref', '-d', `refs/remotes/origin/${n}`)
    // no HEAD reference, no main, no master: the default branch is unknown
    const copy = path.join(W, 'copy')
    fs.cpSync(repo, copy, { recursive: true })
    for (const n of ['HEAD', 'main', 'master']) g(copy, 'update-ref', '--no-deref', '-d', `refs/remotes/origin/${n}`)
    g(copy, 'update-ref', 'refs/remotes/origin/trunk', 'HEAD')
    i = await call('mr.info', { repo: copy, defaultTarget: true })
    ok(i.target === null && i.targetRef === null && i.defaultBranch === null && i.commits.length === 0 && i.reverse === 0 && i.targets.includes('trunk') && i.source === 'feature', 'mr.info unknown default', JSON.stringify(i))
    // a local branch with another name than its upstream: the service and the web page get the upstream's name
    // (only for someone whose git pushes to the upstream: with git's default it is published as "work", checked below)
    g(repo, 'switch', '-c', 'work')
    g(repo, 'branch', '--set-upstream-to=origin/feature')
    const plain = await call('mr.info', { repo, target: 'main' })
    ok(plain.remoteSource === 'work' && plain.needsPush === true && plain.upstream === null, 'git\'s default: another upstream name is a base, the branch goes under its own name', JSON.stringify([plain.remoteSource, plain.needsPush, plain.upstream]))
    g(repo, 'config', 'push.default', 'upstream')
    i = await call('mr.info', { repo, target: 'main' })
    log.length = 0
    await call('mr.create', { repo, target: 'main', title: 'Hello', body: '' })
    const sent = log.find((x) => x.method === 'POST')?.body
    const sentSource = KIND === 'github' ? sent?.head : KIND === 'bitbucket' ? sent?.source?.branch?.name : sent?.source_branch
    const w = await call('mr.create', { repo, target: 'main', title: 'Hello', body: '', web: true })
    ok(i.source === 'work' && i.remoteSource === 'feature' && sentSource === 'feature' && /feature/.test(w.url) && !/work/.test(w.url), 'mr.create names the upstream branch', JSON.stringify([i.source, i.remoteSource, sentSource, w.url]))
    g(repo, 'config', '--unset', 'push.default')
    g(repo, 'switch', 'feature')
    g(repo, 'branch', '-D', 'work')
    // a branch started from the default branch tracks it: that is its base, not where it is published
    // (the push is `<local>:<remoteSource>`, so naming it main would push the work into main)
    g(repo, 'switch', '-c', 'based', '--track', 'origin/main')
    const bi = await call('mr.info', { repo, target: 'main' }).catch((e) => ({ err: e.message }))
    const bb = await call('mr.branch', { repo })
    ok(bi.remoteSource === 'based' && bi.needsPush === true && bi.setUpstream === true && bb.eligible === true && bb.source === 'based', 'a branch tracking the default branch is published under its own name', JSON.stringify([bi.remoteSource || bi.err, bi.needsPush, bb.eligible, bb.source]))
    g(repo, 'switch', 'feature')
    g(repo, 'branch', '-D', 'based')
    // a branch whose plain `git push` already goes where it is published keeps its upstream
    const kept = await call('mr.info', { repo, target: 'main' })
    ok(kept.remoteSource === 'feature' && kept.setUpstream === false, 'a same-named upstream is kept', JSON.stringify([kept.remoteSource, kept.setUpstream]))
    // a remote whose default branch is not known here: another name is not taken on trust (it may be that default branch)
    g(repo, 'remote', 'add', 'alt', g(repo, 'remote', 'get-url', 'origin'))
    g(repo, 'update-ref', 'refs/remotes/alt/trunk', 'HEAD')
    g(repo, 'switch', '-c', 'unk', '--track', 'alt/trunk')
    g(repo, 'config', 'push.default', 'upstream')
    const unk = await call('mr.branch', { repo }).catch((e) => ({ err: e.message }))
    ok(unk.source === 'unk', 'an unknown default branch: the branch goes under its own name', JSON.stringify([unk.source, unk.err]))
    g(repo, 'config', '--unset', 'push.default')
    g(repo, 'switch', 'feature')
    g(repo, 'branch', '-D', 'unk')
    // a separate push remote: a plain `git push` goes there under the branch's name, so the upstream it pulls from is kept
    g(repo, 'config', 'branch.feature.pushRemote', 'alt')
    const tri = await call('mr.info', { repo }).catch((e) => ({ err: e.message }))
    ok(tri.remote === 'alt' && tri.remoteSource === 'feature' && tri.setUpstream === false, 'a separate push remote keeps the upstream', JSON.stringify([tri.remote, tri.remoteSource, tri.setUpstream, tri.err]))
    g(repo, 'config', '--unset', 'branch.feature.pushRemote')
    g(repo, 'remote', 'remove', 'alt')
    // a push remote from the person's own Git settings that this repository does not have
    g(repo, 'config', 'remote.pushDefault', 'ghost')
    const gh = await call('mr.branch', { repo }).catch((e) => ({ err: e.message }))
    const ghi = await call('mr.info', { repo, target: 'main' }).catch((e) => ({ err: e.message }))
    ok(!gh.err && gh.source === 'feature' && ghi.remote === 'origin', 'a push remote that is not here is passed over', JSON.stringify([gh.err, gh.source, ghi.remote, ghi.err]))
    g(repo, 'config', '--unset', 'remote.pushDefault')
    // a push mapping names the branch on the remote; the fetch mapping only names its copy here
    g(repo, 'config', '--unset-all', 'remote.origin.fetch')
    g(repo, 'config', '--add', 'remote.origin.fetch', '+refs/heads/published:refs/remotes/origin/stored')
    g(repo, 'config', '--add', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
    g(repo, 'config', 'remote.origin.push', 'refs/heads/pr:refs/heads/published')
    g(repo, 'switch', '-c', 'pr', '--no-track')
    const pr = await call('mr.branch', { repo }).catch((e) => ({ err: e.message }))
    ok(pr.source === 'published', 'a push mapping names the branch on the remote', JSON.stringify([pr.source, pr.err]))
    g(repo, 'switch', 'feature')
    g(repo, 'branch', '-D', 'pr')
    g(repo, 'config', '--unset', 'remote.origin.push')
    g(repo, 'config', '--unset-all', 'remote.origin.fetch')
    g(repo, 'config', '--add', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
    await call('mr.info', { repo }) // the checkouts above came within the short memory of the branch
  }
  // the upstream and the default branch as git says them, and a slow identity call
  {
    const lookup = (items) => ((branchMrs = items), call('mr.branch', { repo }))
    // a branch that tracks another local branch has no upstream on a remote
    g(repo, 'switch', '-c', 'lt', '--track', 'main')
    const lr = await lookup([]).catch((e) => e)
    const li = await call('mr.info', { repo, target: 'main' }).catch((e) => e)
    ok(lr.eligible === true && lr.source === 'lt' && li.source === 'lt' && li.remoteSource === 'lt' && li.upstream === null, 'a branch tracking a local branch has no upstream', JSON.stringify([lr.message || lr, li.message || li.remoteSource]))
    // a fetch mapping that renames the branch: the upstream's name on the remote is the one asked
    g(repo, 'config', '--unset-all', 'remote.origin.fetch')
    g(repo, 'config', '--add', 'remote.origin.fetch', '+refs/heads/feature:refs/remotes/origin/renamed')
    g(repo, 'config', '--add', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
    g(repo, 'update-ref', 'refs/remotes/origin/renamed', 'HEAD')
    g(repo, 'config', 'push.default', 'upstream') // git is told to push to the upstream
    g(repo, 'switch', '-c', 'ren', 'feature')
    g(repo, 'config', 'branch.ren.remote', 'origin')
    g(repo, 'config', 'branch.ren.merge', 'refs/heads/feature')
    const rr = await lookup([mrRaw({ n: 11 })])
    const ri = await call('mr.info', { repo, target: 'main' })
    ok(rr.source === 'feature' && rr.items.length === 1 && ri.remoteSource === 'feature', 'the upstream is named as the remote names it', JSON.stringify([rr.source, ri.remoteSource]))
    g(repo, 'switch', 'feature')
    g(repo, 'branch', '-D', 'lt', 'ren')
    g(repo, 'config', '--unset-all', 'remote.origin.fetch')
    g(repo, 'config', '--add', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
    g(repo, 'update-ref', '-d', 'refs/remotes/origin/renamed')
    // a branch that tracks the default branch under another name was started from it: main is its target, not its name
    g(repo, 'switch', '-c', 'work2', 'feature')
    g(repo, 'branch', '--set-upstream-to=origin/main')
    const di = await call('mr.info', { repo, defaultTarget: true })
    ok(di.remoteSource === 'work2' && di.target === 'main' && di.targets.includes('main'), 'mr.info a tracked default branch is the target, not the source', JSON.stringify([di.remoteSource, di.target]))
    g(repo, 'config', '--unset', 'push.default')
    g(repo, 'switch', 'feature')
    g(repo, 'branch', '-D', 'work2')
    // the remote's HEAD names a branch that is gone
    const dang = path.join(W, 'dangling')
    fs.cpSync(repo, dang, { recursive: true })
    g(dang, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/gone')
    const dg = await call('mr.info', { repo: dang, defaultTarget: true })
    ok(dg.defaultBranch === 'main' && dg.target === 'main', 'a default branch that is gone falls back to main', JSON.stringify([dg.defaultBranch, dg.target]))
    // an upstream deleted on the remote and pruned: git still names it, but the branch has to be pushed
    const pr = path.join(W, 'pruned')
    fs.cpSync(repo, pr, { recursive: true })
    g(pr, 'remote', 'set-url', 'origin', bare)
    g(pr, 'switch', '-c', 'gone-up')
    g(pr, 'push', '-u', 'origin', 'gone-up')
    g(bare, 'branch', '-D', 'gone-up')
    g(pr, 'fetch', '--prune', 'origin')
    fs.writeFileSync(path.join(pr, 'gone.txt'), 'x')
    g(pr, 'add', '.')
    g(pr, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-m', 'More')
    g(pr, 'remote', 'set-url', 'origin', `http://127.0.0.1:${port}/${remotePath}.git`)
    const pi = await call('mr.info', { repo: pr, target: 'main' })
    ok(pi.needsPush === true && pi.remoteSource === 'gone-up', 'mr.info a deleted upstream needs a push', JSON.stringify([pi.needsPush, pi.upstream, pi.remoteSource]))
    // the list is not held up by a slow identity call
    holdUser = true
    const t0 = Date.now()
    const slow = await lookup([mrRaw({ n: 11 })])
    holdUser = false
    ok(slow.failed === false && slow.items.length === 1 && Date.now() - t0 < 10_000, 'mr.branch does not wait for a slow identity call', JSON.stringify([slow.failed, slow.items.length, Date.now() - t0]))
    branchMrs = []
    await call('mr.branch', { repo })
  }
  if (KIND === 'gitlab') {
    // a detached merge request tab opens files only in a checkout of the request's own project
    scanFolders = W
    const hostP = `127.0.0.1:${port}`
    const co = await call('reviews.checkout', { provider: 'gitlab', host: hostP, repo: 'group/sub/proj' })
    ok(co?.path && fs.realpathSync(co.path).startsWith(fs.realpathSync(W)) && g(co.path, 'remote', 'get-url', 'origin').endsWith('/group/sub/proj.git'), 'reviews.checkout finds a local repository of the project', JSON.stringify(co))
    const none = await call('reviews.checkout', { provider: 'gitlab', host: hostP, repo: 'group/other' })
    ok(none && none.path === null, 'reviews.checkout answers null for a project with no checkout', JSON.stringify(none))
    scanFolders = ''
  }
  // SSH / enterprise remote parsing
  if (KIND === 'bitbucket') delete process.env.GITX_API_KIND // bitbucket.org is recognised by its name
  g(repo, 'remote', 'set-url', 'origin', { github: 'ssh://git@ghe.corp:2222/o/r.git', bitbucket: 'git@bitbucket.org:ws/repo.git' }[KIND] || 'git@gitlab.corp:group/sub/proj.git')
  const i2 = await call('mr.info', { repo, target: 'main' })
  ok(i2.protocol === 'https' && i2.host === ({ github: 'ghe.corp', bitbucket: 'bitbucket.org' }[KIND] || 'gitlab.corp') && i2.web === `https://${i2.host}/${remotePath}`, 'ssh → https host', JSON.stringify([i2.host, i2.web]))
  if (KIND === 'bitbucket') ok(i2.kind === 'bitbucket' && i2.tools.cli && i2.tools.installed === true && i2.tools.canInstall === false, 'bitbucket.org detected, no CLI to install', JSON.stringify([i2.kind, i2.tools]))
  g(repo, 'remote', 'set-url', 'origin', `https://h.corp:8443/${remotePath}.git`)
  const i3 = await call('mr.info', { repo, target: 'main' })
  ok(i3.host === 'h.corp:8443' && i3.web === `https://h.corp:8443/${remotePath}`, 'https port kept', i3.host)
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
}
console.log(`${KIND}: ${fails ? fails + ' failed' : 'all passed'}`)
process.exit(fails ? 1 : 0)

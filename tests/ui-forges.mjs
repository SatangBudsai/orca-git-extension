// Round 6, item 32: the tour's fake GitHub and fake Bitbucket (FORGE=github|bitbucket in ui-shots.mjs).
// They answer from the same made-up merge requests and pipelines as the fake GitLab, on made-up hosts
// (*.example.test, a local server): no real account, repository or person is ever used.

/** @param {{ mrs: any[], pipes: any[], head: string, iso: (s: number) => string, host: string }} d */
export function githubFake({ mrs, pipes, head, iso, host }) {
  const WEB = `https://${host}/acme/web`
  const user = (login) => ({ login, id: login.length, html_url: `https://${host}/${login}` })
  const search = (m) => ({ number: m.iid, title: m.title, html_url: `${WEB}/pull/${m.iid}`, repository_url: `https://api.${host}/repos/acme/web`, user: user(m.author), updated_at: iso(m.ago), draft: false, labels: [], comments: 2, state: 'open', pull_request: { html_url: `${WEB}/pull/${m.iid}` } })
  const pull = (m) => ({
    number: m.iid, title: m.title, state: 'open', draft: false, merged: false, user: user(m.author),
    body: '## Why\nShoppers asked to narrow long result lists without leaving the page.\n\n## What changed\n- **Price** range, **brand** and **in stock** filters\n- Each filter shows how many results it leaves',
    head: { ref: m.source, sha: head, repo: { full_name: 'acme/web' } }, base: { ref: 'main', repo: { full_name: 'acme/web' } },
    html_url: `${WEB}/pull/${m.iid}`, created_at: iso(2 * 86400), updated_at: iso(m.ago), labels: [{ name: 'search' }, { name: 'frontend' }],
    requested_reviewers: [user('kit')], assignees: [user('mali')], mergeable: true, mergeable_state: 'blocked', changed_files: 6, additions: 120, deletions: 14, commits: 3, comments: 2, review_comments: 1
  })
  const run = (x, i) => ({
    id: x.id, run_number: 100 + i, name: 'CI', display_title: x.title, status: x.status === 'running' ? 'in_progress' : 'completed',
    conclusion: x.status === 'running' ? null : x.status === 'canceled' ? 'cancelled' : x.status, head_branch: x.ref.replace(/^refs\/merge-requests\/\d+\/head$/, 'feature/order-history'), head_sha: x.sha,
    event: x.source === 'merge_request_event' ? 'pull_request' : x.source === 'web' ? 'workflow_dispatch' : 'push', actor: user(x.who[0]),
    run_started_at: iso(x.at), created_at: iso(x.at), updated_at: iso(x.at - (x.dur || 0)), html_url: `${WEB}/actions/runs/${x.id}`
  })
  return (req, u, send, text) => {
    const p = u.pathname.replace(/^\/api\/v3/, '')
    if (p === '/user') return send({ login: 'kit', id: 1, name: 'Kit T.' })
    if (p === '/search/issues') {
      const q = u.searchParams.get('q') || ''
      if (/is:merged/.test(q)) return send({ total_count: 0, items: [] })
      const role = /review-requested:/.test(q) ? 'review' : /assignee:/.test(q) ? 'assigned' : /author:/.test(q) ? 'mine' : 'repo'
      return send({ total_count: 3, items: mrs.filter((m) => role === 'repo' || m.role === role).map(search) })
    }
    if (p === '/repos/acme/web') return send({ full_name: 'acme/web', default_branch: 'main', allow_squash_merge: true, allow_merge_commit: true, allow_rebase_merge: true, delete_branch_on_merge: true, permissions: { push: true } })
    if (p === '/repos/acme/web/pulls') return send(mrs.filter((m) => !u.searchParams.get('head') || u.searchParams.get('head').endsWith(':' + m.source)).map(pull))
    if (p === '/repos/acme/web/assignees') return send(['kit', 'mali', 'niran', 'ploy'].map(user))
    const pm = p.match(/^\/repos\/acme\/web\/pulls\/(\d+)(\/[\w-]+)?$/)
    const im = p.match(/^\/repos\/acme\/web\/issues\/(\d+)\/comments$/)
    if (pm) {
      const m = mrs.find((x) => x.iid === +pm[1]) || mrs[0]
      const sub = pm[2] || ''
      if (!sub) return send(pull(m))
      if (sub === '/reviews') return send([{ id: 1, user: user('niran'), state: 'APPROVED', body: '', submitted_at: iso(86400) }])
      if (sub === '/comments') return send([{ id: 11, user: user('niran'), body: 'Could the brand list be sorted by result count instead of A–Z?', created_at: iso(20000), path: 'src/search/facets.ts', line: 4 }])
      if (sub === '/commits') return send([
        { sha: head, commit: { message: 'feat(search): keep the chosen filters in the URL', author: { name: 'Mali K.', date: iso(5400) } } },
        { sha: head.slice(0, 12) + 'a'.repeat(28), commit: { message: 'feat(search): show result counts beside each filter', author: { name: 'Kit T.', date: iso(86400) } } }
      ])
      if (sub === '/requested_reviewers') return send({ users: [user('kit')] })
      return send([])
    }
    if (im) return send([
      { id: 21, user: user('niran'), body: 'Nice. The counts make the filters much easier to trust.', created_at: iso(86400) },
      { id: 22, user: user('mali'), body: 'Good idea, done in the latest commit.', created_at: iso(7200) }
    ])
    if (p === '/repos/acme/web/actions/runs') {
      const br = u.searchParams.get('branch'), sha = u.searchParams.get('head_sha')
      const all = pipes.map(run).filter((r) => (!br || r.head_branch === br) && (!sha || r.head_sha === sha))
      return send({ total_count: all.length, workflow_runs: all })
    }
    const rm = p.match(/^\/repos\/acme\/web\/actions\/runs\/(\d+)(\/jobs)?$/)
    if (rm) {
      const i = Math.max(0, pipes.findIndex((x) => x.id === +rm[1]))
      if (!rm[2]) return send(run(pipes[i], i))
      const x = pipes[i]
      const failed = x.status === 'failed'
      const job = (id, name, conclusion, dur) => ({ id, name, workflow_name: 'CI', status: conclusion ? 'completed' : 'in_progress', conclusion, started_at: iso(x.at), completed_at: conclusion ? iso(x.at - dur) : null, html_url: `${WEB}/actions/runs/${x.id}/job/${id}`, steps: [] })
      return send({ total_count: 3, jobs: [job(x.id * 10 + 1, 'build', 'success', 96), job(x.id * 10 + 2, 'unit tests', failed ? 'failure' : x.status === 'running' ? null : 'success', 128), job(x.id * 10 + 3, 'lint', 'success', 37)] })
    }
    if (/\/actions\/jobs\/\d+\/logs$/.test(p)) return text('2026-12-01T00:00:00.0000000Z $ pnpm test --run\n2026-12-01T00:00:01.0000000Z  ✗ src/search/facets.test.ts (3 tests | 1 failed)\n2026-12-01T00:00:02.0000000Z ##[error]Process completed with exit code 1.\n')
    if (/\/commits\/[0-9a-f]+\/(check-runs|status)$/.test(p)) return send(/status$/.test(p) ? { state: 'failure', statuses: [] } : { total_count: 0, check_runs: [] })
    if (/\/commits\/[0-9a-f]+$/.test(p)) return send({ sha: p.split('/').pop(), commit: { message: 'feat(search): price and brand filters' } })
    return send([])
  }
}

/** @param {{ mrs: any[], pipes: any[], head: string, iso: (s: number) => string, host: string }} d */
export function bitbucketFake({ mrs, pipes, head, iso, host }) {
  const WEB = `https://${host}/acme/web`
  const R = '/repositories/acme/web'
  const uid = (n) => `{${String(n).repeat(8)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(12)}}`
  const PEOPLE = { kit: 'Kit T.', mali: 'Mali K.', niran: 'Niran P.', ploy: 'Ploy S.' }
  const person = (nick) => ({ uuid: uid(Object.keys(PEOPLE).indexOf(nick) + 1), nickname: nick, display_name: PEOPLE[nick] || nick, links: { avatar: { href: '' } } })
  const pr = (m) => ({
    id: m.iid, title: m.title, state: 'OPEN', description: '## Why\nShoppers asked to narrow long result lists without leaving the page.\n\n- **Price** range, **brand** and **in stock** filters',
    author: person(m.author), reviewers: m.role === 'review' ? [person('kit'), person('niran')] : [person('niran')],
    participants: [{ user: person('niran'), role: 'REVIEWER', approved: true, state: 'approved' }],
    source: { branch: { name: m.source }, commit: { hash: head.slice(0, 12) }, repository: { full_name: 'acme/web' } },
    destination: { branch: { name: 'main' }, repository: { full_name: 'acme/web' } },
    links: { html: { href: `${WEB}/pull-requests/${m.iid}` } }, created_on: iso(2 * 86400), updated_on: iso(m.ago), comment_count: 2, close_source_branch: true
  })
  const pid = (x) => `{aaaaaaaa-0000-0000-0000-${String(x.id).padStart(12, '0')}}`
  const pipeline = (x, i) => {
    const done = x.status !== 'running'
    const result = { failed: 'FAILED', success: 'SUCCESSFUL', canceled: 'STOPPED' }[x.status]
    const mr = x.ref.match(/^refs\/merge-requests\/(\d+)\/head$/)
    return {
      uuid: pid(x), build_number: 40 + pipes.length - i,
      state: done ? { name: 'COMPLETED', result: { name: result } } : { name: 'IN_PROGRESS', stage: { name: 'RUNNING' } },
      target: mr
        ? { type: 'pipeline_pullrequest_target', source: 'feature/order-history', destination: 'main', commit: { hash: x.sha }, pullrequest: { id: +mr[1] - 100 }, selector: { type: 'pull-requests', pattern: '**' } }
        : { type: 'pipeline_ref_target', ref_type: x.tag ? 'tag' : 'branch', ref_name: x.ref, commit: { hash: x.sha }, selector: { type: 'branches', pattern: x.ref } },
      trigger: { name: x.source === 'web' ? 'MANUAL' : 'PUSH' }, creator: person(x.who[0]), created_on: iso(x.at), completed_on: done ? iso(x.at - (x.dur || 0)) : null, duration_in_seconds: x.dur ?? null
    }
  }
  const sid = (n) => `{bbbbbbbb-0000-0000-0000-${String(n).padStart(12, '0')}}`
  return (req, u, send, text) => {
    const p = decodeURIComponent(u.pathname).replace(/^\/2\.0/, '')
    if (p === '/user') return send({ ...person('kit'), login: 'kit' }) // login: a repository beside it points at github.com, and this one fake answers every host
    if (p.startsWith('/user/permissions/repositories')) return send({ values: [{ permission: 'write' }] })
    if (p === '/workspaces/acme/members') return send({ values: Object.keys(PEOPLE).map((k) => ({ user: person(k) })) })
    if (p === `${R}/effective-default-reviewers`) return send({ values: [{ user: person('niran'), reviewer_type: 'repository' }] })
    if (p === `${R}/pullrequests` || p.startsWith('/pullrequests/')) {
      if (u.searchParams.get('state') === 'MERGED') return send({ values: [], pagelen: 50 })
      const q = u.searchParams.get('q') || ''
      const src = q.match(/source\.branch\.name\s*=\s*"([^"]+)"/)
      return send({ values: mrs.filter((m) => !src || m.source === src[1]).map(pr), pagelen: 50 })
    }
    if (p === `${R}/refs/branches/main`) return send({ name: 'main', merge_strategies: ['merge_commit', 'squash', 'fast_forward'], default_merge_strategy: 'squash' })
    const m = p.match(new RegExp(`^${R}/pullrequests/(\\d+)(/[\\w-]+)?$`))
    if (m) {
      const it = mrs.find((x) => x.iid === +m[1]) || mrs[0]
      const sub = m[2] || ''
      if (!sub) return send(pr(it))
      if (sub === '/statuses') return send({ values: [{ state: 'SUCCESSFUL' }] })
      if (sub === '/comments') return send({ values: [
        { id: 31, user: person('niran'), content: { raw: 'Nice. The counts make the filters much easier to trust.' }, created_on: iso(86400) },
        { id: 32, user: person('niran'), content: { raw: 'Could the brand list be sorted by result count instead of A–Z?' }, created_on: iso(20000), inline: { path: 'src/search/facets.ts', to: 4 } },
        { id: 33, user: person('mali'), content: { raw: 'Good idea, done in the latest commit.' }, created_on: iso(7200) }
      ] })
      if (sub === '/commits') return send({ values: [{ hash: head, message: 'feat(search): keep the chosen filters in the URL', author: { raw: 'Mali K. <mali@example.test>' }, date: iso(5400) }] })
      if (sub === '/diffstat') return send({ values: [{ lines_added: 120, lines_removed: 14 }] })
      if (sub === '/diff') return text('')
      return send({ values: [] })
    }
    if (/\/commit\/\w+\/statuses$/.test(p)) return send({ values: [{ state: 'FAILED' }] })
    if (/\/commit\/\w+$/.test(p)) { const sha = p.split('/').pop(); const x = pipes.find((y) => y.sha.startsWith(sha) || sha.startsWith(y.sha)); return send({ hash: sha, message: x ? x.title : 'feat(search): price and brand filters' }) }
    if (p === `${R}/pipelines/` || p === `${R}/pipelines`) {
      const br = u.searchParams.get('target.branch'), sha = u.searchParams.get('target.commit.hash')
      return send({ values: pipes.map(pipeline).filter((x) => (!br || (x.target.ref_name || x.target.source) === br) && (!sha || x.target.commit.hash === sha)) })
    }
    const pm = p.match(new RegExp(`^${R}/pipelines/(\\{[\\w-]+\\})(/.*)?$`))
    if (pm) {
      const i = Math.max(0, pipes.findIndex((x) => pid(x) === pm[1]))
      const x = pipes[i]
      const rest = pm[2] || ''
      if (!rest) return send(pipeline(x, i))
      const failed = x.status === 'failed'
      const step = (n, name, ok, dur) => ({ uuid: sid(x.id * 10 + n), name, state: ok == null ? { name: 'IN_PROGRESS' } : { name: 'COMPLETED', result: { name: ok ? 'SUCCESSFUL' : 'FAILED' } }, started_on: iso(x.at), duration_in_seconds: dur })
      const steps = [step(1, 'Build', true, 96), step(2, 'Unit tests', failed ? false : x.status === 'running' ? null : true, 128), step(3, 'Lint', true, 37)]
      if (rest === '/steps/') return send({ values: steps })
      if (/\/log$/.test(rest)) return text('+ pnpm test --run\n ✗ src/search/facets.test.ts (3 tests | 1 failed)\nERROR: tests failed\n')
      const sm = rest.match(/^\/steps\/(\{[\w-]+\})$/)
      if (sm) return send(steps.find((s) => s.uuid === sm[1]) || {})
    }
    return send({ values: [] })
  }
}

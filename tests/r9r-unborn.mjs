// Round 9r, item 18: a branch without commits. Pull works where there is something to pull from (a repository cloned
// while empty and pushed to since), the status says whether the repository has commits elsewhere (an orphan branch),
// and Undo has nothing to undo where HEAD's reflog has no step for the branch. Fake repositories only.
//   node r9r-unborn.mjs <plugin folder>
import './run-cleanup.mjs'
import { frozenActivate } from './frozen-orca.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
const HERE = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const PLUGIN = path.resolve(process.argv[2] || path.join(HERE, '..'))
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-unborn-')))
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e.test\n[init]\n\tdefaultBranch = main\n`)
Object.assign(process.env, { GIT_CONFIG_GLOBAL: gcfg, GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: W, GIT_CONTROL_ORCA_BIN: path.join(HERE, 'fake-orca.mjs'), GIT_CONTROL_GH_BIN: path.join(W, 'no-gh'), GIT_CONTROL_GLAB_BIN: path.join(W, 'no-glab') })
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'CHECK ok' : 'CHECK FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const handlers = {}
const orca = { panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} }
const worker = await import(pathToFileURL(path.join(PLUGIN, 'worker', 'main.mjs')).href)
frozenActivate(worker)(orca)
const op = (repo, o, args = {}) => handlers.git({ op: o, repo, args })
try {
  // 1. cloned while empty
  const bare = path.join(W, 'shared.git'), mine = path.join(W, 'mine'), theirs = path.join(W, 'theirs')
  g(W, 'init', '-q', '--bare', '-b', 'main', bare)
  g(W, 'clone', '-q', bare, mine)
  let st = await op(mine, 'status')
  ok(!st.oid && st.upstream === 'origin/main' && st.unborn && !st.unborn.repoCommits && !st.unborn.upstreamCommits, 'R9r-18 an empty clone: no commits anywhere yet, the upstream is known', JSON.stringify({ oid: st.oid, up: st.upstream, unborn: st.unborn }))
  // a colleague's first commit
  g(W, 'clone', '-q', bare, theirs)
  fs.writeFileSync(path.join(theirs, 'readme.txt'), 'first\n')
  g(theirs, 'add', '.'); g(theirs, 'commit', '-q', '-m', 'first'); g(theirs, 'push', '-q', 'origin', 'main')
  await op(mine, 'fetch', {})
  st = await op(mine, 'status', { fresh: true })
  ok(!st.oid && st.unborn?.upstreamCommits === true, 'R9r-18 after a fetch the status says the upstream has commits to pull', JSON.stringify(st.unborn))
  await op(mine, 'pull', {})
  st = await op(mine, 'status', { fresh: true })
  ok(!!st.oid && !st.unborn && fs.existsSync(path.join(mine, 'readme.txt')), 'R9r-18 Pull brings the first commit into the branch without commits', JSON.stringify({ oid: st.oid, unborn: st.unborn }))
  // 2. an orphan branch in a repository with commits
  g(mine, 'checkout', '-q', '--orphan', 'fresh')
  st = await op(mine, 'status', { fresh: true })
  ok(!st.oid && st.branch === 'fresh' && st.unborn?.repoCommits === true, 'R9r-18 an orphan branch: the repository has commits, this branch has none', JSON.stringify({ oid: st.oid, unborn: st.unborn }))
  const u = await op(mine, 'undoInfo').catch((e) => ({ blocked: e.message }))
  ok(!!u.blocked, 'R9r-18 an orphan branch: nothing to undo (HEAD\'s reflog has no step for it)', JSON.stringify(u))
  // the panel's rules
  const app = fs.readFileSync(path.join(PLUGIN, 'panel', 'app.js'), 'utf8')
  ok(/const pullDis = dis \|\| \(unborn && !st\.upstream\)/.test(app) && /iconBtn\('pull', t\('Pull'\), \(e\) => pullMenu\(e\.currentTarget\), \{ disabled: pullDis/.test(app), 'R9r-18 Pull is disabled only where there is no upstream')
  ok(/st\.unborn\?\.repoCommits \? t\('This branch has no commits yet'\) : t\('The repository has no commits yet'\)/.test(app), 'R9r-18 "The repository has no commits yet" only when true')
} catch (e) {
  ok(false, 'R9r-18 ran', e.stack || e.message)
} finally {
  fs.rmSync(W, { recursive: true, force: true, maxRetries: 3 })
}
console.log(fails ? `r9r-unborn: ${fails} failed` : 'r9r-unborn: all passed')
process.exit(fails ? 1 : 0)

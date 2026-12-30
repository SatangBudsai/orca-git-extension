// Review with AI before a merge request / before a commit: node tests/ai-review-local.mjs
// A fake agent (GITX_AI_SCRIPT) saves the prompt it is given and answers like the real CLI. Checks
// that the right changes are sent: the branch against its target from where it split off (not the
// target's own newer commits), only the staged changes, or every change (new files too) when nothing
// is staged; that the verdict is read; and that a missing branch says so.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const W = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-aireview-'))
process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig')
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
const promptFile = path.join(W, 'prompt.txt')
process.env.GITX_AI_PROMPT_FILE = promptFile
const agent = path.join(ROOT, 'fake-ai-agent.mjs')
process.env.GITX_AI_SCRIPT = agent

const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim()
const repo = path.join(W, 'repo')
fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
g('init', '-q')
fs.writeFileSync(path.join(repo, 'src/a.js'), 'export const a = 1\n')
g('add', '.')
g('commit', '-qm', 'base')
const bare = path.join(W, 'origin.git')
execFileSync('git', ['init', '-q', '--bare', bare])
g('remote', 'add', 'origin', bare)
g('push', '-qu', 'origin', 'main')
g('switch', '-qc', 'feature')
fs.writeFileSync(path.join(repo, 'src/a.js'), 'export const a = 1\nexport const half = (x) => x / 0\n')
g('commit', '-qam', 'feature work')
// main moves on after the branch split off: that must not show up in the review
g('switch', '-q', 'main')
fs.writeFileSync(path.join(repo, 'MAIN_ONLY.md'), 'later on main\n')
g('add', '.')
g('commit', '-qm', 'main later')
g('push', '-q')
g('switch', '-q', 'feature')

const handlers = {}
const orca = { panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} }
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca, gh or glab
process.env.FAKE_ORCA_HOSTS = '[]'
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(mod)(orca)
let fails = 0
const ok = (c, name, extra = '') => {
  if (!c) fails++
  console.log(`${c ? 'PASS' : 'FAIL'} ai-review ${name}${!c && extra ? ' :: ' + extra : ''}`)
}
const prompt = () => fs.readFileSync(promptFile, 'utf8')
try {
  const r = await handlers['ai.reviewLocal']({ repo, source: 'feature', target: 'main', agent: 'claude' })
  ok(r.verdict === 'fix' && /divides by zero/.test(r.review) && !/Verdict/.test(r.review), 'verdict read, review without the verdict line', JSON.stringify(r))
  ok(/x \/ 0/.test(prompt()) && !/MAIN_ONLY/.test(prompt()), "branch: its own changes, not main's later ones")
  ok(/feature before it is merged into main/.test(prompt()), 'the prompt names the direction')
  // staged only
  fs.writeFileSync(path.join(repo, 'src/b.js'), 'export const staged = true\n')
  fs.writeFileSync(path.join(repo, 'src/a.js'), 'export const a = 2\nexport const half = (x) => x / 2\n')
  g('add', 'src/b.js')
  await handlers['ai.reviewLocal']({ repo, staged: true, agent: 'claude' })
  ok(/staged = true/.test(prompt()) && !/a = 2/.test(prompt()), 'staged: only what is staged')
  // nothing staged: every change, new files too
  g('reset', '-q')
  fs.writeFileSync(path.join(repo, 'NEW.txt'), 'brand new file\n')
  await handlers['ai.reviewLocal']({ repo, staged: true, agent: 'claude' })
  ok(/a = 2/.test(prompt()) && /brand new file/.test(prompt()) && /staged = true/.test(prompt()), 'nothing staged: every change, new files included', prompt().slice(-600))
  // tags named like the remote's branches: the branches are compared, not the tags
  g('update-ref', 'refs/remotes/origin/main', 'refs/heads/main')
  g('update-ref', 'refs/remotes/origin/far', 'refs/heads/feature')
  g('tag', 'origin/main', 'refs/heads/feature')
  g('tag', 'origin/far', 'refs/heads/main')
  for (const source of ['feature', 'far']) {
    const said = await handlers['ai.reviewLocal']({ repo, source, target: 'main', agent: 'claude' }).then(() => 'reviewed', (e) => e.message)
    ok(said === 'reviewed' && /x \/ 0/.test(prompt()) && prompt().includes(`branch ${source} before`), `${source}: a tag named like a remote branch is not compared in its place`, said)
  }
  // a branch that goes to another remote is compared with that remote's target
  g('remote', 'add', 'upstream', bare)
  g('update-ref', 'refs/remotes/upstream/main', 'refs/heads/feature~1')
  g('update-ref', 'refs/remotes/upstream/feature', 'refs/heads/feature')
  g('update-ref', 'refs/remotes/origin/main', 'refs/heads/feature')
  g('branch', '-q', '--set-upstream-to=upstream/feature', 'feature')
  const up = await handlers['ai.reviewLocal']({ repo, source: 'feature', target: 'main', agent: 'claude' }).then(() => 'reviewed', (e) => e.message)
  ok(up === 'reviewed', 'compared with the remote the merge request goes to', up)
  // a colleague pushed to it too: nothing is left to push, so the merge request holds their commit as well
  const theirs = path.join(W, 'theirs')
  g('worktree', 'add', '-q', '--detach', theirs, 'refs/heads/feature')
  fs.writeFileSync(path.join(theirs, 'THEIRS.md'), 'from a colleague\n')
  execFileSync('git', ['-C', theirs, 'add', '.'])
  execFileSync('git', ['-C', theirs, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'theirs'])
  g('update-ref', 'refs/remotes/upstream/feature', execFileSync('git', ['-C', theirs, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim())
  await handlers['ai.reviewLocal']({ repo, source: 'feature', target: 'main', agent: 'claude' })
  ok(/from a colleague/.test(prompt()) && /x \/ 0/.test(prompt()), 'what others pushed to the branch is reviewed too')
  // a local branch named like the remote's target: the remote's is meant, as in the merge request
  g('branch', 'upstream/main', 'refs/heads/feature')
  await handlers['ai.reviewLocal']({ repo, source: 'feature', target: 'upstream/main', agent: 'claude' })
  ok(/x \/ 0/.test(prompt()), 'a local branch named like the target on the remote is not compared in its place')
  // a branch there really named heads/release beside release: as written, like the merge request
  g('update-ref', 'refs/remotes/upstream/heads/release', 'refs/heads/feature~1')
  g('update-ref', 'refs/remotes/upstream/release', 'refs/heads/feature')
  await handlers['ai.reviewLocal']({ repo, source: 'feature', target: 'heads/release', agent: 'claude' })
  ok(/x \/ 0/.test(prompt()), 'a target really named heads/x is compared as written')
  g('update-ref', 'refs/remotes/upstream/feature', 'refs/heads/feature')
  g('tag', 'only-a-tag', 'refs/heads/main')
  const noBranch = await handlers['ai.reviewLocal']({ repo, source: 'feature', target: 'only-a-tag', agent: 'claude' }).then(() => 'reviewed', (e) => e.message)
  ok(/There is no branch only-a-tag/.test(noBranch), 'a tag is no branch to compare with', noBranch)
  g('update-ref', 'refs/remotes/origin/main', 'refs/heads/main')
  // a branch with nothing new
  let err = ''
  await handlers['ai.reviewLocal']({ repo, source: 'main', target: 'main', agent: 'claude' }).catch((e) => (err = e.message))
  ok(!!err, 'a branch against itself says why', err)
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
}
console.log(`ai-review: ${fails ? fails + ' failed' : 'all passed'}`)
try {
  fs.rmSync(W, { recursive: true, force: true })
} catch {}
process.exit(fails ? 1 : 0)

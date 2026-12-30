// The folders where the worker works out a repository's common git dir (gitCommonAbsolute), each with the
// answer it must give: on git 2.31+ what git says with --path-format=absolute, on older git the folder that
// test knows it is (with links resolved, as git resolves them). Used by worker-ops (here) and remote-ops (ssh).
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const V = (g(process.cwd(), '--version').match(/(\d+)\.(\d+)/) || []).slice(1).map(Number)
export const gitKnowsAbsolute = V[0] > 2 || (V[0] === 2 && V[1] >= 31)
const same = (a, b) => {
  const n = (p) => path.resolve(String(p)).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b)
}
export { same }

/** Makes the repositories under `base` and returns [name, folder, wanted common dir]. */
export function commonDirCases(base) {
  fs.mkdirSync(base, { recursive: true })
  const main = path.join(base, 'main')
  fs.mkdirSync(main)
  g(main, 'init', '-q')
  fs.mkdirSync(path.join(main, 'sub', 'deep'), { recursive: true })
  fs.writeFileSync(path.join(main, 'sub', 'deep', 'f.txt'), 'f\n')
  g(main, 'add', '.')
  g(main, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one')
  const wt = path.join(base, 'wt')
  g(main, 'worktree', 'add', '-q', '-b', 'wt-branch', wt)
  const lib = path.join(base, 'lib')
  fs.mkdirSync(lib)
  g(lib, 'init', '-q')
  g(lib, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'lib')
  g(main, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib.replace(/\\/g, '/'), 'sm')
  const link = path.join(base, 'link')
  fs.symlinkSync(main, link, process.platform === 'win32' ? 'junction' : 'dir')
  const real = (p) => fs.realpathSync(p)
  const known = {
    top: [main, path.join(real(main), '.git')],
    subfolder: [path.join(main, 'sub', 'deep'), path.join(real(main), '.git')],
    worktree: [wt, path.join(real(main), '.git')],
    'worktree subfolder': [path.join(wt, 'sub'), path.join(real(main), '.git')],
    submodule: [path.join(main, 'sm'), path.join(real(main), '.git', 'modules', 'sm')],
    'through a link': [path.join(link, 'sub', 'deep'), path.join(real(main), '.git')],
    'top through a link': [link, path.join(real(main), '.git')]
  }
  return Object.entries(known).map(([name, [dir, want]]) => [name, dir, gitKnowsAbsolute ? g(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir') : want])
}

/** Removes what commonDirCases made: the link first, so nothing is followed through it. */
export function removeCommonDirCases(base) {
  const link = path.join(base, 'link')
  try { fs.unlinkSync(link) } catch { try { fs.rmdirSync(link) } catch {} }
  fs.rmSync(base, { recursive: true, force: true })
}

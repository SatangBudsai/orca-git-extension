// Round 9q: the checks of points 1, 4, 5 and 6 that need no page. Every check here fails on 4c49e95.
//  1. Git's, a hook's, an editor's and a forge's words are never put in ours: only what the runtime itself threw (the
//     worker marks it where it catches it) goes through RUNTIME_WORDS. A real index.lock and a real failing hook that
//     prints every word of the table come out word for word.
//  4. No raw state, kind or role in a title or a sentence: the CI pill's title, the MR state in a sentence.
//  5. Keys that differ only in case or a trailing "…" / ":" translate the same apart from that (i18n --check).
//  6. One casing for the state word in a badge: every badge's text comes from ciLabel (capitalised), in every view.
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, chmodSync, rmSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
const ROOT = process.argv[2] || '.'
const src = readFileSync(path.join(ROOT, 'panel', 'app.js'), 'utf8')
const worker = readFileSync(path.join(ROOT, 'worker', 'main.mjs'), 'utf8')
let bad = 0
const fail = (m) => (bad++, console.log('CHECK FAIL', m))
const ok = (m) => console.log('CHECK ok', m)

// ---- 1
const a = src.indexOf('const RUNTIME_WORDS'), b = src.indexOf('function runtimeWords')
const end = src.indexOf('\n}', b) + 2
const t = (k, v = {}) => k.replace(/\{(\w+)\}/g, (m, x) => v[x])
const runtimeWords = new Function('t', src.slice(a, end) + '\nreturn runtimeWords')(t)
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.test', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.test' } })
const dir = mkdtempSync(path.join(os.tmpdir(), 'r9q-words-'))
try {
  git(dir, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(dir, 'a.txt'), 'a\n')
  git(dir, 'add', 'a.txt')
  // a real index.lock: git's own text, which has words of the table in it on some systems ("terminated" here is added
  // by the hook below; the lock text itself must come out as git wrote it)
  writeFileSync(path.join(dir, '.git', 'index.lock'), '')
  const lock = git(dir, 'commit', '-qm', 'one')
  rmSync(path.join(dir, '.git', 'index.lock'))
  const lockText = (lock.stderr || '').trim()
  if (!/index\.lock/.test(lockText)) fail(`R9q-1: git did not report the lock (${lockText.slice(0, 80)})`)
  else runtimeWords(lockText) === lockText ? ok('R9q-1: a real index.lock error is shown as git wrote it') : fail(`R9q-1: the index.lock error is rewritten: "${runtimeWords(lockText).slice(0, 160)}"`)
  // a failing hook that prints each word of the table
  const WORDS = ['terminated', 'wrong version number', 'self-signed certificate', 'timed out', 'The operation was aborted due to timeout', 'This operation was aborted', 'getaddrinfo ENOTFOUND example.test', 'connect ECONNREFUSED 127.0.0.1:443', 'read ECONNRESET', 'other side closed', 'socket hang up', 'Headers Timeout Error', 'EHOSTUNREACH', 'certificate has expired', 'unable to get local issuer certificate', 'EPROTO', 'ETIMEDOUT', 'fetch failed', 'TimeoutError', 'AbortError: stopped']
  mkdirSync(path.join(dir, '.git', 'hooks'), { recursive: true })
  const hook = path.join(dir, '.git', 'hooks', 'pre-commit')
  writeFileSync(hook, '#!/bin/sh\n' + WORDS.map((w) => `echo "hook: ${w}" >&2`).join('\n') + '\nexit 1\n')
  try { chmodSync(hook, 0o755) } catch {}
  const hk = git(dir, 'commit', '-qm', 'two')
  const hookText = (hk.stderr || '').trim()
  const seen = WORDS.filter((w) => hookText.includes(w))
  if (seen.length < WORDS.length) fail(`R9q-1: the hook's words did not all come back from git (${seen.length}/${WORDS.length})`)
  const out = runtimeWords(hookText)
  out === hookText ? ok(`R9q-1: a failing hook's ${WORDS.length} words are shown word for word`) : fail(`R9q-1: the hook's text is rewritten: ${WORDS.filter((w) => !out.includes(w)).join(', ')}`)
  // the same words from a forge's own answer (a merge request title, a server message) are kept too
  const forge = 'GitLab said: 422 Title "fix: terminated jobs when the operation timed out" is invalid'
  runtimeWords(forge) === forge ? ok('R9q-1: a forge message is kept word for word') : fail(`R9q-1: a forge message is rewritten: "${runtimeWords(forge)}"`)
  // and the runtime's own words, marked where the worker caught them, still come in ours
  const said = worker.match(/runtimeSaid\(e\.cause\?\.message \|\| e\.message\)/g) || []
  said.length >= 2 ? ok(`R9q-1: the worker marks the runtime's own error at ${said.length} catch points`) : fail('R9q-1: the worker does not mark the runtime\'s own errors where it catches them')
  const marked = 'Could not reach gitlab.example.test (\u2063terminated\u2063). Check the network or VPN, then try again.'
  const m = runtimeWords(marked)
  !/terminated|\u2063/.test(m) ? ok('R9q-1: a marked runtime word is put in ours, the marks gone') : fail(`R9q-1: a marked runtime word stays: "${m}"`)
} finally { rmSync(dir, { recursive: true, force: true }) }

// ---- 4: no raw state in a title or sentence
const raws = []
for (const [re, what] of [
  [/t\('CI \{state\}', \{ state: it\.ci \}\)/, "the MR list's CI pill title gives it.ci raw"],
  [/\{ state: (?:it|m|mr|d|x)\.(?:ci|state|status|kind|role) \}/, 'a {state} filled with a raw field'],
  [/state: (?:mr|m|d)\.state \}/, 'an MR state in a sentence, raw'],
  [/title: (?:it|p|j|s)\.(?:status|state|kind|role)\b(?! ===)(?!\))/, 'a title that is a raw status, state, kind or role']
]) if (re.test(src)) raws.push(what)
raws.length ? fail(`R9q-4: ${raws.join('; ')}`) : ok('R9q-4: every state, kind and role in a title or sentence goes through its word')
;(/ciWord\(it\.ci\)/).test(src) ? ok("R9q-4: the MR list's CI title uses ciWord") : fail("R9q-4: the MR list's CI title does not use ciWord")

// ---- 5: the twins check is in i18n --check, and passes
const i18n = readFileSync(path.join(ROOT, 'tools', 'i18n.mjs'), 'utf8')
if (!/twins say two things/.test(i18n)) fail('R9q-5: i18n --check has no check for keys that differ only in case or a trailing … or :')
else {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'i18n.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' })
  const lines = (r.stdout + r.stderr).split('\n').filter((l) => /twins say two things/.test(l))
  lines.length ? fail(`R9q-5: ${lines.slice(0, 4).join(' | ')}`) : ok('R9q-5: case and … / : twins translate the same in every language')
}
for (const [lang, k, want] of [['zh-CN', 'passed', '已通过'], ['zh-CN', 'Passed', null], ['es', 'running', 'en ejecución'], ['es', 'Running', 'En ejecución']]) {
  const d = JSON.parse(readFileSync(path.join(ROOT, 'panel', 'locales', lang + '.json'), 'utf8'))
  if (want && d[k] !== want) fail(`R9q-5: ${lang} "${k}" is "${d[k]}", not "${want}"`)
}

// ---- 6: one casing for a badge's state word
const badges = []
const re6 = /h\('span', \{ class: `(?:pill|badge|ci|pipe-badge)[^`]*`[^}]*\}, (?:icon\([^)]*\), )?ciWord\(/g
let mm
while ((mm = re6.exec(src))) badges.push(src.slice(mm.index, mm.index + 80))
const label = /function ciLabel|const ciLabel/.test(src)
!label ? fail('R9q-6: there is no one badge label (ciLabel) for the state word') : badges.length ? fail(`R9q-6: a badge shows the lower-case state word: ${badges[0]}`) : ok('R9q-6: every state badge shows its word from ciLabel')
console.log(bad ? `R9q words: ${bad} failed` : 'R9q words: all passed')
process.exit(bad ? 1 : 0)

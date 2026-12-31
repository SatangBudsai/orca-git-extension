// Round 9r: the checks that need no page. Every check here fails on e0a3ceb.
//  4. "key" and "key|variant" are twins: the same word in the list and on the page (Merge blocked); i18n --check
//     compares them, and a pair that differs on purpose is listed with its reason in terms.json.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
const ROOT = process.argv[2] || '.'
let bad = 0
const fail = (m) => (bad++, console.log('CHECK FAIL', m))
const ok = (m) => console.log('CHECK ok', m)
const i18n = readFileSync(path.join(ROOT, 'tools', 'i18n.mjs'), 'utf8')
if (!/key\|variant|split\('\|'\)\[0\]/.test(i18n)) fail('R9r-4: the twins check leaves out "key|variant"')
else ok('R9r-4: the twins check compares "key" with "key|variant"')
for (const lang of ['es', 'ja', 'ko', 'th', 'zh-CN']) {
  const d = JSON.parse(readFileSync(path.join(ROOT, 'panel', 'locales', lang + '.json'), 'utf8'))
  d['Merge blocked'] === d['Merge blocked|short'] ? ok(`R9r-4 ${lang}: Merge blocked is one text (${d['Merge blocked']})`) : fail(`R9r-4 ${lang}: Merge blocked is "${d['Merge blocked']}" on the page, "${d['Merge blocked|short']}" in the list`)
}
const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'i18n.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' })
const tw = (r.stdout + r.stderr).split('\n').filter((l) => /twins say two things/.test(l))
tw.length ? fail(`R9r-4: ${tw.slice(0, 4).join(' | ')}`) : ok('R9r-4: no twin says two things')
console.log(bad ? `R9r words: ${bad} failed` : 'R9r words: all passed')
process.exit(bad ? 1 : 0)

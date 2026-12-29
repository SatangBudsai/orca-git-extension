// Round 9, item 7: counts read in the singular for one, and the Spanish words a reviewer marked wrong stay right.
//   node tests/words.mjs
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = readFileSync(path.join(root, 'panel', 'app.js'), 'utf8')
const loc = (l) => JSON.parse(readFileSync(path.join(root, 'panel', 'locales', l + '.json'), 'utf8'))
let bad = 0
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++ }

// English: each count with a plural verb or noun has its singular beside it
for (const [one, many] of [
  ["t('needs attention')", "t('need attention')"],
  ["t('{n} needs you'", "t('{n} need you'"],
  ["t('{n} file changed'", "t('{n} files changed'"],
  ["t('{n} commit behind'", "t('{n} commits behind'"],
  ["t('{n} commit ahead'", "t('{n} commits ahead'"],
  ["t('{n} hidden line'", "t('{n} hidden lines'"],
  ["t('1 more branch or tag on this commit')", "t('{n} more branches and tags on this commit'"]
]) check(src.includes(one) && src.includes(many), `singular beside ${many}`)
check(/vars\.n === 1 && DICT\[s \+ '\|one'\]/.test(src), "t() reads '|one' for a count of one")

// Spanish
const es = loc('es')
const ai = Object.entries(es).filter(([, v]) => /\bAI\b/.test(v))
check(ai.length === 0, `Spanish says IA, not AI (${ai.length} left${ai.length ? ': ' + ai[0][1] : ''})`)
check(es['Commit all'] === 'Hacer commit de todo', 'Spanish "Commit all" is "Hacer commit de todo"')
check(es['{given} of {need} required'] === '{given} de {need} aprobaciones', 'Spanish "1 de 2 aprobaciones"')
check(es['Open|one'] === 'Abierta' && /t\('Open\|one'\)/.test(src), 'one request reads "Abierta"')
for (const k of ['{n} selected', '{n} open', '{n} failed', '{n} changed']) check(!!es[k + '|one'] && es[k + '|one'] !== es[k], `Spanish singular for ${k}`)

// every language has every '|one' key the code lists
for (const f of readdirSync(path.join(root, 'panel', 'locales')).filter((f) => f.endsWith('.json'))) {
  const j = loc(f.replace('.json', ''))
  const miss = [...src.matchAll(/t\('([^']+\|one)'\)/g)].map((m) => m[1]).filter((k) => !j[k])
  check(!miss.length, `${f}: singular forms present${miss.length ? ' (missing ' + miss[0] + ')' : ''}`)
}
console.log(bad ? `${bad} failed` : 'all passed')
process.exit(bad ? 1 : 0)

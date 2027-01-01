// Round 9u: the words checks (run: node tests/r9u-words.mjs <repo root>)
import { readFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2] || '.')
const L = (lc) => JSON.parse(readFileSync(path.join(root, 'panel', 'locales', lc + '.json'), 'utf8'))
const bad = []

// 3: no space between two Japanese words, or two Chinese ones, in ja and zh-CN; a space stays only beside Latin
// letters, digits or a placeholder that holds them ({state}, {noun}, {button} and {tab} hold words of the language)
const C = '[\\u3040-\\u30ff\\u3400-\\u9fff\\u3000-\\u303f\\uff00-\\uffef]'
const P = '\\{(?:state|noun|button|tab)\\}'
const re = new RegExp(`${C} +${C}|${C} +${P}|${P} +${C}`, 'u')
for (const lc of ['ja', 'zh-CN']) for (const [k, v] of Object.entries(L(lc))) if (typeof v === 'string' && re.test(v)) bad.push(`${lc} "${k.slice(0, 50)}": a space between two words: ${v.slice(0, 60)}`)
if (L('ja')['Pipeline {state}'] !== 'パイプライン{state}') bad.push(`ja "Pipeline {state}" is "${L('ja')['Pipeline {state}']}", want パイプライン{state}`)

for (const b of bad.slice(0, 40)) console.log('CHECK FAIL R9u-words ' + b)
console.log(bad.length ? `R9u words: ${bad.length} failed` : 'R9u words: all passed')
process.exit(bad.length ? 1 : 0)

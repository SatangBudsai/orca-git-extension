// Round 9o, items 7, 8, 14, 15 and 16: words a picture cannot hold to. Reads panel/app.js and the locales.
import { readFileSync } from 'node:fs'
import path from 'node:path'
const root = process.argv[2] || '.'
const app = readFileSync(path.join(root, 'panel', 'app.js'), 'utf8')
const L = Object.fromEntries(['es', 'ja', 'ko', 'th', 'zh-CN'].map((l) => [l, JSON.parse(readFileSync(path.join(root, 'panel', 'locales', `${l}.json`), 'utf8'))]))
let bad = 0
const check = (id, good, what) => { console.log(`CHECK ${good ? 'ok' : 'FAIL'} ${id}: ${what}`); if (!good) bad++ }
// 7: the "me" form in Repo Overview and the MR list
check('R9o-7 en', !/['"]opened by you|['"]Opened by you/.test(app) && /t\('Opened by me'\)/.test(app), 'Repo Overview and the MR list both say "by me"')
for (const [l, d] of Object.entries(L)) check(`R9o-7 ${l}`, !!d['opened by me'] && !!d['Opened by me'], `"opened by me" is translated (${d['opened by me']} / ${d['Opened by me']})`)
// 8
check('R9o-8 es pill', L.es['Opened by me'] && !/^Abiertas/.test(L.es['Opened by me']), `one request's pill is singular (${L.es['Opened by me']})`)
check('R9o-8 es Todas', L.es['All|mr'] === 'Todas' && /t\('All\|mr'\)/.test(app), `the MR list's All agrees with Abiertas (${L.es['All|mr']})`)
check('R9o-8 th', L.th['Updated {when}'] && !/ \{when\}/.test(L.th['Updated {when}']), `no space before the time (${L.th['Updated {when}']})`)
const koJob = Object.entries(L.ko).filter(([k, v]) => /\bjob/i.test(k) && /(?<!\{)job(?!\})/i.test(v))
check('R9o-8 ko', !koJob.length, koJob.length ? `the English word stays: ${koJob.map(([, v]) => v).join(', ')}` : 'job is 작업')
// 14: short ages in the branch list
for (const [l, d] of Object.entries(L)) check(`R9o-14 ${l}`, !!d['{n}w|short'] && !!d['{n}d|short'], `short ages (${d['{n}w|short']}, ${d['{n}d|short']})`)
// 15: durations in each language's units
for (const [l, d] of Object.entries(L)) check(`R9o-15 ${l}`, !!d['{m}m {s}s|dur'] && d['{m}m {s}s|dur'] !== '{m}m {s}s', `durations (${d['{m}m {s}s|dur']})`)
// 16: English says Checkout as the label
check('R9o-16 en', !/t\('Check out(\||')/.test(app) && !/t\('Switch to it'\)/.test(app), 'the action\'s label is "Checkout"')
process.exit(bad ? 1 : 0)

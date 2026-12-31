// Round 9p: the points that are words or source, checked without a browser. Every check fails on 9fd5ca0.
// node tests/r9p-words.mjs <repo root>
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(process.argv[2] || '..')
const read = (p) => readFileSync(path.join(root, p), 'utf8')
const loc = (l) => JSON.parse(read(`panel/locales/${l}.json`))
const app = read('panel/app.js')
const css = read('panel/style.css')
const worker = ['worker/main.mjs', 'worker/hosts.mjs', 'worker/texts.mjs'].map(read).join('\n')
let bad = 0
const check = (ok, name, why) => { console.log(ok ? 'CHECK ok' : 'CHECK FAIL', name, ok ? '' : why); if (!ok) bad++ }

// 14: the style sheet's braces parse
let cssFaults = null
try { cssFaults = (await import(pathToFileURL(path.join(root, 'tools/css-check.mjs')).href).then((m) => m.cssFaults))(css) } catch (e) { cssFaults = [`tools/css-check.mjs: ${e.message}`] }
check(cssFaults.length === 0, 'R9p-14 style.css braces parse', cssFaults.slice(0, 3).join('; '))

// 17: th Discard is ละทิ้ง and Unstage is ยกเลิก Stage everywhere
const th = loc('th')
const thBad = Object.entries(th).filter(([k, v]) => (/discard/i.test(k) && !v.includes('ละทิ้ง')) || (/unstage/i.test(k) && !v.includes('ยกเลิก Stage')) || /\b(Discard|Unstage)\b/.test(v))
check(!thBad.length, 'R9p-17 th Discard = ละทิ้ง, Unstage = ยกเลิก Stage', thBad.slice(0, 4).map(([k, v]) => `${k} → ${v}`).join('; '))
const terms = JSON.parse(read('tools/terms.json'))
check(terms.th.terms.some((x) => x.en === 'discard' && x.use === 'ละทิ้ง') && terms.th.terms.some((x) => x.en === 'unstage' && x.use === 'ยกเลิก Stage'), 'R9p-17 both in tools/terms.json', 'missing from terms.json')

// 18: es commit is never "confirmar" (Confirm itself may be)
const es = loc('es')
const esBad = Object.entries(es).filter(([k, v]) => /\bconfirmar\b/i.test(v) && k !== 'Confirm')
check(!esBad.length, 'R9p-18 es: no bare "confirmar" for commit', esBad.map(([k, v]) => `${k} → ${v}`).join('; '))
check((terms.es.terms.find((x) => x.en === 'commit')?.avoid || []).includes('confirmar'), 'R9p-18 "confirmar" on the avoid list', 'not on the avoid list')

// 19: Settings labels wrap (no ellipsis on the Git settings labels)
check(!/h\('label', \{ class: 'ellipsis', title: f\.label, for: el\.id \}/.test(app) && /\.cfg-field > label \{[^}]*white-space: normal/.test(css), 'R9p-19 Settings labels wrap', 'a Git settings label is still cut with …')

// 21: Repo Overview, canceled
check(!/Repos overview'/.test(worker) && !/was cancelled'/.test(worker), 'R9p-21 "Repo Overview" and "canceled" in the worker texts', 'worker still says "Repos overview" or "cancelled"')

// 22: detached tab names go through translation
check(!/label: `Commit \$\{/.test(app) && !/label: `Pipelines \$\{/.test(app) && !/'mrDiff' \? ' diff' : ''/.test(app), 'R9p-22 detached tab names translated', 'a tab name is still built in English')

// 23: the auto stash message is in the user's language (nothing reads it back by its words)
check(/tr\('Auto stash before switching to \{ref\}'/.test(worker) && !/stash.*Auto stash before switching to \$\{/.test(worker) && !/Auto stash before switching/.test(app), 'R9p-23 the auto stash message is translated', 'the stash message is fixed English')

// 24: the pipeline page has one "Open in browser", no bare "Open" beside it
check(!/openLink\(p\.url\) \}, icon\('open', 12\), t\('Open'\)\)/.test(app) && !/openLink\(j\.url\) \}, icon\('open', 12\), t\('Open'\)\)/.test(app), 'R9p-24 one name for opening a pipeline', 'the pipeline page still has "Open" beside "Open in browser"')

// 25: zh-CN and ko Retry failed name the jobs
const zh = loc('zh-CN'), ko = loc('ko')
check(zh['Retry failed'] === '重试失败的作业' && /작업/.test(ko['Retry failed'] || ''), 'R9p-25 Retry failed names the jobs', `zh-CN "${zh['Retry failed']}", ko "${ko['Retry failed']}"`)

// 12: GitHub and Bitbucket say pull requests where the text names them without asking the host
const pr = ['Could not load pull requests', 'No open pull requests', 'No pull requests', 'Pull requests could not be loaded']
check(pr.every((k) => app.includes(`t('${k}')`)) && /function prOnly\(/.test(app), 'R9p-12 pull request forms', 'no pull request form of the list texts')
for (const l of ['es', 'ja', 'ko', 'th', 'zh-CN']) { const d = loc(l); const miss = pr.filter((k) => !d[k]); check(!miss.length, `R9p-12 ${l} translates the pull request forms`, miss.join(', ')) }

// 6: the MR tab's error lines go through the worker-text translator, as Pipelines' do
check(/runtimeWords\(wt\(e\)\)/.test(app) && /runtimeWords\(wt\(signedOut\(/.test(app), 'R9p-6 MR tab errors translated', 'the MR tab shows the worker\'s English error')

console.log(bad ? `R9p words: ${bad} failed` : 'R9p words: all passed')
process.exit(bad ? 1 : 0)

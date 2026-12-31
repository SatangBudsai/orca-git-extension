// Round 9r: the checks that need no page. Every check here fails on e0a3ceb.
//  4. "key" and "key|variant" are twins: the same word in the list and on the page (Merge blocked); i18n --check
//     compares them, and a pair that differs on purpose is listed with its reason in terms.json.
//  6-13 (second part, the words of all five languages): a text names a control by that control's own word (and
//     i18n --check holds every such text to it); es agreement, one key per sentence; es/zh-CN labels are not tags;
//     zh-CN 创建 and 开放; th one word each for sign in, Drop, Reword, detached, Undo and path, and a button, its
//     dialog, its progress and its result share their word in every language; the report's rows 21-27; the taste
//     table's six; Repo Overview's group counts what its top counts, in the same words.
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
const L = Object.fromEntries(['es', 'ja', 'ko', 'th', 'zh-CN'].map((l) => [l, JSON.parse(readFileSync(path.join(ROOT, 'panel', 'locales', l + '.json'), 'utf8'))]))
const terms = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'terms.json'), 'utf8'))
const app = readFileSync(path.join(ROOT, 'panel', 'app.js'), 'utf8')
const worker = readFileSync(path.join(ROOT, 'worker', 'main.mjs'), 'utf8')
const has = (l, k, w, msg) => (L[l][k] || '').includes(w) ? ok(`${msg} ${l}: ${JSON.stringify(L[l][k]).slice(0, 70)}`) : fail(`${msg} ${l}: ${JSON.stringify(k).slice(0, 60)} → ${JSON.stringify(L[l][k])} (wants ${w})`)
const not = (l, k, w, msg) => !(L[l][k] || '').includes(w) ? ok(`${msg} ${l}: no ${w}`) : fail(`${msg} ${l}: ${JSON.stringify(k).slice(0, 60)} → ${JSON.stringify(L[l][k])} (holds ${w})`)
// 6
;(terms.controls || []).includes('Check again') && terms.control_names && /control_names/.test(i18n) ? ok('R9r-6: i18n --check holds a text to the control it names') : fail('R9r-6: no control-name rule in i18n --check / terms.json')
const BB = Object.keys(L.es).filter((k) => /press Check again in Git Control/.test(k))
for (const k of BB) for (const l of ['ja', 'th', 'zh-CN']) has(l, k, L[l]['Check again'], 'R9r-6 Check again')
has('th', 'Bitbucket runs a pipeline again as a whole: use Retry all', L.th['Retry all'], 'R9r-6 Retry all'); has('ko', 'Bitbucket runs a pipeline again as a whole: use Retry all', L.ko['Retry all'], 'R9r-6 Retry all')
for (const l of ['es', 'th']) has(l, 'this repository has no remote; add one in Settings → Remotes', L[l].Settings, 'R9r-6 Settings')
for (const k of Object.keys(L.es).filter((k) => /Reflog tab/.test(k))) has('zh-CN', k, '引用日志', 'R9r-6 Reflog')
const tc = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'i18n.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' })
const named = (tc.stdout + tc.stderr).split('\n').filter((l) => /names "|names the control|by another word/.test(l))
named.length ? fail(`R9r-6/10: ${named.slice(0, 3).join(' | ')}`) : ok('R9r-6/10: i18n --check finds no control or action said by another word')
// 7
has('es', 'merged', 'fusionada', 'R9r-7'); not('es', 'merged', 'fusionadas', 'R9r-7')
L.es['locked|mr'] === 'bloqueada' && L.es.locked === 'bloqueado' && /t\('locked\|mr'\)/.test(app) ? ok('R9r-7 es: an MR is bloqueada, a worktree bloqueado') : fail('R9r-7 es: an MR\'s locked state shares the worktree\'s masculine word')
L.es['it is already merged'] === 'ya está fusionada' && /t\('it is already merged'\)/.test(app) && /say\('It is merged'\)/.test(worker) ? ok('R9r-7 es: one sentence per state (ya está fusionada)') : fail('R9r-7 es: the state is put into "it is already {state}"')
// 8
L.es.Tag === 'Etiqueta' && L.es.Labels === 'Labels' && L.es.label === 'label' ? ok('R9r-8 es: Etiqueta is the tag, labels are labels') : fail(`R9r-8 es: Tag ${L.es.Tag}, Labels ${L.es.Labels}`)
L['zh-CN'].Labels === '标记' && L['zh-CN']['All labels'] === '所有标记' && terms['zh-CN'].terms.some((x) => x.en === 'label' && x.use === '标记') ? ok('R9r-8 zh-CN: labels are 标记') : fail(`R9r-8 zh-CN: Labels ${L['zh-CN'].Labels}`)
// 9
for (const k of ['opened by me', 'Opened by me', 'You opened it', '{author} · opened {ago} · {repo}']) has('zh-CN', k, '创建', 'R9r-9 opened')
for (const k of ['{n} open', 'Open|state', 'Open|one', 'No open merge requests', 'open', '{n} open:']) has('zh-CN', k, '开放', 'R9r-9 open')
// 10
has('ko', '{n} joined|one', '합침', 'R9r-10 joined'); not('zh-CN', '{n} joined', '合并', 'R9r-10 joined')
const th = L.th, thv = Object.values(th).join('\n')
!/ลงชื่อเข้าใช้|เลิกทำ|พาธ|detached/.test(thv) && !/Reword|Drop /.test(Object.entries(th).filter(([k]) => !/^Drop$|^Reword$/.test(k)).map(([, v]) => v).join('\n')) ? ok('R9r-10 th: one word each for sign in, Drop, Reword, detached, Undo and path') : fail('R9r-10 th: ' + ['ลงชื่อเข้าใช้', 'เลิกทำ', 'พาธ', 'detached'].filter((w) => thv.includes(w)).join(', '))
terms.families && /TERMS\.families/.test(i18n) ? ok('R9r-10: i18n --check holds a button, its dialog, progress and result to one word') : fail('R9r-10: no families rule')
// 11
not('es', 'Commit or stash your changes before squashing', 'aplastar', 'R9r-11 squash'); not('es', 'bad pipeline or job id', 'trabajo', 'R9r-11 job')
for (const k of ['commit message is empty', 'message is empty', 'Write a commit message first']) not('zh-CN', k, '信息', 'R9r-11 消息')
has('ko', 'Image is larger than 3 MB: open it in the editor to view', '에디터', 'R9r-11 editor'); has('th', 'Image is larger than 3 MB: open it in the editor to view', 'เอดิเตอร์', 'R9r-11 editor')
!/Opened Reviews/.test(worker) && L.es['Opened MR / PR'] ? ok('R9r-11: the worker answers "Opened MR / PR"') : fail('R9r-11: "Opened Reviews" names a tab that does not exist')
has('ja', 'Pipeline restarted', '再実行', 'R9r-11 restarted')
// 12
L['zh-CN'].Graph === '提交图' && L['zh-CN']['Name|person'] === '姓名' && /t\('Name\|person'\)/.test(app) && L.th.Identity === 'ข้อมูลผู้ใช้' ? ok('R9r-12: 提交图, 姓名, ข้อมูลผู้ใช้') : fail('R9r-12: zh-CN Graph/Name or th Identity')
has('ja', 'Delete source branch when merge request is accepted', 'マージされたら', 'R9r-12')
has('th', 'merged', 'Merge แล้ว', 'R9r-12 case'); not('th', 'Clear the filter to see every merge request.', 'Merge Request', 'R9r-12 case'); not('es', 'HEAD is detached; check out a branch to push', 'Push', 'R9r-12 case')
// 13
;/rovScore\(r\) >= 3\)\.length/.test(app) && /t\('\{n\} need attention'/.test(app) && !/t\('\{n\} need you'/.test(app) ? ok('R9r-13: a group counts what the top counts, in its words') : fail('R9r-13: the group says "need you" over a different count')
// 17 (third part): the header's word for a branch with no remote branch, on Repo Overview too
!/t\('no upstream'\)/.test(app) && /r\.upstream \? t\('up to date'\) : t\('not published'\)/.test(app) ? ok('R9r-17: "not published" in the header and on Repo Overview') : fail('R9r-17: the header says "not published", Repo Overview "no upstream"')
// 22 (fourth part): Repo Overview's button says what it fetches, not the toolbar's "Fetch all (prune)"
;/cmd\('fetch', t\('Fetch every repository'\)/.test(app) && /rov-fetch-all-ph[^\n]*t\('Fetch every repository'\)/.test(app) && Object.values(L).every((d) => d['Fetch every repository'] && d['Fetch every repository'] !== d['Fetch all']) ? ok('R9r-22: "Fetch every repository" on Repo Overview, in six languages') : fail('R9r-22: Repo Overview\'s "Fetch all" shares its name with the toolbar\'s')
console.log(bad ? `R9r words: ${bad} failed` : 'R9r words: all passed')
process.exit(bad ? 1 : 0)

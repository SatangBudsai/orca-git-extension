// Round 9t, items 3, 6 and 7: the words. Every point fails on 840564d.
import { readFileSync } from 'fs'
import { execFileSync } from 'child_process'
import path from 'path'
const root = path.resolve(process.argv[2] || '..')
const L = (lc) => JSON.parse(readFileSync(path.join(root, 'panel', 'locales', `${lc}.json`), 'utf8'))
const src = readFileSync(path.join(root, 'panel', 'app.js'), 'utf8')
const bad = []
const want = (lc, k, test, why) => { const v = L(lc)[k]; if (!(typeof test === 'string' ? v === test : test(v || ''))) bad.push(`${lc} ${JSON.stringify(k)} is ${JSON.stringify(v)}: ${why || 'want ' + JSON.stringify(test)}`) }
// 3: the merge box's pipeline line is a state and a sha, no sentence, in every language
if (/t\('for \{sha\}'/.test(src) || !/' · ' \+ d\.headSha\.slice\(0, 8\)/.test(src)) bad.push('the merge box says "Pipeline failed for {sha}" as a sentence, not "Pipeline failed · {sha}"')
// 6.1: zh-CN open is 开放中 in every form, the count keeps its word at n = 1
for (const k of ['{n} open', '{n} open|one', 'Open|state', 'No open merge requests', 'No open pull requests', 'Every open one']) want('zh-CN', k, (v) => v.includes('开放中'), 'open is 开放中')
want('zh-CN', 'Not open', (v) => v === '未开放', 'round 9u: Not open is 未开放')
// 6.2, 6.3: Updated {when} reads with "just now" and "30m ago"
want('zh-CN', 'Updated {when}', '{when}更新'); want('ja', 'Updated {when}', '{when}更新')
want('ja', '{author} · opened {ago} · {repo}', (v) => !/\{ago\}に/.test(v), 'no "たった今に"'); want('ja', 'merged {ago}', (v) => !/\{ago\}に/.test(v), 'no "たった今に"')
// 6.4: ja passed is 成功, also in the notification
want('ja', 'Pipeline passed', 'パイプラインが成功しました'); want('ja', 'Will merge when the pipeline passes', (v) => v.includes('成功'), 'passes is 成功')
// 6.5: prune and clean are two words in zh-CN, es and ko
for (const lc of ['zh-CN', 'es', 'ko']) { const d = L(lc); if (d['Pruned'] === d['Cleaned'] || d['Prune'] === d['Clean untracked files…'].replace(/…$/, '')) bad.push(`${lc}: Pruned and Cleaned read the same (${d['Pruned']})`) }
want('zh-CN', 'Fetch & prune', (v) => v.includes('修剪'), 'prune is 修剪'); want('es', 'Prune', 'Podar'); want('ko', 'Prune', '가지치기')
// 6.8, 6.9, 10, 12, 13, 14
want('zh-CN', 'Assigned to you', '已指派给你'); want('th', 'nothing to abort', 'ไม่มีอะไรให้หยุดและย้อนกลับ'); want('ko', 'In line · {n}', '대기열 · {n}')
want('ko', 'tags on branch', '브랜치의 태그'); want('ja', 'Explain', 'AI で説明'); want('th', 'bad pipeline or job id', (v) => v.includes('Job'), 'Job as Thai writes it elsewhere')
// 7: one table of concepts with one word per language, read by i18n --check
const T = JSON.parse(readFileSync(path.join(root, 'tools', 'terms.json'), 'utf8'))
const need = { states: ['open', 'merged', 'closed', 'draft', 'passed', 'failed', 'running', 'waiting', 'canceled', 'skipped', 'blocked', 'approved', 'not published', 'up to date', 'clean', 'changed', 'conflict'], actions: ['stage', 'unstage', 'discard', 'commit', 'amend', 'fetch', 'pull', 'push', 'prune', 'clean', 'garbage collect', 'checkout', 'switch', 'merge', 'rebase', 'squash', 'cherry-pick', 'revert', 'reset', 'undo', 'abort', 'cancel', 'continue', 'skip', 'retry', 'approve', 'revoke', 'assign', 'request changes', 'comment', 'close', 'delete', 'remove', 'drop', 'apply', 'pop', 'copy', 'open', 'install', 'sign in'], things: ['repository', 'branch', 'remote', 'tag', 'label', 'worktree', 'stash', 'reflog', 'commit', 'hunk', 'job', 'stage', 'pipeline', 'merge request', 'pull request', 'reviewer', 'assignee', 'profile'] }
for (const [g, names] of Object.entries(need)) for (const n of names) { const c = T.concepts?.[g]?.[n]; if (!c || !c.en?.length || !['es', 'ja', 'ko', 'th', 'zh-CN'].every((lc) => c[lc]?.length)) bad.push(`terms.json has no ${g} concept "${n}" with its word in five languages`) }
if (!/TERMS\.concepts/.test(readFileSync(path.join(root, 'tools', 'i18n.mjs'), 'utf8'))) bad.push('i18n --check does not read the concepts')
else { let out = ''; try { out = execFileSync(process.execPath, [path.join(root, 'tools', 'i18n.mjs'), '--check'], { cwd: root, encoding: 'utf8' }) } catch (e) { out = String(e.stdout || '') + 'FAILED' } if (/FAILED|✗/.test(out)) bad.push('i18n --check reports faults: ' + (out.match(/✗[^\n]*/) || [''])[0].slice(0, 160)) }
// Part 5, D: every date in the code goes through the one formatter (fmtDate in the panel, fmtTime in the worker)
for (const f of ['panel/app.js', 'worker/main.mjs']) { const src = readFileSync(path.join(root, f), 'utf8').split('\n'); src.forEach((l, i) => { if (/toLocale(Date|Time)String|Intl\.DateTimeFormat|toLocaleString\([^)]*(dateStyle|timeStyle|month|hour)/.test(l) && !/^\s*(return d\.toLocaleString|function fmtTime)/.test(l)) bad.push(`${f}:${i + 1} formats a date outside the one formatter`) }); if (!/function (fmtDate|fmtTime)/.test(src.join('\n'))) bad.push(`${f} has no date formatter`) }
for (const b of bad) console.log('CHECK FAIL R9t-words ' + b)
console.log(bad.length ? `R9t words: ${bad.length} failed` : 'R9t words: all passed')
process.exit(bad.length ? 1 : 0)

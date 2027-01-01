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

// part 2, item 1 (code): a worker's words (x.reason, x.error) never reach the screen as they are: through wt(),
// mergeReason() or t(); and every static word of index.html and tab.html is set again, in the language, by app.js
const app = readFileSync(path.join(root, 'panel', 'app.js'), 'utf8')
const lines = app.split('\n')
lines.forEach((ln, i) => {
  if (/^\s*\/\//.test(ln)) return
  for (const m of ln.matchAll(/(title:\s*|h\([^()]*\)\s*,\s*|,\s*)\b([a-z]\w*)\.(reason|error)\b(?!\s*[?&|=!<>.(\[]|\s*\?\?)/g)) {
    const before = ln.slice(0, m.index + m[0].length - m[2].length - m[3].length - 1)
    if (/(wt|mergeReason|workerText|t)\(\s*$/.test(before)) continue
    if (!/h\(|title:/.test(ln)) continue
    bad.push(`app.js:${i + 1}: ${m[2]}.${m[3]} shown without wt(): ${ln.trim().slice(0, 90)}`)
  }
})
for (const f of ['tab.html', 'index.html']) {
  const html = readFileSync(path.join(root, 'panel', f), 'utf8')
  for (const m of html.matchAll(/<(\w+)[^>]*\bid="([\w-]+)"[^>]*>/g)) {
    const [tag, , id] = [m[0], m[1], m[2]]
    for (const a of ['title', 'aria-label', 'placeholder', 'alt']) {
      const v = new RegExp(`\\b${a}="([^"]*[A-Za-z][^"]*)"`).exec(tag)?.[1]
      if (!v) continue
      // app.js must set this attribute on this element: $('#id') … .title = / setAttribute('aria-label'
      const near = lines.some((ln, i) => (ln.includes(`#${id}`) || ln.includes(`'${id}'`)) && lines.slice(Math.max(0, i - 2), i + 4).join('\n').match(a === 'title' ? /\.title\s*=/ : new RegExp(`setAttribute\\('${a}'`)))
      if (!near) bad.push(`${f} #${id} ${a}="${v}" is never set again in the panel's language`)
    }
  }
}

// part 2, item 2: the reviewer's words
{
  const th = L('th'), ja = L('ja'), es = L('es'), ko = L('ko')
  for (const [k, v] of Object.entries(th)) if (/โทเค็น/.test(v)) bad.push(`th "${k.slice(0, 40)}": token is written "token" everywhere, not โทเค็น`)
  if (/ตัวช่วยเก็บรหัส/.test(Object.values(th).join('\n'))) bad.push('th: "Credential helper" as in its Settings label, not ตัวช่วยเก็บรหัส')
  if (th['Reset {branch} to here…'] !== 'Reset {branch} มาที่นี่…' || th['Reset here…'] !== 'Reset มาที่นี่…') bad.push(`th Reset: "${th['Reset {branch} to here…']}" / "${th['Reset here…']}"`)
  if (th['just now'] !== th['now|short']) bad.push(`th "just now" is "${th['just now']}", the short one "${th['now|short']}": one word`)
  for (const k of ['{n} selected', '{n} selected|one', '{n} failed', '{n} failed|one']) if (ja[k] && !/件/.test(ja[k])) bad.push(`ja "${k}" = ${ja[k]}: 件 as its siblings`)
  if (ja['Amend'] !== '修正') bad.push(`ja Amend = ${ja['Amend']}, want 修正`)
  if (es['Comment on old line {n}'] !== 'Comentar la línea {n} anterior' || es['Comment on new line {n}'] !== 'Comentar la línea {n} nueva') bad.push(`es Comment on old/new line: "${es['Comment on old line {n}']}" / "${es['Comment on new line {n}']}"`)
  if (ko['Amend'] !== '커밋 수정') bad.push(`ko Amend = ${ko['Amend']}, want 커밋 수정`)
}

// part 3: the 33 word faults of the second reading (WORDS.md), as decided
{
  const E = JSON.parse(readFileSync(path.join(root, 'panel', 'locales', 'es.json'), 'utf8'))
  const W = { es: E, ja: L('ja'), ko: L('ko'), th: L('th'), zh: L('zh-CN') }
  const is = (lc, k, want) => { const v = W[lc][k]; if (typeof want === 'function' ? !want(v || '') : v !== want) bad.push(`${lc} "${k.slice(0, 50)}" = "${String(v).slice(0, 60)}"${typeof want === 'string' ? `, want "${want}"` : ''}`) }
  is('es', 'Earlier this month', 'Antes, este mes'); is('ja', 'Earlier this month', '今月 (それ以前)'); is('ko', 'Earlier this month', '이번 달 (그 이전)'); is('th', 'Earlier this month', 'ก่อนหน้านี้ในเดือนนี้')
  is('es', 'Nobody is assigned and nobody was asked to review it', 'Sin asignar y sin revisores solicitados')
  is('es', 'the saved Git login is not signed in to {host}', (v) => !/inicio de sesión.*iniciado sesión/.test(v))
  for (const lc of ['es', 'ja', 'ko', 'th', 'zh']) if ('findRepos runs on a remote host' in W[lc]) bad.push(`${lc}: "findRepos runs on a remote host" is never shown: not translated`)
  for (const [k, v] of Object.entries(E)) if (/conflict marker/i.test(k) && /marcas de conflicto/.test(v)) bad.push(`es "${k}": marcadores de conflicto`)
  is('ja', 'Message for {branch}', '{branch} のコミットメッセージ'); is('ja', 'Message for {branch} · Ctrl+Enter', '{branch} のコミットメッセージ · Ctrl+Enter')
  is('ja', 'An AI agent reads your diff and drafts a message. Nothing is committed until you choose.', (v) => !/ 差分/.test(v))
  is('ja', 'Squash commits when merge request is accepted', (v) => /マージされたら/.test(v))
  for (const [k, v] of Object.entries(W.th)) {
    if (/global/i.test(k) && /ทั้งเครื่อง/.test(v)) bad.push(`th "${k.slice(0, 40)}": Global, not ทั้งเครื่อง`)
    if (/identit/i.test(k) && /ตัวตน/.test(v)) bad.push(`th "${k.slice(0, 40)}": ข้อมูลผู้ใช้, not ตัวตน`)
    if (/conflict marker/i.test(k) && /เครื่องหมาย Conflict/.test(v)) bad.push(`th "${k.slice(0, 40)}": Conflict marker`)
    if (/instructions/i.test(k) && /คำสั่ง/.test(v)) bad.push(`th "${k.slice(0, 40)}": instructions are คำแนะนำ, คำสั่ง is Commands`)
    if (/Global[\u0e00-\u0e7f]/.test(v)) bad.push(`th "${k.slice(0, 40)}": a space after Global`)
  }
  is('th', 'Global', 'Global'); is('th', 'Instructions', 'คำแนะนำเพิ่มเติม'); is('th', 'Updated {when}', 'อัปเดต {when}')
  is('th', 'Requires {n} approvals', 'ต้องได้รับการอนุมัติ {n} คน'); is('th', 'Requires {n} approval', 'ต้องได้รับการอนุมัติ {n} คน')
  for (const [k, v] of Object.entries(W.th)) if (/^See its pipelines here/.test(k) && /ของที่นี่/.test(v)) bad.push(`th "${k.slice(0, 40)}": ของที่นี่`)
  is('th', 'HEAD will be detached at {hash}. Create a branch if you want to keep new commits.', (v) => !/Branchที่/.test(v))
  is('th', 'Your commits will be replayed on top of it. Avoid this on branches others already pulled.', (v) => !/เล่นซ้ำ|เลี่ยงบน/.test(v))
  is('th', '{n} of {total} repos need you:', (v) => !/ต้องการคุณ/.test(v))
  is('zh', 'It is not open', '未处于开放状态'); is('zh', 'Not open', '未开放'); is('zh', 'All open', '全部开放中的'); is('zh', 'Instructions', '指令')
  for (const [k, v] of Object.entries(W.zh)) {
    if (/profile/i.test(k) && /配置文件/.test(v)) bad.push(`zh-CN "${k.slice(0, 40)}": 身份配置, not 配置文件`)
    if (/\bagent/i.test(k) && !/proxy/i.test(k) && /代理/.test(v)) bad.push(`zh-CN "${k.slice(0, 40)}": 智能体 (代理 is only the HTTP proxy)`)
    if (/open and merged|Nothing of yours is open/.test(k) && /打开的/.test(v)) bad.push(`zh-CN "${k.slice(0, 40)}": 开放中的`)
    if (/ “/.test(v) && /[\u3400-\u9fff] “/.test(v)) bad.push(`zh-CN "${k.slice(0, 40)}": a space before “`)
  }
  is('zh', 'Push and create the {noun} on {service} right here', (v) => !/在此处于/.test(v))
  const app = readFileSync(path.join(root, 'panel', 'app.js'), 'utf8'), main = readFileSync(path.join(root, 'worker', 'main.mjs'), 'utf8')
  if (!app.includes("'Force: unlock it and discard its uncommitted changes'")) bad.push('en: Force: unlock it and discard its uncommitted changes')
  if (!app.includes("'AI resolved {n} file. Review it before you commit.'")) bad.push('en: AI resolved {n} file. Review it')
  if (!main.includes('the Git on this computer is older. Update it.')) bad.push('en: the Git on this computer is older. Update it.')
  // terms.json: one word each, and the pairs that must differ in one group
  const T = JSON.parse(readFileSync(path.join(root, 'tools', 'terms.json'), 'utf8')).concepts?.things || {}
  for (const n of ['conflict marker', 'identity', 'agent', 'instructions', 'global', 'profile', 'commands', 'proxy']) if (!T[n] || ['es', 'ja', 'ko', 'th', 'zh-CN'].some((lc) => !(T[n][lc] || []).length)) bad.push(`terms.json: no concept "${n}" in every language`)
}

for (const b of bad.slice(0, 40)) console.log('CHECK FAIL R9u-words ' + b)
console.log(bad.length ? `R9u words: ${bad.length} failed` : 'R9u words: all passed')
process.exit(bad.length ? 1 : 0)

// Unit checks for the comment Markdown renderer (mdHtml in panel/app.js), run in plain Node.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const appSrc = fs.readFileSync(path.join(ROOT, '../panel/app.js'), 'utf8')
const sIdx = appSrc.indexOf('/*@md*/')
const eIdx = appSrc.indexOf('/*@md-end*/')
if (sIdx === -1 || eIdx <= sIdx) {
  console.error('FAIL markers /*@md*/ / /*@md-end*/ not found in panel/app.js')
  process.exit(1)
}
const mdHtml = new Function(appSrc.slice(sIdx + 7, eIdx) + '; return mdHtml')()

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const has = (html, frag, n) => ok(html.includes(frag), n, html)
const lacks = (html, frag, n) => ok(!html.includes(frag), n, html)

// A bot status comment of the kind GitLab renders as a table with a small footer.
const bot = [
  ':hourglass_flowing_sand: **Bot Review started — !42 (ABC-123)**',
  '',
  '| | |',
  '|---|---|',
  '| **Status** | In progress — usually takes 10–25 minutes |',
  '| **Tip** | `1a2b3c4d` on `feature-ABC-123` → `develop` |',
  '| **Checks** | Code review · security-audit \\| lint |',
  '',
  '> The full verdict will be posted as a separate comment.',
  '',
  '---',
  '<sub>Triage: review bot · runs on an isolated worktree · never merges</sub>'
].join('\n')
{
  const html = mdHtml(bot)
  has(html, '<table>', 'table: a pipe table becomes a table')
  has(html, '<td><strong>Status</strong></td><td>In progress', 'table: cells hold inline formatting')
  has(html, '<td><code>1a2b3c4d</code> on <code>feature-ABC-123</code>', 'table: code in cells')
  has(html, 'security-audit | lint', 'table: an escaped pipe stays inside its cell')
  lacks(html, '|---|', 'table: the separator row is not shown')
  has(html, '⏳', 'emoji: a known shortcode becomes its emoji')
  has(html, '<hr>', 'rule: --- becomes a line')
  has(html, '<sub>Triage: review bot', 'html: <sub> is kept')
  lacks(html, '&lt;sub&gt;', 'html: <sub> is not shown as text')
  has(html, '<blockquote>', 'quote still works')
}
{
  const html = mdHtml('| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n| 4 |')
  has(html, '<th style="text-align:center">b</th>', 'table: center alignment')
  has(html, '<td style="text-align:right">3</td>', 'table: right alignment')
  ok((html.match(/<td/g) || []).length === 6, 'table: short rows are padded to the header width', html)
}
{
  const html = mdHtml('<details><summary>More **info**</summary>\n\nhidden line\n</details>')
  has(html, '<details><summary>More <strong>info</strong></summary>', 'html: details and summary on one line')
  has(html, '<p>hidden line</p></details>', 'html: details closes after its content')
}
{
  const html = mdHtml('line one<br>line two &nbsp;&mdash; done &amp; dusted')
  has(html, 'line one<br>line two', 'html: <br> is kept')
  has(html, '&nbsp;&mdash;', 'entities are kept')
  has(html, 'done &amp; dusted', 'a written &amp; stays one ampersand')
}
{
  const html = mdHtml('`<sub>x</sub> **y** :tada:` and :not_an_emoji:')
  has(html, '<code>&lt;sub&gt;x&lt;/sub&gt; **y** :tada:</code>', 'code spans are left exactly as written')
  has(html, ':not_an_emoji:', 'unknown shortcodes stay as text')
}
// Nothing written in a comment may become an element with attributes, a script or a live link.
{
  const evil = [
    '<img src=x onerror=alert(1)>',
    '<sub onclick=alert(1)>x</sub>',
    '<script>alert(1)</script>',
    '<details open ontoggle=alert(1)>',
    '[x](javascript:alert(1))',
    '| <b onmouseover=alert(1)>c</b> | <svg onload=alert(1)> |\n|---|---|\n| <iframe src=//x> | ok |',
    '&lt;b&gt;stays text&lt;/b&gt;'
  ].join('\n\n')
  const html = mdHtml(evil)
  ok(!/<(img|script|svg|iframe)\b/i.test(html), 'injection: no dangerous element is created', html)
  ok(!/<[a-z]+[^>]*\son\w+=/i.test(html), 'injection: no event attribute survives on a tag', html)
  lacks(html, 'href="javascript:', 'injection: no javascript link')
  lacks(html, '<b>stays text</b>', 'injection: entity-encoded tags stay text')
}

// Review round 1: code spans inside links, bold and tags; nested tags; links; tables; headings; speed.
{
  has(mdHtml('[`foo.js`](https://x.dev/y)'), '<a href="https://x.dev/y" data-ext="1"><code>foo.js</code></a>', 'code: a link whose text is code')
  has(mdHtml('**Run `make test` first**'), '<strong>Run <code>make test</code> first</strong>', 'code: bold around code')
  has(mdHtml('<sub>runs `mr-review` here</sub>'), '<sub>runs <code>mr-review</code> here</sub>', 'code: an allowed tag around code')
  has(mdHtml('`foo`_bar_'), '<code>foo</code>_bar_', 'code: text glued to a code span is not italic')
  has(mdHtml('<sub><b>note</b></sub>'), '<sub><b>note</b></sub>', 'html: nested allowed tags')
  has(mdHtml('<kbd><kbd>Ctrl</kbd>+<kbd>C</kbd></kbd>'), '<kbd><kbd>Ctrl</kbd>+<kbd>C</kbd></kbd>', 'html: the same tag nested in itself')
  has(mdHtml('<sub>*note*</sub>'), '<sub><em>note</em></sub>', 'html: italics right inside a tag')
  has(mdHtml('<sub>https://x.dev/a</sub>'), '<sub><a href="https://x.dev/a" data-ext="1">https://x.dev/a</a></sub>', 'link: a bare URL inside a tag stops at the tag')
  const link = mdHtml('[Status](https://x.dev/logs/:warning:) and https://x.dev/a:x:b')
  has(link, 'href="https://x.dev/logs/:warning:"', 'link: emoji codes never change a link target')
  has(link, '>https://x.dev/a:x:b</a>', 'link: emoji codes never change a bare URL')
  has(mdHtml(':constructor: :__proto__: :toString:'), ':constructor: :__proto__: :toString:', 'emoji: only real shortcodes are replaced')
  const short = mdHtml('| Status |\n|---|---|\n| Build | Failed |')
  lacks(short, '<table>', 'table: a header and separator of different widths is not a table')
  has(short, 'Failed', 'table: no text is dropped when it is not a table')
  const next = mdHtml('| k | v |\n|---|---|\n| a | b |\n> note: x | y\n# Head | er\n- item | one')
  has(next, '<blockquote>note: x | y</blockquote>', 'table: a quote right after a table ends it')
  has(next, '<h3>Head | er</h3>', 'table: a heading right after a table ends it')
  has(next, '<li>item | one</li>', 'table: a list right after a table ends it')
  has(mdHtml('Status\n---'), '<h4>Status</h4>', 'heading: text underlined with --- is a heading')
  has(mdHtml('Title\n==='), '<h3>Title</h3>', 'heading: text underlined with === is a heading')
  has(mdHtml('a\n\n---'), '<hr>', 'rule: --- after a blank line is still a rule')
  const big = ' '.repeat(5000) + 'x'
  const t0 = performance.now()
  for (let k = 0; k < 5; k++) mdHtml(big + '\n' + big + '|\n' + ' '.repeat(5000) + '|---|')
  ok(performance.now() - t0 < 200, 'speed: long indented lines render fast', `${Math.round(performance.now() - t0)} ms`)
}

// Review round 2.
{
  const a = mdHtml('https://x.dev/blob/`README.md`')
  ok(!a.includes('\u0000'), 'link: a code span after a bare URL leaves no placeholder', JSON.stringify(a))
  has(a, '<code>README.md</code>', 'link: a code span after a bare URL is kept')
  lacks(mdHtml('[doc](https://x.dev/`foo`)'), 'href="https://x.dev/<code>', 'link: no markup inside a link target')
  const b = mdHtml('**See https://x.dev/docs**')
  has(b, '<strong>See <a href="https://x.dev/docs" data-ext="1">https://x.dev/docs</a></strong>', 'link: closing ** is not part of a bare URL')
  has(mdHtml('Go to https://x.dev/a.'), 'href="https://x.dev/a"', 'link: a trailing period is not part of a bare URL')
  has(mdHtml('[*note*](https://x.dev) [see _it_](https://x.dev)'), '<em>note</em>', 'link: italics at the edge of link text')
  has(mdHtml('[see _it_](https://x.dev)'), 'see <em>it</em>', 'link: _italics_ at the end of link text')
  const h = mdHtml('# Heading | Topic\n| --- | --- |\n| A | B |')
  has(h, '<h3>Heading | Topic</h3>', 'table: a heading line is never a table header')
  const r = mdHtml('| Check | Result |\n| --- | --- |\n| Build | Passed |\nLint\n\nafter')
  has(r, '<tr><td>Lint</td><td></td></tr>', 'table: a row without pipes is still a row')
  has(r, '<p>after</p>', 'table: a blank line ends it')
  has(mdHtml('| a | b |\n|---|---|\n| 1 | 2 |\n---'), '</table></div><hr>', 'table: a rule right after a table ends it')
  const wide = '|' + ' c |'.repeat(200) + '\n|' + '---|'.repeat(200) + '\n' + '| x |\n'.repeat(200)
  ok((mdHtml(wide).match(/<td/g) || []).length < 2000, 'table: a very wide table is not padded into thousands of cells')
  const t0 = performance.now()
  mdHtml('<details>' + ' '.repeat(50000) + 'x')
  mdHtml('['.repeat(40000))
  mdHtml('<details open>' + ' '.repeat(50000) + '<summary>x')
  for (const bit of ['<img ', '<a x>', '<!--', '<div ', '<a href="https://x.dev">']) mdHtml(bit.repeat(20000))
  ok(performance.now() - t0 < 600, 'speed: crafted details, [ and HTML lines render fast', `${Math.round(performance.now() - t0)} ms`)
}

// HTML that GitHub and GitLab render: comments hidden, links kept, images shown by their alt text, wrappers dropped.
{
  const cur = mdHtml('<!-- CURSOR_AGENT_PR_BODY_BEGIN -->\nIn arena mode the camera\n<!-- CURSOR_AGENT_PR_BODY_END -->\n\n<div><a href="https://cursor.com/agents/bc-1?cursor_ref=pr_footer&cursor_cta=open_in_web"><picture><source media="(prefers-color-scheme: dark)" srcset="https://cursor.com/a.png"><img alt="Open in Web" width="114" height="28" src="https://cursor.com/a.png"></picture></a>&nbsp;</div>')
  lacks(cur, 'CURSOR_AGENT', 'html: comments are hidden')
  has(cur, '<p>In arena mode the camera</p>', 'html: text between comments stays')
  has(cur, '<a href="https://cursor.com/agents/bc-1?cursor_ref=pr_footer&amp;cursor_cta=open_in_web" data-ext="1"><span class="md-img">Open in Web</span></a>', 'html: a linked image becomes a link with its alt text')
  ok(!/&lt;(div|picture|source|img|a)\b/.test(cur), 'html: no wrapper tag is shown as text', cur)
  lacks(cur, 'srcset', 'html: image sources are not shown')
  const g = mdHtml('<a href="#"><img alt="P1" src="https://x.dev/p1.svg?v=9" align="top"></a> **Sideways laptop loses input**')
  has(g, '<span class="md-img">P1</span> <strong>Sideways laptop loses input</strong>', 'html: a badge with a # link shows its alt text, unlinked')
  has(mdHtml('<!--\nhidden\nlines\n-->\nshown'), '<p>shown</p>', 'html: a comment over several lines is hidden')
  lacks(mdHtml('<!--\nhidden\nlines\n-->\nshown'), 'hidden', 'html: nothing inside a multi-line comment shows')
  has(mdHtml('<p align="center">Centered</p>'), 'Centered', 'html: a paragraph tag with attributes keeps its text')
  lacks(mdHtml('<p align="center">Centered</p>'), '&lt;p', 'html: the paragraph tag is not shown')
  const bad = mdHtml('<a href="javascript:alert(1)">x</a> <a href=" https://x.dev" onclick="alert(1)">y</a> <img alt="z" onerror="alert(1)" src=x> <a href="https://x.dev/&quot;onmouseover=&quot;alert(1)">w</a>')
  lacks(bad, 'href="javascript:', 'html injection: no javascript link')
  ok(!/<[a-z]+[^>]*\son\w+=/i.test(bad), 'html injection: no event attribute survives', bad)
  ok(!/<img/i.test(bad), 'html injection: no image element', bad)
}

// Review round 3.
{
  const d = mdHtml('<details>\n<summary>Build</summary>\n\n| Check | Result |\n|---|---|\n| Build | Passed |\n</details>\n\nVisible follow-up')
  has(d, '</table></div></details><p>Visible follow-up</p>', 'table: </details> right after a table closes the section')
  has(mdHtml('[Docs](https://x.dev/api_(v2))'), 'href="https://x.dev/api_(v2)"', 'link: balanced parentheses stay in a link target')
  has(mdHtml('See https://x.dev/api_(v2).'), 'href="https://x.dev/api_(v2)"', 'link: balanced parentheses stay in a bare URL')
  has(mdHtml('(see https://x.dev/a)'), 'href="https://x.dev/a"', 'link: a closing parenthesis around a bare URL stays outside')
  has(mdHtml('[Search](https://x.dev/?q=orca&amp;page=2)'), 'href="https://x.dev/?q=orca&amp;page=2"', 'link: an entity in a link target is decoded once')
  has(mdHtml('[*first](https://x.dev) *second*'), '<em>second</em>', 'link: italics never cross a link boundary')
  has(mdHtml('*[x](https://x.dev)* and **[y](https://x.dev)**'), '<em><a href="https://x.dev" data-ext="1">x</a></em>', 'link: italics around a whole link')
  has(mdHtml('**[y](https://x.dev)**'), '<strong><a href="https://x.dev" data-ext="1">y</a></strong>', 'link: bold around a whole link')
  const e = mdHtml('**https://x.dev/docs** _https://x.dev/b_ <https://x.dev/c>')
  has(e, '<strong><a href="https://x.dev/docs" data-ext="1">https://x.dev/docs</a></strong>', 'link: a bold bare URL is linked')
  has(e, '<em><a href="https://x.dev/b" data-ext="1">https://x.dev/b</a></em>', 'link: an italic bare URL is linked')
  has(e, '<a href="https://x.dev/c" data-ext="1">https://x.dev/c</a>', 'link: <https://...> is linked')
  const t0 = performance.now()
  mdHtml('[x](https://a<'.repeat(8000))
  mdHtml('[a](https://'.repeat(8000))
  mdHtml('https://x.dev/' + '.'.repeat(50000) + 'a')
  mdHtml('https://x.dev/' + '"'.repeat(15000) + 'a')
  mdHtml('https://x.dev/' + '('.repeat(30000))
  ok(performance.now() - t0 < 600, 'speed: crafted link lines render fast', `${Math.round(performance.now() - t0)} ms`)
}

// Review round 4.
{
  const brk = mdHtml('<a href="https://evil.example/<img alt="x">">Open</a> <a href="https://x.dev/`foo`">c</a>')
  ok(!/href="[^"]*</.test(brk), 'injection: nothing set aside can land inside an href', brk)
  ok(!/<a (?![^>]*data-ext)/.test(brk), 'injection: every link keeps data-ext', brk)
  const lab = mdHtml('<a href="https://x.dev/current">Old URL: https://x.dev/old</a> done')
  ok(!/[\u0000-\u0002]/.test(lab), 'link: no placeholder leaks from a URL inside a link label', JSON.stringify(lab))
  ok((lab.match(/<a /g) || []).length === 1, 'link: a URL inside a link label is not linked again', lab)
  has(mdHtml('See https://x.dev/a" and \'https://x.dev/b\''), 'href="https://x.dev/a"', 'link: a quote after a bare URL is not part of it')
  lacks(mdHtml('See https://x.dev/a"'), '&quot"', 'link: a quote entity is never split')
  has(mdHtml('![screenshot](https://x.dev/a.png)'), '<a href="https://x.dev/a.png" data-ext="1"><span class="md-img">screenshot</span></a>', 'image: ![alt](url) shows its alt text, linked')
  lacks(mdHtml('![screenshot](https://x.dev/a.png)'), '!<a', 'image: no stray ! before an image')
  has(mdHtml('<p>See https://x.dev/a</p><p>Next</p>'), 'href="https://x.dev/a"', 'html: a dropped block tag still separates text')
  const c1 = mdHtml('| Check | Result |\n| --- | --- |\n| Build | Passed |\n<!--\ninternal bot metadata\n-->')
  lacks(c1, 'internal bot metadata', 'comment: a comment after a table stays hidden')
  ok((c1.match(/<tr>/g) || []).length === 2, 'comment: a comment after a table adds no row', c1)
  has(mdHtml('<!-- END -->\n---\n<sub>note</sub>'), '<hr>', 'comment: a comment before --- leaves the rule')
  lacks(mdHtml('<!-- END -->\n---'), '<h4></h4>', 'comment: no empty heading')
  has(mdHtml('<!--\nhidden\n--> Fixes the camera'), 'Fixes the camera', 'comment: text after --> is shown')
  const c2 = mdHtml('Visible <!-- starts here\nhidden\n--> after')
  lacks(c2, 'hidden', 'comment: a comment that starts after text hides its lines')
  ok(c2.includes('Visible') && c2.includes('after'), 'comment: text around the comment stays', c2)
  has(mdHtml('`<!--` is how a comment starts\nnext line'), 'next line', 'comment: <!-- inside code does not hide lines')
  const alt = mdHtml('<img alt="Output of `npm test`"> <img alt="Build &amp; Test">')
  ok(!/\u0000/.test(alt), 'image: no placeholder leaks from alt text', JSON.stringify(alt))
  has(alt, 'Build &amp; Test</span>', 'image: an entity in alt text is decoded once')
}

// Review round 5.
{
  const u = mdHtml('Use <!-- to start an HTML comment.\nSecond paragraph.')
  ok(u.includes('to start an HTML comment.') && u.includes('Second paragraph.'), 'comment: an unclosed <!-- after text hides nothing', u)
  const u2 = mdHtml('Use ``<!--`` in HTML.\n\nFix auth.js too.')
  has(u2, 'Fix auth.js too.', 'comment: <!-- inside double-backtick code hides nothing')
  has(mdHtml('<!-- open\nhidden\nhidden too'), '', 'comment: an unclosed comment at a line start may hide to the end')
  lacks(mdHtml('<!-- open\nhidden\nhidden too'), 'hidden', 'comment: an unclosed comment at a line start hides its lines')
  const t0 = performance.now()
  mdHtml('<!--\n'.repeat(20000))
  mdHtml('x <!--\n'.repeat(20000))
  ok(performance.now() - t0 < 600, 'speed: many unclosed comments render fast', `${Math.round(performance.now() - t0)} ms`)
  const t = mdHtml(`<a title='see href="https://help.x.dev"' href="https://docs.x.dev">Docs</a>`)
  has(t, 'href="https://docs.x.dev"', 'html: href inside another attribute is not the link')
  has(mdHtml('<img src=badge.svg alt=Passed>'), '<span class="md-img">Passed</span>', 'html: an unquoted alt is shown')
  const d = mdHtml('<details>\n<summary>Logs</summary>\n\nlog line\n</details> <!-- end logs -->\n\nMerge blocked.')
  has(d, '</details><p>Merge blocked.</p>', 'comment: a comment after </details> still closes the section')
  has(mdHtml('See https://x.dev/docs<span>(updated)</span>'), 'href="https://x.dev/docs"', 'html: a dropped span ends a bare URL')
  const im = mdHtml('![<a href="https://a.dev">x</a>](https://b.dev)')
  ok(!/[\u0000-\u0003]/.test(im), 'image: a link inside image alt leaves no placeholder', JSON.stringify(im))
}

{
  const t0 = performance.now()
  mdHtml('x' + '<!--'.repeat(20000))
  mdHtml('<details>' + '<!--'.repeat(20000))
  ok(performance.now() - t0 < 600, 'speed: many <!-- on one line render fast', `${Math.round(performance.now() - t0)} ms`)
}

// Review round 6.
{
  const m = mdHtml('Use <!-- for comments.\n\n## Flow\n```mermaid\nA --> B\n```\n\nDone.')
  ok(m.includes('Flow</h') && m.includes('<p>Done.</p>'), 'comment: an inline <!-- never hides blocks below it', m)
  const s = mdHtml('<details><summary>Use `<!--` to hide and `-->` to end</summary>\n\nbody\n</details>')
  has(s, 'to hide', 'details: a comment marker in summary code is kept')
  has(mdHtml('<details open><summary>Type `<!-- note -->`</summary></details>'), '<code>&lt;!-- note --&gt;</code>', 'details: a comment example in summary code is kept')
  has(mdHtml('<details>\n<summary>Logs</summary>\n</details> <!-- end -->\n\nAfter.'), '</details><p>After.</p>', 'details: a trailing comment still ignored')
  const bt = mdHtml('Use ``before `<!--`` literally.\n\nKeep this paragraph.\n\nUse --> to close.')
  has(bt, 'Keep this paragraph.', 'comment: <!-- inside a double-backtick span with a backtick hides nothing')
  has(bt, '<code>before `&lt;!--</code>', 'code: a double-backtick span may hold a backtick')
  lacks(mdHtml('<a href=https://x.dev/release\u00a0notes>Release notes</a>'), 'href="https://x.dev/release"', 'html: a nonbreaking space does not cut an unquoted href')
  has(mdHtml('<img alt=Build\u00a0passed>'), 'Build\u00a0passed', 'html: a nonbreaking space stays in an unquoted alt')
  const w = mdHtml('![<span>badge</span>](https://x.dev/a.png) ![<span></span>](https://x.dev/b.png)')
  ok(!/[\u0000-\u0003]/.test(w), 'image: no wrapper marker leaks into image text', JSON.stringify(w))
  has(w, '<span class="md-img">image</span>', 'image: an empty label falls back to image')
}

// Review round 7.
{
  const B = '`'
  // About half a second of linear work in all (some 4 µs a line, as for plain text), so a busy machine (another
  // suite, a virus scan) went over the limit now and then: each input counts at the best of three runs.
  const best = (text) => Math.min(...[0, 1, 2].map(() => ((t) => (mdHtml(text), performance.now() - t))(performance.now())))
  const ms = [
    'x ' + B.repeat(50000),
    B.repeat(20000) + 'a'.repeat(20000),
    Array.from({ length: 300 }, (_, k) => B.repeat(k + 1) + 'a').join(''),
    '<details>' + '<!--x-->'.repeat(40000) + '<summary>Build</summary>',
    'a<!---->'.repeat(15000),
    'a<!--`-->'.repeat(15000),
    '# ' + '<!--'.repeat(50000) + '\n-->',
    '<details>' + '<!--'.repeat(50000) + '\n-->',
    'a <!--\n' + '--> <!--\n'.repeat(100000),
    'x <!--\n'.repeat(20000) + '> -->',
    'x <!--\n-->\n'.repeat(20000),
    'https://x.dev/a_ '.repeat(20000),
    '_' + 'a'.repeat(100000) + ' https://x.dev/' + '_'.repeat(100000)
  ].reduce((sum, text) => sum + best(text), 0)
  ok(ms < 800, 'speed: backtick runs and many comments render fast', `${Math.round(ms)} ms`)
  const r1 = mdHtml('Use <!-- to open a comment\n---\nClose it with --> later.')
  ok(r1.includes('to open a comment') && r1.includes('Close it with'), 'comment: an inline <!-- stops at a rule or underline', r1)
  has(mdHtml('a <!-- x\n***\nb --> c'), 'b --&gt; c', 'comment: an inline <!-- stops at ***')
  ok(!/[\u0000-\u0003]/.test(mdHtml('a `\u0000` <!-- b ``\nhidden line\nend -->')), 'comment: control characters never reach the output')
  has(mdHtml('<!-- ' + B + B + 'example ' + B + '-->' + B + B + '\nVisible follow-up.'), 'Visible follow-up.', 'comment: --> inside backticks still closes a comment')
  const u = mdHtml('Use ``` and `<!-- note -->` here')
  has(u, '<code>&lt;!-- note --&gt;</code>', 'code: an unmatched run is text, the next span still pairs')
  has(mdHtml('Use ``` and `<!--` to open\nImportant line\nClose with `-->`'), 'Important line', 'comment: an unmatched run does not unmask a later <!--')
  has(mdHtml('<details><summary>Type `<!-- note -->`</summary></details>'), '<code>&lt;!-- note --&gt;</code>', 'details: summary code kept with the new scanner')
}

// Review round 8.
{
  const B = '`'
  const r = mdHtml('Run <!-- note `-->` then run make --> done')
  ok(r.includes('then run make') && !r.includes('note'), 'comment: inline closes at the first --> like the block scan', r)
  const h = mdHtml('Intro <!-- marker\n# Heading <!-- marker\nKeep this paragraph\n--> after')
  has(h, 'Keep this paragraph', 'comment: an opener in a heading stays in the heading')
  const v = mdHtml('Visible <!-- ``` internal ` --> Keep this `')
  ok(v.includes('Keep this') && !v.includes('internal'), 'comment: a --> inside a later code span still closes it', v)
  has(mdHtml('```\nexample\n`\u0001``\n<!--\nImportant\n```'), 'Important', 'code: a placeholder character never forms a fence')
}

// Review round 9.
{
  const a = mdHtml('Example <!-- ` --> Use `<!--` to start a comment\nKeep this line\nA --> closes it')
  ok(a.includes('Keep this line') && a.includes('<code>&lt;!--</code>'), 'comment: a backtick inside a removed comment pairs with nothing', a)
  has(mdHtml('See <!-- note ` --> Use `<!--` and `-->` in HTML'), '<code>&lt;!--</code> and <code>--&gt;</code>', 'comment: code after a removed comment stays code')
  has(mdHtml('<!-- first\n--> - Intro <!-- usage\nImportant\n--> after'), 'Important', 'comment: the line left after a comment is checked as a block')
  const t = mdHtml('| ` | `<!--` keep --> here |\n| --- | --- |')
  has(t, 'keep', 'table: backticks pair inside their own cell')
  const r = mdHtml('| <!-- | Important | --> |\n| --- | --- | --- |')
  has(r, 'Important', 'table: a comment never spans cells')
  const rows = mdHtml('| Token | Meaning |\n| --- | --- |\n| <!-- | Opens comment |\n| Important | Must stay visible |\n| --> | Closes comment |')
  ok(rows.includes('Must stay visible') && rows.includes('Opens comment'), 'table: a comment never spans rows', rows)
}

// PR bot review.
{
  has(mdHtml('See https://github.com/org/repo/tree/release_ now'), 'href="https://github.com/org/repo/tree/release_"', 'link: a trailing _ that opens no emphasis stays in the URL')
  has(mdHtml('Branch https://x.dev/a~ and https://x.dev/b*'), 'href="https://x.dev/a~"', 'link: a trailing ~ stays in the URL')
  has(mdHtml('**https://x.dev/a** and _https://x.dev/b_'), 'href="https://x.dev/a"', 'link: emphasis around a URL is still cut')
  has(mdHtml('_https://x.dev/b_'), 'href="https://x.dev/b"', 'link: underscores around a URL are still cut')
}

// PR bot review 3.
{
  has(mdHtml('Run `printf "<!-- hidden -->" | cat` to reproduce'), '<code>printf &quot;&lt;!-- hidden --&gt;&quot; | cat</code>', 'code: a pipe inside code outside a table keeps the span whole')
  lacks(mdHtml('Note <!-- a | b --> done'), 'a | b', 'comment: a pipe inside a comment outside a table still hides it')
}

// PR bot review 4.
{
  const t = mdHtml('| Command |\n| --- |\n| `printf "<!-- hidden -->" \\| cat` |')
  has(t, '&lt;!-- hidden --&gt;', 'table: an escaped pipe inside cell code keeps the span whole')
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed')
process.exit(fails ? 1 : 0)

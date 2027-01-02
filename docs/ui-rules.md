# UI rules

What the panel holds to, and the check that holds it. Every rule here is checked; a rule with no check does not belong here.
Run a check with `ONLY=r9r R9R=<step> SIZE=WxH node tests/ui-shots.mjs . out` (add `MOUSE=1` for a mouse, otherwise touch).

## Type

| Token | Size | Used for |
|---|---|---|
| `--text-xs` | 11 px | chips, tags, tab counts, pills |
| `--text-sm` | 12 px | list-row buttons, hints, secondary lines (a file's folder) |
| `--text-md` | 13 px | body text, buttons in bars, pane headers, boxes and dialogs, fields |

The fields of a dialog share one look: the same height, font and border (`fields`, in the MR dialog).

## Sizes

| Thing | Mouse | Touch (coarse pointer or width ≤ 820) |
|---|---|---|
| Button in a bar, pane header, box or dialog | 30 px high, 13 px | 40 px high, 13 px |
| Button in a list row | 24 px high, 12 px | 40 px high, 12 px |
| Any control in a dialog, menu or sheet | — | at least 40 × 40, and the point tapped hits it (`elementFromPoint`) |
| Text field | 30 px high (its frame where it has one), 13 px | 38–40 px high, 16 px (a phone zooms on less); a tap anywhere on its frame, at a finger's radius, goes to it (`looks`, `frametap`) |
| Segmented switch | 30 px | 40 px outside, buttons 40 px |
| Tag chip | 18 px high, 11 px | the same |
| Tab count | 11 px, 500, panel font | the same |
| Hint | 12 px | the same |
| Toolbar button text | 13 px (the row gives way to icons where it has no room, in every language) | icons |
| Pane head and sidebar section head button | 30 px | 40 px |
| Folding group heading (its fold button) | 30 px high, 12 px, 600 | 40 px |
| Header branch chip and repository button | 30 px high, 13 px | 40 px |
| Repo Overview branch button | 12 px text; its tag is the graph's tag chip | the same |
| Task-list tick in a description | 12 px | the same |

Every visible control, chip, icon and date of every view and pane falls in a kind of this table, at 1500 with a mouse in all six languages; a control that fits no kind fails (`kinds`). Every date goes through one formatter in the panel's language, `fmtDate` in the panel and `fmtTime` in the worker, the same pattern with seconds where they help (`r9t-words`).

Icons: 12 px beside text, 14 px in a control, 28 px in an empty state; nothing else, measured by their set width (a spinning icon's box is wider). An icon or a mark on a filled shape keeps 3:1 against it, in light and dark (`looks`, `marks`).

The icon buttons of a bar share one look; a box only marks a pressed button (`barlook`). On touch, a control that selects, discards, deletes, approves or merges at once keeps 8 px from every other target; one that asks first (a confirm, a dialog, a name ending in …) may stand closer (`dangergap`).

## Names

Every input, select, textarea, button and checkbox has a name a screen reader reads, and a placeholder alone is not one. (`audit`)

## Narrow panes

| Width of the pane | What changes |
|---|---|
| ≤ 600 px | Split diff shows as Unified (the Split button says why in its title); HEAD is an icon with its name in the title; a file row shows its name on line 1 and its folder, smaller, on line 2; what a row opens scrolls up to its start with the focus in it (`split`, `gbar`, `samerows`, `opened`) |
| ≤ 400 px | Repo Overview's counts are one row that scrolls sideways, a fade at the edge where there is more; the first repository and its Open are on the first screen at 320 in all six languages (`rovfirst`) |
| ≤ 360 px | "All branches" reads "All" |
| < 1200 px | the language button is the globe alone; from 1200 px it adds its code, in every view (`langcode`) |
| > 600 px, side panel | the toolbar shows its words where the row has room, as the tab does (`tbwords`) |
| any | a remote part and "not published" show their whole word or only their icon; a branch name keeps at least 12 letters before its "…", and "not published" becomes its icon before the branch would keep fewer (`parts`) |

No view, sheet or dialog scrolls sideways at any of our widths; the tab row, Repo Overview's counts below 400 px, code, diffs and logs scroll sideways by design (`hscroll`).

The magnifier stands in for the search field in narrow panes. The density button is in the Graph bar at every width and in all six languages at 320 px (`gbar`).

## Cutting names

A folder too long for its line is cut in the middle: its first segment, "…", then from the segment where it differs from its neighbours on. No two rows of a list read the same, as painted (each letter against the box that clips it), and the title holds the whole path. This holds at every width, in Commit, commit details, MR, stash and compare, and again after a resize (`samerows`, bulk data at 320, 390, 1024 and 1500).

## One box per state

MR and Pipelines show one notice for offline, timed out, signed out and http, with the same parts in the same order and place, never nested, and no second message below it; signing in has one box (`notice`). Repo Overview's top, each group and each row's dot count from one function, drawn together, also when CI states and merge requests arrive late (`rovcounts`). A pipeline with one failed job offers only "Retry failed"; with two or more, each failed job keeps its own retry (`retry`). The merge box counts approvals as "1 of 2 approvals" and names only the approvers who are not reviewers (`approvals`).

The notice is one bar everywhere, http included: the coloured edge, plain text, its one action on the right (Try again, Allow http for …, Sign in…) (`notices`). Repo Overview shows a server's notice on its own line, whole, above the counts and the list; only the counts scroll sideways. Fetch every repository is an icon beside Select all on the phone, and the filter fills the rest of that row (`rovreach`, in every state at 1500, 390 and 320).

## Layout

Pipelines beside an opened pipeline: every title starts at one left edge (`pipex`).

Every tab's first box starts 8 px under the tabs, with no line of its own above it; a bar with nothing in it is not drawn (`tabstart`). The Settings Save bar reaches both edges of the view on the phone (`savebar`).

## Words

One word for one thing in each language, and a text that names a control uses the control's own word (`node tools/i18n.mjs --check`, `tools/terms.json` controls and families). The palette puts an entry whose name, or whose own object (a tab for "Go to …"), equals what was typed first, then one that starts with it, in every language (`palrank`). Two different labels of one view have two words in every language (`i18n --check`, terms.json screens, the pairs that say one thing listed with their reason).

One table of concepts in `tools/terms.json` (states, actions, things), one word per language: every key whose English uses a concept holds its word (`concepts`, `concept_except` with the reason for each key that does not), and two concepts of one group never share a word unless `concept_share_ok` says why (ja and th delete / remove). A state and a sha need no sentence: "Pipeline failed · 9e3f1e52".

## One door per thing

Two controls of one pane never run the same thing at the same time. On purpose, and only these:

- a list row and the thing it opened beside it (the row stays selected);
- the CI state in the header and in Repo Overview's row (two panes);
- a Repo Overview row's merge request chip and the row menu's "Merge requests" (the menu lists every way in, the chip only shows when there are some);
- Approve or Merge in the merge request's bottom bar only while the box's own button cannot be read: its words (their whole height, as `Range.getClientRects` gives them) are hit at their top, middle and bottom by `elementFromPoint`, so below the sticky heading and above the bar's top. Exactly one readable Approve and one readable Merge at every 4 px, down, up and with jumps, after a resize, a theme and a language change, with no copy coming and going while nothing moves, at 1500, 1024, 700, 390 and 320 (`approvescroll`; `R9j-1` and `R9o-19` count the same way). Round 9u replaces the 9t "whole button" rule.
- Explain in the merge request's header only when the bar's actions have moved into the header (never both).
- Round 9v, part 5: exactly one Approve, one "Merge now…" and one Merge **drawn** at any time, not only readable: while the bar holds a button, the box's own is `visibility: hidden` in the same frame, and the focus moves with it, to the bar's copy and back. A button counts when any pixel of it is drawn (its boxes clipped by every clipping parent, less the sticky heading and the bar over it, with visibility and opacity) at every 2 px on !42, !39 and !41, before and after approving (`onedraw`).
- The New MR dialog's note names its two buttons ("Create now", "Open link") to say what each does: a name quoted in a sentence (`.btn-name`) is no second door.
- The Commit tab's "Push N commits" stays beside the toolbar's Push, on purpose (round 9v, part 5, item 4): it is the next step right where the commit was made (VS Code's Sync Changes does the same), it saves a click, and a toolbar button must not come and go with the tab.
- Conflicts all resolved: "Commit merge" (or Continue for rebase, cherry-pick and revert) is only in the conflicts sheet's head; the box says "All conflicts resolved" and has no button of its own. With the sheet closed, the banner has it.
- A count opens exactly what it counted (round 9v, part 5, item 3): Repo Overview's "to review" opens For me, "opened by me" opens By me, the others open Everyone narrowed by the count's own test (a "Show all" button removes it); the Review tab's count is counted with the chosen For me, Can merge or By me. The number pressed is the number of rows shown.

A fold (details) shows the panel's chevron, turned when open (`folds`).

An empty state's button is the only one while the list is empty (Servers: Add server in the empty state, the head's once there is a server); no command twice in any view or sheet, filled or empty (`emptydoors`). A command Git refuses while files are unmerged (Stash, Pull, Switch branch) is refused at every door with one reason, "Resolve the conflicts first" (`unmerged`).

## Round 9t, part 5

- No remote: MR / PR and Pipelines show the one notice "This repository has no remote" with one action, Add a remote…, which opens where a remote is added; Fetch and Pull are refused with that reason in the toolbar, the palette and the menus; Push, which would publish, asks for the remote itself (it opens Add a remote…). No text names a server the repository does not use. Checked with no remote and commits, no remote and no commits, and a remote on another server (`noremote`, NOREMOTE=commits|empty|other).
- Focus after an action that replaces its own control goes to what took its place or to the next step (after Approve: Merge when it can merge, otherwise Revoke), never to the page, and stays in the same box, row or list (`focusafter`).
- Touch: every icon-only button is at least 40 × 40 through one shared rule; a menu that scrolls shows a fade at that edge and never scrolls sideways; the point tapped hits the control at 390, 320 and the 360 side panel (`touchsweep`).
- Conflicts: Accept all current / incoming show only from two blocks; while the conflicts panel or the resolver is open the banner has no Resolve conflicts and stays one line, two at most at 390 (`conflicts5`).
- The signed-out MR page starts like Pipelines, with no empty divider above its card (`tabstart`, STATE=signedout).
- A hovered or focused graph row's action icons cover the whole date or none of it (`rowdate`).

## Text kinds

| Kind | Size / weight | Where |
|---|---|---|
| Body, buttons, pane headers, fields | 13 px, 400 / 500 / 600 | everywhere |
| Hint, secondary line, list-row button, group heading | 12 px, 400 / 500 / 600 | a field's hint, a file's folder, "Updated …", a menu item's second words, Settings' scope hint |
| Chip, tag, count, pill, a menu's group label, a column heading (600), a time or an age at a row's end | 11 px, 400 / 500 / 600 | tags, tab counts, pills, `.br-age`, `.rf-time` |
| A detail page's title | 16 px, 600 | the merge request page |
| Badge (a short text on its own filled or framed shape, not a control): the state pill | 18 px high, 11 px / 500, round ends, coloured by state | open, merged, closed, draft; "1/2" approvals; "here" |

Every visible text element of every view, dialog and menu on the tour (`tourAll`: the views, their row menus, the toolbar's dialogs and menus, the palette, Settings' panes, a commit, a commit row's menu, the merge request page and its tabs, a pipeline, the branches, the repository menu and Servers) is of one kind; what fits none fails. A button, a badge, a chip, a pill or a short status standing as an item of a row ("not published", "up to date") never breaks its words onto two lines. The merge request page's tabs are as high as the main tabs (`textkinds`, at 1500 in six languages, 390, 320 and with the bulk data).

## Round 9u

- The merge request bar's words ("1 more approval") show whenever they fit, at every width and after a width change; a box row under the sticky heading is not in sight (`barwords`, six sizes).
- Repo Overview on the phone: a row's lines stand at equal gaps (within 8 px) at 390 and 320; touch targets keep 40 px through their hit area; its quiet words are one size (`rovgaps`; `kinds` counts the phone's rows at 40–44 px).
- Japanese and Chinese: no space between two words of the language, nor between one and a placeholder that holds them ({state}, {noun}, {button}, {tab}); a space stays only beside Latin letters, digits or a placeholder holding them (`r9u-words`).
- The header at 320 and 390 never has a row with only the language button: it joins the toolbar row or the first row, in every state and language (`loneicon`).
- No dialog button breaks its label at 390 or 320 in six languages: the buttons go under each other instead (`R9u-5` in `r9cDialog`; `reviewdlg` opens the review and the New merge request dialogs).
- The focus stays in the same box, row or list, never on the page, after merge, cancel and retry a pipeline, discard, commit, drop a stash, send a comment, delete a branch and a tag, remove a worktree, a server, a profile and a remote, continue and abort (`focusmore`, 1500 and 390; `FAKE_SERVER=1` gives the fake host one made-up server to remove). The panel has no "resolve a thread" action.
- No English is left in another language: every visible text, title, aria-label, aria-description, placeholder and alt on the tour, disabled controls included, is held against the English texts that language translates; allowed are the words `terms.json` keeps in English, repository and server data (`english`, five languages at 1500, 1024, 390, 320 and the side panel). In the code, a worker's words (`x.reason`, `x.error`) reach the screen only through `wt()`, `mergeReason()` or `t()`, and every static word of index.html and tab.html is set again in the panel's language (`r9u-words`).
- A floating box (menu, list, toast, dialog, popover, palette) is opaque: no `mask-image` on it or its ancestors, and with a bright marker under it no pixel inside it changes. A box that scrolls shows a fade at the edge where more follows: an overlay in its own background colour (`scrollFade`, `.fade-y`), which takes no clicks and goes away at the end of the scroll (`floatfade`, 1500, 390, 320 and the 360 side panel).
- Git's failures are said in one plain sentence that says what to do, with Git's own text folded under it (commit, push, pull, switch branch, merge, rebase, stash pop, cherry-pick, tag and fetch: a locked index, a rejected push, local changes in the way, no name or email, a failing hook, nothing to commit, a branch or tag that exists, a branch not fully merged, a refused login, no network), in all six languages; an error nobody knows shows Git's text with its hard line breaks taken out of its sentences. One function, `gitNextStep`, and every error toast goes through it (`r9u-words`).
- One number of changed files everywhere: files, as `git status --porcelain -uall` counts them (Repo Overview, the tab's count, the Commit headings, the status bar) (`counts`, with the bulk data). With 20,000 new files `-uall` takes about 0.05 s more than a folder per line.
- The repository menu leaves out a heading with the same name as its only item (`repomenu`).
- A refused Bitbucket login says so once, in one sentence that names what it cannot read there (pipelines or pull requests), with Create an API token, Replace the saved login (which asks for the Atlassian email the API needs and stores it in `gitcontrol.bitbucketEmail`), Open <server> and Check again; the server's own answer is folded; Repo Overview shows the same box. In every failure state (signed out, offline, timeout, http, empty) with GitLab, GitHub and Bitbucket, each failure of MR / PR, Pipelines, Repo Overview, Settings and the merge request page says what happened in one sentence, holds no shell command, and offers at least one thing to press (`failnotes`; `states` runs with `FORGE` too).

## Round 9v
- wider-than-box, changed after the fifth full run: a box that is wider only because it shows code with Wrap off (a diff in a sheet on a phone) is fine: the person chose to scroll sideways.
- one-door (the same count twice), changed after the fifth full run: two labels count as one when they share a word of four letters or more, prepositions aside. "1 por revisar" and "1 abierta por mí" shared only "por".
- centre-line, changed after the fifth full run: a button whose words stand under its icon (the toolbar with its labels stacked, in Japanese at 320) stands where icon and words stand together; read by its icon alone it seemed 6.5 px above the painted Push beside it.
- centre-line, changed after the fifth full run: a control without a shape of its own that holds a painted chip (a Repo Overview tag) stands where that chip stands, not where the icon inside the chip stands.
- cut-with-room, changed after the fourth full run: the next thing on the line starts where its first words or first element start. The rule read only its elements, so the words "· 2 minutes ago ·" before a stash's ref counted as free room beside the cut branch name, and so did the padding of the row around it: where the content reaches a row's inner edge, its padding is taken too. An icon counts by its whole box, not by the lines drawn inside it, and the next part's own padding is its, not room: a part that paints a background or an edge, or whose content starts right after its padding (a ref chip's remote part), starts at its box, not at its icon.
- tab-order, changed after the fourth full run: a pinned bar (a dialog footer held at the bottom of a scrolling dialog) and a scrolled control are compared where they stand on screen (when either is in a pinned box). In content coordinates the pinned footer seemed to stand above the Draft box it follows.
- opaque-fade, changed after the third full run: a text box you type in (the squash message), Git's folded text and a diff scroll as editors do, with no fade; the rule looks at lists and boxes that show more below.
- hidden-focus, changed after the second full run: a control at opacity 0 that the keyboard reaching it draws is not hidden (the box's Approve or Merge while the bar shows its copy: it stays in the Tab order, so Tab reaches Approve in the box's place). The rule focuses it, looks, and puts the focus and scroll back.
- cut-with-room, changed after the second full run: the room beside a name ends at its region's edge (the side panel, like the page and a sheet; the gap to the page beside it is no room), and a list's scrollbar gutter is no room.
- centre-line, changed after the second full run: a wrapper with one thing in it and no words of its own (the +N refs' wrap around its chip) is measured as that thing, a chip by its box, not by the small words inside it.
- tab-order, changed after the first full run: a step up to the top of the next column on the right (the merge request dialog's Assignees and Reviewers side by side, each field whole before the next) is reading order, not a step back.
- english, changed after the first full run: the title (tooltip) of a row of data, such as a reflog row or a Repo Overview row, is data like its words (the commit subject it repeats is the repository's own).
- targets, changed after the first full run: a control cut by the edge of the list it scrolls in (a palette item half under the list's end) is cut there, as at the window's edge; R9c already judged it so.
- one-door, changed after the first full run: in a dialog the heading is left out (it names what the submit button does, as "Checkout main" over "Checkout main"; a title is no door), and so is each row of the rebase list (every commit has its own Keep, Reword, Squash) and the list of keys (it says what each key does, "Esc Close").
- centre-line, changed after the first full run: a graph lane (`.col-graph`, a commit row's own svg) is left out. It is a drawing that joins the rows above and below, so its dot stands on the row's middle, not on the subject's line.

- One centre per row: in every row the centres of icons, chips, badges, buttons and the words (by `Range.getClientRects`) differ by at most 1 px. A row of one line has one centre; when the words take two lines or more, the buttons stay with the first line (the commit card, a Repo Overview row, an MR row, a pipeline row).
- The sideways rule (`wider-than-box`) allows only these, as the rules table says: Repo Overview's count chips and cells (they scroll as one strip), the diff and the log (a code line keeps its shape). Every other pane, dialog, menu or notice fits its box in six languages at 320, 360 side and 390.
- The words of a button never break, in every view and language.
- A choice (tab, segment, MR sub-tab) holds its bold width: its words are a `.bw` whose hidden bold copy sets the width, so choosing another moves no neighbour more than 0.5 px (`boldw`). At 600 px and under the open tab is not bold (its underline and colour mark it), so the tabs keep their rows (R9-tabrows, R9-first). Under 360 px wide the bold copy is dropped: there the words must fit in the Graph bar first (R9e-fit, R7-past), and a neighbour may move.
- Touch sizes have one media query, `(max-width: 820px), (pointer: coarse)`: a window of 820 px or less with a mouse has the 40 px targets too (the switch, HEAD, density, search and the MR list's Approve agree). The layout rules for narrow windows stay on `(max-width: 820px)`.
- Every link button is at least 40 x 40 on touch (part 4, point 6), as are the "+N" refs button and "Git's message" in a notice (part 6, A3).
- The header's DOM is in screen order at every width: the repository, the branch and its chips, then the toolbar (the graph page; part 6, A2). In the Graph bar the magnifier comes first in the DOM. After "Go to …" in the palette the focus goes to the tab it opened.
- A commit or push that a hook stopped says so in one sentence, with the hook's words folded open below (part 6, A1). The worker decides: the command failed, Git printed no "fatal:" or "error:" of its own (its closing "failed to push some refs" aside, and no remote refusal), and the hook exists where Git itself says (`git rev-parse --git-path hooks/<name>`, so core.hooksPath and a server over SSH count).

## Rules, as the check reads them

tests/ui-rules.mjs reads this table: `rules(page, context)` runs each rule named here, where the "on" column says (always, touch or mouse), with the value given. A rule that is wrong is changed here, with its reason, not in the check.

| rule | on | value | what it checks, and why |
|---|---|---|---|
| `targets` | touch | 40 | Every pressable thing is at least 40 x 40 and overlaps no other one: a finger needs it. |
| `bar-height` | always | 1 | The graph's bar is one row, one height. |
| `centre-line` | always | 1 | In one row the centres of icons, chips, badges, buttons and the words (by Range.getClientRects) differ by at most 1 px. Two lines or more: the buttons stay with the first line. |
| `kinds` | always | — | Sizes, weights, heights and corners per kind of control come from the Sizes table above. |
| `contrast` | always | 4.5 | Text 4.5:1, edges of controls 3:1. |
| `cut-with-room` | always | 1 | An element is not cut while the free space beside it in its row exceeds what is missing. Free is what nothing is drawn on: words or chips of the same cell to its right count as used (changed in round 9v after c5ae207, where a commit's subject words were counted as room for the ref chip beside them). |
| `button-words` | always | — | The words of a button, tab, chip or menu item never break onto a second line. |
| `wider-than-box` | always | `.rov-counts, .rov-cells, .diff, .log, pre` | No pane, dialog, menu or notice scrolls sideways. Allowed: the Repo Overview count chips and cells (they scroll as one strip by design), the diff and the log (code lines keep their shape). |
| `lone-button` | always | — | No header row holds a single icon button by itself. |
| `field-top` | always | 1 | Fields of one grid row share their top. |
| `opaque-fade` | always | — | A floating box is opaque; where more follows, a fade shows it. Judged at rest: a box fading in (an animation running, opacity 0.99 or more) is not a see-through box. Changed in round 9v after c5ae207, which caught a dialog at opacity 0.9998 mid-fade. |
| `focus-frame` | always | — | A focus frame reached by keyboard is whole: not cut by a scroller, not covered by a sticky heading, not past the window. |
| `names` | always | — | Every control has a name and a role. |
| `tab-order` | always | 14 | Tab goes in screen order within a region (the value is how many Tab presses are walked); no CSS order that differs from the DOM, no positive tabindex. A dialog's focus trap going round to its first control again ends the walk: that is no step back (changed in round 9v after c5ae207, where the wrap from OK to Cancel was counted). |
| `hidden-focus` | always | — | Nothing focusable is hidden or off screen. |
| `one-door` | always | — | Controls drawn at the same time with one name or action are listed under "One door per thing" with their reason; a new pair fails. |
| `english` | always | — | No English words in the other five languages, beyond the terms in tools/terms.json. Data is not judged: commit subjects (also in the reflog, its titles, and a menu heading that starts with a commit's hash). Changed in round 9v after c5ae207: the reflog's subjects were read as the panel's words. |
| `counts` | step | — | A pressable number opens exactly what it counted: the number equals the rows shown. It presses things, so it runs as its own step (`counts9v`: Repo Overview's merge request counts, the MR tab's tabs and For me / By me) and not at every picture. |

- Part 7: the What's new card sits above the tab's page, not in a dialog: it takes no focus and blocks nothing. It is shown once after an update, when the worker's storage holds data from an older version, and never on a new install or without storage. Got it closes it for good, in the worker. The palette and the end of Settings open it again, with the focus on its heading. Checked by tests/whats-new.mjs and ONLY=whatsnew WHATS_NEW=1.
- tab-order: the item before is measured again when the next one has the focus, and the two are compared in that same layout. Leaving a control can change the layout (the commit message box shrinks when it loses the focus, a short window's page scrolls), and the old measure then reported a step up that the page does not take. Found at 512x350.
- The merge request's action bar stays pinned in a short window (only the tabs scroll with the page): with both in the flow, Approve and Merge were out of reach at 750x450 (R9j-1).
- english: a count placeholder ({n}, {count}, {total}, {done}) stands for a number, not any text. "{n} line" took the Reflog row's subject "copy(home): a shorter sale line" (its label, a person's commit message) for English text of the page; the row was already data, its label is judged as a label.
- english: a pipeline's log (.pipe-log) is data like a job's log: "ERROR: Job failed: exit code 1" is the runner's own line.
- english: a way back is judged a part at a time: "Pipelines › Pipeline #318" is two of the language's own texts (Spanish keeps Pipelines), and the whole matched "Pipelines {ref}".
- cut-with-room: in a grid, the next cell is its own column, empty or not. The stash list at 1500 counted the empty left part of the stash detail pane beside it as room for a long branch name.
- cut-with-room: at a grid's level the room starts at the cell's own edge (a cell keeps to its column): the commit list at 320 counted the inside of its own cell, beside its files' buttons, as room. And a control's own box is its target, not room: a 40 px icon button's clear part before its icon was counted as room beside a file name.
- touch targets (R9r-25/26): a field passing under Settings' sticky Save bar is a matter of scrolling, as under a dialog's sticky footer (the email field at 320 in Spanish).
- lone-button: a status chip on the row (not published, CI, a merge request) keeps a button company. The rule is about an icon standing alone, and at 320 with a long branch the Language button shares its row with the not-published chip (pairs-24).
- centre-line: a row with a part in motion (a toolbar icon animating while its action works) is skipped. The measure caught the icon at a random frame of its up and down movement (r9v-f, 1.9 px); the same row is judged at rest on the other stops.
- one-door: a merge request's commit rows (.mrd-commit) are list rows like the graph's: each shows its own id and author, and a list of commits by one person repeats the name (r9v-j).

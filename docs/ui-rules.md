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

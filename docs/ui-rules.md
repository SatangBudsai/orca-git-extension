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
| Field | 28 px | 38–40 px; a tap anywhere on its frame focuses it |
| Segmented switch | 30 px | 40 px outside, buttons 40 px |
| Tag chip | 18 px high, 11 px | the same |
| Tab count | 11 px, 500, panel font | the same |
| Hint | 12 px | the same |

Icons: 12 px beside text, 14 px in a control, 28 px in an empty state; nothing else. (`looks`, `audit`)

## Names

Every input, select, textarea, button and checkbox has a name a screen reader reads, and a placeholder alone is not one. (`audit`)

## Narrow panes

| Width of the pane | What changes |
|---|---|
| ≤ 600 px | Split diff shows as Unified (the Split button says why in its title); HEAD is an icon with its name in the title; a file row shows its name on line 1 and its folder, smaller, on line 2; what a row opens scrolls up to its start with the focus in it (`split`, `gbar`, `samerows`, `opened`) |
| ≤ 360 px | "All branches" reads "All" |
| any | a remote or branch part shows its whole name or only its icon, never a cut name; "not published" gives way to its icon when fewer than 12 letters of the branch would be left (`parts`) |

The magnifier stands in for the search field in narrow panes. The density button is in the Graph bar at every width and in all six languages at 320 px (`gbar`).

## Cutting names

A folder too long for its line is cut in the middle: its first segment, "…", then from the segment where it differs from its neighbours on. No two rows of a list read the same, and the title holds the whole path. This holds in Commit, commit details, MR, stash and compare. (`samerows`, bulk data at 390 and 320)

## One box per state

MR and Pipelines show one notice for offline, timed out and signed out, with the same parts in the same order and place, never nested; signing in has one box (`notice`). A pipeline with one failed job offers only "Retry failed"; with two or more, each failed job keeps its own retry (`retry`). The merge box counts approvals as "1 of 2 approvals" and names only the approvers who are not reviewers (`approvals`).

## Layout

Pipelines beside an opened pipeline: every title starts at one left edge (`pipex`).

## Words

One word for one thing in each language, and a text that names a control uses the control's own word (`node tools/i18n.mjs --check`, `tools/terms.json` controls and families). The palette puts an entry whose name equals or starts with what was typed first, in every language (`palrank`).

# Git Control for Orca

A Git client inside Orca: the commit graph, commits, branches, stashes, merge requests and pipelines for
GitHub and GitLab (and pull requests on Bitbucket Cloud), in one editor tab and a sidebar panel, for projects on your computer and on your SSH
servers. It runs your installed `git` and signs in with
the Git login you already have (or `gh` / `glab` when they are set up), so there are no tokens to create.

![Git Control for Orca: commit graph, commits, branches, merge requests, CI pipelines and more](assets/promo/graph.png)

## Get started

1. Install **Git Control** from Orca's plugin marketplace (Settings → Plugins), or from this repository's Git URL.
2. Open a project that is a Git repository.
3. Click **Git** in the status bar (or run **Git: Open Git Control**) for the full tab, or open the
   **Git Control** panel (branch icon, like **Git** in the status bar) in the right sidebar.

Requires Orca 1.4.248 or later and `git` on your PATH (and on your servers, for projects there; see
[Projects on a server](#projects-on-a-server-ssh)).

## Find your way around

![The Git Control tab with six numbered places: Repo Overview, the repository's tabs, the toolbar, the branch, commands and Settings](assets/screenshots/find-your-way.png)

1. **Repo Overview**, the first tab: every repository at once.
2. This repository's tabs: **Graph**, **Commit**, **MR / PR**, **Pipelines**, **Worktrees**, **Stash** and **Reflog**.
3. **Fetch**, **Pull**, **Push** and **Stash**, with what waits to go up or come down.
4. The checked-out branch: click it to switch or start a branch.
5. Commands (**Ctrl+.**): everything Git Control does, by name. **What's new** there shows what moved in this version.
6. **Settings**, the last tab: git config, name and email profiles, and What's new at the end.

## What you can do

### See the history
The graph shows every branch with its own colour; the same colour marks that branch's labels. Click a
commit and its details open beside the graph, so you can step through commits with ↑ ↓ while the list
stays in view. Drag the line between two columns (Graph, Message, Author, Date, Commit), on their titles or
anywhere down the list, to make a column wider or narrower, for a wide graph or a long message; the edge of
the Branches / Remotes / Tags sidebar drags the same way. The widths are kept, and a double-click on a line
puts it back. Search finds messages, authors, changed files, hashes, branches and tags as you type.
Right-click any commit for checkout, branch, tag, merge, rebase, cherry-pick, revert, reset and more.
Drag a branch onto the one you are on to merge it, onto another to rebase, or onto Remotes to push.
**Explain** asks AI what a commit (or a merge request) changes and why, in plain words. A file's page shows
its whole history with each change, and who wrote each line (newer lines are warmer).

### Commit
The Commit tab lists your changes on the left and the selected file's diff on the right. Stage whole
files or single hunks, write the message (or let **AI message** draft it), and commit. When nothing is
left to commit but commits wait on your machine, the same button becomes **Push**. Before committing,
Git Control takes a second look: a secrets file, a token or key being added, a very big file, or a commit
straight to a shared main branch is pointed out first. **Ctrl+Z** undoes the last action.

![The Commit tab: changed files on the left, the diff on the right](assets/screenshots/commit.png)

### Review merge requests
**MR / PR** has two tabs. **Open** holds every open merge request of the repositories you work in (open in Orca),
whoever opened it, plus the ones asked of you anywhere; **For me**, **Mine** and **Everyone** narrow it, and each row is
tagged (Review requested, Assigned, Opened by me, No reviewer). It stays there until it is really merged (approved and
waiting, pipeline running, queued, even merged while its pipeline still runs); it shows this repository or all of them. **All** is this repository's every merge request: open ones first, then merged
ones by day, with **Show more merged** for older ones. Merged ones are only fetched when All is open, and GitHub searches
are shared and paused when GitHub's rate limit is reached;
the count is what still waits for your approval, and it shows as soon as a project opens. Search, filter by project
or label, and see new comments since you last looked. Approve or merge right from the list, or tick several and **Approve & merge** them together:
they merge in the background while you keep working. Within one project they go one at a time, each waiting
until the one before is merged and rebasing when GitLab asks, so they never collide; other projects go at the
same time, and you are told as each one merges. An approved one stays, marked **Approved · waiting merge**; one with conflicts is marked
**Conflicts**; while its pipeline runs the button reads **Merge when CI passes**. Only a real merge removes it.

Click one to read it like on GitHub or GitLab: the description, reviewers and approvals, the activity with inline
comments, its commits and changes. Under the description sits the merge box, laid out like GitLab's: the
pipeline, the approvals with **Approve** on the right (or **Revoke**), then **Merge now** with *Delete source
branch* and *Squash commits* (or **Merge when pipeline passes**), or the reason it cannot be merged yet.
**Explain**, **AI review**, **Comment** and **Request changes** are at the bottom; once you scroll the merge box out of
view, **Approve** and **Merge** join them there.
The open page refreshes every 15 seconds while visible. Click **Refresh** at the top to check sooner.
Activity shows the newest comments first. Click **Newest first** to reverse the order.
On open GitLab merge requests, click **Edit** beside **Reviewers** to add or remove project members.
On GitLab Community Edition, choosing a different reviewer replaces the current one when you click **Save**.

On a branch that is not the default branch, the branch row has a **Create MR** (**Create PR** on GitHub and Bitbucket) button that opens the create dialog for the current branch; once the branch has an open merge request, a pill with its number (and **Draft**) takes its place and opens that merge request's page.

![A merge request's detail page with description, reviewers, approvals and activity](assets/screenshots/merge-request.png)

When someone asks you to review or assigns you a merge request, Orca shows a notification, on your desktop and
on your phone through Orca's app, and **MR/PR 3** in the status bar counts what waits for you (and **Overview** opens Repo Overview).
You are also told when a pipeline of yours (or of one asked of you) finishes and when yours is merged.
*Merge and pull request notifications* (Settings → Plugins → Git Control) chooses how much: **Involved** (the
default: only these), **All** (also every new merge request in a repository open in Orca, whoever opened it,
useful for your team's repositories, noisy for upstream projects you only cloned) or **Off**.

![Notifications for review requests on a phone and the desktop](assets/promo/notifications.png)

### Review with AI before anyone else does
Right-click a branch: **Review with AI** sits right under **Merge request**, in purple, with the same directions
(`feature → main`). It reviews what the merge request will show (the branch from where it split off) on your
machine, with the Claude Code, Codex, OpenCode or Copilot CLI you have, and nothing is posted anywhere. The answer says **Ready for
review**, **Fix first** or **OK, with notes**, lists *Must fix / Should fix / Suggestions*, and each `file:line` opens
that file. Then **Create merge request** goes on from there. The merge request window has **Review with AI first**,
and the Commit tab a **Review** button for what you are about to commit.

### Open a merge request
Right-click a branch → **Merge request** and pick the direction (written source → target). The title and
description are filled in the way GitLab does it, assignees and reviewers come from the project, and
**Create now** makes it with your Git login, pushing the branch first when needed.

![The new merge request dialog with assignees and reviewers](assets/screenshots/new-merge-request.png)

### Bitbucket Cloud
Repositories on `bitbucket.org` show their pull requests in **MR / PR** too: the open ones of the Bitbucket
repositories open in Orca (with Review requested and Opened by me), the ones you opened anywhere, and in **All**
this repository's merged ones. Read one, approve or take the approval back, comment (also on a line), request
changes, merge (merge commit or squash, closing the source branch if you like) and open a pull request with
reviewers (the repository's default reviewers come picked), with its CI from the builds that report to Bitbucket.
**Bitbucket Pipelines** are in the Pipelines tab like GitHub Actions and GitLab CI: every branch's runs with their
steps, a step's log with its error lines, run a pipeline again or stop it (Bitbucket runs a pipeline again as a
whole, so there is no retry of one step). When a list fails, the page says why (the HTTP status and Bitbucket's
message); when Bitbucket's rate limit is reached, the last lists stay and nothing is asked until it lifts.

Bitbucket has no CLI like `gh` or `glab`, so Git Control uses the login Git keeps for `bitbucket.org`. If you
clone over HTTPS that is already there; with SSH, create an [API token](https://id.atlassian.com/manage-profile/security/api-tokens)
with access to repositories and pull requests, then **Save it in Git** (on the Connect card) stores your Bitbucket
user name and the token. Bitbucket's API takes an API token only with your Atlassian email: Git Control uses your
Git `user.email`, or `git config --global gitcontrol.bitbucketEmail you@example.com` when that differs.

If Git already keeps a login that cannot read pull requests (Git Credential Manager's Bitbucket sign-in, say), the
Connect card says so and **Replace the saved login** swaps it for your user name and an API token in a terminal
(with Git Credential Manager it also sets `credential.https://bitbucket.org.provider generic`, so it asks for
them instead of signing in with the browser). A self-hosted Bitbucket (Server / Data Center) is not supported.

### Merge and resolve conflicts
Right-click any branch or tag label in the graph (or a tag in the sidebar): the first item merges that one into
your branch. If both sides changed the same lines, the conflicts page names them, **Incoming (their branch)** and
**Current (your branch)**, and lets you keep one side for all files at once, let **AI resolve all** (or one file),
or go file by file, conflict by conflict, side by side, with the result editable. Then **Commit merge**.
Parts where only one side really changed (or both made the same change) are counted for you: **Apply
non-conflicting** merges them in one click, and **Show base** shows the file as it was before either side changed it.

### Rewrite history safely
**Interactive rebase** (right-click a commit → More): drag commits to reorder; keep, reword (type the new message in
place), squash, fixup or drop each one; a line says what the branch will look like before you start. **Reset**
explains each kind (keep staged, keep unstaged, keep only your work, throw away) and how to get commits back.
**Ctrl+. → Show git commands** lists the exact git commands that ran, and can show them with each action.

### Fix a failing pipeline
The **CI** badge next to the branch shows the latest pipeline. Click it to see the jobs by stage, open
the failed one and step straight through its error lines. Retry a job, the failed jobs or the whole
pipeline without leaving Orca. Works with GitHub Actions and GitLab CI.

![A failed GitLab job's log with its error lines highlighted](assets/screenshots/pipeline.png)

### Every pipeline on one page
The **Pipelines** tab lists the latest runs of every branch, laid out like GitLab's: the status with how long it
took, the commit's message, what started it (push, merge request, schedule, by hand), the branch, tag or merge
request (as !142), each stage as a dot, and who ran it. Filter by running, failed or passed, or by text; it
updates by itself while runs go on, and a click opens the run's jobs and logs.

![The Pipelines tab with every branch's runs, their stages and who started them](assets/screenshots/pipelines.png)

### A folder of repositories
Open a folder that is not a repository itself but holds some (`ABC` with `A`, `B` and `C` inside, up to two levels
deep) and Git Control opens one of them instead of saying *Not a Git repository*. The folder's repositories show as
tabs under the header, each with its branch; one click switches, and the folder opens on the one you used last.
The repository menu and **Ctrl+.** (type its name) switch too, and Repo Overview lists them all.

In the sidebar, choose **Changes → All repositories** to see changed files grouped by repository and
branch, for a folder of repositories or, with **Follow focused workspace**, for a local multi-repo Orca task
(the checkouts Orca lists for the task, including companions that are not separate projects). The choice is
remembered per folder or task; **This repository** stays the default, and a task changes nothing else: the
sidebar still opens the worktree Orca focused. Choose a file to open its diff, or a repository to stage and
commit there; a companion opened this way stays shown until Orca's focus changes. For more than eight
repositories, use Refresh to update the other checkouts. SSH, WSL and paired-server workspaces show only
their own repository.

### All your repos on one page
Working in several repos at once? **Repo Overview** (the first tab, or **Ctrl+.**) is a dashboard: tiles
for what needs you (attention, changes, to pull, to push) that filter the list, a health bar, and the open merge
requests across every repo. Below, each repo is listed with its branch, how far it is ahead or behind, its changes, CI and its open merge requests. The ones that
need you come first; a tile on top (*With changes*, *To pull*…) shows only those.
Repos are grouped like Orca's sidebar (its Project Groups, in the same order). Each row shows its latest tag and can
fetch, pull, tag, switch branch or open that repo. Tick several and act on them together: **Fetch**, **Pull** and
**Push** (only where it is safe, saying why the rest were skipped), **Tag…**, **Switch branch…** (every repo that has
it) and **New branch…**. A fetch gives up on a slow remote after 45 s, and a failed command stays on its row with the
reason. **Tag…** fills everything in: the naming pattern the repos already use (`v*`, `dev_v*`, `uat_v*`…), each repo's
newest tag of it and the next version, on a branch as pushed to origin (the one most of them are on; each row can
pick another); a repo already tagged there says so, and existing tags are never overwritten. Each
row can fetch, pull, switch branch, or open that repo on its Graph, merge requests or pipelines. It lists the repos
opened in Orca; **Scan folders…** adds the repos inside any folder too. With two repos or more, **3 of 5 repos** in
the status bar says how many need you, and opens this page. (Idea from
[Multi-Repo Git Overview](https://github.com/gino8080/orca-git-overview) by gino8080.)

![Repos overview: every repository with its branch, ahead/behind, changes, CI and reviews](assets/screenshots/repos-overview.png)

![Tag several repos at once: each repo's newest tag and the next version, filled in](assets/screenshots/tag-many.png)

### Projects on a server (SSH)
*New in 0.9.0.* Open the repository menu: the projects on your servers are there, next to the local
ones. Every SSH host you set up in Orca is a server automatically, and its home folder is searched for
Git repositories. Pick one and everything works as on your computer (the graph, commits, conflicts,
rebase, worktrees, merge requests); the header shows which server it is on, and Repo Overview lists
the servers' repos too, under each server.

![The repository menu: projects on a server marked with its name, next to the local ones](assets/screenshots/ssh-repo-menu.png)

![A repository on an SSH server: its name and server in the header, branches, remotes and the full graph](assets/screenshots/ssh-server-graph.png)

**Servers…** at the bottom of the menu lists them: add another by its name (your SSH hosts are
suggested as you type), and from a server's ⋯ menu search it again, change the folders searched or hide it.

![The Servers page: each server with how many projects were found, and the steps to fix one that cannot be reached](assets/screenshots/servers.png)

![Add a server: one field, your SSH hosts suggested as you type](assets/screenshots/ssh-add-server.png)

Git runs on the server through your own `ssh`, so a server must log in with a key, without a password.
When one cannot be reached, its row says why and what to do, step by step. Commands share one connection to
each server. OpenSSH on Windows cannot share one, so there reads go through up to 6 shells kept open on the server
(closed after 5 idle minutes), instead of a login for each.

**Which servers.** Linux and macOS servers, with `git` installed. Windows servers too, with
[Git for Windows](https://gitforwindows.org) installed there (Git Control runs its commands with the `sh.exe` that
comes with it, also when it is not on `PATH`: installed for everyone, for one user, or with scoop) and Windows' own
PowerShell 5.1; OpenSSH's `DefaultShell` there may be cmd (the default), PowerShell or Git Bash. Paths such as
`D:\code\project` work as they are. A Windows server costs more per command than a Linux one (PowerShell starts
for each write, about half a second); reads go through the shells kept open, as above. A server without Git for
Windows says so, with what to install.

Workspaces on a paired Orca server (a remote server Orca runs on another machine) are listed too, and
**Follow focused workspace** finds them, when `ssh` has a way to that machine: the SSH host Orca deployed
the server over, or the address it is paired at. Git hooks on a server run with your login shell's `PATH`,
so what they call from a version manager (`pnpm`, `node`) is found.

When you switch workspaces, Git Control checks the selected repository first. While Git responds,
the sidebar can show a read-only preview of recent file names or commit subjects. Repository actions
become available when the live status arrives.

**WSL on Windows.** If Orca reaches WSL through a loopback relay, Git Control needs to know which SSH
server leads to that distribution. In **Servers…**, check that an existing server connects to the same
distribution and Linux account, or add one. Use `orca environment list --json` on the desktop to find
the environment ID. In Git Control's plugin settings, set **WSL environments and SSH servers** to
`wsl:ubuntu=dev-box`, replacing both sides with your environment ID and server name, SSH target ID
or saved destination. Separate multiple pairs with a semicolon, for example
`wsl:ubuntu=dev-box; wsl:debian=dev@localhost:2222`.

Choose **Follow focused workspace** in the sidebar's repository menu and switch workspaces.
Tabs opened for a specific repository stay there. Leave the setting empty to disable these mappings.
Git Control ignores unknown, hidden or ambiguous servers and duplicate environment IDs. A mapping
never overrides an SSH target Orca already supplies.

### Any view in its own tab
**Detach** (in a view's header) opens that one view as its own Orca tab: a merge request or its diff, a
commit, a working-tree, staged, commit or compared file diff, a stash, and a pipeline list, run or job log.
Use Orca's tab menu to move the tab to a new window or a split, to keep it beside your code. The tab shows
only that view and keeps it current, and it acts only on its own repository, item and forge project. It
works the same from the sidebar and from the full tab (Orca's web client has no Detach), and Orca brings the tab back after a restart.
Detaching the same item again reuses its tab file, so Orca shows that tab rather than a second one in the same
tab group. Each tab is a small file in the `.git-control/` folder of the repository (or of the Orca folder workspace it belongs to); in a
repository a line in `.git/info/exclude` keeps that folder out of `git status`. Each Detach deletes the tab
files there that were not used (opened or shown) for 7 days.

To open a diff with one click, enable **Open Changes diffs in their own tabs** in Orca's
**Settings → Plugins → Git Control**. This applies to unstaged, untracked, staged, deleted and renamed
files in **Changes**, in both the full tab and the sidebar; a file with staged and unstaged changes opens
the side you clicked, and a conflicted file still opens the conflict resolver. Like Detach, it writes the
tab files in `.git-control/`. The setting is off by default. The inline preview is used when the setting
is off, in Orca's web client, or when the tab cannot open. Ctrl+click or Shift+click and the arrow keys in
the full tab still show the inline preview.
In a Changes diff, **Previous file** and **Next file** follow the visible file order in the list,
including staged and working-tree entries for the same path. They stop at the first and last file.

### Work by keyboard
**Ctrl+.** opens every command by name (fetch, pull, push, stash, new branch, any tab). In the graph,
↑ ↓ (or j k) move, Enter opens, / searches and Esc closes. **Ctrl+Z** undoes the last action.
**Ctrl + = / - / 0** (**Cmd** on macOS), Ctrl+wheel or a trackpad pinch zoom Git Control in and out; the tab and
the sidebar each keep their own level.

### And also
- **Diff views**: read any diff as **Unified**, **Split** or **Compare**, where Compare shows a file list beside the whole file, old and new side by side, with unchanged parts folded
- **Fetch, Pull, Push** show how many commits wait (↑ green to push, ↓ amber to pull, red when the branch
  and its remote have gone separate ways), animate while they run and say what changed
- **Branches, tags and remotes** in the sidebar; **Worktrees**, **Stash** and **Reflog** tabs
- **Undo** takes back the last commit, reset, merge or rebase
- **Settings**: git config for the repository or globally, and name/email profiles you can switch
- Comes back to the tab, scroll position and open commit you left in each project
- Follows Orca's light and dark themes; works in the narrow sidebar and on phones through Orca's web client

AI features use the Claude Code, Codex, OpenCode or Copilot CLI you have installed (Settings → Plugins → Git Control). Reviews can use a different CLI than the rest: set **AI review agent**, or leave it empty to follow the AI agent. Each CLI uses the model it is configured with (for example OpenCode's own default model).
The text it reads (diffs, titles, descriptions) goes to the CLI on its input, never on a command line, and only
an answer comes back. Every CLI starts in an empty folder of its own with its tools turned off, so a merge request
cannot make it edit files, run commands or open web pages, and settings, hooks, MCP servers or instructions that a
repository carries (`.claude/`, `.mcp.json`, `CLAUDE.md`, `AGENTS.md`, `.codex/`) are not loaded. Your own user
settings still apply; a model or provider set only in a repository does not, so set it in your user settings or
pick the model in the AI dialog. Codex has no switch for its shell tool: it runs in its read-only sandbox, where it
can read files but not change them, and it never asks to leave the sandbox. Its commands have no network there, but
if your own Codex settings turn on web search (`web_search = "live"`), Codex can still search the web; Claude Code
starts only with its tools off, and a version too old for that is asked to update. Resolve with AI opens the agent in a terminal of its own,
with its usual permissions.

## Languages

Git Control speaks English, 简体中文 (Simplified Chinese), 日本語 (Japanese), 한국어 (Korean), Español (Spanish) and ไทย (Thai).
English is the default; pick another with the globe button at the top right of Git Control. It is remembered.
Words people type as Git commands (commit, push, rebase, stash…) stay in English where developers in that language
usually say them in English (Thai, Spanish), and follow the VS Code language pack where they are translated (Chinese, Japanese).
Korean writes them in Hangul the way Korean developers say them (커밋, 푸시, 브랜치, 리베이스), with merge as 병합.

### Add or improve a translation

Each language is one file, `panel/locales/<language>.json`, mapping the English text to the translation:

```json
{ "Push {n} commits to {remote}": "推送 {n} 个提交到 {remote}" }
```

- Keep every `{placeholder}` and any leading/trailing space as it is.
- An empty value shows the English, so a partial translation is fine.
- New language: copy `zh-CN.json`, clear the values, translate, and add it to `LANGS` in `panel/app.js`.
- `node tools/i18n.mjs` shows what each language is missing; `--sync` adds new keys after the code changes;
  `--check` fails on missing keys or wrong placeholders. Then `node tools/build.mjs`.

## Privacy

Git Control runs `git`, and `gh` / `glab` when present, on your machine (and `git` on your SSH hosts,
over your own ssh). It talks only to your own
GitHub, GitLab or Bitbucket hosts (`api.bitbucket.org` for Bitbucket Cloud), with the login Git already uses; the token is never shown, logged or sent
anywhere else. When a host redirects a request to another address, the login goes only to the host it belongs
to, never along with the redirect and never from https down to http. A host whose remote uses `http://` gets the
login only after you allow it for that server (one button where its merge requests or pipelines would show; take
it back in the MR / PR tab), since it would travel unencrypted; `localhost` for a project on your computer needs no
permission. For a project on an SSH server, the login Git keeps on the server is never sent to an `http://`
address, and nothing is sent to an `http://localhost` (or `127.x`) address there, since the request leaves from
your computer, where that name means your computer and not the server. A login written inside an address
(`https://user:token@host/…`) is hidden in the Git commands list, in messages and in the remotes list, and is
left out of what goes to an AI agent; the address you edit keeps it.

Merge request descriptions, comments and AI answers are treated as untrusted: their Markdown becomes
text and plain `https` links, never markup of its own. The files Git Control writes in a working tree
(`Git.control`, `.gitignore`, the `.git-control/` tab folder) are never written through a symlink a repository commits.
A `Git.control` at the top of a project is written or removed only when Git Control made it (not tracked, a plain
file holding one of its tab files); a project's own stays untouched and visible in `git status`, and the tab then
opens from `.git-control/Git.control`.

In a repository with 10,000 commits or more and no commit-graph file yet (a fresh clone has none until
`git gc` runs), Git Control writes one in the background after the graph's first page, once per start:
`git commit-graph write --reachable`, the same `.git/objects/info/commit-graph` that `git gc` and
`git maintenance` write. Without it every page of the graph waits for git to walk the whole history (0.7 s
on git/git, 1.3-1.6 s on microsoft/vscode); with it a page takes 0.05-0.25 s. It is not written on SSH
hosts, in a shallow clone, with grafts or replace refs, during a merge, rebase, cherry-pick, revert or bisect,
while gc or another git holds its lock, or when you turned it off with `git config core.commitGraph false` or
`git config gc.writeCommitGraph false`. To turn off only Git Control's write, start Orca with
`GIT_CONTROL_COMMIT_GRAPH=0`; delete the file with `rm .git/objects/info/commit-graph` (git works the same
without it, only slower).

## Development

```sh
orca plugin validate .
orca plugin dev reload .     # loads into Orca; asks you to approve on first load
node tools/build.mjs         # after editing panel/: builds panel/graph.html (tab) and panel/sidebar.html (panel)
```

Tests run against throwaway repositories and a fake GitHub/GitLab/Bitbucket API, never your accounts or config
(`cd tests && npm install` first; they need Google Chrome, found where Windows, macOS or Linux put it, or set
`CHROME=/path/to/chrome`). They run on Windows, macOS and Linux: the stand-ins for `ssh`, `orca` and the AI CLIs are Node
scripts, and on Windows the SSH tests use the `sh` that comes with Git (symlink checks are skipped without Developer Mode):

```sh
node e2e.mjs <plugin folder> <shots folder>       # the full tab, clicked through like a person
node zoom.mjs <plugin folder> <shots folder>      # zoom keys, wheel and pinch; menus and tooltips still placed right
node mobile.mjs <plugin folder> <shots folder>    # phone size, loaded the way Orca's web client loads it
node sidebar.mjs <plugin folder> <shots folder>   # the right-sidebar panel at several widths
node detach.mjs <plugin folder> <shots folder>    # Detach: each view in its own tab, current, acting on its own item
node worker-api.mjs github|gitlab|bitbucket       # merge requests, reviews and CI through the Git login
node bitbucket.mjs <plugin folder> <shots folder> # Bitbucket Cloud end to end: sign-in, list, approve, Pipelines, new PR
node bitbucket-login.mjs                          # "Save it in Git" / "Replace the saved login" run in real shells
node bitbucket-live.mjs <plugin folder> <shots folder> # the real api.bitbucket.org, read only, on a public repository (no account)
node merge-queue.mjs                              # Approve & merge on several: one at a time per project
node statusbar.mjs                                # the status bar items: Git never disappears, Repos counts
node orca-cli.mjs                                 # which Orca CLI runs: orca-ide on Linux, never the bare screen reader
node github-ratelimit.mjs                         # GitHub searches shared, paused at the rate limit
node pipelines-perf.mjs --check                   # Pipelines tab load time against a slow fake GitLab
node tag-many.mjs                                 # tag several repos: newest tag, next version, already tagged
node ai-review-local.mjs                          # Review with AI before a merge request or a commit
node notify.mjs                                   # notifications: review asked, new MR (setting), pipeline, merged, partial polls
node remote-ops.mjs                               # a repository on an SSH host, through a stand-in ssh
node ssh-shells.mjs                               # reads through shells kept open on the server (Windows)
node windows-paths.mjs                            # Windows servers: D:/ paths, which shell answers, the command line there
node posix-colon.mjs                              # a Linux server: a folder named "a:" is no drive
node windows-server.mjs <cmd|powershell|bash>     # Windows only: a Windows server with that DefaultShell, through a stand-in ssh
node --test wsl-focus.test.mjs                    # WSL focus, host isolation and folder discovery
node servers-ui.mjs <plugin folder> [shots folder] # servers in the panel: menu, Servers page, header badge, overview
node screenshots.mjs <plugin folder> <out folder> # the screenshots above, on a made-up project
node promo.mjs <plugin folder>                    # marketplace posters from assets/screenshots → assets/promo
```

```
orca-plugin.json   manifest (trusted-worker: the worker runs git)
worker/main.mjs    git, GitHub, GitLab and Bitbucket Cloud operations, exposed to the panel
worker/hosts.mjs   where git runs: this machine, or an SSH host (ssh://host/path locators)
panel/             tab.html (editor tab), index.html (sidebar panel), style.css, app.js
tools/build.mjs    packs each page into one self-contained file
```

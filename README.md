# GitScope

VS Code-style Source Control, GitLens-style history and GitHub pull requests, in Orca's right sidebar.

![GitScope in Orca](assets/cover.png)

## What it does

- **Changes.** Staged, unstaged and merge-conflict files, as a list or a folder tree. Stage, unstage, discard, open, copy path, reveal, add to `.gitignore`: on files and on whole folders, from buttons or the right-click menu.
- **Line-level staging.** In the diff viewer, stage or unstage a single line, a hunk or a selection, with VS Code's centre-gutter buttons and right-click choices.
- **Commit box.** Commit, amend, sign off, commit and push or sync, with an AI-drafted message (GitHub Copilot or Claude CLI). Undo Commit puts the message back in the box.
- **History.** A commit list with a graph, Incoming and Outgoing groups, compare, and GitLens's commit menu: cherry-pick, revert, reset, rebase, branch, tag, copy and open on the remote. A commit expands to its files.
- **Stashes.** Apply or Pop from one prompt, rename, drop, compare with HEAD or the working tree, copy the patch.
- **Worktrees.** The repository row is the main checkout; linked worktrees sit beneath it. Click one to switch Orca to it.
- **Pull requests.** Lists, a full PR page (conversation, reviewers, checks, files, commits), review, merge, and a Create PR form with searchable Base and Merge pickers.
- **Explorer.** Branches, remotes, tags and contributors.

## Screenshots

| | |
|---|---|
| ![Staging](assets/screenshot-staging.png) | ![History](assets/screenshot-history.png) |
| ![Pull requests](assets/screenshot-pull-requests.png) | ![Create a pull request](assets/screenshot-create-pr.png) |

## Install

In Orca: **Settings → Plugins**, search for *GitScope*, then **Install**. Or add the community marketplace
`https://github.com/stablyai/orca-community-plugins.git` (ref `main`) first.

## Requirements and access

- `git` on your `PATH`.
- For pull requests: the [GitHub CLI](https://cli.github.com) (`gh`), signed in.
- For AI commit messages: GitHub Copilot CLI (`npm install -g @github/copilot`) or the Claude CLI.

GitScope runs with **full access** (`trusted-worker`): its worker is a Node.js process that runs `git`, `gh` and the AI CLIs as you, reads and writes the repositories of your open workspaces, and writes small diff stubs under `.git/orca-scm/`. It asks Orca for `workspace:read`, `workspace:write` and `storage:own`.

Contributor avatars are fetched from Gravatar and GitHub only after you agree in the panel, and the only thing sent is a hash of each author's email address.

## Develop

```sh
npm install
orca plugin validate .
orca plugin dev watch .     # loads this folder into Orca and streams its logs
orca plugin test .          # worker tests
npm run test:panel          # panel and editor smoke tests (jsdom)
npx tsc -p . --noEmit
```

`node tools/screenshots/build.mjs` rebuilds the icon, cover and screenshots in `assets/` from the real panel and editor pages, using made-up demo data (needs Google Chrome).

## License

[MIT](LICENSE)

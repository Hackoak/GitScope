# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed
- Sidebar lower-pane resizing and layout: moved the resize sash to the border directly above `Commits`, allowed dragging upward across the full panel height (removing the `60vh` / `520px` cap), and stopped the top pane from holding empty space when `Changes` is collapsed or short.

## [0.1.0] - 2026-12-01

First public release.

### Added
- Changes list and folder tree with file and folder right-click menus; stage, unstage and discard files, folders, hunks or single lines, with VS Code's centre-gutter **➜** and **+** buttons.
- Commit box with amend, sign-off, commit and push or sync, and AI-drafted messages (GitHub Copilot CLI or Claude CLI). Undo Commit restores the message.
- Commit history with a graph, Incoming and Outgoing groups, compare, and GitLens's commit menu. Commits expand to their files.
- Stashes with Apply or Pop, Rename, Drop, compare and copy patch.
- Repositories: the main checkout on top, linked worktrees beneath; click to switch.
- Pull requests: list, full PR page, review and merge, and a Create PR form with searchable Base and Merge pickers and expandable commits.
- Explorer: branches, remotes, tags and contributors.
- Section titles and rows follow Orca's own Source Control style.

[0.1.0]: https://github.com/Hackoak/GitScope/releases/tag/v0.1.0

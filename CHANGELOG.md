# Changelog

All notable changes are listed here. Each release opens with a short summary, then what's new, what's fixed and the pull requests it includes. Versions follow [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-22

**Merge conflicts, resolved the VS Code way 🔀**

GitScope now takes you through a merge, rebase, cherry-pick or revert that stops on conflicts, the way VS Code does, in Orca's own style. Conflicted files get their own group in Source Control. Each file opens in an editor with **Accept Current / Incoming / Both** above every conflict, and **Resolve in Merge Editor** opens a three-way merge editor when a conflict needs more care. Also in this release:

- Type anywhere in a conflicted file; accepted changes undo like any other edit
- Accept Combination merges both sides' edits when they touch different lines
- The lower sidebar sections can be resized from directly above Commits

> Edits in the conflict view save themselves shortly after you stop typing, because Orca gives a plugin tab no chance to ask before it closes. Files over 20,000 lines open read-only there; use **Open File** to edit them in Orca's editor.

### New in this release

- 🔀 **Merge Changes in Source Control:** Conflicted files are listed in their own group, with **Open File** and **Stage Changes** on each row. Staging a file that still has conflict markers asks first, and a file deleted on one side and modified on the other asks whether to keep it or delete it. Right-click a file or folder for **Accept All Current**, **Accept All Incoming** or **Accept All Both**. The operation stops cleanly on conflicts and can be continued, skipped or aborted from the panel.
- 📝 **Conflict editor:** Each conflict has VS Code's CodeLens: **Accept Current Change**, **Accept Incoming Change**, **Accept Both Changes** and **Compare Changes**. Compare Changes shows the two sides next to each other, with the changed words highlighted. The file is fully editable: the colours, links and conflict count follow your typing, Cmd/Ctrl+Z undoes an accept along with your edits, and the file's line endings and final newline are kept when it saves. If the file changes on disk under unsaved edits, you choose whether to overwrite it or reload. **Open Changes with Previous / Next Revision** shows the last commit that changed the file on each side.
- 🧩 **Merge editor:** **Incoming** and **Current** show each side's own file, with its commit and ref, above an editable **Result**. Each conflict has a checkbox per side, **Accept Combination** (offered only where both sides' edits can be merged), **Ignore** and **Reset to base**, and you can edit a conflict in the Result by hand. A counter shows the conflicts still unhandled, and **Complete Merge** writes and stages the file once none remain. Leaving with choices made asks whether to save them.
- 🔍 **More ways to see a conflict:** Show Base (top or centre), Compare With Base for either side, Open Base File, Show Non-Conflicting Changes, Mixed or Column layout, and marks on the right edge for every conflict. Your view choices are remembered.
- ⌨️ **Keyboard:** F7 / Shift+F7 go to the next or previous conflict, Alt+1 / Alt+2 tick Incoming or Current, Cmd/Ctrl+Enter completes the merge, and Cmd/Ctrl+Z / Cmd/Ctrl+Shift+Z undo and redo.
- ⚙️ **Settings:** Open conflicts straight in the merge editor, move to the next conflict after accepting, and choose whether clicking a changed file opens its diff or the file.
- 🕘 **Compare with Merge Base:** Right-click a commit to compare it with its merge base.

### Bug fixes

- 🪟 **Sidebar layout:** The resize handle for the lower sections sits directly above Commits and can be dragged across the whole panel. Collapsing or shortening Changes no longer leaves an empty gap, a click on the handle no longer saves an oversized height, and the commit list keeps loading on tall panels instead of stopping after 50 commits.
- 🔒 **Safer file actions:** File paths from the panel are always passed to git as literal paths, so a file named `*` or `:(glob)**` can never match other files. Delete File in a conflict now works only on modify/delete conflicts.
- 🛡️ **No lost work:** Writing to a conflicted file is refused if it changed since it was shown. The file is reloaded, so you can try again.

### What's Changed

* Sidebar: move resize sash above lower sections and reclaim collapsed space by @apple-ouyang in https://github.com/Hackoak/GitScope/pull/7
* Merge conflicts: VS Code-style resolution, merge editor and editable conflict view by @Hackoak in https://github.com/Hackoak/GitScope/pull/8

### New Contributors

* @apple-ouyang made their first contribution in https://github.com/Hackoak/GitScope/pull/7

**Full Changelog**: https://github.com/Hackoak/GitScope/compare/v0.1.0...v0.2.0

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

[0.2.0]: https://github.com/Hackoak/GitScope/releases/tag/v0.2.0
[0.1.0]: https://github.com/Hackoak/GitScope/releases/tag/v0.1.0

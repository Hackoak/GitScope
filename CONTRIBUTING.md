# Contributing to GitScope

Thanks for helping. This is a small, dependency-light plugin, so most changes are quick to review.

## Ground rules

- Be kind; see the [Code of Conduct](CODE_OF_CONDUCT.md).
- Open an issue before a large change, so we agree on the shape first.
- Keep changes focused: one fix or feature per pull request.
- Match VS Code and GitLens behaviour where this plugin copies them, and say which one in the PR.

## Layout

| Path | What it is |
|---|---|
| `orca-plugin.json` | The manifest: panel, custom editor, capabilities, listing images |
| `src/worker.ts` | The worker. Every `scm.*` request handler lives here; it runs `git` and `gh` |
| `src/*.ts` | Pure helpers (parsers, graph layout, hunks, prompts) with their `*.test.ts` |
| `src/protocol.ts` | The types of every request between the panel, the editor and the worker |
| `panel/index.html` | The sidebar panel: one file, inline script and style (Orca's sandbox allows nothing else) |
| `editor/commit-diff.html` | The custom editor: diffs, compare views and the pull request page |
| `test/*.smoke.mjs` | jsdom tests that click through the panel and the editor |
| `tools/screenshots/` | Builds the images in `assets/` from the real pages with demo data |

There is no build step: Orca transpiles TypeScript when it loads the plugin.

## Setup

```sh
git clone https://github.com/Hackoak/GitScope.git
cd GitScope
npm install
orca plugin types .             # writes .orca/types for the type checker
orca plugin dev watch .         # loads the folder into Orca and streams logs
```

Orca asks you to approve a development folder once, and again whenever its files change; it prints the exact command.

## Before you open a pull request

```sh
npm test                        # panel and editor smoke tests
orca plugin test .              # worker tests
npx tsc -p . --noEmit           # types
orca plugin validate .          # manifest and listing images
```

- Add or update a test for behaviour you change. The smoke tests assert on what is rendered and which requests are sent.
- Requests to the worker must not contain `undefined` values; Orca rejects them. Leave the key out instead.
- Anything that rewrites history or discards work asks first and says what will happen.
- If you change what the UI looks like, run `npm run shots` and check the images in `assets/`.
- Add a line to the top of [CHANGELOG.md](CHANGELOG.md).

## Commit and PR style

Short imperative subject, for example `Create PR: searchable branch dropdowns`. In the description say what changed, why, and how you tested it.

## Releasing (maintainers)

1. Update `version` in `orca-plugin.json` and `package.json`, and the changelog.
2. Commit, then `git tag -a vX.Y.Z -m vX.Y.Z && git push origin main vX.Y.Z`.
3. The Release workflow publishes the GitHub release, using that version's changelog section as the notes.
4. The Orca plugin directory lists the newest `vX.Y.Z` tag within about an hour. `orca.dev/plugins/Hackoak/GitScope` shows its status.

The directory pins a release to its commit and a hash of its files, so never move a tag; publish a new version instead.

# Security policy

## Supported versions

Only the latest released version receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Use GitHub's private reporting: **Security → Report a vulnerability** on this repository
(<https://github.com/Hackoak/GitScope/security/advisories/new>). Include what you found, how to reproduce it, and which version you used.

You can expect an acknowledgement within a few days. Once a fix is released, the report is published with credit to you if you want it.

## Scope

GitScope runs with full access: its worker starts `git`, `gh` and optional AI CLIs as the signed-in user. In scope: command or argument injection, path traversal out of a repository, unsafe handling of repository content (branch names, file names, commit messages, pull request text), leaking credentials, and anything that makes the plugin act without the user starting it.

Out of scope: problems in Orca, `git`, `gh` or the AI CLIs themselves (report those upstream), and attacks that need an already compromised machine.

## How the plugin defends itself

- Every argument passed to `git` or `gh` is validated first (branch names, hashes, paths) and passed as an argument vector, never through a shell.
- Pull request text is rendered as escaped Markdown; raw HTML and non-`https` links never run.
- Network access is limited to GitHub through `gh` and to the AI CLI you choose; avatar lookups need your consent.

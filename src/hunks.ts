// Pure helpers for hunk-level staging: split one file's unified diff into hunks, and rebuild a
// patch for a single hunk that `git apply` accepts.
import { createHash } from 'node:crypto'
import type { ScmHunk } from 'orca'

export type ParsedDiff = {
  /** Everything before the first `@@`: `diff --git`, `index`, `---`, `+++`, mode lines. */
  header: string[]
  hunks: (ScmHunk & { body: string[] })[]
}

export function parseHunks(diff: string): ParsedDiff {
  const lines = diff.split('\n')
  // The diff ends with a newline, so the split leaves one empty string that is not a line.
  if (lines[lines.length - 1] === '') lines.pop()
  const firstHunk = lines.findIndex((line) => line.startsWith('@@ '))
  if (firstHunk === -1) return { header: lines, hunks: [] }

  const hunks: ParsedDiff['hunks'] = []
  let current: string[] = []
  const flush = () => {
    if (current.length === 0) return
    const body = current
    // The id is the hunk's content, so a stale click cannot apply a hunk that has since changed.
    const id = createHash('sha1').update(body.join('\n')).digest('hex').slice(0, 16)
    hunks.push({ id, header: body[0], lines: body.slice(1), body })
    current = []
  }
  for (const line of lines.slice(firstHunk)) {
    // Inside a hunk every line starts with ' ', '+', '-' or '\', so `@@ ` always opens a new one.
    if (line.startsWith('@@ ')) flush()
    current.push(line)
  }
  flush()
  return { header: lines.slice(0, firstHunk), hunks }
}

/** A patch holding only `hunk`, with the file header kept verbatim. */
export function buildPatch(parsed: ParsedDiff, id: string): string | null {
  const hunk = parsed.hunks.find((h) => h.id === id)
  if (!hunk) return null
  return [...parsed.header, ...hunk.body].join('\n') + '\n'
}

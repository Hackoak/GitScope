// Hunk staging: parser unit tests plus the worker against a real repo with a two-hunk file.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { buildPatch, parseHunks } from './hunks'
import * as main from './worker'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
const lines = (edit: Record<number, string> = {}) =>
  Array.from({ length: 30 }, (_, i) => edit[i + 1] ?? `line ${i + 1}`).join('\n') + '\n'

test('splits a diff into hunks and rebuilds a single-hunk patch', () => {
  const diff =
    'diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n' +
    '@@ -1,2 +1,2 @@\n-a\n+b\n c\n' +
    '@@ -20,2 +20,2 @@ fn\n x\n-y\n+z\n\\ No newline at end of file\n'
  const parsed = parseHunks(diff)
  assert.equal(parsed.header.length, 4)
  assert.equal(parsed.hunks.length, 2)
  assert.equal(parsed.hunks[1].header, '@@ -20,2 +20,2 @@ fn')
  assert.equal(parsed.hunks[1].lines.length, 4)
  const patch = buildPatch(parsed, parsed.hunks[1].id)
  assert.ok(patch?.startsWith('diff --git a/f b/f\n'))
  assert.ok(patch?.includes('@@ -20,2'))
  assert.ok(!patch?.includes('@@ -1,2'))
  assert.equal(buildPatch(parsed, 'nope'), null)
  assert.deepEqual(parseHunks('Binary files a/x and b/x differ\n').hunks, [])
})

test('stages, unstages and discards single hunks of a real file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scm-hunk-'))
  try {
    sh(dir, 'init', '-q', '-b', 'main')
    sh(dir, 'config', 'user.email', 't@example.com')
    sh(dir, 'config', 'user.name', 'T')
    writeFileSync(join(dir, 'f.txt'), lines())
    sh(dir, 'add', '.')
    sh(dir, 'commit', '-q', '-m', 'base')
    writeFileSync(join(dir, 'f.txt'), lines({ 2: 'TOP', 28: 'BOTTOM' }))

    const worker = await mountWorker(main, {
      host: mockHost({
        results: {
          'workspace.list': {
            workspaces: [{ id: 'w1', kind: 'worktree', name: 'x', path: dir, branch: 'main', hostId: null }],
            truncated: false
          }
        }
      })
    })
    const base = { workspaceId: 'w1', path: 'f.txt' }

    const { hunks } = await worker.request('scm.hunks', { ...base, staged: false })
    assert.equal(hunks.length, 2)

    // Stage only the top hunk: the index holds TOP but not BOTTOM.
    let status = await worker.request('scm.hunkApply', { ...base, staged: false, id: hunks[0].id, action: 'stage' })
    assert.deepEqual([status.staged.length, status.changes.length], [1, 1])
    const staged = await worker.request('scm.hunks', { ...base, staged: true })
    assert.equal(staged.hunks.length, 1)
    assert.ok(sh(dir, 'show', ':f.txt').includes('TOP'))
    assert.ok(!sh(dir, 'show', ':f.txt').includes('BOTTOM'))

    // A hunk id that no longer exists is refused, not applied to something else.
    await assert.rejects(
      worker.request('scm.hunkApply', { ...base, staged: false, id: hunks[0].id, action: 'stage' })
    )
    // Staged hunks cannot be discarded through the working-tree path.
    await assert.rejects(
      worker.request('scm.hunkApply', { ...base, staged: true, id: staged.hunks[0].id, action: 'discard' })
    )

    status = await worker.request('scm.hunkApply', { ...base, staged: true, id: staged.hunks[0].id, action: 'unstage' })
    assert.deepEqual([status.staged.length, status.changes.length], [0, 1])

    // Discard the bottom hunk from the working tree; the top edit stays.
    const fresh = await worker.request('scm.hunks', { ...base, staged: false })
    const bottom = fresh.hunks.find((h) => h.lines.some((l) => l.includes('BOTTOM')))
    assert.ok(bottom)
    await worker.request('scm.hunkApply', { ...base, staged: false, id: bottom.id, action: 'discard' })
    const text = readFileSync(join(dir, 'f.txt'), 'utf8')
    assert.ok(text.includes('TOP') && !text.includes('BOTTOM') && text.includes('line 28'))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

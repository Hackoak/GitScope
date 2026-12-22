// Conflict resolution against real merges in a throwaway repo.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** Two branches that both edit a.txt, and one that deletes b.txt while the other edits it. */
function conflictedRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'scm-conflict-'))
  sh(dir, 'init', '-q', '-b', 'main')
  sh(dir, 'config', 'user.email', 't@example.com')
  sh(dir, 'config', 'user.name', 'T')
  writeFileSync(join(dir, 'a.txt'), 'base\n')
  writeFileSync(join(dir, 'b.txt'), 'base\n')
  sh(dir, 'add', '.')
  sh(dir, 'commit', '-q', '-m', 'base')
  sh(dir, 'switch', '-q', '-c', 'topic')
  writeFileSync(join(dir, 'a.txt'), 'topic\n')
  sh(dir, 'rm', '-q', 'b.txt')
  sh(dir, 'commit', '-q', '-am', 'topic change')
  sh(dir, 'switch', '-q', 'main')
  writeFileSync(join(dir, 'a.txt'), 'main\n')
  writeFileSync(join(dir, 'b.txt'), 'main edit\n')
  sh(dir, 'commit', '-q', '-am', 'main change')
  try {
    sh(dir, 'merge', 'topic')
  } catch {
    // The merge stops with conflicts; that is the state under test.
  }
  return dir
}

async function mount(dir: string) {
  return mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.list': {
          workspaces: [{ id: 'w1', kind: 'worktree', name: 'x', path: dir, branch: 'main', hostId: null }],
          truncated: false
        },
        'editor.open': { opened: true }
      }
    })
  })
}

test('resolves both sides, accepts a deletion, then finishes the merge without a message', async () => {
  const dir = conflictedRepo()
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    let status = await worker.request('scm.status', w)
    assert.equal(status.operation, 'merge')
    assert.deepEqual(status.conflicts.map((e) => e.path).sort(), ['a.txt', 'b.txt'])

    status = await worker.request('scm.resolve', { ...w, paths: ['a.txt'], side: 'theirs' })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'topic\n')
    assert.deepEqual(status.conflicts.map((e) => e.path), ['b.txt'])

    // topic deleted b.txt, so taking their side removes the file.
    status = await worker.request('scm.resolve', { ...w, paths: ['b.txt'], side: 'theirs' })
    assert.equal(existsSync(join(dir, 'b.txt')), false)
    assert.deepEqual(status.conflicts, [])

    status = await worker.request('scm.commit', { ...w, message: '', amend: false })
    assert.equal(status.operation, null)
    assert.ok(sh(dir, 'log', '-1', '--format=%s').startsWith('Merge branch'))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('keeps our side of a modify/delete conflict, and aborts a merge', async () => {
  const dir = conflictedRepo()
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    await worker.request('scm.resolve', { ...w, paths: ['b.txt'], side: 'ours' })
    assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'main edit\n')

    const status = await worker.request('scm.abort', w)
    assert.equal(status.operation, null)
    assert.deepEqual([status.staged, status.changes, status.conflicts], [[], [], []])
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'main\n')

    await assert.rejects(worker.request('scm.abort', w))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/** A fresh repo with one commit holding `files`. */
function baseRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'scm-conflict-'))
  sh(dir, 'init', '-q', '-b', 'main')
  sh(dir, 'config', 'user.email', 't@example.com')
  sh(dir, 'config', 'user.name', 'T')
  for (const [f, c] of Object.entries(files)) writeFileSync(join(dir, f), c)
  sh(dir, 'add', '.')
  sh(dir, 'commit', '-q', '-m', 'base')
  return dir
}

/** `topic` and `main` each commit their own content for every file in `edits`; HEAD is left on main. */
function diverged(files: Record<string, string>, main: Record<string, string>, topic: Record<string, string>[]): string {
  const dir = baseRepo(files)
  sh(dir, 'switch', '-q', '-c', 'topic')
  topic.forEach((commit, i) => {
    for (const [f, c] of Object.entries(commit)) writeFileSync(join(dir, f), c)
    sh(dir, 'commit', '-q', '-am', `topic ${i + 1}`)
  })
  sh(dir, 'switch', '-q', 'main')
  for (const [f, c] of Object.entries(main)) writeFileSync(join(dir, f), c)
  sh(dir, 'commit', '-q', '-am', 'main change')
  return dir
}

const w = { workspaceId: 'w1' }
const code = async (p: Promise<unknown>) => { try { await p; return 'ok' } catch (e) { return (e as { code?: string }).code ?? String((e as Error).message) } }

test('a merge that stops on conflicts is a normal result, and conflict markers are never staged or committed', async () => {
  const dir = diverged({ 'a.txt': 'base\n' }, { 'a.txt': 'main\n' }, [{ 'a.txt': 'topic\n' }])
  try {
    const worker = await mount(dir)
    let status = await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    assert.equal(status.operation, 'merge')
    assert.deepEqual(status.conflicts.map((e) => e.path), ['a.txt'])
    // A second merge or rebase on top of an unfinished one is refused before git runs.
    await assert.rejects(worker.request('scm.branchAction', { ...w, action: 'rebase', name: 'topic' }), /Finish or abort the merge/)

    // "Commit All" would `git add -A` the markers into the merge commit.
    assert.equal(await code(worker.request('scm.commit', { ...w, message: '', amend: false, scope: 'all' })), 'unresolved_conflicts')
    // "Resolve" / "Mark as Resolved" stage the file: refused while the markers are still in it.
    assert.equal(await code(worker.request('scm.stage', { ...w, paths: ['a.txt'] })), 'conflict_markers')
    assert.equal(await code(worker.request('scm.stage', { ...w, paths: ['.'] })), 'conflict_markers')

    writeFileSync(join(dir, 'a.txt'), 'main and topic\n')
    status = await worker.request('scm.stage', { ...w, paths: ['a.txt'] })
    assert.deepEqual(status.conflicts, [])
    status = await worker.request('scm.commit', { ...w, message: '', amend: false })
    assert.equal(status.operation, null)
    assert.equal(sh(dir, 'rev-list', '--parents', '-n1', 'HEAD').trim().split(' ').length, 3)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('staging a file that still has markers is allowed when asked for explicitly', async () => {
  const dir = diverged({ 'a.txt': 'base\n' }, { 'a.txt': 'main\n' }, [{ 'a.txt': 'topic\n' }])
  try {
    const worker = await mount(dir)
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    const status = await worker.request('scm.stage', { ...w, paths: ['a.txt'], force: true })
    assert.deepEqual(status.conflicts, [])
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a revert that conflicts shows as an operation that can be continued without a message, or aborted', async () => {
  const dir = baseRepo({ 'a.txt': '1\n' })
  try {
    writeFileSync(join(dir, 'a.txt'), '2\n'); sh(dir, 'commit', '-q', '-am', 'two')
    const two = sh(dir, 'rev-parse', 'HEAD').trim()
    writeFileSync(join(dir, 'a.txt'), '3\n'); sh(dir, 'commit', '-q', '-am', 'three')
    const worker = await mount(dir)

    let status = await worker.request('scm.commitAction', { ...w, hash: two, action: 'revert' })
    assert.equal(status.operation, 'revert')
    status = await worker.request('scm.abort', w)
    assert.equal(status.operation, null)
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), '3\n')

    await worker.request('scm.commitAction', { ...w, hash: two, action: 'revert' })
    await worker.request('scm.resolve', { ...w, paths: ['a.txt'], side: 'theirs' })
    status = await worker.request('scm.commit', { ...w, message: '', amend: false })
    assert.equal(status.operation, null)
    assert.match(sh(dir, 'log', '-1', '--format=%s'), /^Revert "two"/)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a cherry-pick left empty by the resolution says so, and Skip moves past it', async () => {
  const dir = diverged({ 'a.txt': 'base\n' }, { 'a.txt': 'main\n' }, [{ 'a.txt': 'topic\n' }])
  try {
    const worker = await mount(dir)
    const pick = sh(dir, 'rev-parse', 'topic').trim()
    let status = await worker.request('scm.commitAction', { ...w, hash: pick, action: 'cherry-pick' })
    assert.equal(status.operation, 'cherry-pick')
    await worker.request('scm.resolve', { ...w, paths: ['a.txt'], side: 'ours' })
    assert.equal(await code(worker.request('scm.commit', { ...w, message: '', amend: false })), 'empty_after_resolve')
    status = await worker.request('scm.skip', w)
    assert.equal(status.operation, null)
    assert.equal(sh(dir, 'log', '-1', '--format=%s').trim(), 'main change')
    await assert.rejects(worker.request('scm.skip', w))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a rebase stops on each conflicting commit as a normal result, and Skip drops one', async () => {
  const dir = diverged({ 'a.txt': 'base\n', 'b.txt': 'base\n' }, { 'a.txt': 'main\n', 'b.txt': 'main\n' }, [{ 'a.txt': 'topic\n' }, { 'b.txt': 'topic\n' }])
  try {
    sh(dir, 'switch', '-q', 'topic')
    const worker = await mount(dir)
    let status = await worker.request('scm.branchAction', { ...w, action: 'rebase', name: 'main' })
    assert.equal(status.operation, 'rebase')
    assert.deepEqual(status.conflicts.map((e) => e.path), ['a.txt'])

    await worker.request('scm.resolve', { ...w, paths: ['a.txt'], side: 'theirs' })
    // Continue replays the next commit, which conflicts too: that is the next step, not an error.
    status = await worker.request('scm.commit', { ...w, message: '', amend: false })
    assert.equal(status.operation, 'rebase')
    assert.deepEqual(status.conflicts.map((e) => e.path), ['b.txt'])

    status = await worker.request('scm.skip', w)
    assert.equal(status.operation, null)
    assert.deepEqual([readFileSync(join(dir, 'a.txt'), 'utf8'), readFileSync(join(dir, 'b.txt'), 'utf8')], ['topic\n', 'main\n'])
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a stash pop that conflicts returns the conflicts and keeps the stash', async () => {
  const dir = baseRepo({ 'a.txt': 'base\n' })
  try {
    writeFileSync(join(dir, 'a.txt'), 'stashed\n'); sh(dir, 'stash', '-q')
    writeFileSync(join(dir, 'a.txt'), 'committed\n'); sh(dir, 'commit', '-q', '-am', 'c')
    const worker = await mount(dir)
    const status = await worker.request('scm.stashApply', { ...w, index: 0, action: 'pop' })
    assert.deepEqual(status.conflicts.map((e) => e.path), ['a.txt'])
    assert.equal(sh(dir, 'stash', 'list').trim().split('\n').length, 1)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a pull on a diverged branch merges by default, stops on conflicts, and Sync does not push the half-done merge', async () => {
  const up = baseRepo({ 'a.txt': 'base\n' })
  const dir = mkdtempSync(join(tmpdir(), 'scm-conflict-clone-'))
  try {
    sh(up, 'config', 'receive.denyCurrentBranch', 'ignore')
    sh(tmpdir(), 'clone', '-q', up, dir)
    sh(dir, 'config', 'user.email', 't@example.com')
    sh(dir, 'config', 'user.name', 'T')
    writeFileSync(join(up, 'a.txt'), 'remote\n'); sh(up, 'commit', '-q', '-am', 'remote')
    writeFileSync(join(dir, 'a.txt'), 'local\n'); sh(dir, 'commit', '-q', '-am', 'local')
    const before = sh(up, 'rev-parse', 'HEAD')
    const worker = await mount(dir)
    const status = await worker.request('scm.sync', { ...w, action: 'sync' })
    assert.equal(status.operation, 'merge')
    assert.deepEqual(status.conflicts.map((e) => e.path), ['a.txt'])
    assert.equal(sh(up, 'rev-parse', 'HEAD'), before)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(up, { recursive: true, force: true })
  }
})

/** a.txt has a clean change from each side around one conflicting line, so a whole-file side would lose one. */
function cleanAroundConflict(): string {
  return diverged(
    { 'a.txt': 'one\ntwo\nthree\nfour\nfive\n' },
    { 'a.txt': 'ONE (main)\ntwo\nthree main\nfour\nfive\n' },
    [{ 'a.txt': 'one\ntwo\nthree topic\nfour\nFIVE (topic)\n' }]
  )
}

test('the conflict editor reads blocks, accepts one side of one block and keeps both sides\' clean changes', async () => {
  const dir = cleanAroundConflict()
  try {
    const worker = await mount(dir)
    const status = await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    assert.equal(status.conflicts[0].conflict, 'UU')
    let file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    assert.equal(file.blocks.length, 1)
    assert.deepEqual([file.blocks[0].current, file.blocks[0].incoming, file.blocks[0].currentLabel, file.blocks[0].incomingLabel], [['three main'], ['three topic'], 'HEAD', 'topic'])
    // The inline editor joins its lines with these when it saves typed text.
    assert.equal(file.eol, '\n')
    assert.equal(file.finalEol, true)

    // A stale hash (the file changed after it was shown) is refused, and nothing is written.
    assert.equal(await code(worker.request('scm.conflictApply', { ...w, path: 'a.txt', which: 0, side: 'incoming', hash: 'stale' })), 'conflict')
    const applied = await worker.request('scm.conflictApply', { ...w, path: 'a.txt', which: 0, side: 'both', hash: file.hash })
    file = applied
    assert.deepEqual(file.blocks, [])
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'ONE (main)\ntwo\nthree main\nthree topic\nfour\nFIVE (topic)\n')
    // Accepting a side does not stage: the file is still listed until it is marked resolved.
    assert.deepEqual((await worker.request('scm.status', w)).conflicts.map((e) => e.path), ['a.txt'])

    // Undo writes back the exact text the accept replaced; Redo puts the accept back. Both check the hash first.
    const withMarkers = applied.undo
    assert.match(withMarkers, /^<<<<<<< HEAD$/m)
    assert.equal(await code(worker.request('scm.conflictRestore', { ...w, path: 'a.txt', text: withMarkers, hash: 'stale' })), 'conflict')
    const undone = await worker.request('scm.conflictRestore', { ...w, path: 'a.txt', text: withMarkers, hash: file.hash })
    assert.equal(undone.blocks.length, 1)
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), withMarkers)
    const redone = await worker.request('scm.conflictRestore', { ...w, path: 'a.txt', text: undone.undo, hash: undone.hash })
    assert.deepEqual(redone.blocks, [])
    assert.equal(redone.undo, withMarkers)
    // A CRLF file with no final newline reads back as such, so the editor writes the same bytes.
    const crlf = await worker.request('scm.conflictRestore', { ...w, path: 'a.txt', text: 'x\r\n<<<<<<< HEAD\r\na\r\n=======\r\nb\r\n>>>>>>> topic', hash: redone.hash })
    assert.deepEqual([crlf.eol, crlf.finalEol, crlf.lines.length, crlf.blocks.length], ['\r\n', false, 6, 1])
    assert.equal(await code(worker.request('scm.conflictRestore', { ...w, path: 'a.txt', text: 'y', hash: redone.hash })), 'conflict')
    await worker.request('scm.conflictRestore', { ...w, path: 'a.txt', text: 'ONE (main)\ntwo\nthree main\nthree topic\nfour\nFIVE (topic)\n', hash: crlf.hash })

    // Each side's commit and ref, and the last commit that changed the file there (Previous / Next Revision).
    const sides = await worker.request('scm.conflictSides', { ...w, path: 'a.txt' })
    assert.equal(sides.current?.hash, sh(dir, 'rev-parse', 'HEAD').trim())
    assert.equal(sides.current?.ref, 'refs/heads/main')
    assert.equal(sides.current?.last, sh(dir, 'log', '-1', '--format=%H', 'HEAD', '--', 'a.txt').trim())
    assert.equal(sides.incoming?.hash, sh(dir, 'rev-parse', 'MERGE_HEAD').trim())
    assert.equal(sides.incoming?.ref, 'refs/heads/topic')
    assert.equal(sides.incoming?.last, sh(dir, 'rev-parse', 'topic').trim())
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Accept All Incoming from the list edits only the blocks, and Complete Merge writes choices and stages', async () => {
  const dir = cleanAroundConflict()
  try {
    const worker = await mount(dir)
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    let status = await worker.request('scm.conflictAcceptFiles', { ...w, paths: ['a.txt'], side: 'incoming' })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'ONE (main)\ntwo\nthree topic\nfour\nFIVE (topic)\n')
    assert.deepEqual(status.conflicts.map((e) => e.path), ['a.txt'])

    sh(dir, 'merge', '--abort')
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    const file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    assert.equal(await code(worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: [], hash: file.hash, stage: true })), 'conflict')
    await worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: ['current'], hash: file.hash, stage: true })
    status = await worker.request('scm.status', w)
    assert.deepEqual([status.conflicts, status.staged.map((e) => e.path)], [[], ['a.txt']])
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'ONE (main)\ntwo\nthree main\nfour\nFIVE (topic)\n')
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a modify/delete conflict is kept by staging it, or removed with deletion: delete', async () => {
  const dir = conflictedRepo()
  try {
    const worker = await mount(dir)
    let status = await worker.request('scm.status', w)
    assert.equal(status.conflicts.find((e) => e.path === 'b.txt')?.conflict, 'UD')
    assert.equal((await worker.request('scm.conflictRead', { ...w, path: 'b.txt' })).blocks.length, 0)
    // Delete File never widens: a pattern is a literal name, and only modify/delete conflicts can be deleted.
    await assert.rejects(worker.request('scm.stage', { ...w, paths: ['*'], deletion: 'delete' }))
    await assert.rejects(worker.request('scm.stage', { ...w, paths: [':(glob)**'], deletion: 'delete' }))
    await assert.rejects(worker.request('scm.stage', { ...w, paths: ['a.txt'], deletion: 'delete' }))
    assert.equal(existsSync(join(dir, 'a.txt')), true)
    status = await worker.request('scm.stage', { ...w, paths: ['b.txt'], deletion: 'delete' })
    assert.equal(existsSync(join(dir, 'b.txt')), false)
    assert.equal(status.conflicts.some((e) => e.path === 'b.txt'), false)
    await assert.rejects(worker.request('scm.conflictRead', { ...w, path: '../outside' }))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the merge editor learns each block\'s ancestor from git, writes Reset to base, and compares a side with it', async () => {
  const dir = cleanAroundConflict()
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    // Git's default style writes no ancestor into the markers; it is rebuilt from the index stages.
    let file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    assert.equal(file.blocks[0].ancestor, null)
    assert.deepEqual(file.bases, [['three']])

    assert.equal((await worker.request('scm.conflictBase', { ...w, path: 'a.txt' })).text, 'one\ntwo\nthree\nfour\nfive\n')
    const diff = await worker.request('scm.conflictBaseDiff', { ...w, path: 'a.txt', side: 'incoming' })
    assert.match(diff.text, /^-three$/m)
    assert.match(diff.text, /^\+three topic$/m)
    assert.equal(diff.noBase, false)

    // Reset to base keeps the clean changes of both sides around it.
    file = await worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: ['base'], hash: file.hash })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'ONE (main)\ntwo\nthree\nfour\nFIVE (topic)\n')
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a block edited by hand has no known ancestor, so Reset to base is refused rather than deleting it', async () => {
  const dir = cleanAroundConflict()
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    const text = readFileSync(join(dir, 'a.txt'), 'utf8').replace('three main', 'three main, edited')
    writeFileSync(join(dir, 'a.txt'), text)
    const file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    assert.deepEqual(file.bases, [null])
    await assert.rejects(worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: ['base'], hash: file.hash }))
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), text)
    // The inline view never takes base.
    await assert.rejects(worker.request('scm.conflictApply', { ...w, path: 'a.txt', which: 0, side: 'base' as 'current', hash: file.hash }))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Compare with Merge Base finds the branch\'s base branch the way VS Code does, without writing config', async () => {
  const dir = cleanAroundConflict()
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    const topic = sh(dir, 'rev-parse', 'topic').trim()
    // No remote yet: there is no base branch.
    await assert.rejects(worker.request('scm.compareMergeBase', { ...w, hash: topic }))
    // The remote's default branch is the fallback.
    sh(dir, 'update-ref', 'refs/remotes/origin/main', sh(dir, 'rev-parse', 'main~1').trim())
    sh(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    assert.equal((await worker.request('scm.compareMergeBase', { ...w, hash: topic })).base, 'origin/main')
    // Unlike VS Code, the guess is not saved into the repository's config.
    assert.throws(() => sh(dir, 'config', '--get', 'branch.main.vscode-merge-base'))
    // The saved choice wins over it.
    sh(dir, 'update-ref', 'refs/remotes/origin/release', topic + '~1')
    sh(dir, 'config', 'branch.main.vscode-merge-base', 'origin/release')
    assert.equal((await worker.request('scm.compareMergeBase', { ...w, hash: topic })).base, 'origin/release')
    assert.equal(sh(dir, 'config', '--get', 'branch.main.vscode-merge-base').trim(), 'origin/release')
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Accept Combination applies both sides to the ancestor where they touch different lines, and edited lines are written as given', async () => {
  // Neighbouring lines changed on each side: git calls it a conflict, VS Code's smart combination takes both.
  const dir = diverged({ 'a.txt': 'top\na\nb\nbottom\n' }, { 'a.txt': 'top\nA main\nb\nbottom\n' }, [{ 'a.txt': 'top\na\nB topic\nbottom\n' }])
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    let file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    assert.equal(file.blocks.length, 1)
    assert.deepEqual(file.combos, [{ incoming: ['A main', 'B topic'], current: ['A main', 'B topic'] }])
    const combined = await worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: ['combine-incoming'], hash: file.hash })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'top\nA main\nB topic\nbottom\n')

    // Back to the conflict, then a hand edit from the Result.
    await worker.request('scm.conflictRestore', { ...w, path: 'a.txt', text: combined.undo, hash: combined.hash })
    file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    await assert.rejects(worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: [{ lines: ['bad\nline'] }], hash: file.hash }), /Invalid edited lines/)
    await worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: [{ lines: ['by', 'hand'] }], hash: file.hash, stage: true })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'top\nby\nhand\nbottom\n')
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a conflict whose sides change the same line cannot be combined, and the worker refuses to', async () => {
  const dir = diverged({ 'a.txt': 'base\n' }, { 'a.txt': 'main\n' }, [{ 'a.txt': 'topic\n' }])
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    const file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    assert.deepEqual(file.combos, [null])
    await assert.rejects(worker.request('scm.conflictWrite', { ...w, path: 'a.txt', choices: ['combine-current'], hash: file.hash }), /cannot be combined/)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Show Non-Conflicting Changes: each side\'s own file, its conflict found in it, and its clean changes marked', async () => {
  const dir = cleanAroundConflict()
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    const file = await worker.request('scm.conflictRead', { ...w, path: 'a.txt' })
    const inputs = await worker.request('scm.conflictInputs', { ...w, path: 'a.txt' })
    assert.equal(inputs.hash, file.hash)
    // Incoming is topic's file: its own FIVE change, not main's ONE.
    assert.deepEqual(inputs.incoming!.lines, ['one', 'two', 'three topic', 'four', 'FIVE (topic)'])
    assert.deepEqual(inputs.incoming!.blocks, [[2, 3]])
    assert.deepEqual(inputs.incoming!.changes, [[4, 5]])
    const inc = inputs.incoming!
    assert.deepEqual(inc.lines.slice(inc.blocks[0][0], inc.blocks[0][1]), file.blocks[0].incoming)
    assert.deepEqual(inputs.current!.lines, ['ONE (main)', 'two', 'three main', 'four', 'five'])
    assert.deepEqual(inputs.current!.changes, [[0, 1]])
    const cur = inputs.current!
    assert.deepEqual(cur.lines.slice(cur.blocks[0][0], cur.blocks[0][1]), file.blocks[0].current)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a block git\'s diff3 re-merge shapes differently still gets its ancestor, from the lines around it on both sides', async () => {
  const base = 'import { tax } from "./tax"\n\nexport function total(items) {\n  const sum = items.reduce((a, b) => a + b, 0)\n  const shipping = 5\n  return sum + shipping + tax(sum)\n}\n\nexport const currency = "USD"\n\nexport const locale = "en-US"\n'
  const main = base.replace('a + b, 0', 'a + b.price, 0').replace('}\n\n', '}\nexport const minOrder = 10\n\n').replace('en-US', 'en-GB')
  const topic = base.replace('{ tax }', '{ tax, rate }').replace('shipping = 5', 'shipping = 0').replace('}\n\n', '}\nexport const freeShipping = true\n\n')
  const dir = diverged({ 'cart.ts': base }, { 'cart.ts': main }, [{ 'cart.ts': topic }])
  try {
    const worker = await mount(dir)
    const w = { workspaceId: 'w1' }
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    const file = await worker.request('scm.conflictRead', { ...w, path: 'cart.ts' })
    assert.equal(file.blocks.length, 1)
    assert.deepEqual(file.bases[0], ['  const sum = items.reduce((a, b) => a + b, 0)', '  const shipping = 5', '  return sum + shipping + tax(sum)', '}'])
    // Both add a line after the function: combinable, and the order decides which comes first.
    assert.deepEqual(file.combos[0]!.incoming!.slice(-2), ['export const freeShipping = true', 'export const minOrder = 10'])
    assert.deepEqual(file.combos[0]!.current!.slice(-2), ['export const minOrder = 10', 'export const freeShipping = true'])
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

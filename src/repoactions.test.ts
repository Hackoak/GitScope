// The "…" menu's actions: branches, remotes, tags, clone and the git output log, on real temporary repositories.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

async function repo(run: (ctx: { root: string; dir: string; worker: Awaited<ReturnType<typeof mountWorker>> }) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'scm-menu-'))
  const dir = join(root, 'app')
  try {
    sh(root, 'init', '-q', '-b', 'main', dir)
    for (const [k, v] of [['user.email', 't@x.io'], ['user.name', 'T']]) sh(dir, 'config', k, v)
    writeFileSync(join(dir, 'a.txt'), 'one\n'); sh(dir, 'add', '.'); sh(dir, 'commit', '-q', '-m', 'base')
    const host = mockHost({ results: { 'workspace.list': { workspaces: [{ id: 'w1', kind: 'worktree', name: 'x', path: dir, branch: 'main', hostId: null }], truncated: false } } })
    const worker = await mountWorker(main, { host })
    await run({ root, dir, worker })
    await worker.deactivate()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('merges, renames and deletes branches, refusing the current one and unsafe names', async () => {
  await repo(async ({ dir, worker }) => {
    const w = { workspaceId: 'w1' }
    sh(dir, 'switch', '-q', '-c', 'topic'); writeFileSync(join(dir, 'b.txt'), 'b\n'); sh(dir, 'add', '.'); sh(dir, 'commit', '-q', '-m', 'topic work')
    sh(dir, 'switch', '-q', 'main')
    await worker.request('scm.branchAction', { ...w, action: 'merge', name: 'topic' })
    assert.equal(sh(dir, 'log', '-1', '--format=%s').trim(), 'topic work', 'the branch was merged')
    await assert.rejects(worker.request('scm.branchAction', { ...w, action: 'merge', name: 'main' }), /itself/)
    await assert.rejects(worker.request('scm.branchAction', { ...w, action: 'delete', name: 'main' }), /Switch to another branch/)
    await worker.request('scm.branchAction', { ...w, action: 'delete', name: 'topic' })
    assert.ok(!sh(dir, 'branch', '--list', 'topic').includes('topic'))
    await worker.request('scm.branchAction', { ...w, action: 'rename', newName: 'trunk' })
    assert.equal(sh(dir, 'symbolic-ref', '--short', 'HEAD').trim(), 'trunk')
    for (const name of ['--force', 'a b', '../x']) await assert.rejects(worker.request('scm.branchAction', { ...w, action: 'merge', name }), /Invalid branch name/)
    await assert.rejects(worker.request('scm.branchAction', { ...w, action: 'nuke' as 'merge', name: 'x' }), /Unknown branch action/)
  })
})

test('adds and removes remotes with safe URLs only, and creates and deletes tags', async () => {
  await repo(async ({ dir, worker }) => {
    const w = { workspaceId: 'w1' }
    await worker.request('scm.remoteAction', { ...w, action: 'add', name: 'up', url: 'https://github.com/acme/app.git' })
    assert.match(sh(dir, 'remote', '-v'), /up\s+https:\/\/github.com\/acme\/app.git/)
    for (const url of ['ext::sh -c touch /tmp/x', '--upload-pack=x', 'file:///etc', '/local/path', 'http://plain.example/x.git']) {
      await assert.rejects(worker.request('scm.remoteAction', { ...w, action: 'add', name: 'bad', url }), /https or ssh/)
    }
    await assert.rejects(worker.request('scm.remoteAction', { ...w, action: 'add', name: '-x', url: 'https://a.io/b.git' }), /Invalid remote name/)
    await worker.request('scm.remoteAction', { ...w, action: 'remove', name: 'up' })
    assert.equal(sh(dir, 'remote').trim(), '')
    await worker.request('scm.tagAction', { ...w, action: 'create', name: 'v1.0' })
    assert.match(sh(dir, 'tag', '--list'), /v1\.0/)
    await worker.request('scm.tagAction', { ...w, action: 'delete', name: 'v1.0' })
    assert.equal(sh(dir, 'tag', '--list').trim(), '')
    await assert.rejects(worker.request('scm.tagAction', { ...w, action: 'create', name: '-d' }), /Invalid/)
  })
})

test('clones next to the repository, never over a folder, and refuses URLs that are not https or ssh', async () => {
  await repo(async ({ root, worker }) => {
    const w = { workspaceId: 'w1' }
    await assert.rejects(worker.request('scm.clone', { ...w, url: 'ext::sh -c id' }), /https or ssh/)
    await assert.rejects(worker.request('scm.clone', { ...w, url: 'https://github.com/' }), /folder name/)
    sh(root, 'init', '-q', join(root, 'taken'))
    await assert.rejects(worker.request('scm.clone', { ...w, url: 'https://github.com/acme/taken.git' }), /already exists/)
    assert.ok(!existsSync(join(root, 'acme')))
  })
})

test('lists the commands that changed something, without credentials, and leaves reads out', async () => {
  await repo(async ({ dir, worker }) => {
    const w = { workspaceId: 'w1' }
    await worker.request('scm.status', w)
    await worker.request('scm.tagAction', { ...w, action: 'create', name: 'v9' })
    await worker.request('scm.remoteAction', { ...w, action: 'add', name: 'cred', url: 'https://user:ghp_SECRET@github.com/acme/app.git' })
    await assert.rejects(worker.request('scm.tagAction', { ...w, action: 'create', name: 'v9' }))
    void dir
    const { text } = await worker.request('scm.gitOutput', {})
    assert.match(text, /git tag -- v9\s+→ ok/)
    assert.match(text, /git remote add -- cred https:\/\/github\.com\/acme\/app\.git\s+→ ok/)
    assert.ok(!text.includes('ghp_SECRET'), 'a token in a URL never reaches the log')
    assert.match(text, /→ exit \d+: .*already exists/)
    assert.ok(!/git (status|rev-parse|for-each-ref|log)/.test(text), 'reads are not logged')
  })
})

test('ignores a file by appending its path once, and copies or reveals only safe paths', async () => {
  await repo(async ({ dir, worker }) => {
    const w = { workspaceId: 'w1' }
    writeFileSync(join(dir, 'scratch.log'), 'x\n'); writeFileSync(join(dir, 'odd name #1.txt'), 'x\n')
    await worker.request('scm.ignore', { ...w, path: 'scratch.log' })
    await worker.request('scm.ignore', { ...w, path: 'odd name #1.txt' })
    const ignore = readFileSync(join(dir, '.gitignore'), 'utf8')
    assert.equal(ignore, '/scratch.log\n/odd\\ name\\ \\#1.txt\n')
    assert.equal(sh(dir, 'status', '--porcelain', '--', 'scratch.log', 'odd name #1.txt').trim(), '', 'git really ignores both')
    await assert.rejects(worker.request('scm.ignore', { ...w, path: 'scratch.log' }), /already in .gitignore/)
    for (const path of ['--output=/tmp/x', '../outside', '/etc/passwd']) {
      await assert.rejects(worker.request('scm.ignore', { ...w, path }))
      await assert.rejects(worker.request('scm.copyPath', { ...w, path, relative: false }))
      await assert.rejects(worker.request('scm.reveal', { ...w, path }))
    }
  })
})

test('reports lines added and removed for staged, unstaged and untracked files, and nothing for binaries', async () => {
  await repo(async ({ dir, worker }) => {
    const w = { workspaceId: 'w1' }
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\n')            // +2 over "one\n"
    writeFileSync(join(dir, 'staged.txt'), 'x\ny\n'); sh(dir, 'add', 'staged.txt')
    writeFileSync(join(dir, 'new.txt'), 'l1\nl2\nl3')                  // untracked, no final newline: 3 lines
    writeFileSync(join(dir, 'blob.bin'), Buffer.from([0, 1, 2, 3]))
    const st = await worker.request('scm.status', w)
    const by = (list: { path: string; added?: number; removed?: number }[], p: string) => list.find((e) => e.path === p)
    assert.deepEqual([by(st.changes, 'a.txt')?.added, by(st.changes, 'a.txt')?.removed], [2, 0])
    assert.deepEqual([by(st.staged, 'staged.txt')?.added, by(st.staged, 'staged.txt')?.removed], [2, 0])
    assert.deepEqual([by(st.changes, 'new.txt')?.added, by(st.changes, 'new.txt')?.removed], [3, 0])
    assert.equal(by(st.changes, 'blob.bin')?.added, undefined, 'a binary file has no line count')
    writeFileSync(join(dir, 'a.txt'), 'changed\n')                     // one line replaced: +1 −1
    assert.deepEqual([by((await worker.request('scm.status', w)).changes, 'a.txt')?.added, by((await worker.request('scm.status', w)).changes, 'a.txt')?.removed], [1, 1])
  })
})

const commitFile = (dir: string, name: string, text: string, msg: string, author?: string) => {
  writeFileSync(join(dir, name), text); sh(dir, 'add', name)
  sh(dir, ...(author ? ['-c', `user.name=${author}`, '-c', `user.email=${author.toLowerCase()}@x.io`] : []), 'commit', '-q', '-m', msg)
  return sh(dir, 'rev-parse', 'HEAD').trim()
}

async function withRemote(run: (c: { root: string; dir: string; remote: string; worker: Awaited<ReturnType<typeof mountWorker>> }) => Promise<void>) {
  await repo(async ({ root, dir, worker }) => {
    const remote = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', remote)
    sh(dir, 'remote', 'add', 'origin', 'git@github.com:acme/app.git')
    sh(dir, 'config', `url.${remote}.insteadOf`, 'git@github.com:acme/app.git')
    sh(dir, 'push', '-q', '-u', 'origin', 'main')
    await run({ root, dir, remote, worker })
  })
}

test('marks the commits that are not pushed (and those only the remote has), and filters by author and merges', async () => {
  await withRemote(async ({ dir, worker }) => {
    const w = { workspaceId: 'w1', limit: 50 }
    const one = commitFile(dir, 'a.txt', 'two\n', 'local one', 'Ada')
    const two = commitFile(dir, 'b.txt', 'b\n', 'local two', 'Bob')
    let h = await worker.request('scm.history', w)
    assert.deepEqual(h.outgoingHashes, [two, one], 'both local commits are unpushed, newest first')
    assert.equal(h.incomingHashes.length, 0)
    assert.deepEqual((await worker.request('scm.history', { ...w, author: 'bob' })).items.map((i) => i.subject), ['local two'], 'author filter (case-insensitive)')
    sh(dir, 'push', '-q')
    h = await worker.request('scm.history', w)
    assert.deepEqual(h.outgoingHashes, [], 'after a push nothing is outgoing')
    // A branch that was never published: everything not on a remote counts.
    sh(dir, 'switch', '-q', '-c', 'topic'); const t = commitFile(dir, 'c.txt', 'c\n', 'topic commit')
    assert.deepEqual((await worker.request('scm.history', w)).outgoingHashes, [t])
    // Merge commits can be hidden.
    sh(dir, 'switch', '-q', 'main'); commitFile(dir, 'd.txt', 'd\n', 'main side')
    sh(dir, 'merge', '-q', '--no-ff', '-m', 'merge topic', 'topic')
    assert.ok((await worker.request('scm.history', w)).items.some((i) => i.subject === 'merge topic'))
    assert.ok(!(await worker.request('scm.history', { ...w, hideMerges: true })).items.some((i) => i.subject === 'merge topic'))
    // Incoming: the remote has a commit this branch lacks.
    const other = join(dir, '..', 'other')
    sh(join(dir, '..'), 'clone', '-q', join(dir, '..', 'remote.git'), other)
    for (const [k, v] of [['user.email', 'o@x.io'], ['user.name', 'O']]) sh(other, 'config', k, v)
    const theirs = commitFile(other, 'o.txt', 'o\n', 'from elsewhere'); sh(other, 'push', '-q')
    sh(dir, 'fetch', '-q')
    assert.deepEqual((await worker.request('scm.history', w)).incomingHashes, [theirs])
    assert.ok(typeof (await worker.request('scm.history', w)).fetchedAt === 'number', 'the last fetch time is reported')
  })
})

test('runs GitLens\'s commit actions, refusing unsafe input and anything while an operation is open', async () => {
  await withRemote(async ({ dir, remote, worker }) => {
    const w = { workspaceId: 'w1' }
    const base = sh(dir, 'rev-parse', 'HEAD').trim()
    sh(dir, 'switch', '-q', '-c', 'side'); const side = commitFile(dir, 'side.txt', 's\n', 'side work'); sh(dir, 'switch', '-q', 'main')
    await worker.request('scm.commitAction', { ...w, hash: side, action: 'cherry-pick' })
    assert.equal(sh(dir, 'log', '-1', '--format=%s').trim(), 'side work', 'cherry-picked onto main')
    const head = sh(dir, 'rev-parse', 'HEAD').trim()
    await worker.request('scm.commitAction', { ...w, hash: head, action: 'revert' })
    assert.match(sh(dir, 'log', '-1', '--format=%s').trim(), /^Revert "side work"/)
    const reverted = sh(dir, 'rev-parse', 'HEAD').trim()
    commitFile(dir, 'extra.txt', 'e\n', 'extra work')
    await worker.request('scm.commitAction', { ...w, hash: reverted, action: 'reset', mode: 'soft' })
    assert.equal(sh(dir, 'rev-parse', 'HEAD').trim(), reverted)
    assert.match(sh(dir, 'status', '--porcelain'), /A\s+extra\.txt/, 'soft reset keeps the changes staged')
    await worker.request('scm.commitAction', { ...w, hash: reverted, action: 'reset', mode: 'hard' })
    assert.equal(sh(dir, 'status', '--porcelain').trim(), '', 'hard reset discards them')
    await assert.rejects(worker.request('scm.commitAction', { ...w, hash: base, action: 'reset', mode: 'wild' as 'soft' }), /soft, mixed or hard/)
    await worker.request('scm.commitAction', { ...w, hash: side, action: 'branch', name: 'at-side' })
    assert.equal(sh(dir, 'rev-parse', 'at-side').trim(), side)
    await worker.request('scm.commitAction', { ...w, hash: side, action: 'tag', name: 'v-side' })
    assert.equal(sh(dir, 'rev-parse', 'v-side^{commit}').trim(), side)
    await worker.request('scm.commitAction', { ...w, hash: side, action: 'checkout' })
    assert.equal(sh(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'HEAD', 'HEAD is detached')
    sh(dir, 'switch', '-q', 'main')

    // Push to Here: only the older of two local commits reaches the remote.
    const c1 = commitFile(dir, 'p1.txt', '1\n', 'push one'); commitFile(dir, 'p2.txt', '2\n', 'push two')
    await worker.request('scm.commitAction', { ...w, hash: c1, action: 'push' })
    assert.equal(sh(remote, 'rev-parse', 'main').trim(), c1, 'the remote stops at the chosen commit')

    // Refusals.
    for (const hash of ['--evil', 'zzzz', 'a'.repeat(3)]) await assert.rejects(worker.request('scm.commitAction', { ...w, hash, action: 'revert' }))
    await assert.rejects(worker.request('scm.commitAction', { ...w, hash: base, action: 'nuke' as 'revert' }), /Unknown commit action/)
    await assert.rejects(worker.request('scm.commitAction', { ...w, hash: base, action: 'branch', name: '--bad' }), /Invalid/)
    // A conflicting cherry-pick leaves an operation open, and then nothing else may start.
    sh(dir, 'switch', '-q', '-c', 'x1', base); const x1 = commitFile(dir, 'a.txt', 'x1\n', 'x1')
    sh(dir, 'switch', '-q', 'main'); commitFile(dir, 'a.txt', 'main edit\n', 'main edit')
    await assert.rejects(worker.request('scm.commitAction', { ...w, hash: x1, action: 'cherry-pick' }))
    await assert.rejects(worker.request('scm.commitAction', { ...w, hash: base, action: 'reset', mode: 'hard' }), /Finish or abort the current cherry-pick/)
  })
})

test('builds web links for a commit, the repository at a commit, a file and a branch', async () => {
  await withRemote(async ({ dir, worker }) => {
    const w = { workspaceId: 'w1' }
    const h = sh(dir, 'rev-parse', 'HEAD').trim()
    assert.equal((await worker.request('scm.remoteLink', { ...w, kind: 'commit', hash: h })).url, `https://github.com/acme/app/commit/${h}`)
    assert.equal((await worker.request('scm.remoteLink', { ...w, kind: 'tree', hash: h })).url, `https://github.com/acme/app/tree/${h}`)
    assert.equal((await worker.request('scm.remoteLink', { ...w, kind: 'file', hash: h, path: 'dir/a b.txt' })).url, `https://github.com/acme/app/blob/${h}/dir/a%20b.txt`)
    assert.equal((await worker.request('scm.remoteLink', { ...w, kind: 'branch' })).url, 'https://github.com/acme/app/tree/main')
    await assert.rejects(worker.request('scm.remoteLink', { ...w, kind: 'file', hash: h, path: '../x' }))
    await assert.rejects(worker.request('scm.remoteLink', { ...w, kind: 'commit', hash: '--x' }))
  })
})

test('tells the Commits view about the upstream: its remote, host, whether it exists, and which commits are yours', async () => {
  await withRemote(async ({ dir, remote, worker }) => {
    const w = { workspaceId: 'w1', limit: 50 }
    commitFile(dir, 'a.txt', 'two\n', 'by ada', 'Ada')
    const h = await worker.request('scm.history', w)
    assert.deepEqual([h.hasUpstream, h.upstreamMissing, h.remoteName, h.provider], [true, false, 'origin', 'GitHub'])
    assert.deepEqual(h.items.map((i) => [i.subject, !!i.you]), [['by ada', false], ['base', true]], 'only commits by the configured user are "you"')
    // No upstream at all: the branch can be published.
    sh(dir, 'switch', '-q', '-c', 'fresh')
    const none = await worker.request('scm.history', w)
    assert.deepEqual([none.hasUpstream, none.upstreamMissing, none.remoteName], [false, false, null])
    // The upstream was deleted on the remote: it is "missing", not "up to date".
    sh(dir, 'switch', '-q', 'main'); sh(dir, 'push', '-q'); sh(dir, 'switch', '-q', '-c', 'gone'); sh(dir, 'push', '-q', '-u', 'origin', 'gone')
    sh(remote, 'branch', '-q', '-D', 'gone'); sh(dir, 'fetch', '-q', '--prune')
    const missing = await worker.request('scm.history', w)
    assert.deepEqual([missing.hasUpstream, missing.upstreamMissing, missing.remoteRef], [true, true, null])
  })
})

test('lists commits in git\'s own order, newest first by date, as GitLens does (not grouped by branch)', async () => {
  await repo(async ({ dir, worker }) => {
    const at = (day: number, name: string, file: string, branch?: string) => {
      const date = `2026-01-${String(day).padStart(2, '0')}T12:00:00`
      writeFileSync(join(dir, file), name + '\n'); sh(dir, 'add', file)
      execFileSync('git', ['commit', '-q', '-m', name], { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
      void branch
    }
    sh(dir, 'switch', '-q', '-c', 'side'); at(2, 's1', 's1.txt'); at(6, 's2', 's2.txt')
    sh(dir, 'switch', '-q', 'main'); at(4, 'm1', 'm1.txt'); at(8, 'm2', 'm2.txt')
    const date = '2026-01-10T12:00:00'
    execFileSync('git', ['merge', '-q', '--no-ff', '-m', 'merge side', 'side'], { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
    const subjects = (await worker.request('scm.history', { workspaceId: 'w1', limit: 50 })).items.map((i) => i.subject)
    // Date order interleaves the two lines; topological order would have kept s2, s1 together after the merge.
    assert.deepEqual(subjects.slice(0, 4), ['merge side', 'm2', 's2', 'm1'])
    assert.ok(subjects.includes('s1') && subjects.includes('base'))
  })
})

// Drives editor/commit-diff.html in jsdom against a mocked `orca` bridge and a stub document.
// Run it with `npm run test:panel` (it follows the panel test).
import { JSDOM, VirtualConsole } from 'jsdom'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../editor/commit-diff.html', import.meta.url), 'utf8')
const errors = []
const check = (cond, msg) => { if (!cond) errors.push('FAILED: ' + msg) }
const tick = () => new Promise((r) => setTimeout(r, 30))
const HASH = 'a'.repeat(40)

const diffText = [
  'diff --git a/src/a.ts b/src/a.ts', 'index 1..2 100644', '--- a/src/a.ts', '+++ b/src/a.ts',
  '@@ -10,5 +10,6 @@ function f()',
  ' keep one', '-const price = 10', '+const price = 12', '+const extra = 1', ' keep two',
  '\\ No newline at end of file'
].join('\n') + '\n'

function mount({ stubText, path = null, files = [], diffs = {}, extra = {} }) {
  const calls = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', (e) => errors.push(String(e.detail || e.message)))
  let onDoc
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.scrollTo = (x, y) => { calls.push(['scrollTo', y]) }
      w.Element.prototype.scrollIntoView = function () { calls.push(['scrollIntoView', this.id]) }
      w.orca = {
        document: { onDidChange: (fn) => { onDoc = fn; return { dispose() {} } } },
        storage: { get: async () => null, set: async (k, v) => { calls.push(['storage.set', k, v]) } },
        plugin: {
          request: async (name, input) => {
            if (input && JSON.stringify(input, (k, v) => (v === undefined ? '__undefined__' : v)).includes('__undefined__')) errors.push('FAILED: request ' + name + ' carries undefined, which Orca rejects')
            calls.push([name, input])
            if (extra[name]) return extra[name](input)
            if (name === 'scm.commitInfo') return { hash: HASH, short: 'aaaaaaa', subject: 'Fix <i>price</i>', message: 'Fix <i>price</i>\n\nLonger body', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, parents: ['b'.repeat(40)], refs: [] }
            if (name === 'scm.commitFiles') return { files }
            if (name === 'scm.commitFileDiff') { if (input.path === 'boom.ts') throw new Error('git exploded'); return diffs[input.path] ?? { text: diffText, truncated: false } }
            throw new Error('unexpected ' + name)
          }
        }
      }
    }
  })
  const w = dom.window
  return {
    w, d: w.document, calls,
    open: async (text) => { onDoc({ version: 1, readOnly: true, content: { kind: 'text', text } }); await tick(); await tick(); await tick() },
    click: async (sel, n = 0) => { const el = w.document.querySelectorAll(sel)[n]; if (!el) { errors.push('missing: ' + sel); return } el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick() }
  }
}

const files = [
  { path: 'src/a.ts', status: 'M', added: 2, removed: 1 },
  { path: 'src/b.ts', status: 'R', oldPath: 'src/old.ts', added: 0, removed: 0 },
  { path: 'img.png', status: 'A' }
]
const stub = (path) => JSON.stringify({ v: 1, workspaceId: 'w1', hash: HASH, path })

// ---- all files (Open all changes together) ----
{
  const t = mount({ files, diffs: { 'img.png': { text: 'Binary files /dev/null and b/img.png differ\n', truncated: false } } })
  await t.open(stub(null))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'Fix <i>price</i>' && d.querySelector('.subject i') === null, 'subject shown and escaped')
  check(d.querySelector('.meta').textContent.includes('Ada') && d.querySelector('.hash').textContent === 'aaaaaaa', 'author and short hash shown')
  check(d.querySelector('.body').textContent === 'Longer body', 'message body shown without repeating the subject')
  check(d.querySelectorAll('.file').length === 3, 'a section per file')
  check(d.querySelector('.sum').textContent.replace(/\s+/g, ' ').includes('3 files changed +2 −1'), 'summary totals: ' + d.querySelector('.sum').textContent)
  check([...d.querySelectorAll('.file')].every((f) => !f.classList.contains('collapsed')), 'every file is open when no path is given')
  check(d.querySelector('#f1 .path').textContent === 'src/old.ts → src/b.ts', 'a rename shows old and new path')

  // split view: the removed and added line sit on one row; context lines appear on both sides
  const rows = [...d.querySelectorAll('#f0 table.split tr:not(.hunk):not(.meta)')]
  check(rows.length === 4, 'split view aligns -/+ runs into rows (keep, pair, extra add, keep): ' + rows.length)
  const pair = rows[1]
  const cells = pair.querySelectorAll('td')
  check(cells[0].textContent === '11' && cells[1].textContent === 'const price = 10', 'left side holds the removed line with its number')
  check(cells[2].textContent === '11' && cells[3].textContent === 'const price = 12', 'right side holds the added line with its number')
  check(pair.querySelector('mark.d').textContent === '0' && pair.querySelector('mark.a').textContent === '2', 'intra-line highlight marks only the changed characters')
  check(rows[2].querySelector('td.code.empty') !== null && rows[2].querySelectorAll('td')[3].textContent === 'const extra = 1', 'an unpaired addition leaves the left side empty')
  check(rows[0].querySelectorAll('td')[0].textContent === '10' && rows[0].querySelectorAll('td')[2].textContent === '10', 'context line numbered on both sides')
  check(d.querySelector('#f0 tr.meta') !== null, 'no-newline marker kept')
  check(d.querySelector('#f2 .note').textContent.includes('No textual changes'), 'binary file explained')

  // inline mode
  await t.click('[data-mode="inline"]')
  check(d.querySelector('#f0 table.inline') !== null && d.querySelectorAll('#f0 table.inline tr:not(.hunk):not(.meta)').length === 5, 'inline view lists every line once')
  check(t.calls.some(([n, k, v]) => n === 'storage.set' && k === 'diffMode' && v === 'inline'), 'mode is remembered')
  const inlineAdd = d.querySelector('#f0 table.inline td.code.add')
  check(inlineAdd && inlineAdd.textContent === 'const price = 12', 'inline shows the added line')
  await t.click('[data-mode="split"]')
  check(d.querySelector('#f0 table.split') !== null, 'back to split')
}

// ---- opened on one file: others stay collapsed and unloaded ----
{
  const t = mount({ files })
  await t.open(stub('src/b.ts'))
  const { d } = t
  check(d.querySelector('#f1').classList.contains('collapsed') === false, 'the requested file is open')
  check(d.querySelector('#f0').classList.contains('collapsed') && d.querySelector('#f2').classList.contains('collapsed'), 'the other files are collapsed')
  const loaded = t.calls.filter(([n]) => n === 'scm.commitFileDiff').map(([, i]) => i.path)
  check(loaded.length === 1 && loaded[0] === 'src/b.ts', 'only the requested file is fetched up front: ' + loaded.join(','))
  check(t.calls.some(([n, id]) => n === 'scrollIntoView' && id === 'f1'), 'scrolls to the requested file')
  await t.click('#f0 .file-h')
  check(!d.querySelector('#f0').classList.contains('collapsed') && d.querySelector('#f0 table.diff') !== null, 'expanding a collapsed file loads its diff')
  await t.click('#f0 .file-h')
  check(d.querySelector('#f0').classList.contains('collapsed'), 'clicking again collapses it')
}

// ---- errors ----
{
  const t = mount({ files: [{ path: 'boom.ts', status: 'M', added: 1, removed: 0 }] })
  await t.open(stub(null))
  check(t.d.querySelector('#f0 .note.err').textContent === 'git exploded', 'a failing file diff shows its error, not a blank')
  await t.open('not json')
  check(t.d.querySelector('.note.err').textContent.includes('not a commit, pull request or conflict stub'), 'a bad stub is explained')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', hash: '--output=x', path: null }))
  check(t.d.querySelector('.note.err') !== null, 'a stub with an unsafe hash is refused')
}


// ---- a changed file in the working tree or the index (clicked in the Changes list) ----
{
  const diff = 'diff --git a/src/a.ts b/src/a.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/a.ts\n@@ -0,0 +1,2 @@\n+one\n+two\n'
  const t = mount({ extra: { 'scm.diff': (i) => ({ text: i.staged ? diff : diff.replace('+two\n', ''), truncated: false }) } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: true }))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'a.ts' && d.querySelector('.meta').textContent.includes('Staged changes') && d.querySelector('.meta').textContent.includes('src/a.ts'), 'the header names the file and says staged')
  check(t.calls.some(([n, i]) => n === 'scm.diff' && i.path === 'src/a.ts' && i.staged === true) && !t.calls.some(([n]) => n === 'scm.commitInfo' || n === 'scm.commitFiles'), 'it asks for that file\'s diff, staged, and nothing about commits')
  check(d.querySelector('#f0 .st').textContent === 'A' && d.querySelector('#f0 .stat-add').textContent === '+2', 'letter and counts are worked out from the diff itself')
  check(d.querySelector('#f0 table.split') !== null, 'the diff is drawn in the same split view')
  await t.click('[data-act="refresh"]')
  check(t.calls.filter(([n]) => n === 'scm.diff').length === 2, 'Refresh reads the file again')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: '--evil', staged: false }))
  check(t.d.querySelector('.note.err') !== null, 'a path that looks like an option is refused')
}

// ---- comparing a stash with HEAD or the working tree ----
{
  const A = 'c'.repeat(40), B = 'd'.repeat(40)
  const t = mount({ extra: {
    'scm.compareFiles': () => ({ files: [{ path: 'a.ts', status: 'M', added: 1, removed: 1 }] }),
    'scm.compareFileDiff': () => ({ text: diffText, truncated: false })
  } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'compare', from: A, to: B, fromLabel: 'HEAD', toLabel: 'stash@{0}' }))
  check(t.d.querySelector('.subject').textContent === 'HEAD compared with stash@{0}', 'the title names both sides: ' + t.d.querySelector('.subject')?.textContent)
  check(t.calls.some(([n, i]) => n === 'scm.compareFiles' && i.from === A && i.to === B) && t.calls.some(([n, i]) => n === 'scm.compareFileDiff' && i.path === 'a.ts' && i.from === A && i.to === B), 'files and diffs are read from the two commits')
  const w2 = mount({ extra: { 'scm.compareFiles': () => ({ files: [] }) } })
  await w2.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'compare', from: A, to: null, fromLabel: 'stash@{0}', toLabel: 'Working Tree' }))
  check(w2.calls.some(([n, i]) => n === 'scm.compareFiles' && i.from === A && !('to' in i)), 'no second commit means the working tree (the request leaves `to` out)')
  await w2.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'compare', from: '--output=x', to: null }))
  check(w2.d.querySelector('.note.err') !== null, 'a compare stub with a non-hash side is refused')
}

// ---- staging a hunk or chosen lines from the working-tree diff ----
{
  const text = diffText.replace('\\ No newline at end of file\n', '')
  const hunkList = [{ id: 'h1', header: '@@ -10,5 +10,6 @@ function f()', lines: [] }]
  const applied = []
  const t = mount({ extra: {
    'scm.diff': () => ({ text, truncated: false }),
    'scm.hunks': () => ({ hunks: hunkList }),
    'scm.hunkApply': (i) => { applied.push(i); return {} }
  } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: false }))
  const { d, w } = t
  // One block here (lines 1-3 of the hunk are a single run of changes): ➜ Revert and + Stage sit in the middle gutter.
  const buttons = [...d.querySelectorAll('td.mid button')].map((x) => x.title)
  check(buttons.join('|') === 'Revert Block|Stage Block', 'the gutter holds Revert and Stage for the block: ' + buttons)
  check(d.querySelectorAll('td.mid .blk').length === 1 && d.querySelector('tr.hunk .blk') === null, 'one button group per change block, none on the hunk header')
  await t.click('[data-bact="stage"]')
  check(applied.length === 1 && applied[0].action === 'stage' && applied[0].path === 'src/a.ts' && applied[0].staged === false && applied[0].edits[0].id === 'h1' && JSON.stringify(applied[0].edits[0].lines) === '[1,2,3]', 'Stage Block stages every line of the block: ' + JSON.stringify(applied[0]))
  check(t.calls.filter(([n]) => n === 'scm.diff').length === 2, 'the diff is read again afterwards')
  await t.click('[data-bact="discard"]')
  check(applied.length === 1 && d.querySelector('[data-bact="discard"]').classList.contains('sure'), 'Revert Block asks for a second click')
  await t.click('[data-bact="discard"]')
  check(applied.length === 2 && applied[1].action === 'discard', 'the second click reverts')

  // Select one added line by its number, then right-click.
  const rows = [...d.querySelectorAll('table.diff tr[data-l]')]
  check(rows.map((r) => r.dataset.l).join('|') === '1,2|3', 'only changed rows carry line indexes (the pair, then the extra add): ' + rows.map((r) => r.dataset.l))
  await t.click('table.diff tr[data-l="3"] td.no')
  const menuAt = async () => { d.querySelector('table.diff tr[data-l="3"] td.code').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })); await tick() }
  await menuAt()
  const labels = [...d.querySelectorAll('#cmenu button')].map((b) => b.textContent)
  check(labels.join('|') === 'Stage Selected Lines|Revert Selected Lines|Copy|Select All', 'right-click menu: ' + labels)
  d.querySelector('[data-cm="stage"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick()
  const last = applied[applied.length - 1]
  check(last.action === 'stage' && JSON.stringify(last.edits) === '[{"id":"h1","lines":[3]}]' && d.getElementById('cmenu') === null, 'Stage Selected Lines sends just that line: ' + JSON.stringify(last))
  // A selection that spans the pair and the extra line sends all three indexes, sorted.
  const r = d.createRange(); r.setStartBefore(d.querySelector('tr[data-l="1,2"]')); r.setEndAfter(d.querySelector('tr[data-l="3"]'))
  w.getSelection().removeAllRanges(); w.getSelection().addRange(r)
  await menuAt()
  d.querySelector('[data-cm="discard"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick()
  check(d.getElementById('cmenu') !== null, 'reverting selected lines asks again before acting')
  d.querySelector('[data-cm="discard"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick()
  const rev = applied[applied.length - 1]
  check(rev.action === 'discard' && JSON.stringify(rev.edits[0].lines) === '[1,2,3]', 'a multi-row selection sends every changed line: ' + JSON.stringify(rev))

  // Two runs of changes split by a context line are two blocks, each with its own buttons and its own lines.
  const two = 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,5 +1,5 @@\n-a\n+A\n mid\n-b\n+B\n tail\n'
  const tb = mount({ extra: { 'scm.diff': () => ({ text: two, truncated: false }), 'scm.hunks': () => ({ hunks: [{ id: 'h9', header: '@@ -1,5 +1,5 @@', lines: [] }] }), 'scm.hunkApply': (i) => { applied.push(i); return {} } } })
  await tb.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'f', staged: false }))
  const groups = [...tb.d.querySelectorAll('.blk')]
  check(groups.length === 2, 'two blocks, two button groups: ' + groups.length)
  await tb.click('[data-bact="stage"]', 1)
  check(JSON.stringify(applied[applied.length - 1].edits) === '[{"id":"h9","lines":[3,4]}]', 'the second block stages only its own lines: ' + JSON.stringify(applied[applied.length - 1].edits))
  await tb.click('[data-mode="inline"]')
  check(tb.d.querySelectorAll('table.inline td.mid .blk').length === 2, 'inline view keeps the block buttons')

  // A failed apply is reported and the diff is read again.
  const failing = mount({ extra: { 'scm.diff': () => ({ text, truncated: false }), 'scm.hunks': () => ({ hunks: hunkList }), 'scm.hunkApply': () => { throw new Error('This change was edited since it was shown.') } } })
  await failing.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: false }))
  await failing.click('[data-bact="stage"]')
  check(failing.d.querySelector('.toast.bad')?.textContent.includes('edited since') && failing.calls.filter(([n]) => n === 'scm.diff').length === 2, 'a refused apply says why and refreshes')

  // Staged view: only Unstage; untracked file (no hunks) gets no controls.
  const st = mount({ extra: { 'scm.diff': () => ({ text, truncated: false }), 'scm.hunks': () => ({ hunks: hunkList }), 'scm.hunkApply': (i) => { applied.push(i); return {} } } })
  await st.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: true }))
  check([...st.d.querySelectorAll('td.mid button')].map((b) => b.title).join('|') === 'Unstage Block', 'the staged view offers Unstage only')
  await st.click('[data-bact="unstage"]')
  check(applied[applied.length - 1].action === 'unstage' && applied[applied.length - 1].staged === true, 'Unstage Block unstages')
  const none = mount({ extra: { 'scm.diff': () => ({ text, truncated: false }), 'scm.hunks': () => ({ hunks: [] }) } })
  await none.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'new.txt', staged: false }))
  check(none.d.querySelector('.blk') === null && none.d.querySelector('table.pick') === null, 'a file without hunks (untracked) has no staging controls')
}

// ---- the branch's changes over a base (opened from the create view) ----
{
  const t = mount({ extra: {
    'scm.rangeFiles': () => ({ files: [{ path: 'src/a.ts', status: 'M', added: 1, removed: 1 }, { path: 'b.ts', status: 'A', added: 3, removed: 0 }] }),
    'scm.rangeFileDiff': (i) => ({ text: diffText, truncated: false })
  } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'range', base: 'develop', path: 'b.ts' }))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'Changes compared with develop', 'the header names the base')
  check(d.querySelectorAll('.file').length === 2 && d.querySelector('#f1').classList.contains('collapsed') === false && d.querySelector('#f0').classList.contains('collapsed'), 'opened on one file: just that one is expanded')
  check(t.calls.some(([n, i]) => n === 'scm.rangeFileDiff' && i.base === 'develop' && i.path === 'b.ts') && !t.calls.some(([n]) => n === 'scm.commitInfo' || n === 'scm.commitFileDiff'), 'it asks for the range, not a commit')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'range', base: '--evil' }))
  check(t.d.querySelector('.note.err') !== null, 'an unsafe base is refused')
}

// ---- a pull request ----
{
  const PR_DIFF = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -3,2 +3,2 @@\n keep\n-const n = 1\n+const n = 2\n'
  const makeDetail = (over = {}) => ({
    pr: { number: 7, title: 'Fix <b>login</b>', url: 'u', state: 'OPEN', draft: true, author: 'ada', head: 'feat/login', base: 'main', updatedAt: '2026-01-02T03:04:05Z', checks: 'failure', review: 'CHANGES_REQUESTED', ...over },
    body: '## Summary\n\nFixes the **login**.\n\n- one\n- [x] two\n\n<!-- template hint -->\n<img src=x onerror="window.pwned=1"> [bad](javascript:alert(1)) [ok](https://github.com/acme) `a<b>`',
    createdAt: '2026-01-01T00:00:00Z', mergeable: 'unknown', additions: 5, deletions: 3,
    files: [{ path: 'src/a.ts', additions: 1, deletions: 1, status: 'M' }, { path: 'img.png', additions: 0, deletions: 0, status: 'A' }, { path: 'gone.ts', additions: 0, deletions: 2, status: 'D' }],
    commits: [{ oid: 'abcdef1234', short: 'abcdef1', subject: 'first change', author: 'ada', date: '2026-01-01T01:00:00Z' }],
    reviews: [
      { author: 'bob', state: 'APPROVED', body: '', at: '2026-01-01T10:00:00Z' },
      { author: 'cy', state: 'CHANGES_REQUESTED', body: 'Please add a test.', at: '2026-01-01T11:00:00Z' },
      { author: 'bob', state: 'COMMENTED', body: 'Nice.', at: '2026-01-01T12:00:00Z' }
    ],
    comments: [],
    checks: [{ name: 'build', state: 'success', url: '' }, { name: 'lint', state: 'failure', url: '' }, { name: 'e2e', state: 'pending', url: '' }],
    labels: ['bug'], reviewers: ['dee']
  })
  const makeTl = (over = {}) => ({
    viewer: 'zed', permission: 'WRITE', canWrite: true, headGone: false, methods: ['merge', 'squash'], deleteBranchOnMerge: false, author: 'ada', createdAt: '2026-01-01T00:00:00Z',
    assignees: ['ada'], milestone: 'v2', reactions: [{ content: 'THUMBS_UP', count: 2 }], truncated: false,
    events: [
      { kind: 'commit', author: 'ada', at: '2026-01-01T01:00:00Z', oid: 'abcdef1234', short: 'abcdef1', subject: 'first change' },
      { kind: 'event', author: 'ada', at: '2026-01-01T02:00:00Z', text: 'marked this pull request as draft' },
      { kind: 'comment', author: 'cy', at: '2026-01-01T03:00:00Z', body: 'Looks **good** to me', reactions: [{ content: 'ROCKET', count: 1 }] },
      { kind: 'review', author: 'bob', at: '2026-01-01T04:00:00Z', state: 'APPROVED', body: '', comments: [{ path: 'src/a.ts', body: 'nit', line: 4 }] },
      { kind: 'event', author: 'zed', at: '2026-01-01T05:00:00Z', text: 'merged commit 02c121d into main' }
    ], ...over
  })
  const ok = () => ({ ok: true })
  const mountPr = (detailOver, tlOver, extra = {}) => {
    const state = { detail: makeDetail(detailOver), tl: makeTl(tlOver), detailCalls: 0 }
    const t = mount({
      extra: {
        'scm.prDetail': () => { state.detailCalls++; return state.detail },
        'scm.prTimeline': () => state.tl,
        'scm.prDiff': () => ({ files: { 'src/a.ts': PR_DIFF }, truncated: false }),
        'scm.prBrowser': () => ({ url: 'https://github.com/acme/app/pull/7' }),
        'scm.prMeta': () => ({ labels: [{ name: 'bug', color: 'd73a4a' }, { name: 'feat', color: '0e8a16' }], users: ['ada', 'bob', 'dee'], milestones: ['v2', 'v3'] }),
        'scm.prRevert': () => ({ number: 99, url: 'https://github.com/acme/app/pull/99' }), 'scm.prDeleteBranch': () => ({ branch: 'feat/login' }), 'scm.copy': () => ({ copied: true }), 'scm.prComment': ok, 'scm.prReview': ok, 'scm.prMerge': ok, 'scm.prSetState': ok, 'scm.prCheckout': () => ({}), 'scm.prEdit': ok, 'scm.openLink': () => ({ opened: true }),
        ...extra
      }
    })
    return Object.assign(t, { s: state })
  }
  const type = async (t, sel, value) => { const el = t.d.querySelector(sel); el.value = value; el.dispatchEvent(new t.w.Event('input', { bubbles: true })); await tick() }
  const called = (t, name) => t.calls.filter(([n]) => n === name)

  const t = mountPr()
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'Fix <b>login</b>' && d.querySelector('.subject b') === null, 'the title is shown, escaped')
  check(d.querySelector('.stat').textContent === 'Draft' && d.querySelector('.stat.draft svg'), 'a draft pull request says Draft, with its icon')
  const line = [...d.querySelectorAll('.stline .meta-line > span')].map((x) => x.textContent).join(' ').replace(/\s+/g, ' ')
  check(/^#7 · \w*ada opened .+ · 1 comment$/.test(line), 'Orca\'s header line: "#7 · author opened … · N comments": ' + line)
  check(d.querySelector('.titlerow [data-act="copyLink"]') !== null, 'a copy button sits beside the title')
  await t.click('.titlerow [data-act="copyLink"]')
  check(called(t, 'scm.copy')[0]?.[1].text === 'u' && d.querySelector('.toast')?.textContent === 'Link copied' && d.querySelector('.notice') === null, 'it copies the pull request link and says so in a floating notification, not in the page')
  check(d.querySelector('.branches').textContent === 'main ← feat/login', 'base ← head shown: ' + d.querySelector('.branches').textContent)
  const props = d.querySelector('.props').textContent
  check(props.includes('bob') && props.includes('cy') && props.includes('dee') && props.includes('waiting'), 'reviewers: verdicts and who is awaited: ' + props)
  check(props.includes('bug') && props.includes('v2') && props.includes('ada') && props.includes('1 passed, 1 failed (lint), 1 running'), 'labels, milestone, assignees and checks shown')
  check([...d.querySelectorAll('.tabs button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join('|') === 'Conversation 2|Commits 1|Files changed 3', 'three tabs with counts: ' + d.querySelector('.tabs').textContent)
  check(d.querySelectorAll('.file').length === 0 && called(t, 'scm.prDiff').length === 0, 'file changes are not loaded until the Files tab is opened')

  // Markdown is rendered, and nothing in it can run.
  const desc = d.querySelector('.card .md')
  check(desc.querySelector('h2')?.textContent === 'Summary' && desc.querySelector('strong')?.textContent === 'login' && desc.querySelectorAll('li').length === 2, 'the description is rendered as Markdown')
  check(!desc.textContent.includes('template hint'), 'HTML comments from templates are dropped')
  check(d.querySelector('.md img') === null && t.w.pwned === undefined && !d.querySelector('[onerror]'), 'raw HTML in a description is shown as text, never run')
  const links = [...desc.querySelectorAll('a.md-link')]
  check(links.length === 1 && links[0].dataset.href === 'https://github.com/acme' && links[0].getAttribute('href') === '#', 'only https links become links, and none navigates the frame')
  check(desc.querySelector('code')?.textContent === 'a<b>', 'inline code is shown literally')
  check(d.querySelector('.reacts').textContent.includes('👍 2'), 'reactions show')
  await t.click('a.md-link')
  check(called(t, 'scm.openLink')[0]?.[1].url === 'https://github.com/acme', 'a link opens through the worker')

  // Timeline entries, like GitHub's.
  const tlText = d.querySelector('.timeline').textContent
  check(d.querySelectorAll('.timeline .row.commit').length === 1 && tlText.includes('first change') && tlText.includes('abcdef1'), 'commits appear in the timeline with subject and hash')
  await t.click('.timeline .row.commit')
  check(called(t, 'scm.commitDiffOpen').some(([, i]) => i.hash === 'abcdef1234'), 'clicking a commit in the conversation opens its full diff')
  check(tlText.includes('ada marked this pull request as draft') && tlText.includes('zed merged commit 02c121d into main'), 'events read as sentences')
  check(tlText.includes('Looks good to me') && d.querySelector('.timeline .card .md strong')?.textContent === 'good', 'comments render Markdown')
  check(tlText.includes('approved these changes') && tlText.includes('src/a.ts:4') && tlText.includes('nit'), 'reviews show their verdict and line comments')
  check(d.querySelector('.card-h .av.ini') !== null, 'people without a photo get a colored initial')

  // Commits tab.
  await t.click('[data-tab="commits"]')
  check(d.querySelectorAll('.row.commit').length === 1 && d.querySelector('.row.commit').textContent.includes('abcdef1'), 'the Commits tab lists the commits')
  await t.click('.row.commit')
  check(called(t, 'scm.commitDiffOpen').some(([, i]) => i.hash === 'abcdef1234'), 'clicking a commit in the Commits tab opens its full diff')

  // Files tab: loads on demand, split from one whole-PR diff.
  await t.click('[data-tab="files"]')
  await tick(); await tick()
  check(d.querySelectorAll('.file').length === 3 && d.querySelector('.sum').textContent.replace(/\s+/g, ' ').includes('3 files changed +1 −3'), 'files and totals come from the pull request')
  check(d.querySelector('#f0 table.split') !== null && d.querySelector('#f0 .stat-add') !== null, 'the file diff is shown, split from the whole-PR diff')
  check(d.querySelector('#f0').classList.contains('collapsed') === false && d.querySelector('#f1').classList.contains('collapsed') && d.querySelector('#f2').classList.contains('collapsed'), 'only the first file is expanded')
  check(d.querySelector('#expandAll') !== null && !d.querySelector('#expandAll').checked, 'Expand all is offered, unchecked')
  await t.click('#f1 .file-h')
  check(d.querySelector('#f1 .note').textContent.includes('No textual changes'), 'a file opened by hand shows its diff (or why it has none)')
  await t.click('#f1 .file-h')
  const all = d.querySelector('#expandAll'); all.checked = true; all.dispatchEvent(new t.w.Event('change', { bubbles: true })); await tick(); await tick()
  check([...d.querySelectorAll('.file')].every((f) => !f.classList.contains('collapsed')) && d.querySelector('#f2 .st').textContent === 'D' && d.querySelector('#expandAll').checked, 'Expand all opens every file, a deleted one marked D')
  const none = d.querySelector('#expandAll'); none.checked = false; none.dispatchEvent(new t.w.Event('change', { bubbles: true })); await tick()
  check([...d.querySelectorAll('.file')].every((f) => f.classList.contains('collapsed')), 'unchecking collapses them all')
  await t.click('#f0 .file-h')
  check(called(t, 'scm.prDiff').length === 1, 'the whole-PR diff is fetched once, not per file')
  await t.click('[data-mode="inline"]')
  check(d.querySelector('#f0 table.inline') !== null, 'inline mode works for pull requests too')
  check(t.calls.every(([n, i]) => n.startsWith('scm.pr') ? i.number === 7 && i.workspaceId === 'w1' : true) && !t.calls.some(([n]) => n === 'scm.commitInfo'), 'requests name the pull request, not a commit')

  await t.click('[data-act="browser"]')
  check(called(t, 'scm.prBrowser').length === 1, '"Open on GitHub" asks the worker to open the page')
  await t.click('[data-act="refresh"]')
  check(t.s.detailCalls === 2 && d.querySelectorAll('.file').length === 3, 'Refresh reloads the pull request and keeps the tab')

  // Comment, with the draft kept across a refresh.
  await t.click('[data-tab="conv"]')
  check(d.querySelector('#commentBtn').disabled, 'Comment is disabled while empty')
  await type(t, '[data-draft="comment"]', 'Thanks **all**')
  check(!d.querySelector('#commentBtn').disabled, 'typing enables Comment')
  await t.click('[data-act="refresh"]')
  check(d.querySelector('[data-draft="comment"]').value === 'Thanks **all**', 'a half-written comment survives a refresh')
  await t.click('#commentBtn')
  check(JSON.stringify(called(t, 'scm.prComment')[0]?.[1]) === JSON.stringify({ workspaceId: 'w1', number: 7, body: 'Thanks **all**' }), 'Comment sends the text')
  check(d.querySelector('[data-draft="comment"]').value === '' && [...d.querySelectorAll('.toast')].at(-1)?.textContent === 'Comment added.' && d.querySelector('.notice') === null, 'the box clears and the result is announced in a toast')

  // Review.
  await t.click('[data-act="reviewToggle"]')
  await type(t, '[data-draft="review"]', 'Needs work')
  const radio = d.querySelector('input[value="request-changes"]')
  radio.checked = true; radio.dispatchEvent(new t.w.Event('change', { bubbles: true }))
  await t.click('[data-act="review"]')
  check(JSON.stringify(called(t, 'scm.prReview')[0]?.[1]) === JSON.stringify({ workspaceId: 'w1', number: 7, event: 'request-changes', body: 'Needs work' }), 'the review is sent with its verdict')

  // Draft: Ready for review; metadata pickers; title.
  await t.click('[data-act="ready"]')
  check(called(t, 'scm.prSetState')[0]?.[1].action === 'ready', 'Ready for review')
  await t.click('[data-pick="labels"]')
  check(called(t, 'scm.prMeta').length === 1 && d.querySelectorAll('.opt').length === 2 && d.querySelector('.opt .tick').textContent === '✓', 'the label picker lists labels, ticking those applied')
  await t.click('[data-opt="feat"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[0]?.[1].addLabels) === '["feat"]', 'choosing a label adds it')
  await t.click('[data-opt="bug"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[1]?.[1].removeLabels) === '["bug"]', 'choosing an applied label removes it')
  await t.click('[data-pickclose]')
  await t.click('[data-pick="assignees"]'); await t.click('[data-opt="bob"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[2]?.[1].addAssignees) === '["bob"]', 'assignees can be added')
  await t.click('[data-pickclose]')
  await t.click('[data-pick="reviewers"]')
  check(![...d.querySelectorAll('.opt')].some((o) => o.dataset.opt === 'ada'), 'the author cannot be asked to review their own pull request')
  await t.click('[data-opt="dee"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[3]?.[1].removeReviewers) === '["dee"]', 'a requested reviewer can be removed')
  await t.click('[data-pickclose]')
  await t.click('[data-pick="milestone"]'); await t.click('[data-opt="v3"]')
  check(called(t, 'scm.prEdit')[4]?.[1].milestone === 'v3', 'milestone can be set')
  await t.click('[data-pickclose]')
  await t.click('[data-act="editTitle"]')
  d.querySelector('#titleInput').value = 'New title'
  await t.click('[data-act="saveTitle"]')
  check(called(t, 'scm.prEdit')[5]?.[1].title === 'New title', 'the title can be edited')
  await t.click('[data-act="editBody"]')
  await type(t, '[data-draft="body"]', 'Rewritten')
  await t.click('[data-act="saveBody"]')
  check(called(t, 'scm.prEdit')[6]?.[1].body === 'Rewritten', 'the description can be edited')

  // Merge: needs a second click, honours the chosen method.
  const m = mountPr({ draft: false, mergeable: 'yes', checks: 'success', review: 'APPROVED' }, { author: 'ada', viewer: 'zed' })
  await m.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  const sel = m.d.querySelector('#mergeMethod')
  sel.value = 'squash'; sel.dispatchEvent(new m.w.Event('change', { bubbles: true }))
  await m.click('[data-act="mergeAsk"]')
  check(called(m, 'scm.prMerge').length === 0 && m.d.querySelector('[data-act="merge"]') !== null, 'merging asks for a second click first')
  await m.click('[data-act="mergeCancel"]')
  await m.click('[data-act="mergeAsk"]')
  await m.click('[data-act="merge"]')
  check(JSON.stringify(called(m, 'scm.prMerge')[0]?.[1]) === JSON.stringify({ workspaceId: 'w1', number: 7, method: 'squash', deleteBranch: false, auto: false, admin: false }), 'merge sends the chosen method')
  await m.click('[data-act="draft"]')
  check(called(m, 'scm.prSetState').at(-1)?.[1].action === 'draft', 'Convert to draft')
  await m.click('[data-act="close"]')
  check(called(m, 'scm.prSetState').at(-1)?.[1].action === 'close', 'Close pull request')

  // The merge box follows what GitHub says about mergeability, in every state.
  const stateBox = async (over, tlOver, mergeState, extra = {}) => {
    const x = mountPr(over, tlOver)
    x.s.detail.mergeState = mergeState; Object.assign(x.s.detail, extra)
    await x.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
    return x
  }
  const clean = await stateBox({ draft: false, checks: 'success' }, { permission: 'WRITE' }, 'CLEAN', { checks: [], mergeable: 'yes' })
  check(clean.d.querySelector('[data-act="mergeAsk"][data-mode="merge"]')?.textContent === 'Merge Pull Request' && clean.d.querySelector('.using') && clean.d.querySelector('#mergeMethod'), 'an open pull request has a Merge Pull Request button, "using method" and a method list')
  check(clean.d.querySelector('[data-act="checkout"]') !== null, 'an open pull request can be checked out')
  const behind = await stateBox({ draft: false }, {}, 'BEHIND', { mergeable: 'yes' })
  await behind.click('[data-act="updateBranch"]')
  check(called(behind, 'scm.prSetState')[0]?.[1].action === 'update' && behind.d.querySelector('[data-act="mergeAsk"]') !== null, 'a branch behind its base offers Update branch, and still merging')
  const blocked = await stateBox({ draft: false }, { permission: 'WRITE' }, 'BLOCKED', { mergeable: 'yes' })
  check(blocked.d.querySelector('[data-act="mergeAsk"][data-mode="merge"]') === null && blocked.d.querySelector('[data-act="mergeAsk"][data-mode="auto"]') !== null && blocked.d.querySelector('[data-mode="admin"]') === null, 'a blocked pull request offers auto-merge, and no admin override without admin rights')
  await blocked.click('[data-mode="auto"]'); await blocked.click('[data-act="merge"][data-mode="auto"]')
  check(called(blocked, 'scm.prMerge')[0]?.[1].auto === true && called(blocked, 'scm.prMerge')[0]?.[1].admin === false, 'auto-merge is requested after confirmation')
  const admin = await stateBox({ draft: false }, { permission: 'ADMIN' }, 'BLOCKED', { mergeable: 'yes' })
  await admin.click('[data-mode="admin"]'); await admin.click('[data-act="merge"][data-mode="admin"]')
  check(called(admin, 'scm.prMerge')[0]?.[1].admin === true, 'an admin can merge past requirements, after confirming')
  const auto = await stateBox({ draft: false }, {}, 'BLOCKED', { mergeable: 'yes', autoMerge: true })
  await auto.click('[data-act="autoOff"]')
  check(called(auto, 'scm.prSetState')[0]?.[1].action === 'autoOff' && auto.d.querySelector('[data-mode="auto"]') === null, 'with auto-merge on, it can be turned off')
  const unstable = await stateBox({ draft: false }, {}, 'UNSTABLE', { mergeable: 'yes' })
  check(unstable.d.querySelector('[data-act="mergeAsk"][data-mode="merge"]') !== null && unstable.d.querySelector('.mb-line.bad'), 'failing checks warn but do not hide Merge')
  const dirty = await stateBox({ draft: false }, {}, 'DIRTY', { mergeable: 'conflicts' })
  check(dirty.d.querySelector('[data-act="mergeAsk"]') === null && dirty.d.body.textContent.includes('conflicts that must be resolved'), 'conflicts hide Merge and say why')
  const draftBox = await stateBox({ draft: true }, {}, 'DRAFT')
  check(draftBox.d.querySelector('[data-act="ready"]') !== null && draftBox.d.querySelector('[data-act="mergeAsk"]') === null && draftBox.d.querySelector('[data-act="close"]') !== null, 'a draft offers Ready for review and Close, not Merge')
  await clean.click('[data-act="checkout"]')
  check(called(clean, 'scm.prCheckout').length === 1, 'Checkout asks the worker')

  // Someone's own pull request can only be commented on; read-only users cannot merge or edit.
  const own = mountPr({ draft: false }, { author: 'zed', viewer: 'zed' })
  await own.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  await own.click('[data-act="reviewToggle"]')
  check([...own.d.querySelectorAll('input[name="rev"]')].map((r) => r.value).join() === 'comment', 'you cannot approve your own pull request')
  const ro = mountPr({ draft: false, mergeable: 'yes' }, { canWrite: false, permission: 'READ', viewer: 'zed', author: 'ada' })
  await ro.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(ro.d.querySelector('[data-act="mergeAsk"]') === null && ro.d.querySelector('[data-pick]') === null && ro.d.querySelector('[data-act="close"]') === null, 'without write access there is no merge, picker or close')

  // Closed and merged states.
  const closed = mountPr({ state: 'CLOSED', draft: false })
  await closed.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  await closed.click('[data-act="reopen"]')
  check(called(closed, 'scm.prSetState')[0]?.[1].action === 'reopen', 'a closed pull request can be reopened')
  const merged = mountPr({ state: 'MERGED', draft: false })
  await merged.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(merged.d.querySelector('.stat').textContent === 'Merged' && merged.d.querySelector('.stat.merged') && merged.d.querySelector('[data-act="reopen"]') === null && merged.d.body.textContent.includes('Pull request successfully merged.'), 'a merged pull request says so and cannot be reopened')
  check(!/#(a371f7|8957e5|238636)/i.test(merged.d.documentElement.innerHTML) && merged.d.querySelector('.mergebox.merged') === null, 'no purple or green is used for merged')
  check(merged.d.querySelector('.row.ev .ic svg') !== null && !merged.d.body.textContent.includes('⑂') && merged.d.querySelector('.row.commit .ic svg') !== null, 'rows use drawn icons, not text glyphs')
  // Revert is on the merge row and takes a second click; Delete Branch is only for merged pull requests and also takes two.
  check(merged.d.querySelector('.row.ev [data-act="revertAsk"]') !== null, 'Revert sits on the merge row')
  await merged.click('[data-act="revertAsk"]')
  check(called(merged, 'scm.prRevert').length === 0, 'Revert asks first')
  await merged.click('[data-act="revert"]')
  check(called(merged, 'scm.prRevert').length === 1 && called(merged, 'scm.prOpen')[0]?.[1].number === 99, 'a revert opens the new pull request')
  await merged.click('[data-act="deleteAsk"]')
  check(called(merged, 'scm.prDeleteBranch').length === 0, 'Delete Branch asks first')
  await merged.click('[data-act="deleteBranch"]')
  check(called(merged, 'scm.prDeleteBranch').length === 1, 'Delete Branch deletes after confirmation')
  check(merged.d.querySelector('[data-act="deleteAsk"]') === null && merged.d.body.textContent.includes('branch has been deleted'), 'and the button goes away')
  check(t.d.querySelector('[data-act="deleteAsk"]') === null && closed.d.querySelector('[data-act="deleteAsk"]') === null && closed.d.querySelector('[data-act="revertAsk"]') === null, 'neither Delete Branch nor Revert shows on open or merely closed pull requests')
  const gone = mountPr({ state: 'MERGED', draft: false }, { headGone: true })
  await gone.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(gone.d.querySelector('[data-act="deleteAsk"]') === null, 'no Delete Branch when the branch is already gone (or is a fork\'s)')

  check(merged.d.querySelector('[data-act="checkout"]') === null && closed.d.querySelector('[data-act="checkout"]') === null, 'merged and closed pull requests are not checked out from here')

  // A failing action is reported, not swallowed; a failing conversation does not hide the files.
  const bad = mountPr({}, {}, { 'scm.prComment': () => { throw new Error('GitHub said no') } })
  await bad.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  await type(bad, '[data-draft="comment"]', 'x')
  await bad.click('#commentBtn')
  check(bad.d.querySelector('.notice.err')?.textContent === 'GitHub said no' && bad.d.querySelector('[data-draft="comment"]').value === 'x', 'an error is shown and the text is kept')
  const noTl = mountPr({}, {}, { 'scm.prTimeline': () => { throw new Error('missing scope') } })
  await noTl.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(noTl.d.querySelector('.note.err').textContent.includes('missing scope') && noTl.d.querySelector('.subject') !== null, 'a conversation that fails to load is explained, the rest still works')

  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 0 }))
  check(t.d.querySelector('.note.err') !== null, 'a pull request stub with a bad number is refused')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: '7; rm' }))
  check(t.d.querySelector('.note.err') !== null, 'and so is a non-numeric one')
}

// ---- conflict editor: VS Code's inline CodeLens view and its merge editor ----
{
  const lines = ['top', '<<<<<<< HEAD', 'const price = 10', '=======', 'const price = 12', '>>>>>>> feature/payments', 'bottom']
  const block = { start: 1, end: 5, splitter: 3, ancestor: null, currentLabel: 'HEAD', incomingLabel: 'feature/payments', current: ['const price = 10'], base: [], incoming: ['const price = 12'] }
  let file = { path: 'src/price.ts', conflict: 'UU', hash: 'h1', lines, blocks: [block] }
  let restoreFails = false, saves = 0, slowRead = null
  const t = mount({ extra: {
    'scm.conflictRead': () => { if (!slowRead) return file; const old = slowRead; slowRead = null; return new Promise((r) => setTimeout(() => r(old), 400)) },
    'scm.conflictApply': (i) => { const was = file; file = { ...file, hash: 'h2', lines: ['top', i.side === 'incoming' ? 'const price = 12' : 'const price = 10', 'bottom'], blocks: [] }; return { ...file, undo: 'TEXT@' + was.hash } },
    'scm.conflictRestore': (i) => {
      if (restoreFails) { restoreFails = false; throw Object.assign(new Error('price.ts changed since it was shown. It has been reloaded; try again.'), { code: 'conflict' }) }
      const was = file; file = { ...file, hash: 'h' + (++saves + 10), lines: i.text.replace(/\r?\n$/, '').split(/\r?\n/), blocks: [] }; return { ...file, undo: 'TEXT@' + was.hash }
    },
    'scm.conflictWrite': () => { file = { ...file, conflict: null, hash: 'h3', lines: ['top', 'const price = 12', 'bottom'], blocks: [] }; return { ...file, undo: 'TEXT@h1' } },
    'scm.conflictSides': () => ({ current: { hash: 'f8e6d75aaaa', ref: 'refs/heads/main', last: 'c0ffee1aaaa' }, incoming: { hash: '42eb325bbbb', ref: 'refs/heads/feature/payments', last: 'beef123bbbb' } }),
    'scm.commitDiffOpen': () => ({ opened: true }),
    'scm.stage': () => ({}), 'scm.open': () => ({ opened: true })
  } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  const lens = [...t.d.querySelectorAll('.lens button')].map((b) => b.textContent)
  check(lens.join('|') === 'Accept Current Change|Accept Incoming Change|Accept Both Changes|Compare Changes', 'CodeLens row in VS Code\'s order: ' + lens.join('|'))
  const ta = () => t.d.querySelector('textarea[data-ced]')
  check(ta() && ta().value === lines.join('\n'), 'the inline view is the file itself, in an editable text box')
  const tags = [...t.d.querySelectorAll('.ced-lens .tag')].map((el) => el.textContent)
  check(tags.join('|') === '(Current Change)|(Incoming Change)', 'marker lines tagged as VS Code tags them: ' + tags.join('|'))
  check(t.d.querySelector('.band.cur-h') && t.d.querySelector('.band.cur') && t.d.querySelector('.band.inc') && t.d.querySelector('.cx-kind').textContent === 'Conflict: Both Modified', 'current and incoming blocks are coloured; the kind is named')
  check(t.d.querySelector('.ced-gut').textContent === '1\n2\n3\n4\n5\n6\n7', 'line numbers down the side')
  check(t.d.querySelector('.cx-bar .count').textContent === 'Conflict 1 of 1' && t.d.querySelector('[data-cx="prev"]') && t.d.querySelector('[data-cx="next"]'), 'Previous / Next Conflict with a count')
  const bar = [...t.d.querySelector('.cx-bar').children].map((el) => el.dataset.cx || el.className)
    .concat([...t.d.querySelector('.cx-bar .end').children].map((el) => el.dataset.cx || el.className))
  check(bar.join(',') === 'name,dir,cx-kind,end,merge,sep-v,rev,rev,sep-v,count,prev,next', 'bar: only Resolve in Merge Editor, then revisions, then the count and arrows at the end: ' + bar.join(','))
  check(!t.d.querySelector('.cx-bar [data-cx="acceptAll"], .cx-bar [data-cx="openFile"], .cx-bar [data-cx="stage"]'), 'Accept All, Open File and Mark as Resolved are not in the bar')
  await t.click('[data-cx="rev"]', 0)
  await t.click('[data-cx="rev"]', 1)
  check(t.calls.some(([n, i]) => n === 'scm.commitDiffOpen' && i.hash === 'c0ffee1aaaa' && i.path === 'src/price.ts') && t.calls.some(([n, i]) => n === 'scm.commitDiffOpen' && i.hash === 'beef123bbbb'), 'Open Changes with Previous / Next Revision open the last commit on each side')
  await t.click('[data-cx="compare"]')
  check(t.d.querySelector('.cx-peek .cx-cmp') && t.d.querySelector('[data-cx="compare"]').textContent === 'Hide Comparison', 'Compare Changes opens over the editor and its link turns into Hide Comparison')
  check(t.d.querySelector('.cx-cmp') && t.d.querySelector('.cx-cmp').textContent.includes('Current Changes ↔ Incoming Changes') && t.d.querySelector('.cx-cmp td.del') && t.d.querySelector('.cx-cmp td.add'), 'Compare Changes shows the two sides side by side')
  const firstRow = t.d.querySelector('.cx-cmp tr:not(.colh)')
  check(firstRow.querySelector('td.del') && firstRow.querySelector('td.add'), 'a changed line sits beside its replacement, on one row')

  // Merge editor: Incoming | Current with a checkbox per conflict, Result below, Complete Merge.
  await t.click('[data-cx="merge"]')
  const heads = [...t.d.querySelectorAll('.mx .ph b')].map((b) => b.textContent)
  check(heads.join('|') === 'Incoming|Current|Result', 'merge editor panes: ' + heads.join('|'))
  check(t.d.querySelector('[data-cx="nextUnhandled"]').textContent === '1 Conflict Remaining' && t.d.querySelector('tr.unres'), 'an unhandled conflict is counted and marked in the Result')
  check(!t.d.querySelector('[data-cx="complete"]'), 'Complete Merge stays hidden while a conflict remains')
  const phs = [...t.d.querySelectorAll('.mx .ph')].map((h) => h.textContent)
  check(phs[0].includes('42eb325') && phs[0].includes('refs/heads/feature/payments') && phs[1].includes('f8e6d75') && phs[1].includes('refs/heads/main'), 'pane headers show each side\'s commit and ref')
  check(t.d.querySelector('[data-cx="pickAll"][data-side="incoming"]').title === 'Accept All Incoming' && t.d.querySelector('[data-cx="pickAll"][data-side="current"]').title === 'Accept All Current', 'double-tick Accept All on both panes')
  await t.click('[data-cx="pickAll"][data-side="current"]')
  check(t.d.querySelector('.pane.result tr.res-cur') && t.d.querySelector('[data-cx="complete"]'), 'Accept All Current fills the Result; Complete Merge appears at 0 remaining')
  const key = async (redo) => { t.d.body.dispatchEvent(new t.d.defaultView.KeyboardEvent('keydown', { key: redo ? 'Z' : 'z', metaKey: true, shiftKey: redo, bubbles: true })); await tick(); await tick() }
  await key(false)
  check(t.d.querySelector('tr.unres') && !t.d.querySelector('[data-cx="complete"]'), 'Cmd+Z takes the merge editor tick back')
  await key(true)
  check(t.d.querySelector('.pane.result tr.res-cur'), 'Cmd+Shift+Z puts it back')
  await key(false)
  await t.click('input[data-cx="pick"][data-side="incoming"]')
  check(t.d.querySelector('.remain.done').textContent === 'No Conflicts Remaining' && t.d.querySelector('.pane.result tr.res-inc').textContent.includes('const price = 12'), 'ticking Accept Incoming puts it in the Result')
  await t.click('[data-cx="complete"]')
  check(t.calls.some(([n, i]) => n === 'scm.conflictWrite' && i.choices[0] === 'incoming' && i.stage === true && i.hash === 'h1'), 'Complete Merge writes the choices with the read hash and stages')
  check(t.d.querySelector('.cx-banner.ok') && t.d.querySelector('.cx-banner.ok').textContent.includes('resolved and staged') && !t.d.querySelector('.mx'), 'after Complete Merge the file shows as resolved')

  // The inline view is a text editor: typing is saved shortly after it stops, with the file's own line endings.
  const type = async (value) => { ta().value = value; ta().dispatchEvent(new t.d.defaultView.Event('input', { bubbles: true })); await tick() }
  const restores = () => t.calls.filter(([n]) => n === 'scm.conflictRestore').map(([, i]) => i)
  file = { path: 'src/price.ts', conflict: 'UU', hash: 'h1', lines, eol: '\n', finalEol: true, blocks: [block] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  await type(['top!', ...lines.slice(1)].join('\n'))
  check(restores().length === 0 && t.d.querySelector('.lens'), 'nothing is written while typing')
  await new Promise((r) => setTimeout(r, 700))
  check(restores().length === 1 && restores()[0].text === ['top!', ...lines.slice(1)].join('\n') + '\n' && restores()[0].hash === 'h1', 'the edit is saved after a pause, guarded by the hash it was read with')
  const textBox = ta()
  t.d.querySelector('#cx-top').innerHTML += ''
  await t.click('[data-cx="next"]')
  check(ta() === textBox, 'a re-render keeps the same text box (and so its caret and undo)')

  // Deleting the markers takes the conflict away; typing a full set brings one.
  await type('top!\nconst price = 12\nbottom')
  await tick()
  check(!t.d.querySelector('.lens') && t.d.querySelector('.cx-bar .count').textContent === 'No conflicts' && t.d.querySelector('.cx-banner.ok').textContent.includes('No conflict markers are left'), 'with the markers deleted by hand, the file shows no conflicts')
  await type(['top!', '<<<<<<< HEAD', 'a', '=======', 'b', '>>>>>>> topic', 'bottom'].join('\n'))
  await tick()
  check(t.d.querySelectorAll('.lens').length === 1 && t.d.querySelector('.cx-bar .count').textContent === 'Conflict 1 of 1', 'typing a whole set of markers makes it a conflict again')

  // Accept keeps what was typed elsewhere and saves at once.
  await t.click('.lens [data-side="incoming"]'); await tick()
  check(ta().value === 'top!\nb\nbottom' && restores().at(-1).text === 'top!\nb\nbottom\n', 'Accept Incoming Change replaces the block in the text, keeping other edits, and saves: ' + JSON.stringify(ta().value))
  check(!t.d.querySelector('.lens') && t.d.querySelector('.cx-banner.ok'), 'with the last block accepted, it offers Mark as Resolved')

  // A file with CRLF endings and no final newline is written back the same way.
  file = { path: 'src/price.ts', conflict: 'UU', hash: 'c1', lines, eol: '\r\n', finalEol: false, blocks: [block] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  await t.click('.lens [data-side="current"]'); await tick()
  check(restores().at(-1).text === 'top\r\nconst price = 10\r\nbottom' && restores().at(-1).hash === 'c1', 'CRLF and a missing final newline are kept: ' + JSON.stringify(restores().at(-1).text))
  // Saved twice, a file without a final newline still has none: how the text maps to bytes is fixed when it is read.
  await type('top\r\nconst price = 10\r\nbottom!'.replace(/\r\n/g, '\n'))
  await new Promise((r) => setTimeout(r, 700))
  await type('top\nconst price = 10\nbottom!!')
  await new Promise((r) => setTimeout(r, 700))
  check(restores().at(-1).text === 'top\r\nconst price = 10\r\nbottom!!', 'a second save keeps CRLF and no final newline: ' + JSON.stringify(restores().at(-1).text))
  // Accept Both keeps current then incoming.
  file = { path: 'src/price.ts', conflict: 'UU', hash: 'b1', lines, eol: '\n', finalEol: true, blocks: [block] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  await t.click('.lens [data-side="both"]'); await tick()
  check(ta().value === 'top\nconst price = 10\nconst price = 12\nbottom', 'Accept Both Changes keeps current then incoming')
  // A block at the very end of the file taking nothing leaves no stray empty line.
  const endLines = ['top', '<<<<<<< HEAD', '=======', 'b', '>>>>>>> x']
  file = { path: 'src/price.ts', conflict: 'UU', hash: 'e1', lines: endLines, eol: '\n', finalEol: true, blocks: [] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  await t.click('.lens [data-side="current"]'); await tick()
  check(ta().value === 'top' && restores().at(-1).text === 'top\n', 'taking an empty side at the end of the file: ' + JSON.stringify(ta().value))

  // A read of the file sent before an accept, answered after its save, is older than the save: it is dropped.
  file = { path: 'src/price.ts', conflict: 'UU', hash: 'r1', lines, eol: '\n', finalEol: true, blocks: [block] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  slowRead = { ...file, hash: 'r0' }
  const reads = () => t.calls.filter(([n]) => n === 'scm.conflictRead').length
  const sent = reads()
  for (let k = 0; k < 80 && reads() === sent; k++) await new Promise((r) => setTimeout(r, 50))
  await t.click('.lens [data-side="incoming"]')
  await new Promise((r) => setTimeout(r, 600))
  check(ta().value === 'top\nconst price = 12\nbottom' && !t.d.querySelector('.lens'), 'a slow read from before the save does not bring the conflict back: ' + JSON.stringify(ta().value))

  // The file changed on disk under unsaved edits: the save is refused and the editor asks.
  file = { path: 'src/price.ts', conflict: 'UU', hash: 's1', lines, eol: '\n', finalEol: true, blocks: [block] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  restoreFails = true
  await type(['top?', ...lines.slice(1)].join('\n'))
  t.d.body.dispatchEvent(new t.d.defaultView.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true })); await tick(); await tick()
  check(t.d.querySelector('[data-cx="staleKeep"]') && t.d.querySelector('[data-cx="staleReload"]') && ta().value.startsWith('top?'), 'Cmd+S saves now; a file changed on disk keeps the edits and asks Overwrite or Reload')
  check(t.d.querySelector('.lens [data-side="incoming"]').disabled, 'accepting waits until that is answered')
  const before = restores().length
  await t.click('[data-cx="staleKeep"]'); await tick(); await tick()
  check(restores().length === before + 1 && restores().at(-1).text.startsWith('top?') && !t.d.querySelector('[data-cx="staleKeep"]'), 'Overwrite writes the edits over the file as it is now')

  // A very long file is read-only here (the browser's text box gets slow); its Accept links still work.
  file = { path: 'src/price.ts', conflict: 'UU', hash: 'L1', lines: [...lines, ...Array.from({ length: 20001 }, (_, k) => 'filler ' + k)], eol: '\n', finalEol: true, blocks: [block] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  check(ta().readOnly && t.d.querySelector('.cx-banner [data-cx="openFile"]') && t.d.querySelector('.cx-banner').textContent.includes('too long to type in here'), 'a file over 20,000 lines is read-only, with Open File for editing')
  await t.click('.lens [data-side="incoming"]'); await tick()
  check(ta().value.startsWith('top\nconst price = 12\nbottom\nfiller 0') && ta().readOnly, 'Accept still edits a read-only long file')

  // The merge editor opens on what was saved.
  file = { path: 'src/price.ts', conflict: 'UU', hash: 'h1', lines, blocks: [block] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  await t.click('[data-cx="merge"]')
  check(t.d.querySelector('.mx'), 'Resolve in Merge Editor opens from the inline view')

  // Deleted by them, modified by us: the banner's Mark as Resolved asks Keep Our Version or Delete File.
  file = { path: 'src/price.ts', conflict: 'UD', hash: 'h9', lines: ['kept'], blocks: [] }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  await t.click('.cx-banner [data-cx="stage"]')
  check(t.d.querySelector('.cx-banner').textContent.includes('was deleted by them and modified by us') && t.d.querySelector('[data-cx="deleteYes"]'), 'a delete/modify conflict can still be resolved from the editor')

  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: '../etc/passwd' }))
  check(t.d.querySelector('.note.err') !== null, 'a conflict stub with a path outside the repo is refused')
}

// ---- merge editor: VS Code's conflict actions, Reset Result, Compare With Base, Show Base, Open Base File ----
{
  const lines = ['top', '<<<<<<< HEAD', 'const price = 10', '=======', 'const price = 12', '>>>>>>> feature/payments', 'bottom']
  const block = { start: 1, end: 5, splitter: 3, ancestor: null, currentLabel: 'HEAD', incomingLabel: 'feature/payments', current: ['const price = 10'], base: [], incoming: ['const price = 12'] }
  let bases = [['const price = 11']]
  // Both sides change the same line of the ancestor: VS Code offers no Accept Combination for it.
  let combos = [null]
  const t = mount({ extra: {
    'scm.conflictRead': () => ({ path: 'src/price.ts', conflict: 'UU', hash: 'h1', lines, blocks: [block], bases, combos }),
    'scm.conflictSides': () => ({ current: null, incoming: null }),
    'scm.conflictInputs': () => ({ hash: 'h1',
      incoming: { lines: ['top', 'const price = 12', 'bottom', 'export { price }'], blocks: [[1, 2]], changes: [[3, 4]] },
      current: null }),
    'scm.conflictWrite': () => ({ path: 'src/price.ts', conflict: null, hash: 'h3', lines: ['top', 'const price = 11', 'bottom'], blocks: [], bases: [], undo: 'x' }),
    'scm.conflictBaseDiff': (i) => ({ text: `diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-const price = 11\n+const price = ${i.side === 'incoming' ? 12 : 10}\n`, truncated: false, noBase: false }),
    'scm.conflictBase': () => ({ text: 'top\nconst price = 11\nbottom\n' }),
    'scm.conflictOpen': () => ({ opened: true }),
    'scm.conflictApply': () => ({ path: 'src/price.ts', conflict: 'UU', hash: 'h2', lines: ['top', 'bottom'], blocks: [], bases: [], undo: 'x' })
  } })
  const key = async (redo) => { t.d.body.dispatchEvent(new t.d.defaultView.KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: redo, bubbles: true })); await tick(); await tick() }
  const result = () => t.d.querySelector('.pane.result').textContent
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true }))
  check(t.d.querySelector('.pane.result tr.unres') && result().includes('const price = 11'), 'an unhandled conflict shows the common ancestor in the Result, as VS Code does')
  const incLens = t.d.querySelector('#minc-b0').textContent
  check(incLens.includes('Accept Incoming') && !incLens.includes('Combination') && incLens.includes('Ignore'), 'input actions: Accept and Ignore; no Accept Combination where the edits overlap: ' + incLens)

  await t.click('[data-cx="ignore"][data-side="incoming"]')
  check(result().includes('No Changes Accepted') && t.d.querySelector('[data-cx="complete"]') && t.d.querySelector('.pane.result tr.res-base'), 'Ignore with nothing taken leaves the base, handled: No Changes Accepted, Complete Merge shows')
  await key(false)
  check(t.d.querySelector('.pane.result tr.unres') && !t.d.querySelector('[data-cx="complete"]'), 'Cmd+Z takes Ignore back')

  await t.click('input[data-cx="pick"][data-side="incoming"]'); await t.click('input[data-cx="pick"][data-side="current"]')
  const rows = [...t.d.querySelectorAll('.pane.result tr.mrow td.code')].map((c) => c.textContent)
  check(rows.join('|') === 'top|const price = 12|const price = 10|bottom', 'ticking both puts them one after the other, in the order ticked: ' + rows.join('|'))
  check(result().includes('Incoming + Current') && result().includes('Remove Incoming') && result().includes('Remove Current') && result().includes('Reset to base'), 'Result actions: what is taken, Remove each side, Reset to base')
  await t.click('[data-cx="remove"][data-side="current"]')
  check(!result().includes('const price = 10') && result().includes('const price = 12'), 'Remove Current drops it from the Result')
  await t.click('[data-cx="resetResult"]')
  check(t.d.querySelector('[data-cx="nextUnhandled"]').textContent === '1 Conflict Remaining' && t.d.querySelector('.pane.result tr.unres'), 'Reset Result puts every conflict back')
  await t.click('input[data-cx="pick"][data-side="current"]'); await t.click('[data-cx="resetBase"]')
  await t.click('[data-cx="complete"]')
  check(t.calls.some(([n, i]) => n === 'scm.conflictWrite' && i.choices[0] === 'base'), 'Reset to base completes as the ancestor')

  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true }))
  await t.click('[data-cx="cmpBase"][data-side="incoming"]')
  check(t.calls.some(([n, i]) => n === 'scm.conflictBaseDiff' && i.side === 'incoming') && t.d.querySelector('.pane tr.del-l') && t.d.querySelector('.pane tr.add-l').textContent.includes('const price = 12'), 'Compare With Base shows what Incoming changed since the ancestor')
  await t.click('[data-cx="cmpBase"][data-side="incoming"]')
  check(t.d.querySelector('#minc-b0'), 'and toggles back to the side')

  await t.click('[data-cx="more"]')
  await t.click('#cmenu [data-cxm="base:top"]')
  check(t.d.querySelector('.mx.base-top .pane.base') && t.d.querySelector('.pane.base').textContent.includes('const price = 11') && t.calls.some(([n, k, v]) => n === 'storage.set' && k === 'mergeBaseView' && v === 'top'), 'Show Base Top adds the ancestor pane and remembers it')
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="base:center"]')
  const order = [...t.d.querySelectorAll('.mx .pane .ph b')].map((b) => b.textContent).join('|')
  check(order === 'Incoming|Base|Current|Result', 'Show Base Center puts it between the sides: ' + order)
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="base:off"]')
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="openBase"]')
  check(t.calls.some(([n, i]) => n === 'scm.conflictOpen' && i.base === true && i.path === 'src/price.ts'), 'Open Base File opens the ancestor in its own tab')
  await t.click('[data-cx="more"]')
  check(t.d.querySelector('#cmenu [data-cxm="combineAll"]').disabled, 'Accept All Combination is off when no conflict can be combined')
  t.d.querySelector('#cmenu')?.remove()

  // Edits to different lines of the ancestor: Accept Combination applies both, and says which goes first only when it matters.
  combos = [{ incoming: ['const price = 12', 'const tax = 3'], current: ['const tax = 3', 'const price = 12'] }]
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true }))
  check(t.d.querySelector('[data-cx="combine"][data-side="incoming"]')?.textContent === 'Accept Combination (Incoming First)', 'the order is named when the two orders differ')
  await t.click('[data-cx="combine"][data-side="incoming"]')
  const combined = [...t.d.querySelectorAll('.pane.result tr.mrow td.code')].map((c) => c.textContent).join('|')
  check(combined === 'top|const price = 12|const tax = 3|bottom' && result().includes('(combined)'), 'Accept Combination shows the smart combination in the Result: ' + combined)
  await t.click('[data-cx="complete"]')
  check(t.calls.some(([n, i]) => n === 'scm.conflictWrite' && i.choices[0] === 'combine-incoming'), 'and Complete Merge asks the worker for the same combination')
  combos = [{ incoming: ['const price = 12'], current: ['const price = 12'] }]
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true }))
  check(t.d.querySelector('[data-cx="combine"][data-side="current"]')?.textContent === 'Accept Combination', 'and is plain Accept Combination when the order does not matter')
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="combineAll"]')
  check(result().includes('(combined)') && t.d.querySelector('[data-cx="complete"]'), 'Accept All Combination combines what can be combined')

  // The Result is editable inside a conflict: Escape drops the edit, Cmd+Enter keeps it as a Manual Resolution.
  combos = [null]
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true }))
  const edit = async (value, key) => {
    t.d.querySelector('.pane.result tr[data-rb="0"] td.code').click(); await tick()
    const ta = t.d.querySelector('textarea[data-cxedit="0"]')
    if (!ta) return false
    ta.value = value; ta.dispatchEvent(new t.d.defaultView.Event('input', { bubbles: true }))
    ta.dispatchEvent(new t.d.defaultView.KeyboardEvent('keydown', { key, metaKey: key === 'Enter', bubbles: true })); await tick(); await tick()
    return true
  }
  check(await edit('nope', 'Escape') && !t.d.querySelector('textarea[data-cxedit]') && t.d.querySelector('.pane.result tr.unres'), 'clicking a Result conflict edits it; Escape drops the edit')
  await edit('const price = 13\nconst sale = true', 'Enter')
  check(result().includes('Manual Resolution') && result().includes('const sale = true') && t.d.querySelector('[data-cx="complete"]') && !t.d.querySelector('input[data-cx="pick"]:checked'), 'Cmd+Enter keeps it: Manual Resolution, handled, no side ticked')
  await key(false)
  check(t.d.querySelector('.pane.result tr.unres') && !result().includes('Manual Resolution'), 'Cmd+Z takes the edit back')
  await key(true)
  await t.click('[data-cx="complete"]')
  check(t.calls.some(([n, i]) => n === 'scm.conflictWrite' && JSON.stringify(i.choices[0]) === JSON.stringify({ lines: ['const price = 13', 'const sale = true'] })), 'Complete Merge writes the edited lines')

  // As in VS Code, each input pane is that side's own file; Show Non-Conflicting Changes only tints its clean changes.
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true })); await tick()
  const incPane = () => t.d.querySelector('.pane[data-pane="inc"]')
  check(incPane().textContent.includes('export { price }') && incPane().querySelector('#minc-b0') && incPane().querySelector('input[data-cx="pick"]') && !t.d.querySelector('tr.nc-inc'),
    'Incoming shows its own file by default, its conflict still actionable, with no non-conflicting tints')
  check(t.d.querySelector('.pane[data-pane="cur"] #mcur-b0'), 'a side that cannot be lined up keeps the merged view')
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="nonConflicting"]')
  check(incPane().querySelector('tr.nc-inc')?.textContent.includes('export { price }') && !t.d.querySelector('tr.nc-cur')
    && t.calls.some(([n, k, v]) => n === 'storage.set' && k === 'mergeNonConflicting' && v === true), 'Show Non-Conflicting Changes tints Incoming\'s clean change, and is remembered')
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="nonConflicting"]')

  // Unknown ancestor (hand-edited, or merged differently): the actions that need it are off, never a silent delete.
  bases = [null]
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true }))
  check(t.d.querySelector('[data-cx="ignore"][data-side="incoming"]').disabled && t.d.querySelector('.pane.result tr.unres').textContent.includes('not handled yet'), 'no known base: Ignore is off and the Result says it is unhandled')
  await t.click('input[data-cx="pick"][data-side="incoming"]')
  check(t.d.querySelector('[data-cx="resetBase"]').disabled, 'and Reset to base is off')

  // Open Base File's tab: the ancestor, read-only.
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', base: true }))
  check(t.d.querySelector('.cx-bar').textContent.includes('Base · read-only') && t.d.querySelector('table.cx').textContent.includes('const price = 11') && !t.d.querySelector('.lens, input'), 'the base tab shows the ancestor with no actions')

  // ---- medium list: word tints, ruler marks, keys, leaving with choices, column layout ----
  bases = [['const price = 11']]
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts', merge: true }))
  check(t.d.querySelector('.pane[data-pane="inc"] .wch')?.textContent === '12' && t.d.querySelector('.pane[data-pane="cur"] .wch')?.textContent === '10', 'each side tints the words it changed against the base')
  check(t.d.querySelectorAll('.pane[data-pane] .ruler i.unh').length === 3, 'every pane has an unhandled (yellow) mark for the conflict')
  t.d.body.dispatchEvent(new t.d.defaultView.KeyboardEvent('keydown', { key: '1', code: 'Digit1', altKey: true, bubbles: true })); await tick(); await tick()
  check(t.d.querySelector('input[data-cx="pick"][data-side="incoming"]').checked && t.d.querySelector('.pane.result tr.res-inc') && t.d.querySelector('.ruler i.hdl'), 'Alt+1 toggles Incoming on the focused conflict; its mark turns handled')
  await t.click('[data-cx="inline"]')
  check(t.d.querySelector('.cx-banner').textContent.includes('Do you want to keep the merge result of price.ts?') && t.d.querySelector('[data-cx="leaveSave"]').textContent === 'Save' && t.d.querySelector('[data-cx="leaveDiscard"]').textContent === "Don't Save", 'leaving with choices asks Save / Don\'t Save, in VS Code\'s words')
  await t.click('[data-cx="leaveDiscard"]')
  check(!t.d.querySelector('.mx') && t.d.querySelector('.lens') && !t.calls.some(([n, i]) => n === 'scm.conflictWrite' && i.choices[0] === 'incoming'), 'Don\'t Save goes back to the file, writing nothing')
  await t.click('[data-cx="merge"]'); await t.click('input[data-cx="pick"][data-side="current"]'); await t.click('[data-cx="inline"]')
  await t.click('[data-cx="leaveSave"]')
  check(t.calls.some(([n, i]) => n === 'scm.conflictWrite' && i.choices[0] === 'current' && i.stage === false), 'Save writes the Result without staging (only Complete Merge stages)')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  await t.click('[data-cx="compare"]')
  check(t.d.querySelector('.cx-cmp .wdel')?.textContent === '10' && t.d.querySelector('.cx-cmp .wadd')?.textContent === '12', 'Compare Changes tints the changed words')
  check(t.d.querySelector('.ruler i.cx-mark'), 'the file view marks the conflict on the right edge')
  const before = t.calls.filter(([n]) => n === 'scrollTo').length
  t.d.body.dispatchEvent(new t.d.defaultView.KeyboardEvent('keydown', { key: 'F7', bubbles: true })); await tick()
  check(t.calls.filter(([n]) => n === 'scrollTo').length > before, 'F7 goes to the next conflict')
  t.d.querySelector('textarea[data-ced]').dispatchEvent(new t.d.defaultView.KeyboardEvent('keydown', { key: 'F7', bubbles: true })); await tick()
  check(t.calls.filter(([n]) => n === 'scrollTo').length > before + 1, 'F7 works with the caret in the text too')
  await t.click('[data-cx="merge"]')
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="layout:column"]')
  const cols = [...t.d.querySelectorAll('.mx.column .pane .ph b')].map((b) => b.textContent).join('|')
  check(cols === 'Incoming|Result|Current' && t.calls.some(([n, k, v]) => n === 'storage.set' && k === 'mergeLayout' && v === 'column'), 'Column Layout: Incoming | Result | Current, remembered: ' + cols)
  await t.click('[data-cx="more"]'); await t.click('#cmenu [data-cxm="layout:mixed"]')

  // The inline bar stays as it is: no ⋯ there.
  bases = [['const price = 11']]
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'conflict', path: 'src/price.ts' }))
  check(!t.d.querySelector('.cx-bar [data-cx="more"]'), 'the inline bar has no ⋯ menu')
}

console.log(errors.length ? errors.join('\n') : 'editor smoke OK')
process.exit(errors.length ? 1 : 0)

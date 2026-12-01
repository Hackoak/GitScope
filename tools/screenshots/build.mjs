// Renders the plugin's real panel and editor pages against a stubbed `orca` bridge with made-up demo data,
// then composes the listing images with headless Chrome. Nothing here reads a real repository.
//
//   node tools/screenshots/build.mjs            writes assets/icon.png, assets/cover.png and assets/screenshot-*.png
//
// Needs Google Chrome (macOS path below, or set CHROME). Re-run it after a UI change to refresh the images.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(CHROME)) throw new Error('Google Chrome not found; set CHROME to its binary')
const work = join(tmpdir(), 'gitscope-shots')
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true })
mkdirSync(join(root, 'assets'), { recursive: true })

const LOGO = readFileSync(join(root, 'assets', 'logo.svg'), 'utf8').replace(/<\?xml[^>]*>/, '')
const H = (c) => c.repeat(40)
const NOW = Math.floor(Date.now() / 1000)
const ago = (m) => NOW - m * 60
const ref = (id, name, category) => ({ id, name, category })

/* ---------- Orca's dark theme tokens, as the host injects them into every frame ---------- */
const THEME = `:root{--orca-background:#141414;--orca-foreground:#ededed;--orca-muted:#262626;--orca-muted-foreground:#9b9b9b;--orca-border:#2e2e2e;
--orca-popover:#1d1d1d;--orca-popover-foreground:#ededed;--orca-card:#171717;--orca-primary:#e6e6e6;--orca-primary-foreground:#151515;--orca-secondary:#262626;
--orca-accent:#262626;--orca-input:#2e2e2e;--orca-destructive:#f0605d;--orca-ring:#6f8cff;--orca-radius:.5rem;
--orca-font-sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,system-ui,sans-serif;--orca-font-mono:ui-monospace,SFMono-Regular,Menlo,monospace}`

/* ---------- demo data ---------- */
const status = {
  branch: 'feat/checkout-redesign', upstream: 'origin/feat/checkout-redesign', ahead: 2, behind: 0, operation: null,
  staged: [
    { path: 'src/components/CartSummary.tsx', letter: 'M', added: 42, removed: 8 },
    { path: 'src/hooks/useCheckout.ts', letter: 'A', added: 64, removed: 0 },
    { path: 'tests/cart.test.ts', letter: 'M', added: 18, removed: 2 }
  ],
  changes: [
    { path: 'src/api/orders.ts', letter: 'M', added: 12, removed: 4 },
    { path: 'src/components/CheckoutForm.tsx', letter: 'M', added: 27, removed: 11 },
    { path: 'src/components/PaymentMethods.tsx', letter: 'M', added: 9, removed: 3 },
    { path: 'src/styles/checkout.css', letter: 'M', added: 9, removed: 3 },
    { path: 'docs/CHECKOUT.md', letter: 'U' },
    { path: 'package.json', letter: 'M', added: 2, removed: 1 }
  ],
  conflicts: []
}
const WORKTREES = [
  { path: '/work/aurora', name: 'aurora', branch: 'main', head: 'aaaaaaa', detached: false, locked: false, isMain: true, isCurrent: false, workspaceId: 'w-main', changes: 0 },
  { path: '/work/aurora-checkout', name: 'aurora-checkout', branch: 'feat/checkout-redesign', head: 'bbbbbbb', detached: false, locked: false, isMain: false, isCurrent: true, workspaceId: 'w1', changes: 9 },
  { path: '/work/aurora-search', name: 'aurora-search', branch: 'feat/search-filters', head: 'ccccccc', detached: false, locked: false, isMain: false, isCurrent: false, workspaceId: 'w-s', changes: 3 },
  { path: '/work/aurora-hotfix', name: 'aurora-hotfix', branch: 'fix/tax-rounding', head: 'ddddddd', detached: false, locked: false, isMain: false, isCurrent: false, workspaceId: 'w-h', changes: 0 }
]
const PEOPLE = {
  maya: ['Maya Chen', 'maya@aurora.dev'], jonas: ['Jonas Weber', 'jonas@aurora.dev'], priya: ['Priya Nair', 'priya@aurora.dev'], leo: ['Leo Martins', 'leo@aurora.dev']
}
const C = (n, who, subject, minutes, parents, refs = []) => ({
  hash: H(n), short: H(n).slice(0, 7), subject, message: subject, author: PEOPLE[who][0], email: PEOPLE[who][1], timestamp: ago(minutes), parents: parents.map((p) => H(p)), refs, you: who === 'maya'
})
const items = [
  C('a', 'maya', 'Add order summary to the checkout page', 14, ['b'], [ref('refs/heads/feat/checkout-redesign', 'feat/checkout-redesign', 'branches')]),
  C('b', 'maya', 'Validate card numbers before submitting', 95, ['c']),
  C('c', 'jonas', 'Merge branch main into feat/checkout-redesign', 260, ['d', 'g']),
  C('d', 'maya', 'Extract PaymentMethods into its own component', 410, ['e']),
  C('e', 'maya', 'Show shipping estimate under the cart total', 780, ['f']),
  C('g', 'priya', 'Round tax per line item, not on the subtotal', 600, ['f'], [ref('refs/remotes/origin/main', 'origin/main', 'remote branches')]),
  C('f', 'leo', 'Release 2.4.0', 2900, ['h'], [ref('refs/tags/v2.4.0', 'v2.4.0', 'tags')]),
  C('h', 'priya', 'Cache the product list for 60 seconds', 4300, ['i']),
  C('i', 'jonas', 'Fix focus ring on the quantity stepper', 5800, [])
]
const seg = (from, to, color = 0) => ({ from, to, color })
const graph = [
  { lane: 0, color: 0, top: [], bottom: [seg(0, 0)], width: 1 },
  { lane: 0, color: 0, top: [seg(0, 0)], bottom: [seg(0, 0)], width: 1 },
  { lane: 0, color: 0, top: [seg(0, 0)], bottom: [seg(0, 0), seg(0, 1, 2)], width: 2 },
  { lane: 0, color: 0, top: [seg(0, 0), seg(1, 1, 2)], bottom: [seg(0, 0), seg(1, 1, 2)], width: 2 },
  { lane: 0, color: 0, top: [seg(0, 0), seg(1, 1, 2)], bottom: [seg(0, 0), seg(1, 1, 2)], width: 2 },
  { lane: 1, color: 2, top: [seg(0, 0), seg(1, 1, 2)], bottom: [seg(0, 0), seg(1, 1, 2)], width: 2 },
  { lane: 0, color: 0, top: [seg(0, 0), seg(1, 0, 2)], bottom: [seg(0, 0)], width: 1 },
  { lane: 0, color: 0, top: [seg(0, 0)], bottom: [seg(0, 0)], width: 1 },
  { lane: 0, color: 0, top: [seg(0, 0)], bottom: [], width: 1 }
]
const history = {
  items, graph, currentRef: ref('refs/heads/feat/checkout-redesign', 'feat/checkout-redesign', 'branches'),
  remoteRef: ref('refs/remotes/origin/feat/checkout-redesign', 'origin/feat/checkout-redesign', 'remote branches'),
  incoming: 0, outgoing: 2, mergeBase: H('f'), hasMore: false, outgoingHashes: [H('a'), H('b')], incomingHashes: [], fetchedAt: ago(4),
  remoteName: 'origin', provider: 'GitHub', hasUpstream: true, upstreamMissing: false
}
const pr = (number, title, author, head, extra = {}) => ({ number, title, url: `https://github.com/aurora-labs/aurora/pull/${number}`, state: 'OPEN', draft: false, author, head, base: 'main', updatedAt: new Date(Date.now() - (number % 7 + 1) * 3600e3).toISOString(), checks: 'success', review: null, ...extra })
const PRS = {
  mine: [pr(412, 'Checkout redesign: order summary and card validation', 'maya', 'feat/checkout-redesign', { review: 'APPROVED' }), pr(398, 'Add keyboard shortcuts to the product grid', 'maya', 'feat/grid-keys', { draft: true, checks: 'pending' })],
  review: [pr(409, 'Search filters: price range and availability', 'priya', 'feat/search-filters', { checks: 'failure' }), pr(405, 'Round tax per line item', 'priya', 'fix/tax-rounding')],
  all: []
}
PRS.all = [...PRS.mine, ...PRS.review]

const diffSplit = [
  'diff --git a/src/components/CheckoutForm.tsx b/src/components/CheckoutForm.tsx', 'index 4d2c1a0..9be77f3 100644',
  '--- a/src/components/CheckoutForm.tsx', '+++ b/src/components/CheckoutForm.tsx',
  '@@ -12,13 +12,18 @@ export function CheckoutForm({ cart, onSubmit }: Props) {',
  '   const [card, setCard] = useState("")',
  '   const [error, setError] = useState<string | null>(null)',
  ' ',
  '-  function submit() {',
  '-    onSubmit({ cart, card })',
  '-  }',
  '+  function submit() {',
  '+    if (!isValidCard(card)) {',
  '+      setError("That card number does not look right.")',
  '+      return',
  '+    }',
  '+    setError(null)',
  '+    onSubmit({ cart, card })',
  '+  }',
  ' ',
  '   return (',
  '     <form onSubmit={submit}>',
  '@@ -41,7 +46,9 @@ export function CheckoutForm({ cart, onSubmit }: Props) {',
  '       <label htmlFor="card">Card number</label>',
  '-      <input id="card" value={card} onChange={(e) => setCard(e.target.value)} />',
  '+      <input id="card" inputMode="numeric" autoComplete="cc-number" value={card}',
  '+        onChange={(e) => setCard(e.target.value)} aria-invalid={error !== null} />',
  '+      {error && <p role="alert">{error}</p>}',
  '       <button type="submit">Pay now</button>',
  '     </form>',
  '   )'
].join('\n') + '\n'

const prDetail = {
  pr: pr(412, 'Checkout redesign: order summary and card validation', 'maya', 'feat/checkout-redesign', { review: 'APPROVED' }),
  body: '## Summary\n\nThe checkout page now shows an **order summary** next to the form, and the card number is validated before we call the API.\n\n- Extracts `PaymentMethods` into its own component\n- Adds `useCheckout` for the submit flow\n- [x] Unit tests for the validator\n- [x] Checked on mobile widths\n\n## Notes\n\nNo API changes. The shipping estimate reuses the existing `/estimate` endpoint.',
  createdAt: new Date(Date.now() - 2 * 86400e3).toISOString(), mergeable: 'yes', mergeState: 'CLEAN', autoMerge: false, additions: 183, deletions: 41,
  files: [
    { path: 'src/components/CheckoutForm.tsx', additions: 27, deletions: 11, status: 'M' }, { path: 'src/components/CartSummary.tsx', additions: 42, deletions: 8, status: 'M' },
    { path: 'src/hooks/useCheckout.ts', additions: 64, deletions: 0, status: 'A' }, { path: 'tests/cart.test.ts', additions: 18, deletions: 2, status: 'M' }
  ],
  commits: [
    { oid: H('d'), short: 'd'.repeat(7), subject: 'Extract PaymentMethods into its own component', author: 'maya', date: new Date(Date.now() - 30 * 3600e3).toISOString() },
    { oid: H('b'), short: 'b'.repeat(7), subject: 'Validate card numbers before submitting', author: 'maya', date: new Date(Date.now() - 3 * 3600e3).toISOString() },
    { oid: H('a'), short: 'a'.repeat(7), subject: 'Add order summary to the checkout page', author: 'maya', date: new Date(Date.now() - 1 * 3600e3).toISOString() }
  ],
  reviews: [{ author: 'priya', state: 'APPROVED', body: 'Looks good. The validator reads well.', at: new Date(Date.now() - 2 * 3600e3).toISOString() }],
  comments: [], checks: [{ name: 'build', state: 'success', url: '' }, { name: 'lint', state: 'success', url: '' }, { name: 'unit-tests', state: 'success', url: '' }],
  labels: ['feature', 'checkout'], reviewers: ['priya', 'jonas']
}
const prTimeline = {
  viewer: 'maya', permission: 'WRITE', canWrite: true, headGone: false, methods: ['merge', 'squash', 'rebase'], deleteBranchOnMerge: true, author: 'maya',
  createdAt: prDetail.createdAt, assignees: ['maya'], milestone: 'Q4 checkout', reactions: [{ content: 'ROCKET', count: 2 }], truncated: false,
  events: [
    { kind: 'commit', author: 'maya', at: prDetail.commits[0].date, oid: H('d'), short: 'ddddddd', subject: prDetail.commits[0].subject },
    { kind: 'commit', author: 'maya', at: prDetail.commits[1].date, oid: H('b'), short: 'bbbbbbb', subject: prDetail.commits[1].subject },
    { kind: 'event', author: 'maya', at: new Date(Date.now() - 2.5 * 3600e3).toISOString(), text: 'requested a review from priya' },
    { kind: 'review', author: 'priya', at: prDetail.reviews[0].at, state: 'APPROVED', body: prDetail.reviews[0].body, comments: [{ path: 'src/components/CheckoutForm.tsx', body: 'Nice, small and readable.', line: 18 }] },
    { kind: 'comment', author: 'jonas', at: new Date(Date.now() - 1.2 * 3600e3).toISOString(), body: 'Can we also **disable the button** while the request is in flight?', reactions: [{ content: 'THUMBS_UP', count: 1 }] }
  ]
}

const PR_FORM = {
  head: 'feat/checkout-redesign', heads: ['feat/checkout-redesign', 'feat/search-filters', 'fix/tax-rounding', 'main'], base: 'main',
  bases: ['main', 'develop', 'release/2.4', 'release/2.3', 'release/2.2', 'feat/search-filters', 'feat/grid-keys', 'fix/tax-rounding', 'staging', 'hotfix/cart-total'],
  title: 'Checkout redesign: order summary and card validation', body: '## Summary\n\nShows an order summary next to the form and validates the card number before submitting.\n\n- Add order summary to the checkout page\n- Validate card numbers before submitting',
  willPush: false, existing: null,
  compare: {
    files: [{ path: 'src/components/CheckoutForm.tsx', status: 'M' }, { path: 'src/components/CartSummary.tsx', status: 'M' }, { path: 'src/hooks/useCheckout.ts', status: 'A' }, { path: 'tests/cart.test.ts', status: 'M' }],
    commits: [{ hash: H('a'), short: 'aaaaaaa', subject: 'Add order summary to the checkout page' }, { hash: H('b'), short: 'bbbbbbb', subject: 'Validate card numbers before submitting' }]
  }
}

/* ---------- the stub bridge, serialised into each harness page ---------- */
const handlers = {
  'scm.context': () => ({ workspaceId: 'w1', name: 'aurora-checkout', repo: 'aurora' }),
  'scm.status': () => status,
  'scm.worktrees': () => ({ worktrees: WORKTREES }),
  'scm.branches': () => ({ branches: [{ name: 'feat/checkout-redesign', current: true }, { name: 'main', current: false }] }),
  'scm.history': () => history,
  'scm.log': () => ({ commits: [], graph: [] }),
  'scm.stashes': () => ({ stashes: [
    { index: 0, message: 'wip: shipping estimate spike', date: '3 hours ago', hash: H('5') },
    { index: 1, message: 'experiment with sticky summary', date: 'yesterday', hash: H('6') },
    { index: 2, message: 'before rebasing onto main', date: '4 days ago', hash: H('7') }
  ] }),
  'scm.prCurrent': () => ({ supported: true, repo: 'aurora-labs/aurora', head: 'feat/checkout-redesign', pr: { number: 412, title: PRS.mine[0].title, url: PRS.mine[0].url, state: 'OPEN', draft: false, checks: 'success', review: 'APPROVED' }, canCreate: false }),
  'scm.prList': (i) => ({ repo: 'aurora-labs/aurora', prs: PRS[i.filter] || [] }),
  'scm.prDefaults': () => PR_FORM,
  'scm.prCompare': () => PR_FORM.compare,
  'scm.prMeta': () => ({ labels: [{ name: 'feature', color: '0e8a16' }, { name: 'checkout', color: '1d76db' }], users: ['maya', 'priya', 'jonas'], milestones: ['Q4 checkout'] }),
  'scm.commitFiles': () => ({ files: [
    { path: 'src/components/CheckoutForm.tsx', status: 'M', added: 27, removed: 11 }, { path: 'src/hooks/useCheckout.ts', status: 'A', added: 64, removed: 0 }, { path: 'tests/cart.test.ts', status: 'M', added: 18, removed: 2 }
  ] }),
  'scm.avatars': () => ({ avatars: {} }),
  'scm.generateInfo': () => ({ provider: 'copilot', label: 'GitHub Copilot' }),
  'scm.exploreBranches': () => ({ branches: [] }), 'scm.exploreRemotes': () => ({ remotes: [] }), 'scm.exploreTags': () => ({ tags: [] }), 'scm.exploreContributors': () => ({ contributors: [] }),
  'scm.hunks': () => ({ hunks: [] })
}

const panelHarness = (name, { storage = {}, scene = '', fresh = true } = {}) => {
  let html = readFileSync(join(root, 'panel', 'index.html'), 'utf8')
  const boot = `<style>${THEME}</style><script>
const __h = {${Object.entries(handlers).map(([k, f]) => `${JSON.stringify(k)}: ${f.toString()}`).join(',')}}
const status = ${JSON.stringify(status)}, history = ${JSON.stringify(history)}, WORKTREES = ${JSON.stringify(WORKTREES)}, PRS = ${JSON.stringify(PRS)}, PR_FORM = ${JSON.stringify(PR_FORM)}, H = (c) => c.repeat(40)
const __store = ${JSON.stringify(storage)}
window.SCM_POLL_MS = 600000
window.orca = { plugin: { request: async (n, i) => { const f = __h[n]; return f ? f(i || {}) : status }, on: () => ({ dispose() {} }) },
  storage: { get: async (k) => (k in __store ? __store[k] : null), set: async () => {} }, shell: { openExternal: async () => ({ opened: true }) } }
window.addEventListener('load', () => { setTimeout(async () => { const $ = (s) => document.querySelector(s); const click = async (s, n = 0) => { const e = document.querySelectorAll(s)[n]; if (e) e.dispatchEvent(new MouseEvent('click', { bubbles: true })); await new Promise((r) => setTimeout(r, 250)) }
 const rclick = async (s, n = 0) => { const e = document.querySelectorAll(s)[n]; if (e) { const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 90, clientY: r.top + r.height / 2 })) } await new Promise((r) => setTimeout(r, 250)) }
 ${scene}
 document.title = 'ready' }, 900) })
</script>`
  html = html.replace('<head>', '<head>' + boot)
  writeFileSync(join(work, name + '.html'), html)
}

const editorHarness = (name, stub, { requests = {}, scene = '' } = {}) => {
  let html = readFileSync(join(root, 'editor', 'commit-diff.html'), 'utf8')
  const boot = `<style>${THEME}</style><script>
const __r = ${JSON.stringify(requests)}
const __diff = ${JSON.stringify(diffSplit)}
const __newFile = (path, lines) => ['diff --git a/' + path + ' b/' + path, 'new file mode 100644', 'index 0000000..3b18e51', '--- /dev/null', '+++ b/' + path, '@@ -0,0 +1,' + lines.length + ' @@', ...lines.map((l) => '+' + l)].join('\\n') + '\\n'
const __luhn = __newFile('src/lib/luhn.ts', ['/** True when the digits pass the Luhn checksum used by payment cards. */', 'export function isValidCard(input: string): boolean {', '  const digits = input.split(" ").join("")', '  if (!/^[0-9]{12,19}$/.test(digits)) return false', '  let sum = 0', '  for (let i = 0; i < digits.length; i++) {', '    let n = Number(digits[digits.length - 1 - i])', '    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9 }', '    sum += n', '  }', '  return sum % 10 === 0', '}'])
const __test = __newFile('tests/luhn.test.ts', ['import { isValidCard } from "../src/lib/luhn"', '', 'describe("isValidCard", () => {', '  it("accepts a valid test card", () => expect(isValidCard("4242 4242 4242 4242")).toBe(true))', '  it("rejects a typo", () => expect(isValidCard("4242 4242 4242 4241")).toBe(false))', '  it("rejects short input", () => expect(isValidCard("1234")).toBe(false))', '})'])
const __pick = (i) => (i && i.path === 'src/lib/luhn.ts' ? __luhn : i && i.path === 'tests/luhn.test.ts' ? __test : __diff)
const prDetail = ${JSON.stringify(prDetail)}, prTimeline = ${JSON.stringify(prTimeline)}
let __on
window.orca = { document: { onDidChange: (fn) => { __on = fn; return { dispose() {} } } }, storage: { get: async () => null, set: async () => {} },
  plugin: { request: async (n, i) => {
    if (n === 'scm.commitInfo') return { hash: ${JSON.stringify(H('b'))}, short: 'bbbbbbb', subject: 'Validate card numbers before submitting', message: 'Validate card numbers before submitting\\n\\nThe form now checks the number with the Luhn algorithm and shows an inline error instead of calling the API with a card that cannot be valid.', author: 'Maya Chen', email: 'maya@aurora.dev', timestamp: ${ago(95)}, parents: [${JSON.stringify(H('c'))}], refs: [] }
    if (n === 'scm.commitFiles' || n === 'scm.compareFiles' || n === 'scm.rangeFiles') return { files: [ { path: 'src/components/CheckoutForm.tsx', status: 'M', added: 14, removed: 5 }, { path: 'src/lib/luhn.ts', status: 'A', added: 22, removed: 0 }, { path: 'tests/luhn.test.ts', status: 'A', added: 31, removed: 0 } ] }
    if (n === 'scm.commitFileDiff' || n === 'scm.workFileDiff' || n === 'scm.diff' || n === 'scm.compareFileDiff' || n === 'scm.rangeFileDiff') return { text: __pick(i), truncated: false }
    if (n === 'scm.prDetail') return prDetail
    if (n === 'scm.prTimeline') return prTimeline
    if (n === 'scm.prDiff') return { files: { 'src/components/CheckoutForm.tsx': __diff }, truncated: false }
    if (n === 'scm.prMeta') return { labels: [], users: [], milestones: [] }
    if (n === 'scm.hunks') return { hunks: __diff.split('\\n').filter((l) => l.startsWith('@@')).map((header, k) => ({ id: 'h' + k, header, lines: [] })) }
    if (__r[n]) return __r[n]
    return {} } } }
window.addEventListener('load', () => { setTimeout(async () => { __on({ version: 1, readOnly: true, content: { kind: 'text', text: ${JSON.stringify(JSON.stringify(stub))} } })
 await new Promise((r) => setTimeout(r, 900)); ${scene}
 document.title = 'ready' }, 300) })
</script>`
  html = html.replace('<head>', '<head>' + boot)
  writeFileSync(join(work, name + '.html'), html)
}

/* ---------- pages ---------- */
panelHarness('panel-changes', { storage: { viewTree: true, 'msg:w1': 'Validate card numbers before submitting' }, scene: `await click('[data-act="toggle"][data-key="commits"]', 0);` })
panelHarness('panel-history', { storage: { avatarPhotos: 'no', commitsHeight: 330 }, scene: `await click('[data-act="toggleCommitFiles"]', 1);` })
panelHarness('panel-prs', { storage: { avatarPhotos: 'no' }, scene: `await click('[data-act="toggle"][data-key="commits"]'); await click('[data-act="toggle"][data-key="prs"]'); await click('[data-act="prFilter"][data-f="all"]');` })
panelHarness('panel-prform', { scene: `await click('[data-act="prForm"]'); await click('[data-act="pfBranchMenu"][data-target="pfBase"]'); const q = document.getElementById('pfBranchFilter'); if (q) { q.value = 'rel'; q.dispatchEvent(new Event('input', { bubbles: true })) }` })
panelHarness('panel-stash', { storage: { avatarPhotos: 'no' }, scene: `await click('[data-act="toggle"][data-key="commits"]'); await click('[data-act="toggle"][data-key="stashes"]'); await rclick('.stashrow', 0)` })
editorHarness('editor-work', { v: 1, workspaceId: 'w1', kind: 'work', path: 'src/components/CheckoutForm.tsx', staged: false })
editorHarness('editor-commit', { v: 1, workspaceId: 'w1', hash: H('b'), path: null })
editorHarness('editor-pr', { v: 1, workspaceId: 'w1', kind: 'pr', number: 412 })
editorHarness('editor-range', { v: 1, workspaceId: 'w1', kind: 'range', base: 'main', head: 'feat/checkout-redesign' })
editorHarness('editor-compare', { v: 1, workspaceId: 'w1', kind: 'compare', from: H('5'), fromLabel: 'stash@{0}', toLabel: 'HEAD', to: H('a') })

/* ---------- composition ---------- */
const BG = `background:radial-gradient(1200px 700px at 85% -10%, #2b3a67 0%, transparent 60%), radial-gradient(900px 600px at -10% 110%, #3a2a5c 0%, transparent 55%), #0d0f16;`
const page = (inner, w = 1600, h = 1000) => `<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box}body{margin:0;width:${w}px;height:${h}px;overflow:hidden;${BG}color:#f1f3f9;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;position:relative}
.t{position:absolute;left:64px;top:44px;max-width:1100px}.t h1{margin:0;font-size:40px;letter-spacing:-.02em;font-weight:700}.t p{margin:8px 0 0;font-size:20px;color:#b9c0d8}
.f{position:absolute;border-radius:14px;overflow:hidden;box-shadow:0 30px 80px -20px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.1);background:#141414}
.f iframe{border:0;width:100%;height:100%;display:block;background:#141414}
.chip{display:inline-block;padding:4px 12px;border-radius:99px;background:rgba(255,255,255,.1);font-size:14px;margin-right:8px;color:#dfe4f5}
</style>${inner}`
const frame = (src, x, y, w, h) => `<div class="f" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><iframe src="${src}.html"></iframe></div>`
const title = (h, p) => `<div class="t"><h1>${h}</h1><p>${p}</p></div>`

const scenes = {
  'screenshot-staging': page(title('Stage a line, a hunk or a whole file', 'VS Code’s gutter buttons and right-click choices, inside the Orca editor.') + frame('panel-changes', 64, 150, 420, 800) + frame('editor-work', 520, 150, 1016, 800)),
  'screenshot-history': page(title('History with a graph, and every commit one click away', 'Expand a commit to see its files; open all of its changes in one tab.') + frame('panel-history', 64, 150, 420, 800) + frame('editor-commit', 520, 150, 1016, 800)),
  'screenshot-pull-requests': page(title('Pull requests without leaving Orca', 'Review, comment, merge and open any commit from the conversation.') + frame('panel-prs', 64, 150, 420, 800) + frame('editor-pr', 520, 150, 1016, 800)),
  'screenshot-create-pr': page(title('Create a pull request, with a searchable branch list', 'Every branch is one search away; commits expand to the files they touch.') + frame('panel-prform', 64, 150, 420, 800) + frame('editor-range', 520, 150, 1016, 800)),
  'screenshot-stashes': page(title('Stashes and worktrees, the GitLens way', 'Apply or pop from one prompt, compare, rename, drop, and switch worktrees from the Repositories list.') + frame('panel-stash', 64, 150, 420, 800) + frame('editor-compare', 520, 150, 1016, 800))
}
for (const [n, inner] of Object.entries(scenes)) writeFileSync(join(work, n + '.html'), inner)

const cover = `<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box}body{margin:0;width:1600px;height:1000px;overflow:hidden;${BG}color:#f1f3f9;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;position:relative}
.mark{position:absolute;left:96px;top:190px;width:120px;height:120px}.mark svg{width:100%;height:100%}
h1{position:absolute;left:92px;top:330px;margin:0;font-size:104px;letter-spacing:-.04em;font-weight:750}
p{position:absolute;left:96px;top:470px;width:470px;margin:0;font-size:30px;line-height:1.32;color:#c3cae2}
.chips{position:absolute;left:96px;top:690px;width:480px}.chip{display:inline-block;margin:0 10px 12px 0;padding:8px 18px;border-radius:99px;background:rgba(255,255,255,.1);font-size:21px;color:#e3e7f7}
.f{position:absolute;border-radius:16px;overflow:hidden;box-shadow:0 40px 100px -20px rgba(0,0,0,.8),0 0 0 1px rgba(255,255,255,.12);background:#141414}.f iframe{border:0;width:100%;height:100%;display:block}
</style><div class=mark>${LOGO}</div>
<h1>GitScope</h1><p>VS Code-style source control, GitLens history and GitHub pull requests, in Orca’s sidebar.</p>
<div class=chips><span class=chip>Stage lines &amp; hunks</span><span class=chip>Commit graph</span><span class=chip>Stashes</span><span class=chip>Pull requests</span><span class=chip>Worktrees</span></div>
<div class=f style="left:800px;top:170px;width:760px;height:680px"><iframe src="editor-work.html"></iframe></div>
<div class=f style="left:630px;top:90px;width:400px;height:820px"><iframe src="panel-changes.html"></iframe></div>`
writeFileSync(join(work, 'cover.html'), cover)

const icon = `<!doctype html><meta charset=utf-8><style>*{margin:0}body{width:512px;height:512px;overflow:hidden}svg{width:512px;height:512px;display:block}</style>${LOGO.replace('rx="116"', 'rx="0"').replace('rx="116"', 'rx="0"')}`
writeFileSync(join(work, 'icon.html'), icon)

const social = `<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box}body{margin:0;width:1280px;height:640px;overflow:hidden;${BG}color:#f1f3f9;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;position:relative}
.mark{position:absolute;left:80px;top:96px;width:104px;height:104px}.mark svg{width:100%;height:100%}
h1{position:absolute;left:76px;top:218px;margin:0;font-size:104px;letter-spacing:-.04em;font-weight:750}
p{position:absolute;left:80px;top:350px;width:560px;margin:0;font-size:30px;line-height:1.3;color:#c3cae2}
.f{position:absolute;border-radius:16px;overflow:hidden;box-shadow:0 40px 100px -20px rgba(0,0,0,.75),0 0 0 1px rgba(255,255,255,.1);background:#141414}.f iframe{border:0;width:100%;height:100%;display:block}
</style><div class=mark>${LOGO}</div><h1>GitScope</h1><p>Source control, history and pull requests for Orca.</p>
<div class=f style="left:740px;top:56px;width:440px;height:528px"><iframe src="panel-changes.html"></iframe></div>`
writeFileSync(join(work, 'social.html'), social)

const shoot = (name, w, h, out, wait = 5000) => {
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1',
    `--window-size=${w},${h}`, `--virtual-time-budget=${wait}`, `--screenshot=${join(root, 'assets', out)}`, 'file://' + join(work, name + '.html')], { stdio: 'ignore' })
  console.log('wrote assets/' + out)
}
shoot('icon', 512, 512, 'icon.png', 500)
shoot('cover', 1600, 1000, 'cover.png')
shoot('social', 1280, 640, 'social-preview.png')
for (const n of Object.keys(scenes)) shoot(n, 1600, 1000, n + '.png')

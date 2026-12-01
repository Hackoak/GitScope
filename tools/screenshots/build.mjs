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

const THEME_LIGHT = `:root{--orca-background:#ffffff;--orca-foreground:#1c1c1e;--orca-muted:#f1f1f3;--orca-muted-foreground:#6b6b73;--orca-border:#e3e3e8;
--orca-popover:#ffffff;--orca-popover-foreground:#1c1c1e;--orca-card:#fafafa;--orca-primary:#1c1c1e;--orca-primary-foreground:#ffffff;--orca-secondary:#f1f1f3;
--orca-accent:#f1f1f3;--orca-input:#e3e3e8;--orca-destructive:#d92d20;--orca-ring:#4f63ff;--orca-radius:.5rem;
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
  'scm.exploreBranches': () => ({ branches: [
    { name: 'feat/checkout-redesign', short: 'aaaaaaa', current: true, upstream: 'origin/feat/checkout-redesign', ahead: 2, behind: 0, gone: false, date: '14 minutes ago', subject: 'Add order summary to the checkout page' },
    { name: 'main', short: 'fffffff', current: false, upstream: 'origin/main', ahead: 0, behind: 3, gone: false, date: '2 days ago', subject: 'Release 2.4.0' },
    { name: 'feat/search-filters', short: 'ccccccc', current: false, upstream: 'origin/feat/search-filters', ahead: 4, behind: 1, gone: false, date: '3 hours ago', subject: 'Filter by price range' },
    { name: 'fix/tax-rounding', short: 'ddddddd', current: false, upstream: 'origin/fix/tax-rounding', ahead: 0, behind: 0, gone: false, date: 'yesterday', subject: 'Round tax per line item' },
    { name: 'chore/old-experiment', short: 'eeeeeee', current: false, upstream: 'origin/chore/old-experiment', ahead: 0, behind: 0, gone: true, date: '3 weeks ago', subject: 'Try sticky summary' }
  ] }),
  'scm.exploreRemotes': () => ({ remotes: [{ name: 'origin', fetchUrl: 'git@github.com:aurora-labs/aurora.git', pushUrl: 'git@github.com:aurora-labs/aurora.git', branches: [
    { name: 'origin/main', branch: 'main', date: '2 days ago', subject: 'Release 2.4.0', short: 'fffffff' },
    { name: 'origin/feat/search-filters', branch: 'feat/search-filters', date: '3 hours ago', subject: 'Filter by price range', short: 'ccccccc' },
    { name: 'origin/fix/tax-rounding', branch: 'fix/tax-rounding', date: 'yesterday', subject: 'Round tax per line item', short: 'ddddddd' }
  ] }] }),
  'scm.exploreTags': () => ({ tags: [
    { name: 'v2.4.0', commit: H('f'), annotated: true, date: '2 days ago', subject: 'Release 2.4.0' },
    { name: 'v2.3.1', commit: H('e'), annotated: true, date: '3 weeks ago', subject: 'Fix cart rounding' },
    { name: 'v2.3.0', commit: H('d'), annotated: true, date: '5 weeks ago', subject: 'Release 2.3.0' }
  ] }),
  'scm.exploreContributors': () => ({ contributors: [
    { name: 'Maya Chen', email: 'maya@aurora.dev', commits: 214, lastAt: ago(14), you: true },
    { name: 'Priya Nair', email: 'priya@aurora.dev', commits: 167, lastAt: ago(260), you: false },
    { name: 'Jonas Weber', email: 'jonas@aurora.dev', commits: 98, lastAt: ago(1400), you: false },
    { name: 'Leo Martins', email: 'leo@aurora.dev', commits: 41, lastAt: ago(4000), you: false }
  ] }),
  'scm.hunks': () => ({ hunks: [] })
}

const panelHarness = (name, { storage = {}, scene = '', theme = 'dark' } = {}) => {
  let html = readFileSync(join(root, 'panel', 'index.html'), 'utf8')
  const boot = `<style>${theme === 'light' ? THEME_LIGHT : THEME}</style><script>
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

const editorHarness = (name, stub, { requests = {}, scene = '', theme = 'dark' } = {}) => {
  let html = readFileSync(join(root, 'editor', 'commit-diff.html'), 'utf8')
  const boot = `<style>${theme === 'light' ? THEME_LIGHT : THEME}</style><script>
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
const CHANGES_SCENE = `await click('[data-act="toggle"][data-key="commits"]', 0);`
panelHarness('panel-changes', { storage: { viewTree: true, 'msg:w1': 'Validate card numbers before submitting' }, scene: CHANGES_SCENE })
panelHarness('panel-changes-light', { theme: 'light', storage: { viewTree: true, 'msg:w1': 'Validate card numbers before submitting' }, scene: CHANGES_SCENE })
panelHarness('panel-history', { storage: { avatarPhotos: 'no', commitsHeight: 330 }, scene: `await click('[data-act="toggleCommitFiles"]', 1);` })
panelHarness('panel-prs', { storage: { avatarPhotos: 'no' }, scene: `await click('[data-act="toggle"][data-key="commits"]'); await click('[data-act="toggle"][data-key="prs"]'); await click('[data-act="prFilter"][data-f="all"]');` })
panelHarness('panel-stash', { storage: { avatarPhotos: 'no' }, scene: `await click('[data-act="toggle"][data-key="commits"]'); await click('[data-act="toggle"][data-key="stashes"]'); await rclick('.stashrow', 0)` })
panelHarness('panel-menu', { storage: { avatarPhotos: 'no' }, scene: `await click('#repos [data-act="repoMenu"]')` })
editorHarness('editor-work', { v: 1, workspaceId: 'w1', kind: 'work', path: 'src/components/CheckoutForm.tsx', staged: false })
editorHarness('editor-work-light', { v: 1, workspaceId: 'w1', kind: 'work', path: 'src/components/CheckoutForm.tsx', staged: false }, { theme: 'light' })
editorHarness('editor-commit', { v: 1, workspaceId: 'w1', hash: H('b'), path: null })
editorHarness('editor-pr', { v: 1, workspaceId: 'w1', kind: 'pr', number: 412 })
editorHarness('editor-compare', { v: 1, workspaceId: 'w1', kind: 'compare', from: H('5'), fromLabel: 'stash@{0}', toLabel: 'HEAD', to: H('a') })

/* ---------- composition: a warm cream paper stage with soft accent washes, dot grid, grain and dark window frames that pop ---------- */
const GRAIN = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`
const stage = (a1, a2, w, h, inner, css = '') => `<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box}body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#f4ecdd;color:#231c12;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;position:relative}
.bg{position:absolute;inset:0;background:radial-gradient(${w * 0.6}px ${h * 0.7}px at 4% -6%, ${a1}40, transparent 62%),radial-gradient(${w * 0.55}px ${h * 0.65}px at 104% 108%, ${a2}38, transparent 62%),radial-gradient(${w * 0.5}px ${h * 0.5}px at 60% 8%, #fffaf0, transparent 70%),linear-gradient(180deg,#f8f1e4,#efe5d1)}
.dots{position:absolute;inset:0;background-image:radial-gradient(rgba(80,58,24,.22) 1px,transparent 1.3px);background-size:26px 26px;-webkit-mask-image:linear-gradient(180deg,#000 0%,transparent 55%)}
.grain{position:absolute;inset:0;background-image:${GRAIN};opacity:.05;mix-blend-mode:multiply;filter:invert(1)}
.f{position:absolute;border-radius:20px;padding:1.5px;background:linear-gradient(155deg,rgba(255,255,255,.55),rgba(60,44,20,.35) 40%,rgba(60,44,20,.55));box-shadow:0 40px 80px -28px rgba(70,48,16,.55),0 12px 28px -12px rgba(70,48,16,.35),0 0 100px -40px ${a1}}
.f>div{width:100%;height:100%;border-radius:18.5px;overflow:hidden;background:#141414}.f iframe{border:0;width:100%;height:100%;display:block}
.eyebrow{display:inline-flex;align-items:center;gap:10px;padding:8px 15px;border-radius:99px;border:1px solid rgba(60,44,20,.2);background:rgba(255,255,255,.55);font:600 13px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#5b4a2e}
.eyebrow i{width:8px;height:8px;border-radius:50%;background:${a1};box-shadow:0 0 0 3px ${a1}33}
h1{font-size:64px;line-height:1.05;letter-spacing:-.028em;font-weight:720;margin:20px 0 14px;color:#1f1810}h1 em{font-style:normal;background:linear-gradient(90deg,color-mix(in srgb,${a1} 62%,#1a1208),color-mix(in srgb,${a2} 62%,#1a1208));-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{font-size:23px;line-height:1.35;color:#6b5a40;margin:0}
.mk svg{width:100%;height:100%;display:block}
.brand{position:absolute;display:flex;align-items:center;gap:12px;font-weight:650;font-size:21px;letter-spacing:-.01em;color:#2c2314}.brand svg{width:44px;height:44px}
${css}
</style><div class=bg></div><div class=dots></div><div class=grain></div>${inner}`
const F = (src, x, y, w, h) => `<div class="f" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><div><iframe src="${src}.html"></iframe></div></div>`
const copy = (label, h1, sub, x = 72, y = 60, width = 1200) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${width}px"><span class=eyebrow><i></i>${label}</span><h1>${h1}</h1><p class=sub>${sub}</p></div>`
const brand = (x, y) => `<div class=brand style="left:${x}px;top:${y}px">${LOGO}<span>GitScope</span></div>`

const A = { emerald: ['#19e6a0', '#1ea7ff'], violet: ['#9b6bff', '#ff5fd2'], cyan: ['#27d3ee', '#6a7bff'], amber: ['#ffb62e', '#ff4d6d'], lime: ['#b6f23a', '#19d6a0'], iris: ['#7c8cff', '#c46bff'] }
const scenes = {
  'screenshot-staging': stage(...A.emerald, 1600, 1000, copy('Staging', 'Stage a <em>line</em>, a hunk, or a whole file', 'VS Code’s gutter buttons and right-click choices, inside Orca.') + brand(1330, 60) + F('panel-changes', 72, 285, 420, 665) + F('editor-work', 528, 285, 1000, 665)),
  'screenshot-history': stage(...A.violet, 1600, 1000, copy('History', 'Every commit, <em>one click</em> away', 'A graph, Incoming and Outgoing, and GitLens’s full commit menu.') + brand(1330, 60) + F('editor-commit', 72, 300, 1000, 650) + F('panel-history', 1108, 250, 420, 700)),
  'screenshot-pull-requests': stage(...A.cyan, 1600, 1000, copy('Pull requests', 'Review and merge <em>without leaving</em> Orca', 'The full conversation, reviewers, checks and commits, one tab away.') + brand(1330, 60) + F('panel-prs', 72, 250, 420, 700) + F('editor-pr', 528, 300, 1000, 650)),
  'screenshot-stashes': stage(...A.amber, 1600, 1000, copy('Stashes &amp; worktrees', 'Stashes, <em>the GitLens way</em>', 'Apply or Pop from one prompt. Rename, drop, compare, copy the patch.') + brand(1330, 60) + F('editor-compare', 72, 300, 1000, 650) + F('panel-stash', 1108, 250, 420, 700)),
  'screenshot-menu': stage(...A.lime, 1600, 1000, copy('Source Control menu', 'The full <em>••• menu</em>, and worktrees', 'Pull, push, branch, stash, tags and worktrees, grouped just as in VS Code.') + brand(1330, 60) + F('panel-menu', 72, 250, 420, 700) + F('editor-commit', 528, 300, 1000, 650)),
  'screenshot-light': stage(...A.iris, 1600, 1000, copy('Light &amp; dark', 'Follows <em>Orca’s theme</em>', 'Colours, fonts and radii come from the host, so it never looks out of place.') + brand(1330, 60) + F('panel-changes-light', 72, 285, 420, 665) + F('editor-work-light', 528, 285, 1000, 665))
}
for (const [n, inner] of Object.entries(scenes)) writeFileSync(join(work, n + '.html'), inner)

writeFileSync(join(work, 'cover.html'), stage(...A.iris, 1600, 1000, `
<div class=mk style="position:absolute;left:96px;top:150px;width:150px;height:150px">${LOGO}</div>
<h1 style="position:absolute;left:92px;top:300px;margin:0;font-size:112px;letter-spacing:-.035em">GitScope</h1>
<p class=sub style="position:absolute;left:98px;top:450px;width:480px;font-size:30px">VS Code-style source control, GitLens history and GitHub pull requests, in Orca’s sidebar.</p>
<div style="position:absolute;left:96px;top:690px;width:480px">${['Stage lines & hunks', 'Commit graph', 'Stashes', 'Pull requests', 'Worktrees'].map((t) => `<span class=eyebrow style="margin:0 10px 12px 0;font-size:15px;letter-spacing:.02em;text-transform:none">${t}</span>`).join('')}</div>
${F('editor-work', 800, 170, 760, 680)}${F('panel-changes', 630, 90, 400, 820)}`, '.grain{display:none}'))

writeFileSync(join(work, 'social.html'), stage(...A.iris, 1280, 640, `
<div class=mk style="position:absolute;left:80px;top:90px;width:112px;height:112px">${LOGO}</div>
<h1 style="position:absolute;left:76px;top:210px;margin:0;font-size:96px;letter-spacing:-.035em">GitScope</h1>
<p class=sub style="position:absolute;left:80px;top:340px;width:560px;font-size:30px">Source control, history and pull requests for Orca.</p>
${F('panel-changes', 740, 56, 440, 528)}`))

writeFileSync(join(work, 'icon.html'), `<!doctype html><meta charset=utf-8><style>*{margin:0}html,body{background:transparent}svg{width:512px;height:512px;display:block}</style>${LOGO}`)

const shoot = (name, w, h, out, wait = 5000, transparent = false) => {
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1',
    ...(transparent ? ['--default-background-color=00000000'] : []),
    `--window-size=${w},${h}`, `--virtual-time-budget=${wait}`, `--screenshot=${join(root, 'assets', out)}`, 'file://' + join(work, name + '.html')], { stdio: 'ignore' })
  console.log('wrote assets/' + out)
}
shoot('icon', 512, 512, 'icon.png', 500, true)
shoot('cover', 1600, 1000, 'cover.png')
shoot('social', 1280, 640, 'social-preview.png')
for (const n of Object.keys(scenes)) shoot(n, 1600, 1000, n + '.png')

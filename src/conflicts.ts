// Conflict-marker parsing and resolution, as VS Code's built-in merge-conflict extension does it. Pure: no I/O.
//
// VS Code scans line by line: `<<<<<<<` opens a block, an optional `|||||||` starts the common ancestor, `=======`
// splits, `>>>>>>>` closes. A second `<<<<<<<` before the block closes abandons the scan. Accepting a side replaces
// only the block's own lines, so the changes git merged cleanly around it are kept.

export interface ConflictBlock {
  /** 0-based line of `<<<<<<<` and of `>>>>>>>`, inclusive. */
  start: number
  end: number
  /** Line of `=======`; of `|||||||` when the file has diff3 ancestors. */
  splitter: number
  ancestor: number | null
  /** The text after the markers: usually `HEAD` and the incoming branch or commit. */
  currentLabel: string
  incomingLabel: string
  current: string[]
  base: string[]
  incoming: string[]
}

/**
 * `both` is current then incoming (VS Code's Accept Both); `both-incoming` the other way round (merge editor).
 * `base` is the common ancestor (the merge editor's Ignore / Reset to base), which needs the block's base to be known.
 */
export type Side = 'current' | 'incoming' | 'both' | 'both-incoming' | 'base' | 'combine-incoming' | 'combine-current'

/** What a block becomes in the merge editor: a side, the Result's own hand-edited lines, or null to keep its markers. */
export type Choice = Side | { lines: string[] } | null

/** A block's common-ancestor lines, or null when they are not known (the markers alone usually do not hold them). */
export type BlockBases = (string[] | null)[]

export interface ParsedFile {
  lines: string[]
  /** The line ending the file uses, kept when it is written back. */
  eol: '\n' | '\r\n'
  /** Whether the text ends with a line ending, kept as well. */
  finalEol: boolean
  blocks: ConflictBlock[]
}

const START = '<<<<<<<'
const ANCESTOR = '|||||||'
const SPLIT = '======='
const END = '>>>>>>>'

/** The test VS Code's git extension uses before staging a conflicted file. */
export const MARKER_LINE = /^<{7}\s|^={7}$|^>{7}\s/m

export function hasMarkers(text: string): boolean {
  return MARKER_LINE.test(text.replace(/\r\n/g, '\n'))
}

export function splitLines(text: string): Pick<ParsedFile, 'lines' | 'eol' | 'finalEol'> {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const finalEol = text.endsWith('\n')
  const body = finalEol ? text.slice(0, text.endsWith('\r\n') ? -2 : -1) : text
  const lines = body === '' && !finalEol ? [] : body.split(/\r?\n/)
  return { lines, eol, finalEol }
}

export function parseConflicts(text: string): ParsedFile {
  const file = splitLines(text)
  const blocks: ConflictBlock[] = []
  let open: { start: number; ancestor: number | null; splitter: number | null; currentLabel: string } | null = null
  for (let i = 0; i < file.lines.length; i++) {
    const line = file.lines[i]
    if (line.trim() === '') continue
    if (line.startsWith(START)) {
      // A nested or unterminated start: VS Code stops scanning, and so does this.
      if (open) { open = null; break }
      open = { start: i, ancestor: null, splitter: null, currentLabel: line.slice(START.length).trim() }
    } else if (open && line.startsWith(ANCESTOR) && open.splitter === null && open.ancestor === null) {
      open.ancestor = i
    } else if (open && line === SPLIT && open.splitter === null) {
      open.splitter = i
    } else if (open && line.startsWith(END)) {
      if (open.splitter === null) { open = null; continue }
      const currentEnd = open.ancestor ?? open.splitter
      blocks.push({
        start: open.start,
        end: i,
        splitter: open.splitter,
        ancestor: open.ancestor,
        currentLabel: open.currentLabel,
        incomingLabel: line.slice(END.length).trim(),
        current: file.lines.slice(open.start + 1, currentEnd),
        base: open.ancestor === null ? [] : file.lines.slice(open.ancestor + 1, open.splitter),
        incoming: file.lines.slice(open.splitter + 1, i)
      })
      open = null
    }
  }
  return { ...file, blocks }
}

/** Replace base lines [start, end) with `lines`. */
export interface Hunk { start: number; end: number; lines: string[] }

/**
 * The edits turning `a` into `b`, line by line (Myers' O(ND) diff). Null when they differ in more than `limit`
 * lines, which keeps a pathological pair from running long.
 */
export function diffLines(a: string[], b: string[], limit = 2000): Hunk[] | null {
  // Lines shared at both ends are never part of an edit: trimming them first keeps whole-file diffs cheap.
  let pre = 0
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++
  const n = a.length - pre - suf, m = b.length - pre - suf
  const A = (i: number) => a[pre + i], B = (i: number) => b[pre + i]
  const max = Math.min(n + m, limit)
  const off = max + 1
  const v = new Int32Array(2 * max + 3)
  // Frontier d only spans diagonals -d..d, so that is all each saved copy holds: O(D²) memory in all.
  const trace: Int32Array[] = []
  let found = -1
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1
      let y = x - k
      while (x < n && y < m && A(x) === B(y)) { x++; y++ }
      v[off + k] = x
      if (x >= n && y >= m) { found = d; break }
    }
  }
  if (found < 0) return null
  const ops: ('=' | '-' | '+')[] = []
  let x = n, y = m
  for (let d = found; d > 0; d--) {
    const pv = trace[d], at = (k: number) => pv[k + d + 1], k = x - y
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const px = at(prevK), py = px - prevK
    while (x > px && y > py) { ops.push('='); x--; y-- }
    ops.push(prevK === k + 1 ? '+' : '-')
    x = px; y = py
  }
  while (x > 0 && y > 0) { ops.push('='); x--; y-- }
  ops.reverse()
  const hunks: Hunk[] = []
  let ai = pre, bi = pre, cur: Hunk | null = null
  for (const op of ops) {
    if (op === '=') { cur = null; ai++; bi++; continue }
    if (!cur) { cur = { start: ai, end: ai, lines: [] }; hunks.push(cur) }
    if (op === '-') { ai++; cur.end = ai } else { cur.lines.push(b[bi]); bi++ }
  }
  return hunks
}

/**
 * VS Code's smart Accept Combination: both sides' edits applied to the common ancestor, the `first` side's edit
 * first where both insert at the same place. Null when two edits overlap, as VS Code then does not offer it.
 * VS Code compares characters; this compares whole lines, so edits to different parts of one line do not combine.
 */
export function combine(base: string[], first: string[], second: string[]): string[] | null {
  const a = diffLines(base, first), b = diffLines(base, second)
  if (!a || !b) return null
  const edits = [...a.map((h) => ({ h, o: 0 })), ...b.map((h) => ({ h, o: 1 }))].sort((p, q) => p.h.start - q.h.start || p.o - q.o)
  const out: string[] = []
  let at = 0
  for (const { h } of edits) {
    if (h.start < at) return null
    out.push(...base.slice(at, h.start), ...h.lines)
    at = h.end
  }
  out.push(...base.slice(at))
  return out
}

/** Accept Combination for one block, `combine-incoming` (Incoming's edit first) or `combine-current`; null when it cannot. */
export function combination(block: ConflictBlock, first: 'incoming' | 'current', base: string[] | null | undefined): string[] | null {
  const known = base ?? (block.ancestor !== null ? block.base : null)
  if (!known) return null
  return first === 'incoming' ? combine(known, block.incoming, block.current) : combine(known, block.current, block.incoming)
}

/** The lines a block becomes when one side is taken. */
export function resolution(block: ConflictBlock, side: Side, base?: string[] | null): string[] {
  if (side === 'combine-incoming' || side === 'combine-current') {
    const lines = combination(block, side === 'combine-incoming' ? 'incoming' : 'current', base)
    if (!lines) throw new RangeError('The two sides of this conflict change the same lines, so they cannot be combined.')
    return lines
  }
  if (side === 'base') {
    // A diff3 file carries its ancestor; otherwise it must come from git's stage 1 (see the worker's blockBases).
    const known = base ?? (block.ancestor !== null ? block.base : null)
    if (!known) throw new RangeError('The common ancestor of this conflict is not known.')
    return known
  }
  if (side === 'current') return block.current
  if (side === 'incoming') return block.incoming
  if (side === 'both-incoming') return [...block.incoming, ...block.current]
  return [...block.current, ...block.incoming]
}

/**
 * Resolves blocks of `text`: `which` is one block's index, or `all`. A per-block choice array resolves several
 * blocks differently in one pass (the merge editor's Complete Merge); `null` leaves that block's markers in place.
 */
export function resolve(text: string, which: number | 'all', side: Side): string
export function resolve(text: string, choices: Choice[], bases?: BlockBases): string
export function resolve(text: string, which: number | 'all' | Choice[], side?: Side | BlockBases, bases?: BlockBases): string {
  if (Array.isArray(which)) bases = side as BlockBases | undefined
  const file = parseConflicts(text)
  const pick = (i: number): Choice =>
    Array.isArray(which) ? which[i] ?? null : which === 'all' || which === i ? (side as Side) : null
  if (!Array.isArray(which) && (side === 'base' || side === 'combine-incoming' || side === 'combine-current')) throw new RangeError('Base is chosen per block, with its known ancestor.')
  if (!Array.isArray(which) && which !== 'all' && !file.blocks[which]) throw new RangeError(`No conflict number ${which + 1}.`)
  const out: string[] = []
  let at = 0
  file.blocks.forEach((block, i) => {
    const choice = pick(i)
    if (!choice) return
    out.push(...file.lines.slice(at, block.start), ...(typeof choice === 'object' ? choice.lines : resolution(block, choice, bases?.[i])))
    at = block.end + 1
  })
  out.push(...file.lines.slice(at))
  if (out.length === 0) return ''
  return out.join(file.eol) + (file.finalEol ? file.eol : '')
}

/** One side's whole file (git's stage 2 or 3) as the merge editor shows it, with its conflicts found in it. */
export interface InputView {
  lines: string[]
  /** Per block, the lines [start, end) it covers in `lines`. */
  blocks: [number, number][]
  /** This side's changes against the ancestor outside the conflicts: the non-conflicting changes, [start, end). */
  changes: [number, number][]
}

/**
 * Finds each conflict of the working file in one side's own file. The working file with every block taken from
 * that side differs from the side's file only by the other side's cleanly merged changes, so a line diff between
 * the two lines them up; a block whose lines do not land exactly on its own text fails the whole mapping (null).
 */
export function mapInput(file: ParsedFile, side: 'incoming' | 'current', input: string[], base: string[]): InputView | null {
  if (Math.max(file.lines.length, input.length, base.length) > MAX_ALIGN_LINES) return null
  const taken: string[] = []
  const at: [number, number][] = []
  let pos = 0
  for (const b of file.blocks) {
    taken.push(...file.lines.slice(pos, b.start))
    const start = taken.length
    taken.push(...b[side])
    at.push([start, taken.length])
    pos = b.end + 1
  }
  taken.push(...file.lines.slice(pos))
  const hunks = diffLines(taken, input)
  if (!hunks) return null
  // Where each line of `taken` sits in `input`, for lines the diff kept; a gap position for the rest.
  const where = new Int32Array(taken.length + 1)
  let ti = 0, ii = 0
  for (const h of hunks) {
    for (; ti < h.start; ti++, ii++) where[ti] = ii
    for (; ti < h.end; ti++) where[ti] = -1
    ii += h.lines.length
  }
  for (; ti < taken.length; ti++, ii++) where[ti] = ii
  where[taken.length] = input.length
  const blocks: [number, number][] = []
  for (let i = 0; i < at.length; i++) {
    const [s, e] = at[i]
    // An empty side has no lines of its own: it sits just before the line after it, or else just after the one before.
    const start = e > s ? where[s] : where[s] >= 0 ? where[s] : s === 0 ? 0 : where[s - 1] < 0 ? -1 : where[s - 1] + 1
    if (start < 0) return null
    const lines = file.blocks[i][side]
    for (let k = 0; k < lines.length; k++) if (input[start + k] !== lines[k] || where[s + k] !== start + k) return null
    blocks.push([start, start + lines.length])
  }
  const changes: [number, number][] = []
  const own = diffLines(base, input)
  if (!own) return { lines: input, blocks, changes }
  let shift = 0
  for (const h of own) {
    const s = h.start + shift, e = s + h.lines.length
    shift += h.lines.length - (h.end - h.start)
    // Overlapping a conflict (or, for an empty range on either side, touching one) makes it part of that conflict.
    const inBlock = blocks.some(([bs, be]) => (s < be && e > bs) || ((s === e || bs === be) && s <= be && e >= bs))
    if (inBlock) continue
    changes.push([s, e])
  }
  return { lines: input, blocks, changes }
}

/** Files longer than this are not lined up line by line: the merge editor keeps its merged view for them. */
export const MAX_ALIGN_LINES = 100_000

/** For each line of `side`, the ancestor line it is unchanged from, or -1. */
function sideToBase(base: string[], side: string[]): Int32Array | null {
  const hunks = diffLines(base, side)
  if (!hunks) return null
  const toBase = new Int32Array(side.length).fill(-1)
  let bi = 0, si = 0
  for (const h of hunks) {
    for (; bi < h.start; bi++, si++) toBase[si] = bi
    bi = h.end; si += h.lines.length
  }
  for (; bi < base.length; bi++, si++) toBase[si] = bi
  return toBase
}

/** The ancestor lines [start, end) that side lines [s, e) replace: bounded by the unchanged lines around them. */
function baseSpan(toBase: Int32Array, baseLength: number, s: number, e: number): [number, number] | null {
  const start = s === 0 ? 0 : toBase[s - 1] < 0 ? -1 : toBase[s - 1] + 1
  const end = e === toBase.length ? baseLength : toBase[e]
  return start < 0 || end < 0 || end < start ? null : [start, end]
}

/**
 * Each block's ancestor from both sides' own files: the ancestor lines between the unchanged lines around the
 * block, which both sides must agree on (null where they do not). For blocks git's re-merge shaped differently.
 */
export function basesFromInputs(file: ParsedFile, base: string[], ours: string[], theirs: string[]): BlockBases {
  const none = file.blocks.map(() => null)
  if (Math.max(file.lines.length, base.length, ours.length, theirs.length) > MAX_ALIGN_LINES) return none
  const cur = mapInput(file, 'current', ours, base), inc = mapInput(file, 'incoming', theirs, base)
  const oMap = cur && sideToBase(base, ours), tMap = inc && sideToBase(base, theirs)
  if (!cur || !inc || !oMap || !tMap) return none
  return file.blocks.map((_, i) => {
    const a = baseSpan(oMap, base.length, ...cur.blocks[i]), b = baseSpan(tMap, base.length, ...inc.blocks[i])
    return a && b && a[0] === b[0] && a[1] === b[1] ? base.slice(a[0], a[1]) : null
  })
}

/** VS Code's tooltip for each conflicted status. */
export const CONFLICT_KINDS: Record<string, string> = {
  UU: 'Both Modified',
  AA: 'Both Added',
  DD: 'Both Deleted',
  AU: 'Added By Us',
  UA: 'Added By Them',
  DU: 'Deleted By Us',
  UD: 'Deleted By Them'
}

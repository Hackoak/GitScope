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
export type Side = 'current' | 'incoming' | 'both' | 'both-incoming' | 'base'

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

/** The lines a block becomes when one side is taken. */
export function resolution(block: ConflictBlock, side: Side, base?: string[] | null): string[] {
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
export function resolve(text: string, choices: (Side | null)[], bases?: BlockBases): string
export function resolve(text: string, which: number | 'all' | (Side | null)[], side?: Side | BlockBases, bases?: BlockBases): string {
  if (Array.isArray(which)) bases = side as BlockBases | undefined
  const file = parseConflicts(text)
  const pick = (i: number): Side | null =>
    Array.isArray(which) ? which[i] ?? null : which === 'all' || which === i ? (side as Side) : null
  if (!Array.isArray(which) && side === 'base') throw new RangeError('Base is chosen per block, with its known ancestor.')
  if (!Array.isArray(which) && which !== 'all' && !file.blocks[which]) throw new RangeError(`No conflict number ${which + 1}.`)
  const out: string[] = []
  let at = 0
  file.blocks.forEach((block, i) => {
    const choice = pick(i)
    if (!choice) return
    out.push(...file.lines.slice(at, block.start), ...resolution(block, choice, bases?.[i]))
    at = block.end + 1
  })
  out.push(...file.lines.slice(at))
  if (out.length === 0) return ''
  return out.join(file.eol) + (file.finalEol ? file.eol : '')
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

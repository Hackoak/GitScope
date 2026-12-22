// The conflict parser and resolver, against the shapes git writes.
import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { combine, diffLines, hasMarkers, mapInput, parseConflicts, resolve } from './conflicts'

const TWO = [
  'top',
  '<<<<<<< HEAD',
  'mine 1',
  'mine 2',
  '=======',
  'theirs 1',
  '>>>>>>> topic',
  'middle (merged cleanly)',
  '<<<<<<< HEAD',
  'mine b',
  '=======',
  '>>>>>>> topic',
  'bottom',
  ''
].join('\n')

test('finds each block with its labels, sides and line numbers', () => {
  const { blocks } = parseConflicts(TWO)
  assert.equal(blocks.length, 2)
  assert.deepEqual(blocks[0], { start: 1, end: 6, splitter: 4, ancestor: null, currentLabel: 'HEAD', incomingLabel: 'topic', current: ['mine 1', 'mine 2'], base: [], incoming: ['theirs 1'] })
  assert.deepEqual([blocks[1].current, blocks[1].incoming], [['mine b'], []])
})

test('accepting a side replaces only that block and keeps the cleanly merged lines around it', () => {
  assert.equal(resolve(TWO, 0, 'incoming'), 'top\ntheirs 1\nmiddle (merged cleanly)\n<<<<<<< HEAD\nmine b\n=======\n>>>>>>> topic\nbottom\n')
  assert.equal(resolve(TWO, 'all', 'current'), 'top\nmine 1\nmine 2\nmiddle (merged cleanly)\nmine b\nbottom\n')
  assert.equal(resolve(TWO, 'all', 'both'), 'top\nmine 1\nmine 2\ntheirs 1\nmiddle (merged cleanly)\nmine b\nbottom\n')
  assert.equal(resolve(TWO, ['both-incoming', 'current']), 'top\ntheirs 1\nmine 1\nmine 2\nmiddle (merged cleanly)\nmine b\nbottom\n')
  // An empty side removes the block entirely, as VS Code does for a newline-only side.
  assert.equal(resolve(TWO, 1, 'incoming'), TWO.replace('<<<<<<< HEAD\nmine b\n=======\n>>>>>>> topic\n', ''))
  assert.equal(resolve(TWO, [null, 'current']), TWO.replace('<<<<<<< HEAD\nmine b\n=======\n>>>>>>> topic\n', 'mine b\n'))
  assert.throws(() => resolve(TWO, 5, 'current'), /No conflict number 6/)
})

test('reads diff3 ancestors, keeps CRLF and a missing final newline', () => {
  const diff3 = '<<<<<<< ours\r\na\r\n||||||| base\r\no\r\n=======\r\nb\r\n>>>>>>> theirs'
  const { blocks, eol, finalEol } = parseConflicts(diff3)
  assert.deepEqual([blocks[0].current, blocks[0].base, blocks[0].incoming, blocks[0].ancestor, eol, finalEol], [['a'], ['o'], ['b'], 2, '\r\n', false])
  assert.equal(resolve(diff3, 0, 'both'), 'a\r\nb')
})

test('stops at a start marker inside an open block, as VS Code does, and ignores a block with no divider', () => {
  assert.equal(parseConflicts('<<<<<<< a\nx\n<<<<<<< b\ny\n=======\nz\n>>>>>>> c\n').blocks.length, 0)
  assert.equal(parseConflicts('<<<<<<< a\nx\n>>>>>>> c\n').blocks.length, 0)
})

test('spots markers with VS Code\'s own test, not a lone row of equals signs in a Markdown heading', () => {
  assert.ok(hasMarkers('a\n<<<<<<< HEAD\n'))
  assert.ok(hasMarkers('a\r\n=======\r\n'))
  assert.equal(hasMarkers('Title\n========\ntext <<<<<<<x\n'), false)
})

test('diffLines turns one list into the other, as hunks against the first', () => {
  const a = ['a', 'b', 'c', 'd', 'e'], b = ['a', 'B', 'c', 'e', 'f']
  const hunks = diffLines(a, b)!
  const out: string[] = []
  let at = 0
  for (const h of hunks) { out.push(...a.slice(at, h.start), ...h.lines); at = h.end }
  out.push(...a.slice(at))
  assert.deepEqual(out, b)
  assert.deepEqual(diffLines(a, a), [])
  assert.deepEqual(diffLines([], ['x']), [{ start: 0, end: 0, lines: ['x'] }])
})

test('combine applies both sides to the ancestor, and refuses edits that overlap, as VS Code\'s smart combination', () => {
  const base = ['one', 'two', 'three']
  // Different lines changed: both edits land.
  assert.deepEqual(combine(base, ['ONE', 'two', 'three'], ['one', 'two', 'THREE']), ['ONE', 'two', 'THREE'])
  // The same line changed both ways: not combinable.
  assert.equal(combine(base, ['one', 'TWO', 'three'], ['one', 'deux', 'three']), null)
  // Both insert at the same place: allowed, and the first side's insertion comes first (order is relevant).
  assert.deepEqual(combine(base, ['one', 'a', 'two', 'three'], ['one', 'b', 'two', 'three']), ['one', 'a', 'b', 'two', 'three'])
  assert.deepEqual(combine(base, ['one', 'b', 'two', 'three'], ['one', 'a', 'two', 'three']), ['one', 'b', 'a', 'two', 'three'])
})

test('Complete Merge writes a combination and hand-edited lines, and refuses a combination that cannot be made', () => {
  const text = ['<<<<<<< HEAD', 'one', 'TWO', '||||||| base', 'one', 'two', '=======', 'ONE', 'two', '>>>>>>> topic', 'mid',
    '<<<<<<< HEAD', 'x1', '||||||| base', 'x', '=======', 'x2', '>>>>>>> topic', ''].join('\n')
  assert.equal(resolve(text, ['combine-incoming', { lines: ['edited', 'by hand'] }]), 'ONE\nTWO\nmid\nedited\nby hand\n')
  assert.throws(() => resolve(text, [null, 'combine-current']), /cannot be combined/)
})

test('mapInput finds a conflict whose side is empty, and refuses a file that does not line up', () => {
  // Incoming deleted the conflicting line; main also changed `a` cleanly, which Incoming's own file does not have.
  const file = parseConflicts(['A main', '<<<<<<< HEAD', 'x main', '=======', '>>>>>>> topic', 'z', ''].join('\n'))
  const view = mapInput(file, 'incoming', ['a', 'z', 'tail'], ['a', 'x', 'z'])!
  assert.deepEqual(view.blocks, [[1, 1]])
  // Its deletion of x is the conflict; adding `tail` is its own clean change.
  assert.deepEqual(view.changes, [[2, 3]])
  assert.equal(mapInput(file, 'current', ['something', 'else'], ['a', 'x', 'z']), null)
})

test('the inline editor marks conflicts exactly as the worker parses them', () => {
  // The editor re-scans the text as it is typed, with its own copy of parseConflicts: both must agree on every shape.
  const html = readFileSync(join(process.cwd(), 'editor', 'commit-diff.html'), 'utf8')
  const mark = html.match(/const CX_MARK = \{[^}]*\}/)![0]
  const fn = html.slice(html.indexOf('function cxParseMarkers('), html.indexOf('\nconst cxInline'))
  const editorParse = new Function(`${mark}\n${fn}\nreturn cxParseMarkers`)() as (lines: string[]) => unknown[]
  const shapes = [
    TWO,
    ['a', '<<<<<<< HEAD', 'x', '||||||| base', 'o', '=======', 'y', '>>>>>>> b', 'z'].join('\n'),
    ['<<<<<<< HEAD', 'x', '<<<<<<< again', '=======', 'y', '>>>>>>> b'].join('\n'),
    ['<<<<<<< HEAD', 'x', '>>>>>>> b', '<<<<<<< HEAD', '', '=======', '', '>>>>>>> c'].join('\n'),
    ['# Title', '=======', 'text'].join('\n'),
    ['<<<<<<< HEAD', '=======', '>>>>>>> b'].join('\n'),
    ''
  ]
  for (const text of shapes) {
    const worker = parseConflicts(text)
    assert.deepEqual(JSON.parse(JSON.stringify(editorParse(worker.lines))), JSON.parse(JSON.stringify(worker.blocks)), text)
  }
})

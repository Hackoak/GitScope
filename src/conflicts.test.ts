// The conflict parser and resolver, against the shapes git writes.
import { assert, test } from 'orca/testing'
import { hasMarkers, parseConflicts, resolve } from './conflicts'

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

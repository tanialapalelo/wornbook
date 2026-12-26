import { expect, test } from 'vitest'
import { clean, merge } from './drafts'

test('a note is cleaned the way the server does it', () => {
  expect(clean('  a\u000bb\u0000\n\tc  ')).toBe('ab\n\tc')
  expect(clean('👩‍💻 ok \ud83d')).toBe('👩‍💻 ok')
})

test('two versions of a note keep every word', () => {
  expect(merge('lunch and rain', 'lunch', 'lunch with Sari')).toBe('lunch with Sari\nand rain')
  expect(merge('rain', '', 'lunch')).toBe('lunch\nrain')
  expect(merge('lunch and rain', '', 'lunch')).toBe('lunch and rain') // the first half arrived, its answer did not
  expect(merge('', 'lunch', 'lunch with Sari')).toBe('lunch with Sari')
  expect(merge('mine', 'gone', '')).toBe('mine')
})

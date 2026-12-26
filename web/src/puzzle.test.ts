import { createHash } from 'node:crypto'
import { expect, test } from 'vitest'
import { enough, solve } from './puzzle'

test('counts the zero bits', () => {
  expect(enough(new Uint8Array([0, 0, 255]), 16)).toBe(true)
  expect(enough(new Uint8Array([0, 1, 0]), 16)).toBe(false)
  expect(enough(new Uint8Array([0, 0x0f]), 12)).toBe(true)
  expect(enough(new Uint8Array([0, 0x1f]), 12)).toBe(false)
})

test('the answer is one the server accepts', async () => {
  const answer = await solve('teka-teki', 10)
  expect(createHash('sha256').update(`teka-teki.${answer}`).digest().readUInt16BE() >> 6).toBe(0)
})

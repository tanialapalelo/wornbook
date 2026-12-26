import { afterEach, expect, test, vi } from 'vitest'
import { colourWord, coloursOf, splitColours } from './colours'
import { brief, many, nameOf, occasionKey } from './lang'

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

test('English unless Indonesian was chosen', async () => {
  expect(many(1, 'baju', 'piece')).toBe('1 piece')
  expect(many(2, 'baju', 'piece')).toBe('2 pieces')
  expect(nameOf({ name: 'Rok plisket', sample: true })).toBe('Pleated skirt')
  expect(nameOf({ name: 'Rok plisket' })).toBe('Rok plisket') // her own names are never changed
  expect(occasionKey('office')).toBe('kantor')
  expect(occasionKey('arisan')).toBe('arisan')
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: () => 'id' })
  const id = await import('./lang')
  expect(id.t('Simpan', 'Save')).toBe('Simpan')
  expect(id.many(2, 'baju', 'piece')).toBe('2 baju')
  expect(id.occasionKey('office')).toBe('office')
})

test('colours are split also when written the old way', () => {
  expect(splitColours('biru putih')).toEqual(['biru', 'putih'])
  expect(splitColours('biru tua, merah muda')).toEqual(['biru tua', 'merah muda'])
  expect(splitColours('cokelat abu')).toEqual(['cokelat', 'abu'])
  expect(splitColours('hijau lumut')).toEqual(['hijau lumut'])
  expect(splitColours('Navy, abu-abu')).toEqual(['biru tua', 'abu'])
  expect(splitColours('coklat muda putih')).toEqual(['cokelat muda', 'putih'])
  expect(splitColours('')).toEqual([])
  expect(colourWord('biru tua')).toBe('navy')
})

test('colours on a photo', () => {
  const pixels = (...parts: [number, number, number, number][]) => new Uint8ClampedArray(parts.flatMap(p => Array.from({ length: 50 }, () => p).flat()))
  expect(coloursOf(pixels([25, 38, 70, 255], [245, 245, 243, 255], [0, 200, 0, 0])).map(c => c.id).sort()).toEqual(['biru tua', 'putih'])
  expect(coloursOf(pixels([190, 30, 40, 255]))[0]).toEqual({ id: 'merah', hex: '#be1e28' })
  expect(coloursOf(new Uint8ClampedArray(40))).toEqual([])
})

test('a long name beside a garment ends at a whole word', () => {
  expect(brief('Yellow jacket')).toBe('Yellow jacket')
  expect(brief('funny plaid jacket for my long journey')).toBe('funny plaid jacket for my…')
  expect(brief('x'.repeat(40))).toBe(`${'x'.repeat(26)}…`)
})

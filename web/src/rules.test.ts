import { expect, test } from 'vitest'
import type { Item, Kind } from './api'
import { isComplete, putOn, shuffle, toOutfit, useCount } from './rules'

let id = 0
const item = (type: Kind, more: Partial<Item> = {}): Item =>
  ({ id: ++id, name: type + id, type, color: '', occasions: ['kantor'], fit: 'muat', sample: false, width: 1, height: 1, ...more })
const tops = [item('atasan'), item('atasan'), item('atasan')]
const [skirt, trousers] = [item('bawahan'), item('bawahan')]
const dress = item('terusan'), coat = item('luaran'), shoes = item('sepatu')
const all = [...tops, skirt, trousers, dress, coat, shoes]

test('a dress and separates replace each other', () => {
  const o = putOn(putOn(putOn({}, tops[0]!), skirt), shoes)
  expect(isComplete(o)).toBe(true)
  const d = putOn(o, dress)
  expect(Object.keys(d).sort()).toEqual(['sepatu', 'terusan'])
  expect(isComplete(d)).toBe(true)
  expect(isComplete(putOn(d, skirt))).toBe(false)
})

test('a shuffle is complete, suits the occasion and is never tight', () => {
  const wrong = [item('atasan', { fit: 'sempit' }), item('bawahan', { occasions: ['santai'] }), item('terusan', { fit: 'sempit' })]
  let o = {}
  for (let i = 0; i < 300; i++) {
    o = shuffle([...all, ...wrong], o, {}, 'kantor', new Map())
    expect(isComplete(o)).toBe(true)
    for (const w of wrong) expect(Object.values(o)).not.toContain(w)
  }
})

test('pins stay, also against a dress', () => {
  let o = toOutfit([tops[1]!.id, skirt.id, coat.id], all)
  for (let i = 0; i < 100; i++) {
    o = shuffle(all, o, { atasan: true, luaran: true }, 'kantor', new Map())
    expect(o.atasan).toBe(tops[1])
    expect(o.luaran).toBe(coat)
    expect(o.terusan).toBeUndefined()
  }
})

test('what was worn least comes first', () => {
  const used = useCount([[tops[0]!.id, skirt.id], [tops[1]!.id, skirt.id], [], [], []], 2)
  for (let i = 0; i < 50; i++) {
    const o = shuffle(all.filter(i => i !== dress), {}, {}, 'kantor', used)
    expect(o.atasan).toBe(tops[2])
    expect(o.bawahan).toBe(trousers)
  }
  expect(useCount([[1], [1]], 1).get(1)).toBe(1)
})

test('an empty wardrobe gives an empty outfit', () => {
  expect(shuffle([], {}, {}, '', new Map())).toEqual({})
})

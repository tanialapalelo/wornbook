import { expect, test } from 'vitest'
import type { Item, Kind } from './api'
import { ACCESSORIES, fill, isFull, renew, slotWith, kindFrom, heading, isComplete, label, putOn, shuffle, toOutfit, useCount, occasionFor, occasionsOf, REST, suits } from './rules'

let id = 0
const item = (type: Kind, more: Partial<Item> = {}): Item =>
  ({ id: ++id, name: type + id, type, color: '', occasions: ['kantor'], fit: 'muat', sample: false, washing: false, photo: 0, width: 1, height: 1, ...more })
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

test('changing a dress for a skirt brings a top along', () => {
  const o = fill(putOn({ terusan: dress }, skirt), all, { atasan: tops[1] }, 'kantor')
  expect(o).toEqual({ atasan: tops[1], bawahan: skirt })
  expect(fill({ bawahan: skirt }, all, {}, 'kantor').atasan).toBe(tops[0])
  expect(fill({ bawahan: skirt }, [skirt], {}, 'kantor')).toEqual({ bawahan: skirt })
  expect(fill({ terusan: dress }, all, {}, 'kantor')).toEqual({ terusan: dress })
})

test('a dress worn this week waits while there are tops left', () => {
  for (const r of [0, 0.3, 0.6, 0.99]) {
    expect(shuffle(all, {}, {}, 'kantor', new Map([[dress.id, 1]]), () => r).terusan).toBeUndefined()
  }
})

test('own occasions come after the first three and leave with their last garment', () => {
  const own = item('atasan', { occasions: ['santai', 'olahraga', 'arisan'] })
  expect(occasionsOf([own, dress])).toEqual(['kantor', 'santai', 'kondangan', 'arisan', 'olahraga'])
  expect(occasionsOf([dress])).toEqual(['kantor', 'santai', 'kondangan'])
})

test('accessories come along when they suit, one of each kind', () => {
  const extra = ACCESSORIES.flatMap(k => [item(k), item(k, { occasions: ['santai'] })])
  let o = {}
  const seen = new Set<Kind>()
  for (let i = 0; i < 200; i++) {
    const next = shuffle([...all, ...extra], o, {}, 'kantor', new Map())
    expect(isComplete(next)).toBe(true)
    expect(next.tas && next.kerudung).toBeTruthy()
    expect(next.topi).toBeUndefined() // not on top of a headscarf
    for (const k of ACCESSORIES) if (next[k]) { seen.add(k); expect(next[k].occasions).toContain('kantor') }
    o = next
  }
  expect([...seen].sort()).toEqual(['kerudung', 'perhiasan', 'sabuk', 'tas'])
  const hat = extra.find(i => i.type === 'topi')!
  expect(shuffle([...all, ...extra], { topi: hat }, { topi: true }, 'kantor', new Map())).toMatchObject({ topi: hat })
  expect(shuffle([...all, ...extra], { topi: hat }, { topi: true }, 'kantor', new Map()).kerudung).toBeUndefined()
})

test('the name gives the kind away', () => {
  const names = { 'Tas kecil hitam': 'tas', ' ikat pinggang cokelat': 'sabuk', 'Jam tangan': 'perhiasan', 'Rok plisket': 'bawahan', 'Kaos putih': 'atasan', Gamis: 'terusan', 'Pashmina krem': 'kerudung',
    'Sendal jepit': 'sepatu', 'High heels hitam': 'sepatu', 'Slip on': 'sepatu', 'Jas hitam': 'luaran', 'Denim jacket': 'luaran', 'Jeans jacket': 'luaran', 'Crop cardigan': 'luaran',
    'Long dress': 'terusan', 'Batik dress hijau': 'terusan', 'Midi skirt': 'bawahan', Handbag: 'tas', 'Shoulder bag': 'tas', 'Kemeja jeans': 'atasan', 'Celana jeans': 'bawahan',
    'Striped shirt': 'atasan', 'Blue jeans': 'bawahan', 'Navy blazer': 'luaran', 'Gold earrings': 'perhiasan', 'Red belt': 'sabuk', Scarf: 'kerudung', 'White T-shirt': 'atasan',
    'White dress shirt': 'atasan', 'Black dress pants': 'bawahan', 'Trousers with pleats': 'bawahan', 'Brown dress shoes': 'sepatu', Sundress: 'terusan', Pumps: 'sepatu',
    'Peci hitam': 'topi', 'Baju koko putih': 'atasan', 'Dasi biru': 'perhiasan', glasses: 'perhiasan', 'Brown sunglasses': 'perhiasan', 'Kacamata hitam': 'perhiasan', 'Navy tie': 'perhiasan', 'Tie dye shirt': 'atasan', 'Beige chinos': 'bawahan', 'Grey suit': 'luaran', 'Swimsuit jacket': 'luaran', 'Brown oxfords': 'sepatu', 'Oxford shirt': 'atasan' }
  for (const [name, kind] of Object.entries(names)) expect(kindFrom(name)).toBe(kind)
  expect(kindFrom('Rokok')).toBeUndefined()
  expect(kindFrom('Biru')).toBeUndefined()
  expect(kindFrom('Sarung tangan')).toBeUndefined()
})

test('a top that became a dress leaves no trousers under it', () => {
  expect(toOutfit([dress.id, skirt.id], all)).toEqual({ terusan: dress })
})

test('labels', () => {
  expect(['di rumah', 'wfh', 'kantor', 'arisan'].map(label)).toEqual(['At home', 'WFH', 'Office', 'Arisan'])
  expect(heading('Monday', 'kantor')).toBe('Monday, office')
})

test('a purpose nothing suits any more offers everything', () => {
  expect(occasionFor('kantor', [])).toBe('kantor')
  expect(occasionFor('olahraga', [])).toBe('')
  expect(occasionFor('olahraga', [item('atasan', { occasions: ['olahraga'] })])).toBe('olahraga')
  expect(occasionFor(REST, all)).toBe('')
})

test('clothes in the wash are not offered', () => {
  const clean = item('atasan'), dirty = item('atasan', { washing: true })
  expect([clean, dirty].map(i => suits(i, ''))).toEqual([true, false])
})

test('jewellery and a second bag come along, and a pressed one is swapped', () => {
  const j = Array.from({ length: 5 }, () => item('perhiasan')), bags = [item('tas'), item('tas')], hats = [item('topi'), item('topi')]
  let o = j.slice(0, 4).reduce((o, i) => putOn(o, i), putOn(putOn({}, tops[0]!), skirt))
  expect(isFull(o, 'perhiasan')).toBe(true)
  expect(Object.values(putOn(o, j[4]!, slotWith(o, j[1]!.id))).filter(i => i.type === 'perhiasan')).toEqual([j[0], j[4], j[2], j[3]])
  o = putOn(putOn(putOn(putOn(o, bags[0]!), bags[1]!), hats[0]!), hats[1]!)
  expect([o.tas, o['tas-2'], o.topi]).toEqual([bags[0], bags[1], hats[1]])
  const all = [...tops, skirt, ...j, ...bags, ...hats], ids = Object.values(o).map(i => i.id)
  expect(Object.values(toOutfit(ids, all)).map(i => i.id).sort()).toEqual([...ids].sort())
  // Taking one off or changing its kind leaves the others where they are.
  delete o['perhiasan-2']
  expect(renew(o, all)).toEqual(o)
  expect(renew(o, all.map(i => (i === j[2] ? { ...i, type: 'sabuk' as const } : i)))).toMatchObject({ perhiasan: j[0], 'perhiasan-4': j[3], sabuk: { id: j[2]!.id } })
  for (let n = 0; n < 50; n++) {
    const next = shuffle([...all, item('tas')], o, { 'tas-2': true, 'perhiasan-4': true }, 'kantor', new Map())
    expect(Object.values(next).filter(i => ['tas', 'perhiasan'].includes(i.type)).map(i => i.id).sort()).toEqual([bags[1]!.id, j[3]!.id].sort())
  }
})

// The rules of the game, without any screen: what can be worn together, what
// suits the occasion, and how a shuffle picks.
import { lang, occasionWord, t } from './lang'
import type { Item, Kind, Occasion, Purpose } from './api'

export const DAYS = lang === 'en' ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] : ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']
/** The purpose of a day that needs no outfit. */
export const REST: Purpose = '-'
/** Never needed in an outfit. */
export const ACCESSORIES: Kind[] = ['tas', 'kerudung', 'perhiasan', 'topi', 'sabuk']
export const KINDS: Kind[] = ['luaran', 'atasan', 'bawahan', 'terusan', 'sepatu', ...ACCESSORIES]
/** A place in an outfit. Every kind has one; earrings go with a watch, and a tote with a clutch. */
export type Slot = Kind | 'tas-2' | 'perhiasan-2' | 'perhiasan-3' | 'perhiasan-4'
export const SLOTS: Slot[] = [...KINDS, 'tas-2', 'perhiasan-2', 'perhiasan-3', 'perhiasan-4']
export const kindOf = (s: Slot) => s.split('-')[0] as Kind
export const slotsOf = (k: Kind) => SLOTS.filter(s => kindOf(s) === k)
export type Outfit = Partial<Record<Slot, Item>>
export type Pins = Partial<Record<Slot, boolean>>

export const slotWith = (o: Outfit, id: number) => SLOTS.find(s => o[s]?.id === id)
/** Whether everything of this kind that can be worn at once is on. */
export const isFull = (o: Outfit, k: Kind) => slotsOf(k).every(s => o[s])
const free = (o: Outfit, k: Kind) => { const all = slotsOf(k); return all.find(s => !o[s]) ?? all.at(-1)! }

/**
 * Putting an item on, in the given place or else in a free one: a dress
 * replaces top and bottom, and the other way round.
 */
export function putOn(outfit: Outfit, item: Item, at?: Slot): Outfit {
  const next = { ...outfit, [at && kindOf(at) === item.type ? at : free(outfit, item.type)]: item }
  if (item.type === 'terusan') {
    delete next.atasan
    delete next.bawahan
  }
  if (item.type === 'atasan' || item.type === 'bawahan') delete next.terusan
  return next
}

/**
 * Replaces what putting something on left open: a skirt instead of a dress
 * needs a top again. The piece worn before comes back if it can.
 */
export function fill(outfit: Outfit, items: Item[], before: Outfit, occasion: Occasion | ''): Outfit {
  const next = { ...outfit }
  if (next.terusan) return next
  for (const k of ['atasan', 'bawahan'] as const) {
    const pool = items.filter(i => i.type === k && suits(i, occasion))
    next[k] ??= pool.find(i => i.id === before[k]?.id) ?? pool[0]
    if (!next[k]) delete next[k]
  }
  return next
}

export const isComplete = (o: Outfit) => !!o.terusan || (!!o.atasan && !!o.bawahan)

/** The occasions everyone starts with. */
export const OCCASIONS = ['kantor', 'santai', 'kondangan'] as const
/** All occasions: the first three, and every other one some garment suits. */
export const occasionsOf = (items: Item[]): Occasion[] =>
  [...OCCASIONS, ...[...new Set(items.flatMap(i => i.occasions))].filter(o => !(OCCASIONS as readonly string[]).includes(o)).sort()]
/** Capitals for what is read letter by letter: WFH. */
export const label = (o: Occasion) => {
  const word = occasionWord(o)
  return /^wf[aho]$/.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)
}
/** The heading of a day: "Monday, office". */
export const heading = (day: string, o: Occasion) => t(`${day} ${['kantor', 'kondangan', 'pesta'].includes(o) ? 'ke ' : ''}${o}`, `${day}, ${/^wf/.test(o) ? label(o) : occasionWord(o)}`)

/** The clothes to offer for a purpose: an occasion nothing suits any more means all of them. */
export const occasionFor = (p: Purpose, items: Item[]): Occasion | '' => (occasionsOf(items).includes(p) ? p : '')

export const suits = (i: Item, occasion: Occasion | '') =>
  i.fit !== 'sempit' && !i.washing && (!occasion || i.occasions.includes(occasion))

/** On how many other days each item is already planned. */
export function useCount(week: number[][], exceptDay: number): Map<number, number> {
  const n = new Map<number, number>()
  week.forEach((ids, day) => {
    if (day !== exceptDay) for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1)
  })
  return n
}

export function toOutfit(ids: number[], items: Item[]): Outfit {
  const o: Outfit = {}
  for (const i of items) if (ids.includes(i.id)) o[free(o, i.type)] = i
  return settle(o)
}

/** The same outfit after the wardrobe changed: every piece keeps its place. */
export function renew(outfit: Outfit, items: Item[]): Outfit {
  const o: Outfit = {}, moved: Item[] = []
  for (const s of SLOTS) {
    const i = items.find(i => i.id === outfit[s]?.id)
    if (i?.type === kindOf(s)) o[s] = i
    else if (i) moved.push(i)
  }
  for (const i of moved) o[free(o, i.type)] = i
  return settle(o)
}

/** A garment that became a dress after the outfit was saved leaves no trousers under it. */
const settle = (o: Outfit) => (o.terusan ? putOn(o, o.terusan) : o)

/**
 * A new outfit for the occasion. Pinned pieces stay. Clothes worn least this
 * week come first, and what is on now comes back only if nothing else suits.
 * "coat" is how likely it adds outerwear: the weather decides that.
 */
export function shuffle(items: Item[], now: Outfit, pins: Pins, occasion: Occasion | '', used: Map<number, number>, random = Math.random, coat = 0.5): Outfit {
  const pool = (k: Kind) => items.filter(i => i.type === k && suits(i, occasion))
  const pick = (k: Kind): Item | undefined => {
    const all = pool(k)
    const fresh = all.filter(i => i.id !== now[k]?.id)
    const from = fresh.length ? fresh : all
    const least = Math.min(...from.map(i => used.get(i.id) ?? 0))
    const best = from.filter(i => (used.get(i.id) ?? 0) === least)
    return best[Math.floor(random() * best.length)]
  }

  // Dresses and tops compete for the same place, so the least worn go first there too.
  const tops = pool('bawahan').length ? pool('atasan') : []
  const seldom = Math.min(...[...tops, ...pool('terusan')].map(i => used.get(i.id) ?? 0))
  const count = (from: Item[]) => from.filter(i => (used.get(i.id) ?? 0) === seldom).length
  const separates = count(tops), dresses = count(pool('terusan'))
  let dress: boolean
  if (pins.terusan && now.terusan) dress = true
  else if ((pins.atasan && now.atasan) || (pins.bawahan && now.bawahan)) dress = false
  else dress = dresses > 0 && random() * (dresses + separates) < dresses

  const next: Outfit = {}
  const kept = SLOTS.filter(s => pins[s] && now[s])
  for (const s of kept) next[s] = now[s]
  const wear = (k: Kind) => {
    if (kept.some(s => kindOf(s) === k)) return
    const i = pick(k)
    if (i) next[k] = i
  }
  if (dress) wear('terusan')
  else {
    wear('atasan')
    wear('bawahan')
  }
  const maybe = (k: Kind, chance = 0.5) => { if (random() < chance) wear(k) }
  maybe('luaran', coat)
  wear('sepatu')
  // Who owns headscarves or bags usually wears one; the rest is for variety.
  wear('tas')
  if (!next.topi) wear('kerudung')
  maybe('perhiasan')
  maybe('sabuk')
  if (!next.kerudung) maybe('topi')
  return next
}

const WORDS: [Kind, RegExp][] = [
  // Two-word names first: "tas pinggang" is a bag, "jam tangan" is not a top.
  ['tas', /^(tas|handbag|totebag|tote|clutch|ransel|backpack|dompet|pouch|sling)\b/],
  ['sabuk', /^(sabuk|ikat pinggang|belt|obi)\b/],
  ['kerudung', /^(kerudung|jilbab|hijab|pashmina|bergo|khimar|selendang|syal|scarf)\b/],
  ['perhiasan', /^(perhiasan|anting|kalung|gelang|cincin|bros|jam|kaca ?mata|liontin|dasi|manset)\b/],
  ['topi', /^(topi|bucket hat|baret|beanie|kupluk|peci|kopiah|songkok|blangkon)\b/],
  ['sepatu', /^(sepatu|sneakers?|sandal|heels?|flat ?shoes|loafers?|boots?|wedges|selop|sendal|pantofel|slip ?on|derby|brogues?)\b/],
  ['terusan', /^(terusan|dress|gaun|gamis|jumpsuit|daster|abaya|kaftan)\b/],
  ['luaran', /^(luaran|blazer|jaket|jacket|kardigan|cardigan|outer|outerwear|mantel|coat|rompi|vest|jas|kimono|setelan|parka|bomber|windbreaker)\b/],
  ['bawahan', /^(bawahan|rok|celana|jeans|kulot|legging|skirt|jogger|chinos?|cino|sarung(?! tangan))\b/],
  ['atasan', /^(atasan|kemeja|kaus|kaos|blus|blouse|sweater|tunik|kebaya|batik|tank ?top|hoodie|polo|crop|kamisol|koko|baju koko|flanel|jersey|singlet)\b/],
]
/** What a name such as "Tas kecil hitam" says about the kind. */
export function kindFrom(name: string): Kind | undefined {
  const n = name.trim().toLowerCase().replace(/ (with|in|and) .*$/, '').replace(/\bdress (?=shirt|pants|trousers|shoes)/, '')
  // English puts the noun last: a "denim jacket", a "sweater dress", a "striped shirt".
  const inside = n.match(/.* (dress|skirt|jacket|cardigan|coat|vest|shoes|heels|bag|hat)\b/)?.[1], last = n.split(/\s+/).at(-1)!
  return (inside && NOUNS[inside]) || WORDS.find(([, w]) => w.test(n))?.[0] || (Object.hasOwn(NOUNS, last) ? NOUNS[last] : undefined)
}
const NOUNS: Record<string, Kind> = {
  dress: 'terusan', gown: 'terusan', jumpsuit: 'terusan', overalls: 'terusan', sundress: 'terusan', skirt: 'bawahan', trousers: 'bawahan', pants: 'bawahan', shorts: 'bawahan', culottes: 'bawahan', leggings: 'bawahan', jeans: 'bawahan', sweatpants: 'bawahan', joggers: 'bawahan', tights: 'bawahan', chinos: 'bawahan', slacks: 'bawahan', khakis: 'bawahan',
  shirt: 'atasan', 't-shirt': 'atasan', tee: 'atasan', top: 'atasan', blouse: 'atasan', sweater: 'atasan', jumper: 'atasan', hoodie: 'atasan', sweatshirt: 'atasan', tunic: 'atasan', camisole: 'atasan', polo: 'atasan', henley: 'atasan', flannel: 'atasan', jersey: 'atasan', pullover: 'atasan',
  jacket: 'luaran', cardigan: 'luaran', coat: 'luaran', vest: 'luaran', blazer: 'luaran', suit: 'luaran', tuxedo: 'luaran', waistcoat: 'luaran', parka: 'luaran', bomber: 'luaran', windbreaker: 'luaran', shoes: 'sepatu', heels: 'sepatu', flats: 'sepatu', sneakers: 'sepatu', trainers: 'sepatu', boots: 'sepatu', sandals: 'sepatu', loafers: 'sepatu', pumps: 'sepatu', oxfords: 'sepatu', brogues: 'sepatu', derbies: 'sepatu',
  bag: 'tas', handbag: 'tas', backpack: 'tas', headscarf: 'kerudung', scarf: 'kerudung', hijab: 'kerudung', shawl: 'kerudung', necklace: 'perhiasan', earrings: 'perhiasan', bracelet: 'perhiasan', ring: 'perhiasan', watch: 'perhiasan', glasses: 'perhiasan', sunglasses: 'perhiasan', eyeglasses: 'perhiasan', tie: 'perhiasan', 'bow-tie': 'perhiasan', cufflinks: 'perhiasan',
  hat: 'topi', cap: 'topi', beanie: 'topi', belt: 'sabuk',
}

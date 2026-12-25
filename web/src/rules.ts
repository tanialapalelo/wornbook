// The rules of the game, without any screen: what can be worn together, what
// suits the occasion, and how a shuffle picks.
import type { Item, Kind, Occasion } from './api'

export const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat']
export const KINDS: Kind[] = ['luaran', 'atasan', 'bawahan', 'terusan', 'sepatu']
export type Outfit = Partial<Record<Kind, Item>>
export type Pins = Partial<Record<Kind, boolean>>

/** Putting an item on: a dress replaces top and bottom, and the other way round. */
export function putOn(outfit: Outfit, item: Item): Outfit {
  const next = { ...outfit, [item.type]: item }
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
export const label = (o: Occasion) => o.charAt(0).toUpperCase() + o.slice(1)

export const suits = (i: Item, occasion: Occasion | '') =>
  i.fit !== 'sempit' && (!occasion || i.occasions.includes(occasion))

/** On how many other days each item is already planned. */
export function useCount(week: number[][], exceptDay: number): Map<number, number> {
  const n = new Map<number, number>()
  week.forEach((ids, day) => {
    if (day !== exceptDay) for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1)
  })
  return n
}

export function toOutfit(ids: number[], items: Item[]): Outfit {
  let o: Outfit = {}
  for (const i of items) if (ids.includes(i.id)) o = { ...o, [i.type]: i }
  return o
}

/**
 * A new outfit for the occasion. Pinned pieces stay. Clothes worn least this
 * week come first, and what is on now comes back only if nothing else suits.
 */
export function shuffle(items: Item[], now: Outfit, pins: Pins, occasion: Occasion | '', used: Map<number, number>, random = Math.random): Outfit {
  const pool = (k: Kind) => items.filter(i => i.type === k && suits(i, occasion))
  const pick = (k: Kind): Item | undefined => {
    if (pins[k] && now[k]) return now[k]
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
  const wear = (k: Kind) => {
    const i = pick(k)
    if (i) next[k] = i
  }
  if (dress) wear('terusan')
  else {
    wear('atasan')
    wear('bawahan')
  }
  if ((pins.luaran && now.luaran) || random() < 0.5) wear('luaran')
  wear('sepatu')
  return next
}

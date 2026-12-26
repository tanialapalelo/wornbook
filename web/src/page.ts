// The outfit as stickers on paper: large on the left page, small in the week.
import { imageURL, type Item, type Kind } from './api'
import { el } from './dom'
import { icon } from './icons'
import { brief, nameOf, t } from './lang'
import { kindOf, slotsOf, type Outfit, type Slot } from './rules'

export const sticker = (i: Item) => el('img', { src: imageURL(i.id), alt: '', decoding: 'sync', draggable: false })

/** Where a piece may go: the middle of its top edge, and the most it may take. */
interface Spot { x: number; y: number; h: number; w: number; turn?: number; foot?: boolean }
interface Placed { item: Item; x: number; y: number; h: number; turn: number }

function put(item: Item, s: Spot): Placed {
  const h = Math.min(s.h, s.w / (item.width / item.height))
  return { item, x: s.x, y: s.foot ? s.y - h : s.y, h, turn: s.turn ?? 0 }
}
function lay(p: Placed, node: HTMLElement, tall: number) {
  const width = p.h * p.item.width / p.item.height
  Object.assign(node.style, { left: `${(p.x - width / 2) * 100}%`, top: `${p.y / tall * 100}%`, width: `${width * 100}%`, height: `${p.h / tall * 100}%`, rotate: `${p.turn}deg` })
  return node
}

/** A small outfit, 1 wide and 1.7 high. */
export function picture(o: Outfit) {
  const box = el('span', { className: 'susunan' })
  const add = (item: Item | undefined, spot: Spot) => {
    if (!item) return 0
    const p = put(item, spot)
    box.append(lay(p, sticker(item), 1.7))
    return p.y + p.h
  }
  const x = o.luaran ? 0.58 : 0.5
  const top = o.atasan ? put(o.atasan, { x, y: 0.03, h: 0.74, w: 0.76 }).h - 0.06 : 0.3
  add(o.luaran, { x: 0.36, y: 0.02, h: 0.8, w: 0.7, turn: -4 })
  const end = Math.max(add(o.bawahan, { x, y: top, h: 0.86, w: 0.62 }), add(o.terusan, { x, y: 0.03, h: 1.4, w: 0.8 }))
  add(o.atasan, { x, y: 0.03, h: 0.74, w: 0.76 })
  add(o.sepatu, { x: 0.74, y: Math.min(1.68, end + 0.12), h: 0.24, w: 0.34, turn: 6, foot: true })
  add(o.tas ?? o['tas-2'], { x: 0.17, y: 1.0, h: 0.38, w: 0.32, turn: -5 })
  add(o.tas && o['tas-2'], { x: 0.17, y: 1.4, h: 0.28, w: 0.28, turn: 4 })
  add(o.kerudung, { x: 0.86, y: 0, h: 0.3, w: 0.28, turn: 5 })
  add(o.topi, { x: 0.15, y: 0, h: 0.24, w: 0.28, turn: -6 })
  return box
}

interface Label { x: number; y: number; side?: 'samping' | 'bawah' }
const LABELS: Record<Kind, Label> = {
  atasan: { x: 0.7, y: 0.02, side: 'samping' }, terusan: { x: 0.7, y: 0.02, side: 'samping' }, bawahan: { x: 0.7, y: 0.545, side: 'samping' },
  luaran: { x: 0, y: 0.49, side: 'bawah' }, sepatu: { x: 0.76, y: 0.91 },
  kerudung: { x: 0.73, y: 0.315 }, topi: { x: 0, y: 0.17 }, perhiasan: { x: 0.74, y: 0.825 },
  tas: { x: 0, y: 0.85 }, sabuk: { x: 0, y: 0.955 },
}

export interface Page {
  /** The piece whose alternatives are shown. */
  chosen: Slot | ''
  locked(k: Slot): boolean
  pick(k: Slot): void
}

/** What lies under what: the coat first, the small things last. */
const ORDER: Slot[] = ['luaran', 'bawahan', 'terusan', 'atasan', 'sepatu', 'tas', 'tas-2', 'kerudung', 'topi', 'perhiasan', 'perhiasan-2', 'perhiasan-3', 'perhiasan-4', 'sabuk']
/** The large outfit, on a square. Every sticker and its name can be pressed. */
export function collage(o: Outfit, page: Page) {
  const box = el('div', { className: 'tempelan' })
  const x = o.luaran ? 0.45 : 0.4
  const top = o.atasan ? put(o.atasan, { x, y: 0, h: 0.5, w: 0.5 }).h - 0.05 : 0.12
  const spots: Partial<Record<Slot, Spot>> = {
    luaran: { x: 0.2, y: 0.02, h: 0.47, w: 0.4, turn: -4 },
    bawahan: { x, y: top, h: Math.min(0.56, 0.98 - top), w: 0.4 },
    terusan: { x, y: 0.02, h: 0.9, w: 0.5 },
    atasan: { x, y: 0, h: 0.5, w: 0.5, turn: 1 },
    sepatu: { x: x + 0.17, y: 1, h: 0.2, w: 0.25, turn: 7, foot: true },
    tas: { x: 0.12, y: 0.665, h: 0.18, w: 0.2, turn: -5 },
    kerudung: { x: 0.84, y: 0.17, h: 0.14, w: 0.22, turn: 4 },
    // The coat takes the corner where a hat would go.
    topi: o.luaran ? { x: 0.84, y: 0.39, h: 0.08, w: 0.17, turn: 5 } : { x: 0.09, y: 0.02, h: 0.14, w: 0.18, turn: -6 },
    perhiasan: { x: 0.84, y: 0.71, h: 0.11, w: 0.16, turn: 5 },
    sabuk: { x: 0.12, y: 0.92, h: 0.04, w: 0.22, turn: -2 },
  }
  // Several together are smaller, close to each other, under one name.
  const bags = slotsOf('tas').filter(s => o[s]), jewels = slotsOf('perhiasan').filter(s => o[s])
  const names: Partial<Record<Slot, { text: string; of: Slot[]; at: Label }>> = {}
  // The one that is left may be in any of the places.
  for (const [k, on] of [['tas', bags], ['perhiasan', jewels]] as const) if (on.length === 1) spots[on[0]!] = spots[k]
  if (bags.length > 1) {
    bags.forEach((s, n) => { spots[s] = { x: n ? 0.175 : 0.07, y: n ? 0.745 : 0.625, h: 0.11, w: 0.14, turn: n ? 5 : -5 } })
    names[bags[0]!] = { text: t('tas', 'bags'), of: bags, at: LABELS.tas }
  }
  if (jewels.length > 1) {
    const rows = jewels.length > 2
    jewels.forEach((s, n) => { spots[s] = { x: n % 2 ? 0.93 : 0.8, y: (rows ? 0.705 : 0.72) + (n > 1 ? 0.115 : 0), h: 0.085, w: 0.11, turn: n % 2 ? -5 : 5 } })
    if (!rows) names[jewels[0]!] = { text: t('perhiasan', 'jewellery'), of: jewels, at: { x: 0.74, y: 0.815 } }
  }
  for (const k of ORDER) {
    const item = o[k], spot = spots[k]
    if (!item || !spot) continue
    const p = put(item, spot), at = k === 'topi' && o.luaran ? { x: 0.73, y: 0.47 } : names[k]?.at ?? LABELS[kindOf(k)], locked = page.locked(k)
    const b = el('button', {
      type: 'button', id: `pakai-${k}`, className: 'lekat', onclick: () => page.pick(k),
      aria: { pressed: String(page.chosen === k), label: `${nameOf(item)}${locked ? t(', dikunci', ', kept') : ''}` },
    }, sticker(item))
    box.append(lay(p, b, 1))
    const close = [bags, jewels].some(on => on.length > 1 && on.includes(k))
    b.classList.toggle('rapat', close)
    if (close && !names[k]) continue
    const name = el('span', { className: `sebut ${at.side ?? 'kecil'}`, onclick: () => page.pick(k), aria: { hidden: 'true' } },
      (names[k]?.of ?? [k]).some(page.locked) && icon('lock'), el('span', {}, names[k]?.text ?? (at.side ? brief(nameOf(item)) : nameOf(item))))
    Object.assign(name.style, { left: `${at.x * 100}%`, top: `${at.y * 100}%` })
    box.append(name)
  }
  return box
}

import { api, imageURL, type Fit, type Item, type Kind, type Occasion, type Session } from './api'
import { openAdd } from './add'
import { openCloset } from './closet'
import { busy, el, problem, say, select } from './dom'
import { DAYS, isComplete, KINDS, putOn, shuffle, suits, toOutfit, useCount, type Outfit, type Pins } from './rules'
import { Scene } from './scene'
import { play, setSound, soundOn } from './sound'
import { openTryOn } from './tryon'

export const OCCASIONS = [['kantor', 'kantor'], ['santai', 'santai'], ['kondangan', 'kondangan']] as const
export const FITS = [['muat', 'Muat'], ['sempit', 'Sempit'], ['longgar', 'Longgar']] as const
export const KIND_NAMES = [['atasan', 'Atasan'], ['bawahan', 'Bawahan'], ['terusan', 'Terusan'], ['luaran', 'Luaran'], ['sepatu', 'Sepatu']] as const

/** What the windows on top of the room may do with it. */
export interface Room {
  items: Item[]
  week: number[][]
  outfit: Outfit
  reload(): Promise<void>
  update(item: Item, change: Partial<Item>): Promise<void>
  remove(item: Item): Promise<void>
  wear(item: Item): void
}

/** The outfit laid out flat, as in the middle of the room. */
export function picture(o: Outfit) {
  const box = el('span', { className: 'susunan' })
  const put = (i: Item | undefined, x: number, y: number, tall: number, wide: number) => {
    if (!i) return
    // The box is 1 wide and 1.9 high, in the same units as the sizes here.
    const h = Math.min(tall, wide / (i.width / i.height))
    const img = el('img', { src: imageURL(i.id), alt: '', loading: 'lazy', decoding: 'async' })
    Object.assign(img.style, { left: `${x * 100}%`, top: `${y / 1.9 * 100}%`, height: `${h / 1.9 * 100}%` })
    box.append(img)
  }
  const x = o.luaran ? 0.6 : 0.5
  const top = o.atasan ? Math.min(0.74, 0.72 / (o.atasan.width / o.atasan.height)) - 0.14 : 0.3
  put(o.bawahan, x, top, 0.9, 0.62)
  put(o.luaran, 0.38, 0.03, 0.82, 0.72)
  put(o.terusan, x, 0.02, 1.22, 0.74)
  put(o.atasan, x, 0.02, 0.74, 0.72)
  put(o.sepatu, x, 1.62, 0.24, 0.3)
  return box
}

export async function openRoom(app: HTMLElement, session: Session, onLogout: () => void): Promise<() => void> {
  const [firstItems, firstWeek] = await Promise.all([api.items(), api.week()])
  let day = 0, occasion: Occasion | '' = 'kantor', pins: Pins = {}, tight = false, done = false

  const days = el('nav', { aria: { label: 'Outfit minggu ini' } })
  const canvas = el('canvas', { aria: { role: 'img', label: 'Outfit di tengah, gantungan baju di samping' } })
  const pick = select<Occasion | ''>('Untuk acara', [['', 'apa saja'], ...OCCASIONS], occasion, v => { occasion = v; tight = false; draw() })
  const closet = el('button', { type: 'button', onclick: () => openCloset(room, () => void logout()) })
  const add = el('button', { type: 'button', onclick: () => openAdd(room, !!session.features?.tag) }, 'Tambah baju')
  const sound = el('button', { type: 'button', className: 'suara' })
  const showTight = el('button', { type: 'button', className: 'lihat-sempit', onclick: () => { tight = !tight; draw() } })
  const recap = el('section', { className: 'minggu', aria: { label: 'Lima outfit minggu ini' } })
  const empty = el('section', { className: 'kosong' })
  const purpose = el('label', {}, el('span', {}, 'Untuk '), pick)
  const stage = el('main', {},
    el('div', { className: 'atas' }, purpose, el('div', {}, closet, add)),
    el('div', { className: 'layar' }, canvas, sound, showTight, recap, empty))
  const list = el('div', { className: 'dipakai' })
  const mix = el('button', { type: 'button', onclick: () => { tight = false; mixUp(); draw() } }, 'Acak')
  const fit = el('button', { type: 'button', onclick: () => openTryOn(room.outfit) }, 'Coba di saya')
  const save = el('button', { type: 'button', className: 'utama' })
  const foot = el('footer', {}, list, el('div', { className: 'aksi' }, !!session.features?.tryon && fit, mix, save))
  app.replaceChildren(days, stage, foot)

  const scene = new Scene(canvas, {
    wear: i => room.wear(i),
    swipe: change,
    takeOff: k => { delete room.outfit[k]; pins[k] = false; play('gantung'); draw() },
  })

  const room: Room = {
    items: firstItems, week: firstWeek, outfit: {},
    async reload() {
      ;[room.items, room.week] = await Promise.all([api.items(), api.week()])
      room.outfit = toOutfit(Object.values(room.outfit).map(i => i.id), room.items)
      if (!isComplete(room.outfit) && !done) start()
      draw()
    },
    async update(item, change) {
      const { name, type, color, occasions, fit } = { ...item, ...change }
      await api.update(item.id, { name, type, color, occasions, fit })
      const next = { ...item, name, type, color, occasions, fit }
      room.items = room.items.map(i => (i.id === item.id ? next : i))
      if (room.outfit[item.type]?.id === item.id) {
        delete room.outfit[item.type]
        if (fit === 'sempit') pins[item.type] = false
        else room.outfit = putOn(room.outfit, next)
      }
      draw()
    },
    async remove(item) {
      await api.remove(item.id)
      if (room.outfit[item.type]?.id === item.id) { delete room.outfit[item.type]; pins[item.type] = false }
      room.items = room.items.filter(i => i.id !== item.id)
      room.week = room.week.map(ids => ids.filter(id => id !== item.id))
      draw()
    },
    wear(item) {
      if (!done && room.outfit[item.type]?.id === item.id) return
      done = false
      room.outfit = putOn(room.outfit, item)
      for (const k of KINDS) if (!room.outfit[k]) pins[k] = false
      play('gantung')
      draw()
    },
  }

  const outfitOf = (d: number) => toOutfit(room.week[d] ?? [], room.items)

  function mixUp() {
    room.outfit = shuffle(room.items, room.outfit, pins, occasion, useCount(room.week, day))
    scene.spin()
    play('rel')
    play('gantung', 0.28)
    if (!isComplete(room.outfit)) {
      say(occasion ? `Belum cukup baju yang muat untuk ${occasion}. Tambah baju, atau pilih acara lain.` : 'Belum cukup baju yang muat. Perlu atasan dan bawahan, atau satu terusan.')
    }
  }

  function change(kind: Kind, step: 1 | -1) {
    const now = room.outfit[kind]?.id
    const from = room.items.filter(i => i.type === kind && (i.id === now || (tight ? i.fit === 'sempit' : suits(i, occasion))))
    if (from.length < 2) return
    const at = from.findIndex(i => i.id === now)
    room.wear(from[(at + step + from.length) % from.length]!)
  }

  function open(d: number) {
    day = d
    done = false
    pins = {}
    room.outfit = outfitOf(d)
    if (!Object.keys(room.outfit).length && room.items.length) mixUp()
    draw()
  }

  /** Goes to the first day without an outfit, or to the recap. */
  function start() {
    const next = DAYS.findIndex((_, d) => !isComplete(outfitOf(d)))
    if (next < 0) { done = true; draw() } else open(next)
  }

  save.onclick = () => void busy(save, 'Menyimpan…', async () => {
    if (done) {
      await api.clearWeek()
      room.week = DAYS.map(() => [])
      room.outfit = {}
      return open(0)
    }
    const saved = day, ids = Object.values(room.outfit).map(i => i.id)
    await api.plan(saved, ids)
    room.week[saved] = ids
    play('simpan')
    if (day === saved) start() // unless another day was opened meanwhile
  }).then(draw)

  async function logout() {
    try { await api.logout(); onLogout() } catch (e) { problem(e) }
  }

  function draw() {
    const { items, outfit, week } = room
    const none = !items.length
    scene.show(items, outfit, items.filter(i => (tight ? i.fit === 'sempit' : suits(i, occasion))))
    pick.value = occasion
    purpose.hidden = done

    days.replaceChildren(...DAYS.map((name, d) => {
      const o = outfitOf(d), planned = isComplete(o), current = d === day && !done
      return el('button', { type: 'button', aria: { current: String(current) }, onclick: () => open(d) },
        el('span', {}, name, el('small', {}, planned ? 'Siap' : current ? 'Sedang dipilih' : 'Belum ada')), planned && picture(o))
    }))

    const used = new Map<number, string>()
    week.forEach((ids, d) => { if (d !== day) for (const id of ids) used.set(id, DAYS[d]!) })
    list.hidden = done
    list.replaceChildren(...KINDS.filter(k => outfit[k]).map(k => {
      const i = outfit[k]!, pinned = !!pins[k]
      return el('div', { className: 'baris' },
        el('b', {}, i.name, used.has(i.id) && el('small', {}, `Juga dipakai ${used.get(i.id)}`)),
        select<Fit>(`Ukuran ${i.name}`, FITS, i.fit, fit => { room.update(i, { fit }).catch(e => { problem(e); draw() }) }),
        el('button', { type: 'button', aria: { pressed: String(pinned), label: (pinned ? 'Lepas pin ' : 'Pin ') + i.name }, onclick: () => { pins[k] = !pinned; draw() } }, pinned ? 'Dipin' : 'Pin'))
    }))

    const small = items.filter(i => i.fit === 'sempit').length
    showTight.hidden = done || !small
    showTight.textContent = tight ? 'Kembali ke yang muat' : `${small} sempit`
    showTight.setAttribute('aria-pressed', String(tight))
    closet.textContent = `Semua baju (${items.length})`
    sound.textContent = soundOn() ? 'Suara nyala' : 'Suara mati'
    sound.setAttribute('aria-pressed', String(soundOn()))
    sound.hidden = done || none
    mix.hidden = done
    fit.hidden = done
    fit.disabled = !Object.keys(outfit).length
    save.textContent = done ? 'Mulai minggu baru' : `Simpan ${DAYS[day]}`
    save.disabled = !done && !isComplete(outfit)
    foot.hidden = none

    empty.hidden = !none
    if (none) {
      const demo = el('button', { type: 'button' }, 'Pakai 18 baju contoh')
      demo.onclick = () => void busy(demo, 'Menggantung baju…', async () => { await api.addSamples(); await room.reload() })
      empty.replaceChildren(el('h1', {}, 'Lemari masih kosong'),
        el('p', {}, 'Foto baju Anda satu per satu, digantung atau dibentangkan di kasur. Latarnya dihapus otomatis.'),
        el('div', { className: 'aksi' }, el('button', { type: 'button', className: 'utama', onclick: () => add.click() }, 'Tambah baju'), demo))
    }

    recap.hidden = !done || none
    if (done) {
      const planned = new Set(week.flat()), idle = items.filter(i => !planned.has(i.id) && i.fit !== 'sempit').map(i => i.name)
      const names = idle.slice(0, 12).join(', ') + (idle.length > 12 ? `, dan ${idle.length - 12} lagi` : '')
      recap.replaceChildren(el('h1', {}, 'Lima outfit siap dipakai'),
        el('p', {}, idle.length ? `Belum terpakai minggu ini: ${names}.` : 'Semua baju yang muat terpakai minggu ini.'),
        el('ol', {}, ...DAYS.map((name, d) => el('li', {}, el('span', {}, name), picture(outfitOf(d))))))
    }
  }

  sound.onclick = () => { setSound(!soundOn()); draw() }
  const keys = (e: KeyboardEvent) => {
    if (done || document.querySelector('dialog[open]') || (e.target as Element).matches('input,select')) return
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (step) change(room.outfit.terusan ? 'terusan' : e.shiftKey ? 'bawahan' : 'atasan', step)
  }
  addEventListener('keydown', keys)
  start()
  draw()
  if (import.meta.env.DEV) Object.assign(window, { lemari: { room, scene } })
  return () => { removeEventListener('keydown', keys); scene.destroy() }
}

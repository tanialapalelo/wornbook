import { api, imageURL, type Fit, type Item, type Kind, type Occasion, type Saved, type Session } from './api'
import { openAdd } from './add'
import { openCloset } from './closet'
import { dateOf, dayName, FIRST_WEEK, homeWeek, lastWeek, monday, plus, today, weekday, weekName, type Day } from './dates'
import { busy, el, problem, say, select } from './dom'
import { openHistory } from './history'
import { icon } from './icons'
import { openOccasions } from './occasions'
import { DAYS, fill, isComplete, KINDS, label, occasionsOf, putOn, shuffle, suits, toOutfit, useCount, type Outfit, type Pins } from './rules'
import { Scene } from './scene'
import { play, setSound, soundOn } from './sound'
import { openTryOn } from './tryon'

export const FITS = [['muat', 'Muat'], ['sempit', 'Sempit'], ['longgar', 'Longgar']] as const
export const KIND_NAMES = [['atasan', 'Atasan'], ['bawahan', 'Bawahan'], ['terusan', 'Terusan'], ['luaran', 'Luaran'], ['sepatu', 'Sepatu']] as const

/** What the windows on top of the room may do with it. */
export interface Room {
  items: Item[]
  /** The clothes on each day of the week that is open. */
  readonly week: number[][]
  outfit: Outfit
  reload(): Promise<void>
  update(item: Item, change: Partial<Item>): Promise<void>
  remove(item: Item): Promise<void>
  /** Makes exactly these clothes suit an occasion, and goes there. */
  setOccasion(name: Occasion, ids: number[]): Promise<void>
  wear(item: Item): void
  /** Opens one day, of any week. */
  show(day: Day): Promise<void>
}

/** The rows of the list. A dress takes the place of a top. */
const SLOTS: { name: string; kinds: Kind[]; optional?: boolean }[] = [
  { name: 'luaran', kinds: ['luaran'], optional: true },
  { name: 'atasan', kinds: ['atasan', 'terusan'] },
  { name: 'bawahan', kinds: ['bawahan'] },
  { name: 'sepatu', kinds: ['sepatu'], optional: true },
]

/** The outfit laid out flat, as it hangs in the room. */
export function picture(o: Outfit) {
  const box = el('span', { className: 'susunan' })
  const size = (i: Item, tall: number, wide: number) => Math.min(tall, wide / (i.width / i.height))
  const put = (i: Item, h: number, x: number, y: number) => {
    // The box is 1 wide and 1.9 high, in the same units as the sizes here.
    const img = el('img', { src: imageURL(i.id), alt: '' })
    Object.assign(img.style, { left: `${x * 100}%`, top: `${y / 1.9 * 100}%`, height: `${h / 1.9 * 100}%` })
    box.append(img)
    return y + h
  }
  const x = o.luaran ? 0.58 : 0.5
  const top = o.atasan ? size(o.atasan, 0.74, 0.72) - 0.12 : 0.3
  let end = 0
  if (o.bawahan) end = put(o.bawahan, size(o.bawahan, 0.9, 0.62), x, top)
  if (o.luaran) put(o.luaran, size(o.luaran, 0.82, 0.72), 0.4, 0.03)
  if (o.terusan) end = put(o.terusan, size(o.terusan, 1.22, 0.74), x, 0.02)
  if (o.atasan) put(o.atasan, size(o.atasan, 0.74, 0.72), x, 0.02)
  if (o.sepatu) put(o.sepatu, size(o.sepatu, 0.22, 0.3), x, Math.min(1.66, end + 0.05))
  return box
}

export async function openRoom(app: HTMLElement, session: Session, onLogout: () => void): Promise<() => void> {
  let week0 = homeWeek(today()), wanted = week0
  let writes = 0, lastWrite: Promise<unknown> = Promise.resolve()
  /** Reads a week, and again when an outfit was saved meanwhile. */
  async function fetchWeek(week: Day): Promise<Map<Day, Saved>> {
    await lastWrite
    const n = writes, { days } = await api.outfits(week, plus(week, 4))
    return n === writes ? new Map(days.map(o => [o.day, o])) : fetchWeek(week)
  }
  function write(on: Day, ids: number[], keepGone: boolean) {
    writes++
    const sent = api.plan(on, ids, keepGone)
    lastWrite = sent.catch(() => {})
    return sent
  }
  const firstItems = await api.items()
  let saved: Map<Day, Saved> = await fetchWeek(week0) // the week that is open
  const date = (d: number) => plus(week0, d)
  let day = 0, occasion: Occasion | '' = 'kantor', done = false
  let locks: Partial<Record<Kind, number>> = {} // the id of the locked piece, so a lock can't move on to another
  let saving = false, explained = false
  let before: Outfit = {} // what was worn last of each kind

  const canvas = el('canvas', { aria: { role: 'img', label: 'Outfit di tengah rel, baju lain di kiri dan kanannya' } })
  const closet = el('button', { type: 'button', onclick: () => openCloset(room, () => void logout()) })
  const add = el('button', { type: 'button', onclick: () => openAdd(room, !!session.features?.tag) }, icon('plus'), 'Tambah baju')
  const sound = el('button', { type: 'button', className: 'suara' })
  const recap = el('section', { className: 'minggu', aria: { label: 'Lima outfit minggu ini' } })
  const stage = el('main', {}, canvas, recap, sound)
  const bar = el('header', { className: 'kepala' }, el('b', { className: 'merek' }, icon('hanger'), 'Lemari'), closet, add)

  const days = el('nav', { aria: { label: 'Hari' } })
  const step7 = (n: 1 | -1) => el('button', {
    type: 'button', className: 'panah', aria: { label: n < 0 ? 'Minggu sebelumnya' : 'Minggu berikutnya' }, onclick: () => void goWeek(plus(wanted, 7 * n)),
  }, icon(n < 0 ? 'left' : 'right'))
  const earlier = step7(-1), later = step7(1), weekLabel = el('b', { aria: { live: 'polite' } })
  const when = el('div', { className: 'waktu' },
    el('div', { className: 'pekan' }, earlier, weekLabel, later,
      el('button', { type: 'button', className: 'riwayat', onclick: () => openHistory(room, date(done ? 0 : day).slice(0, 7)) }, icon('calendar'), 'Riwayat')),
    days)
  const purpose = el('div', { className: 'acara', aria: { role: 'group', label: 'Untuk acara' } })
  const chips = el('div')
  purpose.append(chips, el('button', { type: 'button', className: 'panah', title: 'Tambah atau atur acara', aria: { label: 'Tambah atau atur acara' }, onclick: () => openOccasions(room) }, icon('plus')))
  const list = el('div', { className: 'dipakai' })
  const mix = el('button', { type: 'button', onclick: () => { mixUp(); draw() } })
  const fit = el('button', { type: 'button', onclick: () => openTryOn(room.outfit) }, 'Coba di saya')
  const save = el('button', { type: 'button', className: 'utama' })
  const past = el('div', { className: 'catatan' })
  const empty = el('section', { className: 'kosong' })
  const actions = el('div', { className: 'aksi' }, mix, !!session.features?.tryon && fit, save)
  const panel = el('aside', {}, when, purpose, list, past, empty, actions)
  app.replaceChildren(el('div', { className: 'ruang' }, bar, stage, panel))

  const scene = new Scene(canvas, { wear: i => room.wear(i), coat: d => step(SLOTS[0]!, d) })

  const room: Room = {
    items: firstItems, outfit: {},
    get week() { return DAYS.map((_, d) => saved.get(date(d))?.items ?? []) },
    async reload() {
      const week = wanted
      const [items, outfits] = await Promise.all([api.items(), fetchWeek(week)])
      room.items = items
      if (week === wanted) { saved = outfits; week0 = week }
      occasionGone()
      room.outfit = toOutfit(Object.values(room.outfit).map(i => i.id), room.items)
      if (done ? !weekReady() : !isComplete(room.outfit)) start()
      draw()
    },
    async update(item, change) {
      const { name, type, color, occasions, fit } = { ...item, ...change }
      await api.update(item.id, { name, type, color, occasions, fit })
      const next = { ...item, name, type, color, occasions, fit }
      room.items = room.items.map(i => (i.id === item.id ? next : i))
      const gone = occasionGone()
      if (room.outfit[item.type]?.id === item.id) {
        delete room.outfit[item.type]
        if (fit !== 'sempit') room.outfit = putOn(room.outfit, next)
        else say(`${name} ditandai sempit, jadi tidak ditawarkan lagi. Ada di Semua baju.`)
        room.outfit = fill(room.outfit, room.items, before, occasion)
      }
      if (gone && !done && !isComplete(room.outfit)) mixUp()
      draw()
    },
    async remove(item) {
      await api.remove(item.id)
      room.items = room.items.filter(i => i.id !== item.id)
      const gone = occasionGone()
      for (const o of saved.values()) if (o.items.includes(item.id)) {
        o.items = o.items.filter(id => id !== item.id)
        o.gone.push(item.name)
      }
      if (room.outfit[item.type]?.id === item.id) {
        delete room.outfit[item.type]
        room.outfit = fill(room.outfit, room.items, before, occasion)
      }
      if (done && !weekReady()) start()
      else if (gone && !done && room.items.length && !isComplete(room.outfit)) mixUp()
      draw()
    },
    async setOccasion(name, ids) {
      await api.setOccasion(name, ids)
      room.items = room.items.map(i => ({ ...i, occasions: [...i.occasions.filter(o => o !== name), ...(ids.includes(i.id) ? [name] : [])] }))
      room.outfit = toOutfit(Object.values(room.outfit).map(i => i.id), room.items)
      if (!ids.length && occasion !== name) draw() // another occasion went: the outfit stays
      else choose(ids.length ? name : '')
    },
    wear(item) {
      if (done) return say('Tekan dulu harinya, lalu pilih bajunya.') // never guess which day to change
      before = { ...before, ...room.outfit }
      room.outfit = fill(putOn(room.outfit, item), room.items, before, occasion)
      play('gantung')
      draw()
    },
    async show(to) {
      if (await goWeek(monday(to))) open(Math.min(weekday(to), 4))
    },
  }

  const outfitOf = (d: number) => toOutfit(room.week[d]!, room.items)
  /** The first day that still needs an outfit; days gone by don't. */
  const todo = () => DAYS.findIndex((_, d) => date(d) >= today() && !isComplete(outfitOf(d)))
  const weekReady = () => todo() < 0
  const locked = (k: Kind) => !!room.outfit[k] && locks[k] === room.outfit[k].id
  /** What can be chosen now: what suits the occasion, and what is worn. A dress would push a locked skirt out. */
  const choice = () => room.items.filter(i => room.outfit[i.type]?.id === i.id || (suits(i, occasion) && !(i.type === 'terusan' && locked('bawahan'))))
  /** A row stays as it is when its piece is locked, or when a locked dress takes its place. */
  const stuck = (slot: (typeof SLOTS)[number]) => slot.kinds.some(locked) || (slot.name === 'bawahan' && locked('terusan'))

  /** Back to "Semua" when the last garment of the chosen occasion went. */
  function occasionGone() {
    if (!occasion || occasionsOf(room.items).includes(occasion)) return false
    occasion = ''
    return true
  }

  function mixUp() {
    before = { ...before, ...room.outfit }
    room.outfit = shuffle(room.items, room.outfit, Object.fromEntries(KINDS.map(k => [k, locked(k)])) as Pins, occasion, useCount(room.week, day))
    scene.spin()
    play('rel')
    play('gantung', 0.5)
    if (!isComplete(room.outfit)) {
      say(occasion ? `Belum cukup baju yang muat untuk ${occasion}. Tambah baju, atau pilih acara lain.` : 'Belum cukup baju yang muat. Perlu atasan dan bawahan, atau satu terusan.')
    }
  }

  function choose(o: Occasion | '') {
    occasion = o
    const wrong = KINDS.some(k => room.outfit[k] && !locked(k) && !suits(room.outfit[k], o))
    if (!done && (wrong || !isComplete(room.outfit))) mixUp()
    draw()
    chips.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  /** The next or previous piece of one row; optional rows also have "none". */
  function step(slot: (typeof SLOTS)[number], direction: 1 | -1) {
    const now = slot.kinds.map(k => room.outfit[k]).find(i => i)
    if (stuck(slot)) return
    // From an empty middle, take the piece that hangs next to it.
    const near = !now && scene.beside(slot.kinds[0]!, direction)
    if (near) return room.wear(near)
    const from: (Item | undefined)[] = slot.kinds.flatMap(k => choice().filter(i => i.type === k))
    if (slot.optional) from.push(undefined)
    if (from.length < (now || slot.optional ? 2 : 1)) return
    const next = from[(from.findIndex(i => i?.id === now?.id) + direction + from.length) % from.length]
    if (next) return room.wear(next)
    delete room.outfit[slot.kinds[0]!]
    play('gantung')
    draw()
  }

  function open(d: number) {
    day = d
    done = false
    locks = {}
    room.outfit = outfitOf(d)
    // A day gone by of which only names are left stays as it was.
    const over = date(d) < today() && saved.get(date(d))?.gone.length
    if (!Object.keys(room.outfit).length && room.items.length && !over) mixUp()
    draw()
  }

  /** Goes to the first day without an outfit, or to the recap. */
  function start() {
    const next = todo()
    if (next >= 0) return open(next)
    done = true
    locks = {}
    room.outfit = {}
    draw()
  }

  /** Where the button under a finished week leads. */
  const ahead = () => (week0 < homeWeek(today()) ? homeWeek(today()) : plus(week0, 7))

  function arrows() {
    const had = document.activeElement
    earlier.disabled = wanted <= FIRST_WEEK
    later.disabled = wanted >= lastWeek(today())
    if (had === earlier && earlier.disabled) later.focus()
    if (had === later && later.disabled) earlier.focus()
  }

  /** After midnight: moves on from a day that is over. True when it did. */
  let drawnOn = today()
  function newDay() {
    const before = homeWeek(drawnOn)
    if (drawnOn === today()) return false
    drawnOn = today()
    if (week0 !== before) { draw(); return false }
    if (homeWeek(drawnOn) !== before) void goWeek(homeWeek(drawnOn))
    else start()
    return true
  }
  const awake = () => { if (!document.hidden) newDay() }

  /** Shows another week. False when it could not, or when yet another was asked for. */
  async function goWeek(week: Day) {
    week = week < FIRST_WEEK ? FIRST_WEEK : week > lastWeek(today()) ? lastWeek(today()) : week
    wanted = week
    arrows()
    try {
      const outfits = await fetchWeek(week)
      if (wanted !== week) return false
      saved = outfits
      week0 = week
    } catch (e) {
      if (wanted === week) wanted = week0
      arrows()
      problem(e)
      return false
    }
    start()
    return true
  }

  save.onclick = () => {
    if (saving) return
    if (newDay()) return say('Hari sudah berganti. Periksa dulu harinya, lalu simpan lagi.')
    saving = true
    void busy(save, 'Menyimpan…', async () => {
      if (done) return void await goWeek(ahead())
      const on = date(day), ids = Object.values(room.outfit).map(i => i.id)
      const gone = on < today() ? saved.get(on)?.gone ?? [] : []
      await write(on, ids, gone.length > 0)
      const open = on === date(day)
      if (monday(on) === week0) saved.set(on, { day: on, items: ids, gone })
      play('simpan')
      // Stay here if another day was opened or something was changed meanwhile.
      if (open && Object.values(room.outfit).map(i => i.id).join() === ids.join()) start()
    }).then(() => {
      saving = false
      draw()
      if (document.activeElement === document.body) document.getElementById(`hari-${day}`)?.focus()
    })
  }

  async function logout() {
    try { await api.logout(); onLogout() } catch (e) { problem(e) }
  }

  function row(slot: (typeof SLOTS)[number], used: Map<number, string>) {
    const i = slot.kinds.map(k => room.outfit[k]).find(i => i)
    const some = choice().filter(o => slot.kinds.includes(o.type)).length > (i && !slot.optional ? 1 : 0)
    if (!i && !some) return null
    const fixed = stuck(slot)
    const size = i && select<Fit>(`Ukuran ${i.name}`, FITS, i.fit, fit => { room.update(i, { fit }).catch(e => { problem(e); draw() }) })
    if (size) size.id = `ukuran-${slot.name}`
    const arrow = (d: 1 | -1) => el('button', {
      type: 'button', id: `${d < 0 ? 'mundur' : 'maju'}-${slot.name}`, className: 'panah', disabled: fixed || !some,
      aria: { label: `${slot.name} ${d < 0 ? 'sebelumnya' : 'berikutnya'}` }, onclick: () => step(slot, d),
    }, icon(d < 0 ? 'left' : 'right'))
    return el('div', { className: fixed ? 'baris terkunci' : 'baris' },
      el('span', { className: 'kecil' }, i ? el('img', { src: imageURL(i.id), alt: '' }) : icon('hanger')),
      el('div', {}, el('span', { className: i ? 'nama' : 'nama tanpa' }, i ? i.name : `Tanpa ${slot.name}`),
        i && size ? el('small', {}, size,
          used.has(i.id) && el('span', {}, `Dipakai ${used.get(i.id)}`)) : null),
      arrow(-1), arrow(1),
      i ? el('button', {
        type: 'button', id: `kunci-${slot.name}`, className: 'kunci', title: fixed ? 'Buka kunci' : 'Kunci, supaya tidak ikut diacak',
        aria: { pressed: String(fixed), label: `Kunci ${i.name}` }, onclick: () => {
          if (fixed) delete locks[i.type]
          else locks[i.type] = i.id
          play('klik')
          if (!fixed && !explained) say(`${i.name} dikunci. Acak hanya mengganti yang lain.`)
          explained ||= !fixed
          draw()
        },
      }, icon(fixed ? 'lock' : 'unlock')) : el('span'))
  }

  function draw() {
    const { items, outfit, week } = room
    for (const k of KINDS) if (!locked(k)) delete locks[k] // a lock ends when its piece leaves
    const none = !items.length, focus = document.activeElement?.id
    const held = new Set(KINDS.filter(locked))
    scene.show(items, outfit, done ? [] : choice(), locked('terusan') ? new Set([...held, 'bawahan']) : held)

    const home = homeWeek(today())
    weekLabel.textContent = weekName(week0)
    arrows()
    days.replaceChildren(...DAYS.map((name, d) => {
      const o = outfitOf(d), planned = isComplete(o), current = d === day && !done
      return el('button', { type: 'button', id: `hari-${d}`, aria: { current: String(current), label: `${name} ${dateOf(date(d))}, ${planned ? 'outfit siap' : 'belum ada outfit'}` }, onclick: () => open(d) },
        planned ? picture(o) : el('span', { className: 'susunan' }, icon('hanger')), `${name.slice(0, 3)} ${dateOf(date(d))}`)
    }))
    const known = occasionsOf(items), scrolled = chips.scrollLeft
    chips.replaceChildren(...['', ...known].map(o => el('button', {
      type: 'button', id: `acara-${o}`, aria: { pressed: String(o === occasion) }, onclick: () => choose(o),
    }, o ? label(o) : 'Semua')))
    chips.scrollLeft = scrolled

    const used = new Map<number, string>()
    week.forEach((ids, d) => { if (d !== day) for (const id of ids) used.set(id, DAYS[d]!) })
    list.replaceChildren(...SLOTS.map(s => row(s, used)).filter(r => r !== null))

    const now = saved.get(date(day))
    past.hidden = done || none || !now
    past.replaceChildren(...(now?.gone.length ? [el('p', {}, now.day < today() ? `Juga dipakai: ${now.gone.join(', ')}. Sudah dihapus dari lemari.` : `Sudah dihapus dari lemari: ${now.gone.join(', ')}.`)] : []))
    if (now) {
      const clear = el('button', { type: 'button', className: 'tautan' }, `Hapus outfit ${dayName(date(day))}`)
      clear.onclick = () => void busy(clear, 'Menghapus…', async () => {
        await write(now.day, [], false)
        saved.delete(now.day)
        say(`Outfit ${dayName(now.day)} dihapus.`)
        draw()
        document.getElementById(`hari-${day}`)?.focus()
      })
      past.append(clear)
    }

    closet.textContent = `Semua baju (${items.length})`
    sound.replaceChildren(icon(soundOn() ? 'sound' : 'silent'))
    sound.setAttribute('aria-label', soundOn() ? 'Matikan suara' : 'Nyalakan suara')
    mix.replaceChildren(icon('shuffle'), held.size ? 'Acak sisanya' : 'Acak')
    fit.disabled = !Object.keys(outfit).length
    save.textContent = saving ? 'Menyimpan…' : done ? ({ 'Minggu ini': 'Kembali ke minggu ini', 'Minggu depan': 'Siapkan minggu depan' }[weekName(ahead())] ?? 'Siapkan minggu berikutnya')
      : week0 === home ? `Simpan untuk ${DAYS[day]}` : `Simpan ${dayName(date(day))}`
    save.disabled = saving || (done ? later.disabled : !isComplete(outfit))
    for (const e of [purpose, list, mix, fit]) e.hidden = done || none
    when.hidden = actions.hidden = none
    sound.hidden = none || done

    empty.hidden = !none && !done
    if (none) {
      const demo = el('button', { type: 'button' }, 'Pakai 18 baju contoh')
      demo.onclick = () => void busy(demo, 'Menggantung baju…', async () => { await api.addSamples(); await room.reload() })
      empty.replaceChildren(el('h1', {}, 'Relnya masih kosong'),
        el('p', {}, 'Foto baju Anda satu per satu, digantung atau dibentangkan di kasur. Latarnya dihapus otomatis.'),
        el('div', { className: 'aksi' }, el('button', { type: 'button', className: 'utama', onclick: () => add.click() }, 'Tambah baju'), demo))
    }
    recap.hidden = !done || none
    if (done && !none) {
      const planned = new Set(week.flat()), idle = items.filter(i => !planned.has(i.id) && i.fit !== 'sempit').map(i => i.name)
      const names = idle.slice(0, 12).join(', ') + (idle.length > 12 ? `, dan ${idle.length - 12} lagi` : '')
      const ready = DAYS.filter((_, d) => isComplete(outfitOf(d))).length, over = plus(week0, 4) < today()
      empty.replaceChildren(el('h1', {}, over ? `${ready || 'Belum ada'} outfit tersimpan` : ready === 5 ? 'Senin sampai Jumat sudah siap' : 'Sisa minggu ini sudah siap'),
        el('p', {}, over ? weekName(week0) : idle.length ? `Belum terpakai: ${names}.` : 'Semua baju yang muat terpakai.'),
        el('p', {}, over ? 'Tekan satu hari untuk melihat, mengisi, atau mengubahnya.' : 'Tekan satu hari untuk mengubahnya.'))
      recap.replaceChildren(el('ol', {}, ...DAYS.map((name, d) => el('li', {}, el('button', { type: 'button', onclick: () => { open(d); document.getElementById(`hari-${d}`)?.focus() } }, icon('hanger'), Object.keys(outfitOf(d)).length ? picture(outfitOf(d)) : el('span', { className: 'susunan' }), el('span', {}, `${name} ${dateOf(date(d))}`))))))
    }
    if (focus) document.getElementById(focus)?.focus()
  }

  sound.onclick = () => { setSound(!soundOn()); draw() }
  const keys = (e: KeyboardEvent) => {
    if (done || document.querySelector('dialog[open]') || (e.target as Element).matches('input,select')) return
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (d) step(SLOTS[e.shiftKey ? 2 : 1]!, d)
  }
  addEventListener('keydown', keys)
  document.addEventListener('visibilitychange', awake)
  addEventListener('pageshow', awake)
  start()
  draw()
  return () => { removeEventListener('keydown', keys); document.removeEventListener('visibilitychange', awake); removeEventListener('pageshow', awake); scene.destroy() }
}

import { openDelete } from './account'
import { api, ApiError, photoURL, type Favourite, type Item, type Kind, type Note, type Occasion, type Place, type Purpose, type Saved, type Session, type Sky } from './api'
import { openAdd } from './add'
import { openCloset } from './closet'
import { count, visit } from './count'
import { dateOf, dayName, FIRST_WEEK, lastWeek, monday, monthName, plus, today, weekday, weekName, type Day } from './dates'
import { busy, el, problem, say } from './dom'
import { openDiary } from './diary'
import { clean, Drafts, merge } from './drafts'
import { icon } from './icons'
import { many, nameOf, occasionWord, setLang, lang, t } from './lang'
import { openLaundry } from './laundry'
import { openOccasions, openUsual } from './occasions'
import { openPassword } from './password'
import { openPrivacy } from './privacy'
import { circle, fly, land, pop, slide, write as pen } from './motion'
import { collage, picture, sticker } from './page'
import { ACCESSORIES, DAYS, fill, heading, isComplete, isFull, kindOf, KINDS, label, occasionFor, occasionsOf, putOn, renew, REST, shuffle, SLOTS, slotsOf, slotWith, suits, toOutfit, useCount, type Outfit, type Pins, type Slot } from './rules'
import { play, setSound, soundOn } from './sound'
import { themes } from './theme'
import { openTryOn } from './tryon'
import { colourHex, colourWord, splitColours } from './colours'
import { coatChance, forecast, openPlace } from './weather'

export const FITS = [['muat', t('Muat', 'Fits')], ['sempit', t('Sempit', 'Tight')], ['longgar', t('Longgar', 'Loose')]] as const
export const KIND_NAMES = [
  ['atasan', t('Atasan', 'Top')], ['bawahan', t('Bawahan', 'Bottoms')], ['terusan', t('Terusan', 'Dress')], ['luaran', t('Luaran', 'Outerwear')], ['sepatu', t('Sepatu', 'Shoes')],
  ['tas', t('Tas', 'Bag')], ['kerudung', t('Kerudung', 'Headscarf')], ['perhiasan', t('Perhiasan', 'Jewellery')], ['topi', t('Topi', 'Hat')], ['sabuk', t('Ikat pinggang', 'Belt')],
] as const satisfies readonly (readonly [Kind, string])[]

/** What the windows on top of the room may do with it. */
export interface Room {
  items: Item[]
  /** The clothes on each day of the week that is open. */
  readonly week: number[][]
  outfit: Outfit
  /** What was written about the dates read so far, and what could not be stored yet. */
  notes: Map<Day, Note>
  drafts: Drafts
  /** Sends what was written about a date, and answers with the note as it is stored. */
  sendNote(day: Day): Promise<string>
  sending(day: Day): boolean
  /** Told when a note was changed on two devices; the text has both. */
  merged: (day: Day, note: string) => void
  /** The whole week is shown, so no day is open. */
  readonly done: boolean
  setPhoto(day: Day, photo: Blob | null): Promise<void>
  wash(ids: number[], washing: boolean): Promise<void>
  sky: Sky
  setPlace(place: Place): Promise<void>
  reload(): Promise<void>
  update(item: Item, change: Partial<Item>): Promise<void>
  /** Another picture of the same piece; its outfits stay. */
  replacePhoto(item: Item, picture: Blob): Promise<void>
  remove(item: Item): Promise<void>
  /** What each weekday is for, Monday first. */
  usual: Purpose[]
  setUsual(days: Purpose[]): Promise<void>
  /** What was saved for some dates, of any week. */
  plans(from: Day, to: Day): Promise<Map<Day, Saved>>
  /** Says what one date without an outfit is for, of any week. */
  setDay(day: Day, purpose: Purpose): Promise<void>
  /** Makes exactly these clothes suit an occasion; a new one is used at once. */
  setOccasion(name: Occasion, ids: number[]): Promise<void>
  wear(item: Item): void
  /** Opens one day, of any week. */
  show(day: Day): Promise<void>
}

const EXTRAS = t('Aksesoris', 'Accessories')
/** What the right page can be narrowed down to. */
const GROUPS: { name: string; kinds: Kind[] }[] = [
  ...KIND_NAMES.filter(([k]) => !ACCESSORIES.includes(k)).map(([k, name]) => ({ name, kinds: [k as Kind] })),
  { name: EXTRAS, kinds: ACCESSORIES },
]
const FAVOURITES = t('Favorit', 'Favourites')
/** What goes in the wash after it was worn. */
const WASHED: Kind[] = ['atasan', 'bawahan', 'terusan', 'kerudung']
/** What an outfit is complete without. */
const optional = (k: Kind) => k === 'luaran' || k === 'sepatu' || ACCESSORIES.includes(k)

export async function openRoom(app: HTMLElement, session: Session, onLogout: () => void): Promise<() => void> {
  let week0 = monday(today()), wanted = week0
  let ended = false, lastPhoto: Promise<unknown> = Promise.resolve()
  let writes = 0, lastWrite: Promise<unknown> = Promise.resolve()
  /** Reads some dates, and again when something was saved meanwhile. */
  async function fetchDays(from: Day, to: Day): Promise<Map<Day, Saved>> {
    await lastWrite
    const n = writes, { days, usual, notes } = await api.outfits(from, to)
    if (n !== writes) return fetchDays(from, to)
    room.usual = usual
    for (const on of [...room.notes.keys()]) if (on >= from && on <= to) room.notes.delete(on)
    for (const o of notes) room.notes.set(o.day, o)
    return new Map(days.map(o => [o.day, o]))
  }
  const fetchWeek = (week: Day) => fetchDays(week, plus(week, 6))
  /** One after the other, so the last choice is also the last to arrive. */
  function write(send: () => Promise<void>) {
    writes++
    const sent = lastWrite.then(() => {
      if (ended) throw new ApiError(0, t('Belum tersimpan, karena Anda sudah keluar.', 'Not saved, because you were logged out.')) // never into another account
      return send()
    })
    lastWrite = sent.catch(() => {})
    return sent
  }
  let saved = new Map<Day, Saved>() // the week that is open
  const date = (d: number) => plus(week0, d)
  let day = 0, occasion: Occasion | '' = '', done = false
  let asked = false // the whole week was opened by hand, so it stays also when days are missing
  let locks = new Set<number>() // by piece, so a lock can't move on to another
  let saving = false, explained = false, added = false, told = false
  let before: Outfit = {} // what was worn last in each place
  let by: 'suggestion' | 'hand' | 'favourite' = 'suggestion' // who made the outfit that is shown
  let chosen: Slot | '' = '' // the sticker that was pressed
  let group = '' // the kind shown on the right page, or everything

  const pile = el('span', { className: 'tumpuk' }), pieces = el('span', { className: 'pena' })
  const closet = el('button', { type: 'button', id: 'semua', className: 'isi-lemari', onclick: () => openCloset(room) }, pile, pieces)
  const add = el('button', { type: 'button', id: 'tambah', className: 'pena', aria: { label: t('tambah baju', 'add clothes') }, onclick: () => openAdd(room, !!session.features?.tag) }, icon('plus'), el('span', {}, el('span', { className: 'panjang' }, t('tambah ', '')), t('baju', 'add'), el('span', { className: 'panjang' }, t('', ' clothes'))))
  const hear = el('button', { type: 'button', onclick: () => { setSound(!soundOn()); tellSound() } })
  const tellSound = () => { hear.textContent = soundOn() ? t('Matikan suara', 'Turn sound off') : t('Nyalakan suara', 'Turn sound on') }
  tellSound()
  let favourites: Favourite[] = [], skyAt = 0, skyAsks = 0
  /** Only for a book without clothes: the calendar button is not there then. */
  const diaryLink = el('button', { type: 'button', onclick: () => { menu.hidePopover(); openDiary(room, today()) } }, t('Kalender', 'Calendar'))
  const bye = el('button', { type: 'button', onclick: () => void busy(bye, t('Keluar…', 'Logging out…'), logout) }, t('Keluar', 'Log out'))
  const menu = el('div', { id: 'menu', popover: 'auto' }, el('p', {}, session.user?.email ?? ''), themes(),
    el('button', { type: 'button', lang: lang === 'en' ? 'id' : 'en', onclick: () => setLang(lang === 'en' ? 'id' : 'en') }, t('English', 'Bahasa Indonesia')), hear,
    diaryLink, el('button', { type: 'button', onclick: () => { menu.hidePopover(); openLaundry(room) } }, t('Cucian', 'Laundry')),
    el('button', { type: 'button', onclick: () => { menu.hidePopover(); openPlace(room) } }, t('Kota untuk cuaca', 'City for the weather')),
    el('button', { type: 'button', onclick: () => { menu.hidePopover(); openPassword(session.user?.email ?? '', settled) } }, t('Ganti kata sandi', 'Change password')),
    el('button', { type: 'button', onclick: () => { menu.hidePopover(); openPrivacy(session) } }, t('Privasi', 'Privacy')),
    el('button', { type: 'button', onclick: () => { menu.hidePopover(); openDelete(session.user?.email ?? '', settled, onLogout) } }, t('Hapus akun', 'Delete account')),
    bye)
  const opener = el('button', { type: 'button', className: 'panah', aria: { label: t('Akun dan pengaturan', 'Account and settings') } }, icon('dots'))
  opener.popoverTargetElement = menu
  const bar = el('header', { className: 'kepala' }, el('b', { className: 'merek' }, 'wornbook'), closet, add, opener, menu)
  const month = el('span', { className: 'tanggal' }), title = el('h1', { className: 'judul' })
  const whole = el('button', { type: 'button', id: 'seminggu', onclick: () => { overview(); document.querySelector<HTMLElement>('.rekap button')?.focus({ preventScroll: true }) } }, icon('left'), t('Seminggu', 'Whole week'))
  const weather = el('button', { type: 'button', id: 'cuaca', onclick: () => openPlace(room) })
  const washing = el('button', { type: 'button', id: 'cucian', onclick: () => openLaundry(room) })
  const heart = el('button', { type: 'button', id: 'favorit', className: 'panah', onclick: () => void like() }, icon('heart'))
  const dabs = el('span', { className: 'warna', role: 'img' })
  const spread = el('div', { className: 'bidang' })
  const past = el('div', { className: 'catatan' })
  const left = el('main', { className: 'halaman kiri' }, bar, el('div', { className: 'cetak' }, whole, month, weather, washing), el('div', { className: 'atas' }, title, heart, dabs), spread, past)

  const step7 = (n: 1 | -1) => el('button', {
    type: 'button', className: 'panah', aria: { label: n < 0 ? t('Minggu sebelumnya', 'Previous week') : t('Minggu berikutnya', 'Next week') }, onclick: () => void goWeek(plus(wanted, 7 * n)),
  }, icon(n < 0 ? 'left' : 'right'))
  const earlier = step7(-1), later = step7(1), weekLabel = el('b', { aria: { live: 'polite' } })
  /** Only there while another day is open. */
  const back = el('button', { type: 'button', id: 'hari-ini', className: 'tautan', onclick: () => {
    const now = today()
    room.show(now).then(() => { if (document.activeElement === document.body) document.getElementById(`hari-${weekday(now)}`)?.focus() }, problem)
  } }, t('Hari ini', 'Today'))
  const when = el('div', { className: 'pekan' }, earlier, weekLabel, later,
    el('button', { type: 'button', className: 'riwayat', onclick: () => openUsual(room) }, t('Atur hari', 'Plan days')),
    el('button', { type: 'button', className: 'riwayat', onclick: () => openDiary(room, done ? (week0 === monday(today()) ? today() : date(0)) : date(day)) }, t('Kalender', 'Calendar')))
  const days = el('nav', { aria: { label: t('Hari', 'Days') } })
  const ask = el('div', { className: 'tanya' })
  const kinds = el('div', { className: 'jenis', aria: { role: 'group', label: t('Jenis baju', 'Type of clothing') } })
  const tray = el('div', { className: 'baki' })
  const extra = el('div', { className: 'minggu' })
  const manage = el('button', { type: 'button', className: 'panah', title: t('Tambah atau atur acara', 'Add or change occasions'), aria: { label: t('Tambah atau atur acara', 'Add or change occasions') }, onclick: () => openOccasions(room) }, icon('plus'))
  const purpose = el('div', { className: 'acara', aria: { role: 'group', label: t('Untuk acara', 'Occasion') } })
  const mix = el('button', { type: 'button', onclick: () => { mixUp(); draw(); count('outfits-shuffled') } })
  const fit = el('button', { type: 'button', onclick: () => openTryOn(room.outfit) }, t('Coba di saya', 'Try on'))
  const save = el('button', { type: 'button', className: 'utama' })
  const actions = el('div', { className: 'aksi' }, mix, !!session.features?.tryon && fit, save)
  const foot = el('div', { className: 'kaki' }, el('div', { className: 'tujuan' }, purpose, manage), actions)
  const right = el('section', { className: 'halaman kanan', aria: { label: t('Rencana dan pilihan', 'Plan and choices') } }, when, days, ask, kinds, tray, extra, foot)
  const book = el('div', { className: 'buku' }, left, right)
  // On one page the days come first. Moved for real, so Tab and screen readers follow what is seen.
  const onePage = matchMedia('(max-width:860px) and (orientation:portrait)')
  const roomy = matchMedia('(min-width:1000px) and (min-height:561px)') // else the bar with the weeks is full
  const arrange = () => {
    if (roomy.matches) later.after(back)
    else weather.before(back)
    if (onePage.matches) { bar.after(when, days); spread.after(past) } else { right.prepend(when, days); left.append(past) }
  }
  arrange()
  onePage.addEventListener('change', arrange)
  roomy.addEventListener('change', arrange)

  /** One sticker on the right page. Kept, so changing clothes does not load them all again. */
  const made = new WeakMap<Item, HTMLElement>()
  const choice = (i: Item) => {
    let b = made.get(i)
    if (!b) made.set(i, b = el('button', { type: 'button', id: `baju-${i.id}`, title: nameOf(i), aria: { label: nameOf(i) }, onclick: () => room.wear(i) }, sticker(i)))
    return b
  }

  const sets = new WeakMap<Favourite, { of: Item[]; node: HTMLElement }>()
  const again = (f: Favourite) => {
    const made = sets.get(f)
    if (made?.of === room.items) return made.node
    const o = toOutfit(f.items, room.items), off = Object.values(o).some(i => !suits(i, ''))
    const why = !off ? '' : Object.values(o).some(i => i.washing) ? t('di cucian', 'in the wash') : t('tidak muat', "doesn't fit")
    const node = el('button', { type: 'button', id: `lagi-${f.id}`, className: off ? 'absen' : '', aria: { label: [...Object.values(o).map(nameOf), why].filter(x => x).join(', ') }, onclick: () => wearAgain(f) },
      picture(o), !!why && el('small', {}, why))
    sets.set(f, { of: room.items, node })
    return node
  }

  const room: Room = {
    items: [], outfit: {}, usual: DAYS.map(() => ''), notes: new Map(), drafts: new Drafts(session.user?.email ?? ''), merged: () => {}, sky: { place: '', days: [] },
    get done() { return done },
    get week() { return DAYS.map((_, d) => saved.get(date(d))?.items ?? []) },
    async reload() {
      const week = wanted
      const [items, outfits, liked] = await Promise.all([api.items(), fetchWeek(week), api.favourites()])
      room.items = items
      favourites = liked
      if (week === wanted) { saved = outfits; week0 = week }
      occasionGone()
      room.outfit = renew(room.outfit, room.items)
      if (done ? broken() : !resting() && !isComplete(room.outfit)) start()
      draw()
    },
    async update(item, change) {
      const { name, type, color, occasions, fit } = { ...item, ...change }
      await api.update(item.id, { name, type, color, occasions, fit })
      const next = { ...item, name, type, color, occasions, fit }
      room.items = room.items.map(i => (i.id === item.id ? next : i))
      const gone = occasionGone(), kept = lockedPieces().filter(i => i.id !== item.id)
      const at = slotWith(room.outfit, item.id)
      if (at) {
        delete room.outfit[at]
        if (fit !== 'sempit') room.outfit = putOn(room.outfit, next, at)
        else say(t(`${nameOf(next)} ditandai sempit, jadi tidak ditawarkan lagi. Ada di Isi lemari.`, `${nameOf(next)} is marked tight, so it is no longer offered. It is still in My wardrobe.`))
        room.outfit = fill(room.outfit, room.items, before, occasion)
      }
      tellUnlocked(kept)
      if (broken()) start()
      else if (gone && !done && !isComplete(room.outfit)) mixUp()
      draw()
    },
    async replacePhoto(item, picture) {
      const { photo, width, height } = await api.replacePhoto(item.id, picture)
      room.items = room.items.map(i => (i.id === item.id ? { ...i, photo, width, height } : i))
      room.outfit = Object.fromEntries(Object.entries(room.outfit).map(([at, i]) => [at, room.items.find(n => n.id === i.id) ?? i]))
      draw()
    },
    async remove(item) {
      await api.remove(item.id)
      room.items = room.items.filter(i => i.id !== item.id)
      favourites = favourites.map(f => ({ ...f, items: f.items.filter(id => id !== item.id) })).filter(f => f.items.length)
      const gone = occasionGone()
      for (const o of saved.values()) if (o.items.includes(item.id)) {
        o.items = o.items.filter(id => id !== item.id)
        o.gone.push(item.name)
      }
      const at = slotWith(room.outfit, item.id)
      if (at) {
        delete room.outfit[at]
        room.outfit = fill(room.outfit, room.items, before, occasion)
      }
      if (broken()) start()
      else if (gone && !done && room.items.length && !isComplete(room.outfit)) mixUp()
      draw()
    },
    sendNote(on) {
      let sent = sending.get(on) // looks again for newer text by itself
      if (!sent) sending.set(on, sent = deliver(on).finally(() => sending.delete(on)))
      return sent
    },
    sending: on => sending.has(on),
    // In a queue of its own: a big photo on a slow connection holds nothing else up.
    async setPhoto(on, photo) {
      const sent = lastPhoto.then(() => { if (!ended) return api.setPhoto(on, photo) })
      lastPhoto = sent.catch(() => {})
      await sent
      writes++ // what is being read right now may not have it yet
      noted({ day: on, note: room.notes.get(on)?.note ?? '', photo: !!photo })
      if (photo) count('day-photo-added')
    },
    async wash(ids, dirty) {
      await api.wash(ids, dirty)
      count('laundry-changed', { to: dirty ? 'wash' : 'clean', pieces: ids.length })
      room.items = room.items.map(i => (ids.includes(i.id) ? { ...i, washing: dirty } : i))
      const kept = lockedPieces()
      room.outfit = renew(room.outfit, room.items)
      // What is only being tried changes; an outfit that was stuck in stays, with a word about it.
      const off = dirty && !done && !pasted(day) ? Object.values(room.outfit).filter(i => ids.includes(i.id)) : []
      if (off.length) {
        for (const i of off) {
          const at = slotWith(room.outfit, i.id)!
          delete room.outfit[at]
          if (slotsOf(i.type).some(s => room.outfit[s])) continue // there is still one of these on
          const other = room.items.find(o => o.type === i.type && suits(o, occasion))
          if (other) room.outfit = putOn(room.outfit, other, at)
        }
        room.outfit = fill(room.outfit, room.items, before, occasion)
        tellUnlocked(kept)
        chosen = ''
      }
      draw()
    },
    async setPlace(place) {
      await api.setPlace(place)
      room.sky = { place: place.name, days: [] } // not the old city, even if the forecast fails
      draw()
      await readSky()
    },
    async setUsual(days) {
      const before = room.usual, was = purposeOf(day)
      room.usual = days // at once, so a choice made meanwhile is compared with the new week
      try { await write(() => api.setUsual(days)) } catch (e) { room.usual = before; throw e }
      if (done ? broken() : !pasted(day) && purposeOf(day) !== was) return done ? start() : open(day)
      draw()
    },
    async plans(from, to) {
      const week = week0, fresh = await fetchDays(from, to)
      if (week !== week0 || wanted !== week0) return fresh
      // The open week gets the news too, so nothing saved on another device is pasted over.
      const state = () => JSON.stringify([purposeOf(day), room.week[day], pasted(day)]), was = state()
      for (const on of DAYS.map((_, d) => date(d)).filter(on => on >= from && on <= to)) {
        const o = fresh.get(on)
        if (o) saved.set(on, o)
        else saved.delete(on)
      }
      if (broken()) start()
      else if (!done && !saving && state() !== was) open(day)
      else draw()
      return fresh
    },
    async setDay(on, p) {
      const own = p === room.usual[weekday(on)] ? null : p
      if (monday(on) !== week0) return write(() => api.setDay(on, own))
      const was = purposeOf(day), sent = store(on, own)
      if (broken()) start()
      else if (!done && on === date(day) && p !== was) open(day)
      else draw()
      try { await sent } catch (e) {
        if (e instanceof ApiError && e.status === 409 && monday(on) === wanted) await goWeek(wanted)
        else draw()
        throw e
      }
    },
    async setOccasion(name, ids) {
      const isNew = !occasionsOf(room.items).includes(name)
      await api.setOccasion(name, ids)
      room.items = room.items.map(i => ({ ...i, occasions: [...i.occasions.filter(o => o !== name), ...(ids.includes(i.id) ? [name] : [])] }))
      room.outfit = renew(room.outfit, room.items)
      if (isNew && ids.length) choose(name)
      else if (occasion !== name) draw() // it is not about this day
      else refresh(occasionFor(name, room.items))
    },
    wear(item) {
      if (done) return say(t('Pilih dulu harinya, lalu bajunya.', 'Choose the day first, then the clothes.')) // never guess which day to change
      // Another one of what was pressed takes its place; otherwise it comes along when there is room.
      const at = slotWith(room.outfit, item.id) ?? (chosen && kindOf(chosen) === item.type ? chosen : undefined), places = slotsOf(item.type)
      if (!at && places.length > 1) {
        if (isFull(room.outfit, item.type)) return say(item.type === 'tas' ? t('Paling banyak dua tas. Tekan dulu tas yang mau diganti.', 'Two bags at most. Press the one to swap first.') : t('Paling banyak empat perhiasan. Tekan dulu yang mau diganti.', 'Four pieces of jewellery at most. Press the one to swap first.'))
        if (!added && places.some(s => room.outfit[s])) {
          say(t(`${nameOf(item)} ikut dipakai. Untuk mengganti, tekan dulu stikernya.`, `${nameOf(item)} added. To swap one instead, press its sticker first.`))
          added = true
        }
      }
      before = { ...before, ...room.outfit }
      const kept = lockedPieces()
      room.outfit = fill(putOn(room.outfit, item, at), room.items, before, occasion)
      tellUnlocked(kept)
      if (chosen) chosen = slotWith(room.outfit, item.id)!
      by = 'hand'
      play('tempel')
      draw()
    },
    async show(to) {
      if (await goWeek(monday(to))) open(weekday(to))
    },
  }

  const sending = new Map<Day, Promise<string>>()
  async function deliver(on: Day) {
    for (let d = room.drafts.get(on); d; d = room.drafts.get(on)) {
      const note = clean(d.note), { was } = d
      const photo = () => !!room.notes.get(on)?.photo
      try { await write(() => api.setNote(on, note, was)) } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) {
          if (!ended) draw() // says that it is not saved yet
          throw e
        }
        const theirs = (await api.outfits(on, on)).notes[0]?.note ?? '', both = merge(clean(room.drafts.get(on)?.note ?? note), was, theirs)
        room.drafts.set(on, { note: both, was: theirs })
        room.merged(on, both)
        noted({ day: on, note: theirs, photo: photo() })
        say(t('Catatan ini juga diubah di perangkat lain. Keduanya disimpan.', 'This note was also changed on another device. Both texts are kept.'))
        continue
      }
      const now = room.drafts.get(on)
      if (now && clean(now.note) !== note) room.drafts.set(on, { note: now.note, was: note })
      else room.drafts.drop(on)
      noted({ day: on, note, photo: photo() })
    }
    return room.notes.get(on)?.note ?? ''
  }
  /** Sends what stayed behind: written without a connection, or just before the page closed. */
  const sendDrafts = () => Promise.allSettled(room.drafts.days().map(on => room.sendNote(on)))

  function noted(n: Note) {
    if (n.note || n.photo) room.notes.set(n.day, n)
    else room.notes.delete(n.day)
    draw()
  }

  /** The page works without the weather, so a failure stays quiet. */
  async function readSky() {
    const n = ++skyAsks
    skyAt = Date.now()
    try {
      const sky = await api.weather()
      if (n === skyAsks) { room.sky = sky; draw() }
    } catch { /* next time */ }
  }

  const same = (a: number[], b: number[]) => a.length === b.length && a.every(id => b.includes(id))
  const wornNow = () => Object.values(room.outfit).map(i => i.id)
  const favourite = () => favourites.find(f => same(f.items, wornNow()))
  let liking = false
  /** Keeps the outfit to wear again, or forgets it. */
  async function like() {
    if (liking) return
    liking = true
    const old = favourite(), ids = wornNow()
    try {
      if (old) {
        await api.removeFavourite(old.id).catch((e: unknown) => { if (!(e instanceof ApiError) || e.status !== 404) throw e }) // gone already
        favourites = favourites.filter(f => f.id !== old.id)
      } else {
        const { id } = await api.addFavourite(ids)
        count('favourite-saved')
        favourites = [{ id, items: ids }, ...favourites.filter(f => f.id !== id)]
        play('tempel')
        pop(heart.firstElementChild)
        if (favourites.length === 1) say(t('Disimpan di Favorit, di samping jenis baju.', 'Kept under Favourites, next to the types of clothing.'))
      }
    } catch (e) { problem(e) }
    liking = false
    draw()
  }
  /** Puts a favourite on. What is in the wash or too tight is replaced where it is needed. */
  function wearAgain(f: Favourite) {
    if (done) return say(t('Pilih dulu harinya, lalu outfitnya.', 'Choose the day first, then the outfit.'))
    before = { ...before, ...room.outfit }
    locks = new Set()
    const all = room.items.filter(i => f.items.includes(i.id)), off = all.filter(i => !suits(i, ''))
    room.outfit = fill(toOutfit(all.filter(i => !off.includes(i)).map(i => i.id), room.items), room.items, before, occasion)
    by = 'favourite'
    if (off.length) say(t(`${off.map(nameOf).join(', ')} tidak bisa dipakai sekarang.`, `${off.map(nameOf).join(', ')} can't be worn now.`))
    play('tempel')
    draw()
  }

  const outfitOf = (d: number) => toOutfit(room.week[d]!, room.items)
  const purposeOf = (d: number): Purpose => saved.get(date(d))?.occasion ?? room.usual[d]!
  /** Whether an outfit was saved, also when only names are left of it. */
  const pasted = (d: number) => { const o = saved.get(date(d)); return !!o && o.items.length + o.gone.length > 0 }
  const isRest = (d: number) => purposeOf(d) === REST && !pasted(d)
  /** The open day needs no outfit, and none is being tried either. */
  const resting = () => !done && isRest(day) && !Object.keys(room.outfit).length
  /** The first day that still needs an outfit; days gone by don't. */
  const todo = () => DAYS.findIndex((_, d) => date(d) >= today() && !isRest(d) && !isComplete(outfitOf(d)))
  const weekReady = () => todo() < 0
  /** The recap came by itself, and a day needs an outfit again. */
  const broken = () => done && !asked && !weekReady()
  const locked = (s: Slot) => !!room.outfit[s] && locks.has(room.outfit[s].id)
  const lockedPieces = () => SLOTS.filter(locked).map(s => room.outfit[s]!)
  /** A lock holds against Acak; choosing something else by hand ends it, and says so. */
  function tellUnlocked(kept: Item[]) {
    const off = kept.filter(i => !slotWith(room.outfit, i.id))
    if (off.length) say(t(`${off.map(nameOf).join(' dan ')} dilepas, jadi tidak dikunci lagi.`, `${off.map(nameOf).join(' and ')} came off, so ${off.length > 1 ? 'they are' : 'it is'} no longer kept.`))
  }
  /** Back to "Semua" when the last garment of the chosen occasion went. */
  function occasionGone() {
    if (!occasion || occasionsOf(room.items).includes(occasion)) return false
    occasion = ''
    return true
  }

  function mixUp() {
    by = 'suggestion'
    before = { ...before, ...room.outfit }
    room.outfit = shuffle(room.items, room.outfit, Object.fromEntries(SLOTS.map(s => [s, locked(s)])) as Pins, occasion, useCount(room.week, day), Math.random, coatChance(room.sky, date(day)))
    play('balik')
    if (!isComplete(room.outfit)) {
      say(occasion ? t(`Belum cukup baju yang muat untuk ${occasion}. Tambah baju, atau pilih acara lain.`, `Not enough clothes for “${label(occasion)}”. Add some, or choose another occasion.`)
        : t('Belum cukup baju yang muat. Perlu atasan dan bawahan, atau satu terusan.', 'Not enough clothes that fit. You need a top and bottoms, or a dress.'))
    }
  }

  /** Choices on their way to the server: what to go back to when they fail, and the last one. */
  const underway = new Map<Day, { sure: Saved | undefined; last: Saved }>()
  /** Shows at once what a date of the open week is for, and goes back when that could not be saved. */
  function store(on: Day, own: Purpose | null): Promise<void> {
    const week = saved, now: Saved = { day: on, items: [], gone: [], occasion: own }
    const trip = underway.get(on) ?? { sure: week.get(on), last: now }
    trip.last = now
    underway.set(on, trip)
    week.set(on, now)
    return write(() => api.setDay(on, own)).then(() => { trip.sure = now }, e => {
      if (week.get(on) === now) { if (trip.sure) week.set(on, trip.sure); else week.delete(on) }
      throw e
    }).finally(() => { if (trip.last === now) underway.delete(on) })
  }

  /** Remembers what the open date is for. With an outfit on it that waits for Tempel: they belong together. */
  function remember(p: Purpose) {
    if (done || saving || pasted(day)) return
    const on = date(day), own = p === room.usual[day] ? null : p
    if ((saved.get(on)?.occasion ?? null) === own) return
    store(on, own).catch(e => {
      if (!(e instanceof ApiError) || e.status !== 409) { problem(e); return draw() }
      say(t(`${dayName(on)} sudah punya outfit, jadi tidak diubah.`, `${dayName(on)} already has an outfit, so it was not changed.`)) // saved on another device
      if (monday(on) === wanted) goWeek(wanted).then(ok => { if (ok) open(weekday(on)) }, problem)
    })
    if (own && !told) say(t(`Hanya untuk ${dayName(on)}. ${DAYS[day]} lain tetap seperti biasa.`, `Only for ${dayName(on)}. Other ${DAYS[day]}s stay as usual.`))
    told ||= !!own
  }

  /** "Semua" only shows more clothes; an occasion says what the day is for. */
  function choose(o: Occasion | '') {
    if (o) remember(o)
    refresh(o)
  }

  function rest() {
    if (saving) return
    remember(REST)
    before = { ...before, ...room.outfit }
    room.outfit = {}
    locks = new Set()
    occasion = chosen = group = ''
    play('balik')
    draw()
  }

  function refresh(o: Occasion | '') {
    occasion = o
    // What was stuck in for this day stays, also while it is in the wash.
    const fine = (i: Item) => suits(pasted(day) ? { ...i, washing: false } : i, o)
    const wrong = Object.values(room.outfit).some(i => !locks.has(i.id) && !fine(i))
    if (!done && (wrong || !isComplete(room.outfit))) mixUp()
    draw()
    purpose.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function take(i: Item) {
    delete room.outfit[slotWith(room.outfit, i.id)!]
    by = 'hand'
    chosen = ''
    play('balik')
    draw()
  }

  function open(d: number) {
    day = d
    done = asked = false
    locks = new Set()
    chosen = group = ''
    occasion = occasionFor(purposeOf(d), room.items)
    room.outfit = outfitOf(d)
    by = 'hand' // unless it is made up below
    // A day gone by of which only names are left stays as it was.
    const over = date(d) < today() && saved.get(date(d))?.gone.length
    if (!Object.keys(room.outfit).length && room.items.length && !over && !isRest(d)) mixUp()
    draw()
  }

  /** Goes to the first day without an outfit, or to the recap. */
  function start() {
    const next = todo()
    if (next >= 0) return open(next)
    overview(false)
  }

  function overview(byHand = true) {
    done = true
    asked = byHand
    locks = new Set()
    chosen = group = ''
    room.outfit = {}
    draw()
  }

  /** Where the button under a finished week leads. */
  const ahead = () => (week0 < monday(today()) ? monday(today()) : plus(week0, 7))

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
    const before = monday(drawnOn)
    if (drawnOn === today()) return false
    drawnOn = today()
    if (week0 !== before) { draw(); return false }
    if (monday(drawnOn) !== before) void goWeek(monday(drawnOn))
    else start()
    return true
  }
  const awake = () => {
    if (document.hidden) return
    newDay()
    void sendDrafts()
    if (room.sky.place && Date.now() - skyAt > 3600_000) void readSky()
  }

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
      if (asked) { overview(); return true }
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
    if (resting() || (done && !weekReady())) { start(); return document.getElementById(`hari-${day}`)?.focus() }
    if (newDay()) return say(t('Hari sudah berganti. Periksa dulu harinya, lalu simpan lagi.', 'It is a new day. Check the date first, then save again.'))
    saving = true
    void busy(save, t('Menyimpan…', 'Saving…'), async () => {
      if (done) { asked = false; return void await goWeek(ahead()) }
      const on = date(day), ids = Object.values(room.outfit).map(i => i.id)
      const gone = on < today() ? saved.get(on)?.gone ?? [] : []
      // A day that needed none has one now; which occasion it was for stays known.
      const p = occasion || purposeOf(day), purpose = p === REST ? '' : p
      const made = by
      await write(() => api.plan(on, ids, gone.length > 0, purpose))
      count('outfit-saved', { by: made, pieces: ids.length, day: on === today() ? 'today' : on > today() ? 'ahead' : 'past' })
      const open = on === date(day)
      if (monday(on) === week0) saved.set(on, { day: on, items: ids, gone, occasion: purpose })
      play('tempel')
      // Stay here if another day was opened or something was changed meanwhile.
      if (open && Object.values(room.outfit).map(i => i.id).join() === ids.join()) {
        fly(spread.querySelector('.tempelan'), document.getElementById(`hari-${day}`))
        start()
      }
    }).then(() => {
      saving = false
      draw()
      if (document.activeElement === document.body) document.getElementById(`hari-${day}`)?.focus()
    })
  }

  /** Done when nothing is on its way any more. */
  const settled = () => Promise.all([sendDrafts(), lastWrite, lastPhoto])

  async function logout() {
    await settled() // it belongs to this account
    await api.logout()
    onLogout()
  }

  /** The question above the choices, and what can be done with the chosen sticker. */
  function question(i: Item | undefined) {
    // What is pasted goes first; "Hapus outfit" is there for that.
    if (!i) return [el('h2', { className: 'pena' }, resting() ? t('atau jadi pergi?', 'going out after all?') : t('atau pakai ini?', 'or wear this?')),
      !pasted(day) && !resting() && el('button', { type: 'button', id: 'tanpa', className: 'tautan', onclick: rest }, t('Tanpa outfit', 'No outfit'))].filter(e => !!e)
    const on = room.week.flatMap((ids, d) => (d !== day && ids.includes(i.id) ? [DAYS[d]!] : []))
    const size = el('div', { id: 'ukuran', aria: { role: 'group', label: t(`Ukuran ${nameOf(i)}`, `Fit of ${nameOf(i)}`) } }, ...FITS.map(([fit, word]) =>
      el('button', { type: 'button', id: `ukuran-${fit}`, aria: { pressed: String(i.fit === fit) }, onclick: () => { if (i.fit !== fit) room.update(i, { fit }).catch(e => { problem(e); draw() }) } }, word)))
    const fixed = locks.has(i.id)
    return [
      el('h2', { className: 'pena' }, t(`ganti ${nameOf(i).toLowerCase()}?`, `swap the ${nameOf(i).toLowerCase()}?`)),
      el('div', { className: 'urus' },
        el('button', { type: 'button', id: 'kunci', aria: { pressed: String(fixed) }, onclick: () => {
          if (fixed) locks.delete(i.id)
          else locks.add(i.id)
          if (!fixed && !explained) say(t(`${nameOf(i)} dikunci. Acak hanya mengganti yang lain.`, `The ${nameOf(i).toLowerCase()} stays. Shuffle only changes the rest.`))
          explained ||= !fixed
          draw()
        } }, icon(fixed ? 'lock' : 'unlock'), fixed ? t('Buka kunci', 'Let go') : t('Kunci', 'Keep')),
        optional(i.type) && el('button', { type: 'button', id: 'lepas', onclick: () => take(i) }, t('Lepas', 'Take off')),
        !i.washing && el('button', { type: 'button', id: 'cuci', onclick: () => { room.wash([i.id], true).then(() => say(t(`${nameOf(i)} masuk cucian. Kalau sudah bersih, tekan Cucian.`, `${nameOf(i)} is in the wash. When it is clean, press Laundry.`)), problem) } }, t('Cuci', 'Wash')),
        size, on.length > 0 && el('small', {}, t(`Dipakai ${on.join(', ')}`, `Also on ${on.join(', ')}`))),
    ]
  }

  const missing = (d: number) => isRest(d) ? t('tanpa outfit', 'no outfit') : date(d) < today() ? t('tidak dicatat', 'nothing saved') : t('belum disiapkan', 'not planned yet')

  /** Under the whole week: what was worn and can be washed, and what was written. */
  function drawWeek() {
    extra.hidden = !done
    if (!done) return
    const ids = (from: Day, to: Day) => new Set(DAYS.flatMap((_, d) => (date(d) >= from && date(d) <= to ? room.week[d]! : [])))
    const now = today(), worn = week0 === monday(now) ? ids(week0, plus(now, -1)) : new Set<number>(), again = ids(now, plus(week0, 6))
    // Shoes, bags and jackets are not washed every week; what is needed later this week stays.
    const dirty = room.items.filter(i => worn.has(i.id) && !again.has(i.id) && !i.washing && WASHED.includes(i.type))
    const wash = (some: Item[]) => room.wash(some.map(i => i.id), true).then(() => say(t(`${some.length === 1 ? nameOf(some[0]!) : `${some.length} baju`} masuk cucian. Kalau sudah bersih, tekan Cucian.`, `${some.length === 1 ? `${nameOf(some[0]!)} is` : `${some.length} pieces are`} in the wash. When clean, press Laundry.`)))
    const all = el('button', { type: 'button', id: 'cuci-semua', className: 'tautan' }, t('Cuci semuanya', 'Wash them all'))
    all.onclick = () => void busy(all, t('Sebentar…', 'One moment…'), () => wash(dirty))
    const written = DAYS.map((_, d) => date(d)).flatMap(on => { const n = room.drafts.get(on)?.note ?? room.notes.get(on)?.note, photo = !!room.notes.get(on)?.photo; return n || photo ? [{ on, n, photo }] : [] })
    const thisWeek = week0 === monday(now)
    extra.replaceChildren(...[
      dirty.length > 0 && el('section', {}, el('h2', { className: 'pena' }, t('sudah dipakai, cuci?', 'worn, wash it?')),
        el('div', { className: 'sudah' }, ...dirty.map(i => el('button', { type: 'button', id: `kotor-${i.id}`, title: nameOf(i), aria: { label: t(`${nameOf(i)}, masuk cucian`, `${nameOf(i)}, put in the wash`) }, onclick: () => { wash([i]).catch(problem) } }, sticker(i)))),
        dirty.length > 1 && all),
      (written.length > 0 || thisWeek) && el('section', {}, el('h2', { className: 'pena' }, t('catatan minggu ini', 'notes of the week')),
        ...written.map(({ on, n, photo }) => el('button', { type: 'button', id: `tulisan-${on}`, className: 'tulisan', onclick: () => openDiary(room, on) }, el('b', {}, DAYS[weekday(on)]!.slice(0, 3)),
          photo && el('img', { src: photoURL(on), alt: t('Foto hari ini', 'Photo of this day') }), el('span', {}, n || t('foto', 'photo')))),
        thisWeek && !written.some(w => w.on === now) && el('button', { type: 'button', id: 'tulis-kini', className: 'tautan', onclick: () => openDiary(room, now, true) }, t('Tulis tentang hari ini', 'Write about today'))),
    ].filter(s => !!s))
  }

  /** Moves only what is new since the last time the page was drawn. */
  let titled = '', laid = '', place = -1, there = new Set<number>(), circled = ''
  function show() {
    const at = Date.parse(week0) / 864e5 + (done ? 0 : day) + (done ? 0.5 : 0), now = new Set(done ? [] : Object.values(room.outfit).map(i => i.id))
    if (at !== place) {
      if (done) [...spread.querySelectorAll('.rekap .susunan')].forEach((e, n) => land(e, 45 * n))
      else if (place >= 0) slide(spread.firstElementChild!, at > place ? 36 : -36)
      else [...spread.querySelectorAll('.lekat img')].forEach((e, n) => land(e, 70 * n))
    } else {
      let n = 0
      for (const [k, i] of Object.entries(room.outfit)) if (!there.has(i.id)) { const e = document.querySelector(`#pakai-${k} img`); if (e) land(e, 60 * n++) }
      if (chosen && circled !== chosen) circle(document.getElementById(`pakai-${chosen}`))
    }
    place = at
    there = now
    circled = chosen
  }

  let listed = '' // which list the tray shows, to keep its place only while it is the same
  function drawChoices() {
    const { items, outfit, week } = room
    if (chosen && !outfit[chosen]) chosen = ''
    const worn = new Set(Object.values(outfit).map(i => i.id)), planned = new Set(week.flat())
    const all = done || resting() ? items.filter(i => suits(i, '') && !planned.has(i.id)) : items.filter(i => suits(i, occasion) && !worn.has(i.id))
    const some = GROUPS.filter(g => g.kinds.some(k => items.some(i => i.type === k)))
    const liked = group === FAVOURITES && favourites.length > 0
    if (group && !liked && !some.some(g => g.name === group)) group = ''
    ask.replaceChildren(...(done ? [el('h2', { className: 'pena' }, all.length ? t('belum dipakai minggu ini', 'not worn this week') : t('semua sudah terpakai', 'everything is used'))] : question(chosen ? outfit[chosen] : undefined)))
    kinds.replaceChildren(...[{ name: '', kinds: KINDS }, ...(favourites.length ? [{ name: FAVOURITES, kinds: [] }] : []), ...some, ...(some.some(g => g.name === EXTRAS) ? [] : [GROUPS.at(-1)!])].map(g => el('button', {
      type: 'button', id: `jenis-${g.name}`, aria: { pressed: String(g.name === group) }, onclick: () => { group = g.name; chosen = ''; draw() },
    }, g.name || t('Semua', 'All'))))
    const now = GROUPS.find(g => g.name === group)
    const shown = KINDS.flatMap(k => (!now || now.kinds.includes(k) ? all.filter(i => i.type === k) : []))
    // Untouched when nothing changed, so the page does not jump.
    const nodes = liked ? favourites.map(again) : shown.map(choice)
    tray.classList.toggle('lagi-pakai', liked)
    if (nodes.length !== tray.children.length || nodes.some((n, x) => n !== tray.children[x])) {
      const at = [tray.scrollLeft, tray.scrollTop] as const
      tray.replaceChildren(...nodes)
      ;[tray.scrollLeft, tray.scrollTop] = at
    }
    const list = [group, day, week0, occasion, done].join()
    if (list !== listed) tray.scrollTo(0, 0)
    listed = list
    if (!nodes.length) {
      const nothing = group === EXTRAS && !items.some(i => ACCESSORIES.includes(i.type))
      tray.replaceChildren(el('p', {}, nothing ? t('Belum ada aksesoris. Foto tas, kerudung, perhiasan, topi, atau ikat pinggang, lalu tambahkan seperti baju.', 'No accessories yet. Photograph a bag, headscarf, jewellery, hat or belt, and add it like clothes.')
        : done ? '' : occasion ? t(`Tidak ada lagi yang muat untuk ${occasion}.`, `Nothing else for “${label(occasion)}”.`) : t('Tidak ada lagi yang muat.', 'Nothing else that fits.')),
      nothing ? el('button', { type: 'button', className: 'tautan', onclick: () => add.click() }, t('Tambah aksesoris', 'Add accessories')) : '')
    }
  }

  function draw() {
    const { items, outfit } = room
    for (const id of locks) if (!slotWith(outfit, id)) locks.delete(id) // a lock ends when its piece leaves
    const none = !items.length, focus = document.activeElement?.id
    if (!document.querySelector('dialog[open]')) visit(done ? '/week' : '/day')

    weekLabel.textContent = weekName(week0)
    back.hidden = none || (!done && date(day) === today())
    arrows()
    const skies = DAYS.map((_, d) => forecast(room.sky, date(d)))
    days.replaceChildren(...DAYS.map((name, d) => {
      const o = outfitOf(d), current = d === day && !done, plan = occasionFor(purposeOf(d), items)
      return el('button', { type: 'button', id: `hari-${d}`, aria: { current: String(current), label: `${name} ${dateOf(date(d))}, ${isComplete(o) ? t('outfit siap', 'outfit ready') : isRest(d) ? t('tanpa outfit', 'no outfit') : `${t('belum ada outfit', 'no outfit yet')}${plan && `, ${occasionWord(plan)}`}`}${skies[d] ? `, ${skies[d].text}` : ''}` }, onclick: () => open(d) },
        el('span', {}, el('b', {}, String(dateOf(date(d)))), name.slice(0, 3), skies[d] ? icon(skies[d].icon) : ''), Object.keys(o).length > 0 ? picture(o) : el('small', { className: isRest(d) ? 'pena libur' : 'pena' }, isRest(d) ? t('tanpa outfit', 'no outfit') : occasionWord(plan)), isComplete(o) && icon('check'))
    }))
    const scrolled = purpose.scrollLeft
    purpose.replaceChildren(...['', ...occasionsOf(items)].map(o => el('button', {
      type: 'button', id: `acara-${o}`, aria: { pressed: String(o === occasion && !resting()) }, onclick: () => choose(o),
    }, o ? label(o) : t('Semua', 'All'))))
    purpose.scrollLeft = scrolled

    const now = pasted(day) ? saved.get(date(day)) : undefined
    past.hidden = done || none
    const gone = now?.gone.map(name => nameOf({ name, sample: true })).join(', ')
    const on = date(day), diary = room.notes.get(on), late = room.drafts.get(on), draft = late?.note ?? diary?.note
    const dirty = now && on >= today() ? Object.values(outfitOf(day)).filter(i => i.washing) : []
    past.replaceChildren(el('button', { type: 'button', id: 'catat', className: draft ? 'pena tertulis' : 'pena', onclick: () => openDiary(room, on, !draft) },
      !!diary?.photo && el('img', { src: photoURL(on), alt: t('Foto hari ini', 'Photo of this day') }), el('span', {}, draft || (diary?.photo ? t('tulis sesuatu', 'write something') : on > today() ? t(`catatan untuk ${DAYS[day]!.toLowerCase()}…`, `note for ${DAYS[day]!.toLowerCase()}…`) : t('tulis catatan', 'write a note'))),
      !!late && el('small', {}, t('belum tersimpan', 'not saved yet'))))
    if (dirty.length) past.append(el('p', {}, t(`Masih di cucian: ${dirty.map(nameOf).join(', ')}.`, `Still in the wash: ${dirty.map(nameOf).join(', ')}.`)))
    past.append(...(now?.gone.length ? [el('p', {}, now.day < today() ? t(`Juga dipakai: ${gone}. Sudah dihapus dari lemari.`, `Also worn: ${gone}. No longer in the wardrobe.`) : t(`Sudah dihapus dari lemari: ${gone}.`, `No longer in the wardrobe: ${gone}.`))] : []))
    if (now) {
      const clear = el('button', { type: 'button', className: 'tautan' }, t('Hapus outfit ini', 'Remove this outfit'))
      clear.onclick = () => void busy(clear, t('Menghapus…', 'Removing…'), async () => {
        await write(() => api.plan(now.day, [], false, null)) // the usual week counts again
        saved.delete(now.day)
        say(t(`Outfit ${dayName(now.day)} dihapus.`, `The outfit of ${dayName(now.day)} is removed.`))
        draw()
        document.getElementById(`hari-${day}`)?.focus()
      })
      past.append(clear)
    }

    // The newest shoes and bag, and on top something to wear: small jewellery would not be recognised.
    const few = [['sepatu'], ['tas', 'luaran'], ['atasan', 'terusan']].flatMap(kinds => items.findLast(i => kinds.includes(i.type)) ?? []), heap = few.length ? few : items.slice(-3)
    const top = heap.map(i => `${i.id}-${i.photo}`).join()
    if (pile.dataset.top !== top) { pile.dataset.top = top; pile.replaceChildren(...heap.map(sticker)) }
    const [n, word] = many(items.length, 'baju', 'piece').split(' ')
    pieces.replaceChildren(el('span', { className: 'panjang' }, t('isi lemari', 'my wardrobe')), el('span', { className: 'pendek' }, t('koleksi', 'wardrobe')), el('small', {}, n!))
    closet.ariaLabel = `${t('Isi lemari', 'My wardrobe')}, ${n} ${word}`
    closet.hidden = none
    mix.textContent = SLOTS.some(locked) ? t('Acak sisanya', 'Shuffle the rest') : t('Acak', 'Shuffle')
    fit.disabled = !Object.keys(outfit).length
    // The heading and the circled date say which day.
    const to = ahead(), here = monday(today())
    save.textContent = saving ? t('Menempel…', 'Sticking in…')
      : done ? (!weekReady() ? t('Lanjut menyiapkan', 'Continue planning') : to === here ? t('Kembali ke minggu ini', 'Back to this week') : to === plus(here, 7) ? t('Siapkan minggu depan', 'Plan next week') : t('Siapkan minggu berikutnya', 'Plan the week after'))
      : resting() ? t('Lanjut', 'Next') : t('Tempel', 'Stick it in')
    save.disabled = saving || (done ? weekReady() && later.disabled : !resting() && !isComplete(outfit))
    for (const e of [purpose, manage, mix, fit, kinds]) e.hidden = done || none
    book.classList.toggle('kosong', none)
    book.classList.toggle('utuh', done && !none)
    if (none) extra.hidden = true
    diaryLink.hidden = !none
    const sky = done ? undefined : forecast(room.sky, date(day)), wash = items.filter(i => i.washing).length
    whole.hidden = none || done
    weather.hidden = none || done || (!!room.sky.place && !sky) || (!room.sky.place && date(day) < today())
    weather.replaceChildren(sky ? icon(sky.icon) : '', sky ? el('span', {}, el('span', { className: 'panjang' }, `${room.sky.place} `), sky.text) : t('Cuaca di kota mana?', 'Weather for which city?'))
    weather.ariaLabel = sky ? `${room.sky.place} ${sky.text}` : null // a phone has no room for the city
    washing.hidden = !wash
    washing.textContent = t(`Cucian (${wash})`, `Laundry (${wash})`)
    const liked = favourite()
    heart.hidden = done || none || !isComplete(outfit)
    heart.ariaPressed = String(!!liked)
    heart.ariaLabel = heart.title = liked ? t('Hapus dari favorit', 'Remove from favourites') : t('Simpan sebagai favorit', 'Keep as a favourite')
    month.textContent = none ? '' : `${done ? '' : `${dateOf(date(day))} `}${monthName(date(done ? 0 : day).slice(0, 7))}`

    if (none) {
      const demo = (forMen: boolean, text: string) => {
        const b = el('button', { type: 'button' }, text)
        b.onclick = () => void busy(b, t('Menempel baju…', 'Sticking clothes in…'), async () => { await api.addSamples(forMen); count('examples-added'); await room.reload() })
        return b
      }
      laid = ''
      title.textContent = t('Bukunya masih kosong', 'The book is still empty')
      spread.replaceChildren(el('div', { className: 'mulai' },
        el('p', {}, t('Foto baju Anda satu per satu, digantung atau dibentangkan di kasur. Latarnya dihapus otomatis, lalu bajunya jadi stiker di buku ini.', 'Photograph your clothes one by one, hung up or laid out on the bed. The background is removed and each piece becomes a sticker in this book.')),
        el('div', { className: 'aksi' }, el('button', { type: 'button', className: 'utama', onclick: () => add.click() }, t('Tambah baju', 'Add clothes'))),
        el('p', {}, t('Atau coba dulu dengan 18 baju contoh:', 'Or try it first with 18 example clothes:')),
        el('div', { className: 'aksi' }, demo(false, t('Baju wanita', 'Women’s clothes')), demo(true, t('Baju pria', 'Men’s clothes')))))
      return
    }
    drawChoices()
    drawWeek()
    const page = JSON.stringify([week0, done || day, done ? DAYS.map((_, d) => [Object.values(outfitOf(d)), isRest(d), pasted(d), missing(d)]) : [Object.values(outfit), resting(), chosen, SLOTS.filter(locked)]])
    const fresh = page !== laid || !spread.firstElementChild
    laid = page
    if (done) {
      const ready = DAYS.filter((_, d) => isComplete(outfitOf(d))).length, over = plus(week0, 6) < today()
      title.textContent = over ? t(`${ready || 'Belum ada'} outfit tersimpan`, `${ready ? many(ready, '', 'outfit') : 'No outfits'} saved`)
        : DAYS.every((_, d) => isRest(d) || isComplete(outfitOf(d))) ? t('Outfit seminggu siap', 'The week is ready') : !weekReady() ? t('Outfit seminggu', 'Outfits of the week') : t('Sisa minggu ini siap', 'The rest of the week is ready')
      if (fresh) spread.replaceChildren(el('ol', { className: 'rekap', aria: { label: t('Outfit seminggu', 'Outfits of the week') } }, ...DAYS.map((name, d) => el('li', {}, el('button', {
        type: 'button', aria: { label: `${t('Buka', 'Open')} ${name}${isRest(d) || !pasted(d) ? `, ${missing(d)}` : ''}` }, onclick: () => { open(d); document.getElementById(`hari-${d}`)?.focus() },
      }, isRest(d) || !pasted(d) ? el('span', { className: 'susunan libur pena' }, missing(d)) : picture(outfitOf(d)), el('span', { className: 'pena' }, name.toLowerCase()))))))
    } else if (resting()) {
      title.textContent = t(`${DAYS[day]} tanpa outfit`, `${DAYS[day]}, no outfit`)
      if (fresh) spread.replaceChildren(el('p', { className: 'mulai' }, t('Tidak ada yang perlu disiapkan. Kalau ternyata pergi, pilih acaranya atau langsung pilih stikernya.', 'Nothing to prepare. Going out after all? Choose the occasion, or just pick a sticker.')))
    } else {
      // Only named when it is true for everything that is worn.
      const pieces = Object.values(outfit), fits = occasion && pieces.length > 0 && pieces.every(i => i.occasions.includes(occasion))
      title.textContent = !fits ? DAYS[day]! : heading(DAYS[day]!, occasion)
      if (fresh) spread.replaceChildren(pieces.length ? collage(outfit, {
        chosen, locked,
        pick(k) {
          chosen = chosen === k ? '' : k
          group = chosen ? GROUPS.find(g => g.kinds.includes(kindOf(k)))!.name : ''
          draw()
          if (chosen) tray.scrollIntoView({ block: 'nearest' }) // on a phone it may be below the screen
        },
      }) : el('p', { className: 'mulai' }, t('Belum ada outfit. Pilih stiker, atau tekan Acak.', 'No outfit yet. Pick a sticker, or press Shuffle.')))
    }
    if (titled !== title.textContent) { titled = title.textContent; pen(title) }
    if (fresh) show()
    const colours = done || resting() ? [] : [...new Set(Object.values(outfit).flatMap(i => splitColours(i.color)))].filter(colourHex).slice(0, 5)
    dabs.hidden = !colours.length
    if (dabs.dataset.of !== colours.join()) {
      dabs.dataset.of = colours.join()
      dabs.replaceChildren(...colours.map(c => { const i = el('i'); i.style.background = colourHex(c)!; return i }))
      dabs.title = colours.map(colourWord).join(', ')
      dabs.ariaLabel = `${t('Warna', 'Colours')}: ${dabs.title}`
      ;[...dabs.children].forEach((e, n) => land(e, 60 * n))
    }
    if (focus) {
      const same = document.getElementById(focus) ?? document.getElementById(`pakai-${slotWith(outfit, Number(focus.replace('baju-', '')))}`)
        ?? document.getElementById(`jenis-${group}`) // the button went together with its sticker
      same?.focus({ preventScroll: true })
    }
  }

  document.addEventListener('visibilitychange', awake)
  addEventListener('pageshow', awake)
  addEventListener('online', sendDrafts)
  ;[room.items, favourites] = await Promise.all([api.items(), api.favourites()])
  saved = await fetchWeek(week0)
  app.replaceChildren(book)
  start()
  void readSky()
  void sendDrafts()
  return () => { ended = true; roomy.removeEventListener('change', arrange); removeEventListener('online', sendDrafts); onePage.removeEventListener('change', arrange); document.removeEventListener('visibilitychange', awake); removeEventListener('pageshow', awake) }
}

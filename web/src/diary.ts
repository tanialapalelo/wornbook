import { photoURL, type Saved } from './api'
import { visit } from './count'
import { dateName, dateOf, dayName, daysOf, FIRST_WEEK, lastWeek, monthName, monthShort, nextMonth, plus, today, weekday, type Day } from './dates'
import { busy, el, problem, spread } from './dom'
import { icon } from './icons'
import { nameOf, t } from './lang'
import { clean } from './drafts'
import { picture } from './page'
import { open, toJPEG } from './photo'
import type { Room } from './room'
import { DAYS, label, occasionFor, REST, toOutfit } from './rules'
import { forecast } from './weather'

/** A month on the left page; on the right one day of it: outfit, photo and what was written. */
export function openDiary(room: Room, start: Day, write = false) {
  let month = start.slice(0, 7), wanted = month, day = start
  let saved = new Map<Day, Saved>()
  const now = today(), end = plus(lastWeek(now), 6)

  const arrow = (step: 1 | -1) => el('button', {
    type: 'button', className: 'panah', aria: { label: step < 0 ? t('Bulan sebelumnya', 'Previous month') : t('Bulan berikutnya', 'Next month') }, onclick: () => void go(nextMonth(wanted, step)),
  }, icon(step < 0 ? 'left' : 'right'))
  const back = arrow(-1), on = arrow(1)
  const home = el('button', { type: 'button', id: 'ke-hari-ini', className: 'tautan', onclick: () => {
    const at = () => { if (document.activeElement === document.body) document.getElementById(`tgl-${now}`)?.focus() }
    if (month === now.slice(0, 7) && wanted === month) { choose(now); at() }
    else void go(now.slice(0, 7), now).then(at)
  } }, t('Hari ini', 'Today'))
  const small = matchMedia('(max-width:860px)')
  const name = el('h1', { className: 'judul', aria: { live: 'polite' } })
  const grid = el('ol', { className: 'kalender' })
  const page = el('section', { className: 'halaman kanan', aria: { label: t('Satu hari', 'One day') } })
  visit('/calendar')
  const d = spread(t('Kalender', 'Calendar'), el('div', { className: 'halaman kiri' },
    el('header', { className: 'bulan' }, name, home, back, on),
    el('div', { className: 'hari', aria: { hidden: 'true' } }, ...DAYS.map(n => el('span', {}, n.slice(0, 3)))), grid), page, () => {
    flush()
    room.merged = () => {}
    removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', flush)
    if (document.activeElement === document.body) document.getElementById('catat')?.focus()
  })
  // A phone may close the page without another word.
  addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', flush)
  d.classList.add('diari')

  let text: HTMLTextAreaElement | undefined, timer = 0
  let base = '' // the stored note this text began with
  const state = el('small', { aria: { role: 'status' } })
  function flush() {
    clearTimeout(timer)
    if (text && room.drafts.get(day)) void send(day)
  }
  async function send(on: Day) {
    const mine = () => on === day && d.open
    if (mine()) state.textContent = t('Menyimpan…', 'Saving…')
    try {
      const note = await room.sendNote(on)
      if (mine() && !room.drafts.get(on)) { base = note; state.textContent = t('Tersimpan', 'Saved') }
      mark(on)
    } catch (e) {
      problem(e)
      if (mine()) state.textContent = t('Belum tersimpan', 'Not saved yet')
    }
  }
  const grow = () => { if (text) { text.style.height = 'auto'; text.style.height = `${text.scrollHeight}px` } }
  room.merged = (on, note) => { if (on === day && text) { text.value = note; grow() } }

  const outfitOf = (on: Day) => toOutfit(saved.get(on)?.items ?? [], room.items)
  const purposeOf = (on: Day) => saved.get(on)?.occasion ?? room.usual[weekday(on)]!
  const without = (on: Day) => purposeOf(on) === REST ? t('tanpa outfit', 'no outfit needed') : on < now ? t('tidak ada outfit tersimpan', 'no outfit saved') : t('belum ada outfit', 'no outfit yet')
  function cell(on: Day) {
    const o = saved.get(on), has = !!o && o.items.length + o.gone.length > 0, note = room.notes.get(on)
    const about = [has ? t('ada outfit', 'outfit') : without(on), note?.note && t('ada catatan', 'note'), note?.photo && t('ada foto', 'photo')].filter(x => !!x)
    return el('button', {
      type: 'button', id: `tgl-${on}`, className: [on === now && 'kini', on > now && 'nanti', note && 'tercatat'].filter(x => !!x).join(' '), disabled: on < FIRST_WEEK || on > end,
      aria: { pressed: String(on === day), label: `${dayName(on)}, ${about.join(', ')}`, ...(on === now && { current: 'date' }) },
      onclick: () => { choose(on); if (narrow.matches) page.scrollIntoView({ block: 'start', behavior: 'smooth' }) },
    }, el('b', {}, String(dateOf(on))), !!o?.items.length && picture(outfitOf(on)))
  }
  const narrow = matchMedia('(max-width:860px) and (orientation:portrait)')
  /** Shows a date anew, keeping the focus on it. */
  function mark(on: Day) {
    const old = document.getElementById(`tgl-${on}`)
    if (!old) return
    const had = document.activeElement === old, fresh = cell(on)
    old.replaceWith(fresh)
    if (had) fresh.focus()
  }

  function choose(on: Day) {
    if (on === day && text) return
    flush()
    const was = day
    day = on
    mark(was)
    mark(day)
    drawDay()
  }

  function drawDay() {
    home.hidden = day === now
    const on = day, o = saved.get(on), outfit = outfitOf(on), sky = forecast(room.sky, on)
    const purpose = occasionFor(purposeOf(on), room.items)
    state.textContent = room.drafts.get(on) ? t('Belum tersimpan', 'Not saved yet') : ''
    base = room.notes.get(on)?.note ?? ''
    const area = text = el('textarea', { id: 'tulis', maxLength: 500, value: room.drafts.get(on)?.note ?? base, placeholder: on > now ? t('misalnya: bawa payung, pinjam sepatu Ibu', 'for example: bring an umbrella, borrow Mum’s shoes') : t('bagaimana harinya?', 'how was it?'), aria: { label: t(`Catatan ${dayName(on)}`, `Note for ${dayName(on)}`) } })
    area.oninput = () => {
      grow()
      state.textContent = ''
      const was = room.drafts.get(on)?.was ?? base
      if (clean(area.value) === was && !room.sending(on)) room.drafts.drop(on) // as it was
      else room.drafts.set(on, { note: area.value, was })
      clearTimeout(timer)
      timer = window.setTimeout(flush, 1200)
    }
    area.onchange = flush

    const pick = (words: string) => {
      const input = el('input', { type: 'file', accept: 'image/*' })
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return
        input.value = '' // so the same one can be chosen again
        state.textContent = t('Menempel foto…', 'Sticking the photo in…')
        try {
          await room.setPhoto(on, await toJPEG(await open(file, 1280)))
          mark(on)
          if (day === on) { state.textContent = ''; drawPhoto() }
        } catch (e) { problem(e); if (day === on) state.textContent = '' }
      }
      return el('label', { className: 'tautan unggah' }, words, input)
    }
    const dropping = () => {
      const drop = el('button', { type: 'button', className: 'tautan' }, t('Hapus foto', 'Remove photo'))
      let sure = false
      drop.onclick = () => {
        if (!sure) { sure = true; drop.textContent = t('Yakin hapus? Tekan lagi', 'Sure? Press again'); return }
        void busy(drop, t('Menghapus…', 'Removing…'), async () => { await room.setPhoto(on, null); mark(on); if (day === on) drawPhoto() })
      }
      return drop
    }
    const worn = Object.values(outfit)
    const sheet = el('div', { className: 'lembar' }), actions = el('div', { className: 'aksi' })
    /** The text beside it stays as it is: someone may be typing. */
    function drawPhoto() {
      const photo = !!room.notes.get(on)?.photo, had = actions.contains(document.activeElement) || document.activeElement === document.body
      sheet.replaceChildren(
        worn.length ? el('div', { className: 'dipakai' }, picture(outfit)) : o?.gone.length ? '' : el('p', { className: 'pena sepi' }, without(on)),
        photo ? el('img', { src: photoURL(on), className: 'potret', alt: t(`Foto ${dayName(on)}`, `Photo of ${dayName(on)}`) }) : '')
      const choose = on <= now ? pick(photo ? t('Ganti foto', 'Change photo') : t('Tempel foto hari itu', 'Add a photo of the day')) : ''
      actions.replaceChildren(
        el('button', { type: 'button', onclick: () => { d.close(); room.show(on).catch(problem) } }, worn.length ? t('Buka di buku', 'Open in the book') : t('Pilih outfit', 'Choose an outfit')),
        choose, photo ? dropping() : '', state)
      if (had && choose) choose.querySelector('input')?.focus()
    }
    drawPhoto()
    page.replaceChildren(
      el('header', {}, el('h2', { className: 'judul' }, dateName(on)),
        el('p', {}, [purpose && label(purpose), sky?.text].filter(x => !!x).join(' · '))),
      sheet,
      !!o?.gone.length && el('p', {}, t('Sudah dihapus dari lemari: ', 'No longer in the wardrobe: ') + o.gone.map(name => nameOf({ name, sample: true })).join(', ')) || '',
      area, actions)
    grow()
  }

  async function go(m: string, to?: Day) {
    wanted = m
    let fresh: Map<Day, Saved>
    try { fresh = await room.plans(`${m}-01`, plus(`${nextMonth(m, 1)}-01`, -1)) } catch (e) {
      problem(e)
      if (text) { wanted = month; return }
      name.textContent = monthName(m)
      page.replaceChildren(el('p', {}, t('Bulan ini belum bisa dibuka.', 'This month could not be opened.')), el('button', { type: 'button', className: 'tautan', onclick: () => void go(m) }, t('Coba lagi', 'Try again')))
      return
    }
    if (wanted !== m || !d.open) return // another month was asked for meanwhile
    flush()
    month = m
    saved = fresh
    name.textContent = small.matches ? monthShort(m) : monthName(m)
    const had = document.activeElement
    back.disabled = m <= FIRST_WEEK.slice(0, 7)
    on.disabled = m >= end.slice(0, 7)
    if (had === back && back.disabled) on.focus()
    if (had === on && on.disabled) back.focus()
    // Another month opens on its last day with something in it.
    if (to) day = to
    else if (!day.startsWith(m)) {
      day = m === now.slice(0, 7) ? now : [...fresh.values()].filter(o => o.items.length).at(-1)?.day ?? `${m}-01`
    }
    grid.replaceChildren(...daysOf(m).map((on, n) => {
      const li = el('li', {}, cell(on))
      if (!n) li.style.gridColumnStart = String(weekday(on) + 1)
      return li
    }))
    drawDay()
    if (write) { write = false; text?.focus() }
  }
  void go(month)
}

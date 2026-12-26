import { photoURL, type Saved } from './api'
import { dateName, dateOf, dayName, daysOf, FIRST_WEEK, lastWeek, monthName, nextMonth, plus, today, weekday, type Day } from './dates'
import { busy, el, problem, spread } from './dom'
import { icon } from './icons'
import { nameOf, t } from './lang'
import { picture } from './page'
import { open, toJPEG } from './photo'
import type { Room } from './room'
import { DAYS, label, occasionFor, toOutfit } from './rules'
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
  const name = el('h1', { className: 'judul', aria: { live: 'polite' } })
  const grid = el('ol', { className: 'kalender' })
  const page = el('section', { className: 'halaman kanan', aria: { label: t('Satu hari', 'One day') } })
  const d = spread(t('Kalender', 'Calendar'), el('div', { className: 'halaman kiri' },
    el('header', { className: 'bulan' }, name, back, on),
    el('div', { className: 'hari', aria: { hidden: 'true' } }, ...DAYS.map(n => el('span', {}, n.slice(0, 3)))), grid), page, () => flush())
  d.classList.add('diari')

  /** What was typed and is not stored yet. */
  let text: HTMLTextAreaElement | undefined, timer = 0
  const state = el('small', { aria: { role: 'status' } })
  function flush() {
    clearTimeout(timer)
    if (text) void keep(day, text.value.trim())
  }
  async function keep(on: Day, note: string) {
    if (!room.drafts.has(on) && note === (room.notes.get(on)?.note ?? '')) return
    if (room.drafts.get(on) === note && state.textContent) return // on its way
    room.drafts.set(on, note)
    const mine = () => on === day && text?.value.trim() === note
    state.textContent = t('Menyimpan…', 'Saving…')
    try {
      await room.setNote(on, note)
      if (room.drafts.get(on) === note) room.drafts.delete(on)
      if (mine()) state.textContent = t('Tersimpan', 'Saved')
      mark(on)
    } catch (e) {
      problem(e)
      if (mine()) state.textContent = ''
    }
  }

  const outfitOf = (on: Day) => toOutfit(saved.get(on)?.items ?? [], room.items)
  function cell(on: Day) {
    const o = saved.get(on), has = !!o && o.items.length + o.gone.length > 0, note = room.notes.get(on)
    const about = [has ? t('ada outfit', 'outfit') : t('belum ada outfit', 'no outfit yet'), note?.note && t('ada catatan', 'note'), note?.photo && t('ada foto', 'photo')].filter(x => !!x)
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
    const on = day, o = saved.get(on), note = room.notes.get(on), outfit = outfitOf(on), sky = forecast(room.sky, on)
    const purpose = occasionFor(o?.occasion ?? room.usual[weekday(on)]!, room.items)
    state.textContent = ''
    const area = text = el('textarea', { id: 'tulis', maxLength: 500, value: room.drafts.get(on) ?? note?.note ?? '', placeholder: on > now ? t('ingat untuk hari ini…', 'to remember for this day…') : t('bagaimana harinya?', 'how was it?'), aria: { label: t(`Catatan ${dayName(on)}`, `Note for ${dayName(on)}`) } })
    const grow = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px` }
    area.oninput = () => { grow(); state.textContent = ''; clearTimeout(timer); timer = window.setTimeout(flush, 1200) }
    area.onchange = flush

    const pick = (words: string) => {
      const input = el('input', { type: 'file', accept: 'image/*' })
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return
        state.textContent = t('Menempel foto…', 'Sticking the photo in…')
        try {
          await room.setPhoto(on, await toJPEG(await open(file, 1280)))
          mark(on)
          if (day === on) { flush(); drawDay() }
        } catch (e) { problem(e); state.textContent = '' }
      }
      return el('label', { className: 'tautan unggah' }, words, input)
    }
    const drop = el('button', { type: 'button', className: 'tautan' }, t('Hapus foto', 'Remove photo'))
    let sure = false
    drop.onclick = () => {
      if (!sure) { sure = true; drop.textContent = t('Yakin hapus? Tekan lagi', 'Sure? Press again'); return }
      void busy(drop, t('Menghapus…', 'Removing…'), async () => { await room.setPhoto(on, null); mark(on); if (day === on) { flush(); drawDay() } })
    }
    const worn = Object.values(outfit)
    page.replaceChildren(
      el('header', {}, el('h2', { className: 'judul' }, dateName(on)),
        el('p', {}, [purpose && label(purpose), sky?.text].filter(x => !!x).join(' · '))),
      el('div', { className: 'lembar' },
        worn.length ? el('div', { className: 'dipakai' }, picture(outfit)) : el('p', { className: 'pena sepi' }, on < now ? t('tidak ada outfit tersimpan', 'no outfit saved') : t('belum ada outfit', 'no outfit yet')),
        !!note?.photo && el('img', { src: photoURL(on), className: 'potret', alt: t(`Foto ${dayName(on)}`, `Photo of ${dayName(on)}`) })),
      !!o?.gone.length && el('p', {}, t('Sudah dihapus dari lemari: ', 'No longer in the wardrobe: ') + o.gone.map(name => nameOf({ name, sample: true })).join(', ')) || '',
      area,
      el('div', { className: 'aksi' },
        el('button', { type: 'button', onclick: () => { d.close(); room.show(on).catch(problem) } }, worn.length ? t('Buka di buku', 'Open in the book') : t('Pilih outfit', 'Choose an outfit')),
        on <= now && pick(note?.photo ? t('Ganti foto', 'Change photo') : t('Tempel foto hari itu', 'Add a photo of the day')), !!note?.photo && drop, state))
    grow()
  }

  async function go(m: string) {
    wanted = m
    let fresh: Map<Day, Saved>
    try { fresh = await room.plans(`${m}-01`, plus(`${nextMonth(m, 1)}-01`, -1)) } catch (e) { wanted = month; return problem(e) }
    if (wanted !== m || !d.open) return // another month was asked for meanwhile
    flush()
    month = m
    saved = fresh
    name.textContent = monthName(m)
    const had = document.activeElement
    back.disabled = m <= [room.first || now, now].sort()[0]!.slice(0, 7)
    on.disabled = m >= end.slice(0, 7)
    if (had === back && back.disabled) on.focus()
    if (had === on && on.disabled) back.focus()
    // Another month opens on its last day with something in it.
    if (!day.startsWith(m)) {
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

import { api, type History } from './api'
import { dateOf, dayName, FIRST_WEEK, lastWeek, monthName, nextMonth, plus, today, weekday, daysOf } from './dates'
import { dialog, el, problem } from './dom'
import { icon } from './icons'
import { many, t } from './lang'
import { picture } from './page'
import type { Room } from './room'
import { DAYS, toOutfit } from './rules'

/** What was worn, a month at a time. A day opens in the room. */
export function openHistory(room: Room, month: string) {
  const name = el('h2')
  const arrow = (step: 1 | -1) => el('button', {
    type: 'button', className: 'panah', aria: { label: step < 0 ? t('Bulan sebelumnya', 'Previous month') : t('Bulan berikutnya', 'Next month') }, onclick: () => void go(nextMonth(month, step)),
  }, icon(step < 0 ? 'left' : 'right'))
  const back = arrow(-1), on = arrow(1)
  const grid = el('ol', { className: 'kalender' })
  const note = el('p', { aria: { role: 'status' } })
  const d = dialog(t('Riwayat', 'Calendar'), el('div', { className: 'isi' }, el('div', { className: 'bulan' }, back, name, on), note, grid))
  const now = today(), end = plus(lastWeek(now), 6)
  let wanted = month

  async function go(m: string) {
    wanted = m
    let saved: History
    try { saved = await api.outfits(`${m}-01`, plus(`${nextMonth(m, 1)}-01`, -1)) } catch (e) { return problem(e) }
    if (wanted !== m) return // another month was asked for meanwhile
    month = m
    name.textContent = monthName(m)
    // Back to the first outfit; from there on nothing is left to see.
    const had = document.activeElement
    back.disabled = m <= (saved.first || now).slice(0, 7)
    on.disabled = m >= end.slice(0, 7)
    if (had === back && back.disabled) on.focus()
    if (had === on && on.disabled) back.focus()
    const outfits = saved.days.filter(o => o.items.length || o.gone.length), some = outfits.length
    note.textContent = some ? t(`${some} outfit tersimpan. Tekan satu hari untuk membukanya.`, `${many(some, '', 'outfit')} saved. Press a day to open it.`) : t('Belum ada outfit di bulan ini.', 'No outfits this month yet.')
    grid.replaceChildren(...DAYS.map(n => el('li', { className: 'hari', aria: { hidden: 'true' } }, n.slice(0, 3))), ...daysOf(m).map((day, n) => {
      const o = outfits.find(o => o.day === day)
      const cell = el('li', {}, el('button', {
        type: 'button', disabled: day < FIRST_WEEK || day > end,
        aria: { label: `${dayName(day)}, ${o ? t('lihat outfit', 'see the outfit') : t('belum ada outfit', 'no outfit yet')}`, ...(day === now && { current: 'date' }) },
        onclick: () => { d.close(); room.show(day).catch(problem) },
      }, el('span', {}, String(dateOf(day))),
      !!o?.items.length && picture(toOutfit(o.items, room.items)),
      !!o?.gone.length && el('small', {}, t(`${o.gone.length} baju dihapus`, `${o.gone.length} removed`))))
      if (!n) cell.style.gridColumnStart = String(weekday(day) + 1)
      return cell
    }))
  }
  void go(month)
}

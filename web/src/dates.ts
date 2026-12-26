// Dates as text, such as "2026-12-25", always in the user's own time zone.
import { lang, t } from './lang'
import { DAYS } from './rules'

export type Day = string

const date = (d: Day) => {
  const [y, m, n] = d.split('-').map(Number)
  return new Date(y!, m! - 1, n)
}
const text = (d: Date): Day =>
  [String(d.getFullYear()).padStart(4, '0'), ...[d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0'))].join('-')
const show = (d: Day, options: Intl.DateTimeFormatOptions) => date(d).toLocaleDateString(lang === 'en' ? 'en-GB' : 'id-ID', options)

export const today = (now = new Date()): Day => text(now)
export function plus(d: Day, days: number): Day {
  const x = date(d)
  x.setDate(x.getDate() + days)
  return text(x)
}
/** 0 is Monday. */
export const weekday = (d: Day) => (date(d).getDay() + 6) % 7
export const monday = (d: Day): Day => plus(d, -weekday(d))
/** How far ahead can be planned; the server allows a little more. */
export const lastWeek = (now: Day): Day => plus(monday(now), 8 * 7)
export const FIRST_WEEK: Day = '2020-01-06'

export const dateOf = (d: Day) => date(d).getDate()
/** "Monday 21 Dec", with the year when it is not this one. */
export const dayName = (d: Day, now = today()) =>
  `${DAYS[weekday(d)]} ${show(d, { day: 'numeric', month: 'short', ...(d.slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' }) })}`
/** "Thursday 25 December". */
export const dateName = (d: Day) => `${DAYS[weekday(d)]} ${show(d, { day: 'numeric', month: 'long' })}`
/** "Dec 2026", where the whole name does not fit. */
export const monthShort = (d: string) => show(`${d.slice(0, 7)}-01`, { month: 'short', year: 'numeric' })
export const weekName = (week: Day, now = today()) => {
  const end = plus(week, 6), here = monday(now)
  const near = { [plus(here, -7)]: t('Minggu lalu', 'Last week'), [here]: t('Minggu ini', 'This week'), [plus(here, 7)]: t('Minggu depan', 'Next week') }[week]
  if (near) return near
  const year = end.slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' as const }
  return week.slice(0, 7) === end.slice(0, 7)
    ? `${dateOf(week)}–${show(end, { day: 'numeric', month: 'short', ...year })}`
    : `${show(week, { day: 'numeric', month: 'short' })} – ${show(end, { day: 'numeric', month: 'short', ...year })}`
}

/** Months as "2026-12". */
export const monthName = (m: string) => show(`${m}-01`, { month: 'long', year: 'numeric' })
export const nextMonth = (m: string, step: 1 | -1) => plus(`${m}-01`, step > 0 ? 31 : -1).slice(0, 7)
export function daysOf(m: string): Day[] {
  const all: Day[] = []
  for (let d = `${m}-01`; d.startsWith(m); d = plus(d, 1)) all.push(d)
  return all
}

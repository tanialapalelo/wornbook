import { expect, test } from 'vitest'
import { homeWeek, monday, nextMonth, plus, today, weekName, workdays } from './dates'

test('days and weeks go across months, years and leap days', () => {
  expect(plus('2026-12-31', 1)).toBe('2027-01-01')
  expect(plus('2028-02-28', 1)).toBe('2028-02-29')
  expect(monday('2027-01-01')).toBe('2026-12-28')
  expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
})

test('in the weekend the next week is prepared', () => {
  expect(homeWeek('2026-12-25')).toBe('2026-12-21')
  expect(homeWeek('2026-12-26')).toBe('2026-12-28')
  expect(homeWeek('2026-12-27')).toBe('2026-12-28')
  expect(homeWeek('2026-12-28')).toBe('2026-12-28')
})

test('weeks have a name people use', () => {
  expect(weekName('2026-12-21', '2026-12-25')).toBe('Minggu ini')
  expect(weekName('2026-12-28', '2026-12-25')).toBe('Minggu depan')
  expect(weekName('2026-12-14', '2026-12-25')).toBe('Minggu lalu')
  expect(weekName('2026-12-28', '2026-12-26')).toBe('Minggu depan')
  expect(weekName('2026-12-21', '2026-12-26')).toBe('Minggu ini')
  expect(weekName('2026-12-07', '2026-12-25')).toBe('7–11 Des')
  expect(weekName('2027-02-01', '2026-12-25')).toBe('1–5 Feb 2027')
  expect(weekName('2026-11-30', '2026-12-25')).toBe('30 Nov – 4 Des')
})

test('months', () => {
  expect(nextMonth('2026-12', 1)).toBe('2027-01')
  expect(nextMonth('2027-01', -1)).toBe('2026-12')
  expect(workdays('2026-02')).toHaveLength(20)
  expect(workdays('2026-08')[0]).toBe('2026-08-03')
})

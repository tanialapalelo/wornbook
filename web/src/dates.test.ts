import { expect, test } from 'vitest'
import { daysOf, lastWeek, monday, nextMonth, plus, today, weekday, weekName } from './dates'

test('days and weeks go across months, years and leap days', () => {
  expect(plus('2026-12-31', 1)).toBe('2027-01-01')
  expect(plus('2028-02-28', 1)).toBe('2028-02-29')
  expect(monday('2027-01-01')).toBe('2026-12-28')
  expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
})

test('the weekend belongs to the week before it', () => {
  expect(monday('2026-12-26')).toBe('2026-12-21')
  expect(monday('2026-12-27')).toBe('2026-12-21')
  expect(monday('2026-12-28')).toBe('2026-12-28')
  expect(weekday('2026-12-27')).toBe(6)
  expect(lastWeek('2026-12-27')).toBe('2027-02-15')
})

test('weeks have a name people use', () => {
  expect(weekName('2026-12-21', '2026-12-25')).toBe('Minggu ini')
  expect(weekName('2026-12-28', '2026-12-25')).toBe('Minggu depan')
  expect(weekName('2026-12-14', '2026-12-25')).toBe('Minggu lalu')
  expect(weekName('2026-12-28', '2026-12-26')).toBe('Minggu depan')
  expect(weekName('2026-12-21', '2026-12-26')).toBe('Minggu ini')
  expect(weekName('2026-12-07', '2026-12-25')).toBe('7–13 Des')
  expect(weekName('2027-02-01', '2026-12-25')).toBe('1–7 Feb 2027')
  expect(weekName('2026-11-30', '2026-12-25')).toBe('30 Nov – 6 Des')
})

test('months', () => {
  expect(nextMonth('2026-12', 1)).toBe('2027-01')
  expect(nextMonth('2027-01', -1)).toBe('2026-12')
  expect(daysOf('2026-02')).toHaveLength(28)
  expect(daysOf('2026-08')[0]).toBe('2026-08-01')
})

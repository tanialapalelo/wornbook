import { expect, test } from 'vitest'
import { coatChance, forecast } from './weather'

const sky = (code: number, max: number, rain: number) => ({ place: 'Jakarta', days: [{ day: '2026-12-26', code, min: 20, max, rain }] })

test('the weather in words', () => {
  const words = (code: number, rain: number) => forecast(sky(code, 31, rain), '2026-12-26')!.text
  expect(words(0, 5)).toBe('20–31°, sunny')
  expect(words(61, 90)).toBe('20–31°, rain')
  expect(words(80, 55)).toBe('20–31°, rain likely')
  expect(words(51, 20)).toBe('20–31°, cloudy')
  expect(words(95, 60)).toBe('20–31°, thunderstorms')
  expect(forecast(sky(0, 31, 0), '2026-12-27')).toBeUndefined()
})

test('cold and rain ask for outerwear, heat does not', () => {
  const chance = (max: number, rain: number) => coatChance(sky(3, max, rain), '2026-12-26')
  expect(chance(15, 0)).toBe(1)
  expect(chance(26, 80)).toBeGreaterThan(chance(26, 0))
  expect(chance(33, 0)).toBeLessThan(0.2)
  expect(coatChance({ place: '', days: [] }, '2026-12-26')).toBe(0.5)
})

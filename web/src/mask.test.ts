import { expect, test } from 'vitest'
import { bounds, firm, keepMain, SIDE, toInput } from './mask'

const W = 60, H = 50
const draw = (...rects: [number, number, number, number][]) => {
  const m = new Float32Array(W * H)
  for (const [x, y, w, h] of rects) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) m[j * W + i] = 1
  return m
}

test('a line on the floor and a crumb go, the garment stays whole', () => {
  const garment: [number, number, number, number] = [15, 10, 25, 30]
  const out = keepMain(draw(garment, [40, 20, 20, 2], [2, 2, 6, 6]), W, H)
  expect(bounds(out, W, H)!.x).toBeCloseTo(15 / W)
  expect(bounds(out, W, H)!.w).toBeLessThan(31 / W)
  expect(out[2 * W + 3]).toBe(0)
  expect(out[10 * W + 15]).toBe(1)
})

test('two shoes lying apart both stay', () => {
  const m = draw([5, 10, 18, 25], [35, 12, 18, 25])
  expect(keepMain(m, W, H)).toEqual(m)
})

test('nothing found', () => {
  expect(bounds(keepMain(new Float32Array(W * H), W, H), W, H)).toBeNull()
})

test('the guess is stretched and firmed', () => {
  const f = firm(new Float32Array([0.2, 0.4, 0.6]))
  expect([f[0], f[2]]).toEqual([0, 1])
})

test('model input is scaled by the brightest pixel', () => {
  const px = new Uint8ClampedArray(SIDE * SIDE * 4).fill(100)
  expect(toInput(px)[0]).toBeCloseTo((1 - 0.485) / 0.229)
})

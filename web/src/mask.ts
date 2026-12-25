// Turning the model's rough guess into a clean cut-out mask.

export const SIDE = 320
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225]

/** RGBA pixels of a SIDE x SIDE picture as the model's input. */
export function toInput(rgba: Uint8ClampedArray): Float32Array {
  const n = SIDE * SIDE, out = new Float32Array(n * 3)
  let max = 1
  for (let i = 0; i < rgba.length; i++) if (i % 4 !== 3 && rgba[i]! > max) max = rgba[i]!
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = (rgba[i * 4 + c]! / max - MEAN[c]!) / STD[c]!
  return out
}

/** Stretches the guess to 0..1 and firms up its edge. */
export function firm(raw: Float32Array): Float32Array {
  let lo = Infinity, hi = -Infinity
  for (const v of raw) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
  const span = hi - lo || 1
  return raw.map(v => Math.min(1, Math.max(0, ((v - lo) / span - 0.35) / 0.4)))
}

/**
 * Keeps the garment and drops stray bits, such as a seam between floor tiles.
 * Thin lines are cut off first by eroding, then what is left of the biggest
 * piece grows back to its own edge.
 */
export function keepMain(mask: Float32Array, w: number, h: number): Float32Array {
  const solid = Uint8Array.from(mask, v => (v > 0.5 ? 1 : 0))
  const near = (src: Uint8Array, r: number, all: boolean) => {
    const pass = (s: Uint8Array, step: number, len: number) => {
      const out = new Uint8Array(s.length)
      for (let i = 0; i < s.length; i++) {
        const at = step === 1 ? i % w : Math.floor(i / w)
        let v = all ? 1 : 0
        for (let d = -r; d <= r; d++) {
          const inside = at + d >= 0 && at + d < len
          const x = inside ? s[i + d * step]! : all ? 1 : 0
          v = all ? v & x : v | x
        }
        out[i] = v
      }
      return out
    }
    return pass(pass(src, 1, w), w, h)
  }
  const core = near(solid, 2, true)
  const label = new Int32Array(core.length), sizes = [0]
  for (let i = 0; i < core.length; i++) {
    if (!core[i] || label[i]) continue
    const n = sizes.length, todo = [i]
    sizes.push(0)
    label[i] = n
    while (todo.length) {
      const p = todo.pop()!, x = p % w
      sizes[n]!++
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < core.length && core[q] && !label[q]) { label[q] = n; todo.push(q) }
      }
    }
  }
  if (sizes.length < 2) return mask
  // Pieces of at least a fifth of the biggest stay: two shoes can lie apart.
  const biggest = Math.max(...sizes)
  const keep = near(Uint8Array.from(label, n => (n && sizes[n]! >= biggest / 5 ? 1 : 0)), 5, false)
  return mask.map((v, i) => (keep[i] ? v : 0))
}

export interface Box { x: number; y: number; w: number; h: number }

/** The box around everything visible, as fractions of the picture. */
export function bounds(mask: Float32Array, w: number, h: number): Box | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  mask.forEach((v, i) => {
    if (v <= 0.1) return
    const x = i % w, y = Math.floor(i / w)
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
  })
  if (x1 < 0) return null
  return { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }
}

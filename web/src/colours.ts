// The colours of a garment, read from its cut-out picture.
import { lang } from './lang'

const TABLE: [id: string, en: string, hex: number][] = [
  ['hitam', 'black', 0x1c1c1f], ['abu tua', 'dark grey', 0x55565a], ['abu', 'grey', 0x9a9b9e], ['putih', 'white', 0xf2f1ee], ['krem', 'cream', 0xe6d9bd],
  ['cokelat muda', 'light brown', 0xbd9468], ['cokelat', 'brown', 0x6f4a32], ['cokelat bata', 'rust', 0x9a4a24], ['marun', 'maroon', 0x6b1a33], ['merah', 'red', 0xc4222c],
  ['merah muda', 'pink', 0xe5a3b0], ['oranye', 'orange', 0xe8812e], ['kuning', 'yellow', 0xe9c63d], ['hijau muda', 'light green', 0xa3c28e], ['hijau', 'green', 0x2f7a4d],
  ['toska', 'teal', 0x1f7f80], ['biru muda', 'light blue', 0xa3c0dc], ['biru', 'blue', 0x3f6fae], ['biru tua', 'navy', 0x1f2a4a], ['ungu', 'purple', 0x7a4c9a], ['ungu tua', 'dark purple', 0x3d2347],
]
export const COLOURS = TABLE.map(([id]) => id)
export const colourWord = (id: string) => (lang === 'en' && TABLE.find(c => c[0] === id)?.[1]) || id
export const colourHex = (id: string) => { const c = TABLE.find(c => c[0] === id); return c && `#${c[2].toString(16).padStart(6, '0')}` }

/** Other ways to write them. */
const ALSO: Record<string, string> = { 'abu-abu tua': 'abu tua', 'abu-abu': 'abu', coklat: 'cokelat', 'coklat muda': 'cokelat muda', navy: 'biru tua', 'biru dongker': 'biru tua', pink: 'merah muda', 'hijau tua': 'hijau', tosca: 'toska' }

/** Splits "biru tua, putih" (or the older "biru tua putih") into colours; anything else stays one piece. */
export function splitColours(text: string): string[] {
  const found: string[] = []
  let rest = text.trim().toLowerCase()
  const names = [...COLOURS, ...Object.keys(ALSO)].sort((a, b) => b.length - a.length)
  while (rest) {
    const next = names.find(n => rest === n || rest.startsWith(`${n} `) || rest.startsWith(`${n},`))
    if (!next) return text.split(',').map(s => s.trim()).filter(s => !!s)
    const id = ALSO[next] ?? next
    if (!found.includes(id)) found.push(id)
    rest = rest.slice(next.length).replace(/^[\s,]+/, '')
  }
  return found
}

/** Oklab: distances in it are close to what people see. */
function lab(r: number, g: number, b: number) {
  const l = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const [R, G, B] = [l(r), l(g), l(b)]
  const L = Math.cbrt(0.4122 * R + 0.5363 * G + 0.0515 * B), M = Math.cbrt(0.2119 * R + 0.6807 * G + 0.1074 * B), S = Math.cbrt(0.0883 * R + 0.2817 * G + 0.63 * B)
  return [0.2105 * L + 0.7936 * M - 0.0041 * S, 1.978 * L - 2.4286 * M + 0.4506 * S, 0.0259 * L + 0.7828 * M - 0.8087 * S] as const
}
const LABS = TABLE.map(([, , h]) => lab(h >> 16, (h >> 8) & 255, h & 255))

export interface Colour { id: string; hex: string }
/** The colours that cover most of the garment, at most three, as they are on the photo. */
export function coloursOf(pixels: Uint8ClampedArray): Colour[] {
  const sums = TABLE.map(() => [0, 0, 0, 0] as [number, number, number, number])
  let all = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 200) continue
    const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!], [L, A, B] = lab(r, g, b)
    let best = 0, near = Infinity
    LABS.forEach((c, n) => {
      // Light and shadow change how light a fabric is more than which colour it has.
      const d = (0.6 * (c[0] - L)) ** 2 + (c[1] - A) ** 2 + (c[2] - B) ** 2
      if (d < near) { near = d; best = n }
    })
    const s = sums[best]!
    s[0] += r; s[1] += g; s[2] += b; s[3]++
    all++
  }
  return sums.map((s, n) => ({ n, s })).filter(({ s }) => s[3] > all * 0.14).sort((a, b) => b.s[3] - a.s[3]).slice(0, 3)
    .map(({ n, s }) => ({ id: TABLE[n]![0], hex: `#${s.slice(0, 3).map(v => Math.round(v / s[3]).toString(16).padStart(2, '0')).join('')}` }))
}

export async function coloursIn(picture: Blob): Promise<Colour[]> {
  const img = await createImageBitmap(picture), c = document.createElement('canvas')
  c.width = c.height = 72
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.drawImage(img, 0, 0, 72, 72)
  img.close()
  return coloursOf(x.getImageData(0, 0, 72, 72).data)
}

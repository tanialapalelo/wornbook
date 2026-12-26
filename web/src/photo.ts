import { count, seconds } from './count'
import { t } from './lang'
import { bounds, SIDE } from './mask'

const LONG = 1100

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return [c, c.getContext('2d', { willReadFrequently: true })!] as const
}
const toBlob = (c: HTMLCanvasElement, type: string) => new Promise<Blob>((ok, no) =>
  c.toBlob(b => (b ? ok(b) : no(new Error(t('Foto tidak bisa diproses.', 'The photo could not be processed.')))), type, 0.9))

/** Reads any photo the browser knows, turned upright and scaled down. */
export async function open(file: Blob, long = LONG): Promise<HTMLCanvasElement> {
  let img: ImageBitmap
  try {
    img = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(t('Foto ini tidak bisa dibuka. Simpan dulu sebagai JPEG, lalu coba lagi.', 'This photo could not be opened. Save it as a JPEG first, then try again.'))
  }
  const f = Math.min(1, long / Math.max(img.width, img.height))
  const [c, x] = canvas(img.width * f, img.height * f)
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, 0, 0, c.width, c.height)
  img.close()
  return c
}
export const toJPEG = (c: HTMLCanvasElement) => toBlob(c, 'image/jpeg')

let worker: Worker | undefined, last = 0
const waiting = new Map<number, { ok: (m: Float32Array) => void; no: (e: Error) => void }>()
function findGarment(pixels: Uint8ClampedArray): Promise<Float32Array> {
  if (!worker) {
    worker = new Worker(new URL('./cut.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; mask?: Float32Array; error?: string }>) => {
      const w = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.mask) w?.ok(e.data.mask)
      else w?.no(new Error(e.data.error))
    }
    worker.onerror = () => {
      for (const w of waiting.values()) w.no(new Error('worker'))
      waiting.clear()
      worker = undefined
    }
  }
  return new Promise((ok, no) => {
    waiting.set(++last, { ok, no })
    worker!.postMessage({ id: last, pixels })
  })
}

/** The garment alone on a transparent background, or null if none was found. */
export async function cutOut(photo: HTMLCanvasElement): Promise<Blob | null> {
  const [small, sx] = canvas(SIDE, SIDE)
  sx.imageSmoothingQuality = 'high'
  sx.drawImage(photo, 0, 0, SIDE, SIDE)
  const from = performance.now(), mask = await findGarment(sx.getImageData(0, 0, SIDE, SIDE).data)
  const box = bounds(mask, SIDE, SIDE), found = !!box && box.w >= 0.05 && box.h >= 0.05
  count('background-removed', { found, time: seconds(performance.now() - from) })
  if (!found) return null

  const m = sx.createImageData(SIDE, SIDE)
  mask.forEach((v, i) => { m.data[i * 4 + 3] = v * 255 })
  sx.putImageData(m, 0, 0)
  const [out, x] = canvas(box.w * photo.width, box.h * photo.height)
  x.imageSmoothingQuality = 'high'
  const at = [-box.x * photo.width, -box.y * photo.height, photo.width, photo.height] as const
  x.drawImage(photo, ...at)
  x.globalCompositeOperation = 'destination-in'
  x.drawImage(small, ...at)
  return toBlob(out, 'image/png')
}

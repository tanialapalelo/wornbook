// What moves in the book: stickers land, the pen writes, a finished day goes to its place in the week.
const calm = matchMedia('(prefers-reduced-motion:reduce)')
const SOFT = 'cubic-bezier(.22,1,.36,1)'

export function move(e: Element | null | undefined, frames: Keyframe[], duration: number, delay = 0, pseudoElement?: string) {
  if (!e || calm.matches) return
  return e.animate(frames, { duration, delay, easing: SOFT, fill: 'backwards', pseudoElement })
}

/** A sticker pressed onto the page. */
export const land = (e: Element, delay = 0) => move(e, [{ scale: 1.22, opacity: 0 }, { scale: 0.97, opacity: 1, offset: 0.7 }, { scale: 1 }], 340, delay)
/** Words appear the way they are written, and the pen underlines them. */
export function write(e: Element) {
  move(e, [{ clipPath: 'inset(-30% 100% -30% -5%)' }, { clipPath: 'inset(-30% -5% -30% -5%)' }], 620)
}
export const circle = (e: Element | null | undefined) => move(e, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], 380, 0, '::after')
export const pop = (e: Element | null | undefined) => move(e, [{ scale: 1 }, { scale: 1.35 }, { scale: 1 }], 360)
export const slide = (e: Element, from: number) => move(e, [{ translate: `${from}px 0`, opacity: 0 }, { translate: '0 0', opacity: 1 }], 300)

/** A copy of something travels to its place; the page itself does not wait for it. */
export function fly(from: Element | null, to: Element | null) {
  if (!from || !to || calm.matches) return
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), copy = from.cloneNode(true) as HTMLElement
  for (const e of copy.querySelectorAll('[id]')) e.removeAttribute('id')
  for (const e of copy.querySelectorAll('.sebut')) e.remove()
  copy.classList.add('terbang')
  copy.inert = true
  Object.assign(copy.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` })
  document.body.append(copy)
  const x = b.left + b.width / 2 - a.left - a.width / 2, y = b.top + b.height / 2 - a.top - a.height / 2, small = Math.max(0.08, Math.min(b.width / a.width, b.height / a.height))
  const trip = move(copy, [{ transform: 'none' }, { transform: `translate(${x}px,${y}px) scale(${small})`, opacity: 1, offset: 0.85 }, { transform: `translate(${x}px,${y}px) scale(${small})`, opacity: 0 }], 620)!
  trip.onfinish = trip.oncancel = () => copy.remove()
}

import { icon } from './icons'
import { t } from './lang'

type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { aria?: Record<string, string> }

/** Builds an element. Text always goes in as text, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const { aria, ...rest } = props
  const e = document.createElement(tag)
  Object.assign(e, rest)
  for (const [k, v] of Object.entries(aria ?? {})) e.setAttribute(k === 'role' ? k : 'aria-' + k, v)
  e.append(...children.filter((c): c is Node | string => c !== null && c !== false))
  return e
}

export function select<T extends string>(label: string, options: readonly (readonly [T, string])[], value: T, change: (v: T) => void = () => {}) {
  const s = el('select', { aria: { label } }, ...options.map(([v, text]) => el('option', { value: v }, text)))
  s.value = value
  s.onchange = () => change(s.value as T)
  return s
}

/** A modal window with a title and a way out. Closing it removes it. */
export function dialog(title: string, body: Node, onClose: () => void = () => {}) {
  const close = el('button', { type: 'button', className: 'panah', aria: { label: t('Tutup', 'Close') } }, icon('close'))
  const d = el('dialog', { aria: { label: title } }, el('header', {}, el('h1', {}, title), close), body)
  close.onclick = () => d.close()
  d.onclose = () => { d.remove(); onClose() }
  document.body.append(d)
  d.showModal()
  return d
}

/** A window that is the book itself: two pages, with a way back at the top right. */
export function spread(title: string, left: HTMLElement, right: HTMLElement, onClose: () => void = () => {}) {
  const close = el('button', { type: 'button', className: 'panah tutup', aria: { label: t('Tutup', 'Close') } }, icon('close'))
  const d = el('dialog', { className: 'buku', aria: { label: title } }, left, right, close)
  close.onclick = () => d.close()
  d.onclose = () => { d.remove(); onClose() }
  document.body.append(d)
  d.showModal()
  return d
}

let shown: HTMLElement | undefined
/** A short message at the bottom, read out by screen readers. */
export function say(text: string) {
  shown?.remove()
  const p = shown = el('p', { className: 'pesan', aria: { role: 'status' } })
  const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body
  top.append(p)
  p.textContent = text
  setTimeout(() => p.remove(), 6000)
}
export const problem = (e: unknown) => say(e instanceof Error ? e.message : t('Ada yang salah. Coba lagi.', 'Something went wrong. Try again.'))

/** Runs a slow action with its button switched off, and reports a failure. */
export async function busy(button: HTMLButtonElement, label: string, action: () => Promise<void>) {
  const before = button.textContent
  button.disabled = true
  button.textContent = label
  try {
    await action()
  } catch (e) {
    problem(e)
  } finally {
    button.disabled = false
    button.textContent = before
  }
}

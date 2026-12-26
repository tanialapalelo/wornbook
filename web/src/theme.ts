// The look of the book. It is kept on the device, like the language; the
// colours, pen and paper of each theme are at the top of style.css.
import { count } from './count'
import { el } from './dom'
import { t } from './lang'

const THEMES = [['', t('Buku tempel merah muda', 'Pink scrapbook')], ['lapangan', t('Buku tempel biru', 'Blue scrapbook')]] as const
export type Theme = (typeof THEMES)[number][0]
const root = document.documentElement

export const theme = (): Theme => (root.dataset.tema === 'lapangan' ? 'lapangan' : '')

/** The colour of the phone's own bar above the page, and the sticker in the tab. */
function paintBar() {
  document.querySelector<HTMLLinkElement>('#ikon')!.href = theme() ? '/icon-biru.svg' : '/icon.svg'
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = getComputedStyle(root).getPropertyValue('--sampul').trim()
}
paintBar()

function setTheme(v: Theme) {
  if (v) root.dataset.tema = v
  else delete root.dataset.tema
  try { localStorage.setItem('tema', v) } catch { /* private mode */ }
  paintBar()
}

/** One small book cover to press for each theme. */
export function themes(changed = () => {}) {
  const all = THEMES.map(([v, name]) => el('button', { type: 'button', title: name, onclick: () => { if (v !== theme()) count('theme-chosen', { theme: v ? 'blue' : 'pink' }); setTheme(v); mark(); changed() } },
    el('i', { className: `sampul ${v}` }), el('span', {}, name)))
  const mark = () => all.forEach((b, n) => { b.ariaPressed = String(THEMES[n]![0] === theme()) })
  mark()
  const box = el('div', { className: 'tema', role: 'group' }, ...all)
  box.ariaLabel = t('Tampilan', 'Theme')
  return box
}

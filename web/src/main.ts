import './style.css'
import { api, ApiError, forget, newVisit, useAccount, whenExpired, type Session } from './api'
import { count, counting, startCounting, visit } from './count'
import { busy, el, problem } from './dom'
import { lang, setLang, t } from './lang'
import { openPrivacy } from './privacy'
import { openRoom } from './room'
import blazer from './contoh/blazer.webp'
import blouse from './contoh/blus.webp'
import shoes from './contoh/sepatu.webp'
import skirt from './contoh/rok.webp'
import shirt from './contoh/kemeja.webp'
import sneakers from './contoh/sneakers.webp'
import trousers from './contoh/celana.webp'
import { theme, themes } from './theme'

const app = document.querySelector<HTMLDivElement>('#app')!
let leave = () => {}
/** What the server says to everyone: who can sign up, and whether it sends email. */
let site: Session = { user: null }
document.documentElement.lang = lang

function enter(s: Session) {
  leave()
  leave = () => {}
  newVisit()
  useAccount(s.user?.id)
  for (const d of document.querySelectorAll('dialog')) d.close()
  app.replaceChildren()
  if (!s.user) return welcome()
  openRoom(app, s, () => enter({ user: null })).then(stop => { leave = stop }, e => {
    problem(e)
    app.replaceChildren(el('div', { className: 'gagal' }, el('p', {}, t('Lemari tidak bisa dibuka.', 'The wardrobe could not be opened.')), el('button', { type: 'button', onclick: () => location.reload() }, t('Coba lagi', 'Try again'))))
  })
}

type Page = 'login' | 'signup' | 'forgot' | 'sent' | 'choose'

/** The page for visitors. "about" is the email a link went to or belongs to, "token" the one in the link that was opened. */
function welcome(page: Page = 'login', about = '', token = '') {
  if (page !== 'choose') keepToken('')
  visit(({ login: '/login', signup: '/signup', forgot: '/forgot', sent: '/forgot', choose: '/choose-password' } as const)[page])
  const open = site.signup === 'open', byMail = page === 'forgot' || (page === 'signup' && open)
  const email = el('input', { type: 'email', name: 'email', autocomplete: 'username', required: true, maxLength: 254 })
  const isNew = page === 'signup' || page === 'choose'
  const password = el('input', { type: 'password', name: 'password', autocomplete: isNew ? 'new-password' : 'current-password', required: true, minLength: isNew ? 10 : 1, maxLength: 128 })
  const code = el('input', { type: 'text', name: 'code', autocomplete: 'off', required: true })
  const title = {
    login: t('Masuk', 'Log in'), signup: t('Buat akun', 'Sign up'), forgot: t('Lupa kata sandi', 'Forgot password'),
    sent: t('Cek email Anda', 'Check your email'), choose: t('Pilih kata sandi', 'Choose a password'),
  }[page]
  const intro = {
    login: t('Foto baju Anda sekali, lalu siapkan outfit seminggu dari situ.', 'Photograph your clothes once, then plan a week of outfits from them.'),
    signup: open ? t('Kami kirim tautan ke email Anda untuk memilih kata sandi.', 'We email you a link to choose a password.') : t('Foto baju Anda sekali, lalu siapkan outfit seminggu dari situ.', 'Photograph your clothes once, then plan a week of outfits from them.'),
    forgot: t('Kami kirim tautan ke email Anda untuk memilih kata sandi baru.', 'We email you a link to choose a new password.'),
    sent: t(`Tautannya kami kirim ke ${about}, dan berlaku satu jam. Belum ada? Lihat juga di folder spam.`, `The link is on its way to ${about} and works for one hour. Not there? Look in the spam folder too.`),
    choose: t(`Untuk akun ${about}. Bukan email Anda? Jangan lanjutkan. Setelah ini Anda langsung masuk, dan perangkat lain harus masuk lagi.`, `For the account of ${about}. Not your email? Then stop here. You are logged in right after this, and other devices have to log in again.`),
  }[page]
  const go = el('button', { className: 'utama' }, byMail ? t('Kirim tautan', 'Send the link') : page === 'choose' ? t('Simpan dan masuk', 'Save and log in') : title)
  const to = (next: Page, text: string) => el('button', { type: 'button', className: 'tautan', onclick: () => welcome(next) }, text)
  const form = el('form', { className: 'halaman kanan masuk' },
    el('div', { className: 'sudut' }, themes(() => dress()),
      el('button', { type: 'button', className: 'tautan bahasa', lang: lang === 'en' ? 'id' : 'en', onclick: () => setLang(lang === 'en' ? 'id' : 'en') }, t('English', 'Bahasa Indonesia'))),
    el('h2', {}, title), el('p', { className: 'pengantar' }, intro),
    page !== 'sent' && page !== 'choose' && el('label', {}, 'Email', email),
    page !== 'sent' && !byMail && el('label', {}, t('Kata sandi', 'Password'), password, isNew && el('small', {}, t('Paling sedikit 10 karakter', 'At least 10 characters'))),
    page === 'signup' && !open && el('label', {}, t('Kode undangan', 'Invitation code'), code),
    page === 'signup' && counting() && el('small', {}, t('Kami menghitung fitur mana yang dipakai, tanpa cookie. Baju, foto, dan catatan Anda tidak pernah ikut.', 'We count which features are used, without cookies. Your clothes, photos and notes are never part of it.')),
    page !== 'sent' && go,
    el('div', { className: 'lain' },
      page !== 'login' ? to('login', page === 'signup' ? t('Sudah punya akun? Masuk', 'Already have an account? Log in') : t('Kembali ke halaman masuk', 'Back to log in'))
        : site.signup !== 'closed' && to('signup', t('Belum punya akun? Buat akun', 'No account yet? Sign up')),
      page === 'login' && !!site.mail && to('forgot', t('Lupa kata sandi?', 'Forgot your password?')),
      el('button', { type: 'button', className: 'tautan', onclick: () => openPrivacy(site) }, t('Privasi', 'Privacy'))))
  form.onsubmit = e => {
    e.preventDefault()
    if (page === 'sent') return
    void busy(go, t('Sebentar…', 'One moment…'), async () => {
      if (byMail) {
        const address = email.value.trim()
        await api.sendLink(address)
        count('link-asked', { for: page === 'signup' ? 'account' : 'password' })
        return welcome('sent', address)
      }
      const s = await (page === 'choose' ? api.useLink(token, password.value) : page === 'signup' ? api.signUp(email.value, password.value, code.value) : api.login(email.value, password.value))
      count(page === 'signup' ? 'signed-up' : page === 'choose' ? 'password-changed' : 'logged-in')
      if (page === 'choose') { keepToken(''); forget() } // photos of whoever was logged in before
      enter(s)
    })
  }
  const picture = (src: string, className: string) => el('img', { src, className, alt: '' })
  const outfit = el('div', { className: 'tempelan' })
  const dress = () => outfit.replaceChildren(picture(blazer, 'blazer'), ...(theme() === 'lapangan'
    ? [picture(trousers, 'celana'), picture(shirt, 'kemeja'), picture(sneakers, 'sneakers')]
    : [picture(skirt, 'rok'), picture(blouse, 'blus'), picture(shoes, 'sepatu')]))
  dress()
  app.replaceChildren(el('div', { className: 'buku depan' },
    el('div', { className: 'halaman kiri' }, el('b', { className: 'merek' }, 'wornbook'), el('h1', { className: 'judul' }, t('Besok pakai baju apa?', 'What to wear tomorrow?')),
      el('div', { className: 'bidang' }, outfit)),
    form))
  const first = form.querySelector<HTMLElement>('label input') ?? form.querySelector('h2')!
  if (page === 'sent') first.tabIndex = -1 // so a screen reader reads what happens next
  first.focus()
}

/** Kept for this tab until it is used, so changing the language or a lost connection does not lose the link. */
function keepToken(token: string) {
  try {
    if (token) sessionStorage.setItem('kunci', token)
    else sessionStorage.removeItem('kunci')
  } catch { /* private mode */ }
}
/** The token of an emailed link. It leaves the address at once, so it does not stay in the history. */
function takeToken() {
  const token = /^#kunci=([\w-]+)$/.exec(location.hash)?.[1]
  if (token) {
    history.replaceState(null, '', location.pathname)
    keepToken(token)
    return token
  }
  try { return sessionStorage.getItem('kunci') ?? '' } catch { return '' }
}
/** Shows the form of an emailed link, even when somebody is logged in here. */
async function openLink(token: string) {
  try {
    welcome('choose', await api.linkEmail(token), token)
  } catch (e) {
    if (e instanceof ApiError && e.status === 410) welcome('forgot')
    else app.replaceChildren(el('div', { className: 'gagal' }, el('button', { type: 'button', onclick: () => location.reload() }, t('Coba lagi', 'Try again'))))
    problem(e)
  }
}
// Opened in a tab that already has the app: start over, so nothing of the account that was open goes on.
addEventListener('hashchange', () => { if (location.hash.startsWith('#kunci=')) location.reload() })
const token = takeToken()

// The login may have been ended from another device, so no photos stay behind.
whenExpired(() => { forget(); enter({ user: null }) })
api.session().then(s => {
  startCounting(s.count)
  if (s.ended) forget()
  site = { ...s, user: null }
  if (token) void openLink(token)
  else enter(s)
  if (location.pathname === '/privacy') openPrivacy(s)
}, e => { if (token) void openLink(token); else { welcome(); problem(e) } })

import './style.css'
import { api, forget, newVisit, whenExpired, type Session } from './api'
import { count, counting, startCounting, visit } from './count'
import { busy, el, problem } from './dom'
import { lang, setLang, t } from './lang'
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
document.documentElement.lang = lang

function enter(s: Session) {
  leave()
  leave = () => {}
  newVisit()
  for (const d of document.querySelectorAll('dialog')) d.close()
  app.replaceChildren()
  if (!s.user) return welcome()
  openRoom(app, s, () => enter({ user: null })).then(stop => { leave = stop }, e => {
    problem(e)
    app.replaceChildren(el('div', { className: 'gagal' }, el('p', {}, t('Lemari tidak bisa dibuka.', 'The wardrobe could not be opened.')), el('button', { type: 'button', onclick: () => location.reload() }, t('Coba lagi', 'Try again'))))
  })
}

function welcome(isNew = false) {
  visit(isNew ? '/signup' : '/login')
  const email = el('input', { type: 'email', name: 'email', autocomplete: 'username', required: true })
  const password = el('input', { type: 'password', name: 'password', autocomplete: isNew ? 'new-password' : 'current-password', required: true, minLength: isNew ? 10 : 1, maxLength: 128 })
  const code = el('input', { type: 'text', name: 'code', autocomplete: 'off', required: true })
  const go = el('button', { className: 'utama' }, isNew ? t('Buat akun', 'Sign up') : t('Masuk', 'Log in'))
  const form = el('form', { className: 'halaman kanan masuk' },
    el('div', { className: 'sudut' }, themes(() => dress()),
      el('button', { type: 'button', className: 'tautan bahasa', lang: lang === 'en' ? 'id' : 'en', onclick: () => setLang(lang === 'en' ? 'id' : 'en') }, t('English', 'Bahasa Indonesia'))),
    el('h2', {}, isNew ? t('Buat akun', 'Sign up') : t('Masuk', 'Log in')),
    el('p', {}, t('Foto baju Anda sekali, lalu siapkan outfit seminggu dari situ.', 'Photograph your clothes once, then plan a week of outfits from them.')),
    el('label', {}, 'Email', email),
    el('label', {}, t('Kata sandi', 'Password'), password, isNew && el('small', {}, t('Paling sedikit 10 karakter', 'At least 10 characters'))),
    isNew && el('label', {}, t('Kode undangan', 'Invitation code'), code),
    isNew && counting() && el('small', {}, t('Kami menghitung fitur mana yang dipakai, tanpa cookie. Baju, foto, dan catatan Anda tidak pernah ikut.', 'We count which features are used, without cookies. Your clothes, photos and notes are never part of it.')),
    go,
    el('button', { type: 'button', className: 'tautan', onclick: () => welcome(!isNew) }, isNew ? t('Sudah punya akun? Masuk', 'Already have an account? Log in') : t('Belum punya akun? Buat akun', 'No account yet? Sign up')))
  form.onsubmit = e => {
    e.preventDefault()
    void busy(go, t('Sebentar…', 'One moment…'), async () => {
      const s = await (isNew ? api.signUp(email.value, password.value, code.value) : api.login(email.value, password.value))
      count(isNew ? 'signed-up' : 'logged-in')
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
  email.focus()
}

// The login may have been ended from another device, so no photos stay behind.
whenExpired(() => { forget(); enter({ user: null }) })
api.session().then(s => { startCounting(s.count); if (s.ended) forget(); enter(s) }, e => { welcome(); problem(e) })

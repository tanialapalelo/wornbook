import './style.css'
import { api, newVisit, whenExpired, type Session } from './api'
import { busy, el, problem } from './dom'
import { lang, setLang, t } from './lang'
import { openRoom } from './room'
import blazer from './contoh/blazer.webp'
import blouse from './contoh/blus.webp'
import shoes from './contoh/sepatu.webp'
import skirt from './contoh/rok.webp'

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
  const email = el('input', { type: 'email', name: 'email', autocomplete: 'username', required: true })
  const password = el('input', { type: 'password', name: 'password', autocomplete: isNew ? 'new-password' : 'current-password', required: true, minLength: isNew ? 10 : 1, maxLength: 128 })
  const code = el('input', { type: 'text', name: 'code', autocomplete: 'off', required: true })
  const go = el('button', { className: 'utama' }, isNew ? t('Buat akun', 'Sign up') : t('Masuk', 'Log in'))
  const form = el('form', { className: 'halaman kanan masuk' },
    el('button', { type: 'button', className: 'tautan bahasa', lang: lang === 'en' ? 'id' : 'en', onclick: () => setLang(lang === 'en' ? 'id' : 'en') }, t('English', 'Bahasa Indonesia')),
    el('h2', {}, isNew ? t('Buat akun', 'Sign up') : t('Masuk', 'Log in')),
    el('p', {}, t('Foto baju Anda sekali, lalu siapkan outfit seminggu dari situ.', 'Photograph your clothes once, then plan a week of outfits from them.')),
    el('label', {}, 'Email', email),
    el('label', {}, t('Kata sandi', 'Password'), password, isNew && el('small', {}, t('Paling sedikit 10 karakter', 'At least 10 characters'))),
    isNew && el('label', {}, t('Kode undangan', 'Invitation code'), code),
    go,
    el('button', { type: 'button', className: 'tautan', onclick: () => welcome(!isNew) }, isNew ? t('Sudah punya akun? Masuk', 'Already have an account? Log in') : t('Belum punya akun? Buat akun', 'No account yet? Sign up')))
  form.onsubmit = e => {
    e.preventDefault()
    void busy(go, t('Sebentar…', 'One moment…'), async () => enter(await (isNew ? api.signUp(email.value, password.value, code.value) : api.login(email.value, password.value))))
  }
  const picture = (src: string, className: string) => el('img', { src, className, alt: '' })
  app.replaceChildren(el('div', { className: 'buku depan' },
    el('div', { className: 'halaman kiri' }, el('b', { className: 'merek' }, 'lemari'), el('h1', { className: 'judul' }, t('Besok pakai baju apa?', 'What to wear tomorrow?')),
      el('div', { className: 'bidang' }, el('div', { className: 'tempelan' }, picture(blazer, 'blazer'), picture(skirt, 'rok'), picture(blouse, 'blus'), picture(shoes, 'sepatu')))),
    form))
  email.focus()
}

whenExpired(() => enter({ user: null }))
api.session().then(enter, e => { welcome(); problem(e) })

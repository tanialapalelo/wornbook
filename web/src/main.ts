import './style.css'
import { api, whenExpired, type Session } from './api'
import { busy, el, problem } from './dom'
import { openRoom } from './room'

const app = document.querySelector<HTMLDivElement>('#app')!
let leave = () => {}

function enter(s: Session) {
  leave()
  leave = () => {}
  for (const d of document.querySelectorAll('dialog')) d.close()
  app.replaceChildren()
  if (!s.user) return welcome()
  openRoom(app, s, () => enter({ user: null })).then(stop => { leave = stop }, e => {
    problem(e)
    app.replaceChildren(el('div', { className: 'gagal' }, el('p', {}, 'Lemari tidak bisa dibuka.'), el('button', { type: 'button', onclick: () => location.reload() }, 'Coba lagi')))
  })
}

function welcome(isNew = false) {
  const email = el('input', { type: 'email', name: 'email', autocomplete: 'username', required: true })
  const password = el('input', { type: 'password', name: 'password', autocomplete: isNew ? 'new-password' : 'current-password', required: true, minLength: isNew ? 10 : 1, maxLength: 128 })
  const code = el('input', { type: 'text', name: 'code', autocomplete: 'off', required: true })
  const go = el('button', { className: 'utama' }, isNew ? 'Buat akun' : 'Masuk')
  const form = el('form', { className: 'masuk' },
    el('h1', {}, 'Lemari'),
    el('p', {}, 'Lihat isi lemari Anda dan siapkan outfit Senin sampai Jumat.'),
    el('label', {}, 'Email', email),
    el('label', {}, 'Kata sandi', password, isNew && el('small', {}, 'Paling sedikit 10 karakter')),
    isNew && el('label', {}, 'Kode undangan', code),
    go,
    el('button', { type: 'button', className: 'tautan', onclick: () => welcome(!isNew) }, isNew ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Buat akun'))
  form.onsubmit = e => {
    e.preventDefault()
    void busy(go, 'Sebentar…', async () => enter(await (isNew ? api.signUp(email.value, password.value, code.value) : api.login(email.value, password.value))))
  }
  app.replaceChildren(form)
  email.focus()
}

whenExpired(() => enter({ user: null }))
api.session().then(enter, e => { welcome(); problem(e) })

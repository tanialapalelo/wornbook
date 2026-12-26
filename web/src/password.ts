import { api } from './api'
import { count, visit } from './count'
import { busy, dialog, el, say } from './dom'
import { t } from './lang'

/** Changes the password. "settled" waits for what is still being saved: that goes out with the old login. */
export function openPassword(email: string, settled: () => Promise<unknown>) {
  const field = (name: string, autocomplete: 'current-password' | 'new-password', minLength: number) =>
    el('input', { type: 'password', name, autocomplete, minLength, maxLength: 128, required: true })
  const old = field('old', 'current-password', 1), next = field('new', 'new-password', 10)
  const show = el('input', { type: 'checkbox', onchange: () => { old.type = next.type = show.checked ? 'text' : 'password' } })
  const save = el('button', { className: 'utama' }, t('Ganti kata sandi', 'Change password'))
  const form = el('form', { className: 'sandi' },
    el('input', { type: 'email', name: 'email', autocomplete: 'username', value: email, hidden: true, readOnly: true }), // tells a password manager which account this is
    el('label', {}, t('Kata sandi sekarang', 'Current password'), old),
    el('label', {}, t('Kata sandi baru', 'New password'), next, el('small', {}, t('Paling sedikit 10 karakter', 'At least 10 characters'))),
    el('label', { className: 'lihat' }, show, t('Tampilkan kata sandi', 'Show the passwords')),
    save)
  form.onsubmit = e => {
    e.preventDefault()
    void busy(save, t('Menyimpan…', 'Saving…'), async () => {
      await settled()
      await api.changePassword(old.value, next.value)
      count('password-changed')
      d.close()
      say(t('Kata sandi sudah diganti. Perangkat lain sudah dikeluarkan.', 'Password changed. Other devices are logged out.'))
    })
  }
  const d = dialog(t('Kata sandi', 'Password'), el('div', { className: 'isi biasa' },
    el('p', {}, t('Setelah diganti, semua perangkat lain harus masuk lagi dengan kata sandi baru.', 'Afterwards every other device has to log in again with the new password.')), form))
  visit('/password')
  old.focus()
}

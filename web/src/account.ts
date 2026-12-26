import { api, forget } from './api'
import { count, visit } from './count'
import { busy, dialog, el, say } from './dom'
import { t } from './lang'

/** Deletes the account. "settled" waits for what is still being saved, "gone" shows the login page. */
export function openDelete(email: string, settled: () => Promise<unknown>, gone: () => void) {
  const password = el('input', { type: 'password', name: 'password', autocomplete: 'current-password', maxLength: 128, required: true })
  const go = el('button', { className: 'utama' }, t('Hapus akun selamanya', 'Delete my account for good'))
  const form = el('form', { className: 'sandi' },
    el('input', { type: 'email', name: 'email', autocomplete: 'username', value: email, hidden: true, readOnly: true }),
    el('label', {}, t('Kata sandi', 'Password'), password), go)
  form.onsubmit = e => {
    e.preventDefault()
    void busy(go, t('Menghapus…', 'Deleting…'), async () => {
      await settled()
      await api.deleteAccount(password.value)
      count('account-deleted')
      forget()
      gone()
      say(t('Akun dan semua isinya sudah dihapus.', 'The account and everything in it are deleted.'))
    })
  }
  dialog(t('Hapus akun', 'Delete account'), el('div', { className: 'isi biasa' },
    el('p', {}, t(`Ini menghapus ${email} beserta semua baju, outfit, catatan, dan foto di dalamnya. Tidak bisa dibatalkan.`, `This deletes ${email} with all its clothes, outfits, notes and photos. It cannot be undone.`)), form))
  visit('/delete-account')
  password.focus()
}

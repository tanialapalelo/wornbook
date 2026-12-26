import { api, tryOnURL } from './api'
import { count, seconds, visit } from './count'
import { busy, dialog, el, problem } from './dom'
import { nameOf, t } from './lang'
import { open, toJPEG } from './photo'
import type { Outfit } from './rules'

/** "Coba di saya": the outfit drawn on the user's own photo. */
export function openTryOn(outfit: Outfit) {
  const ids = Object.values(outfit).map(i => i.id), names = Object.values(outfit).map(nameOf).join(', ')
  const body = el('div', { className: 'isi coba' }, el('p', {}, t('Sebentar…', 'One moment…')))
  const urls: string[] = []
  const d = dialog(t('Coba di saya', 'Try it on me'), body, () => { for (const u of urls) URL.revokeObjectURL(u) })
  const view = (blob: Blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u }

  const choose = (label: string) => {
    const input = el('input', { type: 'file', accept: 'image/*' })
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      try {
        await api.setBody(await toJPEG(await open(file, 1280)))
        await start()
      } catch (e) { problem(e) }
    }
    return el('label', { className: 'pilih' }, label, input)
  }

  async function start() {
    const photo = await api.body()
    if (!photo) {
      body.replaceChildren(el('div', {},
        el('p', {}, t('Pakai satu foto badan penuh, menghadap depan, dengan baju yang pas di badan.', 'Use one full-length photo, facing the camera, in clothes that fit closely.')),
        el('p', {}, t('Hanya foto diri Anda sendiri, 18 tahun ke atas. Foto disimpan di lemari Anda. Foto baru dikirim ke Google Gemini saat Anda menekan Coba, dengan permintaan supaya tidak disimpan di sana.', 'Only a photo of yourself, 18 or older. It is kept in your wardrobe. It goes to Google Gemini only when you press Try, with the request not to store it there.')),
        choose(t('Pilih foto saya', 'Choose my photo'))))
      return
    }
    const img = el('img', { src: view(photo), alt: t('Foto Anda', 'Your photo') })
    const go = el('button', { type: 'button', className: 'utama' }, t('Coba outfit ini', 'Try this outfit'))
    let drawn = false
    go.onclick = () => void busy(go, t('Menggambar, tunggu sebentar…', 'Drawing, one moment…'), async () => {
      const from = performance.now(), { id } = await api.tryOn(ids, drawn)
      count('tried-on', { time: seconds(performance.now() - from) })
      const res = await fetch(tryOnURL(id))
      if (!res.ok) throw new Error(t('Gambarnya tidak bisa dibuka.', 'The picture could not be opened.'))
      img.src = view(await res.blob())
      img.alt = t(`Anda memakai ${names}`, `You wearing ${names}`)
      drawn = true
    }).then(() => { if (drawn) go.textContent = t('Buat ulang (bayar lagi)', 'Draw again (costs again)') })
    const remove = el('button', { type: 'button', className: 'tautan' }, t('Hapus foto saya', 'Delete my photo'))
    remove.onclick = () => void busy(remove, t('Menghapus…', 'Deleting…'), async () => { await api.removeBody(); await start() })
    body.replaceChildren(img, el('div', {}, el('p', {}, names), go,
      el('small', {}, t('Sekitar Rp620 per gambar. Outfit yang sudah pernah dicoba tidak dibayar lagi. Hasilnya gambaran, bukan ukuran pas badan.', 'About Rp620 per picture. An outfit you tried before costs nothing again. It gives an impression, not your exact size.')),
      choose(t('Ganti foto', 'Change photo')), remove, el('small', {}, t('Menghapus atau mengganti foto juga menghapus semua gambar hasilnya.', 'Deleting or changing the photo also deletes every picture made from it.'))))
  }
  visit('/try-on')
  start().catch(e => { d.close(); problem(e) })
}

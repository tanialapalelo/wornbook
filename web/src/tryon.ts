import { api, tryOnURL } from './api'
import { busy, dialog, el, problem } from './dom'
import { open, toJPEG } from './photo'
import type { Outfit } from './rules'

/** "Coba di saya": the outfit drawn on the user's own photo. */
export function openTryOn(outfit: Outfit) {
  const ids = Object.values(outfit).map(i => i.id), names = Object.values(outfit).map(i => i.name).join(', ')
  const body = el('div', { className: 'isi coba' }, el('p', {}, 'Sebentar…'))
  const urls: string[] = []
  const d = dialog('Coba di saya', body, () => { for (const u of urls) URL.revokeObjectURL(u) })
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
        el('p', {}, 'Pakai satu foto badan penuh, menghadap depan, dengan baju yang pas di badan.'),
        el('p', {}, 'Hanya foto diri Anda sendiri, 18 tahun ke atas. Foto disimpan di lemari Anda. Foto baru dikirim ke Google Gemini saat Anda menekan Coba, dengan permintaan supaya tidak disimpan di sana.'),
        choose('Pilih foto saya')))
      return
    }
    const img = el('img', { src: view(photo), alt: 'Foto Anda' })
    const go = el('button', { type: 'button', className: 'utama' }, 'Coba outfit ini')
    let drawn = false
    go.onclick = () => void busy(go, 'Menggambar, tunggu sebentar…', async () => {
      const { id } = await api.tryOn(ids, drawn)
      const res = await fetch(tryOnURL(id))
      if (!res.ok) throw new Error('Gambarnya tidak bisa dibuka.')
      img.src = view(await res.blob())
      img.alt = `Anda memakai ${names}`
      drawn = true
    }).then(() => { if (drawn) go.textContent = 'Buat ulang (bayar lagi)' })
    const remove = el('button', { type: 'button', className: 'tautan' }, 'Hapus foto saya')
    remove.onclick = () => void busy(remove, 'Menghapus…', async () => { await api.removeBody(); await start() })
    body.replaceChildren(img, el('div', {}, el('p', {}, names), go,
      el('small', {}, 'Sekitar Rp620 per gambar. Outfit yang sudah pernah dicoba tidak dibayar lagi. Hasilnya gambaran, bukan ukuran pas badan.'),
      choose('Ganti foto'), remove, el('small', {}, 'Menghapus atau mengganti foto juga menghapus semua gambar hasilnya.')))
  }
  start().catch(e => { d.close(); problem(e) })
}

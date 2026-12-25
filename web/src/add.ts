import { api, type Details } from './api'
import { details } from './closet'
import { busy, dialog, el, problem } from './dom'
import { cutOut, open, toJPEG } from './photo'
import type { Room } from './room'

const MAX = 30

/** Adding clothes: choose photos, check the cut-out and the details, save. */
export function openAdd(room: Room, tagging: boolean) {
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true })
  const cards = el('div', { className: 'kartu' })
  const all = el('button', { type: 'button', className: 'utama', hidden: true })
  const body = el('div', { className: 'isi' },
    el('p', {}, 'Satu barang per foto: baju digantung atau dibentangkan, sepatu, tas, dan aksesoris diletakkan di alas polos. Boleh pilih banyak foto sekaligus.'),
    el('label', { className: 'pilih utama' }, 'Pilih foto', input),
    el('small', {}, tagging
      ? 'Latar dihapus di perangkat ini. Potongan bajunya, tanpa latar, dikirim ke Claude untuk diberi nama.'
      : 'Latar dihapus di perangkat ini. Yang disimpan hanya potongan bajunya, kecuali Anda memilih foto utuh.'),
    cards, el('div', { className: 'bawah' }, all))
  let changed = false, closed = false
  const urls: string[] = []
  dialog('Tambah baju', body, () => {
    closed = true
    for (const url of urls) URL.revokeObjectURL(url)
    if (changed) room.reload().catch(problem)
  })

  const pending = new Set<() => Promise<void>>()
  const count = () => {
    all.hidden = pending.size < 2
    all.textContent = `Simpan semua (${pending.size})`
  }
  all.onclick = () => void busy(all, 'Menyimpan…', async () => { for (const save of [...pending]) await save() }).then(count)

  input.onchange = async () => {
    const files = [...(input.files ?? [])]
    input.value = ''
    if (files.length > MAX) problem(new Error(`Hanya ${MAX} foto pertama yang diambil.`))
    const queue = files.slice(0, MAX).map(file => ({ file, card: el('article', {}, el('span', { className: 'foto' }), el('p', {}, 'Menunggu…')) }))
    cards.append(...queue.map(q => q.card))
    for (const { file, card } of queue) {
      if (closed) return
      try { await prepare(file, card) } catch (e) {
        card.replaceChildren(el('span', { className: 'foto' }), el('p', {}, `${file.name}: ${e instanceof Error ? e.message : 'tidak bisa dibuka.'}`))
      }
    }
  }

  async function prepare(file: File, card: HTMLElement) {
    card.lastElementChild!.textContent = 'Menghapus latar…'
    const photo = await open(file)
    const whole = await toJPEG(photo)
    const cut = await cutOut(photo).catch(() => null)
    let picture = cut ?? whole
    const img = el('img', { alt: '' })
    const show = () => { const url = URL.createObjectURL(picture); urls.push(url); img.src = url }
    show()

    const form = details({ name: '', type: 'atasan', color: '', occasions: ['kantor', 'santai'], fit: 'muat' }, room.items, true)
    const save = el('button', { className: 'utama' }, 'Simpan')
    const swap = el('button', { type: 'button' }, 'Pakai foto utuh')
    swap.onclick = () => {
      picture = picture === whole ? cut! : whole
      swap.textContent = picture === whole ? 'Hapus latar' : 'Pakai foto utuh'
      show()
    }
    const drop = el('button', { type: 'button', onclick: () => { pending.delete(store); card.remove(); count() } }, 'Buang')
    const status = el('small', {}, cut ? '' : 'Latarnya tidak bisa dihapus, jadi fotonya dipakai utuh.')
    const f = el('form', {}, form.node, status, el('div', { className: 'aksi' }, save, cut && swap, drop))
    const store = async () => {
      if (!f.reportValidity()) throw new Error('Isi dulu namanya.')
      if (!pending.delete(store)) return // already on its way
      const item = await api.add(form.read(), picture).catch(e => { pending.add(store); throw e })
      changed = true
      if (closed) return room.reload()
      card.replaceChildren(el('span', { className: 'foto' }, img), el('p', {}, `${item.name} sudah masuk buku.`))
      count()
    }
    f.onsubmit = e => { e.preventDefault(); void busy(save, 'Menyimpan…', store) }
    pending.add(store)
    card.replaceChildren(el('span', { className: 'foto' }, img), f)
    count()

    if (!tagging || !cut) return
    status.textContent = 'Mengenali baju…'
    const before = JSON.stringify(form.read())
    try {
      const tag: Partial<Details> = await api.tag(cut)
      if (JSON.stringify(form.read()) === before) form.write(tag) // never over what was typed meanwhile
      status.textContent = 'Diisi otomatis. Periksa dulu sebelum disimpan.'
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : ''
    }
  }
}

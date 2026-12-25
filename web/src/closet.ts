import { api, imageURL, type Details, type Fit, type Item, type Kind } from './api'
import { busy, dialog, el, problem, select } from './dom'
import { FITS, KIND_NAMES, type Room } from './room'
import { kindFrom, label, OCCASIONS, occasionsOf } from './rules'
import { setSound, soundOn } from './sound'

/** The fields that describe a garment, for adding and for editing. */
export function details(d: Details, items: Item[], isNew = false) {
  const name = el('input', { type: 'text', value: d.name, maxLength: 60, required: true })
  const color = el('input', { type: 'text', value: d.color, maxLength: 30 })
  const type = select<Kind>('Jenis', KIND_NAMES, d.type)
  const fit = select<Fit>('Ukuran', FITS, d.fit)
  // The first word usually says what it is; a choice made by hand stays.
  let guess = isNew
  type.onchange = () => { guess = false }
  name.oninput = () => { if (guess) type.value = kindFrom(name.value) ?? type.value }
  const known = occasionsOf(items)
  const boxes = known.map(v => el('input', { type: 'checkbox', value: v, checked: d.occasions.includes(v) }))
  const node = el('div', { className: 'isian' },
    el('label', {}, 'Nama', name), el('label', {}, 'Jenis', type), el('label', {}, 'Ukuran', fit), el('label', {}, 'Warna', color),
    el('fieldset', {}, el('legend', {}, 'Cocok untuk'), ...boxes.map((b, n) => el('label', {}, b, label(known[n]!)))))
  return {
    node,
    name,
    read: (): Details => ({
      name: name.value.trim(), color: color.value.trim(), type: type.value as Kind, fit: fit.value as Fit,
      occasions: boxes.filter(b => b.checked).map(b => b.value),
    }),
    write(v: Partial<Details>) {
      if (v.name) name.value = v.name.slice(0, 60)
      if (v.color) color.value = v.color.slice(0, 30)
      if (v.type) { type.value = v.type; guess = false }
      // Only the first three are recognised from a photo.
      if (v.occasions) for (const b of boxes) if ((OCCASIONS as readonly string[]).includes(b.value)) b.checked = v.occasions.includes(b.value)
    },
  }
}

/** Every garment in one overview, with a form behind each. */
export function openCloset(room: Room, logout: () => void) {
  let kind: Kind | '' = '', fit: Fit | '' = ''
  const body = el('div', { className: 'isi' })
  const d = dialog('Semua baju', body)

  function overview(focus?: number) {
    const shown = room.items.filter(i => (!kind || i.type === kind) && (!fit || i.fit === fit))
    const note = (i: Item) => {
      if (i.fit !== 'muat') return i.fit === 'sempit' ? 'Sempit' : 'Longgar'
      const worn = room.week.filter(ids => ids.includes(i.id)).length
      return worn ? `Dipakai ${worn} hari` : ''
    }
    const cards = shown.map(i => el('button', { type: 'button', onclick: () => one(i) },
      el('span', { className: 'foto' }, el('img', { src: imageURL(i.id), alt: '', loading: 'lazy' })), el('b', {}, i.name), !!note(i) && el('small', {}, note(i))))
    const samples = el('button', { type: 'button', className: 'tautan' }, 'Hapus baju contoh')
    let sure = false
    samples.onclick = () => {
      if (!sure) {
        sure = true
        samples.textContent = 'Yakin hapus? Juga hilang dari riwayat. Tekan sekali lagi'
        return
      }
      void busy(samples, 'Menghapus…', async () => { await api.removeSamples(); await room.reload(); overview() })
    }
    const sound = el('button', { type: 'button', className: 'tautan', onclick: () => { setSound(!soundOn()); hear() } })
    const hear = () => { sound.textContent = soundOn() ? 'Matikan suara' : 'Nyalakan suara' }
    hear()
    body.replaceChildren(
      el('div', { className: 'saring' },
        select<Kind | ''>('Jenis', [['', 'Semua jenis'], ...KIND_NAMES], kind, v => { kind = v; overview() }),
        select<Fit | ''>('Ukuran', [['', 'Semua ukuran'], ...FITS], fit, v => { fit = v; overview() }),
        el('span', {}, `${shown.length} baju`)),
      shown.length ? el('div', { className: 'rak' }, ...cards) : el('p', {}, 'Tidak ada baju seperti ini.'),
      el('div', { className: 'bawah' }, room.items.some(i => i.sample) && samples, sound, el('button', { type: 'button', className: 'tautan', onclick: logout }, 'Keluar dari akun')))
    cards[shown.findIndex(i => i.id === focus)]?.focus()
  }

  function one(item: Item) {
    const form = details(item, room.items)
    const save = el('button', { className: 'utama' }, 'Simpan')
    const remove = el('button', { type: 'button', className: 'tautan' }, 'Hapus baju ini')
    let sure = false
    remove.onclick = () => {
      if (sure) room.remove(item).then(() => overview(), problem)
      else remove.textContent = 'Yakin hapus? Tekan sekali lagi'
      sure = true
    }
    const f = el('form', { className: 'satu' }, el('span', { className: 'foto' }, el('img', { src: imageURL(item.id), alt: item.name })),
      el('div', {}, form.node, el('div', { className: 'aksi' }, save,
        el('button', { type: 'button', onclick: () => { room.wear(item); d.close() } }, 'Pakai'),
        el('button', { type: 'button', onclick: () => overview(item.id) }, 'Kembali'), remove)))
    f.onsubmit = e => {
      e.preventDefault()
      void busy(save, 'Menyimpan…', async () => { await room.update(item, form.read()); overview(item.id) })
    }
    body.replaceChildren(f)
    form.name.focus()
  }
  overview()
}

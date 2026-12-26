import { api, imageURL, type Fit, type Item, type Kind } from './api'
import { coloursIn } from './colours'
import { details } from './details'
import { busy, dialog, el, problem, select } from './dom'
import { many, nameOf, t } from './lang'
import { FITS, KIND_NAMES, type Room } from './room'

/** Every garment in one overview, with a form behind each. */
export function openCloset(room: Room) {
  let kind: Kind | '' = '', fit: Fit | '' | 'cuci' = ''
  const body = el('div', { className: 'isi' })
  const d = dialog(t('Semua baju', 'All clothes'), body)

  function overview(focus?: number) {
    const shown = room.items.filter(i => (!kind || i.type === kind) && (!fit || (fit === 'cuci' ? i.washing : i.fit === fit)))
    const note = (i: Item) => {
      if (i.washing) return t('Di cucian', 'In the wash')
      if (i.fit !== 'muat') return i.fit === 'sempit' ? t('Sempit', 'Tight') : t('Longgar', 'Loose')
      const worn = room.week.filter(ids => ids.includes(i.id)).length
      return worn ? t(`Dipakai ${worn} hari`, `Planned on ${many(worn, '', 'day')}`) : ''
    }
    const cards = shown.map(i => el('button', { type: 'button', onclick: () => one(i) },
      el('span', { className: 'foto' }, el('img', { src: imageURL(i.id), alt: '', loading: 'lazy' })), el('b', {}, nameOf(i)), !!note(i) && el('small', {}, note(i))))
    const samples = el('button', { type: 'button', className: 'tautan' }, t('Hapus baju contoh', 'Remove the example clothes'))
    let sure = false
    samples.onclick = () => {
      if (!sure) {
        sure = true
        samples.textContent = t('Yakin hapus? Juga hilang dari riwayat. Tekan sekali lagi', 'Sure? They also leave the calendar. Press again')
        return
      }
      void busy(samples, t('Menghapus…', 'Removing…'), async () => { await api.removeSamples(); await room.reload(); overview() })
    }
    body.replaceChildren(
      el('div', { className: 'saring' },
        select<Kind | ''>(t('Jenis', 'Type'), [['', t('Semua jenis', 'All types')], ...KIND_NAMES], kind, v => { kind = v; overview() }),
        select<Fit | '' | 'cuci'>(t('Ukuran', 'Fit'), [['', t('Semua ukuran', 'Any fit')], ...FITS, ['cuci', t('Di cucian', 'In the wash')]], fit, v => { fit = v; overview() }),
        el('span', {}, many(shown.length, 'baju', 'piece'))),
      shown.length ? el('div', { className: 'rak' }, ...cards) : el('p', {}, t('Tidak ada baju seperti ini.', 'No clothes like that.')),
      room.items.some(i => i.sample) ? el('div', { className: 'bawah' }, samples) : '')
    cards[shown.findIndex(i => i.id === focus)]?.focus()
  }

  function one(item: Item) {
    const form = details(item, room.items)
    fetch(imageURL(item.id)).then(r => r.blob()).then(coloursIn).then(form.colours, () => {}) // only a help
    const save = el('button', { className: 'utama' }, t('Simpan', 'Save'))
    const wear = () => {
      if (!item.washing || room.done) { room.wear(item); return d.close() }
      room.wash([item.id], false).then(() => { room.wear(room.items.find(i => i.id === item.id)!); d.close() }, problem) // worn, so it is clean
    }
    const wash = el('button', { type: 'button' }, item.washing ? t('Sudah bersih', 'Clean again') : t('Masuk cucian', 'Put in the wash'))
    wash.onclick = () => void busy(wash, t('Menyimpan…', 'Saving…'), async () => { await room.wash([item.id], !item.washing); overview(item.id) })
    const remove = el('button', { type: 'button', className: 'tautan' }, t('Hapus baju ini', 'Delete this'))
    let sure = false
    remove.onclick = () => {
      if (sure) room.remove(item).then(() => overview(), problem)
      else remove.textContent = t('Yakin hapus? Tekan sekali lagi', 'Sure? Press again')
      sure = true
    }
    const f = el('form', { className: 'satu' }, el('span', { className: 'foto' }, el('img', { src: imageURL(item.id), alt: nameOf(item) })),
      el('div', {}, form.node, el('div', { className: 'aksi' }, save,
        el('button', { type: 'button', onclick: wear }, t('Pakai', 'Wear')), wash,
        el('button', { type: 'button', onclick: () => overview(item.id) }, t('Kembali', 'Back')), remove)))
    f.onsubmit = e => {
      e.preventDefault()
      void busy(save, t('Menyimpan…', 'Saving…'), async () => { await room.update(item, form.read()); overview(item.id) })
    }
    body.replaceChildren(f)
    form.name.focus()
  }
  overview()
}

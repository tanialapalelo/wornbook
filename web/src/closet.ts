import { api, imageURL, type Fit, type Item, type Kind } from './api'
import { coloursIn } from './colours'
import { count as tally, visit } from './count'
import { details } from './details'
import { busy, dialog, el, problem, select } from './dom'
import { many, nameOf, t } from './lang'
import { cutOut, open, toJPEG } from './photo'
import { FITS, KIND_NAMES, type Room } from './room'
import { matches } from './search'

/** Every garment in one overview, with a form behind each. */
export function openCloset(room: Room) {
  let kind: Kind | '' = '', fit: Fit | '' | 'cuci' = '', typed = ''
  const body = el('div', { className: 'isi' })
  const d = dialog(t('Isi lemari', 'My wardrobe'), body)
  const note = (i: Item) => {
    if (i.washing) return t('Di cucian', 'In the wash')
    if (i.fit !== 'muat') return i.fit === 'sempit' ? t('Sempit', 'Tight') : t('Longgar', 'Loose')
    const worn = room.week.filter(ids => ids.includes(i.id)).length
    return worn ? t(`Dipakai ${worn} hari`, `Planned on ${many(worn, '', 'day')}`) : ''
  }

  function overview(focus?: number) {
    visit('/wardrobe')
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
    const list = el('div', { className: 'rak' }), none = el('p', {}, t('Tidak ada baju seperti ini.', 'No clothes like that.')), count = el('span', { aria: { role: 'status' } })
    const cards = new Map(room.items.map(i => [i, el('button', { type: 'button', onclick: () => one(i) },
      el('span', { className: 'foto' }, el('img', { src: imageURL(i.id), alt: '', loading: 'lazy' })), el('b', {}, nameOf(i)), !!note(i) && el('small', {}, note(i)))]))
    /** Only the clothes change, so the search field keeps what is being typed. */
    const show = () => {
      const shown = room.items.filter(i => (!kind || i.type === kind) && (!fit || (fit === 'cuci' ? i.washing : i.fit === fit)) && matches(i, KIND_NAMES.find(([k]) => k === i.type)![1], typed))
      list.replaceChildren(...shown.map(i => cards.get(i)!))
      none.hidden = !!shown.length
      count.textContent = many(shown.length, 'baju', 'piece')
    }
    const find = el('input', { type: 'search', value: typed, maxLength: 60, autocomplete: 'off', placeholder: t('Cari nama, warna, acara', 'Search name, colour, occasion'), aria: { label: t('Cari baju', 'Search clothes') } })
    find.oninput = () => { typed = find.value; show() }
    find.onchange = () => { if (typed.trim()) tally('clothes-searched', { found: !!none.hidden }) }
    show()
    body.replaceChildren(
      el('div', { className: 'saring' }, find,
        select<Kind | ''>(t('Jenis', 'Type'), [['', t('Semua jenis', 'All types')], ...KIND_NAMES], kind, v => { kind = v; show() }),
        select<Fit | '' | 'cuci'>(t('Ukuran', 'Fit'), [['', t('Semua ukuran', 'Any fit')], ...FITS, ['cuci', t('Di cucian', 'In the wash')]], fit, v => { fit = v; show() }),
        count),
      none, list,
      room.items.some(i => i.sample) ? el('div', { className: 'bawah' }, samples) : '')
    cards.get(room.items.find(i => i.id === focus)!)?.focus()
  }

  function one(item: Item) {
    visit('/piece')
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
    const img = el('img', { src: imageURL(item.id), alt: nameOf(item) })
    const f = el('form', { className: 'satu' }, el('div', { className: 'potongan' }, el('span', { className: 'foto' }, img), ...(item.sample ? [] : replacing())),
      el('div', {}, form.node, el('div', { className: 'aksi' }, save,
        el('button', { type: 'button', onclick: wear }, t('Pakai', 'Wear')), wash,
        el('button', { type: 'button', onclick: () => overview(item.id) }, t('Kembali', 'Back')), remove)))
    /** Another photo is only kept with Simpan, like everything else here. */
    let picture: Blob | undefined
    function replacing() {
      let whole: Blob, cut: Blob | null
      const told = el('p', { aria: { role: 'status' } }), input = el('input', { type: 'file', accept: 'image/*' })
      const look = (b: Blob) => {
        picture = b
        if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src)
        img.src = URL.createObjectURL(b)
        swap.hidden = !cut
        swap.textContent = b === whole ? t('Hapus latar', 'Remove background') : t('Pakai foto utuh', 'Use the whole photo')
      }
      const swap = el('button', { type: 'button', className: 'tautan', hidden: true, onclick: () => look(picture === whole ? cut! : whole) })
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return
        input.value = ''
        input.disabled = save.disabled = true
        told.textContent = t('Menghapus latar…', 'Removing the background…')
        try {
          const photo = await open(file)
          whole = await toJPEG(photo)
          cut = await cutOut(photo).catch(() => null)
          look(cut ?? whole)
          told.textContent = cut ? t('Tekan Simpan untuk memakai foto ini.', 'Press Save to use this photo.') : t('Latarnya tidak bisa dihapus, jadi fotonya dipakai utuh. Tekan Simpan untuk memakainya.', 'The background could not be removed, so the whole photo is used. Press Save to keep it.')
          if (cut) form.colours(await coloursIn(cut).catch(() => []))
        } catch (e) { told.textContent = ''; problem(e) }
        input.disabled = save.disabled = false
      }
      return [el('label', { className: 'tautan unggah' }, t('Ganti foto', 'Change photo'), input), swap, told]
    }
    f.onsubmit = e => {
      e.preventDefault()
      void busy(save, t('Menyimpan…', 'Saving…'), async () => {
        await room.update(item, form.read())
        if (picture) { await room.replacePhoto(item, picture); tally('photo-replaced') }
        overview(item.id)
      })
    }
    body.replaceChildren(f)
    form.name.focus()
  }
  overview()
}

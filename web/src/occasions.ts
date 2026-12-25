import type { Occasion, Purpose } from './api'
import { imageURL } from './api'
import { busy, dialog, el, problem, say, select } from './dom'
import { icon } from './icons'
import type { Room } from './room'
import { DAYS, label, OCCASIONS, occasionFor, occasionsOf, REST } from './rules'

const IDEAS = ['olahraga', 'liburan', 'ibadah', 'pesta', 'di rumah']
const MAX = 12 // as on the server

/** What each weekday is usually for. One date can still be different. */
export function openUsual(room: Room) {
  const options: [Purpose, string][] = [...occasionsOf(room.items).map((o): [Purpose, string] => [o, label(o)]), ['', 'Baju apa saja'], [REST, 'Tanpa outfit']]
  const picks = DAYS.map((name, d) => {
    const p = room.usual[d]!
    return select<Purpose>(name, options, p === REST ? p : occasionFor(p, room.items))
  })
  const save = el('button', { className: 'utama' }, 'Simpan')
  const form = el('form', { className: 'isi biasa' },
    el('p', {}, 'Pilih acara yang biasa untuk tiap hari. Kalau satu tanggal berbeda, misalnya kondangan hari Sabtu, ganti di halaman tanggal itu.'),
    el('div', {}, ...DAYS.map((name, d) => el('label', {}, el('span', {}, name), picks[d]!))),
    el('p', {}, 'Tanggal yang outfitnya sudah ditempel tidak ikut berubah.'),
    el('div', { className: 'aksi' }, save))
  const d = dialog('Acara tiap hari', form)
  form.onsubmit = e => {
    e.preventDefault()
    void busy(save, 'Menyimpan…', async () => { await room.setUsual(picks.map(s => s.value)); d.close() })
  }
}

/** Making occasions, and choosing which clothes suit one. */
export function openOccasions(room: Room) {
  const body = el('div', { className: 'isi' })
  const d = dialog('Acara', body)

  function menu() {
    const known = occasionsOf(room.items)
    const name = el('input', { type: 'text', maxLength: 24, required: true, autocomplete: 'off' })
    const form = el('form', { className: 'baru' }, el('label', {}, 'Acara baru', name), el('button', { className: 'utama' }, 'Pilih bajunya'))
    form.onsubmit = e => {
      e.preventDefault()
      const o = name.value.trim().replace(/\s+/g, ' ').toLowerCase()
      if (o) pick(o)
    }
    const ideas = IDEAS.filter(o => !known.includes(o))
    body.replaceChildren(form,
      ideas.length ? el('div', { className: 'usul' }, el('small', {}, 'Misalnya'), ...ideas.map(o => el('button', { type: 'button', onclick: () => pick(o) }, label(o)))) : '',
      el('ul', { className: 'daftar' }, ...known.map(o => el('li', {}, el('button', { type: 'button', onclick: () => pick(o) },
        el('span', {}, label(o)), el('small', {}, `${room.items.filter(i => i.occasions.includes(o)).length} baju`), icon('right'))))))
    name.focus()
  }

  function pick(o: Occasion) {
    const used = new Set(room.items.flatMap(i => i.occasions))
    if (o === 'semua') return say('"Semua" sudah dipakai, pilih nama lain.')
    if (!used.has(o) && used.size >= MAX) return say(`Paling banyak ${MAX} acara. Hapus satu dulu.`)
    const known = occasionsOf(room.items).includes(o)
    const chosen = new Set(room.items.filter(i => i.occasions.includes(o)).map(i => i.id))
    const save = el('button', { type: 'button', className: 'utama' })
    const count = () => {
      save.textContent = `Simpan ${chosen.size} baju`
      save.disabled = !known && !chosen.size
    }
    const store = (ids: number[]) => room.setOccasion(o, ids).then(() => d.close())
    save.onclick = () => void busy(save, 'Menyimpan…', () => store([...chosen])).then(count)
    const remove = el('button', { type: 'button', className: 'tautan' }, 'Hapus acara ini')
    let sure = false
    remove.onclick = () => {
      if (sure) return void store([]).catch(problem)
      sure = true
      remove.textContent = 'Yakin hapus? Bajunya tetap ada. Tekan sekali lagi'
    }
    const own = known && !(OCCASIONS as readonly string[]).includes(o)
    const intro = el('p', { tabIndex: -1 }, `Tekan baju yang cocok untuk ${o}.`)
    body.replaceChildren(intro,
      el('div', { className: 'rak' }, ...room.items.map(i => {
        const b = el('button', { type: 'button', aria: { pressed: String(chosen.has(i.id)) } },
          el('span', { className: 'foto' }, el('img', { src: imageURL(i.id), alt: '', loading: 'lazy' }), icon('check')),
          el('b', {}, i.name), i.fit === 'sempit' && el('small', {}, 'Sempit'))
        b.onclick = () => {
          if (!chosen.delete(i.id)) chosen.add(i.id)
          b.setAttribute('aria-pressed', String(chosen.has(i.id)))
          count()
        }
        return b
      })),
      el('div', { className: 'aksi tetap' }, save, el('button', { type: 'button', onclick: menu }, 'Kembali'), own && remove))
    count()
    intro.focus()
    body.scrollTop = 0
  }
  menu()
}

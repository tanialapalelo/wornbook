import { ApiError, imageURL, type Occasion, type Purpose, type Saved } from './api'
import { dayName, lastWeek, monday, plus, today, weekday, weekName, type Day } from './dates'
import { busy, dialog, el, problem, say, select } from './dom'
import { icon } from './icons'
import type { Room } from './room'
import { DAYS, label, OCCASIONS, occasionFor, occasionsOf, REST } from './rules'

const IDEAS = ['olahraga', 'liburan', 'ibadah', 'pesta', 'di rumah']
const MAX = 12 // as on the server

/** What the coming dates are for, one by one, and what each weekday is usually for. */
export function openUsual(room: Room) {
  const purposes = () => [...occasionsOf(room.items).map((o): [Purpose, string] => [o, label(o)]), ['', 'Baju apa saja'], [REST, 'Tanpa outfit']] as [Purpose, string][]
  const known = (p: Purpose) => (p === REST ? p : occasionFor(p, room.items))
  const nameOf = (p: Purpose) => purposes().find(([v]) => v === known(p))![1]
  const now = today(), last = plus(lastWeek(now), 6)
  let weeks = 3 // this week, and the next two: enough to see that two Saturdays can differ
  let view = 0 // the latest list asked for

  const part = (name: string, show: () => void) => el('button', { type: 'button', onclick: show }, name)
  const parts = [part('Per tanggal', () => void dates()), part('Biasanya', usual)]
  const page = el('div', { className: 'biasa' })
  const body = el('div', { className: 'isi' }, el('div', { className: 'jenis', aria: { role: 'group', label: 'Yang diatur' } }, ...parts), page)
  const d = dialog('Atur hari', body)
  const turnTo = (n: number) => { parts.forEach((b, i) => b.setAttribute('aria-pressed', String(i === n))); return ++view }

  function row(on: Day, saved: Saved | undefined) {
    const name = dayName(on), usually = room.usual[weekday(on)]!
    if (saved && saved.items.length + saved.gone.length) {
      const go = el('button', { type: 'button', className: 'tautan', aria: { label: `Buka ${name}` }, onclick: () => { d.close(); void room.show(on) } }, 'Buka')
      return el('div', { className: 'baris' }, el('span', {}, name, el('small', {}, `Outfit sudah ditempel${saved.occasion && known(saved.occasion) ? ` untuk ${nameOf(saved.occasion)}` : ''}`)), go)
    }
    let sure = saved?.occasion ?? usually // what the server has
    const note = el('small')
    const tell = () => { note.textContent = known(pick.value) === known(usually) ? '' : `Biasanya ${nameOf(usually)}` }
    const pick = select<Purpose>(name, purposes(), known(sure), async p => {
      tell()
      try {
        await room.setDay(on, p)
        sure = p
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) { // saved on another device
          say(`${name} sudah punya outfit, jadi tidak diubah.`)
          return void dates()
        }
        if (pick.value === p) pick.value = known(sure)
        tell()
        problem(e)
      }
    })
    tell()
    return el('label', { className: 'baris' }, el('span', {}, name, note), pick)
  }

  async function dates() {
    const mine = turnTo(0), first = monday(now), end = plus(first, weeks * 7 - 1)
    page.setAttribute('aria-busy', 'true')
    try {
      const saved = await room.plans(now, end)
      if (mine !== view) return
      const more = el('button', { type: 'button', onclick: () => {
        weeks++
        void dates().then(() => page.querySelector<HTMLElement>('section:last-of-type select, section:last-of-type button')?.focus())
      } }, 'Minggu berikutnya')
      page.replaceChildren(
        el('p', {}, 'Tiap tanggal bisa berbeda, misalnya Sabtu ini kantor dan Sabtu depan santai. Pilihan langsung tersimpan.'),
        el('div', { className: 'minggu' }, ...Array.from({ length: weeks }, (_, w) => {
          const week = plus(first, w * 7)
          return el('section', {}, el('h2', { className: 'pena' }, weekName(week, now).toLowerCase()),
            ...DAYS.map((_, n) => plus(week, n)).filter(on => on >= now).map(on => row(on, saved.get(on))))
        })),
        end < last ? el('div', { className: 'aksi' }, more) : '')
    } catch (e) {
      if (mine !== view) return
      page.replaceChildren(el('p', {}, 'Tanggalnya belum bisa dimuat.'), el('div', { className: 'aksi' }, el('button', { type: 'button', onclick: () => void dates() }, 'Coba lagi')))
      problem(e)
    } finally { if (mine === view) page.removeAttribute('aria-busy') }
  }

  function usual() {
    turnTo(1)
    page.removeAttribute('aria-busy')
    const picks = DAYS.map((name, n) => select<Purpose>(name, purposes(), known(room.usual[n]!)))
    const save = el('button', { className: 'utama' }, 'Simpan')
    const form = el('form', {},
      el('p', {}, 'Berlaku untuk semua tanggal yang tidak diatur sendiri. Outfit yang sudah ditempel tidak ikut berubah.'),
      el('section', {}, ...DAYS.map((name, n) => el('label', { className: 'baris' }, el('span', {}, name), picks[n]!))),
      el('div', { className: 'aksi' }, save))
    form.onsubmit = e => {
      e.preventDefault()
      void busy(save, 'Menyimpan…', async () => { await room.setUsual(picks.map(s => s.value)); d.close() })
    }
    page.replaceChildren(form)
  }
  void dates()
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

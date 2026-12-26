import { ApiError, imageURL, type Occasion, type Purpose, type Saved } from './api'
import { visit } from './count'
import { dayName, lastWeek, monday, plus, today, weekday, weekName, type Day } from './dates'
import { busy, dialog, el, problem, say, select } from './dom'
import { icon } from './icons'
import { lang, many, nameOf, occasionKey, occasionWord, t } from './lang'
import type { Room } from './room'
import { DAYS, label, OCCASIONS, occasionFor, occasionsOf, REST } from './rules'

const IDEAS = ['olahraga', 'liburan', 'ibadah', 'pesta', 'di rumah']
const MAX = 12 // as on the server

/** What the coming dates are for, one by one, and what each weekday is usually for. */
export function openUsual(room: Room) {
  const purposes = () => [...occasionsOf(room.items).map((o): [Purpose, string] => [o, label(o)]), ['', t('Baju apa saja', 'Any clothes')], [REST, t('Tanpa outfit', 'No outfit')]] as [Purpose, string][]
  const known = (p: Purpose) => (p === REST ? p : occasionFor(p, room.items))
  const wordOf = (p: Purpose) => purposes().find(([v]) => v === known(p))![1]
  const now = today(), last = plus(lastWeek(now), 6)
  let weeks = 3 // this week, and the next two: enough to see that two Saturdays can differ
  let view = 0 // the latest list asked for

  const part = (name: string, show: () => void) => el('button', { type: 'button', onclick: show }, name)
  const parts = [part(t('Per tanggal', 'By date'), () => void dates()), part(t('Biasanya', 'Usually'), usual)]
  const page = el('div', { className: 'biasa' })
  const body = el('div', { className: 'isi' }, el('div', { className: 'jenis', aria: { role: 'group', label: t('Yang diatur', 'What to set') } }, ...parts), page)
  const d = dialog(t('Atur hari', 'Plan days'), body)
  visit('/plan-days')
  const turnTo = (n: number) => { parts.forEach((b, i) => b.setAttribute('aria-pressed', String(i === n))); return ++view }

  function row(on: Day, saved: Saved | undefined) {
    const name = dayName(on), usually = room.usual[weekday(on)]!
    if (saved && saved.items.length + saved.gone.length) {
      const go = el('button', { type: 'button', id: `atur-${on}`, className: 'tautan', aria: { label: t(`Buka ${name}`, `Open ${name}`) }, onclick: () => { d.close(); void room.show(on) } }, t('Buka', 'Open'))
      return el('div', { className: 'baris' }, el('span', {}, name, el('small', {}, t('Outfit sudah ditempel', 'Outfit stuck in') + (saved.occasion && known(saved.occasion) ? `, ${wordOf(saved.occasion)}` : ''))), go)
    }
    let sure = saved?.occasion ?? usually // what the server has
    let tries = 0
    const note = el('small', { id: `biasa-${on}` })
    const tell = () => { note.textContent = known(pick.value) === known(usually) ? '' : `${t('Biasanya', 'Usually')} ${wordOf(usually)}` }
    const pick = select<Purpose>(name, purposes(), known(sure), async p => {
      const mine = ++tries, shown = view
      tell()
      try {
        await room.setDay(on, p)
        sure = p
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) { // saved on another device
          say(t(`${name} sudah punya outfit, jadi tidak diubah.`, `${name} already has an outfit, so it was not changed.`))
          if (shown === view) void dates(on)
          return
        }
        if (mine === tries) pick.value = known(sure)
        tell()
        problem(e)
      }
    })
    pick.id = `atur-${on}`
    pick.setAttribute('aria-describedby', note.id)
    tell()
    return el('label', { className: 'baris' }, el('span', {}, name, note), pick)
  }

  /** Lists the dates; focus says where the keyboard goes on. */
  async function dates(focus?: Day) {
    const mine = turnTo(0), first = monday(now), end = plus(first, weeks * 7 - 1)
    page.setAttribute('aria-busy', 'true')
    try {
      const saved = await room.plans(now, end)
      if (mine !== view) return
      const more = el('button', { type: 'button', onclick: () => void dates(plus(first, 7 * weeks++)) }, t('Minggu berikutnya', 'One more week'))
      page.replaceChildren(
        el('p', {}, t('Tiap tanggal bisa berbeda, misalnya Sabtu ini kantor dan Sabtu depan santai. Pilihan langsung tersimpan.', 'Every date can be different: the office this Saturday, casual the next. Choices are saved at once.')),
        el('div', { className: 'minggu' }, ...Array.from({ length: weeks }, (_, w) => {
          const week = plus(first, w * 7)
          return el('section', {}, el('h2', { className: 'pena' }, weekName(week, now).toLowerCase()),
            ...DAYS.map((_, n) => plus(week, n)).filter(on => on >= now).map(on => row(on, saved.get(on))))
        })),
        end < last ? el('div', { className: 'aksi' }, more) : '')
      if (focus) document.getElementById(`atur-${focus}`)?.focus()
    } catch (e) {
      if (mine !== view) return
      const again = el('button', { type: 'button', onclick: () => void dates(focus ?? now) }, t('Coba lagi', 'Try again'))
      page.replaceChildren(el('p', {}, t('Tanggalnya belum bisa dimuat.', 'The dates could not be loaded.')), el('div', { className: 'aksi' }, again))
      if (focus) again.focus()
      problem(e)
    } finally { if (mine === view) page.removeAttribute('aria-busy') }
  }

  function usual() {
    const mine = turnTo(1)
    page.removeAttribute('aria-busy')
    const picks = DAYS.map((name, n) => select<Purpose>(name, purposes(), known(room.usual[n]!)))
    const save = el('button', { className: 'utama' }, t('Simpan', 'Save'))
    const form = el('form', {},
      el('p', {}, t('Berlaku untuk semua tanggal yang tidak diatur sendiri. Outfit yang sudah ditempel tidak ikut berubah.', 'For every date without its own choice. Outfits already stuck in do not change.')),
      el('section', {}, ...DAYS.map((name, n) => el('label', { className: 'baris' }, el('span', {}, name), picks[n]!))),
      el('div', { className: 'aksi' }, save))
    form.onsubmit = e => {
      e.preventDefault()
      void busy(save, t('Menyimpan…', 'Saving…'), async () => { await room.setUsual(picks.map(s => s.value)); if (mine === view) d.close() })
    }
    page.replaceChildren(form)
  }
  void dates()
}

/** Making occasions, and choosing which clothes suit one. */
export function openOccasions(room: Room) {
  const body = el('div', { className: 'isi' })
  const d = dialog(t('Acara', 'Occasions'), body)
  visit('/occasions')

  function menu() {
    const known = occasionsOf(room.items)
    const name = el('input', { type: 'text', maxLength: 24, required: true, autocomplete: 'off' })
    const form = el('form', { className: 'baru' }, el('label', {}, t('Acara baru', 'New occasion'), name), el('button', { className: 'utama' }, t('Pilih bajunya', 'Choose clothes')))
    form.onsubmit = e => {
      e.preventDefault()
      const o = occasionKey(name.value.trim().replace(/\s+/g, ' ').toLowerCase())
      if (o) pick(o)
    }
    const ideas = IDEAS.filter(o => !known.includes(o))
    body.replaceChildren(form,
      ideas.length ? el('div', { className: 'usul' }, el('small', {}, t('Misalnya', 'For example')), ...ideas.map(o => el('button', { type: 'button', onclick: () => pick(o) }, label(o)))) : '',
      el('ul', { className: 'daftar' }, ...known.map(o => el('li', {}, el('button', { type: 'button', onclick: () => pick(o) },
        el('span', {}, label(o)), el('small', {}, many(room.items.filter(i => i.occasions.includes(o)).length, 'baju', 'piece')), icon('right'))))))
    name.focus()
  }

  function pick(o: Occasion) {
    const used = new Set(room.items.flatMap(i => i.occasions))
    if (o === 'semua' || (lang === 'en' && o === 'all')) return say(t('"Semua" sudah dipakai, pilih nama lain.', '"All" is taken, choose another name.'))
    if (!used.has(o) && used.size >= MAX) return say(t(`Paling banyak ${MAX} acara. Hapus satu dulu.`, `${MAX} occasions at most. Remove one first.`))
    const known = occasionsOf(room.items).includes(o)
    const chosen = new Set(room.items.filter(i => i.occasions.includes(o)).map(i => i.id))
    const save = el('button', { type: 'button', className: 'utama' })
    const count = () => {
      save.textContent = t(`Simpan ${chosen.size} baju`, `Save ${many(chosen.size, '', 'piece')}`)
      save.disabled = !known && !chosen.size
    }
    const store = (ids: number[]) => room.setOccasion(o, ids).then(() => d.close())
    save.onclick = () => void busy(save, t('Menyimpan…', 'Saving…'), () => store([...chosen])).then(count)
    const remove = el('button', { type: 'button', className: 'tautan' }, t('Hapus acara ini', 'Remove this occasion'))
    let sure = false
    remove.onclick = () => {
      if (sure) return void store([]).catch(problem)
      sure = true
      remove.textContent = t('Yakin hapus? Bajunya tetap ada. Tekan sekali lagi', 'Sure? The clothes stay. Press again')
    }
    const own = known && !(OCCASIONS as readonly string[]).includes(o)
    const intro = el('p', { tabIndex: -1 }, t(`Tekan baju yang cocok untuk ${o}.`, `Press the clothes that are good for: ${occasionWord(o)}.`))
    body.replaceChildren(intro,
      el('div', { className: 'rak' }, ...room.items.map(i => {
        const b = el('button', { type: 'button', aria: { pressed: String(chosen.has(i.id)) } },
          el('span', { className: 'foto' }, el('img', { src: imageURL(i.id), alt: '', loading: 'lazy' }), icon('check')),
          el('b', {}, nameOf(i)), i.fit === 'sempit' && el('small', {}, t('Sempit', 'Tight')))
        b.onclick = () => {
          if (!chosen.delete(i.id)) chosen.add(i.id)
          b.setAttribute('aria-pressed', String(chosen.has(i.id)))
          count()
        }
        return b
      })),
      el('div', { className: 'aksi tetap' }, save, el('button', { type: 'button', onclick: menu }, t('Kembali', 'Back')), own && remove))
    count()
    intro.focus()
    body.scrollTop = 0
  }
  menu()
}

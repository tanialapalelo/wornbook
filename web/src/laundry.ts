import type { Item } from './api'
import { visit } from './count'
import { plus, today } from './dates'
import { busy, el, problem, spread } from './dom'
import { nameOf, t } from './lang'
import { sticker } from './page'
import type { Room } from './room'

const ON_A_LINE = 4

/** What is in the wash hangs on the left page; what was worn lately is on the right. */
export function openLaundry(room: Room) {
  let worn = new Set<number>()
  const count = el('small', { aria: { role: 'status' } })
  const lines = el('div', { className: 'jemuran' }), lately = el('div', { className: 'baki' })
  const clean = el('button', { type: 'button', className: 'utama' }, t('Semua sudah bersih', 'Everything is clean'))
  const hint = el('p')
  const d = spread(t('Cucian', 'Laundry'),
    el('div', { className: 'halaman kiri' }, el('header', {}, el('h1', { className: 'judul' }, t('di cucian', 'in the wash')), count), lines, el('div', { className: 'aksi' }, clean)),
    el('div', { className: 'halaman kanan' }, el('h2', { className: 'pena' }, t('dipakai minggu ini, masuk cucian?', 'worn lately, wash it?')), hint, lately))
  visit('/laundry')
  d.classList.add('cucian')
  const refocus = (id = 0) => (document.getElementById(`cuci-${id}`) ?? lines.querySelector('button') ?? d.querySelector<HTMLElement>('.tutup'))?.focus()
  d.querySelector<HTMLElement>('.tutup')?.focus() // not on the button that takes everything down

  const move = (ids: number[], washing: boolean) => room.wash(ids, washing).then(draw)
  const piece = (i: Item, washing: boolean) => el('button', {
    type: 'button', id: `cuci-${i.id}`, title: nameOf(i), aria: { label: washing ? t(`${nameOf(i)}, masuk cucian`, `${nameOf(i)}, put in the wash`) : t(`${nameOf(i)}, sudah bersih`, `${nameOf(i)}, clean again`) },
    onclick: () => { move([i.id], washing).then(() => refocus(i.id), problem) },
  }, sticker(i))
  clean.onclick = () => void busy(clean, t('Mengangkat jemuran…', 'Taking it all down…'), () => move(room.items.filter(i => i.washing).map(i => i.id), false).then(() => refocus()))

  function draw() {
    const wash = room.items.filter(i => i.washing), recent = room.items.filter(i => !i.washing && worn.has(i.id))
    count.textContent = wash.length ? t('tekan yang sudah bersih', 'press what is clean again') : ''
    clean.hidden = !wash.length
    lines.replaceChildren(...(wash.length ? Array.from({ length: Math.ceil(wash.length / ON_A_LINE) }, (_, n) =>
      el('div', { className: 'tali' }, ...wash.slice(n * ON_A_LINE, (n + 1) * ON_A_LINE).map(i => piece(i, false))))
      : [el('div', { className: 'tali' }), el('p', {}, t('Tidak ada yang dicuci. Baju di cucian tidak ditawarkan sampai bersih lagi.', 'Nothing in the wash. Clothes in the wash are not offered until they are clean again.'))]))
    lately.replaceChildren(...recent.map(i => piece(i, true)))
    hint.textContent = recent.length ? t('Tekan yang mau dicuci. Baju lain bisa dari Isi lemari.', 'Press what needs washing. Anything else can go in from My wardrobe.')
      : t('Tidak ada yang dipakai tujuh hari terakhir. Baju lain bisa dimasukkan dari Isi lemari.', 'Nothing was worn in the last seven days. Other clothes can go in from My wardrobe.')
  }
  draw()
  room.plans(plus(today(), -7), today()).then(days => { worn = new Set([...days.values()].flatMap(o => o.items)); draw() }, problem)
}

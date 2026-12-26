import { api, imageURL, type Details } from './api'
import { coloursIn } from './colours'
import { count as tally, visit } from './count'
import { details } from './details'
import { busy, el, problem, say, spread } from './dom'
import { icon } from './icons'
import { many, nameOf, t } from './lang'
import { cutOut, open, toJPEG } from './photo'
import type { Room } from './room'

const MAX = 30

/** One photo on its way into the book. */
interface Entry {
  file: File
  img: HTMLImageElement
  state: 'waiting' | 'cutting' | 'ready' | 'saving' | 'failed' | 'saved'
  note: string
  /** What is shown and will be saved: the whole photo or the cut-out. */
  picture?: Blob
  whole?: Blob
  cut?: Blob | null
  form?: ReturnType<typeof details>
  /** What the form held after Claude filled it in. */
  filled?: string
}

/** Adding clothes: the photo large on the left page, what it is on the right. */
export function openAdd(room: Room, tagging: boolean) {
  const all: Entry[] = []
  let now: Entry | undefined, changed = false, closed = false, working = false
  const urls: string[] = []

  const files = (text: string, className: string) => {
    const input = el('input', { type: 'file', accept: 'image/*', multiple: true })
    input.onchange = () => { take([...(input.files ?? [])]); input.value = '' }
    return el('label', { className }, icon('plus'), text, input)
  }
  const title = el('h1', { className: 'judul' }), count = el('small', { aria: { role: 'status' } })
  const stage = el('div', { className: 'pajang' }), under = el('div', { className: 'bawahnya', aria: { live: 'polite' } })
  // Kept, so nobody loses the button they are on when another photo is ready.
  const told = el('p')
  const swap = el('button', { type: 'button', className: 'tautan', onclick: () => { const e = now!; e.picture = e.picture === e.whole ? e.cut! : e.whole; show(e); draw() } })
  const drop = el('button', { type: 'button', className: 'tautan', onclick: () => { const e = now!; now = after(e); all.splice(all.indexOf(e), 1); draw(); (d.querySelector<HTMLElement>('.nama input, .utama input') ?? drop).focus() } }, t('Buang foto ini', 'Drop this photo'))
  under.append(told, swap, drop)
  const strip = el('div', { className: 'antre' }), more = files(t('foto lagi', 'more photos'), 'pena lagi')
  const asking = el('div', { className: 'tanyaan' })
  const every = el('button', { type: 'button' }), save = el('button', { className: 'utama' })
  const page = el('form', { className: 'halaman kanan' }, asking, el('div', { className: 'aksi' }, every, save))
  const d = spread(t('Tambah baju', 'Add clothes'),
    el('div', { className: 'halaman kiri' }, el('header', {}, title, count), stage, under, strip), page, () => {
      closed = true
      for (const url of urls) URL.revokeObjectURL(url)
      if (changed) room.reload().catch(problem)
    })
  visit('/add')
  d.classList.add('tambah')
  // Photos can also be dropped anywhere on the book.
  d.ondragover = e => e.preventDefault()
  d.ondrop = e => { e.preventDefault(); take([...(e.dataTransfer?.files ?? [])].filter(f => f.type.startsWith('image/'))) }

  const todo = () => all.filter(e => e.state !== 'saved')
  const show = (e: Entry) => { const url = URL.createObjectURL(e.picture!); urls.push(url); e.img.src = url }
  /** The next photo that still needs something. */
  const after = (e: Entry) => [...all.slice(all.indexOf(e) + 1), ...all].find(x => x.state !== 'saved' && x !== e)

  function take(chosen: File[]) {
    if (chosen.length > MAX) say(t(`Hanya ${MAX} foto pertama yang diambil.`, `Only the first ${MAX} photos were taken.`))
    const added = chosen.slice(0, MAX).map((file): Entry => ({ file, img: el('img', { alt: '' }), state: 'waiting', note: '' }))
    all.push(...added)
    if (!now || now.state === 'saved') now = added[0]
    draw()
    void work()
  }

  /** One after the other: cutting out takes all a phone has. */
  async function work() {
    if (working) return
    working = true
    for (let e; !closed && (e = all.find(e => e.state === 'waiting'));) {
      try { await prepare(e) } catch (x) {
        e.state = 'failed'
        e.note = x instanceof Error ? x.message : t('Foto ini tidak bisa dibuka.', 'This photo could not be opened.')
      }
      draw()
    }
    working = false
  }

  async function prepare(e: Entry) {
    e.state = 'cutting'
    draw()
    const photo = await open(e.file), gone = () => closed || !all.includes(e)
    const whole = await toJPEG(photo)
    if (gone()) return
    e.picture = e.whole = whole
    show(e)
    draw()
    const cut = await cutOut(photo).catch(() => null)
    if (gone()) return // nothing leaves this device for a photo that was dropped
    e.cut = cut
    e.picture = e.cut ?? e.whole
    show(e)
    const form = details({ name: '', type: 'atasan', color: '', occasions: ['kantor', 'santai'], fit: 'muat' }, room.items, true)
    if (e.cut) form.colours(await coloursIn(e.cut).catch(() => []))
    else e.note = t('Latarnya tidak bisa dihapus, jadi fotonya dipakai utuh.', 'The background could not be removed, so the whole photo is used.')
    e.form = form
    e.state = 'ready'
    if (tagging && e.cut) void tag(e, e.cut)
  }

  async function tag(e: Entry, cut: Blob) {
    const form = e.form!, before = JSON.stringify(form.read())
    e.note = t('Mengenali baju…', 'Looking at what it is…')
    try {
      const found: Partial<Details> = await api.tag(cut)
      if (JSON.stringify(form.read()) === before) { // never over what was typed meanwhile
        form.write(found)
        e.filled = JSON.stringify(form.read())
      }
      e.note = t('Diisi otomatis. Periksa dulu sebelum ditempel.', 'Filled in for you. Check it before sticking it in.')
    } catch (x) { e.note = x instanceof Error ? x.message : '' }
    draw()
  }

  async function store(e: Entry) {
    if (e.state !== 'ready') return
    e.state = 'saving'
    const item = e.form!.read()
    try { await api.add(item, e.picture!) } catch (x) { e.state = 'ready'; throw x }
    tally('clothes-added', { type: item.type, background: e.picture === e.cut ? 'removed' : 'kept', ai: !e.filled ? 'not used' : e.filled === JSON.stringify(item) ? 'kept' : 'corrected' })
    e.state = 'saved'
    changed = true
    if (closed) await room.reload()
  }
  const sticking = t('Menempel…', 'Sticking in…')
  page.onsubmit = ev => {
    ev.preventDefault()
    const e = now
    if (!e || e.state === 'saved') return d.close()
    void busy(save, sticking, async () => { await store(e); if (now === e) now = after(e) ?? e }).then(draw)
  }
  every.onclick = () => void busy(every, sticking, async () => { for (const e of all.filter(e => e.state === 'ready')) if (all.includes(e)) { await store(e); draw() } }).then(draw)

  function drawStrip() {
    const focus = document.activeElement?.id
    strip.hidden = !all.length
    strip.replaceChildren(...all.map((e, n) => el('button', {
      type: 'button', id: `foto-${n}`, disabled: e.state === 'saved',
      aria: { current: String(e === now), label: `${t('Foto', 'Photo')} ${n + 1}${e.state === 'saved' ? t(', sudah ditempel', ', stuck in') : ''}` },
      onclick: () => { now = e; draw() },
    }, e.picture ? el('img', { src: e.img.src, alt: '' }) : el('span', {}, '…'), e.state === 'saved' && icon('check'))), more)
    if (focus?.startsWith('foto-')) document.getElementById(focus)?.focus()
  }

  /** Before the first photo, and when everything is in the book. */
  function drawQuiet() {
    const saved = all.filter(e => e.state === 'saved'), last = room.items.slice(-6).reverse()
    title.textContent = saved.length ? t('sudah di buku', 'in the book') : t('yang baru', 'something new')
    count.textContent = ''
    told.hidden = swap.hidden = drop.hidden = true
    stage.replaceChildren(saved.length ? el('div', { className: 'barisan' }, ...saved.map(e => el('img', { src: e.img.src, alt: e.form!.read().name })))
      : el('div', { className: 'ajakan' },
        el('p', {}, t('Satu barang per foto. Baju digantung atau dibentangkan; sepatu, tas, dan aksesoris di alas polos.', 'One piece per photo. Hang clothes up or lay them flat; put shoes, bags and accessories on something plain.')),
        files(t('Pilih foto', 'Choose photos'), 'pilih utama'),
        el('small', {}, tagging
          ? t('Latar dihapus di perangkat ini. Potongan bajunya, tanpa latar, dikirim ke Claude untuk diberi nama.', 'The background is removed on this device. The cut-out, without background, goes to Claude to be named.')
          : t('Latar dihapus di perangkat ini. Yang disimpan hanya potongan bajunya, kecuali Anda memilih foto utuh.', 'The background is removed on this device. Only the cut-out is kept, unless you choose the whole photo.'))))
    asking.replaceChildren(...(saved.length ? [el('p', { className: 'pena' }, t(`${saved.length} baju baru ditempel`, `${many(saved.length, '', 'new piece')} stuck in`))]
      : last.length ? [el('h2', { className: 'pena' }, t('terakhir ditempel', 'last stuck in')), el('div', { className: 'barisan' }, ...last.map(i => el('img', { src: imageURL(i.id), alt: nameOf(i) })))] : []))
    every.hidden = true
    save.hidden = !saved.length
    save.disabled = false
    save.textContent = t('Kembali ke buku', 'Back to the book')
  }

  function draw() {
    if (closed) return
    const left = todo()
    if (!now || now.state === 'saved') now = left[0]
    drawStrip()
    stage.classList.toggle('kerja', now?.state === 'cutting')
    if (!now) return drawQuiet()

    const e = now, ready = e.state === 'ready' || e.state === 'saving', wait = e.state === 'saving' || e.state === 'cutting'
    title.textContent = t('yang baru', 'something new')
    count.textContent = all.length > 1 ? t(`${all.indexOf(e) + 1} dari ${all.length} foto`, `photo ${all.indexOf(e) + 1} of ${all.length}`) : ''
    stage.replaceChildren(e.picture ? e.img : el('p', {}, e.state === 'failed' ? e.file.name : t('Menunggu giliran…', 'Waiting for its turn…')))
    const note = e.state === 'cutting' ? t('Menghapus latar…', 'Removing the background…') : e.note
    if (told.textContent !== note) told.textContent = note
    told.hidden = !note
    swap.textContent = e.picture === e.whole ? t('Hapus latar', 'Remove background') : t('Pakai foto utuh', 'Use the whole photo')
    swap.hidden = !ready || !e.cut || wait
    drop.hidden = wait

    const form = ready ? e.form! : undefined
    if (!form) asking.replaceChildren(el('p', { className: 'pena' }, e.state === 'failed' ? t('foto ini tidak bisa dipakai', "this photo can't be used") : t('sebentar, sedang digunting…', 'one moment, cutting it out…')))
    else if (asking.firstChild !== form.node) { // untouched while something is being typed
      asking.replaceChildren(form.node)
      asking.scrollTop = 0
      if (matchMedia('(hover:hover)').matches) form.name.focus({ preventScroll: true }) // on a phone this would open the keyboard
    }
    const saving = all.some(e => e.state === 'saving')
    every.hidden = all.filter(e => e.state === 'ready').length < 2 && !saving
    save.hidden = !form
    if (saving) return // the pressed button says so itself
    every.textContent = t('Tempel semua', 'Stick all in')
    save.textContent = left.length > 1 ? t('Tempel, berikutnya', 'Stick it in, next one') : t('Tempel', 'Stick it in')
  }
  draw()
  stage.querySelector('input')?.focus()
}

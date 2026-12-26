import { api, type Forecast, type Place, type Sky } from './api'
import { visit } from './count'
import { busy, dialog, el } from './dom'
import type { IconName } from './icons'
import { t } from './lang'
import type { Room } from './room'

const RAINY = 50 // percent from which it is worth a word

function look(f: Forecast): [IconName, string] {
  if (f.code >= 95) return ['storm', t('bisa badai petir', 'thunderstorms')]
  if ((f.code >= 71 && f.code <= 77) || f.code === 85 || f.code === 86) return ['snow', t('salju', 'snow')]
  // Without a chance the code decides: it is the worst hour of the day.
  if (f.rain >= RAINY || (!f.rain && f.code >= 51)) return ['rain', f.rain >= 80 ? t('hujan', 'rain') : t('mungkin hujan', 'rain likely')]
  if (f.code >= 3) return ['cloud', t('berawan', 'cloudy')]
  return ['sun', f.code ? t('cerah berawan', 'some sun') : t('cerah', 'sunny')]
}

/** What the weather will be on a date, or nothing when that is not known. */
export function forecast(sky: Sky, day: string) {
  const f = sky.days.find(f => f.day === day)
  if (!f) return undefined
  const [icon, word] = look(f)
  return { icon, max: f.max, text: `${f.min}–${f.max}°, ${word}` }
}

/** How likely a shuffle adds something to wear over it. */
export function coatChance(sky: Sky, day: string) {
  const f = sky.days.find(f => f.day === day)
  if (!f) return 0.5
  if (f.max < 22) return 1
  if (f.max >= 30) return f.rain >= 80 ? 0.4 : 0.1
  return f.rain >= RAINY ? 0.8 : 0.5
}

export function openPlace(room: Room) {
  const name = el('input', { type: 'text', maxLength: 60, required: true, autocomplete: 'off', value: room.sky.place })
  const find = el('button', { className: 'utama' }, t('Cari', 'Search'))
  const found = el('ul', { className: 'daftar' }), note = el('p', { aria: { role: 'status' } })
  const set = async (p: Place) => { await room.setPlace(p); d.close() }
  const form = el('form', { className: 'baru' }, el('label', {}, t('Kota', 'City'), name), find)
  form.onsubmit = e => {
    e.preventDefault()
    void busy(find, t('Mencari…', 'Searching…'), async () => {
      const places = await api.places(name.value.trim())
      note.textContent = places.length ? '' : t('Kota itu tidak ditemukan. Coba ejaan lain atau kota terdekat.', 'That city was not found. Try another spelling, or a city nearby.')
      found.replaceChildren(...places.map(p => {
        const b = el('button', { type: 'button' }, el('span', {}, p.name), el('small', {}, p.region))
        b.onclick = () => void busy(b, t('Menyimpan…', 'Saving…'), () => set(p))
        return el('li', {}, b)
      }))
      found.querySelector('button')?.focus()
    })
  }
  const off = el('button', { type: 'button', className: 'tautan' }, t('Jangan tampilkan cuaca', 'Stop showing the weather'))
  off.onclick = () => void busy(off, t('Menyimpan…', 'Saving…'), () => set({ name: '', region: '', lat: 0, lon: 0 }))
  const d = dialog(t('Cuaca', 'Weather'), el('div', { className: 'isi biasa' },
    el('p', {}, t('Pilih kota, lalu cuaca muncul di tiap hari sampai dua minggu ke depan. Acak lebih sering memilih luaran kalau dingin atau hujan.', 'Choose a city, and every day up to two weeks ahead shows its weather. Shuffle picks outerwear more often when it is cold or rainy.')),
    form, note, found, !!room.sky.place && off,
    el('small', {}, t('Data cuaca dari ', 'Weather data by '), el('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener noreferrer' }, 'Open-Meteo.com'),
      t('. Yang dikirim ke sana hanya nama kota dan letaknya, tanpa akun Anda.', '. Only the name and position of the city go there, never your account.'))))
  visit('/weather')
  name.focus()
}

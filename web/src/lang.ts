// English and Indonesian, side by side where they are used: t('Simpan', 'Save').
// What is stored (kinds, occasions, colours) stays Indonesian; only what is
// shown changes.

import { count } from './count'

let chosen: 'en' | 'id' = 'en'
try { if (localStorage.getItem('bahasa') === 'id') chosen = 'id' } catch { /* private mode */ }
export const lang = chosen
export const t = <T extends string>(id: T, en: T): T => (lang === 'id' ? id : en)
/** "1 outfit", "3 outfits"; Indonesian needs no plural. */
export const many = (n: number, id: string, one: string, more = `${one}s`) => `${n} ${lang === 'id' ? id : n === 1 ? one : more}`

export function setLang(v: 'en' | 'id') {
  try { localStorage.setItem('bahasa', v) } catch { /* private mode */ }
  count('language-chosen', { language: v })
  location.reload()
}

const OCCASIONS: Record<string, string> = {
  kantor: 'office', santai: 'casual', kondangan: 'wedding', olahraga: 'sports', liburan: 'holiday', ibadah: 'worship', pesta: 'party', 'di rumah': 'at home',
}
/** The word for an occasion; one somebody made up is shown as it was typed. */
export const occasionWord = (o: string) => (lang === 'en' && OCCASIONS[o]) || o
/** The other way round, so "office" is the occasion that is already there. */
export const occasionKey = (typed: string) => (lang === 'en' && Object.keys(OCCASIONS).find(k => OCCASIONS[k] === typed)) || typed

// The example clothes come with Indonesian names.
const SAMPLES: Record<string, string> = {
  'Kemeja garis': 'Striped shirt', 'Kemeja putih': 'White shirt', 'Kaus putih': 'White tee', 'Blus bunga': 'Floral blouse', 'Kemeja marun': 'Maroon shirt',
  'Sweater hijau': 'Green sweater', 'Blazer biru tua': 'Navy blazer', 'Jaket denim': 'Denim jacket', 'Blazer krem': 'Cream blazer', 'Jeans biru': 'Blue jeans',
  'Kulot hitam': 'Black culottes', 'Celana cokelat muda': 'Light brown trousers', 'Rok polkadot': 'Polka dot skirt', 'Rok plisket': 'Pleated skirt',
  'Terusan kotak': 'Checked dress', 'Sepatu hak hitam': 'Black heels', 'Sepatu flat hitam': 'Black flats', 'Sneakers merah muda': 'Pink sneakers',
  'Kemeja garis abu': 'Grey striped shirt', 'Kemeja kotak putih': 'White checked shirt', 'Kemeja biru muda': 'Light blue shirt', 'Kemeja kotak merah': 'Red checked shirt', 'Kaus toska': 'Teal tee',
  'Polo hijau': 'Green polo', 'Sweater biru': 'Blue sweater', 'Jas abu tua': 'Dark grey blazer', 'Jas hitam': 'Black blazer', 'Jaket cokelat': 'Brown jacket',
  'Celana hitam': 'Black trousers', 'Celana abu': 'Grey trousers', 'Jeans abu': 'Grey jeans', 'Celana pendek kotak': 'Checked shorts', 'Sepatu slip on biru tua': 'Navy slip-ons',
  'Sneakers hitam': 'Black sneakers', 'Sandal cokelat': 'Brown sandals',
}
export const nameOf = (i: { name: string; sample?: boolean }) => (lang === 'en' && i.sample && SAMPLES[i.name]) || i.name
/** A name for the space beside a garment: whole words up to about two lines. */
export function brief(name: string, most = 26) {
  if (name.length <= most) return name
  const cut = name.slice(0, most + 1), space = cut.lastIndexOf(' ')
  return `${(space > 0 ? cut.slice(0, space) : cut.slice(0, most)).trimEnd()}…`
}

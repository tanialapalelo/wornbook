// What is written next to a garment, for a new one and for changing one.
import type { Details, Fit, Item, Kind } from './api'
import { COLOURS, colourHex, colourWord, splitColours, type Colour } from './colours'
import { el } from './dom'
import { lang, nameOf, t } from './lang'
import { FITS, KIND_NAMES } from './room'
import { theme } from './theme'
import { kindFrom, label, OCCASIONS, occasionsOf } from './rules'

let groups = 0
/** In the blue scrapbook the dress and the headscarf come last instead of in between. */
const LATE: Kind[] = ['terusan', 'kerudung']
const kinds = () => (theme() === 'lapangan' ? [...KIND_NAMES.filter(([k]) => !LATE.includes(k)), ...KIND_NAMES.filter(([k]) => LATE.includes(k))] : KIND_NAMES)
/** Words to choose from, underlined by hand when chosen. */
function words(title: string, type: 'radio' | 'checkbox', options: readonly (readonly [string, string])[], on: string[]) {
  const name = `pilihan-${++groups}`
  const row = el('div', { className: 'opsi' })
  const add = (value: string, text: string, checked: boolean, colour?: string) => {
    const box = el('input', { type, name, value, checked })
    const dot = colour ? el('i') : null
    if (dot) dot.style.background = colour!
    row.append(el('label', {}, box, dot, el('span', {}, text)))
    return box
  }
  const boxes = options.map(([value, text]) => add(value, text, on.includes(value)))
  return { node: el('fieldset', {}, el('legend', {}, title), row), row, boxes, add, chosen: () => boxes.filter(b => b.checked).map(b => b.value) }
}

/** isNew: the kind follows the name, and a name is made up when none is typed. */
export function details(d: Details & { sample?: boolean }, items: Item[], isNew = false) {
  const shown = nameOf(d)
  const name = el('input', { type: 'text', value: shown, maxLength: 60, required: !isNew, autocomplete: 'off' })
  const kind = words(t('Jenis', 'Type'), 'radio', kinds(), [d.type])
  const fit = words(t('Di badan', 'Fit'), 'radio', FITS, [d.fit])
  const suits = words(t('Cocok untuk', 'Good for'), 'checkbox', occasionsOf(items).map(o => [o, label(o)] as const), d.occasions)
  const colour = words(t('Warna', 'Colour'), 'checkbox', [], [])
  const kindNow = () => kind.chosen()[0] as Kind
  const setKind = (k: Kind) => { for (const b of kind.boxes) b.checked = b.value === k }

  let guess = isNew // the first word usually says what it is; a choice made by hand stays
  const own = () => {
    const c = colour.chosen()[0], k = KIND_NAMES.find(([v]) => v === kindNow())![1]
    const text = !c ? k : lang === 'id' ? `${k} ${c}` : `${colourWord(c)} ${k.toLowerCase()}`
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
  const suggest = () => { if (isNew) name.placeholder = own() }
  kind.node.onchange = () => { guess = false; suggest() }
  colour.node.onchange = suggest
  name.oninput = () => { if (guess) { const k = kindFrom(name.value); if (k) setKind(k); suggest() } }

  function addColour(id: string, checked: boolean, hex?: string) {
    const have = colour.boxes.find(b => b.value === id)
    if (have) { have.checked ||= checked; return }
    colour.boxes.push(colour.add(id, colourWord(id), checked, hex ?? colourHex(id)))
  }
  for (const c of splitColours(d.color)) addColour(c, true)
  const more = el('button', { type: 'button', className: 'tautan', onclick: () => {
    more.remove()
    const at = colour.boxes.length
    for (const c of COLOURS) addColour(c, false)
    colour.boxes[at]?.focus()
  } }, t('Warna lain', 'Other colours'))
  colour.node.append(more)
  suggest()

  const node = el('div', { className: 'keterangan' }, el('label', { className: 'nama' }, t('Namanya', 'Name'), name), kind.node, colour.node, fit.node, suits.node)
  return {
    node,
    name,
    read: (): Details => ({
      // An example garment keeps its own name, also when it is shown translated.
      name: shown && name.value === shown ? d.name : name.value.trim() || (isNew ? own() : ''),
      color: colour.chosen().join(', '), type: kindNow(), fit: fit.chosen()[0] as Fit, occasions: suits.chosen(),
    }),
    /** The colours found on the photo; the first one is chosen when there was none. */
    colours(found: Colour[]) {
      const none = isNew && !colour.chosen().length // never a colour nobody chose on clothes that are there already
      found.forEach((c, n) => addColour(c.id, none && !n, c.hex))
      suggest()
    },
    write(v: Partial<Details>) {
      if (v.name) name.value = v.name.slice(0, 60)
      if (v.color) {
        for (const b of colour.boxes) b.checked = false // instead of what was measured
        for (const c of splitColours(v.color)) addColour(c, true)
      }
      if (v.type) { setKind(v.type); guess = false }
      // Only the first three are recognised from a photo.
      if (v.occasions) for (const b of suits.boxes) if ((OCCASIONS as readonly string[]).includes(b.value)) b.checked = v.occasions.includes(b.value)
      suggest()
    },
  }
}

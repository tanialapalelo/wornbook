import type { Item } from './api'
import { colourWord, splitColours } from './colours'
import { nameOf, occasionWord } from './lang'

/** Whether every typed word is in the name, type, colours or occasions, as they are shown. */
export function matches(item: Item, kind: string, typed: string) {
  const about = [nameOf(item), kind, ...splitColours(item.color).map(colourWord), ...item.occasions.map(occasionWord)].join(' ').toLowerCase()
  return typed.toLowerCase().split(/\s+/).every(word => about.includes(word))
}

import type { Day } from './dates'

/** A note that is not on the server yet, and what the server had when it was started. */
export interface Draft { note: string; was: string }

/** A note the way the server keeps it: no control characters, no halves of an emoji. */
export const clean = (note: string) => note.replace(/(?![\n\t])[\p{Cc}\p{Cs}\ufffd]/gu, '').trim()

/** Two versions of a note that both began as "was": nothing that was written gets lost. */
export function merge(mine: string, was: string, theirs: string): string {
  if (!theirs || mine.startsWith(theirs)) return mine
  if (theirs.startsWith(mine)) return theirs
  const added = was && mine.startsWith(was) ? mine.slice(was.length).trim() : mine
  return added ? `${theirs}\n${added}` : theirs
}

/** The drafts of one account, kept on this device until they are stored: a closed tab loses nothing. */
export class Drafts {
  private all: Map<Day, Draft>
  private slot: string
  constructor(who: string) {
    this.slot = `catatan:${who}`
    let kept: [Day, Draft][] = []
    try { kept = JSON.parse(localStorage.getItem(this.slot) ?? '[]') as [Day, Draft][] } catch { /* private mode */ }
    this.all = new Map(kept)
  }
  get(on: Day) { return this.all.get(on) }
  days() { return [...this.all.keys()] }
  set(on: Day, d: Draft) { this.all.set(on, d); this.keep() }
  drop(on: Day) { if (this.all.delete(on)) this.keep() }
  private keep() {
    try {
      if (this.all.size) localStorage.setItem(this.slot, JSON.stringify([...this.all]))
      else localStorage.removeItem(this.slot)
    } catch { /* private mode, or no room: they are still in memory */ }
  }
}

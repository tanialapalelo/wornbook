/**
 * Counts what the app is used for, in the maintainer's own Umami. Everything
 * that can be sent is written out in this file: screens, events, and answers
 * from a fixed list. Names, notes, photos, cities, dates and emails have no
 * type here, so sending one does not compile.
 *
 * Umami's own script is not used, so it cannot read the page either. The counts
 * go to /count on our own address; the web server passes them on.
 */
import type { Kind } from './api'

export type Screen = '/login' | '/signup' | '/day' | '/week' | '/add' | '/wardrobe' | '/piece' | '/calendar' | '/plan-days' | '/occasions' | '/laundry' | '/weather' | '/try-on' | '/password' | '/forgot' | '/choose-password' | '/delete-account' | '/privacy'
type Speed = 'good' | 'ok' | 'poor'
type Seconds = 'under 2 s' | '2 to 5 s' | '5 to 15 s' | 'over 15 s'

export interface Events {
  'app-opened': { as: 'installed app' | 'browser' }
  'app-installed': undefined
  'signed-up': undefined
  'logged-in': undefined
  'password-changed': undefined
  'link-asked': { for: 'account' | 'password' }
  'account-deleted': undefined
  'examples-added': undefined
  /** How long the model in the browser took, and whether it found a garment. */
  'background-removed': { found: boolean; time: Seconds }
  /** ai: whether what Claude filled in was kept as it was. */
  'clothes-added': { type: Kind; background: 'removed' | 'kept'; ai: 'kept' | 'corrected' | 'not used' }
  'photo-replaced': undefined
  'clothes-searched': { found: boolean }
  'outfits-shuffled': undefined
  /** by: whether the suggestion was kept as it was. */
  'outfit-saved': { by: 'suggestion' | 'hand' | 'favourite'; pieces: number; day: 'today' | 'ahead' | 'past' }
  'favourite-saved': undefined
  'day-photo-added': undefined
  'laundry-changed': { to: 'wash' | 'clean'; pieces: number }
  'tried-on': { time: Seconds }
  'theme-chosen': { theme: 'pink' | 'blue' }
  'language-chosen': { language: 'en' | 'id' }
  /** Core Web Vitals of one visit, by Google's own limits. */
  'page-speed': { loading: Speed; stability: Speed; response: Speed | 'not used' }
  /** The server failed. The address has its numbers and dates taken out. */
  'request-failed': { route: string; status: number }
  /** The page failed: only what kind of error, never its text. */
  'page-failed': { kind: string }
}

let website = '', last: Screen | undefined
const refused = () => navigator.doNotTrack === '1' || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true
/** False without Umami, and for a browser that asks not to be tracked. */
export const counting = () => website !== '' && !refused()

function send(screen: Screen, name?: string, data?: object) {
  if (!counting()) return
  const from = document.referrer && new URL(document.referrer).origin
  const payload = {
    website, hostname: location.hostname, language: navigator.language, screen: `${window.screen.width}x${window.screen.height}`, title: '', url: screen,
    referrer: from && from !== location.origin ? from : '', ...(name && { name }), ...(data && { data }),
  }
  void fetch('/count', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'event', payload }), keepalive: true, credentials: 'omit' }).catch(() => {})
}

/** Another screen was opened. The same one twice in a row counts once. */
export function visit(screen: Screen) {
  if (screen === last) return
  last = screen
  send(screen)
}

export function count<E extends keyof Events>(name: E, ...data: Events[E] extends undefined ? [] : [Events[E]]) {
  send(last ?? '/day', name, data[0])
}

export const seconds = (ms: number): Seconds => (ms < 2000 ? 'under 2 s' : ms < 5000 ? '2 to 5 s' : ms < 15000 ? '5 to 15 s' : 'over 15 s')
/** /outfits/2026-12-26?x=1 becomes /outfits/:day. */
export const routeOf = (path: string) => path.replace(/\?.*/, '').replace(/\d{4}-\d\d-\d\d/g, ':day').replace(/\d+/g, ':id')
export const rate = (value: number, good: number, poor: number): Speed => (value <= good ? 'good' : value <= poor ? 'ok' : 'poor')

function measure() {
  let loading = 0, shift = 0, response = 0, windowSum = 0, first = 0, before = 0
  const watch = (type: string, see: (e: PerformanceEntry) => void, more = {}) => {
    try { new PerformanceObserver(l => l.getEntries().forEach(see)).observe({ type, buffered: true, ...more }) } catch { /* not in this browser */ }
  }
  watch('largest-contentful-paint', e => { loading = e.startTime })
  // Shifts less than a second apart are one, for five seconds at most.
  watch('layout-shift', e => {
    const s = e as PerformanceEntry & { value: number; hadRecentInput: boolean }
    if (s.hadRecentInput) return
    if (s.startTime - before > 1000 || s.startTime - first > 5000) { windowSum = 0; first = s.startTime }
    before = s.startTime
    shift = Math.max(shift, windowSum += s.value)
  })
  watch('event', e => { if ((e as PerformanceEntry & { interactionId?: number }).interactionId) response = Math.max(response, e.duration) }, { durationThreshold: 16 })
  const tell = () => {
    if (!document.hidden || !loading) return // Safari before 26 cannot measure it
    document.removeEventListener('visibilitychange', tell)
    count('page-speed', { loading: rate(loading, 2500, 4000), stability: rate(shift, 0.1, 0.25), response: response ? rate(response, 200, 500) : 'not used' })
  }
  document.addEventListener('visibilitychange', tell)
}

/** Called once, with the id the server gives; without one nothing is counted or measured. */
export function startCounting(id = '') {
  website = id
  if (!counting()) return
  count('app-opened', { as: matchMedia('(display-mode:standalone)').matches ? 'installed app' : 'browser' })
  addEventListener('appinstalled', () => count('app-installed'))
  const failed = (e: unknown) => count('page-failed', { kind: e instanceof Error ? e.constructor.name : 'other' })
  addEventListener('error', e => failed(e.error))
  addEventListener('unhandledrejection', e => failed(e.reason))
  measure()
}

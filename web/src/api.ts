import { count, routeOf } from './count'
import { lang, t } from './lang'
import { solve } from './puzzle'

export type Kind = 'atasan' | 'bawahan' | 'terusan' | 'luaran' | 'sepatu' | 'tas' | 'kerudung' | 'perhiasan' | 'topi' | 'sabuk'
/** Free text in lower case, such as "kantor" or "olahraga". */
export type Occasion = string
/** What a day is for: an occasion, '' for anything, '-' for no outfit at all. */
export type Purpose = string
export type Fit = 'muat' | 'sempit' | 'longgar'

export interface Details {
  name: string
  type: Kind
  color: string
  occasions: Occasion[]
  fit: Fit
}
/** What was saved for one date. "gone" has the names of clothes deleted since. */
export interface Saved {
  day: string
  items: number[]
  gone: string[]
  /** What this date is for, or null when it follows the usual week. */
  occasion: Purpose | null
}
export interface History {
  /** The first date with an outfit, or empty. */
  first: string
  days: Saved[]
  /** What each weekday is for, Monday first. */
  usual: Purpose[]
  notes: Note[]
}
/** What was written about a date, and whether it has a photo. */
export interface Note { day: string; note: string; photo: boolean }
/** An outfit to wear again. */
export interface Favourite { id: number; items: number[] }
export interface Place { name: string; region: string; lat: number; lon: number }
export interface Forecast { day: string; code: number; min: number; max: number; rain: number }
/** The weather at the chosen place; without one both are empty. */
export interface Sky { place: string; days: Forecast[] }
export interface Item extends Details {
  id: number
  sample: boolean
  /** In the wash: owned, but not offered. */
  washing: boolean
  width: number
  height: number
  /** How often the photo was replaced. */
  photo: number
}
export interface Session {
  user: { id: number; email: string } | null
  features?: { tag: boolean; tryon: boolean }
  /** Who can make an account: anyone with an email, people with the code, or nobody. */
  signup?: 'open' | 'code' | 'closed'
  /** Whether the server can send email, for a forgotten password. */
  mail?: boolean
  /** Where questions about privacy go. */
  contact?: string
  /** The website in Umami, when visits are counted. */
  count?: string
  /** This browser was logged in, but that login is over. */
  ended?: boolean
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

/** The account this page shows. The server refuses the request when another tab logged in to a different one. */
let account = 0
export const useAccount = (id = 0) => { account = id }

/** Called when the session ended while the page was open. */
let onExpired = () => {}
export const whenExpired = (f: () => void) => { onExpired = f }

async function send(method: string, path: string, body?: BodyInit, type?: string, keepalive = false): Promise<Response> {
  let res: Response
  try {
    res = await fetch('/api' + path, { method, body, keepalive, headers: { 'Accept-Language': lang, ...(account && { 'X-Account': String(account) }), ...(type && { 'Content-Type': type }) } })
  } catch {
    throw new ApiError(0, t('Tidak tersambung ke server. Periksa internetnya.', 'No connection to the server. Check your internet.'))
  }
  if (res.ok) return res
  if (res.status === 401 && !path.startsWith('/auth/')) onExpired()
  if (res.status >= 500) count('request-failed', { route: `${method} ${routeOf(path)}`, status: res.status })
  const problem = await res.json().catch(() => null) as { message?: string } | null
  throw new ApiError(res.status, problem?.message ?? t('Ada yang salah. Coba lagi.', 'Something went wrong. Try again.'))
}
const json = async <T>(method: string, path: string, body?: unknown) =>
  (await send(method, path, body === undefined ? undefined : JSON.stringify(body), 'application/json')).json() as Promise<T>
const run = async (method: string, path: string, body?: unknown) => {
  await send(method, path, body === undefined ? undefined : JSON.stringify(body), body === undefined ? undefined : 'application/json')
}

/** Browsers keep a photo by its address for good, so a replaced one needs another address. */
const versions = new Map<number, number>()
export const imageURL = (id: number) => `/api/items/${id}/image${versions.get(id) ? `?v=${versions.get(id)}` : ''}`
export const tryOnURL = (id: number) => `/api/tryon/${id}/image`

/** Counts up when a photo is replaced, so the page asks for the new one. */
const taken = new Map<string, number>()
let visit = 0
/** Another account may log in on this page: its photos have other addresses. */
export const newVisit = () => { visit = Date.now() }
export const photoURL = (day: string) => `/api/days/${day}/photo?v=${visit}-${taken.get(day) ?? 0}`

/** Drops the photos this browser kept. Slow with a full cache, so nobody waits for it. */
export const forget = () => void send('POST', '/auth/forget', undefined, undefined, true).catch(() => {})

export const api = {
  session: () => json<Session>('GET', '/auth/session'),
  login: (email: string, password: string) => json<Session>('POST', '/auth/login', { email, password }),
  signUp: (email: string, password: string, code: string) => json<Session>('POST', '/auth/signup', { email, password, code }),
  /** Emails a link to choose a password. The server never says whether the email has an account. */
  sendLink: async (email: string) => {
    const { puzzle, bits } = await json<{ puzzle: string; bits: number }>('GET', '/auth/puzzle')
    await run('POST', '/auth/link', { email, puzzle, answer: await solve(puzzle, bits) })
  },
  linkEmail: async (token: string) => (await json<{ email: string }>('POST', '/auth/link/email', { token })).email,
  useLink: (token: string, password: string) => json<Session>('POST', '/auth/password', { token, password }),
  deleteAccount: (password: string) => run('POST', '/account/delete', { password }),
  logout: async () => {
    await run('POST', '/auth/logout')
    forget()
  },

  /** Ends every login of the account; this browser gets a new one. */
  changePassword: (old: string, next: string) => run('PUT', '/password', { old, new: next }),

  items: async () => {
    const items = await json<Item[]>('GET', '/items')
    for (const i of items) versions.set(i.id, i.photo)
    return items
  },
  add: async (details: Details, picture: Blob) => {
    const form = new FormData()
    form.append('details', JSON.stringify(details))
    form.append('image', picture, 'baju')
    return (await send('POST', '/items', form)).json() as Promise<Item>
  },
  update: (id: number, details: Details) => run('PUT', `/items/${id}`, details),
  replacePhoto: async (id: number, picture: Blob) => {
    const item = await (await send('PUT', `/items/${id}/image`, picture, picture.type)).json() as Item
    versions.set(id, item.photo)
    return item
  },
  setOccasion: (name: Occasion, items: number[]) => run('PUT', '/occasions', { name, items }),
  remove: (id: number) => run('DELETE', `/items/${id}`),
  addSamples: (forMen: boolean) => run('POST', forMen ? '/samples?set=pria' : '/samples'),
  removeSamples: () => run('DELETE', '/samples'),
  tag: async (picture: Blob) => (await send('POST', '/tag', picture, picture.type)).json() as Promise<Partial<Details>>,

  outfits: (from: string, to: string) => json<History>('GET', `/outfits?from=${from}&to=${to}`),
  /** Sets one date. No clothes clears it; keepGone leaves the names of deleted ones. */
  plan: (day: string, items: number[], keepGone: boolean, occasion: Purpose | null) => run('PUT', `/outfits/${day}`, { items, keepGone, occasion }),
  /** Says what a date without an outfit is for; refused (409) when it has one after all. */
  setDay: (day: string, occasion: Purpose | null) => run('PUT', `/days/${day}`, { occasion }),
  setUsual: (days: Purpose[]) => run('PUT', '/week', { days }),

  wash: (items: number[], washing: boolean) => run('PUT', '/laundry', { items, washing }),
  favourites: () => json<Favourite[]>('GET', '/favourites'),
  addFavourite: (items: number[]) => json<{ id: number }>('POST', '/favourites', { items }),
  removeFavourite: (id: number) => run('DELETE', `/favourites/${id}`),
  /** Replaces the note "was"; refused (409) when there is another one by now. Goes on when the page closes. */
  setNote: async (day: string, note: string, was: string) => { await send('PUT', `/days/${day}/note`, JSON.stringify({ note, was }), 'application/json', true) },
  setPhoto: async (day: string, photo: Blob | null) => {
    await (photo ? send('PUT', `/days/${day}/photo`, photo, photo.type) : send('DELETE', `/days/${day}/photo`))
    taken.set(day, (taken.get(day) ?? 0) + 1)
  },
  weather: () => json<Sky>('GET', '/weather'),
  places: (name: string) => json<Place[]>('POST', '/places', { name }),
  setPlace: ({ name, lat, lon }: Place) => run('PUT', '/place', { name, lat, lon }),

  body: async () => {
    const res = await send('GET', '/body')
    return res.status === 204 ? null : res.blob()
  },
  setBody: async (photo: Blob) => { await send('PUT', '/body', photo, photo.type) },
  removeBody: () => run('DELETE', '/body'),
  tryOn: (items: number[], redo: boolean) => json<{ id: number }>('POST', '/tryon', { items, redo }),
}

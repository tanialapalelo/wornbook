import { lang, t } from './lang'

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
}
export interface Item extends Details {
  id: number
  sample: boolean
  width: number
  height: number
}
export interface Session {
  user: { email: string } | null
  features?: { tag: boolean; tryon: boolean }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

/** Called when the session ended while the page was open. */
let onExpired = () => {}
export const whenExpired = (f: () => void) => { onExpired = f }

async function send(method: string, path: string, body?: BodyInit, type?: string): Promise<Response> {
  let res: Response
  try {
    res = await fetch('/api' + path, { method, body, headers: { 'Accept-Language': lang, ...(type && { 'Content-Type': type }) } })
  } catch {
    throw new ApiError(0, t('Tidak tersambung ke server. Periksa internetnya.', 'No connection to the server. Check your internet.'))
  }
  if (res.ok) return res
  if (res.status === 401 && !path.startsWith('/auth/')) onExpired()
  const problem = await res.json().catch(() => null) as { message?: string } | null
  throw new ApiError(res.status, problem?.message ?? t('Ada yang salah. Coba lagi.', 'Something went wrong. Try again.'))
}
const json = async <T>(method: string, path: string, body?: unknown) =>
  (await send(method, path, body === undefined ? undefined : JSON.stringify(body), 'application/json')).json() as Promise<T>
const run = async (method: string, path: string, body?: unknown) => {
  await send(method, path, body === undefined ? undefined : JSON.stringify(body), body === undefined ? undefined : 'application/json')
}

export const imageURL = (id: number) => `/api/items/${id}/image`
export const tryOnURL = (id: number) => `/api/tryon/${id}/image`

export const api = {
  session: () => json<Session>('GET', '/auth/session'),
  login: (email: string, password: string) => json<Session>('POST', '/auth/login', { email, password }),
  signUp: (email: string, password: string, code: string) => json<Session>('POST', '/auth/signup', { email, password, code }),
  logout: () => run('POST', '/auth/logout'),

  items: () => json<Item[]>('GET', '/items'),
  add: async (details: Details, picture: Blob) => {
    const form = new FormData()
    form.append('details', JSON.stringify(details))
    form.append('image', picture, 'baju')
    return (await send('POST', '/items', form)).json() as Promise<Item>
  },
  update: (id: number, details: Details) => run('PUT', `/items/${id}`, details),
  setOccasion: (name: Occasion, items: number[]) => run('PUT', '/occasions', { name, items }),
  remove: (id: number) => run('DELETE', `/items/${id}`),
  addSamples: () => run('POST', '/samples'),
  removeSamples: () => run('DELETE', '/samples'),
  tag: async (picture: Blob) => (await send('POST', '/tag', picture, picture.type)).json() as Promise<Partial<Details>>,

  outfits: (from: string, to: string) => json<History>('GET', `/outfits?from=${from}&to=${to}`),
  /** Sets one date. No clothes clears it; keepGone leaves the names of deleted ones. */
  plan: (day: string, items: number[], keepGone: boolean, occasion: Purpose | null) => run('PUT', `/outfits/${day}`, { items, keepGone, occasion }),
  /** Says what a date without an outfit is for; refused (409) when it has one after all. */
  setDay: (day: string, occasion: Purpose | null) => run('PUT', `/days/${day}`, { occasion }),
  setUsual: (days: Purpose[]) => run('PUT', '/week', { days }),

  body: async () => {
    const res = await send('GET', '/body')
    return res.status === 204 ? null : res.blob()
  },
  setBody: async (photo: Blob) => { await send('PUT', '/body', photo, photo.type) },
  removeBody: () => run('DELETE', '/body'),
  tryOn: (items: number[], redo: boolean) => json<{ id: number }>('POST', '/tryon', { items, redo }),
}

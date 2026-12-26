import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const sent = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response()))
const browser = (more = {}) => {
  vi.stubGlobal('navigator', { language: 'id-ID', doNotTrack: null, ...more })
  vi.stubGlobal('location', { hostname: 'wornbook.test', origin: 'https://wornbook.test' })
  vi.stubGlobal('document', { referrer: 'https://example.com/search?q=secret', addEventListener: () => {} })
  vi.stubGlobal('window', { screen: { width: 390, height: 844 } })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('addEventListener', () => {})
  vi.stubGlobal('fetch', sent)
}
const load = async () => { vi.resetModules(); return import('./count') }
const payloads = () => sent.mock.calls.map(c => JSON.parse(c[1].body as string).payload)
beforeEach(() => { sent.mockClear(); browser() })
afterEach(() => vi.unstubAllGlobals())

test('counts to our own address, without cookies or a full referrer', async () => {
  const { startCounting, visit, count } = await load()
  startCounting('an-id')
  visit('/day'); visit('/day'); visit('/wardrobe')
  count('clothes-searched', { found: true })
  expect(payloads().map(p => [p.url, p.name])).toEqual([['/day', 'app-opened'], ['/day', undefined], ['/wardrobe', undefined], ['/wardrobe', 'clothes-searched']])
  expect(payloads()[3]).toEqual({ website: 'an-id', hostname: 'wornbook.test', language: 'id-ID', screen: '390x844', title: '', url: '/wardrobe', referrer: 'https://example.com', name: 'clothes-searched', data: { found: true } })
  for (const [url, init] of sent.mock.calls) expect([url, init.credentials]).toEqual(['/count', 'omit'])
})

test('is silent without Umami and when the browser asks for it', async () => {
  for (const [id, more] of [['', {}], ['an-id', { doNotTrack: '1' }], ['an-id', { globalPrivacyControl: true }]] as const) {
    browser(more)
    const { startCounting, visit } = await load()
    startCounting(id)
    visit('/day')
  }
  expect(sent).not.toHaveBeenCalled()
})

test('an address loses its numbers, dates and questions', async () => {
  const { routeOf, rate, seconds } = await load()
  expect(routeOf('/days/2026-12-26/photo?v=3')).toBe('/days/:day/photo')
  expect(routeOf('/items/42/image')).toBe('/items/:id/image')
  expect([rate(2500, 2500, 4000), rate(3000, 2500, 4000), rate(4001, 2500, 4000)]).toEqual(['good', 'ok', 'poor'])
  expect([seconds(1999), seconds(2000), seconds(15000)]).toEqual(['under 2 s', '2 to 5 s', 'over 15 s'])
})

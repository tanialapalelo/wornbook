import { expect, test } from 'vitest'
import type { Item } from './api'
import { matches } from './search'

const item: Item = { id: 1, name: 'Kemeja garis', type: 'atasan', color: 'biru tua, putih', occasions: ['kantor', 'arisan'], fit: 'muat', sample: true, washing: false, width: 1, height: 1, photo: 0 }

test('finds a piece by anything that is shown about it', () => {
  for (const typed of ['', '  ', 'striped', 'SHIRT stri', 'navy', 'top office', 'arisan', 'white shirt ']) expect(matches(item, 'Top', typed), typed).toBe(true)
  for (const typed of ['skirt', 'striped skirt', 'garis', 'red']) expect(matches(item, 'Top', typed), typed).toBe(false)
})

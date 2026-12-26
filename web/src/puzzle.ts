/** Whether a hash starts with this many zero bits. */
export const enough = (hash: Uint8Array, bits: number) =>
  hash.subarray(0, bits >> 3).every(b => b === 0) && (bits % 8 === 0 || hash[bits >> 3]! >> (8 - bits % 8) === 0)

/**
 * Finds the answer the server asks for before it sends an email. One person
 * hardly notices it; somebody who wants to send thousands does. The hashing
 * happens outside the page's own thread, so typing goes on.
 */
export async function solve(puzzle: string, bits: number): Promise<string> {
  const text = new TextEncoder(), batch = 512
  for (let from = 0; ; from += batch) {
    const hashes = await Promise.all(Array.from({ length: batch }, (_, n) => crypto.subtle.digest('SHA-256', text.encode(`${puzzle}.${from + n}`))))
    const found = hashes.findIndex(h => enough(new Uint8Array(h), bits))
    if (found >= 0) return String(from + found)
  }
}

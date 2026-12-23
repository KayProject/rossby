// A QR code for Stellar addresses: version 4, medium correction, up to 90 capital letters and digits.
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'
const SIZE = 33
const BLOCKS = 2
const DATA_PER_BLOCK = 32
const EC_PER_BLOCK = 18
// Medium correction with mask 0, already protected and masked.
const FORMAT = 0b101010000010010

const EXP: number[] = []
const LOG: number[] = []
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x
  LOG[x] = i
  x = x & 0x80 ? (x << 1) ^ 0x11d : x << 1
}
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0)

function correction(data: number[]): number[] {
  let gen = [1]
  for (let i = 0; i < EC_PER_BLOCK; i++) {
    const next = [...gen, 0]
    gen.forEach((g, j) => (next[j + 1] ^= mul(g, EXP[i])))
    gen = next
  }
  const rest = [...data, ...Array<number>(EC_PER_BLOCK).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i]
    gen.forEach((g, j) => (rest[i + j] ^= mul(g, lead)))
  }
  return rest.slice(data.length)
}

function codewords(text: string): number[] {
  const total = BLOCKS * DATA_PER_BLOCK
  let bits = '0010' + text.length.toString(2).padStart(9, '0')
  for (let i = 0; i < text.length; i += 2) {
    const a = CHARS.indexOf(text[i])
    bits += i + 1 < text.length
      ? (a * 45 + CHARS.indexOf(text[i + 1])).toString(2).padStart(11, '0')
      : a.toString(2).padStart(6, '0')
  }
  bits += '0'.repeat(Math.min(4, total * 8 - bits.length))
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0')
  const data = bits.match(/.{8}/g)!.map((b) => parseInt(b, 2))
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad)
  const blocks = Array.from({ length: BLOCKS }, (_, i) => data.slice(i * DATA_PER_BLOCK, (i + 1) * DATA_PER_BLOCK))
  const checks = blocks.map(correction)
  const weave = (parts: number[][]) => parts[0].flatMap((_, i) => parts.map((p) => p[i]))
  return [...weave(blocks), ...weave(checks)]
}

/** Rows of dark (true) and light cells, or null when the text does not fit. */
export function qr(text: string): boolean[][] | null {
  if (!text || text.length > 90 || [...text].some((c) => !CHARS.includes(c))) return null
  const grid: (boolean | null)[][] = Array.from({ length: SIZE }, () => Array(SIZE).fill(null))
  const finder = (top: number, left: number) => {
    for (let y = -1; y <= 7; y++)
      for (let x = -1; x <= 7; x++) {
        if (grid[top + y]?.[left + x] === undefined) continue
        const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3))
        grid[top + y][left + x] = ring !== 2 && ring !== 4
      }
  }
  finder(0, 0)
  finder(0, SIZE - 7)
  finder(SIZE - 7, 0)
  for (let y = -2; y <= 2; y++)
    for (let x = -2; x <= 2; x++) grid[26 + y][26 + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1
  for (let i = 8; i < SIZE - 8; i++) grid[6][i] = grid[i][6] = i % 2 === 0

  for (let i = 0; i < 15; i++) {
    const dark = ((FORMAT >> i) & 1) === 1
    if (i < 6) grid[i][8] = dark
    else if (i < 8) grid[i + 1][8] = dark
    else grid[SIZE - 15 + i][8] = dark
    if (i < 8) grid[8][SIZE - 1 - i] = dark
    else if (i === 8) grid[8][7] = dark
    else grid[8][14 - i] = dark
  }
  grid[SIZE - 8][8] = true

  const stream = codewords(text).flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((n) => (b >> n) & 1))
  let at = 0
  let up = true
  for (let right = SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right--
    for (let n = 0; n < SIZE; n++) {
      const y = up ? SIZE - 1 - n : n
      for (const x of [right, right - 1]) {
        if (grid[y][x] !== null) continue
        grid[y][x] = (stream[at++] === 1) !== ((x + y) % 2 === 0)
      }
    }
    up = !up
  }
  return grid as boolean[][]
}

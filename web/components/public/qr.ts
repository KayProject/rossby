// QR codes at medium correction. Up to 90 capital letters and digits (Stellar addresses) use version 4;
// anything else is written as UTF-8 bytes in the smallest version from 4 to 16 that fits.
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'
// Blocks, correction bytes per block and total data bytes, from version 4 up.
const LAYOUT = [
  [2, 18, 64], [2, 24, 86], [4, 16, 108], [4, 18, 124], [4, 22, 154], [5, 22, 182], [5, 26, 216],
  [5, 30, 254], [8, 22, 290], [9, 22, 334], [9, 24, 365], [10, 24, 415], [10, 28, 453],
]
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

const EXP: number[] = []
const LOG: number[] = []
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x
  LOG[x] = i
  x = x & 0x80 ? (x << 1) ^ 0x11d : x << 1
}
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0)

function correction(data: number[], size: number): number[] {
  let gen = [1]
  for (let i = 0; i < size; i++) {
    const next = [...gen, 0]
    gen.forEach((g, j) => (next[j + 1] ^= mul(g, EXP[i])))
    gen = next
  }
  const rest = [...data, ...Array<number>(size).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i]
    gen.forEach((g, j) => (rest[i + j] ^= mul(g, lead)))
  }
  return rest.slice(data.length)
}

const bin = (value: number, width: number) => value.toString(2).padStart(width, '0')

function alphanumeric(text: string): string {
  let bits = '0010' + bin(text.length, 9)
  for (let i = 0; i < text.length; i += 2) {
    const a = CHARS.indexOf(text[i])
    bits += i + 1 < text.length ? bin(a * 45 + CHARS.indexOf(text[i + 1]), 11) : bin(a, 6)
  }
  return bits
}

// Pads the message, splits it into blocks (shorter ones first) and interleaves them with their correction bytes.
function codewords(bits: string, version: number): number[] {
  const [count, size, total] = LAYOUT[version - 4]
  bits += '0'.repeat(Math.min(4, total * 8 - bits.length))
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0')
  const data = bits.match(/.{8}/g)!.map((b) => parseInt(b, 2))
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad)
  const start = (i: number) => i * Math.floor(total / count) + Math.max(0, i - (count - (total % count)))
  const blocks = Array.from({ length: count }, (_, i) => data.slice(start(i), start(i + 1)))
  const checks = blocks.map((b) => correction(b, size))
  const weave = (parts: number[][]) => parts[count - 1].flatMap((_, i) => parts.flatMap((p) => p.slice(i, i + 1)))
  return [...weave(blocks), ...weave(checks)]
}

// Appends the error-protecting remainder used by the format and version fields.
function protect(value: number, extra: number, poly: number): number {
  let rest = value << extra
  for (let i = 31 - Math.clz32(rest); i >= extra; i--) if ((rest >> i) & 1) rest ^= poly << (i - extra)
  return (value << extra) | rest
}

function draw(version: number, bytes: number[], mask: number): boolean[][] {
  const size = version * 4 + 17
  const grid: (boolean | null)[][] = Array.from({ length: size }, () => Array(size).fill(null))
  const finder = (top: number, left: number) => {
    for (let y = -1; y <= 7; y++)
      for (let x = -1; x <= 7; x++) {
        if (grid[top + y]?.[left + x] === undefined) continue
        const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3))
        grid[top + y][left + x] = ring !== 2 && ring !== 4
      }
  }
  finder(0, 0)
  finder(0, size - 7)
  finder(size - 7, 0)
  // Alignment marks sit on an even lattice, except where a finder already is.
  const gaps = Math.floor(version / 7) + 1
  const step = Math.ceil((size - 13) / gaps / 2) * 2
  const centres = [6, ...Array.from({ length: gaps }, (_, i) => size - 7 - i * step)]
  for (const cy of centres)
    for (const cx of centres) {
      if (grid[cy][cx] !== null) continue
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) grid[cy + y][cx + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1
    }
  for (let i = 8; i < size - 8; i++) grid[6][i] = grid[i][6] = i % 2 === 0

  const format = protect(mask, 10, 0x537) ^ 0x5412
  for (let i = 0; i < 15; i++) {
    const dark = ((format >> i) & 1) === 1
    if (i < 6) grid[i][8] = dark
    else if (i < 8) grid[i + 1][8] = dark
    else grid[size - 15 + i][8] = dark
    if (i < 8) grid[8][size - 1 - i] = dark
    else if (i === 8) grid[8][7] = dark
    else grid[8][14 - i] = dark
  }
  grid[size - 8][8] = true
  if (version >= 7) {
    const info = protect(version, 12, 0x1f25)
    for (let i = 0; i < 18; i++) {
      const [a, b] = [Math.floor(i / 3), size - 11 + (i % 3)]
      grid[a][b] = grid[b][a] = ((info >> i) & 1) === 1
    }
  }

  const stream = bytes.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((n) => (b >> n) & 1))
  let at = 0
  let up = true
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--
    for (let n = 0; n < size; n++) {
      const y = up ? size - 1 - n : n
      for (const x of [right, right - 1]) {
        if (grid[y][x] !== null) continue
        grid[y][x] = (stream[at++] === 1) !== MASKS[mask](x, y)
      }
    }
    up = !up
  }
  return grid as boolean[][]
}

// Standard penalty score: long runs, solid squares, finder lookalikes and uneven balance. Lower scans better.
function penalty(grid: boolean[][]): number {
  const text = (lines: boolean[][]) => lines.map((l) => l.map(Number).join(''))
  const rows = text(grid)
  let score = 0
  for (const line of [...rows, ...text(grid.map((_, x) => grid.map((row) => row[x])))]) {
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2
    score += 40 * (line.match(/(?=10111010000|00001011101)/g)?.length ?? 0)
  }
  for (let y = 1; y < grid.length; y++)
    for (let x = 1; x < grid.length; x++)
      if (grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3
  const dark = grid.flat().filter(Boolean).length / grid.length ** 2
  return score + 10 * Math.floor(Math.abs(dark - 0.5) * 20)
}

/** Rows of dark (true) and light cells, or null when the text is empty or does not fit. */
export function qr(text: string): boolean[][] | null {
  if (!text) return null
  if (text.length <= 90 && [...text].every((c) => CHARS.includes(c))) return draw(4, codewords(alphanumeric(text), 4), 0)
  const bytes = [...new TextEncoder().encode(text)]
  const lengthBits = (version: number) => (version < 10 ? 8 : 16)
  const version = 4 + LAYOUT.findIndex(([, , total], i) => 4 + lengthBits(i + 4) + bytes.length * 8 <= total * 8)
  if (version < 4) return null
  const words = codewords('0100' + bin(bytes.length, lengthBits(version)) + bytes.map((b) => bin(b, 8)).join(''), version)
  const grids = MASKS.map((_, mask) => draw(version, words, mask))
  const scores = grids.map(penalty)
  return grids[scores.indexOf(Math.min(...scores))]
}

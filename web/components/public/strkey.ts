// Builds the address that carries a customer number: M for an account (G), W for a contract (C).
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const U64_MAX = 2n ** 64n - 1n
const VERSION = { G: 6 << 3, C: 2 << 3, M: 12 << 3, W: 22 << 3 }

function decode(text: string): Uint8Array | null {
  const out: number[] = []
  let bits = 0
  let value = 0
  for (const ch of text) {
    const n = ALPHABET.indexOf(ch)
    if (n < 0) return null
    value = ((value << 5) | n) & 0xfff
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((value >> bits) & 0xff)
    }
  }
  return Uint8Array.from(out)
}

function encode(bytes: Uint8Array): string {
  let out = ''
  let bits = 0
  let value = 0
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += ALPHABET[(value >> bits) & 31]
    }
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out
}

// CRC16-XMODEM, stored low byte first.
function checksum(bytes: Uint8Array): [number, number] {
  let crc = 0
  for (const b of bytes) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return [crc & 0xff, crc >> 8]
}

function payload(address: string, kind: 'G' | 'C'): Uint8Array | null {
  if (address.length !== 56) return null
  const raw = decode(address)
  if (!raw || raw.length !== 35 || raw[0] !== VERSION[kind]) return null
  const [lo, hi] = checksum(raw.subarray(0, 33))
  return raw[33] === lo && raw[34] === hi ? raw.subarray(1, 33) : null
}

export const isAccount = (address: string) => payload(address, 'G') !== null

export function isCustomerNumber(text: string): boolean {
  return /^\d{1,20}$/.test(text) && BigInt(text) <= U64_MAX
}

export function addressWithNumber(sender: string, number: string): string | null {
  if (!isCustomerNumber(number)) return null
  const contract = sender.startsWith('C')
  const key = payload(sender, contract ? 'C' : 'G')
  if (!key) return null
  const raw = new Uint8Array(43)
  raw[0] = contract ? VERSION.W : VERSION.M
  raw.set(key, 1)
  new DataView(raw.buffer).setBigUint64(33, BigInt(number))
  raw.set(checksum(raw.subarray(0, 41)), 41)
  return encode(raw)
}

// Renders the Shogo AI icon as real PNGs (no native image deps).
// Gradient tile + 4-point sparkle, supersampled 4x for clean edges.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const crcTable = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(size, pixels) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filter: none
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const lerp = (a, b, t) => a + (b - a) * t

/** Signed distance to a 4-point star (union of two thin diamonds). */
function starCoverage(x, y, cx, cy, outer, inner) {
  // Rotate point into the star's local frame; the mark is a 4-point sparkle:
  // points on the axes, pinched waist diagonally.
  const dx = Math.abs(x - cx)
  const dy = Math.abs(y - cy)
  // Distance along the axis from centre, scaled so the boundary is a
  // concave star: r = outer * (1 - t)^1.6 curve on each quadrant.
  const ax = dx / outer
  const ay = dy / outer
  const r = Math.pow(ax, 0.62) + Math.pow(ay, 0.62)
  if (r <= 1) return 1
  if (r > 1.08) return 0
  return (1.08 - r) / 0.08
}

function render(size, { padding = 0.2 } = {}) {
  const ss = 4
  const px = Buffer.alloc(size * size * 4)
  const starOuter = (size * (1 - padding * 2)) / 2
  const starInner = starOuter * 0.3

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgR = 0
      let bgG = 0
      let bgB = 0
      let star = 0

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const fx = x + (sx + 0.5) / ss
          const fy = y + (sy + 0.5) / ss
          const t = Math.min(1, Math.max(0, (fx / size) * 0.55 + (fy / size) * 0.75))
          bgR += lerp(139, 67, t)
          bgG += lerp(92, 56, t)
          bgB += lerp(246, 202, t)
          star += starCoverage(fx, fy, size / 2, size / 2, starOuter, starInner)
        }
      }

      const n = ss * ss
      const a = star / n
      const i = (y * size + x) * 4
      px[i] = Math.round(lerp(bgR / n, 255, a))
      px[i + 1] = Math.round(lerp(bgG / n, 255, a))
      px[i + 2] = Math.round(lerp(bgB / n, 255, a))
      px[i + 3] = 255
    }
  }
  return encodePng(size, px)
}

const targets = [
  ['public/icons/icon-192.png', 192, 0.2],
  ['public/icons/icon-512.png', 512, 0.2],
  ['public/icons/icon-maskable-512.png', 512, 0.28],
]

// Android launcher mipmaps (mdpi..xxxhdpi)
const mipmaps = [
  ['android/res/mipmap-mdpi/ic_launcher.png', 48],
  ['android/res/mipmap-hdpi/ic_launcher.png', 72],
  ['android/res/mipmap-xhdpi/ic_launcher.png', 96],
  ['android/res/mipmap-xxhdpi/ic_launcher.png', 144],
  ['android/res/mipmap-xxxhdpi/ic_launcher.png', 192],
]

for (const [path, size, pad] of targets) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, render(size, { padding: pad }))
  console.log('wrote', path, size)
}

for (const [path, size] of mipmaps) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, render(size, { padding: 0.16 }))
  console.log('wrote', path, size)
}

#!/usr/bin/env node
/**
 * 图标资产生成器（零依赖）。
 *
 * 从下方的几何常量出发，用有符号距离场 + 4×4 超采样光栅化，
 * 再用 node:zlib 手写 PNG / ICO / ICNS 容器，产出 resources/icons 下的全部资产。
 * 几何是唯一事实来源：app-icon.svg 也由同一组常量写出。
 *
 * 用法：node scripts/generate-icons.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const OUT_DIR = join(ROOT, 'resources', 'icons')

/* ------------------------------------------------------------------ */
/* 几何：96 单位设计栅格，概念 B「切口 X」                              */
/* ------------------------------------------------------------------ */

const GRID = 96
const STROKE = 12
const TILE = { x: 4, y: 4, w: 88, h: 88, r: 20 }
/** 完整的一笔（左上 → 右下） */
const ARM_FULL = [30, 30, 66, 66]
/** 被切断的一笔（左下 → 提前收笔，终点圆头藏在完整一笔内部） */
const ARM_CUT = [30, 66, 46, 50]
/**
 * 切口外侧的独立小块。批准坐标为 (64,32)→(70,26)；
 * 按该坐标，完整一笔边缘到小块的可见缺口为 10.63 单位，16px 下只有 1.77px，
 * 因此沿反对角线整体外移 1.5，使缺口达到 12.75 单位（16px 下约 2.1px）。
 */
const PIECE_NUDGE = 1.5
const PIECE = [
  64 + PIECE_NUDGE,
  32 - PIECE_NUDGE,
  70 + PIECE_NUDGE,
  26 - PIECE_NUDGE,
]

const COLORS = { tile: '#141517', arm: '#FFFFFF', piece: '#2DD4BF' }

/* ------------------------------------------------------------------ */
/* 托盘标记：同一组 X 笔画（去掉底板）等比缩放到 24 单位栅格           */
/* ------------------------------------------------------------------ */

const TRAY_GRID = 24
/** 标记在 24 栅格中占 19.5 单位 → 16px 下占 13px，四周各留 1.5px */
const TRAY_FILL = 19.5

function segmentsBBox(segments, stroke) {
  const r = stroke / 2
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const [x1, y1, x2, y2] of segments) {
    box.minX = Math.min(box.minX, x1 - r, x2 - r)
    box.minY = Math.min(box.minY, y1 - r, y2 - r)
    box.maxX = Math.max(box.maxX, x1 + r, x2 + r)
    box.maxY = Math.max(box.maxY, y1 + r, y2 + r)
  }
  return box
}

const MARK_SEGMENTS = [ARM_FULL, ARM_CUT, PIECE]
const MARK_BOX = segmentsBBox(MARK_SEGMENTS, STROKE)
const TRAY_SCALE =
  TRAY_FILL / Math.max(MARK_BOX.maxX - MARK_BOX.minX, MARK_BOX.maxY - MARK_BOX.minY)
const TRAY_ORIGIN = [
  TRAY_GRID / 2 - ((MARK_BOX.minX + MARK_BOX.maxX) / 2) * TRAY_SCALE,
  TRAY_GRID / 2 - ((MARK_BOX.minY + MARK_BOX.maxY) / 2) * TRAY_SCALE,
]
const TRAY_STROKE = STROKE * TRAY_SCALE
const toTray = ([x1, y1, x2, y2]) => [
  x1 * TRAY_SCALE + TRAY_ORIGIN[0],
  y1 * TRAY_SCALE + TRAY_ORIGIN[1],
  x2 * TRAY_SCALE + TRAY_ORIGIN[0],
  y2 * TRAY_SCALE + TRAY_ORIGIN[1],
]

/* ------------------------------------------------------------------ */
/* 有符号距离场                                                         */
/* ------------------------------------------------------------------ */

function roundRect({ x, y, w, h, r }) {
  const cx = x + w / 2
  const cy = y + h / 2
  const hx = w / 2 - r
  const hy = h / 2 - r
  return {
    bbox: { minX: x, minY: y, maxX: x + w, maxY: y + h },
    sdf(px, py) {
      const qx = Math.abs(px - cx) - hx
      const qy = Math.abs(py - cy) - hy
      return (
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        r
      )
    },
  }
}

function capsule([x1, y1, x2, y2], width) {
  const r = width / 2
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  return {
    bbox: {
      minX: Math.min(x1, x2) - r,
      minY: Math.min(y1, y2) - r,
      maxX: Math.max(x1, x2) + r,
      maxY: Math.max(y1, y2) + r,
    },
    sdf(px, py) {
      const ux = px - x1
      const uy = py - y1
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (ux * dx + uy * dy) / len2))
      return Math.hypot(ux - dx * t, uy - dy * t) - r
    },
  }
}

/* ------------------------------------------------------------------ */
/* 光栅化：每像素 4×4 超采样，按层自下而上做 alpha 合成                 */
/* ------------------------------------------------------------------ */

const SAMPLES = 4

function rasterize(size, grid, shapes) {
  const mask = new Float32Array(size * size)
  const unit = grid / size
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const shape of shapes) {
    box.minX = Math.min(box.minX, shape.bbox.minX)
    box.minY = Math.min(box.minY, shape.bbox.minY)
    box.maxX = Math.max(box.maxX, shape.bbox.maxX)
    box.maxY = Math.max(box.maxY, shape.bbox.maxY)
  }
  const x0 = Math.max(0, Math.floor(box.minX / unit) - 1)
  const x1 = Math.min(size - 1, Math.ceil(box.maxX / unit))
  const y0 = Math.max(0, Math.floor(box.minY / unit) - 1)
  const y1 = Math.min(size - 1, Math.ceil(box.maxY / unit))
  const step = 1 / SAMPLES
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let hits = 0
      for (let sy = 0; sy < SAMPLES; sy++) {
        const py = (y + (sy + 0.5) * step) * unit
        for (let sx = 0; sx < SAMPLES; sx++) {
          const px = (x + (sx + 0.5) * step) * unit
          let d = Infinity
          for (const shape of shapes) {
            const v = shape.sdf(px, py)
            if (v < d) d = v
          }
          if (d <= 0) hits++
        }
      }
      if (hits > 0) mask[y * size + x] = hits / (SAMPLES * SAMPLES)
    }
  }
  return mask
}

const hexToRgb = (hex) => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
]

/** 返回 RGBA（8bit，非预乘）像素缓冲；全透明像素保持 (0,0,0,0) */
function renderIcon(size, grid, layers) {
  const acc = new Float32Array(size * size * 4) // 预乘 RGBA
  for (const layer of layers) {
    const mask = rasterize(size, grid, layer.shapes)
    const [r, g, b] = hexToRgb(layer.color)
    for (let i = 0; i < mask.length; i++) {
      const a = mask[i]
      if (a === 0) continue
      const o = i * 4
      const k = 1 - a
      acc[o] = r * a + acc[o] * k
      acc[o + 1] = g * a + acc[o + 1] * k
      acc[o + 2] = b * a + acc[o + 2] * k
      acc[o + 3] = a + acc[o + 3] * k
    }
  }
  const out = Buffer.alloc(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const o = i * 4
    const a = acc[o + 3]
    if (a <= 0) continue
    out[o] = Math.round((acc[o] / a) * 255)
    out[o + 1] = Math.round((acc[o + 1] / a) * 255)
    out[o + 2] = Math.round((acc[o + 2] / a) * 255)
    out[o + 3] = Math.round(a * 255)
  }
  return out
}

/* ------------------------------------------------------------------ */
/* PNG 编码（RGBA / 8bit / 无隔行，扫描线过滤器固定为 0）               */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // 位深
  ihdr[9] = 6 // 颜色类型：RGBA
  ihdr[10] = 0 // 压缩
  ihdr[11] = 0 // 过滤
  ihdr[12] = 0 // 隔行
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/* ------------------------------------------------------------------ */
/* ICO / ICNS 容器                                                     */
/* ------------------------------------------------------------------ */

/** entries: [{ size, png }]，全部使用 PNG 负载（Windows Vista+ 与 Chromium 均支持） */
function encodeIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // 保留
  header.writeUInt16LE(1, 2) // 类型：图标
  header.writeUInt16LE(entries.length, 4)
  const dir = Buffer.alloc(16 * entries.length)
  let offset = header.length + dir.length
  entries.forEach(({ size, png }, i) => {
    const o = i * 16
    dir[o] = size >= 256 ? 0 : size // 0 表示 256
    dir[o + 1] = size >= 256 ? 0 : size
    dir[o + 2] = 0 // 调色板数
    dir[o + 3] = 0 // 保留
    dir.writeUInt16LE(1, o + 4) // 平面数
    dir.writeUInt16LE(32, o + 6) // 位深
    dir.writeUInt32LE(png.length, o + 8)
    dir.writeUInt32LE(offset, o + 12)
    offset += png.length
  })
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)])
}

/** entries: [{ type, png }]，type 为 4 字符 OSType */
function encodeIcns(entries) {
  const chunks = entries.map(({ type, png }) => {
    const head = Buffer.alloc(8)
    head.write(type, 0, 4, 'ascii')
    head.writeUInt32BE(8 + png.length, 4)
    return Buffer.concat([head, png])
  })
  const body = Buffer.concat(chunks)
  const header = Buffer.alloc(8)
  header.write('icns', 0, 4, 'ascii')
  header.writeUInt32BE(8 + body.length, 4)
  return Buffer.concat([header, body])
}

/* ------------------------------------------------------------------ */
/* 源文件 SVG                                                           */
/* ------------------------------------------------------------------ */

function buildSvg() {
  const line = ([x1, y1, x2, y2], color) =>
    `  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${STROKE}" stroke-linecap="round" />`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${GRID}" height="${GRID}" viewBox="0 0 ${GRID} ${GRID}" fill="none">`,
    `  <rect x="${TILE.x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="${TILE.r}" fill="${COLORS.tile}" />`,
    line(ARM_FULL, COLORS.arm),
    line(ARM_CUT, COLORS.arm),
    line(PIECE, COLORS.piece),
    '</svg>',
    '',
  ].join('\n')
}

/* ------------------------------------------------------------------ */
/* 主流程                                                               */
/* ------------------------------------------------------------------ */

const appLayers = [
  { color: COLORS.tile, shapes: [roundRect(TILE)] },
  { color: COLORS.arm, shapes: [capsule(ARM_FULL, STROKE), capsule(ARM_CUT, STROKE)] },
  { color: COLORS.piece, shapes: [capsule(PIECE, STROKE)] },
]

const trayArms = [
  capsule(toTray(ARM_FULL), TRAY_STROKE),
  capsule(toTray(ARM_CUT), TRAY_STROKE),
]
const trayPiece = [capsule(toTray(PIECE), TRAY_STROKE)]
/**
 * macOS 托盘 template：纯黑字形 + 全透明底，由系统着色。
 */
const trayMonoLayers = [{ color: '#000000', shapes: [...trayArms, ...trayPiece] }]
/**
 * Windows 托盘：黑色线条 + 青绿小块。
 * 原白色线条在浅色任务栏下不可见，改为黑色；小块保留品牌色 #2DD4BF。
 */
const trayColorLayers = [
  { color: '#000000', shapes: trayArms },
  { color: COLORS.piece, shapes: trayPiece },
]

const appPng = (size) => encodePng(size, size, renderIcon(size, GRID, appLayers))
const trayPng = (size, layers) => encodePng(size, size, renderIcon(size, TRAY_GRID, layers))

const APP_SIZES = [16, 32, 48, 64, 128, 256, 512, 1024]
const ICO_SIZES = [16, 32, 48, 256]
/**
 * macOS 图标条目。16/32 使用 PNG 负载的现代 OSType（icp4 / icp5）；
 * ic04 / ic05 是旧式 ARGB 位图类型，放 PNG 负载无法被 IconServices 解码。
 */
const ICNS_ENTRIES = [
  ['icp4', 16],
  ['icp5', 32],
  ['ic11', 64],
  ['ic07', 128],
  ['ic12', 128],
  ['ic08', 256],
  ['ic13', 256],
  ['ic09', 512],
  ['ic14', 512],
  ['ic10', 1024],
]
const TRAY_ICO_SIZES = [16, 32, 48, 256]

const started = Date.now()
mkdirSync(OUT_DIR, { recursive: true })

const appCache = new Map(APP_SIZES.map((size) => [size, appPng(size)]))
const outputs = [
  ['app-icon.svg', Buffer.from(buildSvg(), 'utf8')],
  ...APP_SIZES.map((size) => [`app-${size}.png`, appCache.get(size)]),
  [
    'icon.ico',
    encodeIco(ICO_SIZES.map((size) => ({ size, png: appCache.get(size) }))),
  ],
  [
    'icon.icns',
    encodeIcns(ICNS_ENTRIES.map(([type, size]) => ({ type, png: appCache.get(size) }))),
  ],
  ['trayTemplate.png', trayPng(16, trayMonoLayers)],
  ['trayTemplate@2x.png', trayPng(32, trayMonoLayers)],
  [
    'tray.ico',
    encodeIco(
      TRAY_ICO_SIZES.map((size) => ({ size, png: trayPng(size, trayColorLayers) })),
    ),
  ],
]

for (const [name, data] of outputs) {
  writeFileSync(join(OUT_DIR, name), data)
  console.log(`${name.padEnd(22)} ${String(data.length).padStart(8)} bytes`)
}
console.log(`done in ${Date.now() - started}ms`)

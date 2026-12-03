export type RgbaTuple = [number, number, number, number]

export function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)))
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g).toString(16).padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`
}

export function rgbaToHex(r: number, g: number, b: number, a = 255): string {
  const base = rgbToHex(r, g, b)
  if (a >= 255) return base
  return `${base}${clampByte(a).toString(16).padStart(2, '0')}`
}

/** Parses #rrggbb, #rrggbbaa, or rgb(r, g, b) / rgba(r, g, b, a) strings into [r, g, b, a]. */
export function parseColor(input: string): RgbaTuple {
  const s = input.trim()
  if (s.startsWith('#')) {
    const hex = s.slice(1)
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        255,
      ]
    }
    if (hex.length === 8) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        parseInt(hex.slice(6, 8), 16),
      ]
    }
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
        255,
      ]
    }
  }

  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s)
  if (rgbMatch) {
    const r = clampByte(Number(rgbMatch[1]))
    const g = clampByte(Number(rgbMatch[2]))
    const b = clampByte(Number(rgbMatch[3]))
    const rawA = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1
    const a = rawA <= 1 ? clampByte(rawA * 255) : clampByte(rawA)
    return [r, g, b, a]
  }

  throw new Error(`Unsupported color string: "${input}"`)
}

export function normalizeHex(input: string): string {
  const [r, g, b, a] = parseColor(input)
  return rgbaToHex(r, g, b, a)
}

export function manhattanRgb(a: [number, number, number], b: [number, number, number]): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
}

export function manhattanRgba(a: RgbaTuple, b: RgbaTuple): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3])
}

/** Matches existing rig brighten behavior: blends RGB toward white by factor t. */
export function brightenColor(hex: string, t: number): string {
  const [r, g, b] = parseColor(hex)
  const mix = (v: number) => Math.round(v + (255 - v) * t)
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}

/** Matches existing rig dim behavior for non-highlighted parts. */
export function dimColor(color: string): string {
  return color.startsWith('#') && color.length === 7 ? `${color}55` : color
}

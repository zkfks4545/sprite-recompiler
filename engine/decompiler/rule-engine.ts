import type { ClassificationRule, PixelMatcher, Vec2 } from '../core/types.ts'

function pointInPolygon(x: number, y: number, points: Vec2[]): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

export function matchesPixel(matcher: PixelMatcher, x: number, y: number): boolean {
  switch (matcher.type) {
    case 'all':
      return true
    case 'rect': {
      if (matcher.xMin !== undefined && x < matcher.xMin) return false
      if (matcher.xMax !== undefined && x > matcher.xMax) return false
      if (matcher.yMin !== undefined && y < matcher.yMin) return false
      if (matcher.yMax !== undefined && y > matcher.yMax) return false
      return true
    }
    case 'linearSplit': {
      if (matcher.yMin !== undefined && y < matcher.yMin) return false
      if (matcher.yMax !== undefined && y > matcher.yMax) return false
      const boundaryX = matcher.xAtY0 + (y - matcher.yRef) * matcher.slopePerY
      return matcher.side === 'lte' ? x <= boundaryX : x > boundaryX
    }
    case 'rowBounds': {
      const idx = y - matcher.yStart
      if (idx < 0) return false
      const len = Math.max(matcher.leftEdges?.length ?? 0, matcher.rightEdges?.length ?? 0)
      if (idx >= len) return false
      const left = matcher.leftEdges?.[idx]
      const right = matcher.rightEdges?.[idx]
      if (left !== undefined && x < left) return false
      if (right !== undefined && x > right) return false
      return true
    }
    case 'polygon':
      return pointInPolygon(x + 0.5, y + 0.5, matcher.points)
    case 'ellipse': {
      const dx = (x - matcher.cx) / matcher.rx
      const dy = (y - matcher.cy) / matcher.ry
      return dx * dx + dy * dy <= 1
    }
    case 'points':
      return matcher.points.some(([px, py]) => px === x && py === y)
  }
}

export function createRuleClassifier(
  rules: ClassificationRule[],
  defaultPart: string,
): (x: number, y: number) => string {
  return (x: number, y: number): string => {
    for (const rule of rules) {
      if (!matchesPixel(rule.match, x, y)) continue
      if (rule.exclude && rule.exclude.some((ex) => matchesPixel(ex, x, y))) continue
      return rule.part
    }
    return defaultPart
  }
}

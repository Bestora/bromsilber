/** Finds the corner fiducials: dark blobs → quadrilaterals → edges refined to sub-pixel accuracy → code read through a homography. */
import { type Gray, grayAt } from './capture.ts'
import { homography, type Point, project } from './geometry.ts'
import { matchCode, MARKER_MODULES } from './markers.ts'

export interface FoundMarker {
  page: number
  corner: number
  /** Image positions of the marker's printed top left, top right, bottom right and bottom left. */
  points: Point[]
  errors: number
  /** Width of the black-to-white transition at the outline, pixels: the sharpness of the picture. */
  edgeWidth: number
}

/** Integer box reduction, so that thresholding does not depend on the camera resolution. */
function reduce(gray: Gray, factor: number): Gray {
  if (factor === 1) return gray
  const width = Math.floor(gray.width / factor), height = Math.floor(gray.height / factor)
  const data = new Float32Array(width * height)
  for (let y = 0; y < height * factor; y++) {
    for (let x = 0; x < width * factor; x++) data[Math.floor(y / factor) * width + Math.floor(x / factor)] += gray.data[y * gray.width + x]
  }
  for (let i = 0; i < data.length; i++) data[i] /= factor * factor
  return { width, height, data }
}

/** 1 where a pixel is darker than `ratio` times the mean of its neighbourhood, which tolerates uneven light. */
function darkMask(gray: Gray, radius: number, ratio: number): Uint8Array {
  const { width: w, height: h, data } = gray
  const sum = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += data[y * w + x]
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row
    }
  }
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(h, y + radius + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(w, x + radius + 1)
      const total = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]
      mask[y * w + x] = data[y * w + x] * (x1 - x0) * (y1 - y0) < ratio * total ? 1 : 0
    }
  }
  return mask
}

/** Outline pixels of every connected dark region of plausible size. */
function outlines(mask: Uint8Array, width: number, height: number): Point[][] {
  const seen = new Uint8Array(mask.length)
  const stack = new Int32Array(mask.length)
  const limit = 0.4 * Math.max(width, height)
  const out: Point[][] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let top = 0
    stack[top++] = start
    seen[start] = 1
    const edge: Point[] = []
    let minX = width, maxX = 0, minY = height, maxY = 0
    while (top) {
      const i = stack[--top]
      const x = i % width, y = (i - x) / width
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
      let inside = true
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) {
        if (j < 0 || !mask[j]) { inside = false; continue }
        if (!seen[j]) { seen[j] = 1; stack[top++] = j }
      }
      if (!inside) edge.push({ x: x + 0.5, y: y + 0.5 })
    }
    const w = maxX - minX, h = maxY - minY
    if (w >= 10 && h >= 10 && w <= limit && h <= limit) out.push(edge)
  }
  return out
}

const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (list: Point[]) => {
    const h: Point[] = []
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop()
      h.push(p)
    }
    h.pop()
    return h
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

const area = (p: Point[]) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * a.y, 0) / 2

/** The four corners of a hull that is a quadrilateral, clockwise on screen; null for other shapes. */
function quadrilateral(hull: Point[]): Point[] | null {
  const far = (score: (p: Point) => number) => hull.reduce((best, p) => (score(p) > score(best) ? p : best))
  const cx = hull.reduce((s, p) => s + p.x, 0) / hull.length, cy = hull.reduce((s, p) => s + p.y, 0) / hull.length
  const a = far(p => Math.hypot(p.x - cx, p.y - cy))
  const c = far(p => Math.hypot(p.x - a.x, p.y - a.y))
  const b = far(p => cross(a, c, p))
  const d = far(p => -cross(a, c, p))
  let quad = [a, b, c, d]
  if (area(quad) < 0) quad = quad.reverse()
  const ratio = Math.abs(area(quad)) / Math.abs(area(hull))
  return ratio > 0.85 && area(quad) > 80 ? quad : null
}

/** Total least squares line through points: a point on it and its direction. */
function fitLine(points: Point[]): { p: Point; d: Point } {
  const p = { x: points.reduce((s, q) => s + q.x, 0) / points.length, y: points.reduce((s, q) => s + q.y, 0) / points.length }
  let xx = 0, xy = 0, yy = 0
  for (const q of points) { xx += (q.x - p.x) ** 2; xy += (q.x - p.x) * (q.y - p.y); yy += (q.y - p.y) ** 2 }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy)
  return { p, d: { x: Math.cos(angle), y: Math.sin(angle) } }
}

/** Moves the sides of a rough quadrilateral onto the steepest dark-to-light transitions and intersects them again. */
function refine(gray: Gray, quad: Point[]): { points: Point[]; edgeWidth: number } | null {
  const lines: { p: Point; d: Point }[] = []
  const widths: number[] = []
  for (let side = 0; side < 4; side++) {
    const a = quad[side], b = quad[(side + 1) % 4]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    const out = { x: (b.y - a.y) / length, y: -(b.x - a.x) / length }
    const reach = Math.max(3, (0.7 * length) / MARKER_MODULES)
    const found: Point[] = []
    for (let k = 0; k < 24; k++) {
      const t = 0.1 + (0.8 * k) / 23
      const base = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
      const profile: number[] = []
      for (let s = -reach; s <= reach; s += 0.5) profile.push(grayAt(gray, base.x + s * out.x, base.y + s * out.y))
      let best = 1
      for (let i = 2; i < profile.length - 2; i++) if (profile[i + 1] - profile[i - 1] > profile[best + 1] - profile[best - 1]) best = i
      const g = (i: number) => (profile[i + 1] ?? profile[i]) - (profile[i - 1] ?? profile[i])
      if (g(best) <= 0) continue
      const curve = g(best - 1) - 2 * g(best) + g(best + 1)
      const shift = curve < 0 ? (0.5 * (g(best - 1) - g(best + 1))) / curve : 0
      const s = -reach + (best + shift) * 0.5
      found.push({ x: base.x + s * out.x, y: base.y + s * out.y })
      // g spans one pixel, so contrast / g is the width of the ramp in pixels.
      widths.push((Math.max(...profile) - Math.min(...profile)) / g(best))
    }
    if (found.length < 8) return null
    // Drop the worst points (dust, a touching patch) and fit again.
    const first = fitLine(found)
    const off = (q: Point) => Math.abs((q.x - first.p.x) * first.d.y - (q.y - first.p.y) * first.d.x)
    lines.push(fitLine([...found].sort((p, q) => off(p) - off(q)).slice(0, Math.ceil(found.length * 0.75))))
  }
  const points = quad.map((_, i) => {
    const l = lines[(i + 3) % 4], m = lines[i]
    const den = l.d.x * m.d.y - l.d.y * m.d.x
    const t = ((m.p.x - l.p.x) * m.d.y - (m.p.y - l.p.y) * m.d.x) / den
    return { x: l.p.x + t * l.d.x, y: l.p.y + t * l.d.y }
  })
  if (points.some((p, i) => !Number.isFinite(p.x + p.y) || Math.hypot(p.x - quad[i].x, p.y - quad[i].y) > 8 + 0.1 * Math.sqrt(area(quad)))) return null
  widths.sort((a, b) => a - b)
  return { points, edgeWidth: widths[widths.length >> 1] }
}

const SQUARE = [{ x: 0, y: 0 }, { x: MARKER_MODULES, y: 0 }, { x: MARKER_MODULES, y: MARKER_MODULES }, { x: 0, y: MARKER_MODULES }]

function decode(gray: Gray, quad: Point[], edgeWidth: number): FoundMarker | null {
  const h = homography(SQUARE, quad)
  const at = (x: number, y: number) => {
    const p = project(h, x, y)
    return grayAt(gray, p.x, p.y)
  }
  const module = (c: number, r: number) => {
    let s = 0
    for (const dy of [0.3, 0.5, 0.7]) for (const dx of [0.3, 0.5, 0.7]) s += at(c + dx, r + dy)
    return s / 9
  }
  const ring: number[] = [], quiet: number[] = []
  for (let i = 0; i < MARKER_MODULES; i++) {
    ring.push(module(i, 0), module(i, MARKER_MODULES - 1), module(0, i), module(MARKER_MODULES - 1, i))
    quiet.push(at(i + 0.5, -0.5), at(i + 0.5, MARKER_MODULES + 0.5), at(-0.5, i + 0.5), at(MARKER_MODULES + 0.5, i + 0.5))
  }
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
  const dark = median(ring), light = median(quiet)
  if (light - dark < 0.15 * light) return null
  const threshold = (dark + light) / 2
  if (ring.filter(v => v > threshold).length > 3) return null
  let code = 0
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (module(c + 1, r + 1) < threshold) code |= 1 << (r * 4 + c)
  const match = matchCode(code)
  if (!match) return null
  return { page: match.page, corner: match.corner, errors: match.errors, edgeWidth, points: quad.map((_, i) => quad[(i - match.turns + 4) % 4]) }
}

/** All markers of the picture, at most one per page and corner. */
export function findMarkers(gray: Gray): FoundMarker[] {
  const found = new Map<string, FoundMarker>()
  const long = Math.max(gray.width, gray.height)
  const factor = Math.max(1, Math.round(long / 1800))
  const small = reduce(gray, factor)
  // Several neighbourhoods and ratios: large or small markers in the frame, strong or weak contrast.
  for (const [divisor, ratio] of [[40, 0.75], [14, 0.75], [40, 0.6], [14, 0.55], [80, 0.85]]) {
    const radius = Math.max(6, Math.round(long / factor / divisor))
    for (const edge of outlines(darkMask(small, radius, ratio), small.width, small.height)) {
      const rough = quadrilateral(convexHull(edge))
      if (!rough) continue
      const fine = refine(gray, rough.map(p => ({ x: p.x * factor, y: p.y * factor })))
      const marker = fine && decode(gray, fine.points, fine.edgeWidth)
      if (!marker) continue
      const key = `${marker.page}/${marker.corner}`
      const old = found.get(key)
      if (!old || marker.errors < old.errors) found.set(key, marker)
    }
    const pages = [...found.values()].map(m => m.page)
    if (pages.some(p => pages.filter(q => q === p).length === 4)) break
  }
  return [...found.values()]
}

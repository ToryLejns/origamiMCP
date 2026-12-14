/** Small 2D geometry toolkit used across the server. */

export type Vec = [number, number];

export const EPS = 1e-9;
/** Angular tolerance (radians) used by the flat-foldability checks. */
export const ANGLE_EPS = 1e-6;

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s];
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Vec, b: Vec): number => a[0] * b[1] - a[1] * b[0];
export const len = (a: Vec): number => Math.hypot(a[0], a[1]);
export const dist = (a: Vec, b: Vec): number => len(sub(a, b));
export const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const normalize = (a: Vec): Vec => {
  const l = len(a);
  return l < EPS ? [0, 0] : [a[0] / l, a[1] / l];
};

/** Angle of a vector in [0, 2π). */
export function angleOf(v: Vec): number {
  const a = Math.atan2(v[1], v[0]);
  return a < 0 ? a + 2 * Math.PI : a;
}

/**
 * Intersection of segments ab and cd.
 * Returns the parameters (t on ab, u on cd) when they cross at a single point, otherwise null.
 */
export function segmentIntersection(a: Vec, b: Vec, c: Vec, d: Vec, eps = EPS): { t: number; u: number; p: Vec } | null {
  const r = sub(b, a);
  const s = sub(d, c);
  const denom = cross(r, s);
  if (Math.abs(denom) < eps * len(r) * len(s)) return null; // parallel
  const qp = sub(c, a);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  const tl = eps / Math.max(len(r), eps);
  const ul = eps / Math.max(len(s), eps);
  if (t < -tl || t > 1 + tl || u < -ul || u > 1 + ul) return null;
  return { t, u, p: add(a, scale(r, t)) };
}

/** Parameter of the projection of p onto segment ab, and the distance from p to the infinite line. */
export function projectToLine(p: Vec, a: Vec, b: Vec): { t: number; d: number } {
  const r = sub(b, a);
  const l2 = dot(r, r);
  if (l2 < EPS * EPS) return { t: 0, d: dist(p, a) };
  const t = dot(sub(p, a), r) / l2;
  const d = Math.abs(cross(r, sub(p, a))) / Math.sqrt(l2);
  return { t, d };
}

/** Reflect point p across the line through a and b. */
export function reflect(p: Vec, a: Vec, b: Vec): Vec {
  const r = normalize(sub(b, a));
  const ap = sub(p, a);
  const proj = scale(r, dot(ap, r));
  const perp = sub(ap, proj);
  return add(a, sub(proj, perp));
}

/** 2D affine transform [a, b, c, d, e, f] meaning x' = a x + c y + e, y' = b x + d y + f (SVG matrix order). */
export type Affine = [number, number, number, number, number, number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function applyAffine(m: Affine, p: Vec): Vec {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
}

/** Compose: result(p) = m1(m2(p)). */
export function compose(m1: Affine, m2: Affine): Affine {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/** Affine transform reflecting across the line through a and b. */
export function reflectionAffine(a: Vec, b: Vec): Affine {
  const [ux, uy] = normalize(sub(b, a));
  const m00 = ux * ux - uy * uy;
  const m01 = 2 * ux * uy;
  const lin: Affine = [m00, m01, m01, -m00, 0, 0];
  const moved = applyAffine(lin, a);
  return [m00, m01, m01, -m00, a[0] - moved[0], a[1] - moved[1]];
}

export function polygonArea(pts: Vec[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += cross(pts[i], pts[(i + 1) % pts.length]);
  return s / 2;
}

export function pointInPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const deg = (rad: number): number => (rad * 180) / Math.PI;
export const round = (x: number, digits = 4): number => Math.round(x * 10 ** digits) / 10 ** digits;

/**
 * Circle/river packing for the tree method (TreeMaker-style).
 *
 * Each leaf of the tree gets a point on the square. Two leaves i, j must be at least m · d(i, j) apart on the
 * paper, where d is their distance along the tree and m is the scale (how big the finished model is).
 * We maximize m, then add "stubs" (tiny extra flaps) until the square is divided into triangles whose sides
 * are all tight ("active"), which can each be folded with a rabbit-ear molecule.
 */
import { cross, dist, sub, Vec, pointInPolygon, EPS, segmentIntersection, add, scale, normalize, dot } from "./geometry.js";
import { gaussNewton, nelderMeadMax, rng } from "./linalg.js";
import { Tree } from "./tree.js";
import { computeFaces } from "./pattern.js";

export interface Packing {
  tree: Tree;
  /** Paper position for each tree node that is a leaf (indexed by node id). */
  pos: Map<number, Vec>;
  m: number;
  /** Groups of edges whose total length is fixed (an original edge split by a stub). */
  sums: { edges: number[]; total: number }[];
  /** Edges whose length the optimizer may change. */
  adjustable: Set<number>;
  /** Flaps that were made longer than asked so they lock into place. */
  extended: { node: number; from: number; to: number }[];
  /** Left-right mirror image of each tree node (only set for symmetric designs). */
  mirror?: Map<number, number>;
}

/** Mirror map of tree nodes induced by pairs of mirrored leaves. */
export function nodeMirror(tree: Tree, pairs: [number, number][]): Map<number, number> {
  const m = new Map<number, number>();
  for (const [a, b] of pairs) {
    const p = tree.path(a, b);
    for (let i = 0; i < p.length; i++) {
      const j = p.length - 1 - i;
      if (!m.has(p[i])) m.set(p[i], p[j]);
    }
  }
  tree.nodes.forEach((_, i) => {
    if (!m.has(i)) m.set(i, i);
  });
  return m;
}

function mirrorOf(pk: Packing, n: number): number {
  return pk.mirror?.get(n) ?? n;
}

function edgeBetween(tree: Tree, a: number, b: number): number | undefined {
  return tree.neighbors(a).find((x) => x.to === b)?.edge;
}

export interface PackingDiagnostics {
  activePairs: [number, number][];
  hull: number[];
  faces: number[][];
  badFaces: number[][];
}

const ACTIVE_TOL = 1e-7;

/** Distances between all pairs of leaves (in leaf order). */
export function leafDistances(tree: Tree, leaves: number[]): number[][] {
  return leaves.map((a) => {
    const d = tree.distancesFrom(a);
    return leaves.map((b) => d[b]);
  });
}

function clamp01(p: Vec): Vec {
  return [Math.min(1, Math.max(0, p[0])), Math.min(1, Math.max(0, p[1]))];
}

/** Step 1: spread the leaves over the square to maximize the scale m. */
export function inflate(D: number[][], seed: number, sweeps = 4000, symmetry?: number[]): { p: Vec[]; m: number } {
  const n = D.length;
  const rand = rng(seed);
  let p: Vec[] = D.map(() => [0.05 + 0.9 * rand(), 0.05 + 0.9 * rand()]);
  const maxD = Math.max(...D.flat());
  let m = 0.05 / maxD;
  let gamma = 0.03;
  let best: { p: Vec[]; m: number } | null = null;
  const mirror = (q: Vec): Vec => [1 - q[0], q[1]];
  for (let it = 0; it < sweeps; it++) {
    let viol = 0;
    for (let inner = 0; inner < 4; inner++) {
      viol = 0;
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const need = m * D[i][j];
          let d = sub(p[j], p[i]);
          let len = Math.hypot(d[0], d[1]);
          if (len < 1e-12) {
            d = [rand() - 0.5, rand() - 0.5];
            len = Math.hypot(d[0], d[1]);
          }
          if (len < need) {
            viol = Math.max(viol, (need - len) / need);
            const c = (need - len) / 2 / len;
            p[i] = clamp01([p[i][0] - d[0] * c, p[i][1] - d[1] * c]);
            p[j] = clamp01([p[j][0] + d[0] * c, p[j][1] + d[1] * c]);
          }
        }
      if (symmetry) {
        // symmetry[i] = index of mirror partner (or i itself for leaves on the axis).
        p = p.map((q, i) => {
          const s = symmetry[i];
          if (s === i) return [0.5, q[1]];
          const mq = mirror(p[s]);
          return [(q[0] + mq[0]) / 2, (q[1] + mq[1]) / 2];
        });
      }
    }
    if (viol < 1e-9) {
      let mm = Infinity;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) mm = Math.min(mm, dist(p[i], p[j]) / D[i][j]);
      if (!best || mm > best.m) best = { p: p.map((q) => [...q] as Vec), m: mm };
      m *= 1 + gamma;
    } else {
      m *= 1 - gamma * 0.25;
    }
    gamma = Math.max(1e-6, gamma * 0.9985);
  }
  return best ?? { p, m: 0 };
}

export function convexHull(points: Vec[]): number[] {
  // Monotone chain, keeping collinear points on the hull.
  const idx = points
    .map((_, i) => i)
    .sort((a, b) => (Math.abs(points[a][0] - points[b][0]) > 1e-9 ? points[a][0] - points[b][0] : points[a][1] - points[b][1]));
  const turn = (o: number, a: number, b: number) => cross(sub(points[a], points[o]), sub(points[b], points[o]));
  const tol = 1e-9;
  const build = (order: number[]) => {
    const h: number[] = [];
    for (const i of order) {
      while (h.length >= 2 && turn(h[h.length - 2], h[h.length - 1], i) < -tol) h.pop();
      h.push(i);
    }
    return h;
  };
  const lower = build(idx);
  const upper = build([...idx].reverse());
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  return [...new Set(hull)];
}

function pathEdges(tree: Tree, a: number, b: number): number[] {
  const p = tree.path(a, b);
  const out: number[] = [];
  for (let i = 1; i < p.length; i++) out.push(tree.neighbors(p[i - 1]).find((x) => x.to === p[i])!.edge);
  return out;
}

export function leafOrder(pk: Packing): number[] {
  return pk.tree.leaves();
}

/** Tree distance between two leaves. */
function treeDist(tree: Tree, a: number, b: number): number {
  return pathEdges(tree, a, b).reduce((s, e) => s + tree.edges[e].length, 0);
}

export function slack(pk: Packing, a: number, b: number): number {
  return dist(pk.pos.get(a)!, pk.pos.get(b)!) - pk.m * treeDist(pk.tree, a, b);
}

/** Pairs of leaves that are tight, without crossings. */
export function activePairs(pk: Packing, tol = 1e-5): [number, number][] {
  const leaves = leafOrder(pk);
  const cands: { a: number; b: number; s: number }[] = [];
  for (let i = 0; i < leaves.length; i++)
    for (let j = i + 1; j < leaves.length; j++) {
      const s = slack(pk, leaves[i], leaves[j]);
      if (s < tol) cands.push({ a: leaves[i], b: leaves[j], s });
    }
  cands.sort((x, y) => x.s - y.s);
  const kept: [number, number][] = [];
  for (const c of cands) {
    const [pa, pb] = [pk.pos.get(c.a)!, pk.pos.get(c.b)!];
    const crosses = kept.some(([x, y]) => {
      if (x === c.a || x === c.b || y === c.a || y === c.b) return false;
      const hit = segmentIntersection(pa, pb, pk.pos.get(x)!, pk.pos.get(y)!, 1e-12);
      return hit !== null && hit.t > 1e-9 && hit.t < 1 - 1e-9 && hit.u > 1e-9 && hit.u < 1 - 1e-9;
    });
    // Skip pairs passing straight through another leaf.
    const through = leaves.some((l) => {
      if (l === c.a || l === c.b) return false;
      const q = pk.pos.get(l)!;
      const ab = sub(pb, pa);
      const t = dot(sub(q, pa), ab) / dot(ab, ab);
      return t > 1e-9 && t < 1 - 1e-9 && Math.abs(cross(ab, sub(q, pa))) / Math.hypot(...ab) < 1e-9;
    });
    if (!crosses && !through) kept.push([c.a, c.b]);
  }
  return kept;
}

/** Leaves that touch the paper edge, and which coordinate is pinned. */
function boundaryPins(pk: Packing, tol: number): { node: number; axis: 0 | 1; value: 0 | 1 }[] {
  const pins: { node: number; axis: 0 | 1; value: 0 | 1 }[] = [];
  for (const [node, p] of pk.pos)
    for (const axis of [0, 1] as const)
      for (const value of [0, 1] as const) if (Math.abs(p[axis] - value) < tol) pins.push({ node, axis, value });
  return pins;
}

/** Make the chosen active pairs exactly tight (and pinned leaves exactly on the edge). */
export function polish(pk: Packing, pairs: [number, number][], pinTol = 1e-6): number {
  const leaves = [...pk.pos.keys()];
  const leafIndex = new Map(leaves.map((l, i) => [l, i]));
  const adj = [...pk.adjustable];
  const adjIndex = new Map(adj.map((e, i) => [e, i]));
  const pins = boundaryPins(pk, pinTol);
  const pairPaths = pairs.map(([a, b]) => pathEdges(pk.tree, a, b));
  // Symmetry constraints
  const symLeaves: { a: number; b: number }[] = [];
  const symEdges: [number, number][] = [];
  if (pk.mirror) {
    for (const l of leaves) {
      const ml = mirrorOf(pk, l);
      if (ml === l || (pk.pos.has(ml) && l < ml)) symLeaves.push({ a: l, b: ml });
    }
    for (const e of adj) {
      const { a, b } = pk.tree.edges[e];
      const me = edgeBetween(pk.tree, mirrorOf(pk, a), mirrorOf(pk, b));
      if (me !== undefined && me > e && adjIndex.has(me)) symEdges.push([e, me]);
    }
  }
  const nv = leaves.length * 2 + 1 + adj.length;
  const x0 = [...leaves.flatMap((l) => pk.pos.get(l)!), pk.m, ...adj.map((e) => pk.tree.edges[e].length)];
  const lengthOf = (x: number[], e: number) => (adjIndex.has(e) ? x[leaves.length * 2 + 1 + adjIndex.get(e)!] : pk.tree.edges[e].length);

  const residuals = (x: number[]) => {
    const m = x[leaves.length * 2];
    const r: number[] = [];
    pairs.forEach(([a, b], k) => {
      const ia = leafIndex.get(a)! * 2;
      const ib = leafIndex.get(b)! * 2;
      const D = pairPaths[k].reduce((s, e) => s + lengthOf(x, e), 0);
      r.push(Math.hypot(x[ia] - x[ib], x[ia + 1] - x[ib + 1]) - m * D);
    });
    pins.forEach((p) => r.push(x[leafIndex.get(p.node)! * 2 + p.axis] - p.value));
    pk.sums.forEach((s) => r.push(s.edges.reduce((t, e) => t + lengthOf(x, e), 0) - s.total));
    symLeaves.forEach(({ a, b }) => {
      const ia = leafIndex.get(a)! * 2;
      const ib = leafIndex.get(b)! * 2;
      if (a === b) r.push(x[ia] - 0.5);
      else r.push(x[ia] + x[ib] - 1, x[ia + 1] - x[ib + 1]);
    });
    symEdges.forEach(([e, f]) => r.push(lengthOf(x, e) - lengthOf(x, f)));
    return r;
  };
  const jac = (x: number[]) => {
    const m = x[leaves.length * 2];
    const rows: number[][] = [];
    pairs.forEach(([a, b], k) => {
      const row = new Array(nv).fill(0);
      const ia = leafIndex.get(a)! * 2;
      const ib = leafIndex.get(b)! * 2;
      const dx = x[ia] - x[ib];
      const dy = x[ia + 1] - x[ib + 1];
      const L = Math.hypot(dx, dy) || 1e-12;
      row[ia] = dx / L;
      row[ia + 1] = dy / L;
      row[ib] = -dx / L;
      row[ib + 1] = -dy / L;
      row[leaves.length * 2] = -pairPaths[k].reduce((s, e) => s + lengthOf(x, e), 0);
      for (const e of pairPaths[k]) if (adjIndex.has(e)) row[leaves.length * 2 + 1 + adjIndex.get(e)!] -= m;
      rows.push(row);
    });
    pins.forEach((p) => {
      const row = new Array(nv).fill(0);
      row[leafIndex.get(p.node)! * 2 + p.axis] = 1;
      rows.push(row);
    });
    pk.sums.forEach((s) => {
      const row = new Array(nv).fill(0);
      for (const e of s.edges) if (adjIndex.has(e)) row[leaves.length * 2 + 1 + adjIndex.get(e)!] = 1;
      rows.push(row);
    });
    symLeaves.forEach(({ a, b }) => {
      const ia = leafIndex.get(a)! * 2;
      const ib = leafIndex.get(b)! * 2;
      if (a === b) {
        const row = new Array(nv).fill(0);
        row[ia] = 1;
        rows.push(row);
      } else {
        const r1 = new Array(nv).fill(0);
        r1[ia] = 1;
        r1[ib] += 1;
        const r2 = new Array(nv).fill(0);
        r2[ia + 1] = 1;
        r2[ib + 1] -= 1;
        rows.push(r1, r2);
      }
    });
    symEdges.forEach(([e, f]) => {
      const row = new Array(nv).fill(0);
      row[leaves.length * 2 + 1 + adjIndex.get(e)!] = 1;
      row[leaves.length * 2 + 1 + adjIndex.get(f)!] = -1;
      rows.push(row);
    });
    return rows;
  };
  const { x, error } = gaussNewton(x0, residuals, jac, { iterations: 60, tol: 1e-14 });
  leaves.forEach((l, i) => pk.pos.set(l, [x[i * 2], x[i * 2 + 1]]));
  pk.m = x[leaves.length * 2];
  adj.forEach((e, i) => (pk.tree.edges[e].length = Math.max(0, x[leaves.length * 2 + 1 + i])));
  return error;
}

/** Largest violation of the packing rules (negative slack or leaving the paper). */
export function maxViolation(pk: Packing): number {
  const leaves = leafOrder(pk);
  let v = 0;
  for (let i = 0; i < leaves.length; i++) {
    const p = pk.pos.get(leaves[i])!;
    v = Math.max(v, -p[0], -p[1], p[0] - 1, p[1] - 1);
    for (let j = i + 1; j < leaves.length; j++) v = Math.max(v, -slack(pk, leaves[i], leaves[j]));
  }
  return v;
}

export function diagnose(pk: Packing): PackingDiagnostics {
  const leaves = leafOrder(pk);
  const pairs = activePairs(pk, ACTIVE_TOL);
  const pts = leaves.map((l) => pk.pos.get(l)!);
  const hull = convexHull(pts).map((i) => leaves[i]);
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const activeSet = new Set(pairs.map(([a, b]) => key(a, b)));
  const graphEdges = new Map<string, [number, number]>();
  pairs.forEach(([a, b]) => graphEdges.set(key(a, b), [a, b]));
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length];
    graphEdges.set(key(a, b), [a, b]);
  });
  const vIndex = new Map(leaves.map((l, i) => [l, i]));
  const cp = {
    vertices: pts,
    edges: [...graphEdges.values()].map(([a, b]) => [vIndex.get(a)!, vIndex.get(b)!] as [number, number]),
    assignments: [...graphEdges.values()].map(() => "U" as const),
  };
  const faces = computeFaces(cp).faces.map((f) => f.map((i) => leaves[i]));
  const badFaces = faces.filter((f) => f.length !== 3 || f.some((a, i) => !activeSet.has(key(a, f[(i + 1) % f.length]))));
  return { activePairs: pairs, hull, faces, badFaces };
}

type Stub = { x: Vec; edge: number; t: number; len: number };

/**
 * Find a stub (new flap) that splits a bad region into smaller tight pieces.
 *  - A loose hull edge A–B gets a stub on the segment A–B, tight against both ends.
 *  - A quadrilateral gets a stub tight against all four corners (giving four triangles).
 *  - A bigger polygon gets a stub tight against three well-spread corners.
 * Unknowns are the stub position, where it attaches on the tree (edge + offset), and its length.
 */
function bestStub(pk: Packing, face: number[], hull: number[]): Stub | null {
  const tree = pk.tree;
  const leaves = leafOrder(pk);
  const poly = face.map((l) => pk.pos.get(l)!);
  const k = face.length;
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const hullKeys = new Set(hull.map((a, i) => key(a, hull[(i + 1) % hull.length])));
  const looseHull = face
    .map((a, i) => [a, face[(i + 1) % k]] as [number, number])
    .filter(([a, b]) => hullKeys.has(key(a, b)) && slack(pk, a, b) > ACTIVE_TOL);

  // Contact sets and the shape of the unknown position.
  type Mode = { contacts: number[]; segment?: [Vec, Vec] };
  const modes: Mode[] = [];
  if (looseHull.length) {
    for (const [a, b] of looseHull) {
      const others = face.filter((l) => l !== a && l !== b);
      modes.push({ contacts: [a, b], segment: [pk.pos.get(a)!, pk.pos.get(b)!] });
      for (const o of others) modes.push({ contacts: [a, b, o], segment: [pk.pos.get(a)!, pk.pos.get(b)!] });
    }
  } else if (k === 4) {
    modes.push({ contacts: face });
  } else {
    for (let i = 0; i < k; i++) {
      const third = Math.floor(k / 3);
      modes.push({ contacts: [face[i], face[(i + third) % k], face[(i + 2 * third) % k]] });
      modes.push({ contacts: [face[i], face[(i + 1) % k], face[(i + 2) % k], face[(i + 3) % k]] });
    }
  }

  const dfnCache = new Map<number, number[]>();
  const dfn = (n: number) => {
    if (!dfnCache.has(n)) dfnCache.set(n, tree.distancesFrom(n));
    return dfnCache.get(n)!;
  };
  const centroid: Vec = [poly.reduce((s, p) => s + p[0], 0) / k, poly.reduce((s, p) => s + p[1], 0) / k];
  const cand = new Set<number>();
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) pathEdges(tree, face[i], face[j]).forEach((e) => cand.add(e));

  let best: Stub | null = null;
  for (const mode of modes) {
    for (const e of cand) {
      const { a, b, length } = tree.edges[e];
      const da = dfn(a);
      const db = dfn(b);
      const dP = (l: number, t: number) => (da[l] < db[l] ? da[l] + t : db[l] + (length - t));
      const sign = (l: number) => (da[l] < db[l] ? 1 : -1);
      // Variables: segment mode [s, t, len]; free mode [x, y, t, len].
      const toX = (z: number[]): Vec => (mode.segment ? add(mode.segment[0], scale(sub(mode.segment[1], mode.segment[0]), z[0])) : [z[0], z[1]]);
      const off = mode.segment ? 1 : 2;
      const res = (z: number[]) => mode.contacts.map((c) => dist(toX(z), pk.pos.get(c)!) - pk.m * (z[off + 1] + dP(c, z[off])));
      const jac = (z: number[]) =>
        mode.contacts.map((c) => {
          const x = toX(z);
          const u = pk.pos.get(c)!;
          const d = dist(x, u) || 1e-12;
          const gx: Vec = [(x[0] - u[0]) / d, (x[1] - u[1]) / d];
          const row = new Array(off + 2).fill(0);
          if (mode.segment) row[0] = dot(gx, sub(mode.segment[1], mode.segment[0]));
          else [row[0], row[1]] = gx;
          row[off] = -pk.m * sign(c);
          row[off + 1] = -pk.m;
          return row;
        });
      for (const tf of [0, 0.5, 1, 0.25, 0.75]) {
        const start = mode.segment ? [0.5, tf * length, 0.01] : [centroid[0], centroid[1], tf * length, 0.01];
        const { x: z, error } = gaussNewton(start, res, jac, { iterations: 80, tol: 1e-13 });
        if (error > 1e-10) continue;
        const x = toX(z);
        const t = z[off];
        const len = z[off + 1];
        if (len < -1e-12 || t < -1e-9 || t > length + 1e-9) continue;
        if (x[0] < -1e-12 || x[1] < -1e-12 || x[0] > 1 + 1e-12 || x[1] > 1 + 1e-12) continue;
        if (mode.segment) {
          if (z[0] < 1e-6 || z[0] > 1 - 1e-6) continue;
        } else if (!pointInPolygon(x, poly)) continue;
        const ok = leaves.every((l) => dist(x, pk.pos.get(l)!) >= pk.m * (Math.max(0, len) + dP(l, Math.min(length, Math.max(0, t)))) - 1e-9);
        if (!ok) continue;
        // Prefer more contacts, then longer stubs.
        const score = mode.contacts.length * 10 + len;
        const bestScore = best ? (best as Stub & { score: number }).score : -Infinity;
        if (score > bestScore) best = Object.assign({ x, edge: e, t: Math.min(length, Math.max(0, t)), len: Math.max(0, len) }, { score });
      }
    }
  }
  return best;
}

let stubCounter = 0;

function insertStub(pk: Packing, s: { x: Vec; edge: number; t: number; len: number }, attachAt?: number): { leaf: number; attach: number } {
  const tree = pk.tree;
  const e = tree.edges[s.edge];
  const snap = 1e-6 * Math.max(1, e.length);
  let attach: number;
  if (attachAt !== undefined) attach = attachAt;
  else if (s.t < snap) attach = e.a;
  else if (s.t > e.length - snap) attach = e.b;
  else {
    const total = e.length;
    const wasAdjustable = pk.adjustable.has(s.edge);
    const mid = tree.splitEdge(s.edge, s.t, `stub_node_${++stubCounter}`);
    const newEdge = tree.edges.length - 1;
    if (wasAdjustable) {
      pk.adjustable.add(newEdge);
      const sum = pk.sums.find((g) => g.edges.includes(s.edge));
      if (sum) sum.edges.push(newEdge);
    } else {
      pk.adjustable.add(s.edge);
      pk.adjustable.add(newEdge);
      pk.sums.push({ edges: [s.edge, newEdge], total });
    }
    attach = mid;
  }
  const leaf = tree.addNode(`stub_${++stubCounter}`, "stub", true);
  const le = tree.addEdge(leaf, attach, Math.max(s.len, 1e-9), true);
  pk.adjustable.add(le);
  pk.pos.set(leaf, s.x);
  pk.mirror?.set(leaf, leaf);
  pk.mirror?.set(attach, pk.mirror.get(attach) ?? attach);
  return { leaf, attach };
}

/** Insert a stub and, for symmetric designs, its mirror image. Returns false if symmetry cannot be kept. */
function insertStubSymmetric(pk: Packing, s: Stub): boolean {
  if (!pk.mirror) {
    insertStub(pk, s);
    return true;
  }
  const tree = pk.tree;
  const e = tree.edges[s.edge];
  const ma = mirrorOf(pk, e.a);
  const mb = mirrorOf(pk, e.b);
  const me = edgeBetween(tree, ma, mb);
  const xm: Vec = [1 - s.x[0], s.x[1]];
  const sameEdge = me === s.edge && ma === e.a;
  const onAxis = Math.abs(s.x[0] - 0.5) < 1e-7;
  if (onAxis && (sameEdge || Math.abs(s.t - (e.length - s.t)) < 1e-9 || s.t < 1e-9 || s.t > e.length - 1e-9)) {
    insertStub(pk, s);
    return true;
  }
  if (me === undefined) return false;
  const mt = tree.edges[me].a === ma ? s.t : tree.edges[me].length - s.t;
  const first = insertStub(pk, s);
  let second: { leaf: number; attach: number };
  if (me === s.edge && !sameEdge) {
    // Edge maps to itself reversed: the mirror attachment is the reflected point on the same (now split) edge.
    second = insertStub(pk, { x: xm, edge: s.edge, t: mt, len: s.len });
    if (Math.abs(mt - s.t) < 1e-9) second = insertStub(pk, { x: xm, edge: s.edge, t: s.t, len: s.len }, first.attach);
  } else if (me === s.edge) {
    second = insertStub(pk, { x: xm, edge: s.edge, t: s.t, len: s.len }, first.attach);
  } else {
    second = insertStub(pk, { x: xm, edge: me, t: mt, len: s.len });
  }
  pk.mirror.set(first.leaf, second.leaf);
  pk.mirror.set(second.leaf, first.leaf);
  pk.mirror.set(first.attach, second.attach);
  pk.mirror.set(second.attach, first.attach);
  return maxViolation(pk) < 1e-7;
}

/** Make a loose flap longer until it locks against its neighbours. */
function growLeaf(pk: Packing, leaf: number) {
  const tree = pk.tree;
  const e = tree.neighbors(leaf)[0].edge;
  const parent = tree.neighbors(leaf)[0].to;
  const dp = tree.distancesFrom(parent);
  const twin = mirrorOf(pk, leaf);
  const others = leafOrder(pk).filter((l) => l !== leaf && l !== twin);
  const onAxis = pk.mirror !== undefined && twin === leaf;
  const twinParent = tree.neighbors(twin)[0].to;
  const toX = (z: number[]): Vec => (onAxis ? [0.5, z[0]] : [z[0], z[1]]);
  const value = (z: number[]) => {
    const x = toX(z);
    if (x[0] < 0 || x[1] < 0 || x[0] > 1 || x[1] > 1) return -1e9;
    let v = Math.min(...others.map((l) => dist(x, pk.pos.get(l)!) / pk.m - dp[l]));
    if (pk.mirror && twin !== leaf) v = Math.min(v, (dist(x, [1 - x[0], x[1]]) / pk.m - dp[twinParent]) / 2);
    return v;
  };
  const p = pk.pos.get(leaf)!;
  const r = onAxis ? nelderMeadMax(value, [p[1]], [0.03], 400) : nelderMeadMax(value, [p[0], p[1]], [0.03, 0.03], 800);
  if (r.value > tree.edges[e].length) {
    pk.extended.push({ node: leaf, from: tree.edges[e].length, to: r.value });
    tree.edges[e].length = r.value;
    const x = toX(r.x);
    pk.pos.set(leaf, x);
    if (pk.mirror && twin !== leaf) {
      const te = tree.neighbors(twin)[0].edge;
      pk.extended.push({ node: twin, from: tree.edges[te].length, to: r.value });
      tree.edges[te].length = r.value;
      pk.pos.set(twin, [1 - x[0], x[1]]);
    }
  }
}

export interface PackOptions {
  restarts?: number;
  seed?: number;
  /** Pairs of flap ids that should mirror each other left-right. */
  mirrorPairs?: [number, number][];
  maxStubs?: number;
  timeLimitMs?: number;
}

export interface PackResult {
  packing: Packing;
  diagnostics: PackingDiagnostics;
  ok: boolean;
  message: string;
}

/** Full packing pipeline: optimize, then add stubs until every region is a tight triangle. */
export function pack(treeIn: Tree, opts: PackOptions = {}): PackResult {
  const tree = treeIn.clone();
  const leaves = tree.leaves();
  const D = leafDistances(tree, leaves);
  let symmetry: number[] | undefined;
  if (opts.mirrorPairs && opts.mirrorPairs.length) {
    const idx = new Map(leaves.map((l, i) => [l, i]));
    symmetry = leaves.map((_, i) => i);
    for (const [a, b] of opts.mirrorPairs) {
      const ia = idx.get(a);
      const ib = idx.get(b);
      if (ia !== undefined && ib !== undefined) [symmetry[ia], symmetry[ib]] = [ib, ia];
    }
  }
  let bestRun: { p: Vec[]; m: number } | null = null;
  const restarts = opts.restarts ?? 24;
  for (let r = 0; r < restarts; r++) {
    const run = inflate(D, (opts.seed ?? 1) * 1000 + r, 3000, symmetry);
    if (!bestRun || run.m > bestRun.m) bestRun = run;
  }
  const pk: Packing = { tree, pos: new Map(leaves.map((l, i) => [l, bestRun!.p[i]])), m: bestRun!.m, sums: [], adjustable: new Set(), extended: [] };
  if (opts.mirrorPairs && opts.mirrorPairs.length) pk.mirror = nodeMirror(tree, opts.mirrorPairs);

  // Lock the initial optimum precisely.
  const settle = () => {
    for (let k = 0; k < 4; k++) {
      polish(pk, activePairs(pk, 2e-4 * pk.m), 2e-4);
      if (maxViolation(pk) < 1e-9) break;
    }
  };
  settle();

  // Grow loose flaps.
  const grown = new Set<number>();
  for (const leaf of leafOrder(pk)) {
    const deg = activePairs(pk, ACTIVE_TOL).filter(([a, b]) => a === leaf || b === leaf).length;
    if (deg < 2 && !grown.has(leaf)) {
      grown.add(leaf).add(mirrorOf(pk, leaf));
      growLeaf(pk, leaf);
      settle();
    }
  }

  const maxStubs = opts.maxStubs ?? 2 * leaves.length + 4;
  const deadline = Date.now() + (opts.timeLimitMs ?? 8000);
  let diag = diagnose(pk);
  for (let k = 0; k < maxStubs && diag.badFaces.length && Date.now() < deadline; k++) {
    // Work on the largest bad face first.
    const face = [...diag.badFaces].sort((a, b) => b.length - a.length)[0];
    const s = bestStub(pk, face, diag.hull);
    if (!s) break;
    if (!insertStubSymmetric(pk, s)) break;
    settle();
    diag = diagnose(pk);
  }
  const viol = maxViolation(pk);
  const ok = diag.badFaces.length === 0 && viol < 1e-7;
  return {
    packing: pk,
    diagnostics: diag,
    ok,
    message: ok
      ? `Packed ${leaves.length} flaps at scale ${pk.m.toFixed(4)} with ${leafOrder(pk).length - leaves.length} stub(s).`
      : `Packing incomplete: ${diag.badFaces.length} region(s) could not be split into tight triangles (max violation ${viol.toExponential(2)}).`,
  };
}

export { add, scale, normalize, EPS };

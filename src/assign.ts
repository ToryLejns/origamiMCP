/**
 * Mountain/valley assignment for a crease pattern whose geometry is already flat-foldable.
 *
 * Searches for directions so every interior vertex satisfies Maekawa's theorem and the big-little-big lemma.
 * `prefer` gives the direction to try first for each crease, which steers the search towards conventional
 * assignments (for example valley axial creases in tree-method bases).
 */
import { ANGLE_EPS } from "./geometry.js";
import { Assignment, CreasePattern, vertexStars } from "./pattern.js";

export interface AssignResult {
  ok: boolean;
  assignments: Assignment[];
  steps: number;
}

export function assignMountainValley(cp: CreasePattern, prefer: ("M" | "V")[], maxSteps = 2_000_000): AssignResult {
  const stars = vertexStars(cp);
  const isCrease = (e: number) => cp.assignments[e] !== "B" && cp.assignments[e] !== "F";
  const onBoundary = cp.vertices.map((_, v) => stars[v].some((s) => cp.assignments[s.e] === "B"));
  const value: (0 | 1 | -1)[] = cp.assignments.map((a) => (a === "M" ? 1 : a === "V" ? -1 : 0)); // 1 = M, -1 = V
  const fixed = cp.assignments.map((a) => a === "M" || a === "V");

  // Per interior vertex: its creases in angular order and the strictly-smallest sectors.
  interface VInfo {
    edges: number[];
    smallPairs: [number, number][];
  }
  const info: (VInfo | null)[] = cp.vertices.map((p, v) => {
    if (onBoundary[v]) return null;
    const cs = stars[v].filter((s) => isCrease(s.e));
    if (cs.length < 2) return null;
    const n = cs.length;
    const sectors = cs.map((c, i) => {
      let a = cs[(i + 1) % n].angle - c.angle;
      if (a <= 0) a += 2 * Math.PI;
      return a;
    });
    const smallPairs: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const prev = sectors[(i - 1 + n) % n];
      const next = sectors[(i + 1) % n];
      if (sectors[i] < prev - ANGLE_EPS && sectors[i] < next - ANGLE_EPS) smallPairs.push([cs[i].e, cs[(i + 1) % n].e]);
    }
    return { edges: cs.map((c) => c.e), smallPairs };
  });
  const vertsOfEdge: number[][] = cp.edges.map(() => []);
  info.forEach((inf, v) => inf?.edges.forEach((e) => vertsOfEdge[e].push(v)));

  const vertexOk = (v: number): boolean => {
    const inf = info[v]!;
    let m = 0;
    let val = 0;
    let u = 0;
    for (const e of inf.edges) {
      if (value[e] === 1) m++;
      else if (value[e] === -1) val++;
      else u++;
    }
    // Can some completion reach |M - V| = 2?
    const lo = m - val - u;
    const hi = m - val + u;
    const reachable = [2, -2].some((target) => target >= lo && target <= hi && (target - lo) % 2 === 0);
    if (!reachable) return false;
    for (const [a, b] of inf.smallPairs) if (value[a] !== 0 && value[a] === value[b]) return false;
    return true;
  };

  // Order creases by a breadth-first walk so constraints close early.
  const order: number[] = [];
  const seen = new Set<number>();
  const vSeen = new Set<number>();
  const start = info.findIndex((x) => x !== null);
  if (start >= 0) {
    const queue = [start];
    vSeen.add(start);
    while (queue.length) {
      const v = queue.shift()!;
      for (const s of stars[v]) {
        if (!isCrease(s.e)) continue;
        if (!seen.has(s.e)) {
          seen.add(s.e);
          if (!fixed[s.e]) order.push(s.e);
        }
        if (!vSeen.has(s.v)) {
          vSeen.add(s.v);
          queue.push(s.v);
        }
      }
    }
  }
  cp.edges.forEach((_, e) => {
    if (isCrease(e) && !seen.has(e) && !fixed[e]) order.push(e);
  });

  let steps = 0;
  const choice = new Array(order.length).fill(0);
  let i = 0;
  while (i >= 0 && i < order.length) {
    if (++steps > maxSteps) break;
    const e = order[i];
    const first = prefer[e] === "M" ? 1 : -1;
    if (choice[i] >= 2) {
      value[e] = 0;
      choice[i] = 0;
      i--;
      continue;
    }
    value[e] = (choice[i] === 0 ? first : -first) as 1 | -1;
    choice[i]++;
    if (vertsOfEdge[e].every(vertexOk)) i++;
  }
  const ok = i === order.length;
  return {
    ok,
    steps,
    assignments: cp.assignments.map((a, e) => (a === "B" || a === "F" ? a : value[e] === 1 ? "M" : value[e] === -1 ? "V" : "U")),
  };
}

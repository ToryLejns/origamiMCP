/**
 * Flat-foldability checks for crease patterns.
 *
 * Local rules checked at every interior vertex:
 *  - Even degree: an even number of creases meet at the vertex.
 *  - Maekawa's theorem: |#mountains − #valleys| = 2.
 *  - Kawasaki's theorem: alternating sector angles each sum to 180°.
 *  - Big-little-big lemma: the two creases around a strictly smallest sector must have opposite directions.
 * Global checks:
 *  - No crease stops in the middle of the paper.
 *  - Folded positions agree everywhere (the paper can be folded without tearing).
 *
 * Passing all of these means the pattern is locally flat-foldable. Deciding whether the layers can be
 * stacked without the paper passing through itself is NP-hard in general and is reported separately.
 */
import { ANGLE_EPS, deg, round, Vec } from "./geometry.js";
import { CreasePattern, Notice, vertexStars, Assignment } from "./pattern.js";
import { computeFoldedState, isFolded } from "./folded.js";

export type Severity = "error" | "warning" | "info";

export interface Issue {
  severity: Severity;
  rule: string;
  message: string;
  at?: Vec;
  vertex?: number;
  edges?: number[];
}

export interface CheckResult {
  flatFoldable: boolean;
  summary: string;
  issues: Issue[];
  stats: {
    vertices: number;
    interiorVertices: number;
    creases: number;
    mountains: number;
    valleys: number;
    unassigned: number;
    flat: number;
    faces: number;
  };
}

const fmt = (p: Vec) => `(${round(p[0], 4)}, ${round(p[1], 4)})`;

export function checkPattern(cp: CreasePattern, notices: Notice[] = []): CheckResult {
  const issues: Issue[] = notices.map((n) => ({
    severity: n.kind === "conflicting_assignment" ? ("error" as Severity) : ("info" as Severity),
    rule: n.kind,
    message: n.message,
    at: n.at,
  }));
  const stars = vertexStars(cp);
  const onBoundary = cp.vertices.map((_, v) => stars[v].some((s) => cp.assignments[s.e] === "B"));
  let interiorVertices = 0;

  cp.vertices.forEach((p, v) => {
    if (onBoundary[v]) return;
    const creases = stars[v].filter((s) => isFolded(cp.assignments[s.e]));
    if (creases.length === 0) return;
    interiorVertices++;
    const where = `at ${fmt(p)}`;
    const edgeIds = creases.map((c) => c.e);

    if (creases.length === 1) {
      issues.push({ severity: "error", rule: "dangling_crease", message: `A crease stops in the middle of the paper ${where}. Every crease must end at the paper edge or at another crease.`, at: p, vertex: v, edges: edgeIds });
      return;
    }
    if (creases.length % 2 === 1) {
      issues.push({ severity: "error", rule: "even_degree", message: `${creases.length} creases meet ${where}; flat-foldable vertices always have an even number.`, at: p, vertex: v, edges: edgeIds });
    }

    // Sector angles between consecutive creases (counter-clockwise).
    const sectors = creases.map((c, i) => {
      const next = creases[(i + 1) % creases.length];
      let a = next.angle - c.angle;
      if (a <= 0) a += 2 * Math.PI;
      return a;
    });

    if (creases.length % 2 === 0) {
      const even = sectors.filter((_, i) => i % 2 === 0).reduce((s, a) => s + a, 0);
      const odd = sectors.filter((_, i) => i % 2 === 1).reduce((s, a) => s + a, 0);
      if (Math.abs(even - Math.PI) > ANGLE_EPS * creases.length) {
        issues.push({
          severity: "error",
          rule: "kawasaki",
          message: `Kawasaki's theorem fails ${where}: alternating angles add up to ${round(deg(even), 3)}° and ${round(deg(odd), 3)}°, but both must be 180°.`,
          at: p,
          vertex: v,
          edges: edgeIds,
        });
      }
    }

    const types = creases.map((c) => cp.assignments[c.e] as Assignment);
    const m = types.filter((t) => t === "M").length;
    const val = types.filter((t) => t === "V").length;
    const u = types.filter((t) => t === "U").length;
    if (u === 0 && Math.abs(m - val) !== 2) {
      issues.push({ severity: "error", rule: "maekawa", message: `Maekawa's theorem fails ${where}: ${m} mountain and ${val} valley creases meet here, but the counts must differ by exactly 2.`, at: p, vertex: v, edges: edgeIds });
    } else if (u > 0 && Math.abs(m - val) > 2 + u) {
      issues.push({ severity: "error", rule: "maekawa", message: `Maekawa's theorem cannot be met ${where}: even after choosing the ${u} unassigned creases there, mountains and valleys can't differ by exactly 2.`, at: p, vertex: v, edges: edgeIds });
    }

    // Big-little-big: a strictly smallest sector must be bounded by one mountain and one valley.
    const n = sectors.length;
    for (let i = 0; i < n; i++) {
      const prev = sectors[(i - 1 + n) % n];
      const next = sectors[(i + 1) % n];
      if (sectors[i] < prev - ANGLE_EPS && sectors[i] < next - ANGLE_EPS) {
        const t1 = types[i];
        const t2 = types[(i + 1) % n];
        if (t1 !== "U" && t1 === t2) {
          issues.push({
            severity: "error",
            rule: "big_little_big",
            message: `The ${round(deg(sectors[i]), 2)}° sector ${where} is smaller than both neighbours, so its two creases must be one mountain and one valley, but both are ${t1 === "M" ? "mountains" : "valleys"}.`,
            at: p,
            vertex: v,
            edges: [creases[i].e, creases[(i + 1) % n].e],
          });
        }
      }
    }
  });

  const counts = { M: 0, V: 0, U: 0, F: 0, B: 0 };
  cp.assignments.forEach((a) => counts[a]++);
  if (counts.U > 0) {
    issues.push({ severity: "warning", rule: "unassigned", message: `${counts.U} crease(s) have no mountain or valley direction, so Maekawa and big-little-big were only partly checked.` });
  }

  const folded = computeFoldedState(cp);
  const angleErrors = issues.some((i) => i.rule === "kawasaki" || i.rule === "even_degree" || i.rule === "dangling_crease");
  if (!folded.consistent && !angleErrors) {
    for (const e of folded.inconsistentEdges.slice(0, 10)) {
      const [a, b] = cp.edges[e];
      const mid: Vec = [(cp.vertices[a][0] + cp.vertices[b][0]) / 2, (cp.vertices[a][1] + cp.vertices[b][1]) / 2];
      issues.push({ severity: "error", rule: "folded_geometry", message: `The paper would have to tear near ${fmt(mid)}: the faces on either side of this crease end up in different places when folded.`, at: mid, edges: [e] });
    }
  }

  const errors = issues.filter((i) => i.severity === "error");
  const flatFoldable = errors.length === 0;
  issues.push({
    severity: "info",
    rule: "layer_order",
    message: "Layer order (whether the paper can be stacked without passing through itself) is not fully checked; it is NP-hard in general. Local rules and folded geometry are checked.",
  });

  const ruleCounts = new Map<string, number>();
  errors.forEach((e) => ruleCounts.set(e.rule, (ruleCounts.get(e.rule) ?? 0) + 1));
  const summary = flatFoldable
    ? `Locally flat-foldable: all ${interiorVertices} interior vertices satisfy Maekawa, Kawasaki and big-little-big, and the folded geometry is consistent.`
    : `Not flat-foldable: ${errors.length} problem(s) found (${[...ruleCounts].map(([r, c]) => `${c} ${r}`).join(", ")}).`;

  return {
    flatFoldable,
    summary,
    issues,
    stats: {
      vertices: cp.vertices.length,
      interiorVertices,
      creases: counts.M + counts.V + counts.U,
      mountains: counts.M,
      valleys: counts.V,
      unassigned: counts.U,
      flat: counts.F,
      faces: folded.faces.length,
    },
  };
}

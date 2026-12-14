/**
 * Folding instructions for any crease pattern, using the precrease-and-collapse method that folders use for
 * complex designs: make every crease one line at a time (in an order where each line starts and ends at the paper
 * edge or at creases already made), then collapse the paper along all of them at once.
 */
import { ANGLE_EPS, dist, Vec, angleOf, sub } from "./geometry.js";
import { Assignment, CreasePattern, vertexStars } from "./pattern.js";

export interface CreaseLine {
  from: Vec;
  to: Vec;
  type: Assignment;
  edges: number[];
}

export interface Step {
  number: number;
  title: string;
  text: string;
  /** Lines made in this step. */
  lines: CreaseLine[];
  kind: "precrease" | "collapse" | "finish";
}

/** Join collinear crease edges with the same direction into longer straight lines. */
export function creaseLines(cp: CreasePattern): CreaseLine[] {
  const stars = vertexStars(cp);
  const isCrease = (e: number) => cp.assignments[e] === "M" || cp.assignments[e] === "V" || cp.assignments[e] === "U";
  const used = new Set<number>();
  const lines: CreaseLine[] = [];
  // Continue straight through vertex v, arriving along edge e (from vertex `from`).
  const straightNext = (v: number, e: number, from: number): { e: number; v: number } | null => {
    const inAngle = angleOf(sub(cp.vertices[from], cp.vertices[v]));
    for (const s of stars[v]) {
      if (s.e === e || !isCrease(s.e) || cp.assignments[s.e] !== cp.assignments[e]) continue;
      let diff = Math.abs(s.angle - inAngle);
      if (diff > Math.PI) diff = 2 * Math.PI - diff;
      if (Math.abs(diff - Math.PI) < ANGLE_EPS * 10) return { e: s.e, v: s.v };
    }
    return null;
  };
  cp.edges.forEach(([a, b], e) => {
    if (!isCrease(e) || used.has(e)) return;
    used.add(e);
    const edges = [e];
    const walk = (start: number, prev: number) => {
      let [v, from, edge] = [start, prev, e];
      for (;;) {
        const nx = straightNext(v, edge, from);
        if (!nx || used.has(nx.e)) return v;
        used.add(nx.e);
        edges.push(nx.e);
        [from, v, edge] = [v, nx.v, nx.e];
      }
    };
    const end1 = walk(b, a);
    const end2 = walk(a, b);
    lines.push({ from: cp.vertices[end2], to: cp.vertices[end1], type: cp.assignments[e], edges });
  });
  return lines;
}

const onEdge = (p: Vec) => p[0] < 1e-7 || p[1] < 1e-7 || p[0] > 1 - 1e-7 || p[1] > 1 - 1e-7;

/** Describe a point on the unit square for a person holding paper of the given size. */
export function describePoint(p: Vec, size: number): string {
  const frac = (x: number) => {
    for (const d of [2, 3, 4, 5, 6, 8, 10, 12, 16]) {
      const k = Math.round(x * d);
      if (k > 0 && k < d && Math.abs(x - k / d) < 1e-6) {
        const g = gcd(k, d);
        return `${k / g}/${d / g}`;
      }
    }
    return null;
  };
  const cm = (x: number) => `${(x * size).toFixed(1)} cm`;
  const corners: [Vec, string][] = [
    [[0, 0], "the top-left corner"],
    [[1, 0], "the top-right corner"],
    [[1, 1], "the bottom-right corner"],
    [[0, 1], "the bottom-left corner"],
  ];
  for (const [c, name] of corners) if (dist(p, c) < 1e-7) return name;
  if (Math.abs(p[0] - 0.5) < 1e-7 && Math.abs(p[1] - 0.5) < 1e-7) return "the centre of the paper";
  const along = (x: number, edge: string, fromName: string) => {
    const f = frac(x);
    return f ? `${f} of the way along the ${edge} edge from the ${fromName}` : `${cm(x)} along the ${edge} edge from the ${fromName}`;
  };
  if (p[1] < 1e-7) return along(p[0], "top", "left");
  if (p[1] > 1 - 1e-7) return along(p[0], "bottom", "left");
  if (p[0] < 1e-7) return along(p[1], "left", "top");
  if (p[0] > 1 - 1e-7) return along(p[1], "right", "top");
  const fx = frac(p[0]);
  const fy = frac(p[1]);
  const xs = fx ? `${fx} of the width from the left edge` : `${cm(p[0])} from the left edge`;
  const ys = fy ? `${fy} of the height from the top edge` : `${cm(p[1])} from the top edge`;
  return `the point ${xs} and ${ys}`;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

const VERB: Record<string, string> = { M: "Mountain-fold", V: "Valley-fold", U: "Fold" };

/**
 * Order the crease lines so each one starts and ends at points that already exist (paper edge or earlier creases),
 * and group them into steps.
 */
export function buildInstructions(cp: CreasePattern, opts: { paperSize?: number; maxLinesPerStep?: number; minLength?: number } = {}): Step[] {
  const size = opts.paperSize ?? 25;
  const perStep = opts.maxLinesPerStep ?? 6;
  // Very short creases (under ~5 mm on a 25 cm square) are not worth precreasing; they form during the collapse.
  const minLength = opts.minLength ?? 0.02;
  const all = creaseLines(cp);
  const lines = all.filter((l) => dist(l.from, l.to) >= minLength);
  const skipped = all.length - lines.length;
  const known: Vec[] = [];
  const isKnown = (p: Vec) => onEdge(p) || known.some((k) => dist(k, p) < 1e-7);
  const remaining = new Set(lines.map((_, i) => i));
  const ordered: number[] = [];
  // Full-width lines first (longest first), then any line whose ends are known.
  const full = lines.map((l, i) => i).filter((i) => onEdge(lines[i].from) && onEdge(lines[i].to));
  full.sort((a, b) => dist(lines[b].from, lines[b].to) - dist(lines[a].from, lines[a].to));
  const markDone = (i: number) => {
    remaining.delete(i);
    ordered.push(i);
    // Every vertex on this line is now a known point.
    for (const e of lines[i].edges) for (const v of cp.edges[e]) known.push(cp.vertices[v]);
  };
  full.forEach(markDone);
  while (remaining.size) {
    const ready = [...remaining].filter((i) => isKnown(lines[i].from) && isKnown(lines[i].to));
    const pick = ready.length ? ready : [...remaining].filter((i) => isKnown(lines[i].from) || isKnown(lines[i].to));
    const pool = pick.length ? pick : [...remaining];
    pool.sort((a, b) => dist(lines[b].from, lines[b].to) - dist(lines[a].from, lines[a].to));
    const first = pool[0];
    markDone(first);
    const l = lines[first];
    const twin = [...remaining].find(
      (j) =>
        lines[j].type === l.type &&
        ((dist([1 - l.from[0], l.from[1]], lines[j].from) < 1e-7 && dist([1 - l.to[0], l.to[1]], lines[j].to) < 1e-7) ||
          (dist([1 - l.from[0], l.from[1]], lines[j].to) < 1e-7 && dist([1 - l.to[0], l.to[1]], lines[j].from) < 1e-7)),
    );
    if (twin !== undefined && isKnown(lines[twin].from) && isKnown(lines[twin].to)) markDone(twin);
  }

  // Group consecutive lines that share an end point (a fan) or are parallel, up to perStep per step.
  const groups: number[][] = [];
  for (const i of ordered) {
    const g = groups[groups.length - 1];
    const l = lines[i];
    const related =
      g &&
      g.length < perStep &&
      g.some((j) => {
        const o = lines[j];
        const share = [o.from, o.to].some((p) => dist(p, l.from) < 1e-7 || dist(p, l.to) < 1e-7);
        const a1 = angleOf(sub(o.to, o.from)) % Math.PI;
        const a2 = angleOf(sub(l.to, l.from)) % Math.PI;
        const mirror = (p: Vec): Vec => [1 - p[0], p[1]];
        const mirrored =
          (dist(mirror(o.from), l.from) < 1e-7 && dist(mirror(o.to), l.to) < 1e-7) || (dist(mirror(o.from), l.to) < 1e-7 && dist(mirror(o.to), l.from) < 1e-7);
        return share || mirrored || Math.abs(a1 - a2) < 1e-6;
      });
    if (related) g.push(i);
    else groups.push([i]);
  }

  const steps: Step[] = [];
  let n = 1;
  steps.push({
    number: n++,
    title: "Get ready",
    kind: "precrease",
    lines: [],
    text: `Start with a square of thin paper, about ${size} cm on each side, coloured side down. The diagrams show the paper from above: red dash-dot lines are mountain folds (the crease points up at you), blue dashed lines are valley folds (the crease points away). Each precrease step: fold, crease sharply, and unfold. To make a mountain fold, turn the paper over and valley-fold, then turn it back.`,
  });
  for (const g of groups) {
    const ls = g.map((i) => lines[i]);
    const verb = VERB[ls[0].type];
    const describe = (l: CreaseLine) => `from ${describePoint(l.from, size)} to ${describePoint(l.to, size)}`;
    const text =
      ls.length === 1
        ? `${verb} ${describe(ls[0])}. Crease firmly, then unfold.`
        : `Make these ${ls.length} creases, unfolding after each one:\n${ls.map((l, k) => `  ${k + 1}. ${VERB[l.type]} ${describe(l)}`).join("\n")}`;
    const types = new Set(ls.map((l) => l.type));
    const title =
      ls.length === 1 ? `${verb.replace("-fold", "")} crease` : types.size === 1 ? `${ls.length} ${verb.replace("-fold", "").toLowerCase()} creases` : `${ls.length} creases`;
    steps.push({ number: n++, title, kind: "precrease", lines: ls, text });
  }
  steps.push({
    number: n++,
    title: "Collapse",
    kind: "collapse",
    lines: [],
    text:
      "Now fold every crease at once in its marked direction. Start where many creases meet, push mountains up and valleys down, and let the paper flatten gradually; it helps to collapse one region at a time and keep the rest loosely folded." +
      (skipped ? ` ${skipped} very short crease(s) were left out of the precreasing; they form by themselves as the paper collapses.` : "") +
      " The final picture shows the folded shape.",
  });
  return steps;
}

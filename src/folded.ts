/**
 * Folded-state geometry: where each face of the paper ends up after every crease is folded flat.
 * This ignores layer order (which face is on top) and only computes positions.
 */
import { Affine, applyAffine, compose, IDENTITY, reflectionAffine, Vec, dist, polygonArea } from "./geometry.js";
import { CreasePattern, computeFaces } from "./pattern.js";

export interface FoldedState {
  faces: number[][];
  /** Transform taking each face from the crease pattern to its folded position. */
  transforms: Affine[];
  /** Whether a face lies face-up (true) or flipped (false) after folding. */
  faceUp: boolean[];
  /** True when the folded positions agree everywhere (no tearing). */
  consistent: boolean;
  /** Edges where the folded positions disagree. */
  inconsistentEdges: number[];
}

export function isFolded(a: string): boolean {
  return a === "M" || a === "V" || a === "U";
}

export function computeFoldedState(cp: CreasePattern, rootFace?: number, foldedEdges?: Set<number>): FoldedState {
  const { faces, edgeFaces } = computeFaces(cp);
  if (rootFace === undefined) {
    // Keep the largest face still so the preview stays close to the paper's orientation.
    const areas = faces.map((f) => polygonArea(f.map((v) => cp.vertices[v])));
    rootFace = areas.indexOf(Math.max(...areas));
  }
  const transforms: (Affine | null)[] = faces.map(() => null);
  const folds = (e: number) => (foldedEdges ? foldedEdges.has(e) : isFolded(cp.assignments[e]));
  const adjacency: { f: number; e: number }[][] = faces.map(() => []);
  edgeFaces.forEach((fs, e) => {
    if (fs.length === 2) {
      adjacency[fs[0]].push({ f: fs[1], e });
      adjacency[fs[1]].push({ f: fs[0], e });
    }
  });
  const inconsistent = new Set<number>();
  if (faces.length === 0) return { faces, transforms: [], faceUp: [], consistent: true, inconsistentEdges: [] };

  const queue = [rootFace];
  transforms[rootFace] = IDENTITY;
  while (queue.length) {
    const f = queue.shift()!;
    for (const { f: g, e } of adjacency[f]) {
      const [a, b] = cp.edges[e];
      const base = transforms[f]!;
      const expected = folds(e) ? compose(base, reflectionAffine(cp.vertices[a], cp.vertices[b])) : base;
      if (transforms[g] === null) {
        transforms[g] = expected;
        queue.push(g);
      }
    }
  }
  // Check consistency across every shared edge.
  edgeFaces.forEach((fs, e) => {
    if (fs.length !== 2) return;
    const [f, g] = fs;
    const tf = transforms[f];
    const tg = transforms[g];
    if (!tf || !tg) return;
    const [a, b] = cp.edges[e];
    const expected = folds(e) ? compose(tf, reflectionAffine(cp.vertices[a], cp.vertices[b])) : tf;
    const probe: Vec[] = [cp.vertices[a], cp.vertices[b], [cp.vertices[a][0] + 1, cp.vertices[a][1] + 0.37]];
    const scale = Math.max(1, ...cp.vertices.map((v) => Math.abs(v[0]) + Math.abs(v[1])));
    if (probe.some((p) => dist(applyAffine(expected, p), applyAffine(tg, p)) > 1e-6 * scale)) inconsistent.add(e);
  });
  const final = transforms.map((t) => t ?? IDENTITY);
  return {
    faces,
    transforms: final,
    faceUp: final.map((t) => t[0] * t[3] - t[1] * t[2] > 0),
    consistent: inconsistent.size === 0,
    inconsistentEdges: [...inconsistent],
  };
}

/** Folded coordinates of each face's corners. */
export function foldedPolygons(cp: CreasePattern, state: FoldedState): Vec[][] {
  return state.faces.map((face, i) => face.map((v) => applyAffine(state.transforms[i], cp.vertices[v])));
}

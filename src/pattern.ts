/**
 * Crease pattern model, conversion to and from the FOLD format, and planarization.
 *
 * FOLD spec: https://github.com/edemaine/fold
 * Assignments: M = mountain, V = valley, B = boundary (paper edge), F = flat (drawn but unfolded), U = unassigned.
 */
import { angleOf, dist, EPS, polygonArea, projectToLine, segmentIntersection, sub, Vec, lerp } from "./geometry.js";

export type Assignment = "M" | "V" | "B" | "F" | "U";

export interface CreasePattern {
  vertices: Vec[];
  edges: [number, number][];
  assignments: Assignment[];
}

export interface Line {
  from: Vec;
  to: Vec;
  type: Assignment;
}

export interface FoldFile {
  file_spec?: number;
  file_creator?: string;
  file_classes?: string[];
  frame_title?: string;
  frame_classes?: string[];
  vertices_coords: number[][];
  edges_vertices: number[][];
  edges_assignment?: string[];
  faces_vertices?: number[][];
  [key: string]: unknown;
}

export interface Notice {
  kind: string;
  message: string;
  at?: Vec;
}

const ASSIGNMENT_PRIORITY: Record<Assignment, number> = { B: 4, M: 3, V: 3, U: 2, F: 1 };

function normalizeAssignment(a: string | undefined): Assignment {
  const up = (a ?? "U").toUpperCase();
  if (up === "M" || up === "V" || up === "B" || up === "F" || up === "U") return up;
  if (up === "C") return "B"; // FOLD "cut" edges behave like paper boundary
  return "U";
}

/** Convert a FOLD object into a list of lines (one per edge). */
export function foldToLines(fold: FoldFile): Line[] {
  if (!Array.isArray(fold.vertices_coords) || !Array.isArray(fold.edges_vertices)) {
    throw new Error("FOLD input needs vertices_coords and edges_vertices arrays.");
  }
  return fold.edges_vertices.map((e, i) => {
    const a = fold.vertices_coords[e[0]];
    const b = fold.vertices_coords[e[1]];
    if (!a || !b) throw new Error(`Edge ${i} refers to a vertex that does not exist.`);
    return { from: [a[0], a[1]] as Vec, to: [b[0], b[1]] as Vec, type: normalizeAssignment(fold.edges_assignment?.[i]) };
  });
}

export function patternToFold(cp: CreasePattern, title?: string, faces?: number[][]): FoldFile {
  const r = (x: number) => Math.round(x * 1e10) / 1e10;
  const fold: FoldFile = {
    file_spec: 1.1,
    file_creator: "origami-mcp",
    file_classes: ["singleModel"],
    frame_classes: ["creasePattern"],
    vertices_coords: cp.vertices.map((v) => [r(v[0]), r(v[1])]),
    edges_vertices: cp.edges.map((e) => [e[0], e[1]]),
    edges_assignment: [...cp.assignments],
  };
  if (title) fold.frame_title = title;
  if (faces) fold.faces_vertices = faces;
  return fold;
}

export function patternToLines(cp: CreasePattern): Line[] {
  return cp.edges.map((e, i) => ({ from: cp.vertices[e[0]], to: cp.vertices[e[1]], type: cp.assignments[i] }));
}

/**
 * Build a clean planar crease pattern from arbitrary lines:
 * splits lines where they cross or touch, merges nearby points, removes duplicates,
 * and adds a rectangular paper boundary when none is given.
 */
export function planarize(input: Line[], notices: Notice[] = []): CreasePattern {
  let lines = input.filter((l) => {
    if (dist(l.from, l.to) < EPS) {
      notices.push({ kind: "zero_length", message: "Ignored a line with zero length.", at: l.from });
      return false;
    }
    return true;
  });
  if (lines.length === 0) throw new Error("The pattern has no lines.");

  const size = Math.max(...lines.flatMap((l) => [Math.abs(l.from[0]), Math.abs(l.from[1]), Math.abs(l.to[0]), Math.abs(l.to[1])]), 1);
  const tol = 1e-8 * size;

  if (!lines.some((l) => l.type === "B")) {
    const xs = lines.flatMap((l) => [l.from[0], l.to[0]]);
    const ys = lines.flatMap((l) => [l.from[1], l.to[1]]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const corners: Vec[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    lines = [...lines, ...corners.map((c, i) => ({ from: c, to: corners[(i + 1) % 4], type: "B" as Assignment }))];
    notices.push({ kind: "boundary_added", message: "No paper edge (B) lines were given, so the bounding rectangle was used as the paper." });
  }

  // Collect split parameters for every line.
  const splits: number[][] = lines.map(() => [0, 1]);
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i];
      const b = lines[j];
      const hit = segmentIntersection(a.from, a.to, b.from, b.to, tol);
      if (hit) {
        splits[i].push(hit.t);
        splits[j].push(hit.u);
        continue;
      }
      // Parallel: endpoints of one lying on the other (collinear overlaps, T-junctions).
      for (const [p, q, k] of [[b.from, a, i], [b.to, a, i], [a.from, b, j], [a.to, b, j]] as [Vec, Line, number][]) {
        const pr = projectToLine(p, q.from, q.to);
        if (pr.d < tol && pr.t > 0 && pr.t < 1) splits[k].push(pr.t);
      }
    }
  }

  // Vertex merging via a spatial hash.
  const vertices: Vec[] = [];
  const grid = new Map<string, number[]>();
  const cell = Math.max(tol * 100, 1e-12);
  const key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const vertexId = (p: Vec): number => {
    const cx = Math.floor(p[0] / cell);
    const cy = Math.floor(p[1] / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        for (const id of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (dist(vertices[id], p) < tol * 10) return id;
      }
    vertices.push(p);
    const k = key(p[0], p[1]);
    grid.set(k, [...(grid.get(k) ?? []), vertices.length - 1]);
    return vertices.length - 1;
  };

  const edgeMap = new Map<string, { e: [number, number]; a: Assignment }>();
  lines.forEach((l, i) => {
    const ts = [...new Set(splits[i].map((t) => Math.min(1, Math.max(0, t))))].sort((x, y) => x - y);
    const ids = ts.map((t) => vertexId(t === 0 ? l.from : t === 1 ? l.to : lerp(l.from, l.to, t)));
    for (let k = 0; k + 1 < ids.length; k++) {
      const [u, v] = [ids[k], ids[k + 1]];
      if (u === v) continue;
      const ek = u < v ? `${u},${v}` : `${v},${u}`;
      const prev = edgeMap.get(ek);
      if (!prev) {
        edgeMap.set(ek, { e: u < v ? [u, v] : [v, u], a: l.type });
      } else if (prev.a !== l.type) {
        if ((prev.a === "M" && l.type === "V") || (prev.a === "V" && l.type === "M")) {
          notices.push({
            kind: "conflicting_assignment",
            message: "Two overlapping lines disagree: one is a mountain and one is a valley. Kept the first one.",
            at: lerp(vertices[u], vertices[v], 0.5),
          });
        } else if (ASSIGNMENT_PRIORITY[l.type] > ASSIGNMENT_PRIORITY[prev.a]) {
          prev.a = l.type;
        }
      }
    }
  });

  const edges: [number, number][] = [];
  const assignments: Assignment[] = [];
  for (const { e, a } of edgeMap.values()) {
    edges.push(e);
    assignments.push(a);
  }
  return removeUnusedVertices({ vertices, edges, assignments });
}

function removeUnusedVertices(cp: CreasePattern): CreasePattern {
  const used = new Set(cp.edges.flat());
  const remap = new Map<number, number>();
  const vertices: Vec[] = [];
  cp.vertices.forEach((v, i) => {
    if (used.has(i)) {
      remap.set(i, vertices.length);
      vertices.push(v);
    }
  });
  return { vertices, edges: cp.edges.map(([a, b]) => [remap.get(a)!, remap.get(b)!]), assignments: cp.assignments };
}

/** Neighbors of each vertex sorted counter-clockwise by angle, with the edge index. */
export function vertexStars(cp: CreasePattern): { v: number; e: number; angle: number }[][] {
  const stars: { v: number; e: number; angle: number }[][] = cp.vertices.map(() => []);
  cp.edges.forEach(([a, b], e) => {
    stars[a].push({ v: b, e, angle: angleOf(sub(cp.vertices[b], cp.vertices[a])) });
    stars[b].push({ v: a, e, angle: angleOf(sub(cp.vertices[a], cp.vertices[b])) });
  });
  stars.forEach((s) => s.sort((x, y) => x.angle - y.angle));
  return stars;
}

/**
 * Faces of the planar graph as counter-clockwise vertex loops (the outer face is dropped).
 * Also returns, for each edge, the faces on either side.
 */
export function computeFaces(cp: CreasePattern): { faces: number[][]; edgeFaces: number[][] } {
  const stars = vertexStars(cp);
  const visited = new Set<string>();
  const faces: number[][] = [];
  const faceHalfEdges: [number, number][][] = [];
  for (let u = 0; u < cp.vertices.length; u++) {
    for (const { v: start } of stars[u]) {
      if (visited.has(`${u},${start}`)) continue;
      const loop: number[] = [];
      const halfEdges: [number, number][] = [];
      let [a, b] = [u, start];
      let guard = 0;
      while (!visited.has(`${a},${b}`) && guard++ < 100000) {
        visited.add(`${a},${b}`);
        loop.push(a);
        halfEdges.push([a, b]);
        // At b, arriving from a: turn to the next neighbor clockwise from a (previous in CCW order).
        const star = stars[b];
        const idx = star.findIndex((s) => s.v === a);
        const next = star[(idx - 1 + star.length) % star.length].v;
        [a, b] = [b, next];
      }
      const area = polygonArea(loop.map((i) => cp.vertices[i]));
      if (area > EPS * EPS) {
        faces.push(loop);
        faceHalfEdges.push(halfEdges);
      }
    }
  }
  const edgeIndex = new Map<string, number>();
  cp.edges.forEach(([a, b], i) => {
    edgeIndex.set(`${a},${b}`, i);
    edgeIndex.set(`${b},${a}`, i);
  });
  const edgeFaces: number[][] = cp.edges.map(() => []);
  faceHalfEdges.forEach((hes, f) => hes.forEach(([a, b]) => edgeFaces[edgeIndex.get(`${a},${b}`)!].push(f)));
  return { faces, edgeFaces };
}

/** Parse user input that can be a FOLD object, a FOLD JSON string, or a list of lines. */
export function parsePatternInput(input: { fold?: unknown; lines?: { from: number[]; to: number[]; type?: string }[] }, notices: Notice[] = []): CreasePattern {
  let lines: Line[];
  if (input.fold !== undefined && input.fold !== null && input.fold !== "") {
    const fold = (typeof input.fold === "string" ? JSON.parse(input.fold) : input.fold) as FoldFile;
    lines = foldToLines(fold);
  } else if (input.lines && input.lines.length > 0) {
    lines = input.lines.map((l) => ({ from: [l.from[0], l.from[1]] as Vec, to: [l.to[0], l.to[1]] as Vec, type: normalizeAssignment(l.type) }));
  } else {
    throw new Error("Give the pattern either as `fold` (a FOLD object or JSON string) or as `lines`.");
  }
  return planarize(lines, notices);
}

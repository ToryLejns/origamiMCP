/**
 * Turn a finished packing into a crease pattern.
 *
 * Every region of the packing is a triangle whose sides are tight ("active paths"). Each triangle is filled with
 * a rabbit-ear molecule: ridge creases from the corners to the incenter, and hinge creases perpendicular to the
 * sides at every point where the stick figure branches. Hinges that start nearer a corner bounce off that corner's
 * ridge and continue to the neighbouring side, so they line up across the whole pattern. The paper outside the
 * convex hull of the flaps is folded underneath along the hull.
 */
import { add, dist, dot, normalize, scale, sub, Vec } from "./geometry.js";
import { Packing, PackingDiagnostics } from "./packing.js";
import { CreasePattern, Line, Notice, planarize } from "./pattern.js";

export type Role = "axial" | "ridge" | "hinge" | "boundary";

export interface MoleculeOutput {
  cp: CreasePattern;
  roles: Role[];
  /** For each hinge crease, the tree node it belongs to (where a flap joins). */
  hingeNode: (number | null)[];
  notices: Notice[];
}

function incenter(a: Vec, b: Vec, c: Vec): Vec {
  const la = dist(b, c);
  const lb = dist(a, c);
  const lc = dist(a, b);
  const s = la + lb + lc;
  return [(la * a[0] + lb * b[0] + lc * c[0]) / s, (la * a[1] + lb * b[1] + lc * c[1]) / s];
}

/** Where a ray from p in direction d leaves the unit square. */
function rayToSquare(p: Vec, d: Vec): Vec {
  let t = Infinity;
  if (d[0] > 1e-12) t = Math.min(t, (1 - p[0]) / d[0]);
  if (d[0] < -1e-12) t = Math.min(t, -p[0] / d[0]);
  if (d[1] > 1e-12) t = Math.min(t, (1 - p[1]) / d[1]);
  if (d[1] < -1e-12) t = Math.min(t, -p[1] / d[1]);
  return add(p, scale(d, t));
}

const onPaperEdge = (p: Vec, q: Vec) =>
  [0, 1].some((axis) => [0, 1].some((v) => Math.abs(p[axis] - v) < 1e-9 && Math.abs(q[axis] - v) < 1e-9));

export function buildCreasePattern(pk: Packing, diag: PackingDiagnostics): MoleculeOutput {
  const tree = pk.tree;
  const P = (l: number) => pk.pos.get(l)!;
  type Tagged = Line & { role: Role; node: number | null };
  const lines: Tagged[] = [];
  const push = (from: Vec, to: Vec, role: Role, node: number | null = null) => {
    if (dist(from, to) > 1e-10) lines.push({ from, to, type: role === "boundary" ? "B" : "U", role, node });
  };

  // Paper edge
  const sq: Vec[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  sq.forEach((p, i) => push(p, sq[(i + 1) % 4], "boundary"));

  // Interior nodes along a path between two leaves, with distances (in paper units) from the first leaf.
  const pathPoints = (a: number, b: number) =>
    tree
      .pathWithDistances(a, b)
      .slice(1, -1)
      .map(({ node, d }) => ({ node, s: pk.m * d }));

  for (const face of diag.faces) {
    const [ia, ib, ic] = face;
    const corners = [ia, ib, ic];
    const I = incenter(P(ia), P(ib), P(ic));
    for (let k = 0; k < 3; k++) {
      const p = corners[k];
      const q = corners[(k + 1) % 3];
      const r = corners[(k + 2) % 3];
      const [pp, pq, pr] = [P(p), P(q), P(r)];
      push(pp, pq, "axial");
      push(pp, I, "ridge");
      const side = dist(pp, pq);
      const tP = (side + dist(pp, pr) - dist(pq, pr)) / 2; // tangency distance from p
      const tQ = side - tP;
      const dir = normalize(sub(pq, pp));
      for (const { node, s } of pathPoints(p, q)) {
        const H = add(pp, scale(dir, s));
        const tol = 1e-9;
        if (Math.abs(s - tP) < tol) {
          push(H, I, "hinge", node);
        } else if (s < tP) {
          // Bounce off p's ridge.
          const ridge = normalize(sub(I, pp));
          const cosHalf = dot(ridge, dir);
          push(H, add(pp, scale(ridge, s / cosHalf)), "hinge", node);
        } else {
          const sq2 = side - s;
          if (sq2 < tQ) {
            const ridge = normalize(sub(I, pq));
            const cosHalf = dot(ridge, scale(dir, -1));
            push(H, add(pq, scale(ridge, sq2 / cosHalf)), "hinge", node);
          }
        }
      }
    }
  }

  // Hull edges: fold the outside paper under, continuing hinges straight out to the paper edge.
  const hull = diag.hull;
  const centroid: Vec = [hull.reduce((s, l) => s + P(l)[0], 0) / hull.length, hull.reduce((s, l) => s + P(l)[1], 0) / hull.length];
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length];
    const [pa, pb] = [P(a), P(b)];
    if (onPaperEdge(pa, pb)) return;
    push(pa, pb, "axial");
    const dir = normalize(sub(pb, pa));
    let nrm: Vec = [dir[1], -dir[0]];
    if (dot(nrm, sub(pa, centroid)) < 0) nrm = scale(nrm, -1);
    for (const { node, s } of pathPoints(a, b)) {
      const H = add(pa, scale(dir, s));
      push(H, rayToSquare(H, nrm), "hinge", node);
    }
  });

  const notices: Notice[] = [];
  for (const l of hull) {
    const p = P(l);
    const onEdge = p[0] < 1e-9 || p[1] < 1e-9 || p[0] > 1 - 1e-9 || p[1] > 1 - 1e-9;
    if (!onEdge) notices.push({ kind: "hull_leaf_inside", message: `Flap "${tree.nodes[l].label}" sits on the outline of the design but not on the paper edge.`, at: p });
  }

  const cp = planarize(lines, notices);
  // Recover the role of each planarized edge from the line it lies on.
  const roles: Role[] = [];
  const hingeNode: (number | null)[] = [];
  cp.edges.forEach(([u, v]) => {
    const mid: Vec = [(cp.vertices[u][0] + cp.vertices[v][0]) / 2, (cp.vertices[u][1] + cp.vertices[v][1]) / 2];
    let best: Tagged | null = null;
    let bestD = Infinity;
    for (const l of lines) {
      const ab = sub(l.to, l.from);
      const t = Math.max(0, Math.min(1, dot(sub(mid, l.from), ab) / dot(ab, ab)));
      const d = dist(mid, add(l.from, scale(ab, t)));
      if (d < bestD - 1e-12 || (Math.abs(d - bestD) < 1e-12 && best && rolePriority(l.role) > rolePriority(best.role))) {
        bestD = d;
        best = l;
      }
    }
    roles.push(best!.role);
    hingeNode.push(best!.node);
  });
  return { cp, roles, hingeNode, notices };
}

function rolePriority(r: Role): number {
  return { boundary: 3, axial: 2, ridge: 1, hinge: 0 }[r];
}

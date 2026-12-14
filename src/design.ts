/** Tree-method design pipeline: stick figure → packing → crease pattern → mountain/valley → check. */
import { assignMountainValley } from "./assign.js";
import { checkPattern, CheckResult } from "./check.js";
import { buildCreasePattern, Role } from "./molecules.js";
import { pack, Packing, PackingDiagnostics } from "./packing.js";
import { CreasePattern } from "./pattern.js";
import { Tree, TreeNodeInput } from "./tree.js";

export interface DesignInput {
  nodes: TreeNodeInput[];
  /** Pairs of flap ids to place as mirror images (left/right). Unpaired flaps go on the centre line. */
  mirrorPairs?: [string, string][];
  /** Number of random starts for the optimizer. */
  restarts?: number;
}

export interface FlapReport {
  id: string;
  label: string;
  requested: number;
  actual: number;
  position: [number, number];
}

export interface DesignResult {
  ok: boolean;
  message: string;
  tree: Tree;
  packing: Packing;
  diagnostics: PackingDiagnostics;
  cp: CreasePattern;
  roles: Role[];
  check: CheckResult;
  flaps: FlapReport[];
  stubs: number;
  /** Paper side length divided by one unit of flap length. */
  scale: number;
}

export function designFromTree(input: DesignInput): DesignResult {
  const tree = Tree.fromInput(input.nodes);
  const idToNode = new Map(tree.nodes.map((n, i) => [n.id, i]));
  const mirrorPairs = (input.mirrorPairs ?? []).map(([a, b]) => {
    const ia = idToNode.get(a);
    const ib = idToNode.get(b);
    if (ia === undefined || ib === undefined) throw new Error(`Mirror pair [${a}, ${b}] names a node that does not exist.`);
    if (tree.degree(ia) !== 1 || tree.degree(ib) !== 1) throw new Error(`Mirror pair [${a}, ${b}] must name two flaps (end points).`);
    return [ia, ib] as [number, number];
  });

  // Try a few seeds; prefer a symmetric result when mirror pairs are given.
  let best: DesignResult | null = null;
  const attempts: { seed: number; pairs: [number, number][] }[] = [];
  for (const seed of [1, 2, 3, 4]) attempts.push({ seed, pairs: mirrorPairs });
  if (mirrorPairs.length) for (const seed of [1, 2, 3]) attempts.push({ seed, pairs: [] });
  let successes = 0;
  for (const { seed, pairs } of attempts) {
    {
      if (successes >= 2 || (best?.ok && pairs.length === 0 && mirrorPairs.length)) break;
      const r = pack(tree, { seed, restarts: input.restarts ?? 20, mirrorPairs: pairs });
      if (!r.ok) continue;
      const built = buildCreasePattern(r.packing, r.diagnostics);
      const prefer = built.roles.map((role) => (role === "axial" ? "V" : "M") as "M" | "V");
      const mv = assignMountainValley(built.cp, prefer);
      const cp: CreasePattern = { ...built.cp, assignments: mv.assignments };
      const check = checkPattern(cp, built.notices);
      const pk = r.packing;
      const originalLeaves = tree.leaves();
      const flaps: FlapReport[] = originalLeaves.map((l) => {
        const parent = tree.neighbors(l)[0].to;
        return {
          id: tree.nodes[l].id,
          label: tree.nodes[l].label,
          requested: tree.edges[tree.neighbors(l)[0].edge].length,
          actual: pk.tree.distancesFrom(l)[parent],
          position: pk.pos.get(l)!,
        };
      });
      const result: DesignResult = {
        ok: check.flatFoldable && mv.ok,
        message: check.flatFoldable && mv.ok ? "Design complete." : !mv.ok ? "Could not find a mountain/valley assignment." : check.summary,
        tree,
        packing: pk,
        diagnostics: r.diagnostics,
        cp,
        roles: built.roles,
        check,
        flaps,
        stubs: pk.tree.leaves().length - originalLeaves.length,
        scale: pk.m,
      };
      const score = (r: DesignResult) => (r.ok ? 1000 : 0) + r.scale * (mirrorPairs.length && isSymmetric(r, mirrorPairs) ? 1.25 : 1);
      const better = !best || score(result) > score(best);
      if (better) best = result;
      if (result.ok) successes++;
    }
  }
  if (!best) throw new Error("Could not pack this stick figure onto the square. Try fewer flaps or less extreme length differences.");
  return best;
}

function isSymmetric(r: DesignResult, pairs: [number, number][]): boolean {
  return pairs.every(([a, b]) => {
    const pa = r.packing.pos.get(a)!;
    const pb = r.packing.pos.get(b)!;
    return Math.abs(pa[0] + pb[0] - 1) < 1e-6 && Math.abs(pa[1] - pb[1]) < 1e-6;
  });
}

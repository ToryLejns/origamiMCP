/**
 * Stick-figure trees for the tree method of origami design.
 *
 * A design is described as a tree: every edge has a length, and every end point (leaf) becomes a flap
 * of the folded base, such as a leg, wing, head or tail. Internal nodes are where flaps join the body.
 */

export interface TreeNodeInput {
  id: string;
  /** Node this one hangs from. Exactly one node (the root) has no parent. */
  parent?: string;
  /** Length of the edge from this node to its parent. */
  length?: number;
  /** Human-readable name, such as "left front leg". */
  label?: string;
}

export interface TreeNode {
  id: string;
  label: string;
  /** Marks nodes the designer added (stubs) rather than the person. */
  synthetic: boolean;
}

export interface TreeEdge {
  a: number;
  b: number;
  length: number;
  /** Edges added by the designer can change length during optimization. */
  synthetic: boolean;
}

export class Tree {
  nodes: TreeNode[] = [];
  edges: TreeEdge[] = [];
  /** Index of the node the person gave without a parent. */
  root = 0;
  private adjacency: { to: number; edge: number }[][] = [];

  static fromInput(input: TreeNodeInput[]): Tree {
    const t = new Tree();
    const ids = new Map<string, number>();
    for (const n of input) {
      if (ids.has(n.id)) throw new Error(`Node id "${n.id}" is used twice.`);
      ids.set(n.id, t.addNode(n.id, n.label ?? n.id));
    }
    const roots = input.filter((n) => !n.parent);
    if (roots.length !== 1) throw new Error(`The tree needs exactly one root node without a parent; found ${roots.length}.`);
    t.root = ids.get(roots[0].id)!;
    for (const n of input) {
      if (!n.parent) continue;
      const p = ids.get(n.parent);
      if (p === undefined) throw new Error(`Node "${n.id}" has parent "${n.parent}", which does not exist.`);
      const length = n.length ?? 1;
      if (!(length > 0)) throw new Error(`Node "${n.id}" needs a positive length.`);
      t.addEdge(ids.get(n.id)!, p, length);
    }
    // Connected check
    const seen = new Set([0]);
    const stack = [0];
    while (stack.length) for (const { to } of t.adjacency[stack.pop()!]) if (!seen.has(to)) (seen.add(to), stack.push(to));
    if (seen.size !== t.nodes.length) throw new Error("The tree is not connected; check the parent links for a loop.");
    if (t.leaves().length < 3) throw new Error("A design needs at least 3 flaps (end points of the stick figure).");
    return t;
  }

  addNode(id: string, label: string, synthetic = false): number {
    this.nodes.push({ id, label, synthetic });
    this.adjacency.push([]);
    return this.nodes.length - 1;
  }

  addEdge(a: number, b: number, length: number, synthetic = false): number {
    this.edges.push({ a, b, length, synthetic });
    const e = this.edges.length - 1;
    this.adjacency[a].push({ to: b, edge: e });
    this.adjacency[b].push({ to: a, edge: e });
    return e;
  }

  degree(n: number): number {
    return this.adjacency[n].length;
  }

  leaves(): number[] {
    return this.nodes.map((_, i) => i).filter((i) => this.degree(i) === 1);
  }

  neighbors(n: number) {
    return this.adjacency[n];
  }

  /** Path from a to b as a list of node indices. */
  path(a: number, b: number): number[] {
    const prev = new Map<number, number>([[a, -1]]);
    const queue = [a];
    while (queue.length) {
      const x = queue.shift()!;
      if (x === b) break;
      for (const { to } of this.adjacency[x]) if (!prev.has(to)) (prev.set(to, x), queue.push(to));
    }
    const out: number[] = [];
    for (let x = b; x !== -1; x = prev.get(x)!) out.push(x);
    return out.reverse();
  }

  /** Distances from node a to every node. */
  distancesFrom(a: number): number[] {
    const d = this.nodes.map(() => Infinity);
    d[a] = 0;
    const stack = [a];
    while (stack.length) {
      const x = stack.pop()!;
      for (const { to, edge } of this.adjacency[x]) if (d[to] === Infinity) (d[to] = d[x] + this.edges[edge].length, stack.push(to));
    }
    return d;
  }

  /** Nodes on the path from a to b with their distance from a. */
  pathWithDistances(a: number, b: number): { node: number; d: number }[] {
    const p = this.path(a, b);
    const out = [{ node: p[0], d: 0 }];
    for (let i = 1; i < p.length; i++) {
      const e = this.adjacency[p[i - 1]].find((x) => x.to === p[i])!.edge;
      out.push({ node: p[i], d: out[i - 1].d + this.edges[e].length });
    }
    return out;
  }

  /**
   * Split edge e at distance t from its endpoint `a`, returning the new node.
   * Used to attach stubs partway along an edge.
   */
  splitEdge(e: number, t: number, id: string): number {
    const edge = this.edges[e];
    const { a, b, length } = edge;
    const mid = this.addNode(id, id, true);
    // Re-point the existing edge a—b to a—mid
    edge.b = mid;
    edge.length = t;
    this.adjacency[b] = this.adjacency[b].filter((x) => x.edge !== e);
    this.adjacency[mid].push({ to: a, edge: e });
    const ai = this.adjacency[a].find((x) => x.edge === e)!;
    ai.to = mid;
    this.addEdge(mid, b, length - t, edge.synthetic);
    return mid;
  }

  clone(): Tree {
    const t = new Tree();
    t.nodes = this.nodes.map((n) => ({ ...n }));
    t.edges = this.edges.map((e) => ({ ...e }));
    t.adjacency = this.adjacency.map((l) => l.map((x) => ({ ...x })));
    t.root = this.root;
    return t;
  }
}

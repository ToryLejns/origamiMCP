import { describe, it, expect } from "vitest";
import { designFromTree } from "../src/design.js";
import { checkPattern } from "../src/check.js";

const lizard = {
  nodes: [
    { id: "front" },
    { id: "head", parent: "front", length: 1 },
    { id: "fl", parent: "front", length: 1 },
    { id: "fr", parent: "front", length: 1 },
    { id: "back", parent: "front", length: 1 },
    { id: "bl", parent: "back", length: 1 },
    { id: "br", parent: "back", length: 1 },
    { id: "tail", parent: "back", length: 1.5 },
  ],
  mirrorPairs: [["fl", "fr"], ["bl", "br"]] as [string, string][],
};

describe("tree method design", () => {
  it("designs a symmetric lizard that passes the checker", () => {
    const r = designFromTree(lizard);
    expect(r.ok).toBe(true);
    expect(checkPattern(r.cp).flatFoldable).toBe(true);
    const pos = Object.fromEntries(r.flaps.map((f) => [f.id, f.position]));
    expect(pos.fl[0] + pos.fr[0]).toBeCloseTo(1, 6);
    expect(pos.fl[1]).toBeCloseTo(pos.fr[1], 6);
    expect(pos.head[0]).toBeCloseTo(0.5, 6);
    expect(r.cp.assignments.every((a) => a !== "U")).toBe(true);
  }, 60000);

  it("packs a four-flap star like the classic bird base proportions", () => {
    const r = designFromTree({ nodes: [{ id: "c" }, ...["a", "b", "d", "e"].map((id) => ({ id, parent: "c", length: 1 }))] });
    expect(r.ok).toBe(true);
    expect(r.scale).toBeCloseTo(0.5, 3);
  }, 60000);

  it("rejects trees that are not trees", () => {
    expect(() => designFromTree({ nodes: [{ id: "a" }, { id: "b" }] })).toThrow(/root/);
  });
});

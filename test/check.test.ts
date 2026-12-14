import { describe, it, expect } from "vitest";
import { planarize, computeFaces, Line, patternToFold, parsePatternInput } from "../src/pattern.js";
import { checkPattern } from "../src/check.js";
import { EXAMPLES, getExample } from "../src/examples.js";
import { computeFoldedState } from "../src/folded.js";

const check = (lines: Line[]) => {
  const notices: any[] = [];
  const cp = planarize(lines, notices);
  return { cp, result: checkPattern(cp, notices) };
};

describe("planarize", () => {
  it("splits crossing diagonals at the centre", () => {
    const { cp } = check(getExample("waterbomb_base")!.lines());
    // 4 corners + centre + 2 midline ends
    expect(cp.vertices.length).toBe(7);
    // 4 boundary pieces become 6 (two sides split by the midline), 4 diagonal halves, 2 midline halves
    expect(cp.edges.length).toBe(12);
  });
  it("finds all faces of the waterbomb base", () => {
    const { cp } = check(getExample("waterbomb_base")!.lines());
    expect(computeFaces(cp).faces.length).toBe(6);
  });
  it("adds a boundary when none is given", () => {
    const notices: any[] = [];
    const cp = planarize([{ from: [0, 0], to: [1, 1], type: "V" }], notices);
    expect(notices.some((n) => n.kind === "boundary_added")).toBe(true);
    expect(cp.assignments.filter((a) => a === "B").length).toBe(4);
  });
});

describe("checkPattern", () => {
  for (const ex of EXAMPLES.filter((e) => !e.name.startsWith("invalid"))) {
    it(`${ex.title} is flat-foldable`, () => {
      const { result } = check(ex.lines());
      expect(result.issues.filter((i) => i.severity === "error")).toEqual([]);
      expect(result.flatFoldable).toBe(true);
    });
  }
  it("flags Maekawa when every crease is a valley", () => {
    const { result } = check(getExample("invalid_all_creases")!.lines());
    expect(result.flatFoldable).toBe(false);
    expect(result.issues.some((i) => i.rule === "maekawa")).toBe(true);
  });
  it("flags Kawasaki for a skewed vertex", () => {
    const { result } = check([
      { from: [0, 0], to: [1, 1], type: "V" },
      { from: [1, 0], to: [0, 1], type: "V" },
      { from: [0, 0.3], to: [0.5, 0.5], type: "M" },
      { from: [0.5, 0.5], to: [1, 0.5], type: "M" },
    ]);
    expect(result.issues.some((i) => i.rule === "kawasaki")).toBe(true);
  });
  it("flags a crease that stops mid-paper", () => {
    const { result } = check([{ from: [0, 0.5], to: [0.5, 0.5], type: "V" }, { from: [0,0],to:[1,1],type:"F"}, {from:[0,0],to:[1,0],type:"B"},{from:[1,0],to:[1,1],type:"B"},{from:[1,1],to:[0,1],type:"B"},{from:[0,1],to:[0,0],type:"B"}]);
    expect(result.issues.some((i) => i.rule === "dangling_crease")).toBe(true);
  });
  it("flags big-little-big", () => {
    // degree-4 vertex with sectors 30, 150, 150, 30... use 60/120 bird-foot: smallest sector bounded by same type
    const c: [number, number] = [0.5, 0.5];
    const ray = (deg: number): [number, number] => {
      const r = (deg * Math.PI) / 180;
      const k = 0.5 / Math.max(Math.abs(Math.cos(r)), Math.abs(Math.sin(r)));
      return [0.5 + Math.cos(r) * k, 0.5 + Math.sin(r) * k];
    };
    // angles 0, 40, 180, 220 -> sectors 40,140,40,140 ; small sector between 0 and 40 both M
    const { result } = check([
      { from: c, to: ray(0), type: "M" },
      { from: c, to: ray(40), type: "M" },
      { from: c, to: ray(180), type: "M" },
      { from: c, to: ray(220), type: "V" },
    ]);
    expect(result.issues.some((i) => i.rule === "big_little_big")).toBe(true);
  });
  it("accepts FOLD input and round-trips", () => {
    const { cp } = check(getExample("preliminary_base")!.lines());
    const fold = patternToFold(cp);
    const cp2 = parsePatternInput({ fold: JSON.stringify(fold) });
    expect(checkPattern(cp2).flatFoldable).toBe(true);
  });
});

describe("folded state", () => {
  it("book fold halves the width", () => {
    const { cp } = check(getExample("book_fold")!.lines());
    const st = computeFoldedState(cp);
    expect(st.consistent).toBe(true);
    expect(st.faceUp.filter(Boolean).length).toBe(1);
  });
});

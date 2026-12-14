import { describe, it, expect } from "vitest";
import { planarize } from "../src/pattern.js";
import { getExample } from "../src/examples.js";
import { buildInstructions, creaseLines, describePoint } from "../src/instructions.js";

describe("instructions", () => {
  it("joins split creases back into full lines", () => {
    const cp = planarize(getExample("waterbomb_base")!.lines());
    expect(creaseLines(cp).length).toBe(3);
  });
  it("writes precrease steps then a collapse", () => {
    const cp = planarize(getExample("waterbomb_base")!.lines());
    const steps = buildInstructions(cp, { paperSize: 15 });
    expect(steps[0].title).toBe("Get ready");
    expect(steps.at(-1)!.kind).toBe("collapse");
    expect(steps.filter((s) => s.kind === "precrease").flatMap((s) => s.lines).length).toBe(3);
    expect(steps.map((s) => s.text).join(" ")).toMatch(/top-left corner/);
  });
  it("describes points with simple fractions", () => {
    expect(describePoint([0.25, 0], 20)).toBe("1/4 of the way along the top edge from the left");
    expect(describePoint([0.5, 0.5], 20)).toBe("the centre of the paper");
    expect(describePoint([0.123, 0.4567], 20)).toBe("the point 2.5 cm from the left edge and 9.1 cm from the top edge");
  });
});

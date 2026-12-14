/** Classic crease patterns on a unit square, used as examples and test fixtures. */
import { Line } from "./pattern.js";
import { Vec } from "./geometry.js";

const SQUARE: Vec[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const boundary = (): Line[] => SQUARE.map((p, i) => ({ from: p, to: SQUARE[(i + 1) % 4], type: "B" }));
const L = (from: Vec, to: Vec, type: Line["type"]): Line => ({ from, to, type });

const T = Math.tan(Math.PI / 8); // tan 22.5°

export interface Example {
  name: string;
  title: string;
  description: string;
  lines: () => Line[];
}

export const EXAMPLES: Example[] = [
  {
    name: "book_fold",
    title: "Book fold",
    description: "The paper folded in half edge to edge with one valley fold.",
    lines: () => [...boundary(), L([0.5, 0], [0.5, 1], "V")],
  },
  {
    name: "waterbomb_base",
    title: "Waterbomb base",
    description: "Both diagonals as valleys and one midline as a mountain; collapses into a triangle.",
    lines: () => [...boundary(), L([0, 0], [1, 1], "V"), L([1, 0], [0, 1], "V"), L([0, 0.5], [1, 0.5], "M")],
  },
  {
    name: "preliminary_base",
    title: "Preliminary base (square base)",
    description: "Both midlines as valleys and one diagonal as a mountain; collapses into a small square.",
    lines: () => [...boundary(), L([0.5, 0], [0.5, 1], "V"), L([0, 0.5], [1, 0.5], "V"), L([0, 0], [1, 1], "M")],
  },
  {
    name: "kite_base",
    title: "Kite base",
    description: "Two edges folded to the diagonal, giving a kite shape.",
    lines: () => [...boundary(), L([0, 0], [1, T], "V"), L([0, 0], [T, 1], "V")],
  },
  {
    name: "invalid_all_creases",
    title: "Broken example: every crease valley",
    description: "Diagonals and midlines all as valleys. Fails Maekawa's theorem at the centre; useful for seeing what an error report looks like.",
    lines: () => [
      ...boundary(),
      L([0, 0], [1, 1], "V"),
      L([1, 0], [0, 1], "V"),
      L([0, 0.5], [1, 0.5], "V"),
      L([0.5, 0], [0.5, 1], "V"),
    ],
  },
];

export function getExample(name: string): Example | undefined {
  return EXAMPLES.find((e) => e.name === name);
}

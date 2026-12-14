import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkPattern, CheckResult } from "./check.js";
import { EXAMPLES, getExample } from "./examples.js";
import { computeFoldedState, foldedPolygons } from "./folded.js";
import { round, Vec } from "./geometry.js";
import { CreasePattern, Notice, parsePatternInput, patternToFold, planarize, computeFaces } from "./pattern.js";
import { creasePatternSvg, flapMapSvg, foldedSvg, instructionSheetSvg, stickFigureSvg, svgToPngBase64 } from "./render.js";
import { buildInstructions } from "./instructions.js";
import { designFromTree, DesignResult } from "./design.js";

export const VERSION = "0.1.0";

const INSTRUCTIONS = `Origami tools: design new origami models, check crease patterns, and write folding instructions.
Use these tools for ANY request about origami or paper folding, even when the person does not mention the tools: designing a model of an animal, figure or object ("make me an origami dragon", "how could I fold a deer?"), checking whether a crease pattern folds flat, drawing a crease pattern, or explaining how to fold something.
Do not invent crease patterns or folding steps from memory: build them with these tools, which compute real geometry and verify it.
Typical flow: origami_design (from a description) → show the images → origami_folding_instructions with the FOLD data it returns.
Crease patterns use the FOLD format (https://github.com/edemaine/fold) or a simple list of lines.
Line types: M = mountain, V = valley, B = paper edge, F = flat/reference line (not folded), U = unassigned.
Coordinates are usually on a unit square from (0,0) to (1,1), with y pointing down. If no B lines are given, the bounding rectangle is used as the paper.
When showing results to a person, explain problems in plain language and point to the numbered markers in the image.`;

const lineSchema = z.object({
  from: z.tuple([z.number(), z.number()]).describe("Start point [x, y]"),
  to: z.tuple([z.number(), z.number()]).describe("End point [x, y]"),
  type: z.enum(["M", "V", "B", "F", "U"]).optional().describe("M mountain, V valley, B paper edge, F flat, U unassigned (default)"),
});

const patternInput = {
  fold: z
    .union([z.string(), z.record(z.string(), z.any())])
    .optional()
    .describe("Crease pattern in FOLD format, as an object or a JSON string. Needs vertices_coords, edges_vertices and ideally edges_assignment."),
  lines: z.array(lineSchema).optional().describe("Alternative to `fold`: the crease pattern as a list of lines. Crossing lines are split automatically."),
};

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

function image(svg: string): Content {
  return { type: "image", data: svgToPngBase64(svg), mimeType: "image/png" };
}

function formatReport(result: CheckResult): string {
  const s = result.stats;
  const lines = [
    result.summary,
    "",
    `Pattern: ${s.creases} creases (${s.mountains} mountain, ${s.valleys} valley${s.unassigned ? `, ${s.unassigned} unassigned` : ""}), ${s.interiorVertices} interior vertices, ${s.faces} faces.`,
  ];
  const errors = result.issues.filter((i) => i.severity === "error");
  if (errors.length) {
    lines.push("", "Problems (numbers match the orange markers on the image):");
    errors.forEach((e, i) => lines.push(`${i + 1}. [${e.rule}] ${e.message}`));
  }
  const other = result.issues.filter((i) => i.severity !== "error");
  if (other.length) {
    lines.push("", "Notes:");
    other.forEach((e) => lines.push(`- ${e.message}`));
  }
  return lines.join("\n");
}

function previews(cp: CreasePattern, result: CheckResult | null, title: string): Content[] {
  const out: Content[] = [image(creasePatternSvg(cp, { issues: result?.issues, title: `${title}: crease pattern` }))];
  const state = computeFoldedState(cp);
  if (state.consistent && state.faces.length > 0) {
    out.push(image(foldedSvg(foldedPolygons(cp, state), state.faceUp, { title: `${title}: folded shape` })));
  }
  return out;
}

function errorResult(err: unknown) {
  return { isError: true, content: [{ type: "text" as const, text: `Could not read the pattern: ${err instanceof Error ? err.message : String(err)}` }] };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "origami-mcp", version: VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "origami_check_pattern",
    {
      title: "Check a crease pattern",
      description:
        "Use when someone shares an origami crease pattern (CP) or asks whether a pattern or fold will work. Checks whether the crease pattern can fold flat. Tests every vertex against Maekawa's theorem, Kawasaki's theorem and the big-little-big lemma, finds creases that stop mid-paper, and checks that the folded geometry is consistent. Returns a plain-language report, an image of the pattern with numbered problem markers, and a preview of the folded shape when it folds.",
      inputSchema: { ...patternInput, include_images: z.boolean().optional().describe("Return images (default true)") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ fold, lines, include_images }) => {
      try {
        const notices: Notice[] = [];
        const cp = parsePatternInput({ fold, lines }, notices);
        const result = checkPattern(cp, notices);
        const content: Content[] = [{ type: "text", text: formatReport(result) }];
        if (include_images !== false) content.push(...previews(cp, result, "Your pattern"));
        content.push({ type: "text", text: `Machine-readable result:\n${JSON.stringify({ flatFoldable: result.flatFoldable, stats: result.stats, issues: result.issues.map((i) => ({ ...i, at: i.at?.map((x) => round(x, 6)) })) })}` });
        return { content };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "origami_draw_pattern",
    {
      title: "Draw a crease pattern",
      description:
        "Use when someone wants to see an origami crease pattern. Draws it as an image (mountains red dash-dot, valleys blue dashed) and, when it folds consistently, a preview of the folded shape. Also returns the cleaned-up pattern in FOLD format.",
      inputSchema: { ...patternInput, title: z.string().optional().describe("Title shown on the image") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ fold, lines, title }) => {
      try {
        const cp = parsePatternInput({ fold, lines });
        const content: Content[] = previews(cp, null, title ?? "Pattern");
        content.push({ type: "text", text: `FOLD:\n${JSON.stringify(patternToFold(cp, title, computeFaces(cp).faces))}` });
        return { content };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "origami_list_examples",
    {
      title: "List example patterns",
      description: "Use when someone asks about classic origami bases (waterbomb, preliminary/square base, kite, book fold) or wants an example to try. Lists the built-in example crease patterns (classic bases and a deliberately broken one) that can be loaded with origami_get_example.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({
      content: [{ type: "text", text: EXAMPLES.map((e) => `- ${e.name}: ${e.title}. ${e.description}`).join("\n") }],
    }),
  );

  server.registerTool(
    "origami_get_example",
    {
      title: "Get an example pattern",
      description: "Load a classic origami base (waterbomb base, preliminary base, kite base, book fold) by name. Returns its image, folded preview, and FOLD data that can be passed to other tools.",
      inputSchema: { name: z.enum(EXAMPLES.map((e) => e.name) as [string, ...string[]]).describe("Example name from list_examples") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name }) => {
      const ex = getExample(name)!;
      const cp = planarize(ex.lines());
      const fold = patternToFold(cp, ex.title, computeFaces(cp).faces);
      return {
        content: [{ type: "text", text: `${ex.title}: ${ex.description}` }, ...previews(cp, null, ex.title), { type: "text", text: `FOLD:\n${JSON.stringify(fold)}` }],
      };
    },
  );

  server.registerTool(
    "origami_design",
    {
      title: "Design origami from a description",
      description: DESIGN_DESCRIPTION,
      inputSchema: {
        name: z.string().describe("Name of the subject, such as 'deer'"),
        nodes: z
          .array(
            z.object({
              id: z.string().describe("Short unique id, such as 'head' or 'left_front_leg'"),
              parent: z.string().optional().describe("Id of the node this one hangs from. Leave out for exactly one root node (usually the body centre)."),
              length: z.number().positive().optional().describe("Length of the segment from this node to its parent, in any unit (only ratios matter). Default 1."),
              label: z.string().optional().describe("Readable name shown on images, such as 'left front leg'"),
            }),
          )
          .min(4)
          .describe("The stick figure as a tree. End points (nodes with nothing hanging from them) become flaps."),
        mirror_pairs: z
          .array(z.tuple([z.string(), z.string()]))
          .optional()
          .describe("Pairs of flap ids that should be left/right mirror images, such as [['left_wing','right_wing']]. Unpaired flaps are placed on the centre line. Strongly recommended for animals."),
        paper_size_cm: z.number().positive().optional().describe("Side of the square paper in cm, used to report real flap sizes. Default 25."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name, nodes, mirror_pairs, paper_size_cm }) => {
      try {
        const r = designFromTree({ nodes, mirrorPairs: mirror_pairs });
        return { content: designContent(r, name, paper_size_cm ?? 25) };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: `Could not design this: ${err instanceof Error ? err.message : String(err)}` }] };
      }
    },
  );

  server.registerTool(
    "origami_folding_instructions",
    {
      title: "Folding instructions for a crease pattern",
      description:
        "Use whenever someone asks how to fold an origami model or pattern, wants folding steps, diagrams or instructions. Turns a crease pattern into step-by-step folding instructions using the precrease-and-collapse method: each crease line is made one at a time, in an order where every line starts and ends at the paper edge or at a crease already made, with measurements for a given paper size; then the paper is collapsed. Returns numbered steps and diagram sheets. Works for any pattern, including ones from origami_design (pass its FOLD data).",
      inputSchema: {
        ...patternInput,
        paper_size_cm: z.number().positive().optional().describe("Side of the square paper in cm, used for measurements. Default 25."),
        title: z.string().optional().describe("Model name for the diagram sheets"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ fold, lines, paper_size_cm, title }) => {
      try {
        const notices: Notice[] = [];
        const cp = parsePatternInput({ fold, lines }, notices);
        const result = checkPattern(cp, notices);
        const size = paper_size_cm ?? 25;
        const steps = buildInstructions(cp, { paperSize: size });
        const state = computeFoldedState(cp);
        const folded = state.consistent ? foldedPolygons(cp, state) : null;
        const content: Content[] = [];
        const warn = result.flatFoldable ? "" : `Warning: this pattern does not fold flat (${result.summary}). The steps below make the creases, but the final collapse will not lie flat.\n\n`;
        content.push({ type: "text", text: warn + steps.map((s) => `Step ${s.number}: ${s.title}\n${s.text}`).join("\n\n") });
        // Diagram pages of up to 12 panels.
        const doneBefore: { from: Vec; to: Vec; type: string }[][] = [];
        const acc: { from: Vec; to: Vec; type: string }[] = [];
        for (const s of steps) {
          doneBefore.push([...acc]);
          acc.push(...s.lines);
        }
        const drawn = steps.filter((s) => s.number > 1);
        const perPage = 12;
        for (let p = 0; p * perPage < drawn.length; p++) {
          const chunk = drawn.slice(p * perPage, (p + 1) * perPage);
          const pages = Math.ceil(drawn.length / perPage);
          content.push(image(instructionSheetSvg(chunk, chunk.map((s) => doneBefore[s.number - 1]), folded, { title: `${title ?? "Folding diagrams"}${pages > 1 ? ` (page ${p + 1} of ${pages})` : ""}` })));
        }
        return { content };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerPrompt(
    "design_origami",
    {
      title: "Design origami from a description",
      description: "Turn a description of a subject (an animal, figure, etc.) into an origami crease pattern.",
      argsSchema: { subject: z.string().describe("What to fold, for example 'a deer with antlers'") },
    },
    ({ subject }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Design an origami model of: ${subject}.

1. Imagine the subject as a stick figure. List every pointed part that needs its own flap (head, each leg, each wing, tail, horns, antlers...).
2. Build a tree: one root at the body centre, extra internal nodes where groups of flaps meet (shoulders, hips, neck), and a length for every segment relative to the others.
3. Pair left/right parts with mirror_pairs.
4. Call origami_design. Show me the stick figure, the flap layout and the crease pattern, explain in plain language how the base forms the subject, and mention any flap that came out longer than asked.`,
          },
        },
      ],
    }),
  );

  return server;
}

const DESIGN_DESCRIPTION = `Use this whenever someone asks to design, create, invent or make origami of anything (an animal, insect, bird, person, creature or object), e.g. "make an origami lizard", "design a crane with long legs", "how would I fold a deer?". Do not design origami from memory; call this tool.
Designs a new origami base from a stick figure using the tree method (circle/river packing, as in Robert Lang's TreeMaker).
Turn the person's description into a tree first:
- Every pointed part becomes a flap (a node with nothing hanging from it): head, legs, wings, tail, horns, antlers, fins.
- Put the root at the body centre, and add internal nodes where groups of flaps meet (neck, shoulders, hips).
- Lengths are relative: a leg twice as long as the head gets twice the length. The body segment between shoulders and hips is an edge too.
- Use mirror_pairs for left/right parts so the design is symmetric.
Example (lizard): body_front (root); head → body_front 1; left_front_leg → body_front 1; right_front_leg → body_front 1; body_back → body_front 1.5; left_back_leg → body_back 1; right_back_leg → body_back 1; tail → body_back 2; mirror_pairs [[left_front_leg,right_front_leg],[left_back_leg,right_back_leg]].
The server finds the most efficient arrangement of flaps on the square, adds small helper flaps where needed, generates every crease (rabbit-ear molecules with hinges), assigns mountains and valleys, and verifies the result with the flat-foldability checker. Returns a stick-figure picture, the flap layout, the crease pattern, a size table and FOLD data.`;

function designContent(r: DesignResult, name: string, paper: number): Content[] {
  const pk = r.packing;
  const unit = r.scale * paper;
  const rows = r.flaps.map((f) => {
    const longer = f.actual > f.requested * 1.001;
    return `| ${f.label} | ${(f.actual * unit).toFixed(1)} cm | ${longer ? `longer than asked (${(f.requested * unit).toFixed(1)} cm); fold the extra length inside` : "as asked"} |`;
  });
  const text = [
    r.ok ? `Designed a crease pattern for: ${name}.` : `Designed a crease pattern for ${name}, but it did not pass every check: ${r.message}`,
    "",
    `Efficiency: one unit of stick-figure length becomes ${unit.toFixed(1)} cm on a ${paper} cm square (scale ${r.scale.toFixed(3)}).`,
    `Pattern: ${r.check.stats.creases} creases, ${r.check.stats.interiorVertices} interior vertices${r.stubs ? `, plus ${r.stubs} small helper flap(s) that fold away inside the model` : ""}.`,
    `Check: ${r.check.summary}`,
    "",
    "| Flap | Length on the folded base | Note |",
    "| --- | --- | --- |",
    ...rows,
    "",
    "The base is uniaxial: every flap lies along one line when folded. Shape the model from it by narrowing flaps and reverse-folding legs, neck and tail into position.",
    "Layer order (whether the paper can be stacked without passing through itself) is not checked yet.",
  ].join("\n");
  const leaves = pk.tree.leaves();
  const flapMap = flapMapSvg(
    leaves.map((l) => ({
      label: pk.tree.nodes[l].label,
      position: pk.pos.get(l)!,
      radius: pk.m * pk.tree.edges[pk.tree.neighbors(l)[0].edge].length,
      stub: pk.tree.nodes[l].synthetic,
    })),
    r.diagnostics.activePairs.map(([a, b]) => [pk.pos.get(a)!, pk.pos.get(b)!]),
    { title: `${name}: flap layout` },
  );
  const tree = r.tree;
  const stick = stickFigureSvg(
    tree.nodes.map((n, i) => ({ label: n.label, leaf: tree.degree(i) === 1 })),
    tree.edges,
    tree.root,
    { title: `${name}: stick figure` },
  );
  const fold = patternToFold(r.cp, name);
  return [
    { type: "text", text },
    image(stick),
    image(flapMap),
    image(creasePatternSvg(r.cp, { issues: r.check.issues, title: `${name}: crease pattern` })),
    { type: "text", text: `FOLD:\n${JSON.stringify(fold)}` },
  ];
}

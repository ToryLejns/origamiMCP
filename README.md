# origami-mcp

An [MCP](https://modelcontextprotocol.io) server that helps you design, check and fold origami, from inside Claude or any other MCP client.

> Status: early demo, ready for testing.

## What it can do

| Tool | What it does |
| --- | --- |
| `origami_design` | Designs a new origami base from a stick figure (Claude turns your description into one). Uses the tree method: flaps are packed onto the square as efficiently as possible, every crease is generated, mountains and valleys are assigned, and the result is verified. |
| `origami_folding_instructions` | Step-by-step instructions for any pattern (including designed ones): every crease is made one line at a time with measurements for your paper size, then the paper is collapsed. Comes with diagram sheets. |
| `origami_check_pattern` | Checks whether a crease pattern can fold flat and explains every problem in plain language, with numbered markers on an image and a preview of the folded shape. |
| `origami_draw_pattern` | Draws a crease pattern and its folded shape, and returns a cleaned-up FOLD file. |
| `origami_list_examples` / `origami_get_example` | Classic bases (waterbomb, preliminary, kite, book fold) plus a deliberately broken pattern to try the checker on. |

### What "can fold flat" means here

Every point where creases meet inside the paper is checked against the standard rules of flat folding:

- **Maekawa's theorem**: mountain and valley counts differ by exactly 2.
- **Kawasaki's theorem**: alternate angles around the point add up to 180°.
- **Big-little-big lemma**: a sector smaller than both neighbours needs one mountain and one valley around it.
- Creases may not stop in the middle of the paper, and the folded pieces must line up without tearing.

Whether the layers can be stacked without the paper passing through itself is not fully checked yet (in general this is an NP-hard problem).

There is also a `design_origami` prompt that walks Claude through turning a description ("a deer with antlers") into a stick figure and a crease pattern.

### How design works

1. **Stick figure.** Every pointed part (head, legs, wings, tail, antlers) is a flap; segments have relative lengths.
2. **Packing.** Each flap needs a circle of paper proportional to its length, and flaps further apart on the stick figure must be further apart on the paper. The server maximizes the size of the finished model, optionally keeping left/right symmetry.
3. **Helper flaps.** Small extra flaps are added until the square divides into tight triangles.
4. **Creases.** Each triangle is filled with a rabbit-ear molecule; hinge creases are carried across the whole pattern so they line up.
5. **Mountains and valleys** are assigned and the whole pattern is run through the checker.

Flaps that would otherwise rattle loose are made longer than asked (the extra length is folded inside); the report says when that happens.

## Pattern format

Patterns use the [FOLD format](https://github.com/edemaine/fold), the standard file format for origami software, or a simple list of lines:

```json
{ "lines": [
  { "from": [0, 0], "to": [1, 1], "type": "V" },
  { "from": [1, 0], "to": [0, 1], "type": "V" },
  { "from": [0, 0.5], "to": [1, 0.5], "type": "M" }
] }
```

`M` mountain, `V` valley, `B` paper edge, `F` flat reference line, `U` unassigned. Crossing lines are split automatically, and if no `B` lines are given the bounding rectangle is used as the paper.

**Want to try it?** See [TESTING.md](TESTING.md) for setup and things to try.

## Run it

Requires Node.js 18 or newer.

```bash
git clone https://github.com/ToryLejns/origamiMCP.git
cd origamiMCP
npm install        # also builds dist/
npm test
```

### Use it in Claude Desktop

Add this to `claude_desktop_config.json` (Settings → Developer → Edit Config), using the full path to your clone:

```json
{
  "mcpServers": {
    "origami": {
      "command": "node",
      "args": ["/full/path/to/origamiMCP/dist/index.js"]
    }
  }
}
```

Restart Claude Desktop, then try: *"Show me the waterbomb base example and check whether it folds flat."*

### Use it in Claude Code

```bash
claude mcp add origami -- node /full/path/to/origamiMCP/dist/index.js
```

## Development

```bash
npm run dev        # run from source with tsx
npm run typecheck
npm test
```

Code layout: `src/pattern.ts` (FOLD parsing, planarizing, faces), `src/check.ts` (flat-foldability rules), `src/folded.ts` (folded geometry), `src/tree.ts` + `src/packing.ts` (tree method packing), `src/molecules.ts` (crease generation), `src/assign.ts` (mountain/valley), `src/design.ts` (design pipeline), `src/instructions.ts` (folding instructions), `src/render.ts` (images), `src/server.ts` (MCP tools).

## License

MIT

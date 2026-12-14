# origami-mcp

An [MCP](https://modelcontextprotocol.io) server that helps you design, check and fold origami, from inside Claude or any other MCP client.

> Status: early demo. Pattern checking works today; design from a description and folding instructions are in progress.

## What it can do

| Tool | What it does |
| --- | --- |
| `check_crease_pattern` | Checks whether a crease pattern can fold flat and explains every problem in plain language, with numbered markers on an image and a preview of the folded shape. |
| `render_crease_pattern` | Draws a crease pattern and its folded shape, and returns a cleaned-up FOLD file. |
| `list_examples` / `get_example` | Classic bases (waterbomb, preliminary, kite, book fold) plus a deliberately broken pattern to try the checker on. |

### What "can fold flat" means here

Every point where creases meet inside the paper is checked against the standard rules of flat folding:

- **Maekawa's theorem**: mountain and valley counts differ by exactly 2.
- **Kawasaki's theorem**: alternate angles around the point add up to 180°.
- **Big-little-big lemma**: a sector smaller than both neighbours needs one mountain and one valley around it.
- Creases may not stop in the middle of the paper, and the folded pieces must line up without tearing.

Whether the layers can be stacked without the paper passing through itself is not fully checked yet (in general this is an NP-hard problem).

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

Code layout: `src/pattern.ts` (FOLD parsing, planarizing, faces), `src/check.ts` (flat-foldability rules), `src/folded.ts` (folded geometry), `src/render.ts` (images), `src/server.ts` (MCP tools).

## License

MIT

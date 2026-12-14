# Testing the demo

Thanks for trying origami-mcp! This takes about 20 minutes.

## 1. Install (5 minutes)

You need [Node.js](https://nodejs.org) 18 or newer and [Claude Desktop](https://claude.ai/download).

```bash
git clone https://github.com/ToryLejns/origamiMCP.git
cd origamiMCP
npm install
```

Then in Claude Desktop open **Settings → Developer → Edit Config** and add:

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

On Windows the path looks like `"C:\\Users\\you\\origamiMCP\\dist\\index.js"` (double backslashes). Restart Claude Desktop; you should see the origami tools under the tools icon.

## 2. Things to try

Paste these into Claude one at a time.

**Checking patterns**
1. "Show me the origami examples you have, then check the broken one and explain what's wrong in simple terms."
2. "Check this crease pattern: both diagonals valley, and the horizontal midline mountain." (This is a waterbomb base; it should pass.)

**Designing from a description**
3. "Design an origami lizard with four legs and a long tail."
4. "Design a bird with big wings, a short tail and two legs."
5. Something of your own: an animal, insect or figure. Try one simple and one hard (lots of legs or antlers).

**Instructions**
6. "Give me folding instructions for the waterbomb base on 15 cm paper." Try folding it.
7. "Now give me folding instructions for the lizard you designed."

## 3. Feedback we'd love

For each thing you tried, a sentence or two is plenty:

- **Did it work?** Any errors or answers that made no sense?
- **Did the stick figure match what you asked for?** Missing or extra parts, wrong proportions?
- **Were the pictures clear?** Crease pattern, flap layout, instruction sheets.
- **Could you follow the instructions?** Where did you get stuck? Did the measurements help?
- **Speed:** did anything feel slow?
- **What would you want next?** For example 3D previews, real step-by-step diagrams for simple models, exporting to a printable PDF, or sharing designs.

## Known limits

- The checker tests every local folding rule and the folded geometry, but not yet layer order (whether the paper can be stacked without passing through itself).
- Designs are "uniaxial bases" (all flaps on one line, the classic animal-and-insect style). Boxes, tessellations and flowers are not designed yet.
- Some flaps come out longer than asked; fold the extra length inside.
- Instructions use precrease-and-collapse, which is how complex designs are folded, but the collapse of a big design is hard for beginners.

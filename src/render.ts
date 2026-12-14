/** SVG and PNG rendering for crease patterns and folded previews. */
import { Resvg } from "@resvg/resvg-js";
import { Vec } from "./geometry.js";
import { CreasePattern } from "./pattern.js";
import { Issue } from "./check.js";

const STYLE: Record<string, { stroke: string; dash?: string; width: number }> = {
  B: { stroke: "#111111", width: 2.5 },
  M: { stroke: "#d62828", dash: "10 4 2 4", width: 2 },
  V: { stroke: "#1d4ed8", dash: "8 5", width: 2 },
  F: { stroke: "#9ca3af", width: 1 },
  U: { stroke: "#6b7280", dash: "2 3", width: 1.5 },
};

interface Frame {
  map: (p: Vec) => Vec;
  size: number;
}

function frameFor(points: Vec[], size: number, pad = 30): Frame {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(x1 - x0, y1 - y0, 1e-9);
  const s = (size - 2 * pad) / span;
  const ox = pad + (size - 2 * pad - (x1 - x0) * s) / 2;
  const oy = pad + (size - 2 * pad - (y1 - y0) * s) / 2;
  return { map: (p) => [ox + (p[0] - x0) * s, oy + (p[1] - y0) * s], size };
}

const n = (x: number) => x.toFixed(2);

function legend(size: number): string {
  const items: [string, string][] = [["M", "mountain"], ["V", "valley"], ["B", "paper edge"]];
  return items
    .map(([k, label], i) => {
      const st = STYLE[k];
      const x = 10 + i * 120;
      const y = size - 10;
      return `<line x1="${x}" y1="${y}" x2="${x + 30}" y2="${y}" stroke="${st.stroke}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""}/><text x="${x + 36}" y="${y + 4}" font-family="sans-serif" font-size="12" fill="#333">${label}</text>`;
    })
    .join("");
}

export function creasePatternSvg(cp: CreasePattern, opts: { size?: number; issues?: Issue[]; title?: string; highlightEdges?: number[] } = {}): string {
  const size = opts.size ?? 600;
  const f = frameFor(cp.vertices, size, 34);
  const order = ["F", "U", "V", "M", "B"];
  const highlight = new Set(opts.highlightEdges ?? []);
  const lines = cp.edges
    .map((e, i) => ({ e, i, a: cp.assignments[i] }))
    .sort((x, y) => order.indexOf(x.a) - order.indexOf(y.a))
    .map(({ e, i, a }) => {
      const st = STYLE[a];
      const [p, q] = [f.map(cp.vertices[e[0]]), f.map(cp.vertices[e[1]])];
      const glow = highlight.has(i) ? `<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}" stroke="#facc15" stroke-width="8" stroke-linecap="round" opacity="0.8"/>` : "";
      return `${glow}<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}" stroke="${st.stroke}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""} stroke-linecap="round"/>`;
    })
    .join("\n");
  const marks = (opts.issues ?? [])
    .filter((i) => i.severity === "error" && i.at)
    .map((i, k) => {
      const p = f.map(i.at!);
      return `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="11" fill="none" stroke="#f59e0b" stroke-width="3"/><text x="${n(p[0] + 12)}" y="${n(p[1] - 10)}" font-family="sans-serif" font-size="13" font-weight="bold" fill="#b45309">${k + 1}</text>`;
    })
    .join("\n");
  const title = opts.title ? `<text x="10" y="20" font-family="sans-serif" font-size="14" fill="#111">${escapeXml(opts.title)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<rect width="100%" height="100%" fill="#ffffff"/>
${title}
${lines}
${marks}
${legend(size)}
</svg>`;
}

/** Folded preview: every face drawn semi-transparent at its folded position. Darker areas have more layers. */
export function foldedSvg(polygons: Vec[][], faceUp: boolean[], opts: { size?: number; title?: string } = {}): string {
  const size = opts.size ?? 600;
  const f = frameFor(polygons.flat(), size, 34);
  const shapes = polygons
    .map((poly, i) => {
      const pts = poly.map((p) => f.map(p)).map((p) => `${n(p[0])},${n(p[1])}`).join(" ");
      return `<polygon points="${pts}" fill="#3b82f6" fill-opacity="0.22" stroke="#1f2937" stroke-width="1" stroke-opacity="0.6"/>`;
    })
    .join("\n");
  const title = opts.title ? `<text x="10" y="20" font-family="sans-serif" font-size="14" fill="#111">${escapeXml(opts.title)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<rect width="100%" height="100%" fill="#ffffff"/>
${title}
${shapes}
<text x="10" y="${size - 8}" font-family="sans-serif" font-size="12" fill="#333">Folded shape seen from above (darker = more layers of paper)</text>
</svg>`;
}

export function svgToPngBase64(svg: string): string {
  const resvg = new Resvg(svg, { font: { loadSystemFonts: true }, background: "white" });
  return resvg.render().asPng().toString("base64");
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/** Flap layout: where each flap's tip sits on the square, with a circle showing the paper it uses. */
export function flapMapSvg(
  flaps: { label: string; position: Vec; radius: number; stub?: boolean }[],
  activePaths: [Vec, Vec][],
  opts: { size?: number; title?: string } = {},
): string {
  const size = opts.size ?? 600;
  const f = frameFor([[0, 0], [1, 1]], size, 34);
  const s = (size - 68) / 1;
  const sq = [[0, 0], [1, 0], [1, 1], [0, 1]].map((p) => f.map(p as Vec)).map((p) => `${n(p[0])},${n(p[1])}`).join(" ");
  const circles = flaps
    .map((fl) => {
      const c = f.map(fl.position);
      return `<circle cx="${n(c[0])}" cy="${n(c[1])}" r="${n(fl.radius * s)}" fill="${fl.stub ? "#e5e7eb" : "#bfdbfe"}" fill-opacity="0.45" stroke="${fl.stub ? "#9ca3af" : "#1d4ed8"}" stroke-width="1.2"/>`;
    })
    .join("\n");
  const paths = activePaths
    .map(([a, b]) => {
      const [p, q] = [f.map(a), f.map(b)];
      return `<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}" stroke="#6b7280" stroke-width="1" stroke-dasharray="3 3"/>`;
    })
    .join("\n");
  const labels = flaps
    .filter((fl) => !fl.stub)
    .map((fl) => {
      const c = f.map(fl.position);
      const x = Math.min(size - 70, Math.max(4, c[0] + 6));
      const y = Math.min(size - 24, Math.max(16, c[1] - 6));
      return `<circle cx="${n(c[0])}" cy="${n(c[1])}" r="4" fill="#1d4ed8"/><text x="${n(x)}" y="${n(y)}" font-family="sans-serif" font-size="13" font-weight="bold" fill="#111" stroke="#fff" stroke-width="3" paint-order="stroke">${escapeXml(fl.label)}</text>`;
    })
    .join("\n");
  const title = opts.title ? `<text x="10" y="20" font-family="sans-serif" font-size="14" fill="#111">${escapeXml(opts.title)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<rect width="100%" height="100%" fill="#ffffff"/>
${title}
<polygon points="${sq}" fill="none" stroke="#111" stroke-width="2"/>
${circles}
${paths}
${labels}
<text x="10" y="${size - 8}" font-family="sans-serif" font-size="12" fill="#333">Flap layout: each circle is the paper one flap uses (grey = small helper flaps)</text>
</svg>`;
}

/** Stick-figure drawing of a design tree (edge lengths to scale). */
export function stickFigureSvg(
  nodes: { label: string; leaf: boolean }[],
  edges: { a: number; b: number; length: number }[],
  root: number,
  opts: { size?: number; title?: string } = {},
): string {
  const size = opts.size ?? 600;
  const adj: { to: number; len: number }[][] = nodes.map(() => []);
  edges.forEach((e) => {
    adj[e.a].push({ to: e.b, len: e.length });
    adj[e.b].push({ to: e.a, len: e.length });
  });
  const leafCount = new Map<number, number>();
  const count = (v: number, parent: number): number => {
    const kids = adj[v].filter((x) => x.to !== parent);
    const c = kids.length === 0 ? 1 : kids.reduce((s, k) => s + count(k.to, v), 0);
    leafCount.set(v, c);
    return c;
  };
  count(root, -1);
  const pos = new Map<number, Vec>();
  const place = (v: number, parent: number, p: Vec, a0: number, a1: number) => {
    pos.set(v, p);
    const kids = adj[v].filter((x) => x.to !== parent);
    const total = kids.reduce((s, k) => s + leafCount.get(k.to)!, 0);
    let a = a0;
    for (const k of kids) {
      const span = ((a1 - a0) * leafCount.get(k.to)!) / total;
      const mid = a + span / 2;
      place(k.to, v, [p[0] + Math.cos(mid) * k.len, p[1] + Math.sin(mid) * k.len], a, a + span);
      a += span;
    }
  };
  place(root, -1, [0, 0], -Math.PI, Math.PI);
  const pts = [...pos.values()];
  const f = frameFor(pts, size, 70);
  const lines = edges
    .map((e) => {
      const [p, q] = [f.map(pos.get(e.a)!), f.map(pos.get(e.b)!)];
      return `<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}" stroke="#1f2937" stroke-width="4" stroke-linecap="round"/>`;
    })
    .join("\n");
  const dots = nodes
    .map((nd, i) => {
      const p = f.map(pos.get(i)!);
      const label = nd.leaf ? `<text x="${n(p[0] + 8)}" y="${n(p[1] - 8)}" font-family="sans-serif" font-size="14" font-weight="bold" fill="#111" stroke="#fff" stroke-width="3" paint-order="stroke">${escapeXml(nd.label)}</text>` : "";
      return `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${nd.leaf ? 6 : 4}" fill="${nd.leaf ? "#1d4ed8" : "#6b7280"}"/>${label}`;
    })
    .join("\n");
  const title = opts.title ? `<text x="10" y="20" font-family="sans-serif" font-size="14" fill="#111">${escapeXml(opts.title)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<rect width="100%" height="100%" fill="#ffffff"/>
${title}
${lines}
${dots}
<text x="10" y="${size - 8}" font-family="sans-serif" font-size="12" fill="#333">Stick figure (flap lengths to scale)</text>
</svg>`;
}

/** One page of step-by-step diagrams arranged in a grid. */
export function instructionSheetSvg(
  steps: { number: number; title: string; lines: { from: Vec; to: Vec; type: string }[]; kind: string }[],
  done: { from: Vec; to: Vec; type: string }[][],
  folded: Vec[][] | null,
  opts: { columns?: number; panel?: number; title?: string } = {},
): string {
  const cols = opts.columns ?? 3;
  const panel = opts.panel ?? 300;
  const rows = Math.ceil(steps.length / cols);
  const head = opts.title ? 34 : 0;
  const W = cols * panel;
  const H = rows * panel + head;
  const parts: string[] = [];
  steps.forEach((st, i) => {
    const ox = (i % cols) * panel;
    const oy = head + Math.floor(i / cols) * panel;
    const pad = 28;
    const s = panel - 2 * pad;
    const map = (p: Vec): Vec => [ox + pad + p[0] * s, oy + pad + 8 + p[1] * s * 0.94];
    parts.push(`<rect x="${ox + 4}" y="${oy + 4}" width="${panel - 8}" height="${panel - 8}" rx="8" fill="#fafafa" stroke="#e5e7eb"/>`);
    parts.push(`<text x="${ox + 12}" y="${oy + 24}" font-family="sans-serif" font-size="13" font-weight="bold" fill="#111">${st.number}. ${escapeXml(st.title)}</text>`);
    if (st.kind === "collapse" && folded) {
      const pts = folded.flat();
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const span = Math.max(x1 - x0, y1 - y0, 1e-9);
      const k = (s * 0.9) / span;
      const fx = (p: Vec): Vec => [ox + panel / 2 + (p[0] - (x0 + x1) / 2) * k, oy + panel / 2 + 10 + (p[1] - (y0 + y1) / 2) * k];
      for (const poly of folded) {
        const ptsStr = poly.map(fx).map((p) => `${n(p[0])},${n(p[1])}`).join(" ");
        parts.push(`<polygon points="${ptsStr}" fill="#3b82f6" fill-opacity="0.2" stroke="#1f2937" stroke-width="0.6" stroke-opacity="0.5"/>`);
      }
      return;
    }
    const sq = ([[0, 0], [1, 0], [1, 1], [0, 1]] as Vec[]).map(map).map((p) => `${n(p[0])},${n(p[1])}`).join(" ");
    parts.push(`<polygon points="${sq}" fill="#fff" stroke="#111" stroke-width="1.5"/>`);
    for (const l of done[i] ?? []) {
      const [p, q] = [map(l.from), map(l.to)];
      parts.push(`<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}" stroke="#c7cbd1" stroke-width="0.8"/>`);
    }
    st.lines.forEach((l, k) => {
      const st2 = STYLE[l.type] ?? STYLE.U;
      const [p, q] = [map(l.from), map(l.to)];
      parts.push(`<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}" stroke="${st2.stroke}" stroke-width="2.4"${st2.dash ? ` stroke-dasharray="${st2.dash}"` : ""} stroke-linecap="round"/>`);
      parts.push(`<circle cx="${n(p[0])}" cy="${n(p[1])}" r="3" fill="${st2.stroke}"/><circle cx="${n(q[0])}" cy="${n(q[1])}" r="3" fill="${st2.stroke}"/>`);
      if (st.lines.length > 1) {
        const mx = (p[0] + q[0]) / 2;
        const my = (p[1] + q[1]) / 2;
        parts.push(`<text x="${n(mx + 3)}" y="${n(my - 3)}" font-family="sans-serif" font-size="11" font-weight="bold" fill="#111" stroke="#fff" stroke-width="2.5" paint-order="stroke">${k + 1}</text>`);
      }
    });
  });
  const title = opts.title ? `<text x="10" y="24" font-family="sans-serif" font-size="16" font-weight="bold" fill="#111">${escapeXml(opts.title)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#ffffff"/>
${title}
${parts.join("\n")}
</svg>`;
}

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

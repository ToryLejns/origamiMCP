import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";

async function connect() {
  const server = createServer();
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

describe("MCP server", () => {
  it("lists tools", async () => {
    const c = await connect();
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["origami_check_pattern", "origami_design", "origami_draw_pattern", "origami_folding_instructions", "origami_get_example", "origami_list_examples"]);
  });
  it("checks a broken pattern and returns images", async () => {
    const c = await connect();
    const r: any = await c.callTool({ name: "origami_check_pattern", arguments: { lines: [
      { from: [0, 0], to: [1, 1], type: "V" }, { from: [1, 0], to: [0, 1], type: "V" },
      { from: [0, 0.5], to: [1, 0.5], type: "V" }, { from: [0.5, 0], to: [0.5, 1], type: "V" } ] } });
    expect(r.content[0].text).toMatch(/Not flat-foldable/);
    expect(r.content.some((x: any) => x.type === "image")).toBe(true);
  });
  it("round-trips an example through check", async () => {
    const c = await connect();
    const ex: any = await c.callTool({ name: "origami_get_example", arguments: { name: "waterbomb_base" } });
    const fold = ex.content.at(-1).text.replace(/^FOLD:\n/, "");
    const r: any = await c.callTool({ name: "origami_check_pattern", arguments: { fold } });
    expect(r.content[0].text).toMatch(/^Locally flat-foldable/);
    expect(r.content.filter((x: any) => x.type === "image").length).toBe(2);
  });
  it("reports bad input as a tool error", async () => {
    const c = await connect();
    const r: any = await c.callTool({ name: "origami_check_pattern", arguments: { fold: "{not json" } });
    expect(r.isError).toBe(true);
  });
});

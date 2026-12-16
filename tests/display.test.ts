import { it, expect } from "vitest";
import { layout, Columns, defaultSpacing } from "../src/core/layout";
import { zoomAt, toWorld, intersects } from "../src/core/geometry";
import { snapshot, rebuild, type Entry } from "../src/core/tree";
import { excerpt, modeAt, interpolate } from "../src/core/zoom";
function files(folder: string, count: number): Entry[] {
  return Array.from({ length: count }, (_, i) => ({
    type: "file",
    path: folder + "/" + i + ".md",
    name: String(i),
  }));
}
const root = rebuild(
  snapshot({
    name: "A",
    path: "A",
    type: "folder",
    children: [
      { type: "folder", path: "A/B", name: "B", children: files("A/B", 42) },
      ...files("A", 30),
    ],
  }),
);
const arrange = (width: number) =>
  layout(
    root,
    () => true,
    () => ({ width: 138, height: 38 }),
    defaultSpacing,
    { width, height: 720 },
  );
it("wraps in natural order while keeping nested and mixed rows disjoint", () => {
  const map = arrange(1280),
    single = arrange(520);
  expect(map.bounds.height).toBeLessThan(single.bounds.height * 0.6);
  expect(map.nodes.length).toBe(74);
  expect(map.edges.length).toBe(73);
  expect(single.nodes.every((b) => b.lane === undefined)).toBe(true);
  for (const [i, b] of map.nodes.entries()) {
    for (const other of map.nodes.slice(i + 1))
      expect(intersects(b, other)).toBe(false);
  }
  for (const parent of [root, root.children[0]]) {
    const leaves = parent.children
      .filter((c) => c.type === "file")
      .map((c) => map.byPath.get(c.path)!);
    expect(leaves.map((b) => b.node.name)).toEqual(
      [...leaves]
        .sort((a, b) => a.x - b.x || a.y - b.y)
        .map((b) => b.node.name),
    );
  }
});
it("recovers all visible lanes including partial rows after reflow", () => {
  const map = arrange(1200),
    columns = new Columns(map);
  for (let i = 0; i < 26; i++) {
    const clip = {
      x: (i * 77) % 1050,
      y: i * 60 - 800,
      width: 388,
      height: 245,
    };
    expect(new Set(columns.visible(clip))).toEqual(
      new Set(map.nodes.filter((n) => intersects(n, clip))),
    );
  }
});
it("retains the pointer anchor even if zoom is reversed mid-flight", () => {
  const start = { scale: 0.9, x: 25, y: -80 },
    at = { x: 420, y: 219 },
    end = zoomAt(start, at, 1.8);
  const mid = interpolate(start, end, 0.4);
  const ret = interpolate(mid, zoomAt(mid, at, 0.75), 0.45);
  expect(toWorld(at, ret).x).toBeCloseTo(toWorld(at, start).x);
  expect(toWorld(at, ret).y).toBeCloseTo(toWorld(at, start).y);
});
it("uses hysteresis near zoom boundaries", () => {
  expect([0.2, 0.45, 1, 1.2, 1.6].map((s) => modeAt(s))).toEqual([
    "overview",
    "branches",
    "titles",
    "summary",
    "reading",
  ]);
  expect(modeAt(0.59, "titles")).toBe("titles");
  expect(modeAt(0.59, "branches")).toBe("branches");
  expect(modeAt(0.54, "titles")).toBe("branches");
});
it("keeps metadata and headings out of the excerpt", () => {
  expect(excerpt("---\ntags: [demo]\n---\n# Note\n**理解** [[x|图]]")).toBe(
    "理解 图",
  );
});

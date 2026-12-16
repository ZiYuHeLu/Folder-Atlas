import { describe, expect, it } from "vitest";
import { fit, intersects, toWorld, zoomAt } from "../src/core/geometry";
import { layout } from "../src/core/layout";
import { isMarkdown, rebuild, remap, snapshot, structuralChange, type Entry } from "../src/core/tree";

const file = (path: string): Entry => ({ path, name: path.split("/").pop()!.slice(0, -3), type: "file" });
const folder = (path: string, children: Entry[] = []): Entry => ({ path, name: path.split("/").pop()!, type: "folder", children });
const fixture = folder("Computer Science", [
  file("Computer Science/Note 10.md"), file("Computer Science/Note 2.md"),
  folder("Computer Science/工程", [file("Computer Science/工程/同名.md")]),
  folder("Computer Science/AI", [folder("Computer Science/AI/Empty"), file("Computer Science/AI/同名.md")]),
]);

describe("tree and events", () => {
  it("builds empty and single-file folders", () => {
    expect(rebuild(snapshot(folder("Empty"))).children).toEqual([]);
    expect(rebuild(snapshot(folder("Empty", [file("Empty/Only.md")]))).children[0].name).toBe("Only");
  });

  it("preserves nested empty folders, spaces, Chinese names and duplicate basenames", () => {
    const rows = snapshot(fixture);
    const duplicates = rows.filter(row => row.name === "同名");
    expect(new Set(duplicates.map(row => row.id)).size).toBe(2);
    expect(rows.find(row => row.name === "Empty")?.parentId).toBe("folder:Computer Science/AI");
    expect(rebuild(rows).children.map(node => node.name)).toEqual(["AI", "工程", "Note 2", "Note 10"]);
    expect(snapshot({ ...fixture, children: fixture.children!.slice().reverse() })).toEqual(rows);
  });

  it.each([
    ["Computer Science", "Computer Science/AI/New.md", "file", undefined, true],
    ["Computer Science", "Computer Science/AI/Deleted.md", "file", undefined, true],
    ["Computer Science", "Outside/Moved.md", "file", "Computer Science/Moved.md", true],
    ["Computer Science", "Computer Science/Moved.md", "file", "Outside/Moved.md", true],
    ["Computer Science", "Computer Science/New.md", "file", "Computer Science/Old.md", true],
    ["Computer Science", "Computer Science/New.pdf", "file", "Computer Science/Old.md", true],
    ["Computer Science/AI", "Renamed", "folder", "Computer Science", true],
    ["Computer Science", "Computer Science/AI/Empty", "folder", undefined, true],
    ["Computer Science", "Computer Science2/Other.md", "file", undefined, false],
    ["Computer Science", "Computer Science/New.png", "file", undefined, false],
    ["Computer Science", "Computer Science/vault-branch-canvas.index.json", "file", undefined, false],
    ["Computer Science/AI", "Computer Science/工程/Other.md", "file", undefined, false],
    ["/", "Root.md", "file", undefined, true],
  ] as const)("filters structural events for %s %s", (root, path, type, previous, expected) => {
    expect(structuralChange(root, path, type, previous)).toBe(expected);
  });

  it("remaps renamed descendants without changing siblings", () => {
    expect(remap("A/B/X.md", "A", "C")).toBe("C/B/X.md");
    expect(remap("A/B/X.md", "A/B", "D")).toBe("D/X.md");
    expect(remap("AB/X.md", "A", "C")).toBe("AB/X.md");
    expect(isMarkdown("Folder/readme.MD")).toBe(true);
    expect(isMarkdown("Folder/vault-branch-canvas.index.json")).toBe(false);
  });
});

describe("layout and viewport", () => {
  const measure = ({ name }: { name: string }) => ({ width: name.length * 10 + 10, height: 26 });

  it("bounds a single root", () => {
    const result = layout(rebuild(snapshot(folder("Root"))), () => true, measure);
    expect(result.edges).toEqual([]);
    expect(result.bounds.height).toBe(26);
    expect(result.nodes[0]).toMatchObject({ x: 0, y: -13 });
  });

  it("places long nodes and multiple levels without overlap and connects their edges deterministically", () => {
    const long = folder("Computer Science/Long " + "中文字".repeat(90), [
      file("Computer Science/Long " + "中文字".repeat(90) + "/child.md"),
    ]);
    const root = rebuild(snapshot({ ...fixture, children: [...fixture.children!, long] }));
    const result = layout(root, () => true, measure);
    expect(layout(root, () => true, measure)).toEqual(result);
    for (const [i, a] of result.nodes.entries()) {
      for (const b of result.nodes.slice(i + 1)) expect(intersects(a, b)).toBe(false);
    }
    for (const edge of result.edges) {
      const { from, to } = edge;
      expect(to.x).toBeGreaterThan(from.x + from.width);
      expect(edge.path.startsWith(`M ${from.x + from.width} ${from.y + from.height / 2} C`)).toBe(true);
      const center = to.y + to.height / 2;
      expect(edge.path.endsWith(`${to.x - 22} ${center} L ${to.x} ${center}`)).toBe(true);
    }
    expect(result.byPath.size).toBe(result.nodes.length);
  });

  it("skips folded descendants, frees space and restores equivalent coordinates", () => {
    const root = rebuild(snapshot(fixture));
    const full = layout(root, () => true, measure);
    const closed = layout(root, node => node.path !== "Computer Science/AI", measure);
    expect(closed.byPath.has("Computer Science/AI")).toBe(true);
    expect(closed.nodes.map(box => box.node.path)).not.toContain("Computer Science/AI/Empty");
    expect(closed.bounds.height).toBeLessThan(full.bounds.height);
    expect(layout(root, () => true, measure)).toEqual(full);
  });

  it("preserves hit coordinates when zooming and fits with margins", () => {
    const screen = { x: 160, y: 240 };
    const transform = { x: 20, y: -40, scale: 0.8 };
    expect(toWorld(screen, zoomAt(transform, screen, 3.2))).toEqual(toWorld(screen, transform));
    const view = fit({ x: 0, y: -300, width: 800, height: 600 }, 600, 480);
    expect(view.x).toBeGreaterThan(0);
    expect(600 - (view.x + 800 * view.scale)).toBeGreaterThan(0);
  });
});


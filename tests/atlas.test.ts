import { describe, it, expect } from "vitest";
import { Directory } from "../src/core/model";
import { type Entry } from "../src/core/tree";
import { layout, Columns } from "../src/core/layout";
import { fit, intersects } from "../src/core/geometry";
import { preferences } from "../src/settings";

const note = (path: string): Entry => ({
  type: "file",
  name: path.split("/").pop()!.replace(/\.md$/, ""),
  path,
});
const folder = (path: string, children: Entry[] = []): Entry => ({
  type: "folder",
  name: path,
  path,
  children,
});
function fixture() {
  const files = new Map<string, Entry>();
  files.set(
    "/",
    folder("/", [
      folder("AI", [note("AI/深度学习.md")]),
      folder("SE", [note("SE/深度学习.md")]),
    ]),
  );
  const reads: string[] = [];
  const tree = new Directory("/", (p) => {
    reads.push(p);
    return files.get(p) ?? null;
  });
  reads.length = 0;
  return { tree, files, reads };
}
describe("live catalog", () => {
  it("adds, moves and removes a branch incrementally", () => {
    const { tree, files, reads } = fixture();
    const sibling = tree.nodes.get("SE");
    files.set("AI/empty", folder("AI/empty"));
    tree.update(["AI/empty", "AI/empty"]);
    expect(tree.nodes.has("AI/empty")).toBe(true);
    files.delete("AI/empty");
    files.set("SE/sub", folder("SE/sub", [note("SE/sub/item.md")]));
    tree.update(["SE/sub/item.md", "AI/empty", "SE/sub"]);
    expect(tree.nodes.has("AI/empty")).toBe(false);
    expect(tree.nodes.has("SE/sub/item.md")).toBe(true);
    expect(tree.nodes.get("SE")).toBe(sibling);
    expect(reads).toEqual(["AI/empty", "AI/empty", "SE/sub"]);
    files.delete("SE/sub");
    tree.update(["SE/sub"]);
    expect(tree.nodes.has("SE/sub/item.md")).toBe(false);
  });
  it("supports initials, pinyin, fuzzy characters and disambiguating paths", () => {
    const { tree } = fixture();
    for (const q of ["sdxx", "shenduxuexi", "深学", "深度学习"])
      expect(tree.search(q)).toHaveLength(2);
    expect(tree.search("AI 深度")[0].path).toBe("AI/深度学习.md");
    expect(tree.search("深度", 1)).toHaveLength(1);
    expect(tree.ancestors("AI/深度学习.md")).toEqual([
      "/",
      "AI",
      "AI/深度学习.md",
    ]);
  });
  it("migrates default preferences, keeps custom spacing and rejects corrupt camera data", () => {
    const old = {
      root: "AI",
      focusPath: "AI/a.md",
      spacing: { level: 56, branch: 18, sibling: 10 },
    };
    expect(preferences(old).spacing.level).toBe(104);
    expect(preferences({ ...old, spacing: { level: 79 } }).spacing.level).toBe(
      79,
    );
    const state = preferences({
      views: [
        null,
        {
          base: "AI",
          focus: "AI",
          selected: "AI",
          expanded: ["AI", "SE"],
          camera: { scale: 0 },
        },
      ],
    });
    expect(state.views).toHaveLength(1);
    expect(state.views[0].camera).toBeUndefined();
    expect(state.views[0].expanded).toEqual(["AI"]);
  });
  it("matches brute force viewport results across many siblings", () => {
    const dir = new Directory("A", () =>
      folder(
        "A",
        Array.from({ length: 1111 }, (_, i) => note("A/" + i + ".md")),
      ),
    );
    const map = layout(
      dir.nodes.get("A")!,
      () => true,
      () => ({ width: 92, height: 38 }),
    );
    const index = new Columns(map);
    for (const y of [-20500, -1, 2200, 14093]) {
      const box = { x: 30, y, width: 800, height: 600 };
      expect([...index.visible(box)]).toEqual(
        map.nodes.filter((n) => intersects(n, box)),
      );
    }
  });
  it("fits all levels at extreme zoom", () => {
    const bounds = { x: 0, y: -810000, width: 960, height: 1620000 };
    const camera = fit(bounds, 720, 650);
    expect(camera.scale * bounds.height).toBeLessThan(650);
  });
});

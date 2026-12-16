import { describe, test } from "vitest";
import { layout } from "../src/core/layout";
import { rebuild, snapshot, type Entry } from "../src/core/tree";

for (const count of [100, 500, 1000, 5000]) {
  const root: Entry = { type: "folder", name: "Bench", path: "Bench", children: [] };
  for (let i = 1; i < count; i++) {
    if (i % 20 === 1) {
      root.children!.push({ type: "folder", name: "Group " + i, path: "Bench/Group " + i, children: [] });
    } else {
      const parent = root.children![root.children!.length - 1];
      const name = "Note " + i;
      parent.children!.push({ type: "file", name, path: parent.path + "/" + name + ".md" });
    }
  }
  const measure = ({ name }: { name: string }) => ({ width: name.length * 8 + 16, height: 28 });
  describe(count + " nodes", () => {
    test("snapshot, rebuild and layout", async ({ bench }) => {
      await bench("tree pipeline", () => { layout(rebuild(snapshot(root)), () => true, measure); }).run();
    });
  });
}
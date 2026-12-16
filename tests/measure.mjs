import { buildSync } from "esbuild";
import os from "node:os";
const source = buildSync({
  stdin: {
    contents:
      "export {layout,Columns} from './src/core/layout';export {Directory} from './src/core/model';export {rebuild,snapshot} from './src/core/tree';",
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  platform: "node",
  format: "cjs",
});
const m = {};
new Function("module", source.outputFiles[0].text)(m);
const { layout, Columns, Directory, rebuild, snapshot } = m.exports;
const results = [];
function sample(f) {
  const times = [];
  for (let i = 0; i < 36; i++) {
    const start = performance.now();
    f(i);
    if (i >= 5) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return { medianMs: +times[15].toFixed(3), p95Ms: +times[29].toFixed(3) };
}
for (const count of [100, 500, 1000, 5000, 10000, 30000]) {
  const entry = { type: "folder", path: "Bench", name: "Bench", children: [] };
  for (let i = 1; i < count; i++) {
    if (i % 20 === 1)
      entry.children.push({
        type: "folder",
        path: "Bench/Group " + i,
        name: "Group " + i,
        children: [],
      });
    else {
      const p = entry.children.at(-1);
      p.children.push({
        name: "Note " + i,
        path: p.path + "/Note " + i + ".md",
        type: "file",
      });
    }
  }
  const measure = (n) => ({ width: n.name.length * 8 + 16, height: 28 });
  const compatible = sample(() =>
    layout(rebuild(snapshot(entry)), () => true, measure),
  );
  let map, dir;
  const startup = sample(() => {
    dir = new Directory("Bench", () => entry);
    map = layout(dir.nodes.get("Bench"), () => true, measure);
    if (map.nodes.length !== count) throw Error("missing nodes");
  });
  const index = new Columns(map);
  const cull = sample((i) =>
    Array.from(index.visible({ x: 0, y: i * 20, width: 1000, height: 800 })),
  );
  const search = sample((i) => dir.search("Note " + i));
  results.push({ count, compatible, startup, cull, search });
}
console.log(
  JSON.stringify(
    {
      runtime: process.version,
      cpu: os.cpus()[0].model,
      description:
        "Synthetic in-memory inputs, estimated widths. 5 warmups and 31 samples. Excludes UI, vault reads and painting.",
      results,
    },
    null,
    2,
  ),
);

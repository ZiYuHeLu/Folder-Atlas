import { describe, expect, it } from "vitest";
import { findNodes } from "../src/core/search";

const nodes = [
  { name: "Overview", path: "Map/Archive/Overview.md" },
  { name: "笔记 2", path: "Map/AI/笔记 2.md" },
  { name: "笔记 2", path: "Map/Software/笔记 2.md" },
  { name: "Overview details", path: "Map/Current/Overview details.md" },
  { name: "Archive", path: "Map/Archive" },
];

describe("node search", () => {
  it("puts exact names before prefixes and ancestor path matches", () => {
    expect(findNodes(nodes.slice().reverse(), "overview", 10).map(node => node.name))
      .toEqual(["Overview", "Overview details"]);
    expect(findNodes(nodes, "archive", 10)).toEqual([nodes[4], nodes[0]]);
  });

  it("keeps duplicate basenames distinct and finds a specific file by its full path", () => {
    expect(findNodes(nodes, "笔记 2", 10)).toEqual([nodes[1], nodes[2]]);
    expect(findNodes(nodes, "MAP\\software\\笔记 ２.md", 10)).toEqual([nodes[2]]);
    expect(findNodes(nodes, "AI 笔记", 10)).toEqual([nodes[1]]);
  });

  it("bounds the initial and matching result lists and handles no results", () => {
    expect(findNodes(nodes, " ", 2)).toEqual(nodes.slice(0, 2));
    expect(findNodes(nodes, "笔记", 1)).toEqual([nodes[1]]);
    expect(findNodes(nodes, "missing", 10)).toEqual([]);
  });
});
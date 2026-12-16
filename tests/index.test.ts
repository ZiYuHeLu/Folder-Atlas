import { describe, expect, it } from "vitest";
import { IndexManager, indexName, owner, validIndex, type IndexStorage } from "../src/services/index";
import { joinPath, snapshot } from "../src/core/tree";

const root = "Roots/One";
const path = joinPath(root, indexName);
const rows = (base = root, name?: string) => snapshot({ path: base, name: base, type: "folder",
  children: name ? [{ path: joinPath(base, name + ".md"), name, type: "file" }] : [] });

class Memory implements IndexStorage {
  files = new Map<string, string>();
  backups = new Map<string, string>();
  writes: string[] = [];
  async current(path: string) { return this.files.get(path) ?? null; }
  async create(path: string, content: string) {
    if (this.files.has(path)) throw new Error("collision");
    this.writes.push(path);
    this.files.set(path, content);
  }
  async replace(path: string, before: string, content: string) {
    if (this.files.get(path) !== before) throw new Error("changed");
    this.writes.push(path);
    this.files.set(path, content);
  }
  async backup(path: string, content: string) {
    this.backups.set(path, content);
    return async () => { this.backups.delete(path); };
  }
}

describe("index", () => {
  it("creates, reads, recreates missing indexes and skips unchanged writes", async () => {
    const memory = new Memory();
    const index = new IndexManager(memory);
    await index.sync(root, () => rows());
    expect(validIndex(JSON.parse(memory.files.get(path)!))).toBe(true);
    await index.sync(root, () => rows());
    expect(memory.writes).toEqual([path]);
    memory.files.delete(path);
    await index.sync(root, () => rows());
    expect(memory.writes).toEqual([path, path]);
  });

  it("refreshes stale snapshots and keeps independently selected nested roots", async () => {
    const memory = new Memory();
    const index = new IndexManager(memory);
    const child = root + "/Nested";
    await index.sync(root, () => rows());
    expect([...memory.files.keys()]).toEqual([path]);
    await index.sync(child, () => rows(child));
    await index.sync(root, () => rows(root, "New"));
    expect(memory.writes).toEqual([path, joinPath(child, indexName), path]);
    expect(JSON.parse(memory.files.get(path)!).nodes).toEqual(rows(root, "New"));
    expect(memory.backups.size).toBe(0);
  });

  it.each(["{\"plugin\":\"" + owner + "\",", JSON.stringify({ plugin: owner, schemaVersion: 0 })])(
    "backs up and repairs identifiable corruption or old schemas", async contents => {
      const memory = new Memory();
      memory.files.set(path, contents);
      await new IndexManager(memory).sync(root, () => rows());
      expect(memory.backups.get(path)).toBe(contents);
      expect(validIndex(JSON.parse(memory.files.get(path)!))).toBe(true);
    },
  );

  it.each(["{}", "foreign text", JSON.stringify({ plugin: owner, schemaVersion: 2 })])(
    "preserves foreign, unidentifiable and newer-format files", async contents => {
      const memory = new Memory();
      memory.files.set(path, contents);
      await expect(new IndexManager(memory).sync(root, () => rows())).rejects.toThrow();
      expect(memory.files.get(path)).toBe(contents);
      expect(memory.writes).toEqual([]);
    },
  );

  it("rejects cyclic, duplicate, orphan and out-of-root nodes", async () => {
    const memory = new Memory();
    await new IndexManager(memory).sync(root, () => rows(root, "A"));
    const data = JSON.parse(memory.files.get(path)!);
    const [first, leaf] = data.nodes;
    for (const nodes of [[first, { ...leaf, parentId: leaf.id }], [first, leaf, leaf],
      [first, { ...leaf, parentId: "missing" }], [first, { ...leaf, path: "../Escape.md" }]]) {
      expect(validIndex({ ...data, nodes })).toBe(false);
    }
  });

  it("serializes refreshes and skips work from deselected roots", async () => {
    const memory = new Memory();
    const index = new IndexManager(memory);
    const other = "Other";
    let current = true;
    const before = index.sync(root, () => current ? rows(root, "Old") : null);
    const after = index.sync(root, () => rows(root, "Latest"));
    current = false;
    await Promise.all([before, after, index.sync(other, () => null)]);
    expect(memory.writes).toEqual([path]);
    expect(JSON.parse(memory.files.get(path)!).nodes).toEqual(rows(root, "Latest"));
  });

  it("retains a backup if replacing an index fails and permits retry", async () => {
    const memory = new Memory();
    const index = new IndexManager(memory);
    await index.sync(root, () => rows(root, "Before"));
    const before = memory.files.get(path);
    const replace = memory.replace;
    memory.replace = async () => { throw new Error("disk failure"); };
    await expect(index.sync(root, () => rows(root, "After"))).rejects.toThrow("disk failure");
    expect(memory.backups.get(path)).toBe(before);
    memory.replace = replace;
    await index.sync(root, () => rows(root, "After"));
    expect(JSON.parse(memory.files.get(path)!).nodes).toEqual(rows(root, "After"));
  });
});
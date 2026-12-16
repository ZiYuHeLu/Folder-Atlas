import { idFor, parentOf, within, type Entry, type Node } from "./tree";
import { findNodes } from "./search";
const collator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});
const norm = (s: string) => s.normalize("NFKC").toLowerCase();
export class Directory {
  readonly nodes = new Map<string, Node>();
  folderCount = 0;
  private terms = new Map<Node, { name: string; path: string }>();
  constructor(
    public root: string,
    private read: (path: string) => Entry | null,
  ) {
    this.load();
  }
  load() {
    this.folderCount = 0;
    this.nodes.clear();
    this.terms.clear();
    const entry = this.read(this.root);
    if (entry) this.insert(entry, null);
  }
  private insert(e: Entry, parentId: string | null): Node {
    const n: Node = {
      path: e.path,
      name: e.name,
      type: e.type,
      id: idFor(e.type, e.path),
      parentId,
      children: [],
    };
    if (n.type === "folder") this.folderCount++;
    this.nodes.set(n.path, n);
    this.terms.set(n, { name: norm(n.name), path: norm(n.path) });
    n.children = (e.children ?? []).map((k) => this.insert(k, n.id));
    this.sort(n);
    return n;
  }
  private sort(n: Node) {
    n.children.sort((a, b) =>
      a.type !== b.type
        ? a.type === "folder"
          ? -1
          : 1
        : collator.compare(a.name, b.name) || a.path.localeCompare(b.path),
    );
  }
  private detach(path: string) {
    const old = this.nodes.get(path);
    if (!old) return;
    const parent = this.nodes.get(parentOf(path));
    if (parent) parent.children = parent.children.filter((c) => c !== old);
    const pending = [old];
    for (const b of pending) {
      if (b.type === "folder") this.folderCount--;
      this.nodes.delete(b.path);
      this.terms.delete(b);
      for (const c of b.children) pending.push(c);
    }
  }
  // Re-read only changed roots. Ancestors subsume their descendants in an event burst.
  update(changes: Iterable<string>) {
    const paths = [...new Set(changes)];
    if (paths.some((p) => within(p, this.root))) {
      this.load();
      return;
    }
    const set = new Set(paths);
    for (const p of paths) {
      if (!within(this.root, p)) continue;
      let up = parentOf(p);
      while (up !== "/" && !set.has(up)) up = parentOf(up);
      if (set.has(up)) continue;
      this.detach(p);
      const parent = this.nodes.get(parentOf(p)),
        entry = this.read(p);
      if (entry && !parent) {
        this.load();
        return;
      }
      if (parent && entry) {
        parent.children.push(this.insert(entry, parent.id));
        this.sort(parent);
      }
    }
  }
  ancestors(path: string) {
    const result: string[] = [];
    if (!within(this.root, path)) return result;
    for (let p = path; ; p = parentOf(p)) {
      result.unshift(p);
      if (p === this.root || p === "/") break;
    }
    return result;
  }
  search(input: string, limit = 60) {
    return findNodes(this.nodes.values(), input, limit, this.terms);
  }
}

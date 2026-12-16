import {
  idFor,
  isMarkdown,
  joinPath,
  parentOf,
  within,
  type Row,
} from "../core/tree";

export const indexName = "vault-branch-canvas.index.json";
export const owner = "vault-branch-canvas";
const schemaVersion = 1;

export interface IndexStorage {
  current(path: string): Promise<string | null>;
  create(path: string, content: string): Promise<void>;
  replace(path: string, previous: string, content: string): Promise<void>;
  backup(path: string, content: string): Promise<() => Promise<void>>;
}

interface Index {
  plugin: string;
  schemaVersion: number;
  rootPath: string;
  generatedAt: string;
  nodes: Row[];
}

const validPath = (path: unknown): path is string =>
  typeof path === "string" &&
  (path === "/" ||
    path
      .split("/")
      .every(
        (part) => part && part !== "." && part !== ".." && !part.includes("\\"),
      ));

export function validIndex(value: unknown): value is Index {
  if (!value || typeof value !== "object") return false;
  const index = value as Index;
  if (
    index.plugin !== owner ||
    index.schemaVersion !== schemaVersion ||
    !validPath(index.rootPath) ||
    typeof index.generatedAt !== "string" ||
    !Number.isFinite(Date.parse(index.generatedAt)) ||
    !Array.isArray(index.nodes) ||
    !index.nodes.length
  )
    return false;
  const seen = new Map<string, Row>();
  for (const [position, row] of index.nodes.entries()) {
    if (
      !row ||
      !validPath(row.path) ||
      !within(index.rootPath, row.path) ||
      typeof row.name !== "string" ||
      (row.type !== "folder" && row.type !== "file") ||
      (row.type === "file" && !isMarkdown(row.path)) ||
      row.id !== idFor(row.type, row.path) ||
      seen.has(row.path)
    )
      return false;
    if (position === 0) {
      if (
        row.path !== index.rootPath ||
        row.type !== "folder" ||
        row.parentId !== null
      )
        return false;
    } else {
      const parent = seen.get(parentOf(row.path));
      if (!parent || parent.type !== "folder" || row.parentId !== parent.id)
        return false;
    }
    seen.set(row.path, row);
  }
  return true;
}

function matches(left: Row[], right: Row[]) {
  return (
    left.length === right.length &&
    left.every((row, i) => {
      const other = right[i];
      return (
        row.path === other.path &&
        row.name === other.name &&
        row.type === other.type &&
        row.parentId === other.parentId &&
        row.id === other.id
      );
    })
  );
}

export class IndexManager {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: IndexStorage) {}

  sync(root: string, scan: () => Row[] | null) {
    const task = this.tail.then(async () => {
      if (!validPath(root)) throw new Error("Invalid root folder path.");
      const path = joinPath(root, indexName);
      const existing = await this.storage.current(path);
      const rows = scan();
      if (!rows) return;
      const encode = (nodes: Row[]) => {
        const next: Index = {
          plugin: owner,
          schemaVersion,
          rootPath: root,
          generatedAt: new Date().toISOString(),
          nodes,
        };
        if (!validIndex(next))
          throw new Error(
            "The folder changed while its index was being prepared.",
          );
        return JSON.stringify(next, null, 2) + "\n";
      };
      if (existing === null) {
        await this.storage.create(path, encode(rows));
        return;
      }
      let parsed: Partial<Index> | null = null;
      try {
        parsed = JSON.parse(existing) as Partial<Index> | null;
      } catch {
        /* Recover marked content below. */
      }
      const marked = /^\s*\{\s*"plugin"\s*:\s*"vault-branch-canvas"\s*,/.test(
        existing,
      );
      if (parsed?.plugin !== owner && !(parsed === null && marked)) {
        throw new Error(
          "An unrelated or unidentifiable file already uses " + path,
        );
      }
      if (
        typeof parsed?.schemaVersion === "number" &&
        parsed.schemaVersion > schemaVersion
      ) {
        throw new Error(
          "This index was created by a newer version of Folder Atlas.",
        );
      }
      const healthy = validIndex(parsed) ? parsed : null;
      if (healthy && healthy.rootPath === root && matches(healthy.nodes, rows))
        return;
      const discardBackup = await this.storage.backup(path, existing);
      const latest = scan();
      if (latest) await this.storage.replace(path, existing, encode(latest));
      if (healthy) await discardBackup();
    });
    this.tail = task.catch(() => undefined);
    return task;
  }
}

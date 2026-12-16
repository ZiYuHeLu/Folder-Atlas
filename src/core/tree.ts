export type Kind = "folder" | "file";

export interface Entry {
  path: string;
  name: string;
  type: Kind;
  children?: Entry[];
}

export interface Row {
  id: string;
  path: string;
  name: string;
  type: Kind;
  parentId: string | null;
}

export interface Node extends Row {
  children: Node[];
}

const collator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});
export const idFor = (type: Kind, path: string) => type + ":" + path;
export const joinPath = (folder: string, name: string) =>
  folder === "/" ? name : folder + "/" + name;
export const within = (root: string, path: string) =>
  root === "/" || root === path || path.startsWith(root + "/");
export const parentOf = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/"))) || "/";
export const remap = (path: string, before: string, after: string) =>
  within(before, path) ? after + path.slice(before.length) : path;
export const isMarkdown = (path: string) => /\.md$/i.test(path);

function sortEntries(left: Entry, right: Entry) {
  if (left.type !== right.type) return left.type === "folder" ? -1 : 1;
  return (
    collator.compare(left.name, right.name) ||
    (left.path < right.path ? -1 : Number(left.path > right.path))
  );
}

export function snapshot(root: Entry): Row[] {
  const rows: Row[] = [];
  const pending: { entry: Entry; parentId: string | null }[] = [
    { entry: root, parentId: null },
  ];
  while (pending.length) {
    const { entry, parentId } = pending.pop()!;
    const { path, name, type } = entry;
    const id = idFor(type, path);
    rows.push({ id, path, name, type, parentId });
    const children = entry.children?.slice().sort(sortEntries) ?? [];
    for (let i = children.length - 1; i >= 0; i--)
      pending.push({ entry: children[i], parentId: id });
  }
  return rows;
}

export function rebuild(rows: Row[]): Node {
  const nodes = new Map<string, Node>();
  for (const row of rows) {
    const node: Node = { ...row, children: [] };
    nodes.set(row.id, node);
    if (row.parentId !== null) nodes.get(row.parentId)!.children.push(node);
  }
  return nodes.get(rows[0].id)!;
}

export function structuralChange(
  root: string,
  path: string,
  type: Kind,
  previous?: string,
) {
  const matches = (candidate: string) =>
    within(root, candidate) || (type === "folder" && within(candidate, root));
  return (
    (type === "folder" ||
      isMarkdown(path) ||
      (previous !== undefined && isMarkdown(previous))) &&
    (matches(path) || (previous !== undefined && matches(previous)))
  );
}

import type { Node } from "./tree";
export interface Spacing {
  sibling: number;
  branch: number;
  level: number;
}
export const defaultSpacing: Spacing = { sibling: 15, branch: 32, level: 104 };
export interface Point {
  x: number;
  y: number;
}
export interface Box extends Point {
  width: number;
  height: number;
}
export interface Positioned extends Box {
  node: Node;
  depth: number;
  lane?: number;
  busY?: number;
}
export interface Edge {
  from: Positioned;
  to: Positioned;
  path: string;
}
export interface Layout {
  nodes: Positioned[];
  edges: Edge[];
  bounds: Box;
  byPath: Map<string, Positioned>;
}
export type Measure = (
  node: Node,
  depth: number,
) => { width: number; height: number };

// Measure only expanded branches. Compute spans bottom-up, then place each column.
export function layout(
  root: Node,
  expanded: (n: Node) => boolean,
  measure: Measure,
  space = defaultSpacing,
  viewport?: { width: number; height: number },
): Layout {
  const nodes: Positioned[] = [],
    edges: Edge[] = [],
    byPath = new Map<string, Positioned>();
  const widths: number[] = [],
    sizes: number[] = [],
    children: number[][] = [],
    gaps: number[] = [];
  function add(node: Node, depth: number) {
    const size = measure(node, depth);
    widths[depth] = Math.max(widths[depth] ?? 0, size.width);
    sizes.push(size.height);
    children.push([]);
    return nodes.push({ node, depth, x: 0, y: 0, ...size }) - 1;
  }
  add(root, 0);
  for (let i = 0; i < nodes.length; i++) {
    const b = nodes[i];
    if (expanded(b.node))
      for (const n of b.node.children) children[i].push(add(n, b.depth + 1));
  }
  // Only the sorted run of Markdown leaves can share rows. Folders retain full subtree spans.
  const grids = new Map<
    number,
    {
      start: number;
      rows: number;
      columns: number;
      stride: number;
      height: number;
      span: number;
    }
  >();
  for (let i = nodes.length - 1; i >= 0; i--) {
    const kids = children[i];
    gaps[i] =
      i === 0
        ? space.branch + 8
        : kids.some((j) => children[j].length)
          ? space.branch
          : space.sibling;
    let end = kids.length;
    if (viewport && viewport.width >= 640 && kids.length >= 12) {
      const start = kids.findIndex((j) => nodes[j].node.type === "file");
      if (
        start >= 0 &&
        kids.length - start >= 12 &&
        kids.slice(start).every((j) => nodes[j].node.type === "file")
      ) {
        const files = kids.slice(start);
        let maxW = 0,
          height = 0;
        for (const j of files) {
          maxW = Math.max(maxW, nodes[j].width);
          height = Math.max(height, nodes[j].height);
        }
        const stride = maxW + Math.max(46, space.level * 0.55);
        const available = viewport.width - 36 - nodes[i].width - space.level;
        const rowsFit = Math.max(
          7,
          Math.floor((viewport.height - 128) / (height + space.sibling)),
        );
        const columns = Math.min(
          5,
          Math.floor((available + stride - maxW) / stride),
          Math.ceil(files.length / rowsFit),
        );
        if (columns >= 2) {
          const rows = Math.ceil(files.length / columns);
          const span = rows * height + (rows - 1) * space.sibling + 26;
          grids.set(i, { start, rows, columns, stride, height, span });
          end = start;
        }
      }
    }
    const grid = grids.get(i);
    let span = grid?.span ?? 0;
    for (let k = 0; k < end; k++)
      span += sizes[kids[k]] + (k || grid ? gaps[i] : 0);
    sizes[i] = Math.max(sizes[i], span);
  }
  nodes[0].y = -nodes[0].height / 2;
  let width = 0;
  for (let i = 0; i < nodes.length; i++) {
    const from = nodes[i],
      a = from.x + from.width,
      y = from.y + from.height / 2;
    byPath.set(from.node.path, from);
    width = Math.max(width, a);
    const gap = space.level * (i === 0 ? 1.22 : 1);
    let top = y - sizes[i] / 2;
    const grid = grids.get(i);
    for (let k = 0; k < children[i].length; k++) {
      const j = children[i][k];
      if (grid && k >= grid.start) {
        const to = nodes[j],
          index = k - grid.start,
          lane = Math.floor(index / grid.rows),
          row = index % grid.rows;
        const left = from.x + from.width + gap;
        const bus = top + 6,
          stem = left - Math.min(32, gap * 0.72);
        to.lane = lane;
        to.busY = bus;
        to.x = left + lane * grid.stride;
        to.y =
          top +
          26 +
          row * (grid.height + space.sibling) +
          (grid.height - to.height) / 2;
        const cy = to.y + to.height / 2,
          rail = to.x - 18;
        // Each leaf has its own highlighted route. All rails stay in gutters.
        edges.push({
          from,
          to,
          path: `M ${a} ${y} C ${stem} ${y}, ${stem - 10} ${bus}, ${stem} ${bus} H ${rail - 6} Q ${rail} ${bus} ${rail} ${bus + 6} V ${cy - 7} Q ${rail} ${cy} ${rail + 7} ${cy} H ${to.x}`,
        });
        continue;
      }
      const to = nodes[j],
        cy = top + sizes[j] / 2;
      to.x = from.x + widths[from.depth] + gap;
      to.y = cy - to.height / 2;
      const approach = to.x - Math.min(22, gap * 0.3),
        bend = (a + approach) / 2;
      edges.push({
        from,
        to,
        path: `M ${a} ${y} C ${bend} ${y}, ${bend} ${cy}, ${approach} ${cy} L ${to.x} ${cy}`,
      });
      top += sizes[j] + gaps[i];
    }
  }
  return {
    nodes,
    edges,
    byPath,
    bounds: { x: 0, y: -sizes[0] / 2, width, height: sizes[0] },
  };
}

// Siblings do not overlap vertically. A binary search per column skips offscreen rows.
export class Columns {
  private columns: Positioned[][] = [];
  constructor(map: Layout) {
    const lanes = new Map<number, Positioned[]>();
    for (const b of map.nodes) {
      const key = b.depth * 8 + (b.lane ?? 0);
      let col = lanes.get(key);
      if (!col) {
        col = [];
        lanes.set(key, col);
        this.columns.push(col);
      }
      col.push(b);
    }
  }
  *visible(clip: Box) {
    for (const col of this.columns) {
      let lo = 0,
        hi = col.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1,
          b = col[mid];
        if (b.y + b.height < clip.y) lo = mid + 1;
        else hi = mid;
      }
      for (
        let i = lo;
        i < col.length && col[i].y <= clip.y + clip.height;
        i++
      ) {
        const b = col[i];
        if (b.x <= clip.x + clip.width && b.x + b.width >= clip.x) yield b;
      }
    }
  }
}

import { Motion } from "./motion";
import { Preview } from "./preview";
import { type Mode, modeAt } from "../core/zoom";
import type { App } from "obsidian";
import { setIcon } from "obsidian";
import {
  Columns,
  layout,
  type Box,
  type Layout,
  type Positioned,
  type Spacing,
  type Point,
} from "../core/layout";
import {
  fit,
  intersects,
  toWorld,
  zoomAt,
  type Transform,
} from "../core/geometry";
import type { Node } from "../core/tree";

export function tool(
  parent: HTMLElement,
  icon: string,
  label: string,
  action?: () => void,
) {
  const button = parent.createEl("button", {
    attr: { title: label, "aria-label": label },
    cls: "fa-tool",
  });
  setIcon(button, icon);
  if (action) button.onclick = action;
  return button;
}
const svg = "http://www.w3.org/2000/svg";
export class Scene {
  readonly canvas: HTMLElement;
  readonly world: HTMLElement;
  readonly layer: HTMLElement;
  readonly value: HTMLElement;
  readonly ruler: CanvasRenderingContext2D;
  private readonly paths: SVGPathElement[] = [];
  private readonly elements = new Map<string, HTMLElement>();
  private columns?: Columns;
  private active = new Set<string>();
  private selected = new Set<string>();
  private expanded = new Set<string>();
  private widthCache = new Map<string, number>();
  private font = "";
  map?: Layout;
  camera: Transform = { x: 0, y: 0, scale: 1 };
  onCamera = () => {};
  private motion: Motion;
  private preview: Preview;
  private mode?: Mode;
  private edgeCache?: { x: number; y: number; width: number; height: number };
  private buffer?: {
    compact: boolean;
    bounds: Box;
    scale: number;
    tiny: boolean;
    y: number;
    h: number;
    w: number;
  };
  private zoomText = "";
  private overviewNodes?: Positioned[];
  private modeLabel: HTMLElement;
  private primary?: string;
  private reflow?: () => void;
  semantic = true;
  smart = true;
  get destination() {
    return this.motion.target ?? this.camera;
  }
  set animated(v: boolean) {
    this.motion.enabled = v;
    this.host.toggleClass("fa-static", !v);
    if (!v) this.motion.stop();
  }
  interrupt() {
    this.motion.cancelCamera();
  }
  pauseForPointer() {
    if (!this.motion.target) return;
    this.interrupt();
    this.updatePreview(this.canvas.clientWidth, this.canvas.clientHeight);
    this.onCamera();
  }
  settle() {
    const dest = this.destination;
    this.motion.stop();
    this.apply(dest);
  }
  constructor(
    readonly host: HTMLElement,
    app: App,
    open: (p: string) => void,
  ) {
    const label = host.createSpan({ text: "目录导图，方向键导航，Esc 退出" });
    label.hidden = true;
    label.id = "fa-map-" + crypto.randomUUID();
    this.canvas = host.createDiv({
      cls: "fa-canvas",
      attr: {
        tabindex: 0,
        role: "tree",
        "aria-labelledby": label.id,
      },
    });
    this.motion = new Motion(this.canvas);
    this.preview = new Preview(app, this.canvas, open);
    this.world = this.canvas.createDiv("fa-world");
    const lines = host.ownerDocument.createElementNS(svg, "svg");
    lines.classList.add("fa-links");
    lines.setAttribute("width", "1");
    lines.setAttribute("height", "1");
    this.world.append(lines);
    for (const name of ["regular", "active", "overview"]) {
      const path = host.ownerDocument.createElementNS(svg, "path");
      path.classList.add(name);
      lines.append(path);
      this.paths.push(path);
    }
    this.layer = this.world.createDiv("fa-layer");
    this.ruler = host.ownerDocument.createElement("canvas").getContext("2d")!;
    const tools = host.createDiv("fa-tools");
    this.modeLabel = tools.createSpan("fa-mode");
    tool(tools, "locate-fixed", "定位选中节点").dataset.locate = "1";
    tools.createSpan("fa-rule");
    tool(tools, "minus", "缩小", () => this.zoom(1 / 1.2));
    this.value = tools.createEl("button", {
      cls: "fa-zoom",
      attr: { title: "还原到 100%" },
    });
    this.value.onclick = () => this.zoom(1 / this.destination.scale);
    tool(tools, "plus", "放大", () => this.zoom(1.2));
    tools.createSpan("fa-rule");
    tool(tools, "maximize", "适配画布", () => this.fit());
  }
  private measure = (n: Node, depth: number) => {
    const folder = n.type === "folder",
      size = !depth ? 18 : folder ? (depth === 1 ? 17 : 16) : 15;
    const key = size + "|" + n.name;
    let width = this.widthCache.get(key);
    if (width === undefined) {
      this.ruler.font = (folder ? 600 : 400) + " " + size + "px " + this.font;
      width = Math.min(320, Math.ceil(this.ruler.measureText(n.name).width));
      if (this.widthCache.size > 32000) this.widthCache.clear();
      this.widthCache.set(key, width);
    }
    const count =
      folder && !this.expanded.has(n.path)
        ? String(n.children.length).length * 7 + 11
        : 0;
    return {
      width: width + (!depth ? 67 : folder ? 74 + count : 47),
      height: depth ? 38 : 48,
    };
  };
  clear() {
    this.motion.stop();
    this.preview.hide();
    this.reflow = undefined;
    this.mode = undefined;
    this.overviewNodes = undefined;
    this.buffer = undefined;
    this.edgeCache = undefined;
    this.map = undefined;
    this.columns = undefined;
    this.layer.empty();
    this.elements.clear();
    this.paths.forEach((p) => p.setAttribute("d", ""));
  }
  build(root: Node, open: Set<string>, spacing: Spacing, anchor?: string) {
    const font = this.canvas.ownerDocument.defaultView!.getComputedStyle(
      this.canvas,
    ).fontFamily;
    if (font !== this.font) {
      this.widthCache.clear();
      this.font = font;
    }
    const last = this.map,
      cam = { ...this.camera };
    this.reflow = undefined;
    const before =
      last &&
      anchor &&
      last.nodes[0].node.path === root.path &&
      cam.scale >= 0.55
        ? this.motion.capture(this.elements, cam)
        : undefined;
    const prior = before?.size ? new Map(this.elements) : undefined;
    this.overviewNodes = undefined;
    this.buffer = undefined;
    this.edgeCache = undefined;
    const old = anchor && this.map?.byPath.get(anchor);
    this.expanded = open;
    const gap =
      this.canvas.clientWidth < 650
        ? { ...spacing, level: Math.min(60, spacing.level) }
        : spacing;
    this.map = layout(
      root,
      (n) => open.has(n.path),
      this.measure,
      gap,
      this.smart
        ? { width: this.canvas.clientWidth, height: this.canvas.clientHeight }
        : undefined,
    );
    this.columns = new Columns(this.map);
    const next = anchor && this.map.byPath.get(anchor);
    if (before?.size && prior && last)
      this.reflow = () => {
        for (const key of this.elements.keys()) prior.delete(key);
        const offset = {
          x: (cam.x - this.camera.x) / cam.scale,
          y: (cam.y - this.camera.y) / cam.scale,
          opacity: 1,
        };
        this.motion.transition(
          before,
          this.elements,
          last,
          this.map!,
          offset,
          prior,
        );
        if (this.motion.allowed && this.map!.edges.length < 700)
          for (const p of this.paths.slice(0, 2)) {
            p.getAnimations().forEach((a) => a.cancel());
            p.animate([{ opacity: 0.15 }, { opacity: 1 }], {
              duration: 190,
              easing: "ease-out",
            });
          }
      };
    if (old && next) {
      this.interrupt();
      this.camera.x += (old.x - next.x) * this.camera.scale;
      this.camera.y += (old.y - next.y) * this.camera.scale;
    }
  }
  highlight(ancestors: string[], selected: Set<string>) {
    this.primary = ancestors[ancestors.length - 1];
    this.active = new Set(ancestors);
    this.selected = selected;
    this.overviewNodes = undefined;
    this.buffer = undefined;
    this.edgeCache = undefined;
    this.paint();
    this.reflow?.();
    this.reflow = undefined;
  }
  private edges(clip: { x: number; y: number; width: number; height: number }) {
    if (!this.map) return;
    const cache = this.edgeCache;
    if (
      cache &&
      cache.x <= clip.x &&
      cache.y <= clip.y &&
      cache.x + cache.width >= clip.x + clip.width &&
      cache.y + cache.height >= clip.y + clip.height &&
      cache.height < clip.height * 3.5
    )
      return;
    const x1 = clip.x - clip.width * 0.28,
      y1 = clip.y - clip.height * 0.28,
      x2 = x1 + clip.width * 1.56,
      y2 = y1 + clip.height * 1.56;
    this.edgeCache = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
    const routes = [[], []] as string[][];
    const dense = this.map.edges.length > 650;
    for (const e of this.map.edges) {
      if (dense) {
        const { from, to } = e;
        if (to.x < x1 || from.x + from.width > x2) continue;
        // A multi-column trunk passes above its children. Include the head of that trunk.
        const top = to.busY ?? to.y;
        if (
          Math.min(from.y, top) > y2 ||
          Math.max(from.y + from.height, to.y + to.height) < y1
        )
          continue;
        if (
          this.mode === "overview" &&
          to.node.type === "file" &&
          !this.active.has(to.node.path)
        )
          continue;
      }
      routes[+this.active.has(e.to.node.path)].push(e.path);
    }
    for (const i of [0, 1]) {
      const d = routes[i].join(" ");
      if (this.paths[i].getAttribute("d") !== d)
        this.paths[i].setAttribute("d", d);
    }
  }
  paint() {
    if (!this.map || !this.columns) return;
    const { scale, x, y } = this.camera,
      w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    const viewport = {
      ...toWorld({ x: 0, y: 0 }, this.camera),
      width: w / scale,
      height: h / scale,
    };
    this.world.setCssStyles({
      transform: `translate(${x}px,${y}px) scale(${scale})`,
    });

    const mode = this.semantic ? modeAt(scale, this.mode) : "titles";
    if (mode !== this.mode) {
      this.buffer = undefined;
      this.edgeCache = undefined;
      this.canvas.dataset.mode = mode;
      this.mode = mode;
      this.modeLabel.setText(
        {
          overview: "总览",
          branches: "目录",
          titles: "标题",
          summary: "摘要",
          reading: "阅读",
        }[mode],
      );
    }
    if (this.modeLabel.hidden === this.semantic)
      this.modeLabel.hidden = !this.semantic;
    const zoomText =
      (scale < 0.1 ? (scale * 100).toFixed(1) : Math.round(scale * 100)) + "%";
    if (zoomText !== this.zoomText) {
      this.zoomText = zoomText;
      this.value.setText(zoomText);
    }

    // Reuse the padded node layer while the viewport is inside it.
    // Fixed-size captions depend on scale. Tiny maps also reserve space for the toolbar.
    const mini = mode === "overview" || mode === "branches";
    const tiny =
      mode === "overview" &&
      this.map.bounds.width * scale < Math.min(310, w * 0.44) &&
      scale < 0.22;
    const compact = !this.semantic && scale < 0.27;
    const cache = this.buffer;
    if (
      cache &&
      cache.tiny === tiny &&
      (!mini || cache.scale === scale) &&
      (!tiny || (cache.w === w && cache.h === h && cache.y === y)) &&
      cache.compact === compact &&
      cache.bounds.x <= viewport.x &&
      cache.bounds.y <= viewport.y &&
      cache.bounds.x + cache.bounds.width >= viewport.x + viewport.width &&
      cache.bounds.y + cache.bounds.height >= viewport.y + viewport.height &&
      cache.bounds.height <= viewport.height * 2
    ) {
      this.updatePreview(w, h);
      return;
    }
    const pad = (mini ? 110 : 85) / scale;
    const clip = {
      x: viewport.x - pad,
      y: viewport.y - pad,
      width: viewport.width + pad * 2,
      height: viewport.height + pad * 2,
    };
    this.buffer = { bounds: clip, scale, tiny, y, h, w, compact };
    this.edges(clip);
    const visible = new Set<string>(),
      marks: string[] = [];
    const occupied: { x: number; y: number; r: number; b: number }[] = [];
    const boxes = this.columns.visible(clip);
    const eligible = (b: Positioned) =>
      !b.depth ||
      this.selected.has(b.node.path) ||
      (b.node.type === "folder" &&
        (mode === "branches" || b.depth === 1 || this.active.has(b.node.path)));
    // Sort only labels competing for space. Notes drawn as strokes need no ordering.
    const candidates: Positioned[] = [];
    const showMarks = !tiny || this.map.nodes.length < 500;
    if (mini) {
      if (!showMarks) {
        // At atlas scale the only visible items are the top folders and the active path.
        this.overviewNodes ??= this.map.nodes.filter(eligible);
        for (const box of this.overviewNodes) {
          if (intersects(box, clip)) candidates.push(box);
        }
      } else {
        for (const box of boxes) {
          if (eligible(box)) candidates.push(box);
          else marks.push(`M${box.x} ${box.y + box.height / 2}h${box.width}`);
        }
      }
      candidates.sort(
        (a, b) =>
          Number(this.selected.has(b.node.path)) -
            Number(this.selected.has(a.node.path)) || a.depth - b.depth,
      );
    }
    const ordered = mini ? candidates : boxes;
    const leader: string[] = [];
    for (const box of ordered) {
      const path = box.node.path;
      let caption = false,
        shift = 0;
      if (mini) {
        if (occupied.length < 90) {
          if (tiny) shift = box.depth === 0 ? -Math.min(185, w * 0.38) : 32;
          const x0 = box.x * scale + shift,
            y0 = (box.y + box.height / 2) * scale;
          const width = Math.min(182, Math.max(80, box.width * 0.83));
          if (tiny && box.depth && y0 + y > h - 92 && !this.selected.has(path))
            continue;
          if (
            !occupied.some(
              (o) =>
                x0 < o.r + 8 &&
                x0 + width > o.x - 8 &&
                y0 < o.b + 16 &&
                y0 > o.y - 16,
            )
          ) {
            if (shift !== 0)
              leader.push(
                "M" +
                  box.x +
                  " " +
                  (box.y + box.height / 2) +
                  "h" +
                  shift / scale,
              );
            occupied.push({ x: x0, y: y0 - 14, r: x0 + width, b: y0 + 14 });
            caption = true;
          }
        }
      }
      if (
        (mini && !caption) ||
        (compact && box.depth && !this.selected.has(path))
      ) {
        if (showMarks)
          marks.push(`M${box.x} ${box.y + box.height / 2}h${box.width}`);
        continue;
      }
      visible.add(path);
      const existing = this.elements.get(path);
      if (cache && existing) {
        if (
          caption &&
          (cache.scale !== scale || cache.tiny !== tiny || cache.w !== w)
        )
          this.position(existing, box, caption, scale, shift);
        continue;
      }
      const node = this.render(box, caption, scale, shift);
      node.toggleClass("route", this.active.has(path));
      node.toggleClass("selected", this.selected.has(path));
      node.setAttribute("aria-selected", String(this.selected.has(path)));
    }
    for (const [key, div] of this.elements)
      if (!visible.has(key)) {
        div.remove();
        this.elements.delete(key);
      }
    this.updatePreview(w, h);
    if (leader.length) marks.push(...leader);
    this.paths[2].classList.toggle("leaders", tiny);
    const strokes = marks.join(" ");
    if (this.paths[2].getAttribute("d") !== strokes)
      this.paths[2].setAttribute("d", strokes);
  }
  private updatePreview(w: number, h: number) {
    const { x, y, scale } = this.camera;
    const selected = this.primary && this.map?.byPath.get(this.primary);
    if (
      (this.mode === "summary" || this.mode === "reading") &&
      selected &&
      selected.node.type === "file" &&
      this.elements.has(selected.node.path) &&
      !this.motion.target
    ) {
      const cx = (selected.x + selected.width / 2) * scale + x,
        cy = (selected.y + selected.height / 2) * scale + y;
      this.preview.show(
        cx >= 0 && cx <= w && cy >= 0 && cy <= h
          ? selected.node.path
          : undefined,
        this.mode,
        cx > w * 0.55,
      );
    } else this.preview.hide();
  }
  private render(
    box: Positioned,
    caption: boolean,
    scale: number,
    shift: number,
  ) {
    const { node, depth } = box,
      path = node.path,
      folder = node.type === "folder",
      open = this.expanded.has(path);
    const sig = JSON.stringify([
      node.name,
      caption,
      depth,
      open,
      node.children.length,
      node.type,
    ]);
    let div = this.elements.get(path);
    if (!div) {
      div = this.layer.createDiv({
        cls: "fa-node",
        attr: { "data-path": path, role: "treeitem" },
      });
      this.elements.set(path, div);
    }
    if (div.dataset.sig !== sig) {
      div.empty();
      div.toggleClass("caption", caption);
      div.dataset.sig = sig;
      div.toggleClass("folder", folder);
      div.toggleClass("root", depth === 0);
      div.toggleClass("first", depth === 1);
      div.setAttribute("aria-level", String(depth + 1));
      div.setAttribute("aria-label", node.name);
      div.title = path;
      const icon = div.createSpan("fa-symbol");
      setIcon(icon, folder ? (open ? "folder-open" : "folder") : "file-text");
      div.createSpan({ cls: "fa-name", text: node.name });
      if (folder) {
        div.setAttribute("aria-expanded", String(open));
        if (depth) {
          const fold = div.createSpan("fa-fold");
          if (!open || caption)
            fold.createSpan({ text: String(node.children.length) });
          setIcon(fold.createSpan(), open ? "chevron-down" : "chevron-right");
        }
        const plus = tool(div, "plus", "新建");
        plus.addClass("fa-add");
        plus.tabIndex = -1;
      }
    }
    this.position(div, box, caption, scale, shift);
    return div;
  }
  private position(
    div: HTMLElement,
    box: Positioned,
    caption: boolean,
    scale: number,
    shift: number,
  ) {
    if (!caption) {
      div.setCssStyles({
        width: box.width + "px",
        height: box.height + "px",
        transform: `translate(${box.x}px,${box.y}px)`,
      });
    } else {
      div.setCssStyles({
        width: Math.min(182, Math.max(80, box.width * 0.83)) + "px",
        height: "27px",
        transform:
          "translate(" +
          (box.x + shift / scale) +
          "px," +
          (box.y + box.height / 2 - 13.5 / scale) +
          "px) scale(" +
          1 / scale +
          ")",
      });
    }
  }
  private glide(to: Transform, duration = 215) {
    this.motion.move(
      { ...this.camera },
      to,
      (view) => {
        this.camera = view;
        this.paint();
        if (!this.motion.target) this.onCamera();
      },
      duration,
    );
  }
  apply(next: Transform) {
    this.interrupt();
    this.camera = next;
    this.paint();
    this.onCamera();
  }
  pan(dx: number, dy: number) {
    this.apply({
      ...this.camera,
      x: this.camera.x + dx,
      y: this.camera.y + dy,
    });
  }
  zoom(
    factor: number,
    at: Point = {
      x: this.canvas.clientWidth / 2,
      y: this.canvas.clientHeight / 2,
    },
  ) {
    this.glide(
      zoomAt(
        this.destination,
        at,
        Math.min(4, Math.max(0.000001, this.destination.scale * factor)),
      ),
      125,
    );
  }
  fit(animate = true) {
    if (!this.map || !this.canvas.clientWidth || !this.canvas.clientHeight)
      return;
    const view = fit(
      this.map.bounds,
      this.canvas.clientWidth,
      Math.max(1, this.canvas.clientHeight - 48),
    );
    if (view.scale > 1) {
      view.scale = 1;
      view.x = (this.canvas.clientWidth - this.map.bounds.width) / 2;
    }
    this.glide({ ...view, y: view.y + 14 }, animate ? 230 : 0);
  }
  center(path: string) {
    const b = this.map?.byPath.get(path);
    if (!b) return;
    const scale = Math.max(0.9, this.destination.scale);
    this.glide({
      scale,
      x: this.canvas.clientWidth / 2 - (b.x + b.width / 2) * scale,
      y: this.canvas.clientHeight / 2 - (b.y + b.height / 2) * scale - 14,
    });
  }
  showChildren(path: string) {
    const box = this.map?.byPath.get(path);
    if (!box?.node.children.length) return;
    const children = box.node.children
      .map((n) => this.map?.byPath.get(n.path))
      .filter((b): b is Positioned => !!b);
    if (!children.length) return;
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    const right = children.reduce((r, b) => Math.max(r, b.x + b.width), 0);
    const { x, y, scale } = this.camera;
    const next = Math.min(scale, Math.max(0.64, (w - 36) / (right - box.x)));
    const left = x + box.x * scale,
      top = y + box.y * scale;
    let nx = Math.min(left - box.x * next, w - 18 - right * next);
    nx = Math.max(nx, 16 - box.x * next);
    const first = children[0],
      last = children.reduce((a, b) => (a.y > b.y ? a : b));
    let ny = top - box.y * next;
    if ((last.y + last.height - first.y) * next < h - 100) {
      ny = Math.max(
        16 - first.y * next,
        Math.min(ny, h - 76 - (last.y + last.height) * next),
      );
    }
    if (next !== scale || Math.abs(nx - x) > 0.25 || Math.abs(ny - y) > 0.25)
      this.glide({ x: nx, y: ny, scale: next });
  }
  ensure(path: string) {
    const b = this.map?.byPath.get(path);
    if (!b) return;
    const { scale, x, y } = this.destination;
    const l = x + b.x * scale,
      t = y + b.y * scale;
    const dx =
      Math.max(14 - l, 0) -
      Math.max(l + b.width * scale - this.canvas.clientWidth + 14, 0);
    const dy =
      Math.max(14 - t, 0) -
      Math.max(t + b.height * scale - this.canvas.clientHeight + 70, 0);
    if (dx || dy) this.glide({ x: x + dx, y: y + dy, scale }, 165);
  }
}

import {
  ItemView,
  Menu,
  Notice,
  TFile,
  TFolder,
  WorkspaceLeaf,
  Scope,
  Modal,
  setIcon,
} from "obsidian";
import { Directory } from "../core/model";
import {
  within,
  remap,
  parentOf,
  structuralChange,
  snapshot,
  type Node,
} from "../core/tree";
import { IndexManager } from "../services/index";
import { defaultSpacing, type Spacing } from "../core/layout";
import type { SavedView } from "../settings";
import type FolderAtlas from "../main";
import { Scene, tool } from "./scene";
import { Picker, Confirm, Adjust } from "./controls";
import { gesture } from "./gestures";

export const viewType = "vault-branch-canvas-view";
type Undo = { file: TFile | TFolder; from: string; to: string; base: string };
export class AtlasView extends ItemView {
  scene!: Scene;
  base = "";
  private focusPath = "";
  private selected = "";
  private multi = new Set<string>();
  private expanded = new Set<string>();
  private history: SavedView[] = [];
  private moves: Undo[][] = [];
  private model?: Directory;
  private crumb!: HTMLElement;
  private stats!: HTMLElement;
  private blank!: HTMLElement;
  private menu?: Menu;
  private modal?: Modal;
  private editor?: HTMLInputElement;
  private cancelSearch?: () => void;
  private cancelDrag = () => false;
  private disposed = false;
  private busy = false;
  private saveTimer = 0;
  private eventTimer = 0;
  private changes = new Set<string>();
  private resize?: ResizeObserver;
  private lastWidth = 0;
  private lastHeight = 0;
  private win: Window;
  constructor(
    leaf: WorkspaceLeaf,
    private plugin: FolderAtlas,
  ) {
    super(leaf);
    this.win = this.contentEl.ownerDocument.defaultView!;
    this.scope = new Scope(this.app.scope);
    this.scope.register(["Mod"], "F", (e) => {
      if (!e.repeat && !this.editor) this.search();
      return false;
    });
    this.scope.register([], "F2", (e) => {
      if (e.target !== this.scene?.canvas || !this.current || this.editor)
        return;
      this.inline(this.selected, "rename");
      return false;
    });
  }
  getViewType() {
    return viewType;
  }
  getDisplayText() {
    return "Folder Atlas";
  }
  getIcon() {
    return "git-fork";
  }
  private get settings() {
    return this.plugin.settings;
  }
  private get service() {
    return this.plugin.vaultService;
  }
  private get current() {
    return this.model?.nodes.get(this.selected);
  }
  async onOpen() {
    const host = this.contentEl;
    host.empty();
    host.addClass("fa-view");
    this.theme();
    const head = host.createDiv("fa-top");
    const brand = head.createEl("button", {
      cls: "fa-brand",
      attr: { title: "选择根目录", "aria-label": "选择根目录" },
    });
    setIcon(brand.createSpan(), "git-fork");
    brand.createSpan({ text: "Folder Atlas" });
    brand.onclick = () => this.pick();
    head.createSpan("fa-rule");
    this.crumb = head.createDiv("fa-crumb");
    const search = tool(head, "search", "搜索节点", () => this.search());
    search.addClass("fa-find");
    search.createSpan({ text: "搜索" });
    search.createEl("kbd", { text: "Ctrl F" });
    const settings = tool(head, "sliders-horizontal", "视图设置", () =>
      this.options(settings),
    );
    const more = tool(head, "ellipsis", "更多操作", () => this.more(more));
    this.scene = new Scene(host, this.app, (p) => this.openNode(p));
    this.scene.animated = this.settings.motion;
    this.scene.smart = this.settings.columns;
    this.scene.semantic = this.settings.semantic;
    this.scene.onCamera = () => this.queueSave();
    this.scene.host.querySelector<HTMLButtonElement>("[data-locate]")!.onclick =
      () => this.locate();
    this.stats = host.createDiv("fa-stats");
    this.blank = host.createDiv("fa-empty");
    this.blank.hidden = true;
    this.cancelDrag = gesture(this.scene, {
      select: (p, multi) => this.select(p, !multi, multi),
      open: (p) => this.openNode(p),
      add: (p, b) => this.addMenu(p, b),
      context: (p, e) => this.context(p, e),
      canDrop: (p, to) => this.canDrop(p, to),
      drop: (p, to) => this.move(p, to),
      peek: (p) => {
        this.expanded.add(p);
        this.draw(p);
      },
    });
    this.registerDomEvent(host, "keydown", (e) => this.key(e));
    this.registerDomEvent(this.scene.canvas, "mouseover", (e) => {
      const target = (e.target as Element).closest<HTMLElement>(".fa-node");
      const path = target?.dataset.path;
      if (
        target &&
        path &&
        this.model?.nodes.get(path)?.type === "file" &&
        !target.contains(e.relatedTarget as HTMLElement | null)
      )
        this.app.workspace.trigger("hover-link", {
          event: e,
          source: viewType,
          hoverParent: this,
          targetEl: target,
          linktext: path,
          sourcePath: "",
        });
    });
    const changed = (file: TFile | TFolder | string, old?: string) => {
      const path = typeof file === "string" ? file : file.path;
      if (
        !this.base ||
        !structuralChange(
          this.base,
          path,
          file instanceof TFolder ? "folder" : "file",
          old,
        )
      )
        return;
      if (old) {
        this.renameState(old, path);
        this.changes.add(old);
      }
      this.changes.add(path);
      this.win.clearTimeout(this.eventTimer);
      this.eventTimer = this.win.setTimeout(() => this.flush(), 65);
    };
    this.registerEvent(
      this.app.vault.on("create", (f) =>
        changed(f instanceof TFolder ? f : f.path),
      ),
    );
    this.registerEvent(
      this.app.vault.on("delete", (f) =>
        changed(f instanceof TFolder ? f : f.path),
      ),
    );
    this.registerEvent(
      this.app.vault.on("rename", (f, old) =>
        changed(f instanceof TFolder ? f : f.path, old),
      ),
    );
    this.registerEvent(
      this.app.workspace.on("css-change", () => this.draw(this.selected)),
    );
    this.resize = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = this.scene.canvas;
      if (!w || !h) return;
      if (this.lastWidth && this.scene.map) {
        this.scene.pan((w - this.lastWidth) / 2, (h - this.lastHeight) / 2);
        if (this.lastWidth !== w || this.lastHeight !== h)
          this.draw(this.selected);
      } else if (this.scene.map) this.scene.paint();
      this.lastWidth = w;
      this.lastHeight = h;
    });
    this.resize.observe(this.scene.canvas);
    this.app.workspace.onLayoutReady(() => {
      if (this.disposed || this.base) return;
      if (this.settings.root) this.switchTo(this.settings.root);
      else this.empty("选择文件夹，开始浏览");
    });
  }
  async onClose() {
    this.cancelSearch?.();
    this.saveNow();
    this.disposed = true;
    this.win.clearTimeout(this.saveTimer);
    this.win.clearTimeout(this.eventTimer);
    this.cancelDrag();
    this.menu?.hide();
    this.modal?.close();
    this.resize?.disconnect();
    this.scene.clear();
    this.contentEl.empty();
    this.contentEl.removeClass("fa-view");
  }
  private empty(message: string) {
    this.scene.clear();
    this.stats.empty();
    this.crumb.empty();
    this.blank.empty();
    this.blank.hidden = false;
    this.blank.createEl("p", { text: message });
    this.blank.createEl("button", {
      text: "选择根目录",
      cls: "mod-cta",
    }).onclick = () => this.pick();
  }
  private theme() {
    const el = this.contentEl;
    el.toggleClass("fa-plain", !this.settings.dots);
    el.toggleClass("fa-dark", this.settings.theme === "dark");
    el.toggleClass("fa-light", this.settings.theme === "light");
  }
  private snapshot(): SavedView {
    return {
      base: this.base,
      focus: this.focusPath,
      expanded: [...this.expanded],
      selected: this.selected,
      camera: { ...this.scene.destination },
    };
  }
  private restore(s: SavedView) {
    if (!this.model || s.base !== this.base) return;
    this.focusPath =
      this.model.nodes.get(s.focus)?.type === "folder" ? s.focus : this.base;
    this.selected =
      this.model.nodes.has(s.selected) && within(this.focusPath, s.selected)
        ? s.selected
        : this.focusPath;
    this.expanded = new Set(
      s.expanded.filter((p) => this.model?.nodes.get(p)?.type === "folder"),
    );
    this.multi.clear();
    this.scene.interrupt();
    if (s.camera) this.scene.camera = { ...s.camera };
    this.draw();
    if (!s.camera) this.initial();
  }
  private remember(s = this.snapshot()) {
    this.history.push(s);
    if (this.history.length > 40) this.history.shift();
  }
  private queueSave() {
    if (this.disposed || this.cancelSearch) return;
    this.win.clearTimeout(this.saveTimer);
    this.saveTimer = this.win.setTimeout(() => this.saveNow(), 300);
  }
  private saveNow() {
    this.win.clearTimeout(this.saveTimer);
    if (
      !this.base ||
      this.disposed ||
      this.cancelSearch ||
      !this.model?.nodes.has(this.base)
    )
      return;
    this.settings.root = this.base;
    this.settings.focusPath = this.selected;
    this.settings.views = [
      this.snapshot(),
      ...this.settings.views.filter((v) => v.base !== this.base),
    ].slice(0, 30);
    void this.plugin.save();
  }
  private renameState(old: string, path: string) {
    const move = (v: string) => remap(v, old, path);
    const transform = (s: SavedView) => ({
      ...s,
      base: move(s.base),
      focus: move(s.focus),
      selected: move(s.selected),
      expanded: s.expanded.map(move),
    });
    this.settings.views = this.settings.views.map(transform);
    this.history = this.history.map(transform);
    this.focusPath = move(this.focusPath);
    this.base = move(this.base);
    this.selected = move(this.selected);
    this.expanded = new Set([...this.expanded].map(move));
    this.multi = new Set([...this.multi].map(move));
  }
  pick() {
    this.modal?.close();
    this.modal = new Picker(
      this.app,
      this.service.folders(),
      "选择根目录，输入名称或路径",
      (f) => this.switchTo(f.path),
    );
    this.modal.open();
  }
  switchTo(base: string) {
    if (this.busy) return;
    this.cancelSearch?.();
    this.editor?.blur();
    this.saveNow();
    this.cancelDrag();
    this.history = [];
    this.changes.clear();
    this.multi.clear();
    this.scene.clear();
    this.base = this.focusPath = this.selected = base;
    this.model = new Directory(base, (p) => this.service.tree(p));
    if (this.model.nodes.get(base)?.type !== "folder") {
      this.empty("目录不可用，请重新选择");
      return;
    }
    this.blank.hidden = true;
    const saved = this.settings.views.find((s) => s.base === base);
    if (saved) this.restore(saved);
    else {
      this.expanded = new Set([base]);
      const old = this.settings.root === base ? this.settings.focusPath : null;
      if (old && this.model.nodes.has(old)) {
        this.selected = old;
        this.revealPath(old);
      }
      this.draw();
      this.initial();
    }
    this.scene.canvas.focus({ preventScroll: true });
    this.queueSave();
  }
  private initial() {
    const scene = this.scene,
      b = scene.map?.bounds;
    if (!b) return;
    if (
      b.height > scene.canvas.clientHeight * 1.6 ||
      b.width > scene.canvas.clientWidth * 1.55
    )
      scene.apply({ x: 24, y: scene.canvas.clientHeight / 2 - 18, scale: 1 });
    else scene.fit(false);
  }
  refresh() {
    if (!this.base) {
      this.pick();
      return;
    }
    this.changes.add(this.base);
    this.flush();
  }
  exportIndex() {
    const base = this.base;
    if (!base || !this.current) return;
    const manager = new IndexManager(this.service);
    void this.run(async () => {
      await manager.sync(base, () => {
        if (this.disposed || this.base !== base) return null;
        const entry = this.service.tree(base);
        return entry?.type === "folder" ? snapshot(entry) : null;
      });
      if (!this.disposed && this.base === base)
        new Notice("已同步当前根目录的 JSON 索引");
    });
  }
  private flush() {
    this.win.clearTimeout(this.eventTimer);
    if (!this.model || this.disposed || !this.changes.size) return;
    this.cancelSearch?.();
    if (this.model.root !== this.base)
      this.model = new Directory(this.base, (p) => this.service.tree(p));
    else this.model.update(this.changes);
    this.changes.clear();
    if (this.model.nodes.get(this.base)?.type !== "folder") {
      this.empty("目录不可用，请重新选择");
      return;
    }
    this.blank.hidden = true;
    if (this.model.nodes.get(this.focusPath)?.type !== "folder")
      this.focusPath = this.base;
    while (
      !this.current &&
      within(this.focusPath, this.selected) &&
      this.selected !== this.focusPath
    )
      this.selected = parentOf(this.selected);
    if (!this.current || !within(this.focusPath, this.selected))
      this.selected = this.focusPath;
    for (const p of this.expanded)
      if (!this.model.nodes.has(p)) this.expanded.delete(p);
    this.multi.clear();
    this.draw(this.selected);
  }
  private draw(anchor?: string) {
    const n = this.model?.nodes.get(this.focusPath);
    if (!n) return;
    this.scene.build(n, this.expanded, this.settings.spacing, anchor);
    if (!this.scene.map?.byPath.has(this.selected))
      this.selected = this.focusPath;
    this.highlight();
    const folderCount = Array.from(this.model!.nodes.values()).reduce(
      (s, c) => s + Number(c.type === "folder"),
      0,
    );
    this.stats.empty();
    setIcon(this.stats.createSpan(), "folder");
    this.stats.createSpan({ text: folderCount + " 个文件夹" });
    setIcon(this.stats.createSpan(), "file-text");
    this.stats.createSpan({
      text: this.model!.nodes.size - folderCount + " 篇笔记",
    });
  }
  private highlight() {
    if (!this.model) return;
    const path = this.model.ancestors(this.selected);
    this.scene.highlight(path, new Set([...this.multi, this.selected]));
    this.crumb.empty();
    for (const p of path) {
      const n = this.model.nodes.get(p);
      if (n?.type !== "folder") continue;
      if (this.crumb.childElementCount)
        setIcon(this.crumb.createSpan(), "chevron-right");
      const b = this.crumb.createEl("button", {
        text: n.name,
        attr: { title: p },
      });
      b.onclick = () => this.focus(p);
    }
    this.crumb.scrollLeft = this.crumb.scrollWidth;
    this.queueSave();
  }
  private select(path: string, toggle = false, multi = false) {
    const n = this.model?.nodes.get(path);
    if (!n) return;
    if (multi) {
      if (!this.multi.size && this.selected !== this.focusPath)
        this.multi.add(this.selected);
      if (this.multi.has(path)) {
        this.multi.delete(path);
        this.selected = [...this.multi].pop() ?? path;
      } else {
        this.multi.add(path);
        this.selected = path;
      }
    } else {
      this.selected = path;
      this.multi.clear();
    }
    if (toggle && n.type === "folder") {
      if (this.expanded.has(path)) this.expanded.delete(path);
      else this.expanded.add(path);
      this.draw(path);
      if (this.expanded.has(path)) this.scene.showChildren(path);
    } else this.highlight();
    this.scene.ensure(path);
  }
  private revealPath(path: string) {
    if (!this.model) return;
    if (!within(this.focusPath, path)) this.focusPath = this.base;
    for (const a of this.model.ancestors(path).slice(0, -1))
      this.expanded.add(a);
    this.selected = path;
    this.multi.clear();
  }
  showFile(path: string) {
    if (!this.base || !within(this.base, path)) this.switchTo(parentOf(path));
    if (this.model?.nodes.has(path)) {
      this.remember();
      this.revealPath(path);
      this.draw();
      this.locate();
    }
  }
  focus(path: string) {
    if (!this.model?.nodes.has(path)) return;
    this.remember();
    this.selected = this.focusPath = path;
    this.multi.clear();
    this.expanded.add(path);
    this.draw();
    this.initial();
  }
  locate() {
    if (this.current) this.scene.center(this.selected);
    else this.pick();
  }
  collapse() {
    if (!this.current) return;
    this.remember();
    this.expanded.clear();
    this.selected = this.focusPath;
    this.multi.clear();
    this.draw();
    this.scene.fit();
  }
  private openNode(p: string) {
    if (this.model?.nodes.get(p)?.type === "file")
      void this.service.open(p).catch((e) => this.error(e));
    else this.select(p, true);
  }

  search() {
    if (!this.current) {
      this.pick();
      return;
    }
    this.cancelSearch?.();
    this.editor?.blur();
    const previous = this.snapshot(),
      panel = this.contentEl.createDiv("fa-search");
    const input = panel.createEl("input", {
      type: "search",
      placeholder: "名称、路径或拼音首字母",
      attr: { "aria-label": "搜索节点" },
    });
    const results = panel.createDiv("fa-results");
    let hits: Node[] = [],
      idx = 0;
    const outside = (e: PointerEvent) => {
      if (!panel.contains(e.target as HTMLElement)) close();
    };
    const close = (p?: string) => {
      if (!panel.isConnected) return;
      this.contentEl.ownerDocument.removeEventListener(
        "pointerdown",
        outside,
        true,
      );
      panel.remove();
      this.cancelSearch = undefined;
      if (!p || !this.model?.nodes.has(p)) this.restore(previous);
      if (p && this.model?.nodes.has(p)) {
        this.remember(previous);
        this.expanded = new Set(previous.expanded);
        this.focusPath = previous.focus;
        this.revealPath(p);
        this.draw();
        this.locate();
      }
      this.scene.canvas.focus({ preventScroll: true });
    };
    this.cancelSearch = () => close();
    this.contentEl.ownerDocument.addEventListener("pointerdown", outside, true);
    const mark = (i: number, preview = true) => {
      if (!hits.length) return;
      idx = (i + hits.length) % hits.length;
      Array.from(results.children).forEach((b, j) =>
        b.toggleClass("hot", idx === j),
      );
      results.children[idx]?.scrollIntoView({ block: "nearest" });
      if (preview) {
        this.expanded = new Set(previous.expanded);
        this.focusPath = previous.focus;
        this.revealPath(hits[idx].path);
        this.draw();
        this.locate();
      }
    };
    const update = () => {
      hits = this.model!.search(input.value);
      results.empty();
      if (!hits.length) {
        results.createDiv({ text: "没有匹配的项目" });
        this.restore(previous);
        return;
      }
      for (const n of hits) {
        const b = results.createEl("button");
        setIcon(b.createSpan(), n.type === "file" ? "file-text" : "folder");
        const text = b.createSpan();
        const q = input.value.trim(),
          start = n.name.toLowerCase().indexOf(q.toLowerCase());
        if (q && start >= 0) {
          text.appendText(n.name.slice(0, start));
          text.createEl("mark", {
            text: n.name.slice(start, start + q.length),
          });
          text.appendText(n.name.slice(start + q.length));
        } else text.setText(n.name);
        text.createEl("small", { text: n.path });
        b.onclick = () => close(n.path);
      }
      if (!input.value) this.restore(previous);
      mark(0, !!input.value);
    };
    input.oninput = update;
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (["Escape", "Enter", "ArrowDown", "ArrowUp"].includes(e.key)) {
        e.stopPropagation();
        e.preventDefault();
      }
      if (e.key === "Escape") close();
      if (e.key === "Enter" && hits[idx]) close(hits[idx].path);
      if (e.key === "ArrowUp" || e.key === "ArrowDown")
        mark(idx + (e.key === "ArrowDown" ? 1 : -1));
    };
    update();
    input.focus();
  }
  private key(e: KeyboardEvent) {
    if (e.isComposing || this.editor || e.defaultPrevented) return;
    if (e.key === "Escape" && this.cancelSearch) {
      e.preventDefault();
      this.cancelSearch();
      return;
    }
    if (e.target !== this.scene.canvas || !this.current || e.altKey) return;
    const p = this.selected,
      n = this.current;
    if (e.ctrlKey || e.metaKey) {
      if (e.key === "0") this.scene.fit();
      else if (e.key.toLowerCase() === "z") void this.undo();
      else if (e.key.toLowerCase() === "f") this.search();
      else return;
      e.preventDefault();
      return;
    }
    const siblings = this.model?.nodes.get(parentOf(p))?.children ?? [];
    switch (e.key) {
      case "Escape": {
        if (this.cancelDrag()) break;
        if (this.multi.size) {
          this.multi.clear();
          this.highlight();
          break;
        }
        const s = this.history.pop();
        if (s) this.restore(s);
        else this.contentEl.querySelector<HTMLElement>(".fa-find")?.focus();
        break;
      }
      case "ArrowLeft":
        if (this.expanded.has(p)) this.select(p, true);
        else if (p !== this.focusPath) this.select(parentOf(p));
        break;
      case "ArrowRight":
        if (n.type === "folder" && !this.expanded.has(p)) this.select(p, true);
        else if (n.children.length) this.select(n.children[0].path);
        break;
      case "ArrowUp":
      case "ArrowDown": {
        const next =
          siblings[siblings.indexOf(n) + (e.key === "ArrowDown" ? 1 : -1)];
        if (next && p !== this.focusPath) this.select(next.path);
        break;
      }
      case "Enter":
        this.openNode(p);
        break;
      case " ":
        this.select(p, true);
        break;
      case "F2":
        this.inline(p, "rename");
        break;
      case "Tab":
        this.inline(
          n.type === "folder" ? p : parentOf(p),
          e.shiftKey ? "folder" : "file",
        );
        break;
      case "Delete":
        this.remove(p);
        break;
      case "ContextMenu":
      case "F10":
        if (e.key !== "F10" || e.shiftKey) this.context(p);
        else return;
        break;
      case "+":
      case "=":
        this.scene.zoom(1.2);
        break;
      case "-":
        this.scene.zoom(1 / 1.2);
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }
  private error(e: unknown) {
    new Notice(
      "Folder Atlas · " + (e instanceof Error ? e.message : String(e)),
    );
  }
  private async run(fn: () => Promise<void>) {
    if (this.busy) {
      new Notice("请稍候，正在处理文件");
      return;
    }
    this.busy = true;
    try {
      await fn();
    } catch (e) {
      this.error(e);
    } finally {
      this.busy = false;
      this.flush();
    }
  }
  private complete(p: string) {
    if (this.disposed) return;
    this.changes.add(p);
    this.flush();
    if (this.model?.nodes.has(p)) {
      this.revealPath(p);
      this.draw();
      this.scene.ensure(p);
    }
  }
  private inline(p: string, kind: "file" | "folder" | "rename") {
    if (this.busy || this.editor || !this.model) return;
    const n = this.model.nodes.get(p),
      file = this.app.vault.getAbstractFileByPath(p);
    if (!n || !file || (kind === "rename" && p === "/")) return;
    if (kind !== "rename" && !(file instanceof TFolder)) return;
    const b = this.scene.map?.byPath.get(p);
    if (!b) return;
    this.scene.ensure(p);
    this.scene.settle();
    const { x, y, scale } = this.scene.camera;
    const input = (this.editor = this.scene.canvas.createEl("input", {
      cls: "fa-editor",
      placeholder: kind === "file" ? "笔记名称" : "文件夹名称",
    }));
    input.setAttribute(
      "aria-label",
      kind === "rename" ? "重命名" : input.placeholder,
    );
    input.setCssStyles({
      left:
        Math.max(
          6,
          Math.min(
            this.scene.canvas.clientWidth - 248,
            x + b.x * scale + (kind === "rename" ? 0 : b.width * scale + 16),
          ),
        ) + "px",
      top:
        Math.max(
          6,
          Math.min(this.scene.canvas.clientHeight - 50, y + b.y * scale),
        ) + "px",
    });
    if (kind === "rename") input.value = n.name;
    const close = () => {
      input.onblur = null;
      this.editor = undefined;
      input.remove();
    };
    input.onblur = () => {
      if (!input.readOnly) close();
    };
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.isComposing || input.readOnly) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        this.scene.canvas.focus();
        return;
      }
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (!input.value.trim()) {
        new Notice("请输入名称");
        return;
      }
      const name = input.value;
      input.readOnly = true;
      void this.run(async () => {
        try {
          if (
            !(file instanceof TFile || file instanceof TFolder) ||
            file.path !== p ||
            this.app.vault.getAbstractFileByPath(p) !== file
          )
            throw Error("目录已改变，请重新选择");
          let result: string;
          if (kind === "rename") {
            result = await this.service.renameNode(file, p, name);
            if (result !== p)
              this.record([{ file, from: p, to: result, base: this.base }]);
          } else if (file instanceof TFolder) {
            const child =
              kind === "file"
                ? await this.service.createNote(file, p, name)
                : await this.service.createFolder(file, p, name);
            result = child.path;
          } else return;
          close();
          this.complete(result);
          this.scene.canvas.focus();
          if (kind === "file" && !this.disposed)
            await this.service.open(result, false);
        } catch (e) {
          input.readOnly = false;
          input.focus();
          input.select();
          throw e;
        }
      });
    };
    input.focus();
    input.select();
  }
  private sources(p: string) {
    const list = this.multi.has(p) ? [...this.multi] : [p];
    return list.filter(
      (path) => !list.some((a) => path !== a && within(a, path)),
    );
  }
  private canDrop(p: string, to: string) {
    return (
      this.model?.nodes.get(to)?.type === "folder" &&
      within(this.base, to) &&
      this.sources(p).every(
        (path) =>
          path !== this.base &&
          within(this.base, path) &&
          !within(path, to) &&
          parentOf(path) !== to,
      )
    );
  }
  private destination(p: string) {
    this.modal = new Picker(
      this.app,
      this.service.folders().filter((f) => this.canDrop(p, f.path)),
      "选择目标文件夹",
      (f) => this.move(p, f.path),
    );
    this.modal.open();
  }
  private record(batch: Undo[]) {
    if (batch.length) {
      this.moves.push(batch);
      if (this.moves.length > 30) this.moves.shift();
    }
  }
  private move(p: string, to: string) {
    if (!this.canDrop(p, to)) return;
    const folder = this.service.folder(to);
    if (!folder) return;
    const paths = this.sources(p);
    void this.run(async () => {
      const files = paths.map((path) => ({
        file: this.service.node(path),
        path,
      }));
      const names = new Set<string>();
      for (const { file } of files) {
        const name = file.name.toLowerCase();
        if (
          names.has(name) ||
          folder.children.some((c) => c.name.toLowerCase() === name)
        )
          throw Error("存在同名项目，移动已取消");
        names.add(name);
      }
      const moved: Undo[] = [];
      try {
        for (const { file, path } of files) {
          const result = await this.service.moveNode(file, path, folder, to);
          moved.push({ file, from: path, to: result, base: this.base });
          this.changes.add(path);
          this.changes.add(result);
        }
      } finally {
        this.record(moved);
        if (moved.length) {
          this.complete(moved[0].to);
          new Notice(
            "已移动 " + moved.length + " 项，可在导图中按 Ctrl+Z 撤销",
          );
        }
      }
    });
  }
  async undo() {
    const batch = this.moves[this.moves.length - 1];
    if (!batch?.length || batch[0].base !== this.base) {
      new Notice("当前目录没有可撤销的移动或重命名");
      return;
    }
    await this.run(async () => {
      let path = "";
      while (batch.length) {
        const item = batch[batch.length - 1];
        if (this.service.node(item.to) !== item.file)
          throw Error("原项目已改变，已停止撤销");
        const parent = this.service.folder(parentOf(item.from));
        if (!parent) throw Error("原目录不存在");
        if (parentOf(item.to) === parent.path) {
          const filename = item.from.slice(item.from.lastIndexOf("/") + 1);
          path = await this.service.renameNode(
            item.file,
            item.to,
            item.file instanceof TFile ? filename.slice(0, -3) : filename,
          );
        } else
          path = await this.service.moveNode(
            item.file,
            item.to,
            parent,
            parent.path,
          );
        batch.pop();
        this.changes.add(item.to);
        this.changes.add(path);
      }
      this.moves.pop();
      this.complete(path);
    });
  }
  private remove(p: string) {
    if (p === "/" || this.busy || this.multi.size > 1) return;
    const file = this.app.vault.getAbstractFileByPath(p);
    if (!(file instanceof TFolder || file instanceof TFile)) return;
    const message =
      p +
      (file instanceof TFolder
        ? "\n包含其中的所有文件、附件和子文件夹。"
        : "") +
      "\n将按照 Obsidian 的删除设置处理。";
    this.modal = new Confirm(
      this.app,
      "删除“" + file.name + "”？",
      message,
      () =>
        void this.run(async () => {
          await this.service.deleteNode(file, p);
          this.changes.add(p);
          this.flush();
        }),
    );
    this.modal.open();
  }

  private panel() {
    this.menu?.hide();
    const menu = (this.menu = new Menu());
    const add = (
      title: string,
      icon: string,
      fn: () => void,
      checked?: boolean,
    ) =>
      menu.addItem((i) => {
        i.setTitle(title)
          .setIcon(icon)
          .onClick(() => {
            this.scene.canvas.focus({ preventScroll: true });
            fn();
          });
        if (checked !== undefined) i.setChecked(checked);
      });
    return {
      menu,
      add,
      show: (b: HTMLElement) => {
        const r = b.getBoundingClientRect();
        menu.showAtPosition(
          { x: r.left, y: r.bottom + 4 },
          this.contentEl.ownerDocument,
        );
      },
    };
  }
  private addMenu(p: string, b: HTMLElement) {
    const { add, show } = this.panel();
    add("新建笔记", "file-plus", () => this.inline(p, "file"));
    add("新建文件夹", "folder-plus", () => this.inline(p, "folder"));
    show(b);
  }
  private context(p: string, e?: MouseEvent) {
    const n = this.model?.nodes.get(p);
    if (!n) return;
    if (!this.multi.has(p)) this.select(p);
    const { menu, add } = this.panel(),
      folder = n.type === "folder" ? p : parentOf(p);
    if (this.multi.size <= 1) {
      if (n.type === "folder") {
        add(this.expanded.has(p) ? "收起" : "展开", "folder-open", () =>
          this.select(p, true),
        );
        add("聚焦此目录", "locate-fixed", () => this.focus(p));
      } else add("打开笔记", "file-text", () => this.openNode(p));
      menu.addSeparator();
      add("新建笔记", "file-plus", () => this.inline(folder, "file"));
      add("新建文件夹", "folder-plus", () => this.inline(folder, "folder"));
      if (p !== "/") add("重命名", "pencil", () => this.inline(p, "rename"));
    }
    if (p !== this.base)
      add(
        this.multi.size > 1 ? "移动 " + this.multi.size + " 项到…" : "移动到…",
        "folder-input",
        () => this.destination(p),
      );
    if (p !== "/" && this.multi.size <= 1) {
      menu.addSeparator();
      add("删除…", "trash-2", () => this.remove(p));
    }
    if (e) menu.showAtMouseEvent(e);
    else {
      const r = this.scene.canvas.getBoundingClientRect(),
        b = this.scene.map?.byPath.get(p),
        c = this.scene.camera;
      menu.showAtPosition(
        {
          x: r.left + c.x + (b?.x ?? 0) * c.scale,
          y: r.top + c.y + ((b?.y ?? 0) + 32) * c.scale,
        },
        this.contentEl.ownerDocument,
      );
    }
  }
  private options(b: HTMLElement) {
    const { menu, add, show } = this.panel();
    const change = (s: Spacing) => {
      this.settings.spacing = s;
      this.draw(this.selected);
      void this.plugin.save();
    };
    for (const [label, s] of [
      ["紧凑", { sibling: 9, branch: 18, level: 68 }],
      ["标准", defaultSpacing],
      ["宽松", { sibling: 22, branch: 44, level: 138 }],
    ] as const)
      add(
        label,
        "align-horizontal-space-between",
        () => change(s),
        JSON.stringify(s) === JSON.stringify(this.settings.spacing),
      );
    for (const [key, title, icon] of [
      ["motion", "平滑动画", "waves"],
      ["columns", "智能分列", "columns-3"],
      ["semantic", "语义缩放", "scan-eye"],
    ] as const) {
      add(
        title,
        icon,
        () => {
          this.settings[key] = !this.settings[key];
          this.scene.animated = this.settings.motion;
          this.scene.smart = this.settings.columns;
          this.scene.semantic = this.settings.semantic;
          this.draw(this.selected);
          void this.plugin.save();
        },
        this.settings[key],
      );
    }
    add("自定义间距…", "sliders-horizontal", () => {
      this.modal = new Adjust(this.app, this.settings.spacing, change);
      this.modal.open();
    });
    menu.addSeparator();
    add(
      "点阵背景",
      "grid-3x3",
      () => {
        this.settings.dots = !this.settings.dots;
        this.theme();
        void this.plugin.save();
      },
      this.settings.dots,
    );
    for (const [key, name] of [
      ["auto", "跟随 Obsidian"],
      ["light", "浅色"],
      ["dark", "深色"],
    ] as const) {
      add(
        name,
        key === "dark" ? "moon" : key === "light" ? "sun" : "palette",
        () => {
          this.settings.theme = key;
          this.theme();
          void this.plugin.save();
        },
        this.settings.theme === key,
      );
    }
    show(b);
  }
  private more(b: HTMLElement) {
    const { menu, add, show } = this.panel();
    add("切换根目录…", "folder-open", () => this.pick());
    for (const v of this.settings.views
      .filter((v) => v.base !== this.base && this.service.folder(v.base))
      .slice(0, 4))
      add(v.base, "history", () => this.switchTo(v.base));
    if (this.current) {
      menu.addSeparator();
      if (this.history.length)
        add("返回上一视角", "arrow-left", () =>
          this.restore(this.history.pop()!),
        );
      add("回到根目录", "house", () => this.focus(this.base));
      add("全部折叠", "fold-vertical", () => this.collapse());
      add("展开所有分支", "unfold-vertical", () => {
        this.remember();
        for (const [path, n] of this.model!.nodes)
          if (n.type === "folder" && within(this.focusPath, path))
            this.expanded.add(path);
        this.draw();
        this.scene.fit();
      });
      add("刷新目录", "refresh-cw", () => this.refresh());
      if (this.moves.length)
        add("撤销移动或重命名", "undo-2", () => void this.undo());
    }
    show(b);
  }
}

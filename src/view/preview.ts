import { App, TFile, getAllTags, setIcon } from "obsidian";
import { excerpt, type Mode } from "../core/zoom";

// Read a single settled selection. Neither a zoom frame nor a pan scans note bodies.
export class Preview {
  private el: HTMLElement;
  private timer = 0;
  private ticket = 0;
  private key = "";
  private win: Window;
  constructor(
    private app: App,
    private canvas: HTMLElement,
    open: (p: string) => void,
  ) {
    this.win = canvas.ownerDocument.defaultView!;
    this.el = canvas.parentElement!.createDiv("fa-preview");
    this.el.hidden = true;
    this.el.onpointerdown = (e) => e.stopPropagation();
    this.el.addEventListener("click", (e) => {
      if ((e.target as Element).closest("button") && this.el.dataset.path)
        open(this.el.dataset.path);
    });
  }
  hide() {
    if (!this.key) return;
    this.ticket++;
    this.key = "";
    this.win.clearTimeout(this.timer);
    this.el.hidden = true;
    this.el.empty();
  }
  show(path: string | undefined, mode: Mode, side: boolean) {
    if (!path || (mode !== "summary" && mode !== "reading")) {
      this.hide();
      return;
    }
    if (this.el.hasClass("left") !== side) this.el.toggleClass("left", side);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      this.hide();
      return;
    }
    const key = JSON.stringify([path, mode, file.stat.mtime]);
    if (key === this.key) return;
    if (this.el.dataset.path !== path) this.el.scrollTop = 0;
    this.hide();
    this.key = key;
    const ticket = ++this.ticket;
    this.timer = this.win.setTimeout(async () => {
      try {
        const text = excerpt(await this.app.vault.cachedRead(file));
        if (
          ticket !== this.ticket ||
          !this.canvas.isConnected ||
          file.path !== path
        )
          return;
        const meta = this.app.metadataCache.getFileCache(file);
        const tags = meta ? (getAllTags(meta) ?? []) : [];
        const box = this.el;
        box.dataset.path = path;
        box.empty();
        box.toggleClass("reading", mode === "reading");
        const head = box.createDiv("fa-preview-head");
        head.createEl("strong", { text: file.basename });
        const button = head.createEl("button", {
          attr: { title: "打开笔记", "aria-label": "打开笔记" },
        });
        setIcon(button, "arrow-up-right");
        box.createEl("p", { text: text || "暂无正文" });
        if (tags.length)
          box.createDiv({ cls: "fa-tags", text: tags.slice(0, 4).join("  ") });
        box.hidden = false;
      } catch {
        if (ticket === this.ticket) this.hide();
      }
    }, 130);
  }
}

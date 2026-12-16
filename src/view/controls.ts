import { Modal, App, SuggestModal, TFolder, Setting } from "obsidian";
import type { Spacing } from "../core/layout";
export class Picker extends SuggestModal<TFolder> {
  constructor(
    app: App,
    readonly folders: TFolder[],
    title: string,
    readonly choose: (f: TFolder) => void,
  ) {
    super(app);
    this.setPlaceholder(title);
    this.emptyStateText = "没有匹配的文件夹";
    this.limit = 80;
  }
  getSuggestions(q: string) {
    const words = q.toLowerCase().trim().split(/\s+/);
    return this.folders
      .filter((f) => words.every((w) => f.path.toLowerCase().includes(w)))
      .slice(0, 80);
  }
  renderSuggestion(f: TFolder, el: HTMLElement) {
    el.setText(f.isRoot() ? this.app.vault.getName() + "  /" : f.path);
  }
  onChooseSuggestion(f: TFolder) {
    this.choose(f);
  }
}
export class Confirm extends Modal {
  constructor(
    app: App,
    private title: string,
    private message: string,
    private accept: () => void,
  ) {
    super(app);
  }
  onOpen() {
    this.setTitle(this.title);
    this.contentEl.createEl("p", { text: this.message });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("取消").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setWarning()
          .setButtonText("确认删除")
          .onClick(() => {
            this.close();
            this.accept();
          }),
      );
  }
}
export class Adjust extends Modal {
  constructor(
    app: App,
    private current: Spacing,
    private change: (s: Spacing) => void,
  ) {
    super(app);
  }
  onOpen() {
    this.setTitle("调整分支间距");
    for (const [key, label, min, max] of [
      ["sibling", "同级笔记", 4, 42],
      ["branch", "分支", 8, 70],
      ["level", "层级", 30, 180],
    ] as const) {
      new Setting(this.contentEl).setName(label).addSlider((s) =>
        s
          .setLimits(min, max, 1)
          .setValue(this.current[key])
          .setDynamicTooltip()
          .onChange((value) => {
            this.current = { ...this.current, [key]: value };
            this.change(this.current);
          }),
      );
    }
  }
}

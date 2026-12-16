import { Notice, Plugin, TFolder, TFile } from "obsidian";
import { preferences, type Preferences } from "./settings";
import { VaultService } from "./services/vault";
import { AtlasView, viewType } from "./view/atlas";

export default class FolderAtlas extends Plugin {
  settings!: Preferences;
  vaultService!: VaultService;
  private pending: Promise<unknown> = Promise.resolve();
  private opening?: Promise<AtlasView>;
  async onload() {
    this.settings = preferences(await this.loadData());
    this.vaultService = new VaultService(this.app);
    this.registerView(viewType, (leaf) => new AtlasView(leaf, this));
    this.registerHoverLinkSource(viewType, {
      display: "Folder Atlas",
      defaultMod: true,
    });
    const open = () => {
      void this.open().catch((e) => new Notice(String(e)));
    };
    this.addRibbonIcon("git-fork", "Open Folder Atlas", open);
    this.addCommand({ id: "open", name: "打开目录导图", callback: open });
    this.addCommand({
      id: "locate-current",
      name: "在导图中显示当前笔记",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.open().then((v) => v.showFile(file.path));
        return true;
      },
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (
          file instanceof TFolder ||
          (file instanceof TFile && file.extension === "md")
        ) {
          menu.addItem((i) =>
            i
              .setIcon("git-fork")
              .setTitle("在 Folder Atlas 中显示")
              .onClick(async () => {
                const view = await this.open();
                if (file instanceof TFolder) view.switchTo(file.path);
                else view.showFile(file.path);
              }),
          );
        }
      }),
    );
    const commands: [string, string, (v: AtlasView) => void][] = [
      ["refresh", "刷新目录", (v) => v.refresh()],
      ["fit", "适配画布", (v) => v.scene.fit()],
      ["find-node", "搜索节点", (v) => v.search()],
      ["locate-selection", "定位选中节点", (v) => v.locate()],
      ["root", "回到根目录", (v) => v.focus(v.base)],
      ["collapse", "全部折叠", (v) => v.collapse()],
      ["choose", "切换根目录", (v) => v.pick()],
      ["undo-path", "撤销上一次重命名或移动", (v) => void v.undo()],
      [
        "export-index",
        "在当前根目录写入或更新旧版 JSON 索引",
        (v) => v.exportIndex(),
      ],
    ];
    for (const [id, name, fn] of commands)
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const view = this.app.workspace.getActiveViewOfType(AtlasView);
          if (!view) return false;
          if (!checking) fn(view);
          return true;
        },
      });
  }
  save() {
    const state = JSON.parse(JSON.stringify(this.settings));
    this.pending = this.pending
      .then(() => this.saveData(state))
      .catch((e) => {
        new Notice("Folder Atlas 无法保存视角");
        console.error(e);
      });
    return this.pending;
  }
  private async open() {
    this.opening ??= this.openView().finally(() => {
      this.opening = undefined;
    });
    return this.opening;
  }
  private async openView() {
    const w = this.app.workspace;
    const leaf = w.getLeavesOfType(viewType)[0] ?? w.getLeaf("tab");
    if (leaf.getViewState().type !== viewType)
      await leaf.setViewState({ type: viewType, active: true });
    await w.revealLeaf(leaf);
    await leaf.loadIfDeferred();
    w.setActiveLeaf(leaf, { focus: true });
    if (!(leaf.view instanceof AtlasView)) throw Error("无法打开 Folder Atlas");
    return leaf.view;
  }
}

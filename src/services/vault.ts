import { TFile, TFolder, type App, type TAbstractFile } from "obsidian";
import {
  isMarkdown,
  joinPath,
  parentOf,
  within,
  type Entry,
} from "../core/tree";
import type { IndexStorage } from "./index";

export class VaultService implements IndexStorage {
  constructor(private readonly app: App) {}

  folder(path: string) {
    const file =
      path === "/"
        ? this.app.vault.getRoot()
        : this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFolder ? file : null;
  }

  folders() {
    const root = this.app.vault.getRoot();
    const folders = [root];
    for (let i = 0; i < folders.length; i++) {
      for (const child of folders[i].children) {
        if (child instanceof TFolder) folders.push(child);
      }
    }
    return folders;
  }

  tree(path: string): Entry | null {
    const item = this.app.vault.getAbstractFileByPath(path);
    if (item instanceof TFile && isMarkdown(path))
      return { path, name: item.basename, type: "file" };
    const folder = this.folder(path);
    if (!folder) return null;
    const root = this.folderEntry(folder);
    const pending = [{ folder, entry: root }];
    while (pending.length) {
      const { folder, entry } = pending.pop()!;
      for (const child of folder.children) {
        if (child instanceof TFolder) {
          const childEntry = this.folderEntry(child);
          entry.children!.push(childEntry);
          pending.push({ folder: child, entry: childEntry });
        } else if (child instanceof TFile && isMarkdown(child.path)) {
          entry.children!.push({
            path: child.path,
            name: child.basename,
            type: "file",
          });
        }
      }
    }
    return root;
  }

  private folderEntry(folder: TFolder): Entry {
    return {
      path: folder.path,
      name: folder.isRoot() ? this.app.vault.getName() : folder.name,
      type: "folder",
      children: [],
    };
  }

  async open(path: string, reuse = true) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || !isMarkdown(file.path))
      throw new Error("This note is no longer available.");
    const existing = reuse
      ? this.app.workspace
          .getLeavesOfType("markdown")
          .find((leaf) => leaf.getViewState().state?.file === path)
      : undefined;
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      this.app.workspace.setActiveLeaf(existing, { focus: true });
      return;
    }
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file, {
      active: true,
      ...(reuse ? {} : { state: { mode: "source" } }),
    });
  }

  async createNote(folder: TFolder, expectedPath: string, name: string) {
    const path = joinPath(
      expectedPath,
      this.validName(name.trim().replace(/\.md$/i, "")) + ".md",
    );
    await this.ensureAvailable(path);
    if (this.folder(expectedPath) !== folder || folder.path !== expectedPath)
      throw Error("父文件夹已改变，请重试");
    return this.app.vault.create(path, "");
  }

  node(path: string) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (
      (file instanceof TFolder && !file.isRoot()) ||
      (file instanceof TFile && isMarkdown(file.path))
    )
      return file;
    throw new Error("This node is no longer available.");
  }

  async createFolder(folder: TFolder, expectedPath: string, name: string) {
    const path = joinPath(expectedPath, this.validName(name));
    await this.ensureAvailable(path);
    if (this.folder(expectedPath) !== folder || folder.path !== expectedPath) {
      throw new Error("This folder is no longer available.");
    }
    return this.app.vault.createFolder(path);
  }

  async moveNode(
    file: TFile | TFolder,
    expectedPath: string,
    folder: TFolder,
    folderPath: string,
  ) {
    if (within(expectedPath, folderPath))
      throw new Error("Choose a folder outside this node.");
    return this.changePath(
      file,
      expectedPath,
      joinPath(folderPath, file.name),
      () => {
        if (this.folder(folderPath) !== folder || folder.path !== folderPath) {
          throw new Error("The destination folder is no longer available.");
        }
      },
    );
  }

  async renameNode(file: TFile | TFolder, expectedPath: string, name: string) {
    const basename = this.validName(
      file instanceof TFile ? name.trim().replace(/\.md$/i, "") : name,
    );
    const filename =
      file instanceof TFile ? basename + "." + file.extension : basename;
    return this.changePath(
      file,
      expectedPath,
      joinPath(parentOf(expectedPath), filename),
    );
  }

  async deleteNode(file: TFile | TFolder, expectedPath: string) {
    this.ensureCurrent(file, expectedPath);
    await this.app.fileManager.trashFile(file);
  }

  private validName(value: string) {
    const name = value.trim();
    if (
      !name ||
      /^[.]|[.]$|[\\/:*?"<>|\p{Cc}]/u.test(name) ||
      /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)
    ) {
      throw new Error("名称不能为空，不能含保留字符、路径分隔符或首尾句点。");
    }
    return name;
  }

  private ensureCurrent(file: TAbstractFile, expectedPath: string) {
    if (file.path !== expectedPath || this.node(expectedPath) !== file) {
      throw new Error("This node has changed. Select it again.");
    }
  }

  private async ensureAvailable(path: string, current?: TAbstractFile) {
    const existing = this.app.vault.getAbstractFileByPath(path);
    const caseOnly = current?.path.toLowerCase() === path.toLowerCase();
    if (
      (existing && existing !== current) ||
      (await this.app.vault.adapter.exists(path, caseOnly))
    ) {
      throw new Error("目标目录已有同名项目，请换个名称。");
    }
  }

  private async changePath(
    file: TFile | TFolder,
    expectedPath: string,
    path: string,
    checkDestination?: () => void,
  ) {
    this.ensureCurrent(file, expectedPath);
    checkDestination?.();
    if (path === expectedPath) return path;
    await this.ensureAvailable(path, file);
    this.ensureCurrent(file, expectedPath);
    checkDestination?.();
    await this.app.fileManager.renameFile(file, path);
    return file.path;
  }

  async current(path: string) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) return this.app.vault.read(file);
    if (file || (await this.app.vault.adapter.exists(path)))
      throw new Error("Cannot safely open " + path);
    return null;
  }

  async create(path: string, content: string) {
    const parent = this.folder(parentOf(path));
    if (!parent) throw new Error("The index folder is no longer available.");
    await this.app.vault.create(path, content);
  }

  async replace(path: string, previous: string, content: string) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile))
      throw new Error("The index disappeared before it could be updated.");
    await this.app.vault.process(file, (current) => {
      if (current !== previous || file.path !== path)
        throw new Error(
          "The index changed during refresh. Please refresh again.",
        );
      return content;
    });
  }

  async backup(path: string, content: string) {
    const backupPath =
      path + ".recovery-" + globalThis.crypto.randomUUID() + ".bak";
    if (!this.folder(parentOf(backupPath)))
      throw new Error("The index folder is no longer available.");
    const backup = await this.app.vault.create(backupPath, content);
    return async () => {
      if (
        backup.path === backupPath &&
        this.app.vault.getAbstractFileByPath(backupPath) === backup &&
        (await this.app.vault.read(backup)) === content
      ) {
        await this.app.vault.delete(backup);
      }
    };
  }
}

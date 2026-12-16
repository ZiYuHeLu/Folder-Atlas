# Folder Atlas

Browse a folder as a mind map and reorganize the Markdown notes inside it. Drag a note to another branch to move the file, search by path or Pinyin, and zoom in to read a passage without leaving the map.

[中文指南](./docs/README.zh-CN.md) · [Download 2.1.3](https://github.com/ZiYuHeLu/Folder-Atlas/releases/tag/2.1.3)

![Twelve research notes grouped into three folder branches](./docs/tree.png)

Each of these three folders contains four notes. Folder Atlas counts notes in each folder separately when deciding whether to wrap them into columns.

**The interface is primarily in Simplified Chinese.** Folder Atlas works locally and requires Obsidian 1.15.1 or later. Tested on Windows desktop. Mobile, macOS and Linux have not been verified on devices.

## Find a note

1. Click the branch icon in the ribbon or right-click a folder in the file explorer and choose **在 Folder Atlas 中显示**.
2. Click a folder to expand it. Double-click a note to open it. Select a folder in the breadcrumb to focus on its branch.
3. Press **Ctrl/Cmd + F** and enter a title, path, Pinyin or initials. For example, `ljhg` matches 逻辑回归. Use the arrow keys to preview a match, Enter to go there or Esc to restore the previous view.
4. Select a note and zoom to 108% to see an excerpt and tags. At 150%, scroll through up to 540 characters. Click the arrow to open the note.

![Searching for 逻辑回归 by typing its Pinyin initials ljhg](./docs/search.png)

![Reading a local excerpt and tags on the map](./docs/reading.png)

### When do vertical columns appear?

Enable automatic columns in **视图设置**. A folder with at least 12 Markdown notes directly inside it can wrap when the list is too tall for one column and the canvas has room for two. All 30 notes below share one folder.

![Thirty machine learning notes in three columns](./docs/columns.png)

## Organize a folder

| Action | On the map |
| --- | --- |
| Create a note or folder | Hover over a folder and click +, or use Tab for a note and Shift + Tab for a folder. |
| Rename | Press F2, type the new name and press Enter. |
| Move | Drag a note or folder onto another folder. Ctrl/Cmd-click to select more than one. The context menu also offers a destination picker. |
| Undo | Ctrl/Cmd + Z undoes recent moves and renames in the current view session. |
| Delete | Press Delete and confirm. Obsidian's deletion preferences apply. |
| Navigate | Use the arrow keys to navigate among siblings and branches. Press Space to expand or collapse a folder. |

**These operations affect real files.** Deleting a folder includes attachments that the map does not show. Batch moves run sequentially and can partially complete if the vault changes mid-operation. Undo does not cover creation, deletion or external changes. Try a copy of a folder first.

## Adjust the view

In the upper right, open **视图设置** to toggle smooth motion, automatic columns or semantic zoom. When a single column is too long, folders with at least 12 notes can wrap into two to five columns depending on the window and label widths. The order runs down each column, then to the right. Narrow windows keep a single column. Zooming out prioritizes folder names and the selected path.

## Install

Open [Folder Atlas in Community Plugins](https://community.obsidian.md/plugins/vault-branch-canvas), choose **Add to Obsidian**, then install and enable it.

### Manual installation

Download the [release](https://github.com/ZiYuHeLu/Folder-Atlas/releases/tag/2.1.3). Extract the plugin ZIP into `.obsidian/plugins/vault-branch-canvas/` inside the vault, or place the individual `manifest.json`, `main.js` and `styles.css` files there. Restart Obsidian and enable Folder Atlas under Community plugins.

To upgrade an older manual installation, disable the plugin, back up its folder and replace the program files in place. Keep `data.json` and avoid installing two copies with the same ID.

## Data and privacy

The plugin is free to use. It requires no account, makes no network requests, accesses no files outside the vault and collects no telemetry. Search and folder indexes are built in memory. The preview reads the selected note locally. Plugin settings in `data.json` store display preferences and up to 30 root folder views, including selected paths, expanded branches and camera positions.

Browsing does not write indexes into your folders. An optional command explicitly writes or updates `vault-branch-canvas.index.json` under the selected root for compatibility with older versions. Uninstalling the plugin leaves exported indexes and note edits in place.

## Development

With Node.js 22, run `npm ci`, `npm run typecheck`, `npm test`, `npm run build` and `npm run bench`. See [validation notes](./VALIDATION.md) for the test scope. Use a disposable vault for desktop tests.

[MIT license](./LICENSE) · Pinyin search uses [pinyin-pro](https://github.com/zh-lx/pinyin-pro) under its [MIT license](./pinyin-pro.LICENSE).

To run the Windows desktop checks, create a disposable vault and a separate profile with PowerShell from the project root.

```powershell
& ./tests/setup-desktop.ps1 -Port 19467 -IncludePerformance | ConvertTo-Json | Set-Content ../qa.json
```

Use the test instance to enable the plugin for that generated vault. Run `node tests/desktop.mjs ../qa.json` and `node tests/motion.mjs ../qa.json` with that instance open. The checks modify test data. Close the test instance when finished.

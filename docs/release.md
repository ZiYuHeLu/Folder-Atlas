Folder Atlas 2.1.3 brings the plain canvas and faster panning to the public release.

- Small pans reuse visible nodes. The overview skips sorting thousands of hidden notes.
- Continuous wheel zoom follows the pointer and keeps moving as new input arrives.
- Clicking the canvas during zoom restores the selected note preview when it is still in view at a readable scale.
- Dragging a node or clicking empty space clears the previous double-click target.

[Open in Obsidian Community](https://community.obsidian.md/plugins/vault-branch-canvas) · [中文指南](https://github.com/ZiYuHeLu/Folder-Atlas/blob/main/docs/README.zh-CN.md)

Requires Obsidian 1.15.1 or later. The interface is primarily in Simplified Chinese. To upgrade manually, extract Folder-Atlas-2.1.3.zip into the existing plugin folder and keep `data.json`. File operations change real notes and folders.

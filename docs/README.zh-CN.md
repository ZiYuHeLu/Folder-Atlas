# Folder Atlas

在 Obsidian 里把文件夹展开成一张可以直接整理的导图。文件夹是分支，Markdown 笔记是叶子。你可以把笔记拖到另一条分支，放大读一段正文，再回到刚才的位置。

[English](../README.md) · [下载 2.1.3](https://github.com/ZiYuHeLu/Folder-Atlas/releases/tag/2.1.3)

![12 篇研究笔记分在三个子文件夹，各自展开为分支](./tree.png)

同样是 12 篇笔记，分在三个子文件夹时，每个文件夹只有 4 篇。分列按每个文件夹里的直属笔记数计算。

## 从一个文件夹开始

1. 点击左侧的分支图标，或在文件浏览器右键选择「在 Folder Atlas 中显示」。
2. 单击文件夹展开，双击笔记打开原文。点击顶部路径可以聚焦某一层，按 Esc 返回。
3. 按 Ctrl/Cmd + F 搜索，支持名称、路径、拼音和首字母。例如输入 `ljhg` 可以找到「逻辑回归」。上下键预览结果，Enter 确认，Esc 恢复搜索前的视角。
4. 选中笔记，放大至 108% 查看摘录和已有标签。150% 起可以滚动阅读最多 540 个字符，点箭头打开原文。

![输入拼音首字母 ljhg 找到逻辑回归](./search.png)

![放大查看逻辑回归笔记的正文摘录与标签](./reading.png)

### 什么时候会看到竖线列表？

在右上角「视图设置」开启「智能分列」。同一文件夹内直接存放至少 12 篇 Markdown 笔记、一列放不下且画布能容纳两列时，笔记会沿竖线自动排列。下图的 30 篇笔记都在同一层。

![30 篇机器学习笔记自动分为三列](./columns.png)

## 整理文件

| 操作 | 方法 |
| --- | --- |
| 新建 | 悬停文件夹点加号，或在画布上按 Tab 新建笔记、Shift + Tab 新建文件夹 |
| 移动 | 拖到目标文件夹或右键选择「移动到」，Ctrl/Cmd 点击可多选 |
| 重命名 | 按 F2，输入名称后按 Enter |
| 撤销 | Ctrl/Cmd + Z 可撤销本次视图会话内最近的移动和重命名 |
| 删除 | 按 Delete 后确认，遵循 Obsidian 的删除设置 |
| 导航 | 上下键选同级，左右键展开或返回父目录，空格切换展开状态 |
| 布局 | 右上角视图设置中可分别开关平滑动画、智能分列、语义缩放 |

智能分列只改变显示方式。至少 12 篇同级笔记且一列放不下时，插件根据可用宽度和标题长度分成 2 到 5 列。小于 640 像素的窗口维持单列。

**移动、改名和删除会改变真实文件。** 删除文件夹也会影响其中未显示的附件。批量移动逐项进行，遇到外部变更可能部分完成。撤销不包括删除、新建和外部更改。首次使用建议在资料副本上熟悉操作。

## 安装

需要 Obsidian 1.15.1 或更高版本。界面主要使用简体中文，已在 Windows 桌面端测试。移动设备、macOS 和 Linux 尚未实机验证。

在 [Obsidian 插件市场](https://community.obsidian.md/plugins/vault-branch-canvas) 选择 **Add to Obsidian**，安装并启用 Folder Atlas。

如需手动安装，从 [GitHub Release](https://github.com/ZiYuHeLu/Folder-Atlas/releases/tag/2.1.3) 获取 `main.js`、`manifest.json` 和 `styles.css`，放入库内的 `.obsidian/plugins/vault-branch-canvas/`，重启后在第三方插件设置中启用 Folder Atlas。也可以直接将该版本的 ZIP 解压到此目录。

手动升级请先停用并备份旧目录，保留 `data.json`。同一库内只保留一份该 ID 的插件。

## 数据与隐私

插件本身无需账号或付费，不发送网络请求，不收集遥测。目录和搜索索引在内存中构建，预览通过 Obsidian 读取选中的笔记。插件在自身的 `data.json` 保存最近 30 个根目录的视角、选中路径、展开状态和显示偏好。普通浏览不会向笔记目录写入索引。只有手动执行旧版 JSON 索引命令才会写入选中目录的 `vault-branch-canvas.index.json`。

[反馈问题](https://github.com/ZiYuHeLu/Folder-Atlas/issues) · [MIT 许可](../LICENSE) · [拼音库授权](../pinyin-pro.LICENSE)

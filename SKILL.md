---
name: wechat-mp-draft-publish
description: 将本地 Markdown 技术文章自动渲染为深炭黑极简微信纯内联 HTML，批量上传本地插图至微信官方图床，并通过隔离 Chrome CDP 自动填充 2026 新版微信公众号编辑器、保存草稿并打开实时扫码预览窗（严禁触发群发）。
---

# 微信公众号自动发稿 Skill（仅存草稿 + 实时预览 · 物理禁群发）

## 适用触发指令
当用户说出以下任意意图时启用本 Skill：
- 「把 `<article.md>` 排版并推送到公众号草稿箱」
- 「帮我把这篇 Markdown 发到微信草稿箱并打开预览」
- 「渲染这篇公众号文章的深炭黑排版并检查配图」

## 安全边界（绝对红线）
1. **严禁自动群发 / 定时发表**：本 Skill 只允许执行 `保存为草稿` 与 `打开预览`，任何情况下不得寻找或点击「发表 / 群发」按钮。
2. **严禁触碰主力 Chrome**：仅连接独立隔离 Chrome 调试端口（默认 `http://127.0.0.1:9225`），绝不操作或关闭用户的日常办公浏览器。
3. **只读核验登录态**：若检测到未登录或隔离窗口未打开，直接中止并提示用户在本机桌面打开微信公众平台扫码登录。

## 执行流程（4 步确定性闭环）
在本 Skill 目录运行脚本，传入文章及输出文件的绝对路径。首次安装依赖见同目录 README.md。收到仅排版的指令时，到 Step 2 结束。

### Step 1：校验源稿与本地图片
- 读取目标 Markdown 文件的 frontmatter：`title`（≤ 64 字，推荐 ≤ 28 字）、`author`、`digest`（≤ 120 字）、`cover`（相对路径 900×383 PNG/JPG）。
- 扫描正文全部 `![alt](./relative-path.png)` 图片路径，确认磁盘存在且非空文件；若缺失，立即向用户报错并停止。

### Step 2：渲染深炭黑极简纯内联 HTML
运行内置渲染器（无外链 CSS、无 `ounter(line` 伪元素行号穿帮、390px 长 H2 自适应折行）：
```bash
node md2wx-charcoal.mjs --input <article.md> --out <output.html>
```

### Step 3：核验登录态并推送至 2026 新版微信草稿箱
运行内置 CDP 草稿推送模板（自动走 `/cgi-bin/filetransfer` 上传本地图片换取 `mmbiz.qpic.cn` 外链 → 填 `.ProseMirror` 标题 → 通过 `ClipboardEvent('paste')` 注入纯内联 HTML 正文 → 填作者/摘要/上传封面 → 保存草稿校验 `ret=0` → 打开实时扫码预览窗）：
```bash
node draft-push-template.mjs --md <article.md> --html <output.html> --port 9225 --open-preview
```

### Step 4：向用户汇报结果
- 返回草稿 ID（`appMsgId`）、成功上传的正文图床图片数、封面绑定状态与保存返回码；
- 明确提示用户：**文章仅保存在草稿箱，绝未群发**；请直接用手机微信扫电脑 Chrome 窗口里的实时预览码（或打开「订阅号助手」App 草稿箱）核对手机端排版。

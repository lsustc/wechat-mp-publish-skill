**炭黑AI工坊 · 实战手记** · [用 Claude Code 做公众号发稿 Skill](https://mp.weixin.qq.com/s/_INtIUaOr-l7312wvRz39w)｜从 Markdown、四张正文图到微信草稿箱，附新版编辑器四坑实录。

# 公众号自动发稿 Skill 完整包（Claude Code / Codex 通用）

> 一句话把本地 Markdown 渲染为深炭黑极简微信内联 HTML，自动上传本地配图到官方图床、写入 2026 新版微信公众号草稿箱并弹起实时扫码预览窗（代码层物理禁止群发）。

## 包含文件（4 件套）
1. `SKILL.md`：直接放入 `~/.claude/skills/wechat-mp-draft-publish/SKILL.md`（或项目 `.claude/skills/`），教会 Claude Code / Codex 编排边界与 4 步发布流。
2. `md2wx-charcoal.mjs`：深炭黑极简科技风 Markdown → 微信纯内联 HTML 渲染器（390px 长 H2 自适应折行、无 `ounter(line` 行号残片、珊瑚红行内代码、13.5px 居中 `<figcaption>` 图注）。
3. `draft-push-template.mjs`：适配 2026 微信公众平台新版编辑器的 CDP 草稿推送脚本（仅存草稿 + 弹预览码，绝不点群发）。
4. `README.md`：本上手手册与 4 坑速查表。

## 5 分钟快速上手
将四个文件放在同一目录，使用 Node.js 20 或以上版本，在该目录安装依赖。把整份目录安装为 Skill 时，仍从这个目录执行脚本。

```bash
npm install --no-save markdown-it@14.3.3 playwright-core@1.56.1 jsqr@1.4.0 pngjs@7.0.0
```

1. **启动隔离 Chrome（绝不干扰主力浏览器）**：
   ```bash
   chrome --remote-debugging-address=127.0.0.1 --remote-debugging-port=9225 --user-data-dir="/absolute/path/to/wechat-mp-profile" "https://mp.weixin.qq.com/"
   ```
   将 chrome 和 profile 路径改为本机实际绝对路径。Windows 可在 PowerShell 用 `& "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9225 "--user-data-dir=$env:LOCALAPPDATA\WeChatMPProfile" "https://mp.weixin.qq.com/"`。确认桌面能看见专用窗口后，用管理员微信扫码进入后台。
2. **准备文章源稿与配图**：
   在文章 Markdown 顶部写好 `title`、`author`、`digest`、`cover` frontmatter，正文配图写相对路径（如 `./images/fig1.png`）。
3. **本地渲染预览**：
   ```bash
   node md2wx-charcoal.mjs --input article.md --out article.html
   node draft-push-template.mjs --md article.md --html article.html --dry-run
   ```
4. **一键写入草稿箱并弹实时预览码**：
   ```bash
   node draft-push-template.mjs --md article.md --html article.html --port 9225 --open-preview
   ```
   终端返回草稿 ID 后，用手机扫电脑端预览码。退出码 2 表示等待登录，3 表示草稿已保存、预览窗待检查。保存回执不确定时先查看草稿箱，同一命令再次执行会新建一篇。

## 2026 微信公众平台后台 4 大实测暗坑速查表
| 暗坑 | 常见报错 / 假成功现象 | 本包实测解法 |
| :--- | :--- | :--- |
| 1. `textarea#title` 高度为 0 | 填完标题不报错，保存草稿后标题为空 | 定位可见标题 `.ProseMirror` 节点写入并回读 `innerText` 校验 |
| 2. 直接赋 `innerHTML` | 页面看着有样式，保存后样式清空或正文丢失 | 构造 `DataTransfer` + `ClipboardEvent('paste')` 注入 `text/html` |
| 3. 本地图与大 Base64 裂图 | 本地预览正常，进微信后台裂图或保存超时 | 复用登录态调用 `/cgi-bin/filetransfer?action=upload_material` 换 `mmbiz.qpic.cn` |
| 4. 隐身 Chrome 占口 & 扫码预览改版 | 端口能连但桌面无窗；输入微信号预览栏被隐藏 | 登录时在桌面确认专用窗口；推稿时检查扫码预览窗及其中的图片 |

<p align="center">
  <img src="./public/favicon.png" alt="EditorUG Logo" width="92" height="92" />
</p>

<h1 align="center">EditorUG</h1>

<p align="center">
  <strong>公众号 Markdown / 富文本 AI 排版工作台</strong><br/>
  Editor.md 编辑器 · 三栏可拖拽布局 · 7 套排版主题 · 一键发送飞书文档 · 桌面端 & 网页端
</p>

<p align="center">
  <img src="./public/images/editorug-main.png" alt="EditorUG 主界面" width="900" />
  <br/>
  <em>EditorUG 主界面：文案内容 / Markdown 编辑 / 排版预览 三栏可拖拽工作区</em>
</p>

EditorUG 是一个面向公众号作者的 **AI 排版工作台**：把 Markdown 或富文本一键转换成符合微信公众号编辑器规范的 HTML，复制粘贴到公众号后台样式不丢失；也能直接把排版结果**发送到飞书文档**继续协作。文字与配图统一由「鱼骨API」中转站驱动，单 Key 即可完成全部 AI 能力。

> **纯本地使用**：文章、主题、API Key 均保存在本地，无需注册登录、无需自建后端。

## ✨ 功能特性

- **⌨️ Editor.md Markdown 编辑器**：沿用开源 [Editor.md](https://github.com/pandao/editor.md)，支持工具栏、实时预览分屏、全屏、搜索、代码折叠、高亮 `==文字==`、下划线 `++文字++`、图床上传图片
- **🪟 三栏拖拽布局**：文案内容 / Markdown / 排版预览三栏之间支持鼠标拖动调整宽度，双击分隔条恢复默认，宽度自动记忆并随窗口自适应
- **🎨 7 套内置排版主题**：清新绿色、正红缀白、极简素雅、空境简白、结构票据、橄榄手记，以及新增第 7 套 **EditorUG 蓝**（品牌浅蓝 + 深蓝 + 红点缀）；还可用文字描述或参考图 AI 生成自定义主题
- **🧠 鱼骨API 单 Key 双能力**：一个 Key 驱动文本排版与文生图，一键拉取模型库并自动区分文本模型 / 标准生图模型 / 对话式出图模型
- **🖼️ AI 文案与 AI 配图**：左面板「文案 / 配图」双模式，流式生成文章或调用生图模型出图并一键插入文章
- **📤 发送到飞书文档**：右侧预览区一键把排版结果创建为飞书云文档（标题、样式、列表、表格、图片），未登录时自动弹出登录引导；支持官方 Convert API 精准转换与本地转换降级
- **📋 复制到公众号 & 合规校验**：内置微信编辑器禁用项与半角标点检测，通过校验后一键复制；支持导出 HTML 与长图 / 贴图截图
- **🖥️ 桌面端体验**：Tauri 2 打包，Windows 首次启动自动在桌面创建快捷方式；图标内置 12 档分辨率保持任务栏清晰
- **🔒 隐私安全**：文章 / 历史 / 主题存 IndexedDB，Key 与飞书凭证以 AES + 浏览器指纹加密存本地 localStorage

## 🖼️ 界面预览

<table>
  <tr>
    <td width="50%"><img src="./public/images/editorug-editor.png" alt="Editor.md 实时预览" /><br/><em>Editor.md 实时预览：源码与渲染结果并排对照</em></td>
    <td width="50%"><img src="./public/images/editorug-feishu.png" alt="发送到飞书文档" /><br/><em>发送到飞书文档：未登录时弹出登录引导</em></td>
  </tr>
</table>

## 🚀 快速开始

### 下载桌面端

前往 [Releases](https://github.com/UGooTo/EditorUG/releases) 下载：

| 平台 | 产物 |
|------|------|
| Windows | `EditorUG_*_x64-setup.exe` 安装包 / `.msi` / 便携 `.exe` |
| macOS | `EditorUG_*_universal.dmg`（同时支持 Apple Silicon 与 Intel） |

> Windows 首次启动会自动在桌面创建 **EditorUG** 快捷方式。macOS 版本暂未签名，首次打开请在「系统设置 → 隐私与安全性」中点击「仍要打开」，或执行 `xattr -dr com.apple.quarantine /Applications/EditorUG.app`。

### 源码运行

```bash
git clone https://github.com/UGooTo/EditorUG.git
cd EditorUG
npm install
npm run dev          # 网页开发：http://localhost:5173
npm run build        # 生产构建
npx tauri dev        # 桌面端开发（需 Rust 工具链）
npx tauri build      # 打包桌面端
```

## 🔑 配置鱼骨API

1. 点击右上角 **配置 API**
2. 填入鱼骨API 的 Key（`sk-...`，中转地址 `https://api.ugooto-ai.com`）
3. 点击 **拉取模型库**，系统自动按「文本模型 / 标准生图 / 对话式出图」分类
4. 分别选择文本模型与生图模型（支持手动输入模型名），保存即可

> Key 使用 AES（PBKDF2 + 浏览器指纹 + 随机盐）加密后存于本地，不会上传到服务器。

## 📤 发送到飞书文档

点击右侧预览区「发送到飞书文档」：已登录直接创建飞书云文档；未登录会弹出登录引导。首次使用需在「发送到飞书文档」弹窗里配置一个飞书自建应用（免费，约 2 分钟）：

1. 打开 [飞书开放平台](https://open.feishu.cn/app) → 创建企业自建应用
2. **权限管理** 添加：`docx:document`（创建及编辑新版文档）、`drive:drive`（上传图片）；推荐同时添加 `docx:document.block:convert`（HTML→文档块精准转换）与 `offline_access`（自动续期）
3. **安全设置 → 重定向 URL** 添加：`http://127.0.0.1:17890/callback`
4. **版本管理与发布** 创建版本并发布，可用范围选择自己
5. 复制 **App ID / App Secret** 到弹窗中保存，点击「使用飞书账号登录」在浏览器中完成授权即可

发送流程：创建文档 → HTML 转文档块（官方 Convert API，权限不足时自动降级为本地转换）→ 写入正文 → 上传图片 → 返回文档链接（`https://feishu.cn/docx/{id}`）。

## 🎨 内置排版主题

| 主题 | 主色 | 适用场景 |
|------|------|---------|
| 清新绿色 | `#059669` | 教程、测评、清单、工具盘点（默认推荐） |
| 正红缀白 | `#DC2626` | 深度分析、观点、力量感话题 |
| 极简素雅 | `#52525B` | 设计、科技评论、专业观点 |
| 空境简白 | `#4A5D52` | 禅意冥想、极简生活、深度随笔 |
| 结构票据 | `#059669` | 测评、工具对比、创意评测 |
| 橄榄手记 | `#1E1F23` + 橙 `#ED7B2F` | 内刊手记、深度评测、案例复盘 |
| EditorUG 蓝 | `#1D4ED8` + 红 `#E71438` | 品牌主视觉、教程、测评、清单 |

## 📖 使用流程

1. **输入内容**：在左侧面板编辑 / 粘贴富文本，或使用左下方 AI 生成文案与配图；点击「转换为 Markdown」同步到中间编辑器，也可以直接在中间的 Editor.md 中编写 Markdown
2. **选择主题**：顶部主题栏挑选排版主题（支持自定义主题）
3. **排版渲染**：点击中间面板底部「排版渲染」，AI 流式生成公众号合规 HTML
4. **导出与分享**：右侧预览确认后「复制到公众号」→ 公众号编辑器粘贴；或「发送到飞书文档」继续协作；也可导出 HTML / 截图

## 🏗️ 技术栈

| 技术 | 用途 |
|------|------|
| React 19 + TypeScript + Vite 8 | 前端框架与构建 |
| TailwindCSS 3 | 设计系统与样式 |
| Zustand 5 | 状态管理 |
| Tiptap 3 | 富文本编辑器 |
| Editor.md（CodeMirror 5） | Markdown 编辑器 |
| Dexie.js 4 | IndexedDB 本地数据库 |
| CryptoJS 4 | 本地凭证加密 |
| Tauri 2（Rust） | 桌面端、本地 OAuth 回调、桌面快捷方式 |

## 📂 项目结构

```
EditorUG/
├── public/
│   ├── vendor/editormd/             # Editor.md 运行时（离线内置）
│   ├── themes/                      # 排版主题组件库与规则（7 套内置主题）
│   ├── images/                      # README 截图
│   └── favicon.*                    # 圆形品牌图标
├── src/
│   ├── components/
│   │   ├── layout/                  # 顶栏、三栏面板（可拖拽）
│   │   ├── editor/                  # EditorMd 封装、富文本编辑器
│   │   └── topbar/                  # API 配置、自定义主题、飞书文档、历史等弹窗
│   ├── lib/
│   │   ├── llm/                     # 鱼骨API 客户端与模型分类
│   │   ├── feishu/                  # 飞书 OAuth / 文档 / HTML→blocks
│   │   ├── storage/                 # IndexedDB / AES 加密 / 图床
│   │   └── validation/              # 微信公众号合规校验
│   ├── store/                       # Zustand 状态
│   └── styles/index.css             # 设计系统（浅蓝 + 深蓝 + 红点缀）
├── src-tauri/                       # Tauri 配置、Rust 命令（OAuth 回调 / 快捷方式 / 打开链接）
└── .github/workflows/release.yml    # tag 触发：Windows + macOS 自动构建发布
```

## 🛡️ 数据隐私

- 文章、排版历史、自定义主题保存在本地 IndexedDB
- API Key、ImgBB Key、飞书 App 凭证与 Token 均经 AES 加密保存在本地 localStorage
- 文章内容不上传服务器；仅在你主动操作时请求鱼骨API、你配置的图床，以及（点击发送时）飞书开放平台

🤝 **联系我们**
*   **邮箱**：dyc@ugooto.cn
*   **Phoen**：190 06600 5584
*   **WeChat**：yuguding
  
**个人号**

<img src="https://image.zhongzhuan.chat/2026/09/7b00b5226149.png" width="320" />

**加入技术交流群**

<img src="https://chn.picui.cn/15274/2026/12/28/6b31443e5f584.png" width="320" />

*   商务合作与技术交流，欢迎提交 Issues 或通过官网联系我们。

## 📄 开源协议

本项目基于 [GNU AGPL-3.0](./LICENSE) 开源；Markdown 编辑器部分沿用 MIT 协议的 [Editor.md](https://github.com/pandao/editor.md)。

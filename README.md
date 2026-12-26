<p align="center">
  <img src="./public/favicon.png" alt="EditorUG Logo" width="96" height="96" />
</p>

<h1 align="center">EditorUG</h1>

<p align="center">
  <strong>公众号 Markdown / 富文本 AI 排版工作台</strong><br/>
  浅蓝 + 深蓝 + 红点缀 · 6 套内置主题 · 鱼骨API 单 Key 驱动文本与 AI 配图
</p>

<p align="center">
  <img src="./public/images/1.png" alt="排版工作流概览" width="800" />
  <br/>
  <em>排版工作流概览</em>
</p>

EditorUG 是一个**纯前端**的公众号排版工具：输入 Markdown 或富文本，选择主题，一键生成符合微信公众号编辑器规范的 HTML，复制粘贴即可使用，样式不丢失。基于开源公众号排版 skill（gzh-design-skill）。

**纯本地使用，无需注册登录，无需后端服务器；文章、主题与 API Key 均保存在本地浏览器。**

## ✨ 功能特性

- **🎨 6 套蓝红系内置排版主题**：蔚蓝轻卡、深蓝缀红、墨蓝极简、雾蓝简白、蓝调票据、深蓝手记，统一浅蓝 + 深蓝 + 红点缀配色
- **🧠 鱼骨API 单 Key 双能力**：一个 Key 同时驱动文本排版与文生图；一键拉取中转站模型库，自动区分文本模型与生图模型，支持自定义模型名
- **🖼️ AI 文生图配图**：左面板切换「🎨 配图」模式，输入描述即可调用生图模型，预览后一键插入文章（兼容标准 `/images/generations` 与对话式出图通道）
- **🎛️ 自定义主题生成**：文字描述或上传参考图，AI 自动生成专属主题组件库并保存到本地复用
- **📝 富文本 + Markdown 双编辑器**：左侧 Tiptap 富文本，中间 Markdown（18 种快捷语法按钮）
- **🖼️ 图床上传**：内置 ImgBB 图床接入，双编辑器均支持上传本地图片
- **👁️ 实时预览 & 📋 一键复制**：右侧面板流式预览，复制后直接粘贴到公众号编辑器
- **✅ 合规校验**：内置微信编辑器禁用项与半角标点检测，保证粘贴后样式不丢失
- **🔒 隐私安全**：数据全部本地存储（IndexedDB + AES 加密 localStorage），不上传任何服务器
- **📖 排版历史**：自动保存排版记录，支持预览、复制、删除

<p align="center">
  <img src="./public/images/2.png" alt="主题选择与自定义" width="800" />
  <br/>
  <em>主题选择与自定义主题生成</em>
</p>

## 🏗️ 技术栈

| 技术 | 用途 |
|------|------|
| React 19 + TypeScript | 前端框架 |
| Vite 8 | 构建工具 |
| TailwindCSS 3 | 样式框架 |
| Zustand 5 | 状态管理 |
| Tiptap 3 | 富文本编辑器 |
| Dexie.js 4 | IndexedDB 本地数据库 |
| Turndown 7 / markdown-it | HTML ↔ Markdown 转换 |
| CryptoJS 4 | API Key 加密存储 |
| Tauri 2 | 桌面端打包 |

## 🚀 快速开始

环境要求：Node.js ≥ 20

```bash
git clone https://github.com/UGooTo/EditorUG.git
cd EditorUG
npm install
npm run dev
```

浏览器打开 `http://localhost:5173`。

构建生产版本：

```bash
npm run build
npm run preview
```

桌面端（需安装 Rust 工具链）：

```bash
npx tauri dev
npx tauri build
```

## 🔑 配置鱼骨API

1. 点击右上角 **配置 API**
2. 填入鱼骨API 的中转站 Key（`sk-...`，中转地址 `https://api.ugooto-ai.com`）
3. 点击 **拉取模型库**，系统会自动从 `/v1/models` 获取可用模型，并按「文本模型 / 标准生图模型 / 对话式生图模型」分类
4. 分别选择文本模型和生图模型（也可手动输入模型名），保存即可

> Key 使用 AES（PBKDF2 + 浏览器指纹 + 随机盐）加密后存入 `localStorage`，不会上传服务器。清除浏览器 Cookie / 站点数据会清空本地配置与排版历史，请谨慎操作。

## 📂 项目结构

```
EditorUG/
├── public/
│   ├── favicon.svg / favicon.png / favicon.ico   # 圆形品牌图标
│   ├── images/                                   # 文档配图
│   └── themes/                                   # 排版主题组件库与规则
│       ├── SKILL.md                              #   AI 排版核心 Skill 指令
│       ├── theme-index.md                        #   主题索引（单一来源）
│       ├── theme-generator.md                    #   自定义主题生成器规则
│       ├── common-components.md                  #   通用组件库
│       └── theme-*.md                            #   6 套内置主题组件库
├── src/
│   ├── components/                               #   布局与弹窗组件
│   ├── store/                                    #   Zustand 状态管理
│   ├── lib/llm/                                  #   鱼骨API 客户端与模型分类
│   ├── lib/storage/                              #   IndexedDB / AES 加密 / 图床
│   ├── lib/validation/                           #   微信公众号合规校验
│   ├── styles/                                   #   全局样式 + 蓝红系 UI 主题
│   └── assets/logo.png                           #   圆形品牌 Logo
├── scripts/                                      #   docx 提取 / HTML 校验 / 组件检查
├── src-tauri/                                    #   Tauri 桌面端配置与图标
└── index.html
```

## 🎨 内置主题

| 主题 | 主色 | 适用场景 |
|------|------|---------|
| 蔚蓝轻卡 | `#1D4ED8` | 教程、测评、清单、工具盘点（默认推荐） |
| 深蓝缀红 | `#1E40AF` + 红 `#E71438` | 深度分析、观点、力量感话题 |
| 墨蓝极简 | `#1E40AF` | 设计、科技评论、专业观点 |
| 雾蓝简白 | `#1E40AF` | 禅意冥想、极简生活、深度随笔 |
| 蓝调票据 | `#1E40AF` | 测评、工具对比、创意评测 |
| 深蓝手记 | `#172554` + 红 `#E71438` | 内刊手记、深度评测、案例复盘 |

## 📖 使用指南

### 基本排版流程

1. 在左面板粘贴富文本或用 AI 生成文案，点击「转换为 Markdown」；或直接在中间面板输入 Markdown
2. 在顶部选择排版主题
3. 点击「排版渲染」，AI 流式生成公众号 HTML
4. 右侧确认预览后点击「复制到公众号」

### AI 文案与配图

左面板底部提供「✍️ 文案」与「🎨 配图」两种模式：

- **文案**：调用文本模型流式生成公众号文章 HTML，自动填入编辑器
- **配图**：调用生图模型按提示词生成图片，可预览、重新生成并一键插入文章

### 图床与自定义主题

- 图床：配置 ImgBB Key 后，编辑器工具栏可直接上传本地图片
- 自定义主题：点击顶部「➕ 自定义主题」，用文字描述或参考图生成专属组件库

## 🛡️ 数据隐私

- 文章、排版历史、自定义主题存于本地 IndexedDB
- API Key / 图床 Key 经 AES 加密后存于本地 localStorage
- 文章内容不上传任何服务器（图片仅上传至您自行配置的 ImgBB 图床）

## 🤝 贡献

欢迎提交 Issue 与 Pull Request。

## 📄 协议

本项目采用 GNU AGPL-3.0 开源协议，详见 [LICENSE](./LICENSE)。

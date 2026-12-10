# AI 智能学习助手 · 学生端

按《AI 智能学习助手软件设计说明书（第三阶段合并稿）》第 3、4 章与《人机交互界面设计》线框图实现的学生端单页应用。系统面向桌面浏览器，基准窗口 1280×800，最低支持 1024×700；不设登录、头像和权限入口，数据默认属于本机学生。

## 运行环境

- Node.js ≥ 18（推荐 20 LTS，仓库提供 `.nvmrc`）
- npm ≥ 9
- Windows / macOS / Linux 均可运行；项目不使用 Windows 原生模块或系统命令。

## 快速开始

```bash
# 1. 进入项目目录（路径按自己的实际位置调整）
cd ai-study-helper-web

# 2. 按锁文件安装依赖（首次使用 npm install 也可以）
npm ci

# 3. 启动开发服务器
npm run dev        # http://127.0.0.1:5173

# 其他命令
npm run build      # 类型检查 + 生产构建
npm run preview    # 预览生产构建
npm run typecheck  # 仅类型检查
npm run clean      # 删除 dist 与 TS 增量构建信息
```

技术栈：React 18 + TypeScript + Vite + React Router；Markdown 使用 react-markdown + remark-gfm；样式使用原生 CSS 与设计令牌。

### Windows PowerShell 提示

如果 PowerShell 阻止执行 `npm.ps1`，可使用 Git Bash，或改用：

```powershell
npm.cmd install
npm.cmd run dev
```

## 跨平台说明

- **依赖**：`package-lock.json` 已包含 `win32 / darwin / linux` 各平台的可选二进制（esbuild、rollup）。npm 会按当前系统自动选择，不需要手动改锁文件。
- **不要复制 `node_modules`**：从 Windows 把目录拷到 macOS 后必须在 Mac 上重新执行 `npm ci`，因为原生二进制按平台安装。
- **重新安装前先停服务**：执行 `npm ci` 前先停止 `npm run dev`。Windows 下运行中的 `esbuild.exe` 被占用时，npm 会报“文件已被使用”；关闭开发服务器后重试即可。
- **换行与编码**：`.gitattributes` 统一为 UTF-8 + LF；`.editorconfig` 统一缩进和行尾，避免 Windows/Mac 提交产生整文件差异。
- **字体回退**：Windows 使用微软雅黑，macOS 使用苹方，Linux 使用 Noto Sans SC；等宽字体在 macOS 回退到 SF Mono / Menlo。
- **录音格式**：Chrome/Edge 录制 WebM，Safari 录制 MP4；前端统一解码并转换为 16 位 PCM WAV 后上传，兼容后端约定的 wav/mp3。
- **快捷键**：`Alt+1` 至 `Alt+7` 切换页面；macOS 对应 `Option+数字`。粘贴截图支持 `Ctrl+V` 或 `⌘V`。
- **麦克风**：需通过 `http://127.0.0.1` 或 `http://localhost` 访问（安全上下文）。使用局域网 IP 的 HTTP 地址时浏览器会禁用麦克风。

## 数据源：Mock 与真实后端

默认使用内置 mock 数据，未启动后端也可完整浏览与操作：

- 数据保存在 `localStorage`（键名 `ai-study-helper-mock-v6`），刷新不丢失。
- 需要重置演示数据时，在浏览器控制台执行 `localStorage.removeItem('ai-study-helper-mock-v6')` 后刷新。

接入 FastAPI 后端时，新建 `.env.local`（可复制 `.env.example`）：

```bash
# .env.local
VITE_USE_MOCK=false
VITE_API_BASE=/api
VITE_PROXY_TARGET=http://127.0.0.1:8000
```

`vite.config.ts` 已将 `/api` 代理到 `VITE_PROXY_TARGET`，接口路径与第 3 章约定一致。SSE 使用 `text/event-stream`，解析 `meta / delta / citations / done / error` 事件并忽略心跳与未知事件。修改环境变量后需重启 `npm run dev`。

## 目录结构

```
src/
  api/          类型、HTTP 客户端、SSE 解析、mock 数据层
  components/   图标、按钮、表单、对话框、Toast、Markdown 等公共组件
  layout/       应用外壳、导航、顶栏、未保存守卫
  pages/        A2—A8 七个功能页
  styles/       设计令牌与各页面样式
  utils/        格式化、音频转换与类名工具
```

## 页面与功能

| 页面 | 路由 | 已实现 |
| --- | --- | --- |
| A1 应用外壳 | 全部 | 232px 常驻导航、56px 顶栏、帮助与模型状态、Alt/Option+1~7、404、未保存守卫 |
| A2 对话 | `/chat` | 会话新建/搜索/重命名/删除、流式回答、引用卡片、历史翻页、语音、图片、检索开关、智能体选择 |
| A3 识图 | `/vision` | 四步流程、拖入/选择/粘贴、可编辑题干与公式、分节讲解、保存并追问 |
| A4 知识库 | `/library` | 逐文件上传、同名保留/覆盖、筛选分页、详情抽屉、文本块展开、重建与删除 |
| A5 智能体 | `/agents` | 内置/自建与当前标记、五模板选择、提示词与参数校验、设为当前、删除 |
| A6 学情画像 | `/profile` | 开关、范围切换、四张统计卡、薄弱点横条、学习建议、掌握度表、清除画像 |
| A7 错题本 | `/mistakes` | 四张统计卡、筛选芯片、分页、重做计时、判分与掌握状态变化、判分修正 |
| A8 学习计划 | `/plans` | 目标卡、AI 生成、手工创建、阶段任务、勾选打卡、进度与今日任务、删除计划 |

## 设计约束落地

- 视觉令牌按表 4-29：背景 `#F6F8F8`、表面 `#FFFFFF`、正文 `#192B38`、次要 `#5B6B73`、边框 `#D4DDDE`、主色 `#2F6F6B`、状态色 `#2F6B4F / #8A5A1F / #A33A32`；正文 14/22，等宽 Consolas 13，8px 网格，圆角 6px。
- 布局：对话三栏 260 / 自适应 / 320；识图 55 / 45；知识库与错题本“列表 + 右侧详情”；智能体与计划“左列表 + 右详情”；<1200px 详情改覆盖式；<1024px 提示放大窗口。
- 交互：每屏一个主按钮；危险按钮红色描边且不与主按钮相邻；错误就近提示；成功用 3 秒 Toast；删除/清除二次确认；骨架屏替代全屏遮罩。
- 无障碍：原生按钮与表单、`role="switch"`、对话框焦点陷阱与 Esc、中文输入法 composition 期间不发送、`aria-live` 按轮播报、图片替代文本、`prefers-reduced-motion`。
- 请求：普通 30s、上传 120s、识图讲解与计划生成 90s；4xx 不自动重试，502/504 提供重试；错误文案不展示上游报文与堆栈。

## 生产部署

```bash
npm run build     # 产物在 dist/
npm run preview   # 本地预览 http://127.0.0.1:4173
```

单页应用需要服务器配置 history fallback（未知路径回退 `index.html`），否则刷新 `/chat` 等路由会 404。Nginx 示例：

```nginx
location / {
  try_files $uri $uri/ /index.html;
}
```

若前后端不同源部署，需要把 `/api` 反向代理到 FastAPI，并确保流式响应禁用代理缓冲。

## 说明

- 文档中的界面线框图仅表达区域与控件，不表达最终配色；本实现以第 4.13 节文字规范为准。
- mock 服务按接口契约模拟延迟、SSE、冲突与错误码，便于脱离后端联调；真实接口在同名函数中按第 3 章路径实现，切换环境变量即可启用。
- 设计文档 `*.docx` 属于输入资料，未纳入代码仓库。

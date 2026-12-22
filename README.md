# AI 智能学习助手

面向学生的 AI 学习助手，包含对话、识图讲解、知识库、智能体、学情画像、错题本与学习计划等功能。系统不设登录、头像和权限入口，数据默认属于本机学生。

| 目录                     | 说明        | 技术栈                                   |
| ---------------------- | --------- | ------------------------------------- |
| [backend/](backend/)   | 后端 API 服务 | Python 3.11+、FastAPI、SQLite           |
| [frontend/](frontend/) | 学生端单页应用   | React 18、TypeScript、Vite、React Router |

## 快速开始

### 1.配置密钥

A:启动代理配置APIKEY:

在 `backend` 目录运行（PowerShell或cmd)

..venv\Scripts\python.exe local_proxy.py

输入命令行索取的信息

B:直接配置

在 `backend` 目录里的 `env` 文件里填写模型信息，并将 AI_STUDY_PROXY_URL 一项置空

### 2. 启动后端

在 `backend` 目录运行（Windows PowerShell）：

```powershell
# 仅首次需要：
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned

py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e .
uvicorn app.main:app --reload
或
py -3.11 -m venv .venv(数字改成你想用的python版本）
（用的PowerShell:)    .\.venv\Scripts\Activate.ps1（或用的cmd：   .venv\Scripts\activate.bat）
python -m pip install -e .或（你的项目路径）\完整项目\backend\.venv\Scripts\python.exe -m pip install -e .

（用的PowerShell:) Copy-Item .env.example .env（或用的cmd： copy .env.example .env）
uvicorn app.main:app --reload或python -m uvicorn app.main:app --reload（AI给的）
```

macOS / Linux：

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
uvicorn app.main:app --reload
```

本机没有合适版本的 Python 时，也可以用 [uv](https://docs.astral.sh/uv/) 自动下载并创建虚拟环境，替代上面第一条命令：

```bash
uv venv --python 3.11 --seed .venv   # --seed 会一并安装 pip，后续命令不变
```

### 3. 启动前端

在 `frontend` 目录运行：

```bash
npm ci             # 按锁文件安装依赖（首次使用 npm install 也可以）
npm run dev        # http://127.0.0.1:5173
```

---

## 后端

Python 3.11+、FastAPI、SQLite。数据库结构来自项目提供的 SQLite 建表脚本 `schema_sqlite.sql`。

### 配置

- 数据库和本机学生标识保存在 `backend/data/`，该目录不会提交到 Git。
- 可通过 `AI_STUDY_DATA_DIR`、`AI_STUDY_STUDENT_NAME` 和 `AI_STUDY_STUDENT_ID` 设置本地配置。
- 可以设置 `AI_STUDY_PROXY_URL` 指向本机 OpenAI 兼容代理。代理需要实现 `/chat/completions`、`/embeddings`、`/audio/transcriptions` 等相应接口。若代理不需要本地访问令牌，`AI_STUDY_PROXY_API_KEY` 留空即可；若代理要求令牌，可填写该项。代理中的上游服务密钥由用户自行管理，后端不需要保存上游密钥。

### 已实现接口

- `GET /api/health`
- 学情画像：`GET /api/profile`、`PUT /api/profile/switch`、`DELETE /api/profile/data`、`GET /api/profile/report`、`GET /api/profile/mastery`、`PATCH /api/profile/adaptation`
- 智能体：`GET /api/personas`、`GET/POST /api/agents`、`GET/PATCH/DELETE /api/agents/{agent_id}`、`PUT /api/agents/current`
- 会话：`GET/POST /api/sessions`、`PATCH/DELETE /api/sessions/{session_id}`、`GET /api/sessions/{session_id}/messages`、`POST /api/sessions/{session_id}/messages`（SSE）
- 知识库：`GET/POST /api/documents`、`GET/PATCH/DELETE /api/documents/{doc_id}`、`GET /api/documents/{doc_id}/chunks`、`POST /api/documents/{doc_id}/reindex`
- 错题：`GET/POST /api/mistakes`、`GET/PATCH/DELETE /api/mistakes/{wrong_id}`、`GET /api/mistakes/statistics`、`POST /api/mistakes/{wrong_id}/attempts`、`PATCH /api/mistakes/{wrong_id}/attempts/latest`
- 目标与计划：`GET/POST /api/goals`、`PATCH /api/goals/{goal_id}`、计划生成、查询、编辑、删除及任务管理接口（见 `/docs`）
- 语音与识图：`POST /api/asr`、`/api/vision/images`、`/api/vision/recognitions`、`/api/vision/explainments`、`/api/vision/sessions` 和 `GET /api/files/{file_id}`
- 知识点：`GET /api/knowledge-points` 分页查询知识点，可传 `subject`；`POST` 同路径传 `subject` 和 `kp_name` 创建知识点，返回 `kp_id`，可用于错题标签。

### AI 服务约定

- **语音**：上传字段 `file`，WAV/MP3 最长 60 秒，最大 5 MB。`ASR_BASE_URL` 后追加 `/audio/transcriptions`，服务返回 `text` 和可选 `confidence`（缺失时为 `null`）。后端关闭临时上传，不保存录音；录音可能经过上传框架的临时文件，读取后关闭，不建立录音档案。转写结果由前端确认后以文字发送。
- **识图**：JPEG/PNG/WebP 最大 10 MB。`OCR_BASE_URL` 后追加 `/chat/completions`，视觉模型需要接受图片并输出 JSON 格式的 `text`、`formulas` 和 `confidence`。讲解由 `MODEL` 配置的对话模型生成，保存时带上讲解返回的 `agent_id`。识别接口加 `?refresh=true` 可强制重新识别；重复保存同一张图、题干和讲解在十分钟内复用原会话。
- **知识库**：文档最大 30 MB。`EMBED_BASE_URL` 后追加 `/embeddings`，要求 1024 维文本向量。向量失败时上传返回 502，配置后可重建。旧版只有分块的文档需重新建立索引。
- **对话**：模型需支持 `chat/completions` 和流式输出。按 `meta`、`delta.text`、`citations`、`done` 处理 SSE，`error` 表示本轮失败。模型服务将收到相应的录音、题图、讲义或问题内容。
- **学习计划**：生成计划响应的 `fallback` 为 `true` 时表示按规则生成。任务 `out_of_range` 标记改期后超出计划范围的任务。`today_tasks` 仅包含今天待办。

### 可选的本机代理

在 `backend` 目录单独打开终端，运行 `.\.venv\Scripts\python.exe local_proxy.py`（macOS / Linux 为 `.venv/bin/python local_proxy.py`）。依次填写所需的模型名、平台根地址和平台密钥。密钥输入不回显，留空模型名跳过该服务。结束进程后需重新输入。对话和识图若使用同一个模型和平台，只配置一次。

后端将 `AI_STUDY_PROXY_URL` 设为 `http://127.0.0.1:8787/v1`，`AI_STUDY_PROXY_API_KEY` 和四个上游密钥留空。`AI_STUDY_MODEL_NAME`、`AI_STUDY_OCR_MODEL`、`AI_STUDY_EMBED_MODEL`、`AI_STUDY_ASR_MODEL` 与代理中的模型名对应。代理只监听本机，其他本机进程也能调用，无法隔离拥有同等系统权限的程序。请求内容会转发至所选平台。

### 测试

在虚拟环境内运行：

```bash
python -m pip install pytest
python -m pytest -q
```

测试使用临时数据库及模拟 AI 响应。

---

## 前端

按《AI 智能学习助手软件设计说明书（第三阶段合并稿）》第 3、4 章与《人机交互界面设计》线框图实现的学生端单页应用。面向桌面浏览器，基准窗口 1280×800，最低支持 1024×700。

技术栈：React 18 + TypeScript + Vite + React Router；Markdown 使用 react-markdown + remark-gfm；样式使用原生 CSS 与设计令牌。

### 常用命令

```bash
npm run dev        # 开发服务器 http://127.0.0.1:5173
npm run build      # 类型检查 + 生产构建
npm run preview    # 预览生产构建 http://127.0.0.1:4173
npm run typecheck  # 仅类型检查
npm run clean      # 删除 dist 与 TS 增量构建信息
```

如果 Windows PowerShell 阻止执行 `npm.ps1`，先执行一次[启动后端](#1-启动后端)中的 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`；也可以使用 Git Bash，或改用 `npm.cmd install`、`npm.cmd run dev`。

### 跨平台说明

- **依赖**：`package-lock.json` 已包含 `win32 / darwin / linux` 各平台的可选二进制（esbuild、rollup）。npm 会按当前系统自动选择，不需要手动改锁文件。
- **不要复制 `node_modules`**：从 Windows 把目录拷到 macOS 后必须在 Mac 上重新执行 `npm ci`，因为原生二进制按平台安装。
- **重新安装前先停服务**：执行 `npm ci` 前先停止 `npm run dev`。Windows 下运行中的 `esbuild.exe` 被占用时，npm 会报“文件已被使用”；关闭开发服务器后重试即可。
- **换行与编码**：`.gitattributes` 统一为 UTF-8 + LF；`.editorconfig` 统一缩进和行尾，避免 Windows/Mac 提交产生整文件差异。
- **字体回退**：Windows 使用微软雅黑，macOS 使用苹方，Linux 使用 Noto Sans SC；等宽字体在 macOS 回退到 SF Mono / Menlo。
- **录音格式**：Chrome/Edge 录制 WebM，Safari 录制 MP4；前端统一解码并转换为 16 位 PCM WAV 后上传，兼容后端约定的 wav/mp3。
- **快捷键**：`Alt+1` 至 `Alt+7` 切换页面；macOS 对应 `Option+数字`。粘贴截图支持 `Ctrl+V` 或 `?V`。
- **麦克风**：需通过 `http://127.0.0.1` 或 `http://localhost` 访问（安全上下文）。使用局域网 IP 的 HTTP 地址时浏览器会禁用麦克风。

### Mock 数据

默认使用内置 mock 数据，未启动后端也可完整浏览与操作：

- 数据保存在 `localStorage`（键名 `ai-study-helper-mock-v7`），刷新不丢失。
- 需要重置演示数据时，在浏览器控制台执行 `localStorage.removeItem('ai-study-helper-mock-v7')` 后刷新。
- mock 服务按接口契约模拟延迟、SSE、冲突与错误码，便于脱离后端联调；真实接口在同名函数中按第 3 章路径实现，切换环境变量即可启用。

### 目录结构

```
src/
  api/          类型、HTTP 客户端、SSE 解析、mock 数据层
  components/   图标、按钮、表单、对话框、Toast、Markdown 等公共组件
  layout/       应用外壳、导航、顶栏、未保存守卫
  pages/        A2—A8 七个功能页
  styles/       设计令牌与各页面样式
  utils/        格式化、音频转换与类名工具
```

### 页面与功能

| 页面      | 路由          | 已实现                                                 |
| ------- | ----------- | --------------------------------------------------- |
| A1 应用外壳 | 全部          | 232px 常驻导航、56px 顶栏、帮助与模型状态、Alt/Option+1~7、404、未保存守卫 |
| A2 对话   | `/chat`     | 会话新建/搜索/重命名/删除、流式回答、引用卡片、历史翻页、语音、图片、检索开关、智能体选择      |
| A3 识图   | `/vision`   | 四步流程、拖入/选择/粘贴、可编辑题干与公式、分节讲解、保存并追问                   |
| A4 知识库  | `/library`  | 逐文件上传、同名保留/覆盖、筛选分页、详情抽屉、文本块展开、重建与删除                 |
| A5 智能体  | `/agents`   | 内置/自建与当前标记、五模板选择、提示词与参数校验、设为当前、删除                   |
| A6 学情画像 | `/profile`  | 开关、范围切换、四张统计卡、薄弱点横条、学习建议、掌握度表、清除画像                  |
| A7 错题本  | `/mistakes` | 四张统计卡、筛选芯片、分页、重做计时、判分与掌握状态变化、判分修正                   |
| A8 学习计划 | `/plans`    | 目标卡、AI 生成、手工创建、阶段任务、勾选打卡、进度与今日任务、删除计划               |

### 设计约束落地

- 视觉令牌按表 4-29：背景 `#F6F8F8`、表面 `#FFFFFF`、正文 `#192B38`、次要 `#5B6B73`、边框 `#D4DDDE`、主色 `#2F6F6B`、状态色 `#2F6B4F / #8A5A1F / #A33A32`；正文 14/22，等宽 Consolas 13，8px 网格，圆角 6px。
- 布局：对话三栏 260 / 自适应 / 320；识图 55 / 45；知识库与错题本“列表 + 右侧详情”；智能体与计划“左列表 + 右详情”；<1200px 详情改覆盖式；<1024px 提示放大窗口。
- 交互：每屏一个主按钮；危险按钮红色描边且不与主按钮相邻；错误就近提示；成功用 3 秒 Toast；删除/清除二次确认；骨架屏替代全屏遮罩。
- 无障碍：原生按钮与表单、`role="switch"`、对话框焦点陷阱与 Esc、中文输入法 composition 期间不发送、`aria-live` 按轮播报、图片替代文本、`prefers-reduced-motion`。
- 请求：普通 30s、上传 120s、识图讲解与计划生成 90s；4xx 不自动重试，502/504 提供重试；错误文案不展示上游报文与堆栈。
- 文档中的界面线框图仅表达区域与控件，不表达最终配色；本实现以第 4.13 节文字规范为准。

---

## 前后端联调

1. 按上文启动后端（`http://127.0.0.1:8000`）。
2. 在 `frontend` 目录新建 `.env.local`（可复制 `.env.example`）：
   ```bash
   VITE_USE_MOCK=false
   VITE_API_BASE=/api
   VITE_PROXY_TARGET=http://127.0.0.1:8000
   ```
3. 重启 `npm run dev`。`vite.config.ts` 已将 `/api` 代理到 `VITE_PROXY_TARGET`，接口路径与设计说明书第 3 章约定一致。SSE 使用 `text/event-stream`，解析 `meta / delta / citations / done / error` 事件并忽略心跳与未知事件。

## 生产部署

```bash
cd frontend
npm run build     # 产物在 dist/
```

单页应用需要服务器配置 history fallback（未知路径回退 `index.html`），否则刷新 `/chat` 等路由会 404。Nginx 示例：

```nginx
location / {
  try_files $uri $uri/ /index.html;
}
```

若前后端不同源部署，需要把 `/api` 反向代理到 FastAPI，并确保流式响应禁用代理缓冲。

## 说明

- 设计文档 `*.docx` 属于输入资料，未纳入代码仓库。

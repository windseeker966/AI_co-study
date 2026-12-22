# AI 智能学习助手后端

Python 3.11+、FastAPI、SQLite。数据库结构来自项目提供的 SQLite 建表脚本。

## 本地运行

```powershell
在后端文件夹运行：
（代理：）（代理和.env文件中模型名和base-url需一致）
.\.venv\Scripts\python.exe local_proxy.py
（后端）
py -3.11 -m venv .venv（根据电脑上的python版本自行更改）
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

默认 API 地址为 `http://127.0.0.1:8000`，交互式接口文档位于 `/docs`。  
数据库和本机学生标识保存在 `backend/data/`，该目录不会提交到 Git。

可通过 `AI_STUDY_DATA_DIR`、`AI_STUDY_STUDENT_NAME` 和 `AI_STUDY_STUDENT_ID` 设置本地配置。

识图原图默认保留 30 天，可通过 `AI_STUDY_IMAGE_RETENTION_DAYS` 调整（0 表示不清理）；后端在启动和上传新题图时清理过期原图，已收录为错题的题图不清理。

可以设置 `AI_STUDY_PROXY_URL` 指向本机 OpenAI 兼容代理。代理需要实现 `/chat/completions`、`/embeddings`、`/audio/transcriptions` 等相应接口。若代理不需要本地访问令牌，`AI_STUDY_PROXY_API_KEY` 留空即可；若代理要求令牌，可填写该项。代理中的上游服务密钥由用户自行管理，后端不需要保存上游密钥。

## 已实现接口

- `GET /api/health`
- 学情画像：`GET /api/profile`、`PUT /api/profile/switch`、`DELETE /api/profile/data`、`GET /api/profile/report`、`GET /api/profile/mastery`、`PATCH /api/profile/adaptation`
- 智能体：`GET /api/personas`、`GET/POST /api/agents`、`GET/PATCH/DELETE /api/agents/{agent_id}`、`PUT /api/agents/current`
- 会话：`GET/POST /api/sessions`、`PATCH/DELETE /api/sessions/{session_id}`、`GET /api/sessions/{session_id}/messages`、`POST /api/sessions/{session_id}/messages`（SSE）
- 知识库：`GET/POST /api/documents`、`GET/PATCH/DELETE /api/documents/{doc_id}`、`GET /api/documents/{doc_id}/chunks`、`POST /api/documents/{doc_id}/reindex`
- 错题：`GET/POST /api/mistakes`、`GET/PATCH/DELETE /api/mistakes/{wrong_id}`、`GET /api/mistakes/statistics`、`POST /api/mistakes/{wrong_id}/attempts`、`PATCH /api/mistakes/{wrong_id}/attempts/latest`
- 目标与计划：`GET/POST /api/goals`、`PATCH /api/goals/{goal_id}`、计划生成、查询、编辑、删除及任务管理接口（见 `/docs`）
- 语音与识图：POST /api/asr、/api/vision/images、/api/vision/recognitions、/api/vision/explainments、/api/vision/sessions 和 GET /api/files/{file_id}。

## 联调

在 backend 目录运行。首次配置可复制 .env.example 为 .env，保留已有的本地配置。仅在本机填写密钥。如使用前端开发服务器，请将 /api 代理到 <http://127.0.0.1:8000。>

- 语音上传字段 file，WAV/MP3 最长 60 秒，最大 5 MB。ASR_BASE_URL 后追加 /audio/transcriptions，服务返回 text 和可选 confidence。后端关闭临时上传，不保存录音。前端去掉 voice_file 依赖，使用确认后的 content 作为 text 发送。置信度缺失时为 null。
- JPEG/PNG/WebP 最大 10 MB。OCR_BASE_URL 后追加 /chat/completions，视觉模型需要接受图片并输出 JSON 格式的 text、formulas 和 confidence。讲解由 MODEL 配置的对话模型生成。保存时带上讲解返回的 agent_id。
- 文档最大 30 MB。EMBED_BASE_URL 后追加 /embeddings，要求 1024 维文本向量。向量失败时上传返回 502，配置后可重建。旧版只有分块的文档需重新建立索引。
- 对话模型需支持 chat/completions 和流式输出。按 meta、delta.text、citations、done 处理 SSE，error 表示本轮失败。模型服务将收到相应的录音、题图、讲义或问题内容。

## 测试

在虚拟环境内运行 python -m pip install pytest 和 python -m pytest -q。测试使用临时数据库及模拟 AI 响应。

## 可选的本机代理

在 backend 目录单独打开终端，运行 ..venv\Scripts\python.exe local_proxy.py 。依次填写所需的模型名、平台根地址和平台密钥。密钥输入不回显，留空模型名跳过该服务。结束进程后需重新输入。对话和识图若使用同一个模型和平台，只配置一次。

后端将 AI_STUDY_PROXY_URL 设为 <http://127.0.0.1:8787/v1，AI_STUDY_PROXY_API_KEY> 和四个上游密钥留空。AI_STUDY_MODEL_NAME、AI_STUDY_OCR_MODEL、AI_STUDY_EMBED_MODEL、AI_STUDY_ASR_MODEL 与代理中的模型名对应。代理只监听本机，其他本机进程也能调用，无法隔离拥有同等系统权限的程序。请求内容会转发至所选平台。

## 对接补充

- GET /api/knowledge-points 分页查询知识点，可传 subject。POST 同路径传 subject 和 kp_name 创建知识点，返回 kp_id，可用于错题标签。
- 识别接口加 ?refresh=true 可强制重新识别。重复保存同一张图、题干和讲解在十分钟内复用原会话。
- 生成计划响应的 fallback 为 true 时表示按规则生成。任务 out_of_range 标记改期后超出计划范围的任务。today_tasks 仅包含今天待办。
- 录音可能经过上传框架的临时文件，读取后关闭，不建立录音档案。语音转写结果由前端确认后以文字发送。

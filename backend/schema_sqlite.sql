-- =====================================================================
-- AI 智能学习助手系统 —— 数据库物理设计（SQLite 3 版）
-- 依据：《数据字典 1.1》+ E-R 图；与 schema.sql（MySQL 版）结构一致
-- 用法：sqlite3 ai_study.db < schema_sqlite.sql
-- 注意：SQLite 默认不检查外键，应用每次打开连接都必须执行
--       PRAGMA foreign_keys = ON;
-- 说明：SQLite 不限制 CHAR/VARCHAR 长度，关键长度限制改用 CHECK 约束实现；
--       时间统一存为 'YYYY-MM-DD HH:MM:SS' 文本（本地时间）。
-- =====================================================================
PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- 1. 学生 E1（系统唯一外部实体，不设登录/权限）
-- ---------------------------------------------------------------------
CREATE TABLE student (
    stu_id            CHAR(12)     NOT NULL PRIMARY KEY,           -- 学生编号，如 S2024010001
    stu_name          VARCHAR(20)  NOT NULL,                       -- 学生姓名
    grade             VARCHAR(10),                                 -- 年级
    retrieval_switch  INTEGER      NOT NULL DEFAULT 1 CHECK (retrieval_switch IN (0,1)), -- 检索开关（F33）
    current_agent_id  CHAR(16)     REFERENCES agent (agent_id) ON DELETE SET NULL,      -- 当前启用智能体（D4）
    created_at        DATETIME     NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at        DATETIME     NOT NULL DEFAULT (datetime('now','localtime')),
    CHECK (length(stu_id) <= 12 AND length(stu_name) <= 20)
);

-- ---------------------------------------------------------------------
-- 2. 智能体库 D4：人格模板 / 智能体 / 学生-智能体使用关系
-- ---------------------------------------------------------------------
-- 人格模板 S15
CREATE TABLE persona_template (
    tpl_id       CHAR(16)      NOT NULL PRIMARY KEY,               -- 人格模板编号
    tpl_name     VARCHAR(30)   NOT NULL UNIQUE,                    -- 模板名称，如 耐心讲解型
    prompt       TEXT          NOT NULL CHECK (length(prompt) <= 2000), -- 预设提示词
    model_param  VARCHAR(120),                                     -- 模型参数键值对
    subject      VARCHAR(10),                                      -- 适用学科
    created_at   DATETIME      NOT NULL DEFAULT (datetime('now','localtime'))
);

-- 智能体档案 S14
CREATE TABLE agent (
    agent_id      CHAR(16)      NOT NULL PRIMARY KEY,              -- 智能体编号
    stu_id        CHAR(12)      NOT NULL REFERENCES student (stu_id) ON DELETE CASCADE,     -- 创建者
    tpl_id        CHAR(16)      REFERENCES persona_template (tpl_id) ON DELETE SET NULL,    -- 定义 1:N
    agent_name    VARCHAR(30)   NOT NULL,                          -- 智能体名称
    prompt        TEXT          NOT NULL CHECK (length(prompt) <= 2000),
    model_param   VARCHAR(120),
    enable_state  INTEGER       NOT NULL DEFAULT 1 CHECK (enable_state IN (0,1)),
    built_in      INTEGER       NOT NULL DEFAULT 0 CHECK (built_in IN (0,1)), -- 内置智能体标记
    created_at    DATETIME      NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at    DATETIME      NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE (stu_id, agent_name)                                    -- 4.1 校验名称唯一
);
CREATE INDEX idx_agent_tpl ON agent (tpl_id);

-- 学生-智能体 使用（M:N）
CREATE TABLE student_agent (
    stu_id        CHAR(12)  NOT NULL REFERENCES student (stu_id) ON DELETE CASCADE,
    agent_id      CHAR(16)  NOT NULL REFERENCES agent (agent_id) ON DELETE CASCADE,
    use_count     INTEGER   NOT NULL DEFAULT 0,                    -- 使用次数
    last_used_at  DATETIME,                                        -- 最近使用时间
    PRIMARY KEY (stu_id, agent_id)
);
CREATE INDEX idx_sa_agent ON student_agent (agent_id);

-- ---------------------------------------------------------------------
-- 3. 学情画像库 D5
-- ---------------------------------------------------------------------
-- 学习画像 S17（与学生 1:1 拥有）
CREATE TABLE learning_profile (
    stu_id            CHAR(12)  NOT NULL PRIMARY KEY REFERENCES student (stu_id) ON DELETE CASCADE,
    portrait_switch   INTEGER   NOT NULL DEFAULT 0 CHECK (portrait_switch IN (0,1)), -- 画像开关
    switch_time       DATETIME,                                    -- 授权/关闭时间（F69）
    overall_mastery   REAL      CHECK (overall_mastery BETWEEN 0 AND 1), -- 总体掌握度
    strong_subject    VARCHAR(10),                                 -- 优势学科
    weak_subject      VARCHAR(10),                                 -- 薄弱学科
    habit             VARCHAR(120),                                -- 学习习惯
    study_time        INTEGER   NOT NULL DEFAULT 0,                -- 累计学习时长（分钟）
    accuracy          REAL      CHECK (accuracy BETWEEN 0 AND 1),  -- 正确率
    summary           TEXT,                                        -- 最近一次画像摘要（S19）
    suggestion        TEXT,                                        -- 学习建议（S19/F75）
    updated_at        DATETIME  NOT NULL DEFAULT (datetime('now','localtime')) -- 画像更新时间
);

-- 知识点
CREATE TABLE knowledge_point (
    kp_id    INTEGER      PRIMARY KEY AUTOINCREMENT,
    kp_name  VARCHAR(60)  NOT NULL,                                -- 如 一元二次方程求根公式
    subject  VARCHAR(10)  NOT NULL,                                -- 学科
    UNIQUE (subject, kp_name)
);

-- 知识点掌握记录 S18（画像 记录 1:N；知识点 对应 1:N）
CREATE TABLE knowledge_mastery (
    stu_id         CHAR(12)  NOT NULL REFERENCES learning_profile (stu_id) ON DELETE CASCADE,
    kp_id          INTEGER   NOT NULL REFERENCES knowledge_point (kp_id)   ON DELETE CASCADE,
    mastery        REAL      NOT NULL DEFAULT 0 CHECK (mastery BETWEEN 0 AND 1), -- 掌握度
    answer_count   INTEGER   NOT NULL DEFAULT 0,                   -- 作答次数
    correct_count  INTEGER   NOT NULL DEFAULT 0,                   -- 正确次数
    updated_at     DATETIME  NOT NULL DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (stu_id, kp_id),
    CHECK (correct_count <= answer_count)
);
CREATE INDEX idx_km_kp   ON knowledge_mastery (kp_id);
CREATE INDEX idx_km_weak ON knowledge_mastery (stu_id, mastery);   -- 查薄弱知识点

-- 学习行为 S27（画像 产生 1:N；画像开关关闭时应用层不写入）
CREATE TABLE learning_behavior (
    behavior_id    INTEGER   PRIMARY KEY AUTOINCREMENT,
    stu_id         CHAR(12)  NOT NULL REFERENCES learning_profile (stu_id) ON DELETE CASCADE,
    behavior_type  TEXT      NOT NULL CHECK (behavior_type IN ('ask','answer','doc_access')), -- 提问/作答/文档访问
    subject        VARCHAR(10),
    duration       INTEGER   NOT NULL DEFAULT 0,                   -- 持续时长（秒）
    occurred_at    DATETIME  NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_lb_stu_time ON learning_behavior (stu_id, occurred_at);

-- ---------------------------------------------------------------------
-- 4. 会话记录表 D1
-- ---------------------------------------------------------------------
-- 会话记录 S06（学生 发起 1:N）
CREATE TABLE chat_session (
    session_id    CHAR(20)  NOT NULL PRIMARY KEY,
    stu_id        CHAR(12)  NOT NULL REFERENCES student (stu_id) ON DELETE CASCADE,
    session_type  TEXT      NOT NULL DEFAULT 'text' CHECK (session_type IN ('text','image')), -- 文字/识图
    title         VARCHAR(60),                                    -- 会话标题；为空时取首条问题前 20 字
    start_time    DATETIME  NOT NULL DEFAULT (datetime('now','localtime')),
    end_time      DATETIME                                         -- 1.4 每轮更新
);
CREATE INDEX idx_session_stu ON chat_session (stu_id, start_time);

-- 消息记录 S05（会话 包含 1:N；智能体 回复 1:N）
CREATE TABLE chat_message (
    msg_id      CHAR(20)  NOT NULL PRIMARY KEY,
    session_id  CHAR(20)  NOT NULL REFERENCES chat_session (session_id) ON DELETE CASCADE,
    agent_id    CHAR(16)  REFERENCES agent (agent_id) ON DELETE SET NULL, -- 学生消息为空
    role        TEXT      NOT NULL CHECK (role IN ('user','assistant')),
    msg_type    TEXT      NOT NULL DEFAULT 'text' CHECK (msg_type IN ('text','voice','image')),
    content     TEXT      CHECK (content IS NULL OR length(content) <= 4000), -- 含语音转写/OCR 文本
    voice_file  VARCHAR(64),                                       -- 语音文件地址
    image_file  VARCHAR(64),                                       -- 图片文件地址
    created_at  DATETIME  NOT NULL DEFAULT (datetime('now','localtime')),
    CHECK ((msg_type = 'text'  AND content    IS NOT NULL) OR
           (msg_type = 'voice' AND voice_file IS NOT NULL) OR
           (msg_type = 'image' AND image_file IS NOT NULL))
);
CREATE INDEX idx_msg_session ON chat_message (session_id, created_at); -- 取最近 N 轮历史
CREATE INDEX idx_msg_agent   ON chat_message (agent_id);

-- ---------------------------------------------------------------------
-- 5. 文档库 D2 / 向量索引库 D3
-- ---------------------------------------------------------------------
-- 文档记录 S09（学生 上传 1:N）
CREATE TABLE document (
    doc_id       CHAR(20)      NOT NULL PRIMARY KEY,
    stu_id       CHAR(12)      NOT NULL REFERENCES student (stu_id) ON DELETE CASCADE,
    doc_name     VARCHAR(60)   NOT NULL,                           -- 原始文件名
    file_type    TEXT          NOT NULL CHECK (file_type IN ('pdf','docx','pptx','txt','md')),
    file_size    INTEGER       NOT NULL CHECK (file_size > 0),     -- 字节数
    file_path    VARCHAR(255)  NOT NULL,
    parsed_text  TEXT,                                             -- 解析文本（F52）
    doc_state    TEXT          NOT NULL DEFAULT 'pending'
                 CHECK (doc_state IN ('pending','parsed','indexed','failed')), -- 待解析/已解析/已索引/失败
    fail_reason  VARCHAR(200),                                    -- 解析或索引失败原因
    uploaded_at  DATETIME      NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_doc_stu ON document (stu_id, uploaded_at);

-- 文本块 S10（文档 拆分 1:N）
CREATE TABLE doc_chunk (
    chunk_id    CHAR(24)  NOT NULL PRIMARY KEY,
    doc_id      CHAR(20)  NOT NULL REFERENCES document (doc_id) ON DELETE CASCADE,
    chunk_no    INTEGER   NOT NULL,                                -- 块序号
    page_no     INTEGER,                                           -- 来源页码；无页码的格式为空
    chunk_text  TEXT      NOT NULL,                                -- 建议 300~800 字
    UNIQUE (doc_id, chunk_no)
);

-- 向量片段 S11（文本块 生成 1:1）
CREATE TABLE chunk_embedding (
    chunk_id    CHAR(24)  NOT NULL PRIMARY KEY REFERENCES doc_chunk (chunk_id) ON DELETE CASCADE,
    doc_id      CHAR(20)  NOT NULL REFERENCES document (doc_id) ON DELETE CASCADE, -- 冗余，便于按文档过滤/删除
    kp_id       INTEGER   REFERENCES knowledge_point (kp_id) ON DELETE SET NULL,   -- 关联知识点（可选）
    vector      BLOB      NOT NULL CHECK (length(vector) = 4096),  -- float32[1024]
    model_name  VARCHAR(40),                                       -- embedding 模型名
    created_at  DATETIME  NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_emb_doc ON chunk_embedding (doc_id);

-- 引用关联 S07（消息 引用 1:N；文本块 被引 1:N）
CREATE TABLE message_citation (
    citation_id  INTEGER   PRIMARY KEY AUTOINCREMENT,
    msg_id       CHAR(20)  NOT NULL REFERENCES chat_message (msg_id) ON DELETE CASCADE,
    ref_no       INTEGER   NOT NULL CHECK (ref_no >= 1),           -- 引用序号，从 1 起
    chunk_id     CHAR(24)  REFERENCES doc_chunk (chunk_id) ON DELETE SET NULL,
    doc_id       CHAR(20)  REFERENCES document (doc_id)    ON DELETE SET NULL,
    doc_name     VARCHAR(60) NOT NULL,                             -- 文档名称快照
    hit_chunk    TEXT      NOT NULL,                               -- 命中片段快照
    score        REAL      CHECK (score BETWEEN 0 AND 1),          -- 相似度
    UNIQUE (msg_id, ref_no)
);
CREATE INDEX idx_cite_chunk ON message_citation (chunk_id);
CREATE INDEX idx_cite_doc   ON message_citation (doc_id);

-- ---------------------------------------------------------------------
-- 6. 错题本 D6
-- ---------------------------------------------------------------------
-- 错题记录 S20（学生 积累 1:N；消息 来源 1:N）
CREATE TABLE wrong_question (
    wrong_id        CHAR(20)      NOT NULL PRIMARY KEY,
    stu_id          CHAR(12)      NOT NULL REFERENCES student (stu_id) ON DELETE CASCADE,
    source_msg_id   CHAR(20)      REFERENCES chat_message (msg_id) ON DELETE SET NULL, -- 手工录入为空
    question_text   TEXT          NOT NULL,                        -- 题目内容
    question_image  VARCHAR(64),                                   -- 题目图片
    stu_answer      TEXT,
    right_answer    TEXT,
    err_reason      VARCHAR(120),                                  -- 概念不清/计算失误/审题错误…
    difficulty      INTEGER       NOT NULL DEFAULT 2 CHECK (difficulty IN (1,2,3)), -- 1易/2中/3难
    master_state    TEXT          NOT NULL DEFAULT 'unmastered'
                    CHECK (master_state IN ('unmastered','vague','mastered')), -- 未掌握/模糊/已掌握
    review_count    INTEGER       NOT NULL DEFAULT 0,
    next_review     DATE,                                          -- 下次复习时间（艾宾浩斯）
    created_at      DATETIME      NOT NULL DEFAULT (datetime('now','localtime')), -- 收录时间
    updated_at      DATETIME      NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_wq_review ON wrong_question (stu_id, next_review);           -- 到期复习提醒
CREATE INDEX idx_wq_filter ON wrong_question (stu_id, master_state, difficulty); -- 6.3 筛选
CREATE INDEX idx_wq_msg    ON wrong_question (source_msg_id);

-- 错题-知识点 涉及（M:N）
CREATE TABLE wrong_question_kp (
    wrong_id  CHAR(20)  NOT NULL REFERENCES wrong_question (wrong_id) ON DELETE CASCADE,
    kp_id     INTEGER   NOT NULL REFERENCES knowledge_point (kp_id)   ON DELETE CASCADE,
    PRIMARY KEY (wrong_id, kp_id)
);
CREATE INDEX idx_wqkp_kp ON wrong_question_kp (kp_id);             -- 按知识点检索错题

-- 作答记录 S21（错题 重做 1:N）
CREATE TABLE answer_record (
    answer_id    INTEGER   PRIMARY KEY AUTOINCREMENT,
    wrong_id     CHAR(20)  NOT NULL REFERENCES wrong_question (wrong_id) ON DELETE CASCADE,
    stu_answer   TEXT,
    is_correct   INTEGER   NOT NULL CHECK (is_correct IN (0,1)),
    duration     INTEGER,                                          -- 作答时长（秒）
    answered_at  DATETIME  NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_ans_wq ON answer_record (wrong_id, answered_at);

-- ---------------------------------------------------------------------
-- 7. 学习计划库 D7
-- ---------------------------------------------------------------------
-- 学习目标 S25（学生 设定 1:N）
CREATE TABLE study_goal (
    goal_id      INTEGER       PRIMARY KEY AUTOINCREMENT,
    stu_id       CHAR(12)      NOT NULL REFERENCES student (stu_id) ON DELETE CASCADE,
    subject      VARCHAR(10),
    goal_desc    VARCHAR(200)  NOT NULL,                           -- 目标描述
    target_date  DATE,                                             -- 目标日期
    priority     INTEGER       CHECK (priority IN (1,2,3)),        -- 1高/2中/3低
    created_at   DATETIME      NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_goal_stu ON study_goal (stu_id);

-- 学习计划 S22（目标 制定 1:N）
CREATE TABLE study_plan (
    plan_id      CHAR(20)     NOT NULL PRIMARY KEY,
    goal_id      INTEGER      NOT NULL REFERENCES study_goal (goal_id) ON DELETE CASCADE,
    stu_id       CHAR(12)     NOT NULL REFERENCES student (stu_id)     ON DELETE CASCADE, -- 冗余，便于查询
    plan_name    VARCHAR(60)  NOT NULL,
    create_mode  TEXT         NOT NULL DEFAULT 'ai' CHECK (create_mode IN ('ai','manual')), -- AI生成/手动
    based_on_documents INTEGER NOT NULL DEFAULT 0 CHECK (based_on_documents IN (0,1)), -- 生成时是否结合资料
    start_date   DATE,
    end_date     DATE,
    progress     INTEGER      NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100), -- 进度百分比
    created_at   DATETIME     NOT NULL DEFAULT (datetime('now','localtime')),
    CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX idx_plan_goal ON study_plan (goal_id);
CREATE INDEX idx_plan_stu  ON study_plan (stu_id);

-- 阶段计划 S23（计划 划分 1:N）
CREATE TABLE plan_phase (
    phase_id    INTEGER      PRIMARY KEY AUTOINCREMENT,
    plan_id     CHAR(20)     NOT NULL REFERENCES study_plan (plan_id) ON DELETE CASCADE,
    phase_no    INTEGER      NOT NULL,                             -- 阶段序号
    phase_name  VARCHAR(20)  NOT NULL,                             -- 基础/强化/冲刺
    start_date  DATE,
    end_date    DATE,
    UNIQUE (plan_id, phase_no)
);

-- 学习任务 S24（阶段 包含 1:N）
CREATE TABLE study_task (
    task_id      CHAR(20)      NOT NULL PRIMARY KEY,
    phase_id     INTEGER       NOT NULL REFERENCES plan_phase (phase_id) ON DELETE CASCADE,
    task_text    VARCHAR(200)  NOT NULL,                           -- 任务内容
    due_date     DATE,                                             -- 计划完成时间
    duration_min INTEGER       CHECK (duration_min BETWEEN 15 AND 60), -- 预计时长（分钟）
    task_state   TEXT          NOT NULL DEFAULT 'todo'
                 CHECK (task_state IN ('todo','done','skipped')),  -- 未完成/已完成/已跳过
    finished_at  DATETIME
);
CREATE INDEX idx_task_phase ON study_task (phase_id, task_state);

-- 打卡记录（任务 打卡 1:N）
CREATE TABLE checkin_record (
    checkin_id    INTEGER       PRIMARY KEY AUTOINCREMENT,
    task_id       CHAR(20)      NOT NULL REFERENCES study_task (task_id) ON DELETE CASCADE,
    checkin_date  DATE          NOT NULL,                          -- 打卡日期
    duration      INTEGER       NOT NULL DEFAULT 0,                -- 打卡时长（分钟）
    remark        VARCHAR(200),                                    -- 备注
    created_at    DATETIME      NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE (task_id, checkin_date)                                 -- 同一任务每日一次打卡
);

-- ---------------------------------------------------------------------
-- 8. 触发器：替代 MySQL 的 ON UPDATE CURRENT_TIMESTAMP
--    （WHEN 条件：应用层显式改了 updated_at 时不覆盖）
-- ---------------------------------------------------------------------
CREATE TRIGGER trg_student_upd AFTER UPDATE ON student
WHEN NEW.updated_at = OLD.updated_at
BEGIN UPDATE student SET updated_at = datetime('now','localtime') WHERE stu_id = NEW.stu_id; END;

CREATE TRIGGER trg_agent_upd AFTER UPDATE ON agent
WHEN NEW.updated_at = OLD.updated_at
BEGIN UPDATE agent SET updated_at = datetime('now','localtime') WHERE agent_id = NEW.agent_id; END;

CREATE TRIGGER trg_profile_upd AFTER UPDATE ON learning_profile
WHEN NEW.updated_at = OLD.updated_at
BEGIN UPDATE learning_profile SET updated_at = datetime('now','localtime') WHERE stu_id = NEW.stu_id; END;

CREATE TRIGGER trg_km_upd AFTER UPDATE ON knowledge_mastery
WHEN NEW.updated_at = OLD.updated_at
BEGIN UPDATE knowledge_mastery SET updated_at = datetime('now','localtime')
      WHERE stu_id = NEW.stu_id AND kp_id = NEW.kp_id; END;

CREATE TRIGGER trg_wq_upd AFTER UPDATE ON wrong_question
WHEN NEW.updated_at = OLD.updated_at
BEGIN UPDATE wrong_question SET updated_at = datetime('now','localtime') WHERE wrong_id = NEW.wrong_id; END;

-- ---------------------------------------------------------------------
-- 9. 视图
-- ---------------------------------------------------------------------
-- 计划进度（7.3 按 已完成任务数 / 总任务数 计算）
CREATE VIEW v_plan_progress AS
SELECT p.plan_id, p.stu_id, p.plan_name,
       COUNT(t.task_id)                       AS task_total,
       IFNULL(SUM(t.task_state = 'done'), 0)  AS task_done,
       CAST(IFNULL(ROUND(100.0 * SUM(t.task_state = 'done') / NULLIF(COUNT(t.task_id), 0)), 0) AS INTEGER) AS progress
FROM study_plan p
LEFT JOIN plan_phase ph ON ph.plan_id = p.plan_id
LEFT JOIN study_task t  ON t.phase_id = ph.phase_id
GROUP BY p.plan_id, p.stu_id, p.plan_name;

-- 今日到期的复习提醒（F90）
CREATE VIEW v_review_due AS
SELECT w.stu_id, w.wrong_id, substr(w.question_text, 1, 50) AS question_brief, w.next_review
FROM wrong_question w
WHERE w.master_state <> 'mastered' AND w.next_review <= date('now','localtime');

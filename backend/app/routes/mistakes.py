import unicodedata, math, re
from difflib import SequenceMatcher
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from app.services.ai import structured_chat
from app.services.common import fail, identifier, owned
from app.services.database import connect_database, get_student_id

router = APIRouter(tags=["错题本"])


class MistakeCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_text: str = Field(min_length=1, max_length=2000)
    source_msg_id: str | None = None
    question_image: str | None = None
    stu_answer: str | None = None
    right_answer: str | None = None
    kp_ids: list[int] = Field(default_factory=list, max_length=5)
    err_reason: str | None = Field(None, pattern="^(概念不清|计算失误|审题错误|其他)$")
    difficulty: int = Field(default=2, ge=1, le=3)
    on_duplicate: str = Field(default="reject", pattern="^(reject|merge|create)$")


class MistakePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_text: str | None = Field(default=None, min_length=1, max_length=2000)
    stu_answer: str | None = None
    right_answer: str | None = None
    question_image: str | None = None
    err_reason: str | None = Field(None, pattern="^(概念不清|计算失误|审题错误|其他)$")
    difficulty: int | None = Field(default=None, ge=1, le=3)
    kp_ids: list[int] | None = Field(default=None, max_length=5)


class Attempt(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    stu_answer: str = Field(min_length=1, max_length=2000)
    duration: int | None = Field(default=None, ge=0, le=7200)


class Correction(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    is_correct: bool
    remark: str = Field(min_length=1, max_length=200)


def normalized(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFKC", text).casefold()
        if not c.isspace() and c not in "。，、！？；：,!?;"
    )


def evaluate(wrong, answer):
    target = wrong["right_answer"] or ""

    def clean(text):
        return "".join(unicodedata.normalize("NFKC", text).casefold().split()).strip(
            "。。，,;；"
        )

    a, b = clean(answer), clean(target)
    truth = {"对": 1, "正确": 1, "√": 1, "t": 1, "错": 0, "错误": 0, "×": 0, "f": 0}
    if b in truth:
        return truth.get(a) == truth[b], "按判断题真值比对。"
    if re.fullmatch("[a-h]", b):
        return a.strip("().") == b, "按单选题选项比对。"
    short = len(target) <= 80 and not re.search("步骤|解:|解：|第.步", target)
    if b and a == b:
        return True, "与标准答案一致。"
    if short:
        try:
            x, y = float(a), float(b)
            if math.isfinite(x) and math.isfinite(y):
                return math.isclose(x, y, rel_tol=1e-6), "按数值相对误差判定。"
        except ValueError:
            pass
    try:
        raw = structured_chat(
            "按关键步骤和最终答案判分，只返回 JSON，含 is_correct 布尔值、explanation 解析、matched_steps 和 missing_steps。",
            dict(
                question=wrong["question_text"],
                right_answer=target,
                student_answer=answer,
            ),
            timeout=60,
        )
        if (
            type(raw["is_correct"]) is not bool
            or not isinstance(raw["explanation"], str)
            or not raw["explanation"].strip()
        ):
            raise ValueError()
        return raw["is_correct"], raw["explanation"]
    except (HTTPException, ValueError, TypeError, KeyError):
        if not b:
            fail("E_MODEL_ERROR", "无法判分，请补充标准答案", 502)
        if short:
            return SequenceMatcher(
                None, a, b
            ).ratio() >= 0.8, "采用文本相似度估判，请核对。"
        return "答案:" in b and a.split("答案:")[-1] == b.split("答案:")[
            -1
        ], "仅核对最终答案，请人工复核步骤。"


def obj(db, wrong_id, attempts=False):
    row = owned(db, "wrong_question", "wrong_id", wrong_id)
    row["kp_ids"] = [
        r[0]
        for r in db.execute(
            "SELECT kp_id FROM wrong_question_kp WHERE wrong_id=? ORDER BY rowid",
            (wrong_id,),
        )
    ]
    if attempts:
        row["attempts"] = [
            dict(r, is_correct=bool(r["is_correct"]))
            for r in db.execute(
                "SELECT answer_id,stu_answer,is_correct,duration,answered_at,(SELECT remark FROM grading_correction g WHERE g.answer_id=a.answer_id ORDER BY id DESC LIMIT 1) remark FROM effective_answers a WHERE wrong_id=? ORDER BY answered_at DESC,answer_id DESC",
                (wrong_id,),
            )
        ]
    return row


class Point(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    subject: str = Field(min_length=1, max_length=10)
    kp_name: str = Field(min_length=1, max_length=60)


@router.get("/knowledge-points")
def points(
    subject: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    with connect_database() as db:
        rows = db.execute(
            "SELECT * FROM knowledge_point WHERE ? IS NULL OR subject=? ORDER BY subject,kp_name",
            (subject, subject),
        ).fetchall()
        return dict(
            items=[dict(r) for r in rows[(page - 1) * page_size : page * page_size]],
            total=len(rows),
            page=page,
            page_size=page_size,
        )


@router.post("/knowledge-points", status_code=201)
def add_point(body: Point):
    with connect_database() as db:
        key = db.execute(
            "INSERT INTO knowledge_point(subject,kp_name) VALUES(?,?)",
            (body.subject, body.kp_name),
        ).lastrowid
        return dict(kp_id=key, **body.model_dump())


@router.get("/mistakes")
def listing(
    subject: str | None = None,
    kp_id: int | None = None,
    difficulty: int | None = Query(None, ge=1, le=3),
    master_state: str | None = Query(None, pattern="^(unmastered|vague|mastered)$"),
    due: str | None = Query(None, pattern="^today$"),
    keyword: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    cond = ["w.stu_id=?"]
    args = [get_student_id()]
    for col, val in [("w.difficulty", difficulty), ("w.master_state", master_state)]:
        if val is not None:
            cond.append(col + "=?")
            args.append(val)
    if kp_id is not None:
        cond.append(
            "EXISTS(SELECT 1 FROM wrong_question_kp x WHERE x.wrong_id=w.wrong_id AND x.kp_id=?)"
        )
        args.append(kp_id)
    if subject:
        cond.append(
            "EXISTS(SELECT 1 FROM wrong_question_kp x JOIN knowledge_point k USING(kp_id) WHERE x.wrong_id=w.wrong_id AND x.rowid=(SELECT min(y.rowid) FROM wrong_question_kp y WHERE y.wrong_id=w.wrong_id) AND k.subject=?)"
        )
        args.append(subject)
    if due:
        cond.append(
            "w.master_state!='mastered' AND w.next_review<=date('now','localtime')"
        )
    if keyword:
        cond.append("w.question_text LIKE ? ESCAPE '\\'")
        args.append(
            "%"
            + keyword.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            + "%"
        )
    where = " AND ".join(cond)
    with connect_database() as db:
        total = db.execute(
            f"SELECT count(*) FROM wrong_question w WHERE {where}", args
        ).fetchone()[0]
        rows = db.execute(
            f"SELECT w.* FROM wrong_question w WHERE {where} ORDER BY "
            + (
                "w.next_review,w.master_state,w.difficulty,w.created_at"
                if due
                else "w.created_at DESC"
            )
            + " LIMIT ? OFFSET ?",
            (*args, page_size, (page - 1) * page_size),
        ).fetchall()
        items = []
        for r in rows:
            item = dict(r)
            item["kp_ids"] = [
                x[0]
                for x in db.execute(
                    "SELECT kp_id FROM wrong_question_kp WHERE wrong_id=? ORDER BY rowid",
                    (r["wrong_id"],),
                )
            ]
            items.append(item)
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("/mistakes", status_code=201)
def create(body: MistakeCreate):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        if not body.question_text.strip():
            fail("E_VALIDATION", "题干不能为空", 422)
        if body.question_image is not None:
            row = db.execute(
                "SELECT 1 FROM stored_file WHERE file_id=? AND stu_id=? AND category='image'",
                (body.question_image, get_student_id()),
            ).fetchone()
            if not row:
                fail("E_NOT_FOUND", "题目图片不存在", 404)
        if body.source_msg_id:
            row = db.execute(
                "SELECT 1 FROM chat_message m JOIN chat_session s USING(session_id) WHERE m.msg_id=? AND s.stu_id=?",
                (body.source_msg_id, get_student_id()),
            ).fetchone()
            if not row:
                fail("E_NOT_FOUND", "来源消息不存在", 404)
        for kp in body.kp_ids:
            if not db.execute(
                "SELECT 1 FROM knowledge_point WHERE kp_id=?", (kp,)
            ).fetchone():
                fail("E_NOT_FOUND", "知识点不存在", 404)
        body.kp_ids = list(dict.fromkeys(body.kp_ids))
        key = normalized(body.question_text)
        dup = next(
            (
                r
                for r in db.execute(
                    "SELECT w.wrong_id,w.question_text,x.kp_id FROM wrong_question w JOIN wrong_question_kp x USING(wrong_id) WHERE w.stu_id=?",
                    (get_student_id(),),
                )
                if r[2] in body.kp_ids and normalized(r[1]) == key
            ),
            None,
        )
        if dup and body.on_duplicate == "reject":
            fail("E_CONFLICT", "相同题目已收录")
        if dup and body.on_duplicate == "merge":
            wid = dup[0]
            existing = db.execute(
                "SELECT kp_id FROM wrong_question_kp WHERE wrong_id=? ORDER BY rowid",
                (wid,),
            ).fetchall()
            merged = list(dict.fromkeys([r[0] for r in existing] + body.kp_ids))
            if len(merged) > 5:
                fail("E_VALIDATION", "知识点最多选择5个", 422)
            for kp in body.kp_ids:
                db.execute(
                    "INSERT OR IGNORE INTO wrong_question_kp VALUES (?,?)", (wid, kp)
                )
            db.execute(
                """UPDATE wrong_question SET
                right_answer=COALESCE(right_answer,?),stu_answer=COALESCE(stu_answer,?),
                err_reason=COALESCE(err_reason,?),updated_at=datetime('now','localtime')
                WHERE wrong_id=?""",
                (body.right_answer, body.stu_answer, body.err_reason, wid),
            )
            return obj(db, wid, True)
        wid = identifier("wrg_")
        db.execute(
            "INSERT INTO wrong_question(wrong_id,stu_id,source_msg_id,question_text,question_image,stu_answer,right_answer,err_reason,difficulty,next_review) VALUES(?,?,?,?,?,?,?,?,?,?)",
            (
                wid,
                get_student_id(),
                body.source_msg_id,
                body.question_text,
                body.question_image,
                body.stu_answer,
                body.right_answer,
                body.err_reason,
                body.difficulty,
                str(date.today() + timedelta(days=1)),
            ),
        )
        for kp in body.kp_ids:
            db.execute("INSERT INTO wrong_question_kp VALUES (?,?)", (wid, kp))
        return obj(db, wid, True)


@router.get("/mistakes/statistics")
def statistics():
    with connect_database() as db:
        row = db.execute(
            "SELECT count(*) total,SUM(master_state='mastered') mastered,SUM(next_review<=date('now','localtime') AND master_state!='mastered') due FROM wrong_question WHERE stu_id=?",
            (get_student_id(),),
        ).fetchone()
        accuracy = db.execute(
            "SELECT COALESCE(AVG(best),0) FROM (SELECT wrong_id,MAX(is_correct) best FROM effective_answers JOIN wrong_question USING(wrong_id) WHERE stu_id=? GROUP BY wrong_id,date(answered_at))",
            (get_student_id(),),
        ).fetchone()[0]
        top = [
            dict(r)
            for r in db.execute(
                "SELECT k.kp_id,k.kp_name,count(DISTINCT w.wrong_id) wrong_count FROM wrong_question_kp x JOIN knowledge_point k USING(kp_id) JOIN wrong_question w USING(wrong_id) WHERE w.stu_id=? GROUP BY k.kp_id ORDER BY wrong_count DESC,k.kp_name LIMIT 5",
                (get_student_id(),),
            )
        ]
    return {
        "total": row[0],
        "mastered": row[1] or 0,
        "due_today": row[2] or 0,
        "accuracy": accuracy,
        "top_points": top,
    }


@router.get("/mistakes/{wrong_id}")
def detail(wrong_id: str):
    with connect_database() as db:
        return obj(db, wrong_id, True)


@router.patch("/mistakes/{wrong_id}")
def edit(wrong_id: str, body: MistakePatch):
    data = body.model_dump(exclude_unset=True)
    kps = data.pop("kp_ids", None)
    if any(data.get(k, True) is None for k in ("difficulty", "question_text")) or (
        "kp_ids" in body.model_fields_set and kps is None
    ):
        fail("E_VALIDATION", "不可清空的字段不能为 null", 422)
    with connect_database() as db:
        owned(db, "wrong_question", "wrong_id", wrong_id)
        if data.get("question_image") is not None:
            from app.routes.media import image

            image(db, data["question_image"])
        if not data.get("question_text", "ok").strip():
            fail("E_VALIDATION", "题干不能为空", 422)
        if data:
            db.execute(
                "UPDATE wrong_question SET "
                + ",".join(f"{k}=?" for k in data)
                + ",updated_at=datetime('now','localtime') WHERE wrong_id=?",
                (*data.values(), wrong_id),
            )
        if kps is not None:
            kps = list(dict.fromkeys(kps))
            for kp in kps:
                if not db.execute(
                    "SELECT 1 FROM knowledge_point WHERE kp_id=?", (kp,)
                ).fetchone():
                    fail("E_NOT_FOUND", "知识点不存在", 404)
            db.execute("DELETE FROM wrong_question_kp WHERE wrong_id=?", (wrong_id,))
            for kp in kps:
                db.execute("INSERT INTO wrong_question_kp VALUES (?,?)", (wrong_id, kp))
        return obj(db, wrong_id, True)


@router.delete("/mistakes/{wrong_id}", status_code=204)
def remove(wrong_id: str):
    with connect_database() as db:
        owned(db, "wrong_question", "wrong_id", wrong_id)
        db.execute("DELETE FROM wrong_question WHERE wrong_id=?", (wrong_id,))
    return Response(status_code=204)


@router.post("/mistakes/{wrong_id}/attempts")
def attempt(wrong_id: str, body: Attempt):
    with connect_database() as db:
        wrong = owned(db, "wrong_question", "wrong_id", wrong_id)
    correct, explanation = evaluate(wrong, body.stu_answer)
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        owned(db, "wrong_question", "wrong_id", wrong_id)
        aid = db.execute(
            "INSERT INTO answer_record(wrong_id,stu_answer,is_correct,duration) VALUES(?,?,?,?)",
            (wrong_id, body.stu_answer, int(correct), body.duration),
        ).lastrowid
        if owned(db, "learning_profile", "stu_id", get_student_id())["portrait_switch"]:
            event = db.execute(
                "INSERT INTO learning_behavior(stu_id,behavior_type,duration) VALUES(?,'answer',?)",
                (get_student_id(), body.duration or 0),
            ).lastrowid
            db.execute("INSERT INTO profile_answer VALUES(?,?)", (aid, event))
        return grade(db, wrong_id, wrong, explanation)


def grade(db, wid, wrong, explanation):
    days = [1, 2, 4, 7, 15, 30]
    daily = db.execute(
        "SELECT date(answered_at) day,MAX(is_correct) best FROM effective_answers WHERE wrong_id=? GROUP BY date(answered_at) ORDER BY day DESC",
        (wid,),
    ).fetchall()
    review_count = len(daily)
    streak = 0
    for row in daily:
        if not row["best"]:
            break
        streak += 1
    latest = db.execute(
        "SELECT answer_id,is_correct FROM effective_answers WHERE wrong_id=? ORDER BY answer_id DESC LIMIT 1",
        (wid,),
    ).fetchone()
    state = "mastered" if streak >= 3 else "vague" if streak else "unmastered"
    interval = days[min(max(review_count - 1, 0), len(days) - 1)] if streak else 1
    review = date.fromisoformat(daily[0]["day"]) + timedelta(days=interval)
    db.execute(
        "UPDATE wrong_question SET master_state=?,review_count=?,next_review=?,updated_at=datetime('now','localtime') WHERE wrong_id=?",
        (state, review_count, str(review), wid),
    )
    if owned(db, "learning_profile", "stu_id", get_student_id())["portrait_switch"]:
        from app.routes.profile import metrics

        metrics(db, "all")
    return dict(
        master_state=state,
        is_correct=bool(latest[1]),
        answer_id=latest[0],
        review_count=review_count,
        explanation=explanation,
        right_answer=wrong["right_answer"],
        next_review=review,
    )


@router.patch("/mistakes/{wrong_id}/attempts/latest")
def correct_latest(wrong_id: str, body: Correction):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        owned(db, "wrong_question", "wrong_id", wrong_id)
        row = db.execute(
            "SELECT answer_id FROM effective_answers WHERE wrong_id=? ORDER BY answer_id DESC LIMIT 1",
            (wrong_id,),
        ).fetchone()
        if not row:
            fail("E_NOT_FOUND", "作答记录不存在", 404)
        db.execute(
            "INSERT INTO grading_correction(answer_id,is_correct,remark) VALUES(?,?,?)",
            (row[0], int(body.is_correct), body.remark),
        )
        return dict(
            grade(
                db,
                wrong_id,
                owned(db, "wrong_question", "wrong_id", wrong_id),
                body.remark,
            ),
            answer_id=row[0],
            remark=body.remark,
        )

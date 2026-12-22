from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.services.common import fail, identifier, now, owned, update_fields
from app.services.database import connect_database, get_student_id

router = APIRouter(tags=["学习计划"])


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class GoalCreate(Input):
    subject: str | None = Field(default=None, max_length=10)
    goal_desc: str = Field(min_length=1, max_length=200)
    target_date: date | None = None
    priority: Literal[1, 2, 3] = 2


class GoalPatch(Input):
    subject: str | None = Field(default=None, max_length=10)
    goal_desc: str | None = Field(default=None, min_length=1, max_length=200)
    target_date: date | None = None
    priority: Literal[1, 2, 3] | None = None


class TaskCreate(Input):
    task_text: str = Field(min_length=1, max_length=200)
    due_date: date | None = None
    duration_min: int = Field(default=30, ge=15, le=60)
    phase_no: int = Field(default=1, ge=1)


class TaskPatch(Input):
    task_text: str | None = Field(default=None, min_length=1, max_length=200)
    due_date: date | None = None
    task_state: Literal["todo", "done", "skipped"] | None = None
    duration_min: int | None = Field(default=None, ge=15, le=60)
    duration: int | None = Field(default=None, ge=0, le=1440)


class PlanCreate(Input):
    plan_name: str = Field(min_length=1, max_length=60)
    subject: str | None = Field(default=None, max_length=10)
    start_date: date
    end_date: date
    goal_id: int | None = None
    tasks: list[TaskCreate] = Field(default_factory=list, max_length=1000)

    @model_validator(mode="after")
    def date_order(self):
        if self.end_date < self.start_date:
            raise ValueError("结束日期不能早于开始日期")
        return self


class PlanPatch(Input):
    plan_name: str | None = Field(default=None, min_length=1, max_length=60)
    start_date: date | None = None
    end_date: date | None = None


class PlanGenerate(Input):
    goal_id: int
    daily_minutes: int = Field(ge=15, le=240)
    # 省略表示参考全部已索引文档；显式传空数组表示不结合资料
    document_ids: list[str] | None = Field(default=None, max_length=100)


# 参考资料摘要上限，避免已索引文档过多时提示过长
MAX_DOC_SECTIONS = 40


def json_fields(body):
    return body.model_dump(mode="json", exclude_unset=True)


def validate_task_dates(plan, due_date):
    if due_date and not plan["start_date"] <= str(due_date) <= plan["end_date"]:
        fail("E_PLAN_INVALID", "任务日期必须位于计划日期范围内")


def recalculate_progress(db, plan_id):
    progress = db.execute(
        "SELECT progress FROM v_plan_progress WHERE plan_id=?", (plan_id,)
    ).fetchone()[0]
    db.execute("UPDATE study_plan SET progress=? WHERE plan_id=?", (progress, plan_id))
    return progress


def task_owner(db, task_id):
    row = db.execute(
        "SELECT t.*, ph.plan_id FROM study_task t JOIN plan_phase ph ON ph.phase_id=t.phase_id JOIN study_plan p ON p.plan_id=ph.plan_id WHERE t.task_id=? AND p.stu_id=?",
        (task_id, get_student_id()),
    ).fetchone()
    if row is None:
        fail("E_NOT_FOUND", "任务不存在", 404)
    return dict(row)


def plan_detail(db, plan_id):
    plan = owned(db, "study_plan", "plan_id", plan_id)
    plan.pop("stu_id")
    plan["based_on_documents"] = bool(plan["based_on_documents"])
    phases = [
        dict(r)
        for r in db.execute(
            "SELECT * FROM plan_phase WHERE plan_id=? ORDER BY phase_no", (plan_id,)
        )
    ]
    today_tasks = []
    for phase in phases:
        phase["tasks"] = [
            dict(r)
            for r in db.execute(
                "SELECT * FROM study_task WHERE phase_id=? ORDER BY due_date,task_id",
                (phase["phase_id"],),
            )
        ]
        for task in phase["tasks"]:
            record = db.execute(
                "SELECT checkin_date,duration,remark FROM checkin_record WHERE task_id=? ORDER BY checkin_date DESC LIMIT 1",
                (task["task_id"],),
            ).fetchone()
            task["out_of_range"] = bool(
                task["due_date"]
                and not plan["start_date"] <= task["due_date"] <= plan["end_date"]
            )
            task["checkin"] = dict(record) if record else None
        today_tasks.extend(
            t
            for t in phase["tasks"]
            if t["task_state"] == "todo" and t["due_date"] == date.today().isoformat()
        )
    tasks = [t for p in phases for t in p["tasks"]]
    overdue = sum(
        t["task_state"] == "todo" and (t["due_date"] or "9999") < str(date.today())
        for t in tasks
    )
    start, end = map(date.fromisoformat, [plan["start_date"], plan["end_date"]])
    behind = (
        plan["progress"]
        < min(100, 100 * (date.today() - start).days / ((end - start).days + 1)) - 15
    )
    plan["next_step"] = (
        f"先完成{overdue}个逾期任务"
        if overdue
        else f"今天还剩{len(today_tasks)}个任务"
        if today_tasks
        else "建议调整每日任务量"
        if behind
        else "按计划继续"
    )
    plan.update(phases=phases, today_tasks=today_tasks)
    return plan


def insert_task(db, phase_id, body):
    task_id = identifier("tsk_")
    db.execute(
        "INSERT INTO study_task (task_id,phase_id,task_text,due_date,duration_min) VALUES (?,?,?,?,?)",
        (
            task_id,
            phase_id,
            body.task_text,
            str(body.due_date) if body.due_date else None,
            body.duration_min,
        ),
    )
    return dict(
        db.execute("SELECT * FROM study_task WHERE task_id=?", (task_id,)).fetchone()
    )


@router.get("/goals")
def goals():
    with connect_database() as db:
        return [
            dict(r)
            for r in db.execute(
                "SELECT g.goal_id,g.subject,g.goal_desc,g.target_date,g.priority,g.created_at,count(distinct p.plan_id) plan_count,count(t.task_id) task_count,coalesce(sum(t.task_state='done'),0) done_count,cast(coalesce(round(100.0*avg(t.task_state='done')),0) as integer) progress FROM study_goal g LEFT JOIN study_plan p USING(goal_id) LEFT JOIN plan_phase ph USING(plan_id) LEFT JOIN study_task t USING(phase_id) WHERE g.stu_id=? GROUP BY g.goal_id ORDER BY g.goal_id DESC",
                (get_student_id(),),
            )
        ]


@router.post("/goals", status_code=201)
def create_goal(body: GoalCreate):
    with connect_database() as db:
        result = db.execute(
            "INSERT INTO study_goal (stu_id,subject,goal_desc,target_date,priority) VALUES (?,?,?,?,?)",
            (
                get_student_id(),
                body.subject,
                body.goal_desc,
                str(body.target_date) if body.target_date else None,
                body.priority,
            ),
        )
        return owned(db, "study_goal", "goal_id", result.lastrowid)


@router.patch("/goals/{goal_id}")
def patch_goal(goal_id: int, body: GoalPatch):
    values = json_fields(body)
    if any(values.get(k, True) is None for k in ("goal_desc", "priority")):
        fail("E_VALIDATION", "目标描述和优先级不能为空", 422)
    with connect_database() as db:
        owned(db, "study_goal", "goal_id", goal_id)
        update_fields(db, "study_goal", "goal_id", goal_id, values)
        return owned(db, "study_goal", "goal_id", goal_id)


@router.get("/plans")
def plans(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
    with connect_database() as db:
        count = db.execute(
            "SELECT count(*) FROM study_plan WHERE stu_id=?", (get_student_id(),)
        ).fetchone()[0]
        rows = db.execute(
            "SELECT plan_id FROM study_plan WHERE stu_id=? ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?",
            (get_student_id(), page_size, (page - 1) * page_size),
        ).fetchall()
        return {
            "items": [plan_detail(db, r[0]) for r in rows],
            "total": count,
            "page": page,
            "page_size": page_size,
        }


@router.post("/plans", status_code=201)
def create_plan(body: PlanCreate):
    with connect_database() as db:
        if body.goal_id is not None:
            owned(db, "study_goal", "goal_id", body.goal_id)
            goal_id = body.goal_id
        else:
            goal_id = db.execute(
                "INSERT INTO study_goal (stu_id,subject,goal_desc,target_date,priority) VALUES (?,?,?,?,2)",
                (get_student_id(), body.subject, body.plan_name, str(body.end_date)),
            ).lastrowid
        plan_id = identifier("pln_")
        db.execute(
            "INSERT INTO study_plan (plan_id,goal_id,stu_id,plan_name,create_mode,start_date,end_date) VALUES (?,?,?,?,'manual',?,?)",
            (
                plan_id,
                goal_id,
                get_student_id(),
                body.plan_name,
                str(body.start_date),
                str(body.end_date),
            ),
        )
        phase_id = db.execute(
            "INSERT INTO plan_phase (plan_id,phase_no,phase_name,start_date,end_date) VALUES (?,1,'默认阶段',?,?)",
            (plan_id, str(body.start_date), str(body.end_date)),
        ).lastrowid
        for task in body.tasks:
            if task.phase_no != 1:
                fail("E_VALIDATION", "手工计划只有一个阶段", 422)
            validate_task_dates(
                {"start_date": str(body.start_date), "end_date": str(body.end_date)},
                task.due_date,
            )
            insert_task(db, phase_id, task)
        return plan_detail(db, plan_id)


@router.post("/plans/generate", status_code=201)
def generate_plan(body: PlanGenerate):
    # The rule generator is also used when model output cannot be validated.
    from app.services.ai import structured_chat

    with connect_database() as db:
        goal = owned(db, "study_goal", "goal_id", body.goal_id)
        from app.routes.profile import adaptation, metrics

        profile = adaptation(db)
        weak = []
        if profile["enabled"]:
            points, _ = metrics(db, "all")
            weak = [
                p["kp_name"] for p in points if p["answer_count"] and p["mastery"] < 0.6
            ][:5]
        sections = []
        if body.document_ids is None:
            doc_ids = [
                r[0]
                for r in db.execute(
                    "SELECT doc_id FROM document WHERE stu_id=? AND doc_state='indexed' ORDER BY uploaded_at DESC",
                    (get_student_id(),),
                )
            ]
        else:
            doc_ids = list(dict.fromkeys(body.document_ids))
            for doc_id in doc_ids:
                owned(db, "document", "doc_id", doc_id)
        for doc_id in doc_ids:
            if len(sections) >= MAX_DOC_SECTIONS:
                break
            sections.extend(
                r[0]
                for r in db.execute(
                    "SELECT substr(chunk_text,1,120) FROM doc_chunk WHERE doc_id=? ORDER BY chunk_no LIMIT 5",
                    (doc_id,),
                )
            )
    start = date.today()
    end = (
        date.fromisoformat(goal["target_date"])
        if goal["target_date"]
        else start + timedelta(days=6)
    )
    if end < start or (end - start).days > 365:
        fail("E_PLAN_INVALID", "目标日期应在今天至一年内")
    days = (end - start).days + 1
    names = ["冲刺"] if days < 3 else ["基础", "强化", "冲刺"]
    weights = [100] if days < 3 else [40, 35, 25] if days >= 9 else [30, 40, 30]
    lengths = [days * w // 100 for w in weights]
    for i in sorted(range(len(names)), key=lambda i: -(days * weights[i] % 100))[
        : days - sum(lengths)
    ]:
        lengths[i] += 1
    schedule = []
    first = start
    for name, length in zip(names, lengths):
        last = first + timedelta(days=length - 1)
        schedule.append(
            dict(phase_name=name, start_date=str(first), end_date=str(last))
        )
        first = last + timedelta(days=1)

    def validate(raw):
        phases = raw["phases"]
        tasks = []
        totals = {}
        for expected, phase in zip(schedule, phases, strict=True):
            if any(phase[k] != v for k, v in expected.items()):
                raise ValueError()
            for item in phase["tasks"]:
                task = TaskCreate.model_validate(item)
                d = task.due_date
                if (
                    not d
                    or not expected["start_date"] <= str(d) <= expected["end_date"]
                ):
                    raise ValueError()
                totals[d] = totals.get(d, 0) + task.duration_min
                tasks.append(task)
        if len(totals) != days or max(totals.values()) > body.daily_minutes:
            raise ValueError()
        return tasks

    fallback = False
    try:
        tasks = structured_chat(
            "按给定阶段生成JSON对象 phases，每个阶段保留原字段并增加tasks数组，每项task_text不超过200字、due_date在阶段内、duration_min为15至60。覆盖每天，每日不超过daily_minutes。优先薄弱点和材料。",
            dict(
                goal=goal["goal_desc"],
                phases=schedule,
                daily_minutes=body.daily_minutes,
                materials=sections,
                weak_points=weak,
                adaptation=profile,
            ),
            timeout=90,
            validate=validate,
        )
    except (ValueError, KeyError, TypeError, HTTPException) as error:
        fallback = True
        tasks = []
        topics = weak + [t[:36] for t in sections] or [goal["goal_desc"]]
        count = (body.daily_minutes + 59) // 60
        per, extra = divmod(body.daily_minutes, count)
        for day in range(days):
            d = start + timedelta(days=day)
            phase = next(p["phase_name"] for p in schedule if str(d) <= p["end_date"])
            action = {
                "基础": "复习概念和例题",
                "强化": "完成专项练习",
                "冲刺": "限时自测并整理错题",
            }[phase]
            for i in range(count):
                topic = topics[(day * count + i) % len(topics)]
                tasks.append(
                    TaskCreate(
                        task_text=f"{action}（第{i + 1}组）：{topic}"[:200],
                        due_date=d,
                        duration_min=per + int(i < extra),
                    )
                )
        import logging

        logging.getLogger(__name__).info(
            "Plan generated using rules (%s)", type(error).__name__
        )
    with connect_database() as db:
        owned(db, "study_goal", "goal_id", body.goal_id)
        plan_id = identifier("pln_")
        db.execute(
            "INSERT INTO study_plan (plan_id,goal_id,stu_id,plan_name,create_mode,based_on_documents,start_date,end_date) VALUES (?,?,?,?,'ai',?,?,?)",
            (
                plan_id,
                body.goal_id,
                get_student_id(),
                goal["goal_desc"][:60],
                int(bool(sections)),
                str(start),
                str(end),
            ),
        )
        phases = []
        for index, part in enumerate(schedule):
            name = part["phase_name"]
            first = date.fromisoformat(part["start_date"])
            last = date.fromisoformat(part["end_date"])
            phase_id = db.execute(
                "INSERT INTO plan_phase (plan_id,phase_no,phase_name,start_date,end_date) VALUES (?,?,?,?,?)",
                (plan_id, index + 1, name, str(first), str(last)),
            ).lastrowid
            phases.append((first, last, phase_id))
        for task in tasks:
            phase_id = next(p[2] for p in phases if p[0] <= task.due_date <= p[1])
            insert_task(db, phase_id, task)
        return dict(plan_detail(db, plan_id), fallback=fallback)


@router.get("/plans/{plan_id}")
def get_plan(plan_id: str):
    with connect_database() as db:
        return plan_detail(db, plan_id)


@router.patch("/plans/{plan_id}")
def patch_plan(plan_id: str, body: PlanPatch):
    values = json_fields(body)
    if any(v is None for v in values.values()):
        fail("E_PLAN_INVALID", "计划字段不能为空")
    with connect_database() as db:
        plan = owned(db, "study_plan", "plan_id", plan_id)
        plan.update(values)
        if plan["end_date"] < plan["start_date"]:
            fail("E_PLAN_INVALID", "日期顺序错误")
        if plan["create_mode"] == "manual":
            db.execute(
                "UPDATE plan_phase SET start_date=?,end_date=? WHERE plan_id=?",
                (plan["start_date"], plan["end_date"], plan_id),
            )
        update_fields(db, "study_plan", "plan_id", plan_id, values)
        return plan_detail(db, plan_id)


@router.delete("/plans/{plan_id}", status_code=204)
def delete_plan(plan_id: str):
    with connect_database() as db:
        owned(db, "study_plan", "plan_id", plan_id)
        db.execute("DELETE FROM study_plan WHERE plan_id=?", (plan_id,))
    return Response(status_code=204)


@router.post("/plans/{plan_id}/tasks", status_code=201)
def add_task(plan_id: str, body: TaskCreate):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        plan = owned(db, "study_plan", "plan_id", plan_id)
        validate_task_dates(plan, body.due_date)
        phase = db.execute(
            "SELECT phase_id FROM plan_phase WHERE plan_id=? AND phase_no=?",
            (plan_id, body.phase_no),
        ).fetchone()
        if phase is None:
            fail("E_VALIDATION", "阶段不存在", 422)
        task = insert_task(db, phase[0], body)
        task["progress"] = recalculate_progress(db, plan_id)
        return task


@router.patch("/tasks/{task_id}")
def patch_task(task_id: str, body: TaskPatch):
    values = json_fields(body)
    if any(
        values.get(k, True) is None
        for k in ("task_text", "task_state", "duration_min", "duration")
    ):
        fail("E_VALIDATION", "任务字段不能为空", 422)
    duration = values.pop("duration", None)
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        task = task_owner(db, task_id)
        plan = owned(db, "study_plan", "plan_id", task["plan_id"])
        validate_task_dates(plan, values.get("due_date"))
        state = values.get("task_state", task["task_state"])
        if state == "done" and ("task_state" in values or duration is not None):
            spent = (
                duration
                if duration is not None
                else values.get("duration_min", task["duration_min"])
            )
            if task["task_state"] != "done":
                db.execute("DELETE FROM checkin_record WHERE task_id=?", (task_id,))
            db.execute(
                "INSERT INTO checkin_record (task_id,checkin_date,duration) VALUES (?,?,?) ON CONFLICT(task_id,checkin_date) DO UPDATE SET duration=excluded.duration",
                (task_id, str(date.today()), spent),
            )
            values["finished_at"] = now()
        elif state != "done":
            db.execute("DELETE FROM checkin_record WHERE task_id=?", (task_id,))
            values["finished_at"] = None
        update_fields(db, "study_task", "task_id", task_id, values)
        progress = recalculate_progress(db, task["plan_id"])
        return {**task_owner(db, task_id), "progress": progress}


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: str):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        task = task_owner(db, task_id)
        db.execute("DELETE FROM study_task WHERE task_id=?", (task_id,))
        recalculate_progress(db, task["plan_id"])
    return Response(status_code=204)

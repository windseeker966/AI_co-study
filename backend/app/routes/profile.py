from datetime import datetime

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel

from app.services.database import connect_database, get_student_id

router = APIRouter(prefix="/profile", tags=["学习画像"])
# 掌握度低于该值的已作答知识点才列为薄弱知识点
WEAK_THRESHOLD = 0.6


class ProfileSwitchRequest(BaseModel):
    enabled: bool


from datetime import date, timedelta

from app.services.common import fail, now, owned, set_setting, setting


def adaptation(db):
    enabled = bool(
        owned(db, "learning_profile", "stu_id", get_student_id())["portrait_switch"]
        and setting(db, "profile_adaptation", True)
    )
    if not enabled:
        return dict(
            enabled=False,
            explanation_depth="标准",
            recommended_difficulty=2,
            plan_load_minutes=60,
        )
    points, stats = metrics(db, "all", persist=False)
    mastery = (
        stats["overall_mastery"] if any(p["answer_count"] for p in points) else 0.5
    )
    weak = min((p["mastery"] for p in points if p["answer_count"]), default=None)
    depth = "详细" if mastery < 0.4 else "标准" if mastery <= 0.7 else "精简"
    difficulty = 1 if mastery < 0.4 else 2 if mastery <= 0.7 else 3
    if weak is not None and weak < 0.3:
        difficulty = min(difficulty, 2)
    since = (date.today() - timedelta(days=13)).isoformat()
    answer_seconds = db.execute(
        "SELECT coalesce(sum(a.duration),0) FROM effective_answers a JOIN profile_answer pa USING(answer_id) JOIN learning_behavior b USING(behavior_id) WHERE b.stu_id=? AND date(a.answered_at)>=?",
        (get_student_id(), since),
    ).fetchone()[0]
    checkin_minutes = db.execute(
        "SELECT coalesce(sum(c.duration),0) FROM checkin_record c JOIN study_task t USING(task_id) JOIN plan_phase ph USING(phase_id) JOIN study_plan p USING(plan_id) WHERE p.stu_id=? AND c.checkin_date>=?",
        (get_student_id(), since),
    ).fetchone()[0]
    average = (answer_seconds / 60 + checkin_minutes) / 14
    load = max(15, min(240, round((average * 1.1) / 5) * 5)) if average else 60
    return dict(
        enabled=True,
        explanation_depth=depth,
        recommended_difficulty=difficulty,
        plan_load_minutes=load,
    )


@router.get("")
def get_profile():
    with connect_database() as db:
        profile = owned(db, "learning_profile", "stu_id", get_student_id())
        if not profile["portrait_switch"]:
            return dict(enabled=False, switch_time=None)
        return dict(
            enabled=True,
            switch_time=profile["switch_time"],
            summary=profile["summary"],
            adaptation=adaptation(db),
        )


@router.put("/switch")
def set_profile_switch(request: ProfileSwitchRequest) -> dict[str, object]:
    switch_time = datetime.now().astimezone().strftime("%Y-%m-%d %H:%M:%S")
    with connect_database() as connection:
        connection.execute(
            """UPDATE learning_profile
               SET portrait_switch = ?, switch_time = ?
               WHERE stu_id = ? AND portrait_switch != ?""",
            (int(request.enabled), switch_time, get_student_id(), int(request.enabled)),
        )
        row = connection.execute(
            "SELECT portrait_switch, switch_time FROM learning_profile WHERE stu_id = ?",
            (get_student_id(),),
        ).fetchone()

    if row is None:
        raise HTTPException(status_code=404, detail={"code": "E_PROFILE_NOT_FOUND"})
    return {"enabled": bool(row["portrait_switch"]), "switch_time": row["switch_time"]}


class AdaptationRequest(BaseModel):
    enabled: bool


@router.patch("/adaptation")
def set_adaptation(request: AdaptationRequest):
    with connect_database() as db:
        set_setting(db, "profile_adaptation", request.enabled)
        return adaptation(db)


def metrics(db, period, persist=True):
    sid = get_student_id()
    if not owned(db, "learning_profile", "stu_id", sid)["portrait_switch"]:
        fail("E_PROFILE_OFF", "请先开启学情画像")
    today = date.today()
    start = (
        date.min if period == "all" else today - timedelta(days=int(period[:-1]) - 1)
    )
    points = {
        r[0]: dict(
            r, answer_count=0, correct_count=0, mastery=0, mastery_state="pending"
        )
        for r in db.execute("SELECT * FROM knowledge_point")
    }
    daily = {}
    seconds = 0
    for row in db.execute(
        """SELECT a.* FROM effective_answers a JOIN profile_answer USING(answer_id) JOIN learning_behavior USING(behavior_id) WHERE stu_id=? AND answered_at>=?""",
        (sid, str(start)),
    ):
        key = (row["wrong_id"], row["answered_at"][:10])
        daily[key] = max(daily.get(key, 0), row["is_correct"])
        seconds += row["duration"] or 0
    tags = {}
    for wid, kp in db.execute("SELECT * FROM wrong_question_kp"):
        tags.setdefault(wid, []).append(kp)
    results = {}
    for (wid, day), score in daily.items():
        for kp in tags.get(wid, []):
            group = results.setdefault(kp, {})
            group[day] = max(group.get(day, 0), score)
    subjects = {}
    for kp, group in results.items():
        n = len(group)
        weights = {d: 0.5 ** ((today - date.fromisoformat(d)).days / 14) for d in group}
        value = (1 + sum(weights[d] * y for d, y in group.items())) / (
            2 + sum(weights.values())
        )
        points[kp].update(
            answer_count=n,
            correct_count=sum(group.values()),
            mastery=value,
            mastery_state="ok" if n >= 3 else "insufficient",
        )
        group_total = subjects.setdefault(points[kp]["subject"], [0, 0])
        group_total[0] += value * n
        group_total[1] += n
    ranking = sorted((v / n, k) for k, (v, n) in subjects.items() if n >= 3)
    total = sum(n for v, n in subjects.values())
    minutes = (
        db.execute(
            """SELECT coalesce(sum(duration),0) FROM checkin_record JOIN study_task USING(task_id) JOIN plan_phase USING(phase_id) JOIN study_plan USING(plan_id) WHERE stu_id=? AND checkin_date>=?""",
            (sid, str(start)),
        ).fetchone()[0]
        + seconds // 60
    )
    ordered = sorted(
        points.values(), key=lambda p: (p["mastery_state"] == "pending", p["mastery"])
    )
    if period == "all" and persist:
        db.execute("DELETE FROM knowledge_mastery WHERE stu_id=?", (sid,))
        for point in ordered:
            if point["answer_count"]:
                db.execute(
                    "INSERT INTO knowledge_mastery(stu_id,kp_id,mastery,answer_count,correct_count) VALUES(?,?,?,?,?)",
                    (
                        sid,
                        point["kp_id"],
                        point["mastery"],
                        point["answer_count"],
                        point["correct_count"],
                    ),
                )
        db.execute(
            "UPDATE learning_profile SET overall_mastery=?,strong_subject=?,weak_subject=?,study_time=?,accuracy=? WHERE stu_id=?",
            (
                sum(v for v, n in subjects.values()) / (total or 1),
                ranking[-1][1] if len(ranking) > 1 else None,
                ranking[0][1] if len(ranking) > 1 else None,
                minutes,
                sum(daily.values()) / (len(daily) or 1),
                sid,
            ),
        )
    return ordered, dict(
        overall_mastery=sum(v for v, n in subjects.values()) / (total or 1),
        strong_subject=ranking[-1][1] if len(ranking) > 1 else "",
        weak_subject=ranking[0][1] if len(ranking) > 1 else "",
        study_time=minutes,
        samples=len(daily),
        accuracy=sum(daily.values()) / (len(daily) or 1),
    )


@router.get("/mastery")
def mastery(
    subject: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        points, _ = metrics(db, "all")
    items = [p for p in points if not subject or p["subject"] == subject]
    return dict(
        items=items[(page - 1) * page_size : page * page_size],
        page=page,
        page_size=page_size,
        total=len(items),
    )


@router.get("/report")
def report(range: str = Query("7d", pattern="^(7d|30d|all)$")):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        points, stats = metrics(db, range)
        if range != "all":
            metrics(db, "all")
        weak = [
            p for p in points if p["answer_count"] and p["mastery"] < WEAK_THRESHOLD
        ][:5]
        summary = f"学习 {stats['study_time']} 分钟，正确率 {stats['accuracy']:.0%}"
        if not stats["samples"]:
            summary = "暂无足够作答"
        suggestions = []
        due = db.execute(
            "SELECT count(*) FROM wrong_question WHERE stu_id=? AND master_state!='mastered' AND next_review<=date('now','localtime')",
            (get_student_id(),),
        ).fetchone()[0]
        if due:
            suggestions.append(f"今日有 {due} 道错题到期，建议先完成重做。")
        if weak and weak[0]["mastery"] < 0.5:
            suggestions.append(
                f"优先复习{weak[0]['kp_name']}，先看概念与例题，再做 3 道同类题。"
            )
        if stats["samples"] and stats["accuracy"] < 0.6:
            suggestions.append(
                "近期正确率偏低，建议降低难度、放慢节奏，先保证步骤完整。"
            )
        progress, lag = db.execute(
            """SELECT avg(progress),avg(100.0*(julianday(date('now','localtime'))-julianday(start_date)+1)/(julianday(end_date)-julianday(start_date)+1)-progress)
        FROM study_plan WHERE stu_id=? AND date('now','localtime') BETWEEN start_date AND end_date""",
            (get_student_id(),),
        ).fetchone()
        today_count = db.execute(
            """SELECT count(*) FROM study_task JOIN plan_phase USING(phase_id) JOIN study_plan USING(plan_id)
        WHERE stu_id=? AND due_date=date('now','localtime') AND task_state='todo'""",
            (get_student_id(),),
        ).fetchone()[0]
        if lag is not None and lag > 15:
            suggestions.append("计划进度落后，建议把每日任务拆小或顺延截止日期。")
        if metrics(db, "7d")[1]["study_time"] < 210:
            suggestions.append("近阶段学习时长偏少，试着每天固定安排 30 分钟。")
        suggestions = suggestions[:2] or ["继续按计划练习。"]
        suggestion = " ".join(suggestions)
        db.execute(
            "UPDATE learning_profile SET summary=?,suggestion=? WHERE stu_id=?",
            (summary, suggestion, get_student_id()),
        )
        return dict(
            stats,
            weak_points=weak,
            summary=summary,
            suggestion=suggestion,
            plan_progress=progress or 0,
            today_task_count=today_count,
            generated_at=now().replace(" ", "T"),
        )


@router.delete("/data", status_code=204)
def clear_profile_data() -> Response:
    with connect_database() as connection:
        connection.execute(
            "DELETE FROM learning_behavior WHERE stu_id = ?", (get_student_id(),)
        )
        connection.execute(
            "DELETE FROM knowledge_mastery WHERE stu_id = ?", (get_student_id(),)
        )
        connection.execute(
            """UPDATE learning_profile SET overall_mastery = 0, strong_subject = NULL,
               weak_subject = NULL, habit = NULL, study_time = 0, accuracy = 0,
               summary = NULL, suggestion = NULL WHERE stu_id = ?""",
            (get_student_id(),),
        )
        # 清除画像即撤回采集授权：同时关闭开关，避免清除后在用户不知情时继续采集
        connection.execute(
            """UPDATE learning_profile SET portrait_switch = 0, switch_time = ?
               WHERE stu_id = ? AND portrait_switch != 0""",
            (now(), get_student_id()),
        )
    return Response(status_code=204)

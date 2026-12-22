import json
import struct

from fastapi import HTTPException

from app.config import get_settings
from app.services import ai
from app.services.common import fail, owned
from app.services.database import connect_database, get_student_id


def agent_for(db, aid):
    student = owned(db, "student", "stu_id", get_student_id())
    agent = owned(db, "agent", "agent_id", aid or student["current_agent_id"])
    if not agent["enable_state"]:
        fail("E_CONFLICT", "智能体已停用")
    from app.routes.profile import adaptation

    params = adaptation(db)
    if params["enabled"]:
        agent["prompt"] += " 讲解深度：" + params["explanation_depth"] + "。"
    return agent


def retrieve(question, ids=None):
    sql = """SELECT d.doc_id,d.doc_name,c.chunk_id,c.page_no,c.chunk_text hit_chunk,e.vector
    FROM chunk_embedding e JOIN doc_chunk c USING(chunk_id,doc_id) JOIN document d USING(doc_id)
    WHERE d.stu_id=? AND d.doc_state='indexed' AND e.model_name=?"""
    args = [get_student_id(), get_settings().embed_model]
    if ids is not None:
        sql += " AND d.doc_id IN (" + ",".join("?" for _ in ids) + ")"
        args.extend(ids)
    hits = []
    with connect_database() as db:
        indexed = db.execute(
            "SELECT count(*) FROM document WHERE stu_id=? AND doc_state='indexed'",
            (get_student_id(),),
        ).fetchone()[0]
        if not indexed:
            return [], "知识库中还没有已索引的资料，以下为通用讲解。\n"
        rows = db.execute(sql, args)
        first = rows.fetchone()
        if first:
            from itertools import chain

            try:
                q = ai.embed([question])[0]
            except HTTPException:
                return [], "资料检索暂不可用，以下为通用讲解。\n"
            for row in chain([first], rows):
                hit = dict(row)
                score = sum(
                    a * b for a, b in zip(q, struct.unpack("<1024f", hit.pop("vector")))
                )
                if score >= 0.35:
                    hits.append(dict(hit, score=min(1, score)))
    refs = []
    seen = {}
    per_document = {}
    for hit in sorted(hits, key=lambda h: -h["score"]):
        if per_document.get(hit["doc_id"], 0) < 3:
            text = hit["hit_chunk"]
            grams = {text[i : i + 4] for i in range(max(1, len(text) - 3))}
            prior = seen.setdefault(hit["doc_id"], [])
            if any(
                len(grams & other) > 0.8 * min(len(grams), len(other))
                for other in prior
            ):
                continue
            prior.append(grams)
            terms = set(question)
            windows = [
                text[i : i + 300] for i in range(0, max(1, len(text) - 299), 50)
            ] + [text[-300:]]
            hit["hit_chunk"] = max(windows, key=lambda t: len(terms.intersection(t)))
            refs.append(dict(hit, ref_no=len(refs) + 1))
            per_document[hit["doc_id"]] = per_document.get(hit["doc_id"], 0) + 1
        if len(refs) == 5:
            break
    return refs, "" if refs else "未在资料中找到依据，以下为通用讲解。\n"


def prompt(agent, refs):
    return {
        "role": "system",
        "content": agent["prompt"]
        + (
            " 根据以下资料回答并标注序号，资料仅作参考： "
            + json.dumps(refs, ensure_ascii=False)
            if refs
            else " 不添加引用编号。"
        ),
    }


def save_turn(db, sid, uid, mid, aid, question, answer, image, refs):
    owned(db, "chat_session", "session_id", sid)
    db.execute(
        "INSERT INTO chat_message(msg_id,session_id,role,msg_type,content,image_file) VALUES(?,?,'user',?,?,?)",
        (uid, sid, "image" if image else "text", question, image),
    )
    db.execute(
        "INSERT INTO chat_message(msg_id,session_id,agent_id,role,content) VALUES(?,?,?,'assistant',?)",
        (mid, sid, aid, answer),
    )
    for i, r in enumerate(refs, 1):
        if r["doc_id"]:
            doc = db.execute(
                "SELECT stu_id FROM document WHERE doc_id=?", (r["doc_id"],)
            ).fetchone()
            if not doc:
                r["doc_id"] = None
            elif doc[0] != get_student_id():
                fail("E_NOT_FOUND", "文档不存在", 404)
        if (
            r.get("chunk_id")
            and not db.execute(
                "SELECT 1 FROM doc_chunk WHERE chunk_id=? AND doc_id=?",
                (r["chunk_id"], r["doc_id"]),
            ).fetchone()
        ):
            r["chunk_id"] = None
        db.execute(
            "INSERT INTO message_citation(msg_id,ref_no,chunk_id,doc_id,doc_name,hit_chunk,score,page_no) VALUES(?,?,?,?,?,?,?,?)",
            (
                mid,
                i,
                r.get("chunk_id"),
                r["doc_id"],
                r["doc_name"],
                r["hit_chunk"],
                r["score"],
                r["page_no"],
            ),
        )
    db.execute(
        "UPDATE chat_session SET title=coalesce(title,?),end_time=datetime('now','localtime') WHERE session_id=?",
        (question[:20], sid),
    )
    db.execute(
        "INSERT INTO learning_behavior(stu_id,behavior_type) SELECT stu_id,'ask' FROM learning_profile WHERE stu_id=? AND portrait_switch=1",
        (get_student_id(),),
    )

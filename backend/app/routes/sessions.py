import json

from fastapi import APIRouter, Query, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.services.common import fail, identifier, owned
from app.services.database import connect_database, get_student_id

router = APIRouter(tags=["对话"])


class SessionCreate(BaseModel):
    title: str | None = Field(default=None, max_length=60)


class SessionPatch(BaseModel):
    title: str = Field(min_length=1, max_length=60)


class MessageCreate(BaseModel):
    content: str | None = Field(default=None, max_length=4000)
    msg_type: str = Field(default="text", pattern="^(text|voice|image)$")
    voice_file: str | None = None
    image_file: str | None = None
    retrieval_enabled: bool | None = None
    document_ids: list[str] | None = Field(None, max_length=100)
    agent_id: str | None = None


def session_obj(db, sid):
    row = owned(db, "chat_session", "session_id", sid)
    count = db.execute(
        "SELECT count(*) FROM chat_message WHERE session_id=?", (sid,)
    ).fetchone()[0]
    last = db.execute(
        "SELECT created_at FROM chat_message WHERE session_id=? ORDER BY created_at DESC LIMIT 1",
        (sid,),
    ).fetchone()
    return {
        "session_id": sid,
        "session_type": row["session_type"],
        "title": row["title"] or "新会话",
        "message_count": count,
        "start_time": row["start_time"],
        "last_message_at": last[0] if last else row["start_time"],
    }


@router.post("/sessions", status_code=201)
def create_session(body: SessionCreate):
    sid = identifier("ses_")
    title = (body.title or "").strip() or "新会话"
    with connect_database() as db:
        db.execute(
            "INSERT INTO chat_session(session_id,stu_id,title) VALUES(?,?,?)",
            (sid, get_student_id(), title),
        )
        return session_obj(db, sid)


@router.get("/sessions")
def list_sessions(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    type: str | None = Query(None, pattern="^(text|image)$"),
    keyword: str | None = None,
):
    with connect_database() as db:
        where = "s.stu_id=?"
        args = [get_student_id()]
        if type:
            where += " AND s.session_type=?"
            args.append(type)
        if keyword:
            where += " AND COALESCE(s.title,'') LIKE ?"
            args.append("%" + keyword + "%")
        total = db.execute(
            f"SELECT count(*) FROM chat_session s WHERE {where}", args
        ).fetchone()[0]
        ids = db.execute(
            f"SELECT s.session_id FROM chat_session s LEFT JOIN chat_message m ON m.session_id=s.session_id WHERE {where} GROUP BY s.session_id ORDER BY COALESCE(MAX(m.created_at),s.start_time) DESC LIMIT ? OFFSET ?",
            (*args, page_size, (page - 1) * page_size),
        ).fetchall()
        items = [session_obj(db, r[0]) for r in ids]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.patch("/sessions/{session_id}")
def rename(session_id: str, body: SessionPatch):
    with connect_database() as db:
        owned(db, "chat_session", "session_id", session_id)
        db.execute(
            "UPDATE chat_session SET title=? WHERE session_id=?",
            (body.title, session_id),
        )
        return session_obj(db, session_id)


@router.delete("/sessions/{session_id}", status_code=204)
def delete(session_id: str):
    with connect_database() as db:
        owned(db, "chat_session", "session_id", session_id)
        db.execute("DELETE FROM chat_session WHERE session_id=?", (session_id,))
    return Response(status_code=204)


@router.get("/sessions/{session_id}/messages")
def messages(
    session_id: str, before: str | None = None, limit: int = Query(20, ge=1, le=100)
):
    with connect_database() as db:
        owned(db, "chat_session", "session_id", session_id)
        params = [session_id]
        cond = "session_id=?"
        if before:
            marker = db.execute(
                "SELECT rowid FROM chat_message WHERE msg_id=? AND session_id=?",
                (before, session_id),
            ).fetchone()
            if not marker:
                fail("E_NOT_FOUND", "消息不存在", 404)
            if marker:
                cond += " AND rowid<?"
                params.append(marker[0])
        rows = db.execute(
            f"SELECT * FROM chat_message WHERE {cond} ORDER BY rowid DESC LIMIT ?",
            (*params, limit + 1),
        ).fetchall()
        more = len(rows) > limit
        rows = rows[:limit]
        items = []
        for r in reversed(rows):
            item = dict(r)
            item["citations"] = [
                dict(c)
                for c in db.execute(
                    "SELECT ref_no,chunk_id,doc_id,doc_name,hit_chunk,score,page_no FROM message_citation WHERE msg_id=? ORDER BY ref_no",
                    (r["msg_id"],),
                )
            ]
            items.append(item)
    return {
        "items": items,
        "has_more": more,
        "next_before": rows[-1]["msg_id"] if more and rows else None,
    }


import asyncio
import time

from fastapi import HTTPException, Request

from app.config import get_settings
from app.services import ai
from app.services.agents import model_params
from app.services.context import agent_for, prompt, retrieve, save_turn


def event(kind, **data):
    return f"event: {kind}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def pieces(source):
    while True:
        task = asyncio.create_task(anext(source, None))
        try:
            while not (await asyncio.wait([task], timeout=15))[0]:
                yield None
            if task.result() is None:
                return
            yield task.result()
        finally:
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)


@router.post("/sessions/{session_id}/messages")
def send(session_id: str, body: MessageCreate, request: Request):
    question = (body.content or "").strip()
    if (
        body.voice_file
        or (body.msg_type == "image") != bool(body.image_file)
        or (not body.image_file and not question)
    ):
        fail("E_VALIDATION", "请发送确认后的文字或有效图片", 422)
    with connect_database() as db:
        owned(db, "chat_session", "session_id", session_id)
        agent = agent_for(db, body.agent_id)
        enabled = body.retrieval_enabled
        if enabled is None:
            enabled = owned(db, "student", "stu_id", get_student_id())[
                "retrieval_switch"
            ]
        for did in body.document_ids or []:
            owned(db, "document", "doc_id", did)
        if body.image_file:
            owned(db, "stored_file", "file_id", body.image_file)
        history = [
            dict(r)
            for r in db.execute(
                "SELECT role,content FROM chat_message WHERE session_id=? ORDER BY rowid DESC LIMIT 20",
                (session_id,),
            )
        ][::-1]
    uid, mid = identifier("msg_"), identifier("msg_")
    aid = agent["agent_id"]

    async def stream():
        start = time.monotonic()
        yield event(
            "meta",
            session_id=session_id,
            user_msg_id=uid,
            assistant_msg_id=mid,
            agent_id=aid,
        )
        try:
            text = question
            if body.image_file:
                from app.routes.media import ImageID, recognize

                result = await asyncio.to_thread(
                    recognize, ImageID(image_file=body.image_file)
                )
                text = "\n".join(
                    [result.text, *(f.latex for f in result.formulas), question]
                ).strip()
                if len(text) > 4000:
                    fail("E_VALIDATION", "识别文字与提问合计超过4000字", 422)
            refs, prefix = (
                await asyncio.to_thread(retrieve, text, body.document_ids)
                if enabled
                else ([], "")
            )
            messages = [
                prompt(agent, refs),
                *history,
                {"role": "user", "content": text},
            ]
            answer = prefix
            if prefix:
                yield event("delta", text=prefix)
            reason = "stop"
            async for part in pieces(
                ai.stream_chat(messages, model_params(agent["model_param"]))
            ):
                if part is None:
                    yield ": heartbeat\n\n"
                    continue
                chunk, finish = part
                if finish:
                    reason = finish
                if chunk:
                    answer += chunk
                    if len(answer) > 4000:
                        fail("E_MODEL_ERROR", "回答超过4000字，请缩小问题范围", 502)
                    yield event("delta", text=chunk)
            if not answer[len(prefix) :].strip() or reason not in ("stop", "length"):
                fail("E_MODEL_ERROR", "未生成有效回答", 502)
            if await request.is_disconnected():
                return
            with connect_database() as db:
                save_turn(
                    db, session_id, uid, mid, aid, text, answer, body.image_file, refs
                )
            yield event("citations", citations=refs)
            yield event(
                "done",
                assistant_msg_id=mid,
                finish_reason=reason,
                model=get_settings().model_name,
                mode="kb" if refs else "general",
                elapsed_ms=int((time.monotonic() - start) * 1000),
            )
        except HTTPException as e:
            yield event("error", **e.detail)
        except Exception:
            yield event("error", code="E_INTERNAL", message="本轮回答未保存，请重试")

    return StreamingResponse(stream(), media_type="text/event-stream")

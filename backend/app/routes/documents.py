import re, unicodedata
from pathlib import Path

from fastapi import APIRouter, Query, Response, UploadFile

from app.services.common import fail, identifier, owned
from app.services.database import connect_database, get_student_id

router = APIRouter(tags=["知识库"])
ALLOWED = {".pdf": "pdf", ".docx": "docx", ".pptx": "pptx", ".txt": "txt", ".md": "md"}
import struct
from typing import Literal

from fastapi import Form, HTTPException

from app.config import get_settings
from app.services import ai


def name_key(name):
    return " ".join(unicodedata.normalize("NFKC", name).casefold().split())


def pages(path, kind):
    if kind in ("txt", "md"):
        try:
            text = path.read_text("utf-8-sig")
        except UnicodeDecodeError:
            text = path.read_text("gb18030")
        yield None, text
    elif kind == "pdf":
        from pypdf import PdfReader

        for i, page in enumerate(PdfReader(path).pages, 1):
            yield i, page.extract_text() or ""
    elif kind == "docx":
        from docx import Document

        doc = Document(path)
        from docx.text.paragraph import Paragraph

        lines = []
        for item in doc.iter_inner_content():
            if isinstance(item, Paragraph):
                lines.append(item.text)
            else:
                lines.extend(" | ".join(c.text for c in row.cells) for row in item.rows)
        yield None, "\n".join(lines)
    else:
        from pptx import Presentation

        for i, slide in enumerate(Presentation(path).slides, 1):
            yield (
                i,
                "\n".join(
                    s.text
                    for s in sorted(slide.shapes, key=lambda x: (x.top, x.left))
                    if s.has_text_frame
                ),
            )


def chunks(text):
    text = re.sub(r"[\u200b\ufeff]", "", text.strip())
    start = 0
    while len(text) - start > 700:
        cuts = [
            m.end()
            for m in re.finditer(r"[。！？；.!?;\n]", text[start : start + 700])
            if m.end() >= 200
        ]
        end = start + (min(cuts, key=lambda i: abs(i - 500)) if cuts else 700)
        yield text[start:end]
        start = end - 80
    if text[start:].strip():
        yield text[start:]


def obj(db, did):
    row = owned(db, "document", "doc_id", did)
    for key in ("file_path", "parsed_text", "stu_id"):
        row.pop(key)
    row["chunk_count"] = db.execute(
        "SELECT count(*) FROM doc_chunk WHERE doc_id=?", (did,)
    ).fetchone()[0]
    return row


def build(doc, path, kind, initial=False):
    did = doc["doc_id"]
    try:
        sections = list(pages(path, kind))
        parts = [(i, t) for i, text in sections for t in chunks(text)]
        if kind == "pdf" and sum(len(t.strip()) for _, t in sections) < 20 * len(
            sections
        ):
            parts = []
    except Exception:
        fail("E_PARSE_EMPTY", "文档无法解析", 400)
    if not parts:
        fail("E_PARSE_EMPTY", "文档没有正文")
    text = "\n".join(t for _, t in sections)
    if initial:
        with connect_database() as db:
            db.execute(
                "UPDATE document SET parsed_text=?,doc_state='parsed' WHERE doc_id=?",
                (text, did),
            )
    vectors = ai.embed([t for _, t in parts])
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        current = owned(db, "document", "doc_id", did)
        if current["file_path"] != doc["file_path"]:
            fail("E_CONFLICT", "文档已经更新，请刷新")
        db.execute("DELETE FROM doc_chunk WHERE doc_id=?", (did,))
        for n, ((page, t), v) in enumerate(zip(parts, vectors, strict=True), 1):
            cid = identifier("chk_")
            db.execute(
                "INSERT INTO doc_chunk VALUES(?,?,?,?,?)", (cid, did, n, page, t)
            )
            db.execute(
                "INSERT INTO chunk_embedding(chunk_id,doc_id,vector,model_name) VALUES(?,?,?,?)",
                (cid, did, struct.pack("<1024f", *v), get_settings().embed_model),
            )
        db.execute(
            "UPDATE document SET parsed_text=?,doc_state='indexed',fail_reason=NULL,file_path=?,file_type=?,file_size=? WHERE doc_id=?",
            (text, str(path), kind, path.stat().st_size, did),
        )
        return obj(db, did)


@router.post("/documents", status_code=201)
def upload(
    file: UploadFile,
    on_duplicate: Literal["reject", "keep", "overwrite"] = Form("reject"),
):
    name = re.sub(r"[\x00-\x1f]", "", Path(file.filename or "").name).strip()
    ext = Path(name).suffix.lower()
    if ext not in ALLOWED:
        fail("E_FILE_TYPE", "文档格式不支持")
    if len(name) > 60:
        fail("E_VALIDATION", "文档名超过60字", 422)
    data = file.file.read(30 * 1024 * 1024 + 1)
    if not data or len(data) > 30 * 1024 * 1024:
        fail("E_FILE_SIZE", "文件为空或超过30MB")
    if (
        (ext == ".pdf" and not data.startswith(b"%PDF-"))
        or (ext in (".docx", ".pptx") and not data.startswith(b"PK\x03\x04"))
        or (ext in (".md", ".txt") and b"\0" in data)
    ):
        fail("E_FILE_TYPE", "文件内容和格式不匹配")
    root = get_settings().data_dir / "documents"
    root.mkdir(parents=True, exist_ok=True)
    path = root / (identifier("src_") + ext)
    kind = ALLOWED[ext]
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        names = {
            name_key(r[0]): r[1]
            for r in db.execute(
                "SELECT doc_name,doc_id FROM document WHERE stu_id=?",
                (get_student_id(),),
            )
        }
        if name_key(name) in names and on_duplicate == "reject":
            fail("E_CONFLICT", "文档重名")
        if on_duplicate == "keep":
            stem = Path(name).stem
            i = 2
            while name_key(name) in names:
                suffix = f" ({i}){ext}"
                name = stem[: 60 - len(suffix)] + suffix
                i += 1
        initial = name_key(name) not in names
        did = names.get(name_key(name), identifier("doc_"))
        if initial:
            db.execute(
                "INSERT INTO document(doc_id,stu_id,doc_name,file_type,file_size,file_path) VALUES(?,?,?,?,?,?)",
                (did, get_student_id(), name, kind, len(data), str(path)),
            )
        doc = owned(db, "document", "doc_id", did)
    try:
        path.write_bytes(data)
        result = build(doc, path, kind, initial)
    except Exception as exc:
        if initial:
            reason = (
                exc.detail["message"] if isinstance(exc, HTTPException) else "处理失败"
            )
            with connect_database() as db:
                db.execute(
                    "UPDATE document SET doc_state='failed',fail_reason=? WHERE doc_id=?",
                    (reason, did),
                )
        else:
            path.unlink(missing_ok=True)
        raise
    if not initial:
        Path(doc["file_path"]).unlink(missing_ok=True)
    return result


@router.get("/documents")
def listing(
    state: Literal["pending", "parsed", "indexed", "failed"] | None = None,
    keyword: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    where = "stu_id=?"
    args = [get_student_id()]
    if state:
        where += " AND doc_state=?"
        args.append(state)
    if keyword:
        where += " AND doc_name LIKE ?"
        args.append("%" + keyword + "%")
    with connect_database() as db:
        total = db.execute(
            f"SELECT count(*) FROM document WHERE {where}", args
        ).fetchone()[0]
        rows = db.execute(
            f"SELECT doc_id FROM document WHERE {where} ORDER BY uploaded_at DESC LIMIT ? OFFSET ?",
            (*args, page_size, (page - 1) * page_size),
        ).fetchall()
        items = [obj(db, r[0]) for r in rows]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/documents/{doc_id}")
def detail(doc_id: str):
    with connect_database() as db:
        return obj(db, doc_id)


@router.get("/documents/{doc_id}/chunks")
def preview(
    doc_id: str, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)
):
    with connect_database() as db:
        owned(db, "document", "doc_id", doc_id)
        db.execute(
            "INSERT INTO learning_behavior(stu_id,behavior_type) SELECT stu_id,'doc_access' FROM learning_profile WHERE stu_id=? AND portrait_switch=1",
            (get_student_id(),),
        )
        total = db.execute(
            "SELECT count(*) FROM doc_chunk WHERE doc_id=?", (doc_id,)
        ).fetchone()[0]
        rows = db.execute(
            "SELECT chunk_id,doc_id,chunk_no,page_no,chunk_text FROM doc_chunk WHERE doc_id=? ORDER BY chunk_no LIMIT ? OFFSET ?",
            (doc_id, page_size, (page - 1) * page_size),
        ).fetchall()
    return {
        "items": [
            dict(r, char_count=len(r["chunk_text"]), preview=r["chunk_text"][:80])
            for r in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.patch("/documents/{doc_id}")
def rename(doc_id: str, body: dict):
    name = body.get("doc_name")
    if not isinstance(name, str) or not name.strip() or len(name) > 60:
        fail("E_VALIDATION", "doc_name 必须为 1 至 60 字", 422)
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        owned(db, "document", "doc_id", doc_id)
        if any(
            name_key(r[0]) == name_key(name)
            for r in db.execute(
                "SELECT doc_name FROM document WHERE stu_id=? AND doc_id!=?",
                (get_student_id(), doc_id),
            )
        ):
            fail("E_CONFLICT", "文档重名")
        db.execute(
            "UPDATE document SET doc_name=? WHERE doc_id=?", (name.strip(), doc_id)
        )
        return obj(db, doc_id)


@router.post("/documents/{doc_id}/reindex")
def reindex(doc_id: str):
    with connect_database() as db:
        doc = owned(db, "document", "doc_id", doc_id)
    return build(doc, Path(doc["file_path"]), doc["file_type"])


@router.delete("/documents/{doc_id}", status_code=204)
def remove(doc_id: str):
    with connect_database() as db:
        doc = owned(db, "document", "doc_id", doc_id)
        db.execute("DELETE FROM document WHERE doc_id=?", (doc_id,))
    Path(doc["file_path"]).unlink(missing_ok=True)
    return Response(status_code=204)

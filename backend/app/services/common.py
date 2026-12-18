import json
import uuid
from datetime import datetime

from fastapi import HTTPException

from app.services.database import get_student_id


def fail(code, message, status=400):
    raise HTTPException(status, detail={"code": code, "message": message})


def identifier(prefix):
    return prefix + uuid.uuid4().hex[:12]


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def owned(db, table, column, value):
    row = db.execute(
        f"SELECT * FROM {table} WHERE {column}=? AND stu_id=?",
        (value, get_student_id()),
    ).fetchone()
    if row is None:
        fail("E_NOT_FOUND", "资源不存在", 404)
    return dict(row)


def page_result(rows, total, page, page_size):
    return {
        "items": [dict(r) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def update_fields(db, table, column, value, fields):
    if fields:
        db.execute(
            f"UPDATE {table} SET {', '.join(k + '=?' for k in fields)} WHERE {column}=?",
            (*fields.values(), value),
        )


def setting(db, key, default=None):
    row = db.execute("SELECT value FROM app_setting WHERE key=?", (key,)).fetchone()
    return json.loads(row[0]) if row else default


def set_setting(db, key, value):
    db.execute(
        "INSERT INTO app_setting VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, json.dumps(value, ensure_ascii=False)),
    )

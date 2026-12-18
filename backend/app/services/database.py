import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app.config import get_settings

SCHEMA_PATH = Path(__file__).resolve().parents[2] / "schema_sqlite.sql"


def api_row(cursor, values):
    converted = list(values)
    for i, (name, *_) in enumerate(cursor.description):
        if name in {
            "created_at",
            "updated_at",
            "uploaded_at",
            "answered_at",
            "start_time",
            "end_time",
            "switch_time",
            "finished_at",
            "occurred_at",
            "last_used_at",
        } and isinstance(values[i], str):
            converted[i] = values[i].replace(" ", "T", 1)
    return sqlite3.Row(cursor, tuple(converted))


@contextmanager
def connect_database():
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{settings.database_path.resolve().as_posix()}", poolclass=NullPool
    )
    connection = engine.raw_connection()
    connection.driver_connection.row_factory = api_row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()
        engine.dispose()


def initialize_database() -> None:
    if not SCHEMA_PATH.is_file():
        raise RuntimeError(f"Database schema not found: {SCHEMA_PATH}")

    settings = get_settings()
    with connect_database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        statement = ""
        for line in SCHEMA_PATH.read_text(encoding="utf-8-sig").splitlines(True):
            statement += line
            if sqlite3.complete_statement(statement):
                # Existing installations retain their data and schema objects.
                import re

                statement = re.sub(
                    r"CREATE (TABLE|INDEX|TRIGGER|VIEW) (?!IF NOT EXISTS)",
                    r"CREATE \1 IF NOT EXISTS ",
                    statement,
                )
                connection.execute(statement)
                statement = ""
        existing = connection.execute("SELECT stu_id FROM student").fetchall()
        if len(existing) > 1:
            raise RuntimeError("Single-user database contains multiple students")
        student_id = (
            existing[0]["stu_id"]
            if existing
            else settings.student_id or _read_or_create_student_id(settings.data_dir)
        )
        if settings.student_id and settings.student_id != student_id:
            raise RuntimeError("Configured student identity differs from the database")
        connection.execute(
            "INSERT OR IGNORE INTO student (stu_id, stu_name) VALUES (?, ?)",
            (student_id, settings.student_name),
        )
        connection.execute(
            "INSERT OR IGNORE INTO learning_profile (stu_id) VALUES (?)", (student_id,)
        )
    settings.student_id = student_id
    with connect_database() as connection:
        connection.execute(
            "CREATE TABLE IF NOT EXISTS app_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        )
        connection.execute(
            "CREATE TABLE IF NOT EXISTS stored_file (file_id TEXT PRIMARY KEY, stu_id TEXT NOT NULL, category TEXT NOT NULL, path TEXT NOT NULL, media_type TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))"
        )
        connection.execute(
            "CREATE TABLE IF NOT EXISTS recognition (file_id TEXT PRIMARY KEY REFERENCES stored_file(file_id) ON DELETE CASCADE, result TEXT NOT NULL)"
        )
        connection.execute(
            "CREATE TABLE IF NOT EXISTS grading_correction (id INTEGER PRIMARY KEY, answer_id INTEGER NOT NULL REFERENCES answer_record(answer_id) ON DELETE CASCADE, is_correct INTEGER NOT NULL, remark TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))"
        )
        connection.execute(
            "CREATE TABLE IF NOT EXISTS profile_answer(answer_id INTEGER PRIMARY KEY REFERENCES answer_record ON DELETE CASCADE,behavior_id INTEGER REFERENCES learning_behavior ON DELETE CASCADE)"
        )
        connection.execute("""CREATE VIEW IF NOT EXISTS effective_answers AS SELECT a.answer_id,a.wrong_id,a.stu_answer,a.duration,a.answered_at,
        coalesce((SELECT g.is_correct FROM grading_correction g WHERE g.answer_id=a.answer_id ORDER BY id DESC LIMIT 1),a.is_correct) is_correct FROM answer_record a""")
        if "cached_at" not in [
            r[1] for r in connection.execute("PRAGMA table_info(recognition)")
        ]:
            connection.execute(
                "ALTER TABLE recognition ADD COLUMN cached_at INTEGER DEFAULT 0"
            )
        connection.execute("DELETE FROM recognition WHERE cached_at<=unixepoch()-1800")
        if "page_no" not in [
            r[1] for r in connection.execute("PRAGMA table_info(message_citation)")
        ]:
            connection.execute(
                "ALTER TABLE message_citation ADD COLUMN page_no INTEGER"
            )
        connection.execute(
            "UPDATE document SET doc_state='parsed' WHERE doc_state='indexed' AND NOT EXISTS(SELECT 1 FROM chunk_embedding e WHERE e.doc_id=document.doc_id)"
        )
    from app.services.agents import seed_agents

    seed_agents()


def _read_or_create_student_id(data_dir: Path) -> str:
    identity_path = data_dir / "student_id"
    if identity_path.exists():
        return identity_path.read_text(encoding="utf-8").strip()

    student_id = f"S{uuid.uuid4().hex[:11]}"
    identity_path.write_text(student_id, encoding="utf-8")
    return student_id


def get_student_id() -> str:
    student_id = get_settings().student_id
    if student_id is None:
        raise RuntimeError("Database has not been initialized")
    return student_id

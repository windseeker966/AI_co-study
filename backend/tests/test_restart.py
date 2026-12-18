import os
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.services.database import connect_database, get_student_id


def test_two_lifespans_preserve_identity_and_data():
    with tempfile.TemporaryDirectory() as directory:
        os.environ["AI_STUDY_DATA_DIR"] = directory
        get_settings.cache_clear()
        with TestClient(app) as client:
            assert client.get("/api/health").status_code == 200
            student_id = get_student_id()
            with connect_database() as db:
                db.execute("INSERT INTO study_goal (stu_id,goal_desc) VALUES (?,?)", (student_id, "保留这条目标"))
        get_settings.cache_clear()
        with TestClient(app) as client:
            assert get_student_id() == student_id
            assert client.get("/api/health").status_code == 200
            with connect_database() as db:
                assert db.execute("SELECT goal_desc FROM study_goal").fetchone()[0] == "保留这条目标"
                assert db.execute("SELECT count(*) FROM student").fetchone()[0] == 1
                assert db.execute("PRAGMA foreign_keys").fetchone()[0] == 1
        del os.environ["AI_STUDY_DATA_DIR"]
        get_settings.cache_clear()

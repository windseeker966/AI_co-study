from pathlib import Path

from app.config import get_settings
from app.services.database import connect_database
from app.services.files import cleanup_expired_images


def _image(fid, days_ago):
    path = get_settings().data_dir / "images" / fid
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"raw")
    path.with_suffix(".jpg").write_bytes(b"jpg")
    with connect_database() as db:
        db.execute(
            "INSERT INTO stored_file(file_id,stu_id,category,path,media_type,created_at) SELECT ?,stu_id,'image',?,'image/png',datetime('now','localtime',?) FROM student",
            (fid, str(path), f"-{days_ago} day"),
        )
    return path


def test_expired_images_are_removed(client):
    old = _image("img_old", 31)
    fresh = _image("img_new", 29)
    kept = _image("img_mistake", 40)
    assert (
        client.post(
            "/api/mistakes",
            json={"question_text": "看图题", "question_image": "img_mistake"},
        ).status_code
        == 201
    )
    assert cleanup_expired_images() == 1
    assert not old.exists() and not old.with_suffix(".jpg").exists()
    assert fresh.exists() and kept.exists()
    assert client.get("/api/files/img_old").status_code == 404
    with connect_database() as db:
        ids = {r[0] for r in db.execute("SELECT file_id FROM stored_file")}
    assert ids == {"img_new", "img_mistake"}


def test_retention_zero_disables_cleanup(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "image_retention_days", 0)
    old = _image("img_old", 365)
    assert cleanup_expired_images() == 0
    assert Path(old).exists()

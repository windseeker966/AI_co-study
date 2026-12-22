import logging
from datetime import datetime, timedelta
from pathlib import Path

from app.config import get_settings
from app.services.database import connect_database, get_student_id

logger = logging.getLogger(__name__)


def cleanup_expired_images() -> int:
    """按 NFR-E-04 清理超过保留期的识图原图，返回删除的图片数。

    已被错题引用的题图属于学生收录的数据，不随保留期清理。
    """
    days = get_settings().image_retention_days
    if days <= 0:
        return 0
    cutoff = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
    with connect_database() as db:
        rows = db.execute(
            """SELECT file_id, path FROM stored_file f
               WHERE stu_id=? AND category='image' AND created_at < ?
               AND NOT EXISTS (SELECT 1 FROM wrong_question w WHERE w.question_image=f.file_id)""",
            (get_student_id(), cutoff),
        ).fetchall()
        db.executemany(
            "DELETE FROM stored_file WHERE file_id=?", [(r["file_id"],) for r in rows]
        )
    # 先删记录再删文件；文件删除失败只记日志，不影响业务记录
    for row in rows:
        path = Path(row["path"])
        for target in (path, path.with_suffix(".jpg")):
            try:
                target.unlink(missing_ok=True)
            except OSError:
                logger.warning("failed to delete expired image %s", row["file_id"])
    return len(rows)

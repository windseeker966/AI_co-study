import base64
import io
import wave
from pathlib import Path

import httpx
from fastapi import APIRouter, UploadFile
from fastapi.responses import FileResponse
from mutagen.mp3 import MP3
from PIL import Image, ImageFilter, ImageOps, ImageStat
import re
from pydantic import BaseModel, Field

from app.config import get_settings
from app.services import ai
from app.services.common import fail, identifier, owned
from app.services.agents import model_params
from app.services.context import agent_for, prompt, retrieve, save_turn
from app.services.database import connect_database, get_student_id
from app.services.files import cleanup_expired_images

router = APIRouter(tags=["语音与识图"])


def service_url(base, suffix):
    return base.rstrip("/") + suffix


def read_upload(file, limit):
    try:
        data = file.file.read(limit * 1024**2 + 1)
    finally:
        file.file.close()
    if not data:
        fail("E_FILE_SIZE", "文件为空")
    if len(data) > limit * 1024**2:
        fail("E_FILE_SIZE", f"文件超过{limit}MB")
    return data


@router.post("/asr")
def transcribe(file: UploadFile):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".wav", ".mp3"):
        fail("E_FILE_TYPE", "请上传 WAV 或 MP3")
    data = read_upload(file, 5)
    try:
        if ext == ".wav":
            with wave.open(io.BytesIO(data)) as w:
                duration = w.getnframes() / w.getframerate()
        else:
            duration = MP3(io.BytesIO(data)).info.length
    except Exception:
        fail("E_ASR_FAILED", "无法读取录音", 502)
    if not 0 < duration <= 60:
        fail("E_FILE_SIZE", "录音时长应在60秒内")
    c = get_settings()
    asr_base = c.proxy_url or c.asr_base_url
    if not all((c.asr_model, asr_base)) or (not c.proxy_url and not c.asr_api_key):
        fail("E_ASR_FAILED", "未配置语音服务", 502)
    try:
        res = ai.post_read(
            service_url(asr_base, "/audio/transcriptions"),
            headers=ai.auth_headers(c, c.asr_api_key),
            files={
                "file": (
                    "audio" + ext,
                    data,
                    "audio/wav" if ext == ".wav" else "audio/mpeg",
                )
            },
            data={"model": c.asr_model},
            timeout=httpx.Timeout(c.request_timeout, connect=10),
        )
        res.raise_for_status()
        result = res.json()
        text = result["text"].strip()
        confidence = result.get("confidence")
        if not text or (confidence is not None and not 0 <= confidence <= 1):
            raise ValueError()
        return dict(
            text=text, confidence=confidence, duration_ms=round(duration * 1000)
        )
    except (httpx.HTTPError, AttributeError, TypeError, KeyError, ValueError):
        fail("E_ASR_FAILED", "语音识别失败，请改用文字", 502)


class ImageID(BaseModel):
    image_file: str


class Formula(BaseModel):
    latex: str
    confidence: float | None = Field(None, ge=0, le=1)


class Recognition(BaseModel):
    text: str
    formulas: list[Formula] = []
    confidence: float | None = Field(None, ge=0, le=1)


class Explain(ImageID):
    recognized_text: str = Field(min_length=1, max_length=4000)
    formulas: list[Formula] = []
    question: str = "讲解这道题"
    agent_id: str | None = None


class Citation(BaseModel):
    chunk_id: str | None = None
    doc_id: str | None
    doc_name: str
    hit_chunk: str
    score: float = Field(ge=0, le=1)
    page_no: int | None = None


class Save(ImageID):
    recognized_text: str = Field(min_length=1, max_length=4000)
    explanation: str = Field(min_length=1, max_length=4000)
    citations: list[Citation] = Field(default_factory=list, max_length=5)
    agent_id: str | None = None


@router.post("/vision/images", status_code=201)
def upload(file: UploadFile):
    data = read_upload(file, 10)
    try:
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as source:
            mime = Image.MIME[source.format]
            if min(source.size) < 50 or max(source.size) > 10000:
                fail("E_VALIDATION", "图片边长应为50至10000像素")
            img = ImageOps.exif_transpose(source).convert("RGB")
            gray = img.convert("L")
            variance = ImageStat.Stat(gray).var[0]
            if not variance:
                fail("E_VALIDATION", "图片无内容，请重拍")
            if variance < 100:
                img = img.filter(ImageFilter.MedianFilter(3))
            gray.thumbnail((1000, 1000))
            hist = gray.histogram()
            total = sum(hist)
            moment = sum(i * n for i, n in enumerate(hist))
            count = weight = best = threshold = 0
            for i, n in enumerate(hist):
                count += n
                weight += i * n
                if 0 < count < total:
                    score = (weight * total - moment * count) ** 2 / (
                        count * (total - count)
                    )
                    if score > best:
                        best, threshold = score, i
            mask = gray.point(lambda x: 255 if x <= threshold else 0)

            def projection(angle):
                rows = mask.rotate(angle).resize((1, mask.height), Image.Resampling.BOX)
                return ImageStat.Stat(rows).var[0], -abs(angle)

            angle = max([i / 2 for i in range(-10, 11)], key=projection)
            if angle:
                img = img.rotate(
                    angle,
                    expand=True,
                    fillcolor="white",
                    resample=Image.Resampling.BICUBIC,
                )
            box = (
                img.convert("L").point(lambda x: 255 if x <= threshold else 0).getbbox()
            )
            if box:
                l, t, r, b = box
                pad = max(1, max(img.size) // 50)
                img = img.crop(
                    (
                        max(0, l - pad),
                        max(0, t - pad),
                        min(img.width, r + pad),
                        min(img.height, b + pad),
                    )
                )
            scale = min(2048, max(1024, max(img.size))) / max(img.size)
            img = img.resize(
                tuple(max(1, round(x * scale)) for x in img.size),
                Image.Resampling.LANCZOS,
            )
    except (OSError, ValueError, Image.DecompressionBombError):
        fail("E_FILE_TYPE", "请上传有效的 JPEG、PNG 或 WebP 图片")
    fid = identifier("img_")
    path = get_settings().data_dir / "images" / fid
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        path.write_bytes(data)
        img.save(path.with_suffix(".jpg"), quality=92)
        with connect_database() as db:
            db.execute(
                "INSERT INTO stored_file(file_id,stu_id,category,path,media_type) VALUES(?,?,'image',?,?)",
                (fid, get_student_id(), str(path), mime),
            )
    except Exception:
        path.unlink(missing_ok=True)
        path.with_suffix(".jpg").unlink(missing_ok=True)
        raise
    try:
        cleanup_expired_images()
    except Exception:
        pass  # 清理失败不影响本次上传，下次启动时会再清理
    return dict(image_file=fid, width=img.width, height=img.height)


def image(db, fid):
    row = owned(db, "stored_file", "file_id", fid)
    if row["category"] != "image" or not Path(row["path"]).is_file():
        fail("E_NOT_FOUND", "图片不存在", 404)
    return row


@router.get("/files/{file_id}")
def read(file_id: str):
    with connect_database() as db:
        row = image(db, file_id)
    return FileResponse(row["path"], media_type=row["media_type"])


@router.post("/vision/recognitions")
def recognize(body: ImageID, refresh: bool = False):
    fid = body.image_file
    with connect_database() as db:
        row = image(db, fid)
        cached = db.execute(
            "SELECT result FROM recognition WHERE file_id=? AND cached_at>unixepoch()-1800",
            (fid,),
        ).fetchone()
        if cached and not refresh:
            return Recognition.model_validate_json(cached[0])
    c = get_settings()
    ocr_base = c.proxy_url or c.ocr_base_url
    if not all((ocr_base, c.ocr_model)) or (not c.proxy_url and not c.ocr_api_key):
        fail("E_OCR_FAILED", "未配置图文识别服务", 502)
    try:
        data = base64.b64encode(
            Path(row["path"]).with_suffix(".jpg").read_bytes()
        ).decode()
        content = [
            {
                "type": "image_url",
                "image_url": {"url": "data:image/jpeg;base64," + data},
            },
            {
                "type": "text",
                "text": "识别题干及公式，仅输出JSON对象，字段 text、formulas（含latex和confidence的对象数组）、confidence（0到1）。",
            },
        ]
        res = ai.post_read(
            service_url(ocr_base, "/chat/completions"),
            json={
                "model": c.ocr_model,
                "messages": [{"role": "user", "content": content}],
            },
            headers=ai.auth_headers(c, c.ocr_api_key),
            timeout=httpx.Timeout(c.request_timeout, connect=10),
        )
        res.raise_for_status()
        raw = res.json()["choices"][0]["message"]["content"]
        result = Recognition.model_validate_json(
            raw.strip().removeprefix("```json").removesuffix("```").strip()
        )
    except (
        httpx.HTTPError,
        OSError,
        KeyError,
        IndexError,
        ValueError,
        TypeError,
        AttributeError,
    ):
        fail("E_OCR_FAILED", "图片识别失败", 502)
    result.text = re.sub(r"\n{3,}", "\n\n", result.text.strip())
    if not result.text and not result.formulas:
        fail("E_OCR_EMPTY", "请重拍或手动输入")
    with connect_database() as db:
        db.execute(
            "INSERT OR REPLACE INTO recognition(file_id,result,cached_at) VALUES(?,?,unixepoch())",
            (fid, result.model_dump_json()),
        )
    return result


@router.post("/vision/explainments")
def explain(body: Explain):
    with connect_database() as db:
        image(db, body.image_file)
        agent = agent_for(db, body.agent_id)
    refs, prefix = retrieve(body.recognized_text + " " + body.question)
    text = "\n".join(
        [
            body.recognized_text,
            *(f.latex for f in body.formulas),
            body.question,
            "依次按题意、思路、步骤和易错点分节讲解，公式用 LaTeX，不编造条件。",
        ]
    )
    answer = prefix + ai.chat(
        [prompt(agent, refs), {"role": "user", "content": text}],
        model_params(agent["model_param"]),
        timeout=90,
    )
    if len(answer) > 4000:
        fail("E_MODEL_ERROR", "讲解过长，请重试", 502)
    return dict(explanation=answer, citations=refs, agent_id=agent["agent_id"])


@router.post("/vision/sessions", status_code=201)
def save(body: Save):
    sid, mid = identifier("ses_"), identifier("msg_")
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        image(db, body.image_file)
        previous = db.execute(
            """SELECT s.session_id,m.msg_id FROM chat_session s JOIN chat_message u USING(session_id)
        JOIN chat_message m ON m.rowid=(SELECT min(rowid) FROM chat_message WHERE session_id=s.session_id AND rowid>u.rowid)
        WHERE s.stu_id=? AND s.session_type='image' AND u.image_file=? AND u.content=? AND m.content=? AND m.role='assistant'
        AND s.start_time>=datetime('now','localtime','-10 minutes') LIMIT 1""",
            (get_student_id(), body.image_file, body.recognized_text, body.explanation),
        ).fetchone()
        if previous:
            return dict(previous)
        agent = agent_for(db, body.agent_id)
        db.execute(
            "INSERT INTO chat_session(session_id,stu_id,session_type) VALUES(?,?,'image')",
            (sid, get_student_id()),
        )
        save_turn(
            db,
            sid,
            identifier("msg_"),
            mid,
            agent["agent_id"],
            body.recognized_text,
            body.explanation,
            body.image_file,
            [r.model_dump() for r in body.citations],
        )
    return dict(session_id=sid, msg_id=mid)

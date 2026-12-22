import io
import wave

import httpx
import pytest
from PIL import Image, ImageDraw

from app.config import get_settings
from app.services import ai
from app.services.database import connect_database


@pytest.fixture
def model(monkeypatch):
    async def stream(messages, params):
        yield "答案", None
        yield "示例", "stop"

    monkeypatch.setattr(ai, "stream_chat", stream)
    monkeypatch.setattr(ai, "chat", lambda *a, **kw: "讲解")
    monkeypatch.setattr(
        ai, "embed", lambda texts: [[1.0] + [0.0] * 1023 for _ in texts]
    )


def test_voice(client, model, monkeypatch, tmp_path):
    c = get_settings()
    c.asr_api_key = c.asr_model = "test"
    c.asr_base_url = "https://test.invalid"
    f = io.BytesIO()
    with wave.open(f, "wb") as w:
        w.setparams((1, 2, 8000, 0, "NONE", "NONE"))
        w.writeframes(bytes(16000))
    monkeypatch.setattr(
        httpx,
        "post",
        lambda *a, **k: httpx.Response(
            200, json={"text": "问题"}, request=httpx.Request("POST", a[0])
        ),
    )
    r = client.post("/api/asr", files={"file": ("test.wav", f.getvalue())})
    assert r.json() == dict(text="问题", confidence=None, duration_ms=1000)
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    url = f"/api/sessions/{sid}/messages"
    assert (
        "event: done"
        in client.post(url, json={"content": "确认文字", "msg_type": "voice"}).text
    )
    row = client.get(url).json()["items"][0]
    assert row["content"] == "确认文字" and row["voice_file"] is None
    assert not list(tmp_path.rglob("*.wav"))
    with connect_database() as db:
        assert not db.execute("SELECT * FROM stored_file").fetchall()


def test_asr_rejects_empty_and_oversize_with_distinct_messages(client):
    r = client.post("/api/asr", files={"file": ("empty.wav", b"")})
    assert r.status_code == 400
    assert r.json() == {"code": "E_FILE_SIZE", "message": "文件为空"}
    r = client.post("/api/asr", files={"file": ("big.wav", b"0" * (5 * 1024**2 + 1))})
    assert r.status_code == 400
    assert r.json() == {"code": "E_FILE_SIZE", "message": "文件超过5MB"}


def test_image(client, model, monkeypatch):
    c = get_settings()
    c.ocr_api_key = c.ocr_model = "test"
    c.ocr_base_url = "https://test.invalid"
    calls = []

    def post(url, **kwargs):
        calls.append(url)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"text":"题目"}'}}]},
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx, "post", post)
    f = io.BytesIO()
    # 纯色图会被“图片无内容”校验拒绝，用铺满画布的边框保留完整尺寸
    canvas = Image.new("RGB", (2300, 50), "white")
    ImageDraw.Draw(canvas).rectangle((0, 0, 2299, 49), outline="black", width=5)
    canvas.save(f, "PNG")
    response = client.post(
        "/api/vision/images", files={"file": ("x.png", f.getvalue())}
    )
    assert response.status_code == 201, response.text
    img = response.json()
    assert img["width"] == 2048
    assert client.get("/api/files/" + img["image_file"]).content == f.getvalue()
    for _ in range(2):
        assert (
            client.post("/api/vision/recognitions", json=img).json()["text"] == "题目"
        )
    assert len(calls) == 1
    img["recognized_text"] = "校正题目"
    explanation = client.post("/api/vision/explainments", json=img).json()
    assert "讲解" in explanation["explanation"]
    sid = client.post("/api/vision/sessions", json={**img, **explanation}).json()[
        "session_id"
    ]
    url = f"/api/sessions/{sid}/messages"
    assert "event: done" in client.post(url, json={"content": "为什么"}).text
    assert client.get(url).json()["items"][0]["content"] == "校正题目"


def test_rag(client, model, monkeypatch):
    # 使用互不重复的正文，避免内容重复的块被检索去重后只剩 1 条引用
    content = "".join(chr(0x4E00 + (index * 7) % 2000) for index in range(1600))
    r = client.post("/api/documents", files={"file": ("x.md", content)})
    did = r.json()["doc_id"]
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    url = f"/api/sessions/{sid}/messages"
    response = client.post(url, json={"content": "举例"}).text
    assert '"mode": "kb"' in response, response
    page = client.get(url + "?limit=1").json()
    assert len(page["items"][0]["citations"]) == 3
    assert (
        client.get(url + "?before=" + page["next_before"]).json()["items"][0]["role"]
        == "user"
    )
    from app.services.common import fail

    monkeypatch.setattr(ai, "embed", lambda _: fail("E_EMBED_FAILED", "失败", 502))
    assert client.post("/api/documents/" + did + "/reindex").status_code == 502
    assert client.get("/api/documents/" + did).json()["doc_state"] == "indexed"
    assert "检索暂不可用" in client.post(url, json={"content": "继续"}).text
    assert client.delete("/api/documents/" + did).status_code == 204
    ref = client.get(url).json()["items"][1]["citations"][0]
    assert ref["doc_id"] is None and ref["doc_name"] == "x.md"


def test_unconfigured(client):
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    url = f"/api/sessions/{sid}/messages"
    assert "event: error" in client.post(url, json={"content": "test"}).text
    assert client.get(url).json()["items"] == []
    assert (
        client.post("/api/documents", files={"file": ("x.txt", b"abc")}).status_code
        == 502
    )
    assert client.get("/api/documents?state=failed").json()["total"] == 1


def test_profile_correct(client):
    with connect_database() as db:
        kp = db.execute(
            "INSERT INTO knowledge_point(kp_name,subject) VALUES('代数','数学')"
        ).lastrowid
    wid = client.post(
        "/api/mistakes", json=dict(question_text="1+1", right_answer="2", kp_ids=[kp])
    ).json()["wrong_id"]
    url = "/api/mistakes/" + wid + "/attempts"
    assert client.get("/api/profile/report").status_code == 400
    client.post(url, json=dict(stu_answer="2", duration=600))
    client.put("/api/profile/switch", json={"enabled": True})
    for answer in ("2", "3"):
        client.post(url, json=dict(stu_answer=answer, duration=60))
    assert (
        client.patch(url + "/latest", json=dict(is_correct=True, remark="修正")).json()[
            "master_state"
        ]
        == "mastered"
    )
    with connect_database() as db:
        assert (
            db.execute(
                "SELECT is_correct FROM answer_record ORDER BY answer_id DESC"
            ).fetchone()[0]
            == 0
        )
    assert client.get("/api/profile/report").json()["study_time"] == 2
    assert client.get("/api/profile/mastery").json()["items"][0]["answer_count"] == 1
    assert client.delete("/api/profile/data").status_code == 204
    assert client.get("/api/profile").json()["enabled"] is False
    client.put("/api/profile/switch", json={"enabled": True})
    assert client.get("/api/profile/report").json()["accuracy"] == 0
    assert client.get("/api/mistakes/statistics").json()["accuracy"] == 1

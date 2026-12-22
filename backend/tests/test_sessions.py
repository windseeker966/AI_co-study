from app.config import get_settings
from app.services.database import connect_database


def test_create_session_uses_default_title(client):
    response = client.post("/api/sessions", json={})
    assert response.status_code == 201
    assert response.json()["title"] == "新会话"
    assert client.post("/api/sessions", json={"title": "   "}).json()["title"] == "新会话"


def test_legacy_null_session_title_is_normalized(client):
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    with connect_database() as db:
        db.execute("UPDATE chat_session SET title=NULL WHERE session_id=?", (sid,))
    assert client.get("/api/sessions").json()["items"][0]["title"] == "新会话"


def test_health_reports_model_status(client):
    assert client.get("/api/health").json()["model_status"] == "offline"
    settings = get_settings()
    settings.model_name = "test-model"
    settings.model_base_url = "https://test.invalid"
    settings.model_api_key = "test-key"
    assert client.get("/api/health").json()["model_status"] == "ok"


def test_unconfigured_model_returns_config_error(client):
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    url = f"/api/sessions/{sid}/messages"
    response = client.post(url, json={"content": "测试"}).text
    assert '"code": "E_MODEL_CONFIG"' in response
    assert client.get(url).json()["items"] == []


def test_retrieve_without_documents_says_knowledge_base_empty(client):
    from app.services.context import retrieve

    refs, prefix = retrieve("什么是一次函数？")
    assert refs == []
    assert "知识库中还没有已索引的资料" in prefix

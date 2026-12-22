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

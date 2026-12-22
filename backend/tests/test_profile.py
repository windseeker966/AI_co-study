from app.services.database import connect_database


def _mistake(client):
    with connect_database() as db:
        kp = db.execute(
            "INSERT INTO knowledge_point(kp_name,subject) VALUES('一元一次方程','数学')"
        ).lastrowid
    return client.post(
        "/api/mistakes", json=dict(question_text="3x+5=20", right_answer="5", kp_ids=[kp])
    ).json()["wrong_id"]


def test_clear_profile_turns_off_collection(client):
    wid = _mistake(client)
    client.put("/api/profile/switch", json={"enabled": True})
    client.post(f"/api/mistakes/{wid}/attempts", json=dict(stu_answer="5", duration=30))
    assert client.delete("/api/profile/data").status_code == 204
    assert client.get("/api/profile").json()["enabled"] is False
    client.post(f"/api/mistakes/{wid}/attempts", json=dict(stu_answer="5", duration=30))
    with connect_database() as db:
        assert db.execute("SELECT count(*) FROM learning_behavior").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM answer_record").fetchone()[0] == 2


def test_clear_profile_allowed_when_off(client):
    assert client.get("/api/profile").json()["enabled"] is False
    assert client.delete("/api/profile/data").status_code == 204
    assert client.get("/api/profile").json()["enabled"] is False

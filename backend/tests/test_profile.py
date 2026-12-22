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


def test_weak_points_only_below_threshold(client):
    with connect_database() as db:
        low = db.execute(
            "INSERT INTO knowledge_point(kp_name,subject) VALUES('二次函数','数学')"
        ).lastrowid
        high = db.execute(
            "INSERT INTO knowledge_point(kp_name,subject) VALUES('一元一次方程','数学')"
        ).lastrowid
    client.put("/api/profile/switch", json={"enabled": True})
    weak_id = client.post(
        "/api/mistakes", json=dict(question_text="y=x^2 顶点", right_answer="0", kp_ids=[low])
    ).json()["wrong_id"]
    strong_id = client.post(
        "/api/mistakes", json=dict(question_text="2x=4", right_answer="2", kp_ids=[high])
    ).json()["wrong_id"]
    client.post(f"/api/mistakes/{weak_id}/attempts", json=dict(stu_answer="1", duration=30))
    client.post(f"/api/mistakes/{strong_id}/attempts", json=dict(stu_answer="2", duration=30))
    with connect_database() as db:
        for day in (1, 2):
            db.execute(
                "INSERT INTO answer_record(wrong_id,stu_answer,is_correct,duration,answered_at) VALUES(?,?,1,30,datetime('now','localtime',?))",
                (strong_id, "2", f"-{day} day"),
            )
            answer_id = db.execute("SELECT max(answer_id) FROM answer_record").fetchone()[0]
            behavior = db.execute(
                "INSERT INTO learning_behavior(stu_id,behavior_type) SELECT stu_id,'answer' FROM student"
            ).lastrowid
            db.execute("INSERT INTO profile_answer VALUES(?,?)", (answer_id, behavior))
    report = client.get("/api/profile/report?range=all").json()
    names = [p["kp_name"] for p in report["weak_points"]]
    assert names == ["二次函数"]

from datetime import date
from app.services.database import connect_database


def test_agent_switch_and_delete(client):
    assert len(client.get("/api/personas").json()) == 5
    created = client.post(
        "/api/agents", json={"agent_name": "测试导师", "tpl_id": "tpl_patient"}
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["agent_id"]
    assert (
        client.post(
            "/api/agents", json={"agent_name": "测试导师", "tpl_id": "tpl_patient"}
        ).status_code
        == 400
    )
    assert (
        client.put("/api/agents/current", json={"agent_id": agent_id}).status_code
        == 200
    )
    assert client.delete(f"/api/agents/{agent_id}").status_code == 204
    assert client.get("/api/agents").json()["current_agent_id"] == "agt_default"
    assert client.delete("/api/agents/agt_default").status_code == 400


def test_plan_progress_and_idempotent_checkin(client):
    today = str(date.today())
    result = client.post(
        "/api/plans",
        json={
            "plan_name": "学习计划",
            "start_date": today,
            "end_date": today,
            "tasks": [
                {"task_text": "复习", "due_date": today},
                {"task_text": "练习", "due_date": today},
            ],
        },
    )
    assert result.status_code == 201, result.text
    plan = result.json()
    task_id = plan["phases"][0]["tasks"][0]["task_id"]
    for duration in (20, 40):
        result = client.patch(
            f"/api/tasks/{task_id}", json={"task_state": "done", "duration": duration}
        )
        assert result.status_code == 200, result.text
        assert result.json()["progress"] == 50
    with connect_database() as db:
        assert (
            db.execute("SELECT count(*),duration FROM checkin_record").fetchone()[0]
            == 1
        )
        assert db.execute("SELECT duration FROM checkin_record").fetchone()[0] == 40
    assert (
        client.patch(f"/api/tasks/{task_id}", json={"task_state": "todo"}).json()[
            "progress"
        ]
        == 0
    )
    assert client.delete(f"/api/plans/{plan['plan_id']}").status_code == 204
    with connect_database() as db:
        assert db.execute("SELECT count(*) FROM study_task").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM study_goal").fetchone()[0] == 1


def test_generated_plan_falls_back_without_model(client):
    goal = client.post(
        "/api/goals", json={"goal_desc": "数学复习", "target_date": str(date.today())}
    ).json()
    result = client.post(
        "/api/plans/generate", json={"goal_id": goal["goal_id"], "daily_minutes": 75}
    )
    assert result.status_code == 201, result.text
    phases = result.json()["phases"]
    assert len(phases) == 1
    assert sum(t["duration_min"] for t in phases[0]["tasks"]) == 75


def test_session_pagination_and_mistake_lifecycle(client):
    session = client.post("/api/sessions", json={}).json()
    assert client.get("/api/sessions").json()["total"] == 1
    with connect_database() as db:
        db.execute(
            "INSERT INTO knowledge_point(kp_name,subject) VALUES('一次函数','数学')"
        )
        kp_id = db.execute("SELECT kp_id FROM knowledge_point").fetchone()[0]
    created = client.post(
        "/api/mistakes",
        json={
            "question_text": "y=2x+1 求 y(2)",
            "right_answer": "5",
            "kp_ids": [kp_id],
        },
    )
    assert created.status_code == 201, created.text
    wrong_id = created.json()["wrong_id"]
    assert client.get("/api/mistakes/" + wrong_id).json()["kp_ids"] == [kp_id]
    assert client.get("/api/mistakes/statistics").json()["total"] == 1
    assert client.delete("/api/mistakes/" + wrong_id).status_code == 204
    assert client.delete("/api/sessions/" + session["session_id"]).status_code == 204


def test_document_upload_and_chunk_preview(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.ai.embed", lambda texts: [[1.0] + [0.0] * 1023 for _ in texts]
    )
    upload = client.post(
        "/api/documents",
        files={"file": ("notes.txt", b"linear functions review", "text/plain")},
    )
    assert upload.status_code == 201, upload.text
    doc = upload.json()
    assert doc["doc_state"] == "indexed"
    assert client.get(f"/api/documents/{doc['doc_id']}/chunks").json()["total"] == 1
    assert client.delete(f"/api/documents/{doc['doc_id']}").status_code == 204


def test_agent_patch_accepts_full_page_payload(client):
    agent_id = client.post(
        "/api/agents", json={"agent_name": "错题教练", "tpl_id": "tpl_strict"}
    ).json()["agent_id"]
    result = client.patch(
        f"/api/agents/{agent_id}",
        json={
            "agent_name": "错题教练",
            "tpl_id": "tpl_socratic",
            "prompt": "首行写【督学】",
            "model_params": {"temperature": 0.3, "max_tokens": 1024},
            "enabled": False,
        },
    )
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["tpl_id"] == "tpl_socratic"
    assert body["prompt"] == "首行写【督学】"
    assert body["enabled"] is False
    missing = client.patch(f"/api/agents/{agent_id}", json={"tpl_id": "tpl_none"})
    assert missing.status_code == 404


def test_agent_list_marks_current(client):
    items = client.get("/api/agents").json()["items"]
    assert [i["agent_id"] for i in items if i["is_current"]] == ["agt_default"]


def test_agent_partial_model_params_keep_others(client):
    agent_id = client.post(
        "/api/agents",
        json={
            "agent_name": "追问老师",
            "tpl_id": "tpl_socratic",
            "model_params": {"temperature": 0.9, "max_tokens": 777},
        },
    ).json()["agent_id"]
    result = client.patch(
        f"/api/agents/{agent_id}", json={"model_params": {"temperature": 0.2}}
    )
    assert result.status_code == 200, result.text
    assert result.json()["model_params"] == {"temperature": 0.2, "max_tokens": 777}
    with connect_database() as db:
        db.execute(
            "UPDATE agent SET model_param=? WHERE agent_id=?",
            ('{"temperature": 0.2}', agent_id),
        )
    agent = client.get(f"/api/agents/{agent_id}").json()
    assert agent["model_params"]["max_tokens"] == 2048


def test_delete_agent_keeps_history_but_unlinks_agent(client):
    agent_id = client.post(
        "/api/agents", json={"agent_name": "错题教练", "tpl_id": "tpl_strict"}
    ).json()["agent_id"]
    session_id = client.post("/api/sessions", json={}).json()["session_id"]
    with connect_database() as db:
        db.execute(
            "INSERT INTO chat_message(msg_id,session_id,agent_id,role,content) VALUES('msg_hist_1',?,?,'assistant','旧回答')",
            (session_id, agent_id),
        )
    assert client.delete(f"/api/agents/{agent_id}").status_code == 204
    with connect_database() as db:
        row = db.execute(
            "SELECT agent_id,content FROM chat_message WHERE msg_id='msg_hist_1'"
        ).fetchone()
    assert tuple(row) == (None, "旧回答")


def test_correction_remark_rejects_blank(client):
    wid = client.post(
        "/api/mistakes", json={"question_text": "1+1=?", "right_answer": "2"}
    ).json()["wrong_id"]
    client.post(f"/api/mistakes/{wid}/attempts", json={"stu_answer": "3"})
    url = f"/api/mistakes/{wid}/attempts/latest"
    for remark in ("", "  ", "\n"):
        result = client.patch(url, json={"is_correct": True, "remark": remark})
        assert result.status_code == 422, remark
    ok = client.patch(url, json={"is_correct": True, "remark": " 判分有误 "})
    assert ok.status_code == 200 and ok.json()["remark"] == "判分有误"


def test_mistake_patch_rejects_unknown_fields(client):
    wid = client.post("/api/mistakes", json={"question_text": "2+2=?"}).json()[
        "wrong_id"
    ]
    result = client.patch(f"/api/mistakes/{wid}", json={"foo": 1})
    assert result.status_code == 422
    assert result.json()["code"] == "E_VALIDATION"


def test_mistake_list_returns_kp_names(client):
    kp = client.post(
        "/api/knowledge-points", json={"subject": "数学", "kp_name": "一元二次方程"}
    ).json()["kp_id"]
    wid = client.post(
        "/api/mistakes", json={"question_text": "x^2-5x+6=0", "kp_ids": [kp]}
    ).json()["wrong_id"]
    item = client.get("/api/mistakes").json()["items"][0]
    assert item["kp_ids"] == [kp] and item["kp_names"] == ["一元二次方程"]
    assert client.get(f"/api/mistakes/{wid}").json()["kp_names"] == ["一元二次方程"]
    assert client.get(f"/api/mistakes?kp_id={kp}").json()["total"] == 1


def test_generate_plan_uses_all_indexed_documents_by_default(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.ai.embed", lambda texts: [[1.0] + [0.0] * 1023 for _ in texts]
    )
    doc = client.post(
        "/api/documents",
        files={"file": ("讲义.txt", "一元二次方程求根公式".encode(), "text/plain")},
    ).json()
    assert doc["doc_state"] == "indexed"
    goal = client.post(
        "/api/goals", json={"goal_desc": "方程复习", "target_date": str(date.today())}
    ).json()
    base = {"goal_id": goal["goal_id"], "daily_minutes": 30}
    default = client.post("/api/plans/generate", json=base)
    assert default.status_code == 201, default.text
    assert default.json()["based_on_documents"] is True
    explicit_none = client.post("/api/plans/generate", json={**base, "document_ids": []})
    assert explicit_none.json()["based_on_documents"] is False

import json
from typing import Annotated

from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field

from app.services.agents import agent_object, model_params
from app.services.common import fail, identifier, owned, update_fields
from app.services.database import connect_database, get_student_id

router = APIRouter(tags=["智能体"])
Name = Annotated[str, Field(min_length=1, max_length=30)]


class Params(BaseModel):
    model_config = ConfigDict(extra="forbid")
    temperature: float = Field(default=0.7, ge=0, le=1.5)
    max_tokens: int = Field(default=2048, ge=256, le=4096)


class AgentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    agent_name: Name
    tpl_id: str
    prompt: str | None = Field(default=None, max_length=2000)
    model_params: Params = Field(default_factory=Params)


class AgentPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    agent_name: Name | None = None
    tpl_id: str | None = None
    prompt: str | None = Field(default=None, max_length=2000)
    model_params: Params | None = None
    enabled: bool | None = None


class CurrentAgent(BaseModel):
    agent_id: str


def unique_name(db, name, exclude=None):
    name = " ".join(name.split())
    for row in db.execute(
        "SELECT agent_id,agent_name FROM agent WHERE stu_id=?", (get_student_id(),)
    ):
        if row[0] != exclude and " ".join(row[1].split()).casefold() == name.casefold():
            fail("E_CONFLICT", "智能体重名")
    return name


@router.get("/personas")
def personas():
    with connect_database() as db:
        items = [
            dict(r) for r in db.execute("SELECT * FROM persona_template ORDER BY rowid")
        ]
    for item in items:
        item["model_params"] = json.loads(item.pop("model_param") or "{}")
    return items


@router.get("/agents")
def list_agents():
    with connect_database() as db:
        current = db.execute(
            "SELECT current_agent_id FROM student WHERE stu_id=?",
            (get_student_id(),),
        ).fetchone()[0]
        items = [
            agent_object(r)
            for r in db.execute(
                "SELECT * FROM agent WHERE stu_id=? ORDER BY created_at,agent_id",
                (get_student_id(),),
            )
        ]
        for item in items:
            item["is_current"] = item["agent_id"] == current
        return {"items": items, "current_agent_id": current}


@router.post("/agents", status_code=201)
def create_agent(body: AgentCreate):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        body.agent_name = unique_name(db, body.agent_name)
        template = db.execute(
            "SELECT * FROM persona_template WHERE tpl_id=?", (body.tpl_id,)
        ).fetchone()
        if template is None:
            fail("E_NOT_FOUND", "人格模板不存在", 404)
        agent_id = identifier("agt_")
        db.execute(
            "INSERT INTO agent (agent_id,stu_id,tpl_id,agent_name,prompt,model_param) VALUES (?,?,?,?,?,?)",
            (
                agent_id,
                get_student_id(),
                body.tpl_id,
                body.agent_name,
                body.prompt if body.prompt is not None else template["prompt"],
                body.model_params.model_dump_json()
                if "model_params" in body.model_fields_set
                else template["model_param"],
            ),
        )
        db.execute(
            "INSERT INTO student_agent(stu_id,agent_id) VALUES(?,?)",
            (get_student_id(), agent_id),
        )
        return agent_object(owned(db, "agent", "agent_id", agent_id))


@router.put("/agents/current")
def current_agent(body: CurrentAgent):
    with connect_database() as db:
        agent = owned(db, "agent", "agent_id", body.agent_id)
        if not agent["enable_state"]:
            fail("E_CONFLICT", "智能体已停用")
        db.execute(
            "UPDATE student SET current_agent_id=? WHERE stu_id=?",
            (body.agent_id, get_student_id()),
        )
        db.execute(
            "INSERT INTO student_agent (stu_id,agent_id,use_count,last_used_at) VALUES (?,?,1,datetime('now','localtime')) ON CONFLICT(stu_id,agent_id) DO UPDATE SET use_count=use_count+1,last_used_at=excluded.last_used_at",
            (get_student_id(), body.agent_id),
        )
        return {"current_agent_id": body.agent_id, "config": agent_object(agent)}


@router.get("/agents/{agent_id}")
def get_agent(agent_id: str):
    with connect_database() as db:
        return agent_object(owned(db, "agent", "agent_id", agent_id))


@router.patch("/agents/{agent_id}")
def patch_agent(agent_id: str, body: AgentPatch):
    with connect_database() as db:
        db.execute("BEGIN IMMEDIATE")
        old = owned(db, "agent", "agent_id", agent_id)
        values = body.model_dump(exclude_unset=True)
        if any(v is None for v in values.values()):
            fail("E_VALIDATION", "修改字段不能为 null", 422)
        if "agent_name" in values:
            values["agent_name"] = unique_name(db, values["agent_name"], agent_id)
        if "tpl_id" in values and (
            db.execute(
                "SELECT 1 FROM persona_template WHERE tpl_id=?", (values["tpl_id"],)
            ).fetchone()
            is None
        ):
            fail("E_NOT_FOUND", "人格模板不存在", 404)
        if "enabled" in values:
            values["enable_state"] = int(values.pop("enabled"))
            if not values["enable_state"] and old["built_in"]:
                fail("E_CONFLICT", "默认智能体必须保持可用")
            if not values["enable_state"]:
                db.execute(
                    "UPDATE student SET current_agent_id='agt_default' WHERE stu_id=? AND current_agent_id=?",
                    (get_student_id(), agent_id),
                )
        if "model_params" in values:
            # 只提交部分参数时保留其余参数，不让未提交的键丢失
            merged = {**model_params(old["model_param"]), **values.pop("model_params")}
            values["model_param"] = json.dumps(merged)
        update_fields(db, "agent", "agent_id", agent_id, values)
        return agent_object(owned(db, "agent", "agent_id", agent_id))


@router.delete("/agents/{agent_id}", status_code=204)
def delete_agent(agent_id: str):
    with connect_database() as db:
        agent = owned(db, "agent", "agent_id", agent_id)
        if agent["built_in"]:
            fail("E_CONFLICT", "内置智能体不可删除")
        db.execute(
            "UPDATE student SET current_agent_id='agt_default' WHERE stu_id=? AND current_agent_id=?",
            (get_student_id(), agent_id),
        )
        db.execute("DELETE FROM agent WHERE agent_id=?", (agent_id,))
    return Response(status_code=204)

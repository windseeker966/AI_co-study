import json

from app.services.database import connect_database, get_student_id

TEMPLATES = [
    ("tpl_patient", "耐心讲解型", "耐心地分步骤讲解，解释每个步骤的原因。"),
    ("tpl_strict", "严格督学型", "严格检查推理与计算，明确指出错误并引导纠正。"),
    ("tpl_companion", "学习伙伴型", "像学习伙伴一样讨论问题，鼓励学生表达思路。"),
    (
        "tpl_socratic",
        "苏格拉底追问型",
        "通过逐步追问引导学生自行推理，不直接给出答案。",
    ),
    ("tpl_concise", "简洁答疑型", "用简洁明确的语言说明关键概念和解题步骤。"),
]
DEFAULT_PARAMS = {"temperature": 0.7, "max_tokens": 2048}


def seed_agents():
    with connect_database() as db:
        for tpl_id, name, prompt in TEMPLATES:
            db.execute(
                "INSERT OR IGNORE INTO persona_template (tpl_id,tpl_name,prompt,model_param) VALUES (?,?,?,?)",
                (tpl_id, name, prompt, json.dumps(DEFAULT_PARAMS)),
            )
        agent_id = "agt_default"
        db.execute(
            "INSERT OR IGNORE INTO agent (agent_id,stu_id,tpl_id,agent_name,prompt,model_param,built_in) VALUES (?,?,?,?,?,?,1)",
            (
                agent_id,
                get_student_id(),
                TEMPLATES[0][0],
                "默认学习助手",
                TEMPLATES[0][2],
                json.dumps(DEFAULT_PARAMS),
            ),
        )
        db.execute(
            "UPDATE student SET current_agent_id=? WHERE stu_id=? AND current_agent_id IS NULL",
            (agent_id, get_student_id()),
        )


def model_params(raw):
    """Stored params merged over defaults so a missing key never reaches the model."""
    stored = json.loads(raw or "{}") if isinstance(raw, str) else dict(raw or {})
    return {**DEFAULT_PARAMS, **stored}


def agent_object(row):
    data = dict(row)
    data.pop("stu_id", None)
    data["model_params"] = model_params(data.pop("model_param"))
    data["enabled"] = bool(data.pop("enable_state"))
    data["built_in"] = bool(data["built_in"])
    return data

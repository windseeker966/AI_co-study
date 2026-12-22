import json
import math

import httpx

from app.config import get_settings
from app.services.common import fail


def post_read(url, **kwargs):
    for attempt in range(2):
        try:
            res = httpx.post(url, trust_env=False, **kwargs)
            if res.status_code < 500 or attempt:
                return res
        except httpx.TransportError:
            if attempt:
                raise


def model_config():
    settings = get_settings()
    if settings.proxy_url:
        settings = settings.model_copy(update={"model_base_url": settings.proxy_url})
    if not settings.model_base_url or not settings.model_name:
        fail("E_MODEL_CONFIG", "请配置对话模型或本地代理", 502)
    if not settings.proxy_url and not settings.model_api_key:
        fail("E_MODEL_CONFIG", "请配置模型 API 密钥或本地代理", 502)
    return settings


def auth_headers(config, key):
    token = config.proxy_api_key if config.proxy_url else key
    return {"Authorization": f"Bearer {token}"} if token else {}


def chat(messages, params=None, timeout=None):
    config = model_config()
    try:
        with httpx.Client(
            timeout=httpx.Timeout(timeout or config.request_timeout, connect=10),
            trust_env=False,
        ) as client:
            response = client.post(
                config.model_base_url.rstrip("/") + "/chat/completions",
                headers=auth_headers(config, config.model_api_key),
                json={
                    "model": config.model_name,
                    "messages": messages,
                    **(params or {"temperature": 0.7, "max_tokens": 2048}),
                },
            )
            response.raise_for_status()
            content = response.json()["choices"][0]["message"]["content"]
            if not isinstance(content, str) or not content.strip():
                raise ValueError("Empty model response")
            return content
    except httpx.TimeoutException:
        fail("E_MODEL_TIMEOUT", "模型调用超时", 504)
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
        fail("E_MODEL_ERROR", "模型服务暂时不可用", 502)


def structured_chat(system, payload, timeout=None, validate=None):
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
    ]
    for attempt in range(2):
        raw = chat(
            messages,
            {
                "temperature": 0.4 if validate else 0,
                "max_tokens": 4096 if validate else 1024,
            },
            timeout=timeout,
        )
        try:
            parsed = json.loads(
                raw.strip()
                .removeprefix("```json")
                .removeprefix("```")
                .removesuffix("```")
                .strip()
            )
            return validate(parsed) if validate else parsed
        except (ValueError, TypeError, KeyError):
            messages.extend(
                [
                    {"role": "assistant", "content": raw},
                    {
                        "role": "user",
                        "content": "请检查字段、阶段日期、每日任务与时长，修复为符合全部要求的合法 JSON，不要输出 Markdown。",
                    },
                ]
            )
    fail("E_MODEL_ERROR", "模型返回格式错误", 502)


def embed(texts):
    config = get_settings()
    if config.proxy_url:
        config = config.model_copy(update={"embed_base_url": config.proxy_url})
    if (
        not config.embed_base_url
        or not config.embed_model
        or (not config.proxy_url and not config.embed_api_key)
    ):
        fail("E_EMBED_FAILED", "请配置向量化服务", 502)
    output = []
    try:
        with httpx.Client(
            timeout=httpx.Timeout(config.request_timeout, connect=10),
            trust_env=False,
            transport=httpx.HTTPTransport(retries=1),
        ) as client:
            for offset in range(0, len(texts), 16):
                response = client.post(
                    config.embed_base_url.rstrip("/") + "/embeddings",
                    headers=auth_headers(config, config.embed_api_key),
                    json={
                        "model": config.embed_model,
                        "input": texts[offset : offset + 16],
                    },
                )
                response.raise_for_status()
                batch = sorted(response.json()["data"], key=lambda item: item["index"])
                if len(batch) != len(texts[offset : offset + 16]):
                    raise ValueError("Missing vectors")
                for item in batch:
                    vector = item["embedding"]
                    if len(vector) != 1024 or any(not math.isfinite(v) for v in vector):
                        raise ValueError("Invalid embedding")
                    norm = math.sqrt(sum(v * v for v in vector))
                    if norm == 0:
                        raise ValueError("Zero embedding")
                    output.append([v / norm for v in vector])
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        fail("E_EMBED_FAILED", "向量化服务调用失败", 502)
    return output


async def stream_chat(messages, params):
    c = model_config()
    try:
        async with httpx.AsyncClient(
            trust_env=False, timeout=httpx.Timeout(c.request_timeout, connect=10)
        ) as client:
            async with client.stream(
                "POST",
                c.model_base_url.rstrip("/") + "/chat/completions",
                headers=auth_headers(c, c.model_api_key),
                json={
                    "model": c.model_name,
                    "messages": messages,
                    **params,
                    "stream": True,
                },
            ) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        return
                    choices = json.loads(data)["choices"]
                    if choices:
                        yield (
                            choices[0]["delta"].get("content") or "",
                            choices[0].get("finish_reason"),
                        )
                fail("E_MODEL_ERROR", "回答中途断开", 502)
    except httpx.TimeoutException:
        fail("E_MODEL_TIMEOUT", "回答超时", 504)
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        fail("E_MODEL_ERROR", "回答失败", 502)

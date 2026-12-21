from getpass import getpass
import httpx
import uvicorn
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import StreamingResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])
routes = {}


@app.post("/v1/chat/completions")
@app.post("/v1/embeddings")
@app.post("/v1/audio/transcriptions")
async def forward(request: Request):
    if (
        "origin" in request.headers
        or not request.client
        or request.client.host != "127.0.0.1"
    ):
        raise HTTPException(403, "仅允许本机后端调用")
    path = request.url.path[3:]
    body = await request.body()
    if len(body) > 32 * 1024**2:
        raise HTTPException(413, "请求过大")
    try:
        if path == "/audio/transcriptions":
            async with request.form() as form:
                model = form.get("model")
        else:
            model = (await request.json())["model"]
        base, key = routes[path, model]
    except (KeyError, ValueError, TypeError):
        raise HTTPException(400, "此模型未配置") from None
    client = httpx.AsyncClient(trust_env=False, timeout=httpx.Timeout(90, connect=10))
    try:
        req = client.build_request(
            "POST",
            base + path,
            content=body,
            headers={
                "Content-Type": request.headers["content-type"],
                "Authorization": "Bearer " + key,
            },
        )
        response = await client.send(req, stream=True)
        if response.status_code >= 400:
            # 透传上游真实错误，便于诊断（仅本机可见，不对外暴露）
            detail = await response.aread()
            text = detail.decode("utf-8", errors="replace")[:1000]
            await response.aclose()
            await client.aclose()
            raise HTTPException(502, f"上游 HTTP {response.status_code}: {text}")
    except httpx.HTTPError as exc:
        await client.aclose()
        raise HTTPException(502, f"上游连接失败: {type(exc).__name__}: {exc}") from None
    except KeyError:
        await client.aclose()
        raise HTTPException(502, "平台请求失败") from None

    async def chunks():
        try:
            async for chunk in response.aiter_bytes():
                yield chunk
        finally:
            await response.aclose()
            await client.aclose()

    return StreamingResponse(
        chunks(), media_type=response.headers.get("content-type", "application/json")
    )


if __name__ == "__main__":
    for label, path in [
        ("对话", "/chat/completions"),
        ("识图", "/chat/completions"),
        ("向量", "/embeddings"),
        ("语音", "/audio/transcriptions"),
    ]:
        model = input(f"{label}模型名（留空跳过） ").strip()
        if not model:
            continue
        base = input("平台根地址（含版本路径） ").strip().rstrip("/")
        if not base.startswith("https://"):
            raise SystemExit("平台地址须为 HTTPS")
        if (path, model) in routes:
            raise SystemExit("同一接口与模型不能重复配置")
        key = getpass(f"{label}平台密钥 ").strip()
        if key:
            routes[path, model] = (base, key)
    if routes:
        uvicorn.run(app, host="127.0.0.1", port=8787, access_log=False)

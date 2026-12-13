"""T7 后端集成测试：自动中文标题、重命名锁定、搜索排序、与个人模型全链路零落盘/零日志。"""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator

import httpx
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelMessage, ModelRequest, ToolReturnPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel

from app.agent_contracts import DEFAULT_SYSTEM_MODEL, MODEL_CAPABILITIES, RuntimeModelConfig, resolve_runtime_model_config
from app.agent_engine import configure_engine, reset_engine_config
from app.database import SessionLocal
from app.main import app
from app.models import Conversation, ConversationEvent, ExperienceGroup, ResumeDescription, WorkContent


def _register_user(client: TestClient, email: str) -> dict[str, str]:
    resp = client.post("/api/auth/register", json={"email": email, "password": "correct horse battery staple"})
    assert resp.status_code == 201
    return {"Authorization": f"Bearer {resp.json()['token']}"}


def _parse_sse(raw: str) -> list[tuple[int, str, dict]]:
    events: list[tuple[int, str, dict]] = []
    for block in raw.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_id = 0
        ev_type = ""
        ev_data = ""
        for line in block.splitlines():
            if line.startswith("id: "):
                ev_id = int(line.removeprefix("id: ").strip())
            elif line.startswith("event: "):
                ev_type = line.removeprefix("event: ").strip()
            elif line.startswith("data: "):
                ev_data = line.removeprefix("data: ").strip()
        if ev_type and ev_data:
            events.append((ev_id, ev_type, json.loads(ev_data)))
    return events


def test_auto_title_rename_lock_search_ordering_and_isolation():
    """验证自动中文标题清洗与兜底、重命名锁定不被覆盖、按 updated_at 倒序筛选与跨用户隔离。"""

    def title_mock_model(cfg: RuntimeModelConfig) -> FunctionModel:
        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            if not returns and len(messages) == 1:
                yield {
                    0: DeltaToolCall(
                        name="propose_experience_group",
                        json_args=json.dumps({"operation": "create", "name": "高并发订单中心", "type": "project"}, ensure_ascii=False),
                        tool_call_id="c_title_pg",
                    )
                }
                return
            yield "好的，已记录。"

        return FunctionModel(stream_function=stream_turn, model_name="title-mock")

    configure_engine(model_factory=title_mock_model)
    try:
        with TestClient(app) as client:
            headers_a = _register_user(client, "hist_a@example.com")
            headers_b = _register_user(client, "hist_b@example.com")

            # 对话 1：首条消息为泛化问候 -> 首轮完成后兜底提炼卡片主题标题
            c1_id = client.post("/api/conversations", headers=headers_a, json={}).json()["id"]
            r1 = client.post(f"/api/conversations/{c1_id}/messages", headers=headers_a, json={"content": "你好"})
            turn_1 = r1.json()["turn_id"]
            with client.stream("GET", f"/api/conversations/{c1_id}/events", headers=headers_a) as s1:
                ev1 = _parse_sse(s1.read().decode("utf-8"))
            card_1 = next(p for _, n, p in ev1 if n == "proposal")

            c1_detail = client.get(f"/api/conversations/{c1_id}", headers=headers_a).json()
            assert c1_detail["title"] == "梳理「高并发订单中心」"
            assert c1_detail["title_locked"] is False

            # 拒绝卡片以释放对话输入
            client.post(
                f"/api/conversations/{c1_id}/turns/{turn_1}/decisions",
                headers=headers_a,
                json={"decisions": [{"card_id": card_1["card_id"], "decision": "reject"}]},
            )

            # 用户手动重命名后锁定标题，后续继续发消息绝不覆盖
            ren = client.patch(
                f"/api/conversations/{c1_id}",
                headers=headers_a,
                json={"title": "我的专属命名对话"},
            )
            assert ren.status_code == 200
            assert ren.json()["title_locked"] is True

            client.post(f"/api/conversations/{c1_id}/messages", headers=headers_a, json={"content": "继续补充细节"})
            with client.stream("GET", f"/api/conversations/{c1_id}/events", headers=headers_a) as s1b:
                s1b.read()
            assert client.get(f"/api/conversations/{c1_id}", headers=headers_a).json()["title"] == "我的专属命名对话"

            # 对话 2：首条消息自动清洗「请帮我」等指令前缀生成简洁中文标题
            c2_id = client.post("/api/conversations", headers=headers_a, json={}).json()["id"]
            client.post(
                f"/api/conversations/{c2_id}/messages",
                headers=headers_a,
                json={"content": "请帮我梳理微服务网关限流重构经历"},
            )
            with client.stream("GET", f"/api/conversations/{c2_id}/events", headers=headers_a) as s2:
                s2.read()
            c2_detail = client.get(f"/api/conversations/{c2_id}", headers=headers_a).json()
            assert c2_detail["title"] == "梳理微服务网关限流重构经历"

            # 列表按 updated_at 倒序排列：最新更新的 c2 在前
            listed = client.get("/api/conversations", headers=headers_a).json()
            assert [item["id"] for item in listed] == [c2_id, c1_id]

            # 关键词搜索
            filtered = client.get("/api/conversations", params={"q": "微服务网关"}, headers=headers_a).json()
            assert [item["id"] for item in filtered] == [c2_id]

            # 跨用户 B 隔离（404）与删除清理
            assert client.get(f"/api/conversations/{c2_id}", headers=headers_b).status_code == 404
            assert client.delete(f"/api/conversations/{c2_id}", headers=headers_b).status_code == 404
            assert client.delete(f"/api/conversations/{c2_id}", headers=headers_a).status_code == 204
            assert [item["id"] for item in client.get("/api/conversations", headers=headers_a).json()] == [c1_id]
    finally:
        reset_engine_config()


def test_personal_model_config_propagation_and_zero_persistence_even_on_error(caplog):
    """验证自备模型配置在发消息与自动续跑均生效，且即使下游报错也不在 DB/事件/日志泄露 API Key。"""
    caplog.set_level(logging.DEBUG)
    personal_key = "sk-personal-secret-8888"
    captured_configs: list[tuple[str, str, str | None, str | None]] = []

    def inspect_and_maybe_fail_model(cfg: RuntimeModelConfig) -> FunctionModel:
        captured_configs.append((cfg.provider, cfg.model, cfg.base_url, cfg.api_key))

        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            if cfg.model == "broken-model":
                raise RuntimeError(f"401 Unauthorized for api_key={personal_key} at {cfg.base_url}")
            if not returns:
                yield {
                    0: DeltaToolCall(
                        name="propose_experience_group",
                        json_args=json.dumps({"operation": "create", "name": "个人模型验证分组", "type": "project"}, ensure_ascii=False),
                        tool_call_id="c_personal_1",
                    )
                }
                return
            yield "已完成。"

        return FunctionModel(stream_function=stream_turn, model_name=cfg.model)

    configure_engine(model_factory=inspect_and_maybe_fail_model)
    try:
        with TestClient(app) as client:
            headers = _register_user(client, "personal_cfg@example.com")
            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]

            model_cfg_ok = {
                "provider": "openai-compatible",
                "model": "qwen-max",
                "api_key": personal_key,
                "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
            }
            r1 = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "创建一条项目分组", "model_config": model_cfg_ok},
            )
            assert r1.status_code == 202
            turn_1 = r1.json()["turn_id"]
            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as s1:
                ev1 = _parse_sse(s1.read().decode("utf-8"))
            card_1 = next(p for _, n, p in ev1 if n == "proposal")

            # 提交 feedback 触发自动续跑，并携带个人模型配置
            model_cfg_broken = {
                "provider": "openai-compatible",
                "model": "broken-model",
                "api_key": personal_key,
                "base_url": "https://invalid-endpoint.example.com/v1",
            }
            dec = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_1}/decisions",
                headers=headers,
                json={
                    "decisions": [{"card_id": card_1["card_id"], "decision": "feedback", "feedback": "改个名字"}],
                    "model_config": model_cfg_broken,
                },
            )
            assert dec.status_code == 200
            assert dec.json()["auto_continued"] is True
            last_seq_1 = ev1[-1][0]

            with client.stream("GET", f"/api/conversations/{conv_id}/events?after_seq={last_seq_1}", headers=headers) as s2:
                raw_err_sse = s2.read().decode("utf-8")

            # 两次调用均真实收到请求级自备配置（包含 base_url、model、provider 与临时 api_key）
            assert captured_configs == [
                ("openai-compatible", "qwen-max", "https://dashscope.aliyuncs.com/compatible-mode/v1", personal_key),
                ("openai-compatible", "broken-model", "https://invalid-endpoint.example.com/v1", personal_key),
            ]
            # 错误 SSE 事件已结构化且脱敏，绝不泄露个人 API Key
            err_events = [p for _, n, p in _parse_sse(raw_err_sse) if n == "error"]
            assert len(err_events) == 1
            assert err_events[0]["code"] == "auth_failed"
            assert "[REDACTED]" in err_events[0]["detail"]
            assert personal_key not in raw_err_sse

            # 逐表检查数据库全部相关表与 caplog 均零出现个人 API Key
            with SessionLocal() as db:
                for conv in db.query(Conversation).all():
                    assert personal_key not in conv.messages_json
                    assert personal_key not in conv.title
                for ev in db.query(ConversationEvent).all():
                    assert personal_key not in json.dumps(ev.payload, ensure_ascii=False)
                for grp in db.query(ExperienceGroup).all():
                    assert personal_key not in (grp.name or "") + (grp.description or "")
                for wc in db.query(WorkContent).all():
                    assert personal_key not in (wc.title or "") + (wc.detailed_record or "")
                for hl in db.query(ResumeDescription).all():
                    assert personal_key not in (hl.label or "") + (hl.content or "")
            assert personal_key not in caplog.text
    finally:
        reset_engine_config()


def test_default_model_upgraded_and_model_defaults_endpoint(monkeypatch):
    """验证默认模型升级为 deepseek-v4.1-flash 及 GET /api/conversations/model-defaults 脱敏返回。"""
    assert DEFAULT_SYSTEM_MODEL == "deepseek-v4.1-flash"
    assert "deepseek:deepseek-v4.1-flash" in MODEL_CAPABILITIES
    assert MODEL_CAPABILITIES["deepseek:deepseek-v4.1-flash"].tool_call is True

    monkeypatch.delenv("AGENT_DEFAULT_PROVIDER", raising=False)
    monkeypatch.delenv("AGENT_DEFAULT_MODEL", raising=False)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_BASE_URL", raising=False)

    cfg = resolve_runtime_model_config(require_api_key=False)
    assert (cfg.provider, cfg.model, cfg.api_key) == ("deepseek", "deepseek-v4.1-flash", None)

    with TestClient(app) as client:
        # 未登录返回 401
        assert client.get("/api/conversations/model-defaults").status_code == 401
        headers = _register_user(client, "defaults@example.com")

        # 未配置密钥时 configured=False
        resp_unconfigured = client.get("/api/conversations/model-defaults", headers=headers)
        assert resp_unconfigured.status_code == 200
        assert resp_unconfigured.json() == {
            "provider": "deepseek",
            "model": "deepseek-v4.1-flash",
            "configured": False,
        }

        # 配置密钥与 base_url 后 configured=True 且响应绝不泄露密钥或地址
        secret_server_key = "sk-server-deepseek-secret"
        monkeypatch.setenv("DEEPSEEK_API_KEY", secret_server_key)
        monkeypatch.setenv("DEEPSEEK_BASE_URL", "https://internal.deepseek.example.com")

        resp_configured = client.get("/api/conversations/model-defaults", headers=headers)
        assert resp_configured.status_code == 200
        assert resp_configured.json() == {
            "provider": "deepseek",
            "model": "deepseek-v4.1-flash",
            "configured": True,
        }
        assert secret_server_key not in resp_configured.text
        assert "internal.deepseek.example.com" not in resp_configured.text


def test_fetch_provider_models_fallback_sanitization_and_zero_leak(monkeypatch, caplog):
    """验证 POST /api/conversations/models 解析、404 自动回退 /v1/models、401/异常脱敏及零落盘。"""
    caplog.set_level(logging.DEBUG)
    custom_key = "sk-fetch-models-secret-777"
    seen_requests: list[tuple[str, str | None]] = []
    real_async_client = httpx.AsyncClient

    def make_client_factory(handler):
        def _factory(*args, **kwargs):
            return real_async_client(transport=httpx.MockTransport(handler), timeout=kwargs.get("timeout", 15.0))

        return _factory

    with TestClient(app) as client:
        assert client.post("/api/conversations/models", json={"base_url": "https://api.example.com", "api_key": "k"}).status_code == 401
        headers = _register_user(client, "fetch_models@example.com")

        # 非法 URL 协议校验返回 422
        bad_url = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "ftp://invalid.example.com", "api_key": custom_key},
        )
        assert bad_url.status_code == 422

        # Case 1: 直接请求 {base_url}/models 成功并去重排序
        def handle_direct(request: httpx.Request) -> httpx.Response:
            seen_requests.append((str(request.url), request.headers.get("Authorization")))
            return httpx.Response(
                200,
                json={"data": [{"id": "qwen-max"}, {"id": "qwen-plus"}, {"id": "qwen-max"}, {"id": " "}]},
            )

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_direct))
        ok_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1/", "api_key": custom_key},
        )
        assert ok_resp.status_code == 200
        assert ok_resp.json() == {
            "models": ["qwen-max", "qwen-plus"],
            "resolved_base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        }
        assert seen_requests[-1] == (
            "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
            f"Bearer {custom_key}",
        )

        # Case 1b: 误贴 /chat/completions 后缀时自动剥离规范化
        stripped_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions", "api_key": custom_key},
        )
        assert stripped_resp.status_code == 200
        assert stripped_resp.json()["resolved_base_url"] == "https://dashscope.aliyuncs.com/compatible-mode/v1"
        assert seen_requests[-1][0] == "https://dashscope.aliyuncs.com/compatible-mode/v1/models"

        # Case 2: base_url 不以 /v1 结尾且 /models 返回 404 时自动回退 /v1/models 并回传 resolved_base_url
        seen_requests.clear()

        def handle_fallback(request: httpx.Request) -> httpx.Response:
            seen_requests.append((str(request.url), request.headers.get("Authorization")))
            if str(request.url).endswith("/v1/models"):
                return httpx.Response(200, json={"data": [{"id": "gpt-4o"}, {"id": "gpt-4o-mini"}]})
            return httpx.Response(404, json={"error": {"message": "Not Found"}})

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_fallback))
        fb_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "https://proxy.example.com", "api_key": custom_key},
        )
        assert fb_resp.status_code == 200
        assert fb_resp.json() == {
            "models": ["gpt-4o", "gpt-4o-mini"],
            "resolved_base_url": "https://proxy.example.com/v1",
        }
        assert [url for url, _ in seen_requests] == [
            "https://proxy.example.com/models",
            "https://proxy.example.com/v1/models",
        ]

        # Case 2b: 上游返回 HTML 错误页时转为友好提示而非原样暴露 HTML 源码
        def handle_html_502(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                502,
                text="<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1></body></html>",
                headers={"content-type": "text/html"},
            )

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_html_502))
        html_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "https://proxy.example.com/v1", "api_key": custom_key},
        )
        assert html_resp.status_code == 502
        assert "<html>" not in html_resp.text
        assert "网页响应" in html_resp.text

        # Case 3: 上游 401 与含密钥的 500/网络异常均严格脱敏，绝不泄露 custom_key
        def handle_401(request: httpx.Request) -> httpx.Response:
            return httpx.Response(401, json={"error": {"message": f"invalid token {custom_key}"}})

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_401))
        unauth_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "https://proxy.example.com/v1", "api_key": custom_key},
        )
        assert unauth_resp.status_code == 400
        assert custom_key not in unauth_resp.text

        def handle_500(request: httpx.Request) -> httpx.Response:
            return httpx.Response(500, json={"error": {"message": f"upstream failure with {custom_key}"}})

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_500))
        err_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "https://proxy.example.com/v1", "api_key": custom_key},
        )
        assert err_resp.status_code == 502
        assert "[REDACTED]" in err_resp.text
        assert custom_key not in err_resp.text

        def handle_conn_err(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError(f"failed connecting with {custom_key}", request=request)

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_conn_err))
        conn_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"base_url": "https://proxy.example.com/v1", "api_key": custom_key},
        )
        assert conn_resp.status_code == 502
        assert "[REDACTED]" in conn_resp.text
        assert custom_key not in conn_resp.text

        # 全库表与日志均零出现 custom_key
        with SessionLocal() as db:
            assert db.query(Conversation).count() == 0
            assert db.query(ConversationEvent).count() == 0
            assert db.query(ExperienceGroup).count() == 0
            assert db.query(WorkContent).count() == 0
            assert db.query(ResumeDescription).count() == 0
        assert custom_key not in caplog.text


def test_multiprotocol_fetch_models_connection_probe_and_context_window(monkeypatch, caplog):
    """验证 Anthropic/Google 协议拉取模型、真实连通性探测接口及用户自填 context_window 按百分比驱动压缩。"""
    caplog.set_level(logging.DEBUG)
    secret_key = "sk-probe-secret-9999"
    real_async_client = httpx.AsyncClient
    seen_headers: list[dict[str, str]] = []

    def make_client_factory(handler):
        def _factory(*args, **kwargs):
            return real_async_client(transport=httpx.MockTransport(handler), timeout=kwargs.get("timeout", 15.0))

        return _factory

    # 验证 context_window 传入压缩器时绑定到 65% / 80% 两个官方能力
    from app.agent_history import default_history_compactor

    compactor = default_history_compactor(context_window=200_000)
    caps = compactor.build_capabilities()
    clear_cap, window_cap = caps[1], caps[2]
    assert clear_cap.context_window == 200_000
    assert clear_cap.max_fraction == 0.65
    assert window_cap.context_window == 200_000
    assert window_cap.max_fraction == 0.80

    with TestClient(app) as client:
        headers = _register_user(client, "multi_proto@example.com")

        # 1. Anthropic 协议：可留空 base_url，使用 x-api-key + anthropic-version
        def handle_anthropic(request: httpx.Request) -> httpx.Response:
            seen_headers.append(dict(request.headers))
            assert str(request.url) == "https://api.anthropic.com/v1/models"
            assert request.headers.get("x-api-key") == secret_key
            assert request.headers.get("anthropic-version") == "2023-06-01"
            return httpx.Response(200, json={"data": [{"id": "claude-sonnet-4-5"}, {"id": "claude-haiku-4-5"}]})

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_anthropic))
        ant_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"provider": "anthropic", "api_key": secret_key},
        )
        assert ant_resp.status_code == 200
        assert ant_resp.json()["models"] == ["claude-haiku-4-5", "claude-sonnet-4-5"]
        assert ant_resp.json()["resolved_base_url"] == "https://api.anthropic.com"

        # 2. Google Gemini 协议：过滤支持 generateContent 且剥离 models/ 前缀
        def handle_google(request: httpx.Request) -> httpx.Response:
            assert str(request.url) == "https://generativelanguage.googleapis.com/v1beta/models"
            assert request.headers.get("x-goog-api-key") == secret_key
            assert secret_key not in str(request.url)
            return httpx.Response(
                200,
                json={
                    "models": [
                        {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/text-embedding-004", "supportedGenerationMethods": ["embedContent"]},
                    ]
                },
            )

        monkeypatch.setattr("app.conversation_service.httpx.AsyncClient", make_client_factory(handle_google))
        gg_resp = client.post(
            "/api/conversations/models",
            headers=headers,
            json={"provider": "google", "api_key": secret_key},
        )
        assert gg_resp.status_code == 200
        assert gg_resp.json()["models"] == ["gemini-2.5-flash"]

        # 3. POST /api/conversations/models/test 真实探测链路（成功 & 失败脱敏）
        probed_cfgs: list[RuntimeModelConfig] = []

        def probe_mock_factory(cfg: RuntimeModelConfig) -> FunctionModel:
            probed_cfgs.append(cfg)

            def sync_probe(messages: list[ModelMessage], info: AgentInfo):
                from pydantic_ai.messages import ModelResponse, TextPart

                if cfg.model == "bad-model":
                    raise RuntimeError(f"401 Unauthorized for key={secret_key}")
                return ModelResponse(parts=[TextPart(content="OK")])

            return FunctionModel(sync_probe, model_name=cfg.model)

        configure_engine(model_factory=probe_mock_factory)
        try:
            ok_probe = client.post(
                "/api/conversations/models/test",
                headers=headers,
                json={
                    "provider": "openai-compatible",
                    "base_url": "https://api.example.com/v1/chat/completions",
                    "api_key": secret_key,
                    "model": "gpt-4.1-mini",
                },
            )
            assert ok_probe.status_code == 200
            body = ok_probe.json()
            assert body["ok"] is True
            assert body["latency_ms"] >= 1
            assert body["reply_preview"] == "OK"
            assert body["resolved_base_url"] == "https://api.example.com/v1"
            assert probed_cfgs[-1].base_url == "https://api.example.com/v1"

            bad_probe = client.post(
                "/api/conversations/models/test",
                headers=headers,
                json={
                    "provider": "openai-compatible",
                    "base_url": "https://api.example.com/v1",
                    "api_key": secret_key,
                    "model": "bad-model",
                },
            )
            assert bad_probe.status_code == 400
            assert secret_key not in bad_probe.text
            assert secret_key not in caplog.text
        finally:
            reset_engine_config()

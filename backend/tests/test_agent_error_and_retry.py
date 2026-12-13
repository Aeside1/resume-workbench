"""结构化错误诊断、伪装 200 上游错误拦截、自动重试与 /retry 接口集成测试。"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator

from fastapi.testclient import TestClient
from pydantic_ai import ModelMessage, ModelMessagesTypeAdapter, ModelRequest, ToolReturnPart, UserPromptPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel

from app.agent_contracts import RuntimeModelConfig
from app.agent_engine import configure_engine, reset_engine_config
from app.agent_errors import detect_masked_upstream_error, is_potential_masked_error_prefix
from app.database import SessionLocal
from app.main import app
from app.models import Conversation


def _register_user(client: TestClient, email: str) -> dict[str, str]:
    resp = client.post("/api/auth/register", json={"email": email, "password": "correct horse battery staple"})
    assert resp.status_code == 201
    return {"Authorization": f"Bearer {resp.json()['token']}"}


def _parse_sse(raw_text: str) -> list[tuple[int, str, dict]]:
    items: list[tuple[int, str, dict]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_id = 0
        ev_name = ""
        ev_data = ""
        for line in block.splitlines():
            if line.startswith("id: "):
                ev_id = int(line.removeprefix("id: ").strip())
            elif line.startswith("event: "):
                ev_name = line.removeprefix("event: ").strip()
            elif line.startswith("data: "):
                ev_data = line.removeprefix("data: ").strip()
        if ev_name and ev_data:
            items.append((ev_id, ev_name, json.loads(ev_data)))
    return items


def test_masked_upstream_error_detection_and_prefix_buffer_rules() -> None:
    """验证伪装 200 上游错误识别准确且不误伤正常回复。"""
    assert detect_masked_upstream_error("\n[上游错误] AI服务异常") == "[上游错误] AI服务异常"
    assert detect_masked_upstream_error("[Upstream Error] gateway timeout") == "[Upstream Error] gateway timeout"
    assert detect_masked_upstream_error("这是正常回复，里面提到了[上游错误]只是举例") is None
    assert is_potential_masked_error_prefix("\n[上游") is True
    assert is_potential_masked_error_prefix("已帮你整理好经历分组") is False


def test_masked_upstream_error_auto_retries_and_recovers_cleanly() -> None:
    """验证首次遇到伪装 200 上游错误时自动重试成功，不发出脏文本且不污染历史。"""
    attempts = 0

    def flaky_model(cfg: RuntimeModelConfig) -> FunctionModel:
        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str]:
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                yield "\n[上游错误] AI服务异常"
                return
            yield "重试后成功整理回复。"

        return FunctionModel(stream_function=stream_turn, model_name="flaky-mock")

    configure_engine(model_factory=flaky_model, max_retries=2, retry_backoff_seconds=0.0)
    try:
        with TestClient(app) as client:
            headers = _register_user(client, "retry_recover@example.com")
            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]
            r1 = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "帮我梳理这段后端实习"},
            )
            assert r1.status_code == 202
            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as stream:
                events = _parse_sse(stream.read().decode("utf-8"))

            assert attempts == 2
            assert not any(name == "error" for _, name, _ in events)
            deltas = "".join(p["delta"] for _, n, p in events if n == "text_delta")
            assert "[上游错误]" not in deltas
            assert "重试后成功整理回复。" in deltas
    finally:
        reset_engine_config()


def test_masked_error_exhausted_emits_structured_error_without_polluting_history_and_manual_retry_works() -> None:
    """验证重试耗尽后输出规范结构化 error、不污染 messages_json，且用户切换模型后可一键 /retry 恢复。"""
    seen_models: list[str] = []

    def switching_model(cfg: RuntimeModelConfig) -> FunctionModel:
        seen_models.append(cfg.model)

        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str]:
            if cfg.model == "bad-channel-model":
                yield "\n[上游错误] AI服务异常"
                return
            yield f"已使用新模型 {cfg.model} 成功恢复回复。"

        return FunctionModel(stream_function=stream_turn, model_name=cfg.model)

    configure_engine(model_factory=switching_model, max_retries=1, retry_backoff_seconds=0.0)
    try:
        with TestClient(app) as client:
            headers = _register_user(client, "structured_error@example.com")
            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]

            r1 = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={
                    "content": "请帮我导入这段经历",
                    "model_config": {
                        "provider": "openai-compatible",
                        "model": "bad-channel-model",
                        "api_key": "sk-secret-do-not-leak-99999",
                        "base_url": "https://example.invalid/v1",
                    },
                },
            )
            assert r1.status_code == 202
            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as s1:
                ev1 = _parse_sse(s1.read().decode("utf-8"))

            # 自动重试 1 次（共 2 次尝试）后输出结构化 error，且未发送伪装错误正文
            assert seen_models == ["bad-channel-model", "bad-channel-model"]
            assert not any(n == "text_delta" for _, n, _ in ev1)
            err_events = [p for _, n, p in ev1 if n == "error"]
            assert len(err_events) == 1
            err = err_events[0]
            assert err["code"] == "upstream_masked_error"
            assert err["title"] == "上游模型服务返回异常"
            assert err["retryable"] is True
            assert err["replace_assistant_text"] is True
            assert err["meta"]["model"] == "bad-channel-model"
            assert err["meta"]["attempts"] == 2
            assert "sk-secret-do-not-leak-99999" not in json.dumps(err, ensure_ascii=False)

            # 失败轮次绝不污染 messages_json
            with SessionLocal() as db:
                conv = db.get(Conversation, conv_id)
                assert conv is not None
                assert conv.status == "error"
                assert conv.messages_json == "[]"

            # 用户切换新模型点击 /retry，不重复产生 user_message 气泡且成功恢复
            last_seq = ev1[-1][0]
            retry_resp = client.post(
                f"/api/conversations/{conv_id}/retry",
                headers=headers,
                json={
                    "model_config": {
                        "provider": "openai-compatible",
                        "model": "healthy-model",
                        "api_key": "sk-healthy-key-88888",
                        "base_url": "https://example.invalid/v1",
                    }
                },
            )
            assert retry_resp.status_code == 202
            with client.stream(
                "GET", f"/api/conversations/{conv_id}/events?after_seq={last_seq}", headers=headers
            ) as s2:
                ev2 = _parse_sse(s2.read().decode("utf-8"))

            assert any(n == "turn_end" for _, n, _ in ev2)
            assert "已使用新模型 healthy-model 成功恢复回复。" in "".join(
                p["delta"] for _, n, p in ev2 if n == "text_delta"
            )
            detail = client.get(f"/api/conversations/{conv_id}", headers=headers).json()
            assert detail["status"] == "idle"
            # 整场对话只有最初 1 条 user_message，重试未产生重复气泡
            user_msgs = [e for e in detail["events"] if e["event_type"] == "user_message"]
            assert len(user_msgs) == 1

            # 成功后再次调用 /retry 应返回 409
            retry_again = client.post(f"/api/conversations/{conv_id}/retry", headers=headers, json={})
            assert retry_again.status_code == 409
    finally:
        reset_engine_config()


def test_retry_supports_failed_auto_continuation_turn_after_card_confirm() -> None:
    """验证卡片确认后的自动续跑轮次失败时，/retry 能准确还原续跑上下文并完成收尾。"""
    fail_once = True

    def cont_retry_model(cfg: RuntimeModelConfig) -> FunctionModel:
        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            nonlocal fail_once
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            latest_user = next(
                (p.content for p in reversed(last_req.parts) if isinstance(p, UserPromptPart) and isinstance(p.content, str)),
                "",
            )
            if "用户已提交本轮确认卡片的全部决定" in latest_user:
                if fail_once:
                    fail_once = False
                    yield "\n[上游错误] AI服务异常"
                    return
                yield "自动续跑重试成功，经历分组已落库。"
                return

            if not returns:
                yield {
                    0: DeltaToolCall(
                        name="propose_experience_group",
                        json_args=json.dumps(
                            {"operation": "create", "name": "星辰科技 · 后端实习", "type": "internship"},
                            ensure_ascii=False,
                        ),
                        tool_call_id="c_retry_grp",
                    )
                }
                return
            yield "请确认新建经历分组。"

        return FunctionModel(stream_function=stream_turn, model_name="cont-retry-mock")

    configure_engine(model_factory=cont_retry_model, max_retries=0, retry_backoff_seconds=0.0)
    try:
        with TestClient(app) as client:
            headers = _register_user(client, "cont_retry@example.com")
            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]
            r1 = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "帮我新建星辰科技实习"},
            )
            turn_1 = r1.json()["turn_id"]
            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as s1:
                ev1 = _parse_sse(s1.read().decode("utf-8"))
            card = next(p for _, n, p in ev1 if n == "proposal")

            dec = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_1}/decisions",
                headers=headers,
                json={"decisions": [{"card_id": card["card_id"], "decision": "confirm"}]},
            )
            assert dec.status_code == 200
            assert dec.json()["auto_continued"] is True

            last_seq_1 = ev1[-1][0]
            with client.stream(
                "GET", f"/api/conversations/{conv_id}/events?after_seq={last_seq_1}", headers=headers
            ) as s2:
                ev2 = _parse_sse(s2.read().decode("utf-8"))
            assert any(n == "error" for _, n, _ in ev2)

            last_seq_2 = ev2[-1][0]
            retry_resp = client.post(f"/api/conversations/{conv_id}/retry", headers=headers, json={})
            assert retry_resp.status_code == 202
            with client.stream(
                "GET", f"/api/conversations/{conv_id}/events?after_seq={last_seq_2}", headers=headers
            ) as s3:
                ev3 = _parse_sse(s3.read().decode("utf-8"))
            assert any(n == "turn_end" for _, n, _ in ev3)
            assert "自动续跑重试成功" in "".join(p["delta"] for _, n, p in ev3 if n == "text_delta")

            with SessionLocal() as db:
                conv = db.get(Conversation, conv_id)
                assert conv is not None
                msgs = ModelMessagesTypeAdapter.validate_json(conv.messages_json)
                assert not any("[上游错误]" in str(m) for m in msgs)
    finally:
        reset_engine_config()


def test_classify_error_with_pending_cards_does_not_mislead_retry():
    """出错前已产出待确认卡片时，提示语必须引导处理卡片，不再提示点击不存在的重试按钮。"""
    from app.agent_contracts import RuntimeModelConfig
    from app.agent_errors import classify_agent_error

    cfg = RuntimeModelConfig(
        provider="deepseek",
        model="deepseek-v4.1-flash",
        api_key="sk-test-secret",
        base_url="https://api.example.com/v1",
    )
    err = classify_agent_error(
        RuntimeError("status_code: 400 invalid_request_error"),
        cfg,
        attempts=1,
        has_pending_cards=True,
    )
    assert err.retryable is False
    assert "待确认卡片" in err.hint
    assert "可点击「重试" not in err.hint

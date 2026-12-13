"""测试切口 2：ProcessHistory + pydantic-ai-harness 官方压缩边界与数据库事件完整无损验证。"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime, timezone
import json

from fastapi.testclient import TestClient
from pydantic_ai import (
    ModelMessage,
    ModelMessagesTypeAdapter,
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, FunctionModel

from app.agent_engine import configure_engine, reset_engine_config
from app.agent_history import CompactionPolicy, OfficialHarnessHistoryCompactor
from app.database import SessionLocal
from app.main import app
from app.models import Conversation, ConversationEvent


def _register_and_auth(client: TestClient, email: str = "compaction@example.com") -> tuple[dict[str, str], int]:
    resp = client.post("/api/auth/register", json={"email": email, "password": "correct horse battery staple"})
    assert resp.status_code == 201
    body = resp.json()
    return {"Authorization": f"Bearer {body['token']}"}, body["user"]["id"]


def _parse_sse(raw_text: str) -> list[tuple[str, dict]]:
    items: list[tuple[str, dict]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_name = ""
        ev_data = ""
        for line in block.splitlines():
            if line.startswith("event: "):
                ev_name = line.removeprefix("event: ").strip()
            elif line.startswith("data: "):
                ev_data = line.removeprefix("data: ").strip()
        if ev_name and ev_data:
            items.append((ev_name, json.loads(ev_data)))
    return items


def _build_four_turn_history() -> list[ModelMessage]:
    ts = datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc)
    history: list[ModelMessage] = []
    for idx in range(4):
        call_id = f"hist_call_{idx}"
        history.append(ModelRequest(parts=[UserPromptPart(content=f"整理第 {idx} 段经历")], timestamp=ts))
        history.append(
            ModelResponse(
                parts=[ToolCallPart(tool_name="find_experience_assets", args={"keyword": f"k{idx}"}, tool_call_id=call_id)],
                timestamp=ts,
            )
        )
        history.append(
            ModelRequest(
                parts=[
                    ToolReturnPart(
                        tool_name="find_experience_assets",
                        content=f"原始资产正文-{idx}-" + ("X" * 350),
                        tool_call_id=call_id,
                    )
                ],
                timestamp=ts,
            )
        )
        history.append(ModelResponse(parts=[TextPart(content=f"第 {idx} 轮回复建议")], timestamp=ts))
    return history


def _seed_historical_events(conversation_id: int) -> list[tuple[int, str]]:
    """向数据库写入不可变的既有事件记录（用户消息、工具步骤、提案卡片、结束事件）。"""
    seeded_summary: list[tuple[int, str]] = []
    with SessionLocal() as db:
        seq = 1
        for idx in range(4):
            turn_id = f"seed_turn_{idx}"
            events = [
                ConversationEvent(
                    conversation_id=conversation_id,
                    seq=seq,
                    turn_id=turn_id,
                    event_type="user_message",
                    payload={"turn_id": turn_id, "content": f"整理第 {idx} 段经历", "context_refs": []},
                ),
                ConversationEvent(
                    conversation_id=conversation_id,
                    seq=seq + 1,
                    turn_id=turn_id,
                    event_type="step",
                    payload={"turn_id": turn_id, "phase": "tool_call", "tool_name": "find_experience_assets"},
                ),
                ConversationEvent(
                    conversation_id=conversation_id,
                    seq=seq + 2,
                    turn_id=turn_id,
                    event_type="proposal",
                    payload={
                        "card_id": f"{turn_id}_card_1",
                        "turn_id": turn_id,
                        "operation": "create",
                        "target_level": "resume_highlight",
                        "path_names": ["星河科技", f"任务{idx}"],
                        "proposed_payload": {"label": f"亮点{idx}", "content": f"完整保留的提案内容-{idx}"},
                        "status": "applied",
                    },
                ),
            ]
            for ev in events:
                db.add(ev)
                seeded_summary.append((ev.seq, ev.event_type))
            seq += 3
        db.commit()
    return seeded_summary


def test_compaction_preserves_tool_pairs_and_db_events_intact():
    """验证官方压缩仅裁剪模型窗口、保证工具配对完整，且绝不删改数据库历史与事件表。"""
    history = _build_four_turn_history()
    observed_windows: list[list[ModelMessage]] = []

    async def inspect_stream(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str]:
        observed_windows.append(list(messages))
        yield "已完成第五轮上下文接续输出。"

    try:
        with TestClient(app) as client:
            headers, _ = _register_and_auth(client)
            create_resp = client.post("/api/conversations", headers=headers, json={"title": "长对话压缩测试"})
            assert create_resp.status_code == 201
            conv_id = create_resp.json()["id"]

            # 写入 4 轮历史 messages_json 与 12 条历史事件
            with SessionLocal() as db:
                conv = db.get(Conversation, conv_id)
                assert conv is not None
                conv.messages_json = ModelMessagesTypeAdapter.dump_json(history).decode("utf-8")
                db.commit()
            seeded_events = _seed_historical_events(conv_id)
            assert len(seeded_events) == 12

            # Case 1: 触发 SlidingWindowCompaction + ClearToolResults 组合窗口压缩
            configure_engine(
                model_factory=lambda _cfg: FunctionModel(stream_function=inspect_stream),
                compactor_factory=lambda: OfficialHarnessHistoryCompactor(
                    CompactionPolicy(
                        clear_max_messages=6,
                        clear_keep_pairs=1,
                        window_max_messages=8,
                        window_keep_messages=3,
                        preserve_first_user_message=True,
                    )
                ),
            )
            send_resp = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "继续整理第 5 轮亮点"},
            )
            assert send_resp.status_code == 202

            with client.stream("GET", f"/api/conversations/{conv_id}/events?after_seq=12", headers=headers) as sse_resp:
                assert sse_resp.status_code == 200
                sse_events = _parse_sse(sse_resp.read().decode("utf-8"))
            assert any(name == "turn_end" for name, _ in sse_events)

            # 模型实际收到的请求窗口已被裁剪，且首条用户消息保留
            assert len(observed_windows) == 1
            window = observed_windows[0]
            assert len(window) < len(history)
            assert any(isinstance(p, UserPromptPart) and p.content == "整理第 0 段经历" for p in window[0].parts)

            # 窗口内每个 ToolReturnPart 均有前置 ToolCallPart 严格配对
            seen_call_ids: set[str] = set()
            for msg in window:
                for part in msg.parts:
                    if isinstance(part, ToolCallPart):
                        seen_call_ids.add(part.tool_call_id)
                    elif isinstance(part, ToolReturnPart):
                        assert part.tool_call_id in seen_call_ids, f"检测到孤立 ToolReturnPart: {part.tool_call_id}"

            # 数据库 conversation_events 中的 12 条早期历史事件完整无损
            detail_resp = client.get(f"/api/conversations/{conv_id}", headers=headers)
            assert detail_resp.status_code == 200
            all_events = detail_resp.json()["events"]
            assert [(ev["seq"], ev["event_type"]) for ev in all_events[:12]] == seeded_events
            assert all_events[2]["payload"]["proposed_payload"]["content"] == "完整保留的提案内容-0"

            # 数据库 conversations.messages_json 保留全量 18 条消息及原始未清空工具返回体
            with SessionLocal() as db:
                conv = db.get(Conversation, conv_id)
                assert conv is not None
                persisted_msgs = ModelMessagesTypeAdapter.validate_json(conv.messages_json)
            assert len(persisted_msgs) == len(history) + 2
            persisted_returns = [p for m in persisted_msgs for p in m.parts if isinstance(p, ToolReturnPart)]
            assert len(persisted_returns) == 4
            assert all(isinstance(p.content, str) and p.content.startswith("原始资产正文-") for p in persisted_returns)

            # Case 2: 仅触发 ClearToolResults 时模型收到占位符，而持久层依然保存原文
            observed_windows.clear()
            configure_engine(
                model_factory=lambda _cfg: FunctionModel(stream_function=inspect_stream),
                compactor_factory=lambda: OfficialHarnessHistoryCompactor(
                    CompactionPolicy(
                        clear_max_messages=6,
                        clear_keep_pairs=1,
                        window_max_messages=100,
                        window_max_tokens=None,
                        window_keep_messages=50,
                    )
                ),
            )
            send_resp_2 = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "再验证一轮 ClearToolResults"},
            )
            assert send_resp_2.status_code == 202
            with client.stream("GET", f"/api/conversations/{conv_id}/events?after_seq=12", headers=headers) as sse_resp_2:
                assert sse_resp_2.status_code == 200
                _parse_sse(sse_resp_2.read().decode("utf-8"))

            cleared_window = observed_windows[-1]
            window_returns = [p for m in cleared_window for p in m.parts if isinstance(p, ToolReturnPart)]
            assert [p.content for p in window_returns[:3]] == ["[tool result cleared]"] * 3
            assert window_returns[3].content.startswith("原始资产正文-3-")

            with SessionLocal() as db:
                conv_after = db.get(Conversation, conv_id)
                assert conv_after is not None
                persisted_after = ModelMessagesTypeAdapter.validate_json(conv_after.messages_json)
            assert len(persisted_after) == len(history) + 4
            assert all(
                isinstance(p.content, str) and p.content.startswith("原始资产正文-")
                for m in persisted_after
                for p in m.parts
                if isinstance(p, ToolReturnPart)
            )
    finally:
        reset_engine_config()


def test_default_compaction_policy_uses_model_window_fractions():
    """验证默认上下文压缩策略按模型窗口比例触发，不设置过短的 40/80 条消息硬上限。"""
    compactor = OfficialHarnessHistoryCompactor()
    caps = compactor.build_capabilities()
    clear_cap, window_cap = caps[1], caps[2]

    assert clear_cap.max_messages is None
    assert clear_cap.max_tokens is None
    assert clear_cap.max_fraction == 0.65
    assert clear_cap.fallback_context_window == 128_000
    assert clear_cap.keep_pairs == 6
    assert clear_cap.min_clear_tokens == 2_000

    assert window_cap.max_messages is None
    assert window_cap.max_tokens is None
    assert window_cap.max_fraction == 0.80
    assert window_cap.fallback_context_window == 128_000
    assert window_cap.keep_messages == 40
    assert window_cap.preserve_first_user_message is True

"""测试切口 1：对话管理、读写/提案工具、SSE 续传、三分支整轮事务、守卫与异常保护。"""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator

from fastapi.testclient import TestClient
from pydantic_ai.models.anthropic import AnthropicModel
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.messages import ModelMessage, ModelRequest, ToolReturnPart, UserPromptPart
from pydantic_ai import UsageLimits

from app.agent_contracts import RuntimeModelConfig
from app.agent_engine import WORKBENCH_INSTRUCTIONS, build_protocol_model, configure_engine, reset_engine_config
from app.database import SessionLocal
from app.main import app
from app.models import Conversation, ConversationEvent


def _register_user(client: TestClient, email: str) -> tuple[dict[str, str], int]:
    resp = client.post("/api/auth/register", json={"email": email, "password": "correct horse battery staple"})
    assert resp.status_code == 201
    data = resp.json()
    return {"Authorization": f"Bearer {data['token']}"}, data["user"]["id"]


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


def _seed_assets(client: TestClient, headers: dict[str, str]) -> tuple[dict, dict, dict]:
    g = client.post(
        "/api/experience-groups",
        headers=headers,
        json={"name": "星河科技实习", "type": "internship", "organization": "星河科技"},
    ).json()
    wc = client.post(
        f"/api/experience-groups/{g['id']}/work-contents",
        headers=headers,
        json={"title": "支付对账自动化", "detailed_record": "负责支付对账任务异步分片改造，跑批耗时从 40 分钟降至 3 分钟。"},
    ).json()
    hl = client.post(
        f"/api/work-contents/{wc['id']}/resume-descriptions",
        headers=headers,
        json={"label": "既有亮点", "content": "重构支付对账平台，核对效率提升 90%。"},
    ).json()
    return g, wc, hl


def test_conversation_crud_search_rename_lock_and_cross_user_isolation(monkeypatch):
    """验证对话 CRUD、重命名锁定、关键词搜索、未配密钥 503 与跨用户 404 隔离。"""
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    reset_engine_config()

    with TestClient(app) as client:
        headers_a, _ = _register_user(client, "usera@example.com")
        headers_b, _ = _register_user(client, "userb@example.com")

        # 未配置系统默认模型密钥时，非 Agent 接口照常可用，发消息返回 503
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/experience-groups", headers=headers_a).status_code == 200

        c1 = client.post("/api/conversations", headers=headers_a, json={})
        assert c1.status_code == 201
        conv_id = c1.json()["id"]
        assert c1.json()["title"] == "新对话"

        no_key_resp = client.post(
            f"/api/conversations/{conv_id}/messages",
            headers=headers_a,
            json={"content": "帮我梳理星河科技实习"},
        )
        assert no_key_resp.status_code == 503

        c2 = client.post("/api/conversations", headers=headers_a, json={"title": "后端项目梳理"})
        assert c2.status_code == 201
        assert c2.json()["title_locked"] is True

        # 搜索关键词
        search_resp = client.get("/api/conversations", params={"q": "后端项目"}, headers=headers_a)
        assert search_resp.status_code == 200
        assert [item["id"] for item in search_resp.json()] == [c2.json()["id"]]

        # 重命名并锁定标题
        rename_resp = client.patch(f"/api/conversations/{conv_id}", headers=headers_a, json={"title": "支付对账专题"})
        assert rename_resp.status_code == 200
        assert rename_resp.json()["title"] == "支付对账专题"
        assert rename_resp.json()["title_locked"] is True

        # 跨用户 B 隔离（一律 404）
        assert client.get("/api/conversations", headers=headers_b).json() == []
        assert client.get(f"/api/conversations/{conv_id}", headers=headers_b).status_code == 404
        assert client.patch(f"/api/conversations/{conv_id}", headers=headers_b, json={"title": "篡改"}).status_code == 404
        assert client.post(
            f"/api/conversations/{conv_id}/messages", headers=headers_b, json={"content": "偷窥"}
        ).status_code == 404
        assert client.get(f"/api/conversations/{conv_id}/events", headers=headers_b).status_code == 404
        assert client.delete(f"/api/conversations/{conv_id}", headers=headers_b).status_code == 404

        assert client.delete(f"/api/conversations/{conv_id}", headers=headers_a).status_code == 204
        assert client.get(f"/api/conversations/{conv_id}", headers=headers_a).status_code == 404


def test_agent_read_propose_pending_lock_incomplete_reject_and_three_branch_continuation(caplog):
    """覆盖读写/提案工具、pending 409、残缺提交 422、三分支原子提交、自动续跑、SSE 续传与密钥脱敏。"""
    caplog.set_level(logging.DEBUG)
    secret_key = "sk-ephemeral-user-key-999"
    observed_providers: list[str] = []

    def build_mock_model(cfg: RuntimeModelConfig) -> FunctionModel:
        observed_providers.append(cfg.model_spec)

        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            is_turn_2 = any(
                isinstance(p, UserPromptPart) and isinstance(p.content, str) and "用户已提交本轮确认卡片的全部决定" in p.content
                for m in messages
                if isinstance(m, ModelRequest)
                for p in m.parts
            )

            # 续跑轮次：收到反馈意见后产出一张新卡
            if is_turn_2:
                if not returns:
                    yield {0: DeltaToolCall(name="list_experiences", json_args="{}", tool_call_id="call_list_cont")}
                    return
                if returns[-1].tool_name == "list_experiences":
                    assets = json.loads(returns[-1].content) if isinstance(returns[-1].content, str) else returns[-1].content
                    wc_id = assets[0]["work_contents"][0]["id"]
                    args = {
                        "operation": "create",
                        "work_content_id": wc_id,
                        "label": "业务量化重排版",
                        "content": "主导支付对账异步分片改造，日均 50 万笔交易实现 T+0 零漏账，跑批耗时下降 92%。",
                        "has_next_layer": False,
                    }
                    yield {
                        0: DeltaToolCall(
                            name="propose_resume_highlight",
                            json_args=json.dumps(args, ensure_ascii=False),
                            tool_call_id="call_prop_cont",
                        )
                    }
                    return
                yield "已根据反馈意见重新生成亮点卡片。"
                return

            # 首轮：先读取再提 3 张卡（2 张新建亮点，1 张修改工作内容）
            if not returns:
                yield {0: DeltaToolCall(name="find_experience_assets", json_args='{"keyword": "支付对账"}', tool_call_id="call_find_1")}
                return
            last_tool = returns[-1]
            if last_tool.tool_name == "find_experience_assets":
                matched = json.loads(last_tool.content) if isinstance(last_tool.content, str) else last_tool.content
                wc_id = matched[0]["work_content_id"]
                yield {0: DeltaToolCall(name="read_work_content", json_args=json.dumps({"content_id": wc_id}), tool_call_id="call_read_1")}
                return
            if last_tool.tool_name == "read_work_content":
                detail = json.loads(last_tool.content) if isinstance(last_tool.content, str) else last_tool.content
                wc_id = detail["id"]
                p1 = {
                    "operation": "create",
                    "work_content_id": wc_id,
                    "label": "技术深度版",
                    "content": "重构支付对账任务为异步分片模型，耗时从 40 分钟压至 3 分钟。",
                    "has_next_layer": True,
                }
                p2 = {
                    "operation": "create",
                    "work_content_id": wc_id,
                    "label": "业务结果版",
                    "content": "建立自动化差异对账与告警，保障日均 50 万笔交易零差错。",
                    "has_next_layer": False,
                }
                p3 = {
                    "operation": "update",
                    "target_id": wc_id,
                    "supplementary_notes": "补充并发分片数量与补偿重试机制细节",
                    "has_next_layer": False,
                }
                yield {
                    0: DeltaToolCall(name="propose_resume_highlight", json_args=json.dumps(p1, ensure_ascii=False), tool_call_id="call_p1"),
                    1: DeltaToolCall(name="propose_resume_highlight", json_args=json.dumps(p2, ensure_ascii=False), tool_call_id="call_p2"),
                    2: DeltaToolCall(name="propose_work_content", json_args=json.dumps(p3, ensure_ascii=False), tool_call_id="call_p3"),
                }
                return

            yield "已读取经历并生成 3 条提案卡片，请逐张选择后统一提交。"

        return FunctionModel(stream_function=stream_turn, model_name=cfg.model)

    configure_engine(model_factory=build_mock_model)
    try:
        with TestClient(app) as client:
            headers, _ = _register_user(client, "flow@example.com")
            group, wc, existing_hl = _seed_assets(client, headers)

            conv_resp = client.post("/api/conversations", headers=headers, json={})
            conv_id = conv_resp.json()["id"]

            user_model_cfg = {
                "provider": "anthropic",
                "model": "claude-sonnet-4-5",
                "api_key": secret_key,
                "base_url": "https://proxy.example.com/v1",
            }
            send_resp = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={
                    "content": "帮我根据星河科技支付对账经历生成亮点并补充记录",
                    "context_refs": [{"level": "work_content", "id": wc["id"], "name": wc["title"]}],
                    "model_config": user_model_cfg,
                },
            )
            assert send_resp.status_code == 202
            turn_1_id = send_resp.json()["turn_id"]

            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as sse_resp:
                assert sse_resp.status_code == 200
                raw_sse_1 = sse_resp.read().decode("utf-8")

            assert secret_key not in raw_sse_1
            events_1 = _parse_sse(raw_sse_1)
            proposals_1 = [payload for _, name, payload in events_1 if name == "proposal"]
            assert len(proposals_1) == 3
            c_tech = next(c for c in proposals_1 if c["proposed_payload"].get("label") == "技术深度版")
            c_biz = next(c for c in proposals_1 if c["proposed_payload"].get("label") == "业务结果版")
            c_upd = next(c for c in proposals_1 if c["operation"] == "update")
            assert c_tech["path_names"] == ["星河科技实习", "支付对账自动化", "技术深度版"]
            assert c_upd["before_snapshot"]["title"] == "支付对账自动化"
            assert c_upd["target_version"] is not None

            # 确认前资产表未变
            hls_before = client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json()
            assert [h["id"] for h in hls_before] == [existing_hl["id"]]

            # 存在 pending 卡片时发新消息返回 409
            blocked_send = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "还没决定就想发新消息"},
            )
            assert blocked_send.status_code == 409

            # 残缺提交（少选 1 张）返回 422
            incomplete = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_1_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": c_tech["card_id"], "decision": "confirm"},
                        {"card_id": c_biz["card_id"], "decision": "reject"},
                    ]
                },
            )
            assert incomplete.status_code == 422

            # 反馈为空返回 422
            empty_fb = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_1_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": c_tech["card_id"], "decision": "confirm"},
                        {"card_id": c_biz["card_id"], "decision": "feedback", "feedback": "   "},
                        {"card_id": c_upd["card_id"], "decision": "reject"},
                    ]
                },
            )
            assert empty_fb.status_code == 422

            # 三分支整轮提交并透传临时 model_config 自动续跑
            decision_resp = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_1_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": c_tech["card_id"], "decision": "confirm"},
                        {"card_id": c_biz["card_id"], "decision": "feedback", "feedback": "突出量化百分比"},
                        {"card_id": c_upd["card_id"], "decision": "reject"},
                    ],
                    "model_config": user_model_cfg,
                },
            )
            assert decision_resp.status_code == 200
            dec_body = decision_resp.json()
            assert dec_body["auto_continued"] is True
            turn_2_id = dec_body["next_turn_id"]
            assert turn_2_id is not None

            # 第 1 张 confirm 已落库，第 3 张 reject 未改工作内容
            hls_after = client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json()
            assert [h["label"] for h in hls_after] == ["既有亮点", "技术深度版"]

            # 验证按 after_seq 与 Last-Event-ID 断线续传
            last_seq_turn_1 = events_1[-1][0]
            with client.stream(
                "GET",
                f"/api/conversations/{conv_id}/events",
                params={"after_seq": last_seq_turn_1},
                headers=headers,
            ) as sse_resp_2:
                raw_sse_2 = sse_resp_2.read().decode("utf-8")
            events_2 = _parse_sse(raw_sse_2)
            assert all(seq > last_seq_turn_1 for seq, _, _ in events_2)
            assert [seq for seq, _, _ in events_2] == sorted(seq for seq, _, _ in events_2)
            proposals_2 = [payload for _, name, payload in events_2 if name == "proposal"]
            assert len(proposals_2) == 1
            assert proposals_2[0]["proposed_payload"]["label"] == "业务量化重排版"

            # 测试 Last-Event-ID 头部重连补发最后一条事件之后（空）以及中间事件之后
            mid_seq = events_2[0][0]
            with client.stream(
                "GET",
                f"/api/conversations/{conv_id}/events",
                headers={**headers, "Last-Event-ID": str(mid_seq)},
            ) as sse_resume:
                resumed_events = _parse_sse(sse_resume.read().decode("utf-8"))
            assert [seq for seq, _, _ in resumed_events] == [seq for seq, _, _ in events_2 if seq > mid_seq]

            # 续跑轮全部拒绝 -> 停止等待新消息
            reject_all = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_2_id}/decisions",
                headers=headers,
                json={"decisions": [{"card_id": proposals_2[0]["card_id"], "decision": "reject"}]},
            )
            assert reject_all.status_code == 200
            assert reject_all.json()["auto_continued"] is False
            assert reject_all.json()["status"] == "idle"

            assert observed_providers == ["anthropic:claude-sonnet-4-5", "anthropic:claude-sonnet-4-5"]

            # 断言数据库所有对话/事件表与日志中 API Key 零出现
            with SessionLocal() as db:
                conv_row = db.get(Conversation, conv_id)
                assert conv_row is not None
                assert secret_key not in conv_row.messages_json
                assert conv_row.total_requests >= 2
                assert conv_row.total_tool_calls >= 3
                ev_rows = db.query(ConversationEvent).filter(ConversationEvent.conversation_id == conv_id).all()
                for row in ev_rows:
                    assert secret_key not in json.dumps(row.payload, ensure_ascii=False)
            assert secret_key not in caplog.text
    finally:
        reset_engine_config()


def test_turn_decisions_stale_version_and_plan_reference_guard_rollback():
    """验证版本失效 stale 拒绝覆盖、引用守卫 409 与整轮事务原子回滚。"""

    def mock_cards(cfg: RuntimeModelConfig) -> FunctionModel:
        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            if not returns:
                yield {0: DeltaToolCall(name="find_experience_assets", json_args='{"keyword": "支付对账"}', tool_call_id="c_find")}
                return
            if returns[-1].tool_name == "find_experience_assets":
                matched = json.loads(returns[-1].content) if isinstance(returns[-1].content, str) else returns[-1].content
                wc_id = matched[0]["work_content_id"]
                hl_id = matched[0]["matched_highlights"][0]["id"]
                p_create = {
                    "operation": "create",
                    "work_content_id": wc_id,
                    "label": "原子回滚测试卡",
                    "content": "若同批任一卡冲突，此卡绝不能部分写入。",
                }
                p_update = {
                    "operation": "update",
                    "target_id": wc_id,
                    "title": "被修改后的新标题",
                }
                p_delete = {
                    "operation": "delete",
                    "target_id": hl_id,
                }
                yield {
                    0: DeltaToolCall(name="propose_resume_highlight", json_args=json.dumps(p_create, ensure_ascii=False), tool_call_id="c_create"),
                    1: DeltaToolCall(name="propose_work_content", json_args=json.dumps(p_update, ensure_ascii=False), tool_call_id="c_update"),
                    2: DeltaToolCall(name="propose_resume_highlight", json_args=json.dumps(p_delete, ensure_ascii=False), tool_call_id="c_delete"),
                }
                return
            yield "已生成包含更新与删除的提案。"

        return FunctionModel(stream_function=stream_turn, model_name="mock-guard")

    configure_engine(model_factory=mock_cards)
    try:
        with TestClient(app) as client:
            headers, _ = _register_user(client, "guard@example.com")
            group, wc, hl = _seed_assets(client, headers)

            # 创建简历方案并引用该亮点
            plan = client.post("/api/resume-plans", headers=headers, json={"name": "后端冲刺方案"}).json()
            block = client.post(
                f"/api/resume-plans/{plan['id']}/experience-groups",
                headers=headers,
                json={"experience_group_id": group["id"]},
            ).json()
            item_resp = client.post(
                f"/api/resume-plans/{plan['id']}/items",
                headers=headers,
                json={"block_id": block["id"], "work_content_id": wc["id"], "resume_description_id": hl["id"]},
            )
            assert item_resp.status_code == 201

            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]
            send_resp = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "帮我调整工作内容并删除旧亮点"},
            )
            turn_id = send_resp.json()["turn_id"]
            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as sse_resp:
                events = _parse_sse(sse_resp.read().decode("utf-8"))
            cards = [p for _, name, p in events if name == "proposal"]
            assert len(cards) == 3
            c_create = next(c for c in cards if c["operation"] == "create")
            c_update = next(c for c in cards if c["operation"] == "update")
            c_delete = next(c for c in cards if c["operation"] == "delete")
            assert c_delete["reference_plan_names"] == ["后端冲刺方案"]

            # Case 1: 尝试确认被方案引用的删除卡（连同 c_create 一起 confirm）-> 409 引用守卫且整批回滚
            ref_conflict = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": c_create["card_id"], "decision": "confirm"},
                        {"card_id": c_update["card_id"], "decision": "reject"},
                        {"card_id": c_delete["card_id"], "decision": "confirm"},
                    ]
                },
            )
            assert ref_conflict.status_code == 409
            conflicts = ref_conflict.json()["detail"]["conflicts"]
            assert conflicts[0]["reason"] == "reference_conflict"
            assert conflicts[0]["reference_plan_names"] == ["后端冲刺方案"]
            # 确认 c_create 未产生部分写入
            hls = client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json()
            assert len(hls) == 1

            # Case 2: 页面手动修改工作内容导致 c_update 版本失效 -> 409 stale 且整批回滚
            patch_wc = client.patch(
                f"/api/work-contents/{wc['id']}",
                headers=headers,
                json={"title": "人工在页面刚改过的标题"},
            )
            assert patch_wc.status_code == 200

            stale_resp = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": c_create["card_id"], "decision": "confirm"},
                        {"card_id": c_update["card_id"], "decision": "confirm"},
                        {"card_id": c_delete["card_id"], "decision": "reject"},
                    ]
                },
            )
            assert stale_resp.status_code == 409
            assert stale_resp.json()["detail"]["conflicts"][0]["reason"] == "stale"

            # 页面内容未被覆盖，c_create 也未部分写入
            detail_wc = client.get(f"/api/experience-groups/{group['id']}/work-contents", headers=headers).json()[0]
            assert detail_wc["title"] == "人工在页面刚改过的标题"
            assert len(client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json()) == 1

            # 刷新对话详情可见该卡已标为 stale
            conv_detail = client.get(f"/api/conversations/{conv_id}", headers=headers).json()
            stale_card_view = next(c for c in conv_detail["turns"][0]["cards"] if c["card_id"] == c_update["card_id"])
            assert stale_card_view["status"] == "stale"

            # 把失效卡与删除卡改为 reject，正常卡选 confirm 重新提交 -> 成功写入
            retry_resp = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": c_create["card_id"], "decision": "confirm"},
                        {"card_id": c_update["card_id"], "decision": "reject"},
                        {"card_id": c_delete["card_id"], "decision": "reject"},
                    ]
                },
            )
            assert retry_resp.status_code == 200
            hls_final = client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json()
            assert [h["label"] for h in hls_final] == ["既有亮点", "原子回滚测试卡"]
    finally:
        reset_engine_config()


def test_usage_limits_protection_preserves_partial_results_and_allows_subsequent_turns():
    """验证达到 UsageLimits 异常循环上限时安全中止、保留已产出文本与卡片，且不阻断后续对话。"""

    def looping_model(cfg: RuntimeModelConfig) -> FunctionModel:
        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            user_text = "".join(p.content for p in last_req.parts if isinstance(p, UserPromptPart) and isinstance(p.content, str))
            if "第二轮正常对话" in user_text:
                yield "已恢复正常对话服务。"
                return
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            if not returns:
                yield {
                    0: DeltaToolCall(
                        name="propose_experience_group",
                        json_args=json.dumps({"operation": "create", "name": "先产出的分组", "type": "project"}, ensure_ascii=False),
                        tool_call_id="call_loop_0",
                    )
                }
                return
            # 不断循环调读取工具触发 UsageLimits
            yield {0: DeltaToolCall(name="list_experiences", json_args="{}", tool_call_id=f"call_loop_{len(returns)}")}

        return FunctionModel(stream_function=stream_turn, model_name="loop-mock")

    configure_engine(model_factory=looping_model, usage_limits=UsageLimits(request_limit=2, tool_calls_limit=2))
    try:
        with TestClient(app) as client:
            headers, _ = _register_user(client, "limits@example.com")
            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]
            send_resp = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "开始整理项目"},
            )
            turn_1 = send_resp.json()["turn_id"]

            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as sse_resp:
                events = _parse_sse(sse_resp.read().decode("utf-8"))

            error_events = [payload for _, name, payload in events if name == "error"]
            proposal_events = [payload for _, name, payload in events if name == "proposal"]
            assert len(error_events) == 1
            assert error_events[0]["code"] == "usage_limit_exceeded"
            assert len(proposal_events) == 1
            assert proposal_events[0]["proposed_payload"]["name"] == "先产出的分组"

            # 对保留卡片提交拒绝后即可无缝继续下一轮正常对话
            dec = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_1}/decisions",
                headers=headers,
                json={"decisions": [{"card_id": proposal_events[0]["card_id"], "decision": "reject"}]},
            )
            assert dec.status_code == 200

            configure_engine(model_factory=looping_model, usage_limits=UsageLimits(request_limit=20, tool_calls_limit=40))
            next_resp = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "第二轮正常对话"},
            )
            assert next_resp.status_code == 202
            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as sse_next:
                next_events = _parse_sse(sse_next.read().decode("utf-8"))
            assert any(name == "turn_end" for _, name, _ in next_events)
    finally:
        reset_engine_config()


def test_protocol_model_factory_zero_branch_switching():
    """验证 build_protocol_model 基于映射表无分支构造多协议模型实例。"""
    ds = build_protocol_model(RuntimeModelConfig(provider="deepseek", model="deepseek-chat", api_key="k1"))
    oa = build_protocol_model(
        RuntimeModelConfig(provider="openai-compatible", model="qwen-plus", api_key="k2", base_url="https://example.com/v1")
    )
    an = build_protocol_model(RuntimeModelConfig(provider="anthropic", model="claude-sonnet-4-5", api_key="k3"))
    gg = build_protocol_model(RuntimeModelConfig(provider="google", model="gemini-2.5-flash", api_key="k4"))

    assert isinstance(ds, OpenAIChatModel)
    assert isinstance(oa, OpenAIChatModel)
    assert isinstance(an, AnthropicModel)
    assert isinstance(gg, GoogleModel)


def test_extract_highlights_shortcut_read_multi_proposals_and_confirm_subset():
    """验证为已有工作内容提炼亮点时：先读取定位再产出多张独立 create 卡片，仅确认项写入资产库。"""
    assert "propose_resume_highlight" in WORKBENCH_INSTRUCTIONS
    assert "严禁编造事实、指标或数字" in WORKBENCH_INSTRUCTIONS

    def extract_mock_model(cfg: RuntimeModelConfig) -> FunctionModel:
        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            latest_user = next(
                (p.content for p in reversed(last_req.parts) if isinstance(p, UserPromptPart) and isinstance(p.content, str)),
                "",
            )
            if not returns:
                if "用户已提交本轮确认卡片的全部决定" in latest_user:
                    yield "已按你的选择写入 2 条简历亮点，后续可继续完善其他经历。"
                    return
                yield {0: DeltaToolCall(name="list_experiences", json_args="{}", tool_call_id="c_list_hl")}
                return
            last_tool = returns[-1]
            if last_tool.tool_name == "list_experiences":
                groups = json.loads(last_tool.content) if isinstance(last_tool.content, str) else last_tool.content
                wc_id = groups[0]["work_contents"][0]["id"]
                yield {
                    0: DeltaToolCall(
                        name="read_work_content",
                        json_args=json.dumps({"content_id": wc_id}),
                        tool_call_id="c_read_wc_hl",
                    )
                }
                return
            if last_tool.tool_name == "read_work_content":
                detail = json.loads(last_tool.content) if isinstance(last_tool.content, str) else last_tool.content
                wc_id = detail["id"]
                variants = [
                    ("架构并发角度", "将对账脚本重构为异步分片任务队列，跑批耗时从 40 分钟压降到 3 分钟。"),
                    ("业务稳定性角度", "补齐对账异常自动告警与重跑机制，保障核心交易日终核对零漏单。"),
                    ("通用精简角度", "主导支付对账自动化改造，显著缩短批处理时长并提升异常可观测性。"),
                ]
                calls: DeltaToolCalls = {}
                for idx, (label, text) in enumerate(variants):
                    args = {
                        "operation": "create",
                        "work_content_id": wc_id,
                        "label": label,
                        "content": text,
                        "has_next_layer": False,
                    }
                    calls[idx] = DeltaToolCall(
                        name="propose_resume_highlight",
                        json_args=json.dumps(args, ensure_ascii=False),
                        tool_call_id=f"c_prop_hl_{idx}",
                    )
                yield calls
                return
            yield "已基于已有工作内容提炼 3 个不同角度的简历亮点，请选择采纳。"

        return FunctionModel(stream_function=stream_turn, model_name="extract-mock")

    configure_engine(model_factory=extract_mock_model)
    try:
        with TestClient(app) as client:
            headers, _ = _register_user(client, "extract_hl@example.com")
            g = client.post(
                "/api/experience-groups",
                headers=headers,
                json={"name": "订单结算项目", "type": "project"},
            ).json()
            wc = client.post(
                f"/api/experience-groups/{g['id']}/work-contents",
                headers=headers,
                json={"title": "支付对账自动化", "detailed_record": "将单线程脚本改为异步分片并补齐告警，耗时由 40 分钟降至 3 分钟。"},
            ).json()

            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]
            send_resp = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "请为「支付对账自动化」提炼 3 条不同角度的简历亮点"},
            )
            assert send_resp.status_code == 202
            turn_id = send_resp.json()["turn_id"]

            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as sse_resp:
                events = _parse_sse(sse_resp.read().decode("utf-8"))

            steps = [payload for _, name, payload in events if name == "step"]
            called_tools = [s["tool_name"] for s in steps if s["phase"] == "tool_call"]
            assert "list_experiences" in called_tools
            assert "read_work_content" in called_tools
            assert called_tools.count("propose_resume_highlight") == 3

            cards = [payload for _, name, payload in events if name == "proposal"]
            assert len(cards) == 3
            assert all(c["operation"] == "create" and c["target_level"] == "resume_highlight" for c in cards)
            by_label = {c["proposed_payload"]["label"]: c for c in cards}
            assert set(by_label) == {"架构并发角度", "业务稳定性角度", "通用精简角度"}

            # 确认前亮点列表为空
            assert client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json() == []

            # 确认前 2 张、拒绝第 3 张
            dec_resp = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": by_label["架构并发角度"]["card_id"], "decision": "confirm"},
                        {"card_id": by_label["业务稳定性角度"]["card_id"], "decision": "confirm"},
                        {"card_id": by_label["通用精简角度"]["card_id"], "decision": "reject"},
                    ]
                },
            )
            assert dec_resp.status_code == 200
            assert dec_resp.json()["auto_continued"] is True
            assert dec_resp.json()["status"] == "running"
            assert dec_resp.json()["next_turn_id"] is not None

            # 消费自动续跑收尾轮次，确认对话回到 idle
            last_seq = events[-1][0]
            with client.stream(
                "GET",
                f"/api/conversations/{conv_id}/events?after_seq={last_seq}",
                headers=headers,
            ) as s_done:
                assert s_done.status_code == 200
                ev_done = _parse_sse(s_done.read().decode("utf-8"))
            assert any(name == "turn_end" for _, name, _ in ev_done)
            assert client.get(f"/api/conversations/{conv_id}", headers=headers).json()["status"] == "idle"

            highlights = client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json()
            assert len(highlights) == 2
            assert {h["label"] for h in highlights} == {"架构并发角度", "业务稳定性角度"}
    finally:
        reset_engine_config()


def test_rewrite_highlight_and_restructure_work_content_update_cards():
    """验证 T5：改写已有亮点与整理工作内容结构时携带完整 before_snapshot 与 target_version，确认后直接替换原正文。"""
    assert "propose_resume_highlight(operation='update')" in WORKBENCH_INSTRUCTIONS
    assert "沿用用户已有格式与语气" in WORKBENCH_INSTRUCTIONS

    def rewrite_mock_model(cfg: RuntimeModelConfig) -> FunctionModel:
        async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
            last_req = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
            returns = [p for p in last_req.parts if isinstance(p, ToolReturnPart)]
            if not returns:
                yield {0: DeltaToolCall(name="list_experiences", json_args="{}", tool_call_id="c_list_rw")}
                return
            last_tool = returns[-1]
            if last_tool.tool_name == "list_experiences":
                groups = json.loads(last_tool.content) if isinstance(last_tool.content, str) else last_tool.content
                wc_id = groups[0]["work_contents"][0]["id"]
                yield {0: DeltaToolCall(name="read_work_content", json_args=json.dumps({"content_id": wc_id}), tool_call_id="c_wc_rw")}
                return
            if last_tool.tool_name == "read_work_content":
                detail = json.loads(last_tool.content) if isinstance(last_tool.content, str) else last_tool.content
                wc_id = detail["id"]
                hl_id = detail["resume_highlights"][0]["id"]
                yield {
                    0: DeltaToolCall(
                        name="propose_work_content",
                        json_args=json.dumps(
                            {
                                "operation": "update",
                                "target_id": wc_id,
                                "detailed_record": "背景：单线程对账慢。\n行动：改造为异步分片队列。\n结果：耗时降至 3 分钟。",
                            },
                            ensure_ascii=False,
                        ),
                        tool_call_id="c_upd_wc",
                    ),
                    1: DeltaToolCall(
                        name="propose_resume_highlight",
                        json_args=json.dumps(
                            {
                                "operation": "update",
                                "target_id": hl_id,
                                "content": "重构支付对账为异步分片架构，批处理耗时从 40 分钟降至 3 分钟。",
                            },
                            ensure_ascii=False,
                        ),
                        tool_call_id="c_upd_hl",
                    ),
                }
                return
            yield "已生成工作内容整理与亮点改写对照卡片。"

        return FunctionModel(stream_function=stream_turn, model_name="rewrite-mock")

    configure_engine(model_factory=rewrite_mock_model)
    try:
        with TestClient(app) as client:
            headers, _ = _register_user(client, "rewrite_t5@example.com")
            g, wc, hl = _seed_assets(client, headers)

            conv_id = client.post("/api/conversations", headers=headers, json={}).json()["id"]
            send_resp = client.post(
                f"/api/conversations/{conv_id}/messages",
                headers=headers,
                json={"content": "帮我梳理这段工作内容结构并把现有亮点改写得更精炼"},
            )
            turn_id = send_resp.json()["turn_id"]

            with client.stream("GET", f"/api/conversations/{conv_id}/events", headers=headers) as sse_resp:
                events = _parse_sse(sse_resp.read().decode("utf-8"))

            cards = [payload for _, name, payload in events if name == "proposal"]
            assert len(cards) == 2
            wc_card = next(c for c in cards if c["target_level"] == "work_content")
            hl_card = next(c for c in cards if c["target_level"] == "resume_highlight")

            assert wc_card["operation"] == "update"
            assert wc_card["target_version"] is not None
            assert wc_card["before_snapshot"]["title"] == wc["title"]
            assert wc_card["before_snapshot"]["detailed_record"] == wc["detailed_record"]

            assert hl_card["operation"] == "update"
            assert hl_card["target_version"] is not None
            assert hl_card["before_snapshot"]["label"] == hl["label"]
            assert hl_card["before_snapshot"]["content"] == hl["content"]

            dec = client.post(
                f"/api/conversations/{conv_id}/turns/{turn_id}/decisions",
                headers=headers,
                json={
                    "decisions": [
                        {"card_id": wc_card["card_id"], "decision": "confirm"},
                        {"card_id": hl_card["card_id"], "decision": "confirm"},
                    ]
                },
            )
            assert dec.status_code == 200

            updated_hls = client.get(f"/api/work-contents/{wc['id']}/resume-descriptions", headers=headers).json()
            assert len(updated_hls) == 1
            assert updated_hls[0]["id"] == hl["id"]
            assert updated_hls[0]["content"] == "重构支付对账为异步分片架构，批处理耗时从 40 分钟降至 3 分钟。"

            updated_wcs = client.get(f"/api/experience-groups/{g['id']}/work-contents", headers=headers).json()
            assert "改造为异步分片队列" in updated_wcs[0]["detailed_record"]
    finally:
        reset_engine_config()

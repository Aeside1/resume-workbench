"""系统提示词独立配置文件、工具 Schema 描述与续跑提示词单元测试。"""

from __future__ import annotations

import pytest

from app.agent_contracts import ConfirmationCardPayload
from app.agent_engine import WORKBENCH_INSTRUCTIONS, build_workbench_agent
from app.conversation_service import _build_continuation_prompt
from app.prompt_loader import (
    DEFAULT_WORKBENCH_SYSTEM_PROMPT_PATH,
    clear_prompt_cache,
    load_workbench_system_prompt,
)


def test_system_prompt_loaded_from_external_markdown_file() -> None:
    """验证系统提示词从独立配置文件导入，且包含完整的交互协议与建模规范。"""
    assert DEFAULT_WORKBENCH_SYSTEM_PROMPT_PATH.is_file()
    raw = DEFAULT_WORKBENCH_SYSTEM_PROMPT_PATH.read_text(encoding="utf-8").strip()
    assert load_workbench_system_prompt() == raw
    assert WORKBENCH_INSTRUCTIONS == raw

    # 核心领域建模与前端交互协议要点
    assert "发卡会锁定主输入框" in WORKBENCH_INSTRUCTIONS
    assert "严禁一边发卡片锁死输入框" in WORKBENCH_INSTRUCTIONS
    assert "has_next_layer=true" in WORKBENCH_INSTRUCTIONS
    assert "has_next_layer=false" in WORKBENCH_INSTRUCTIONS
    assert "绝不机械地把「N 张反馈卡」1 对 1 重写成「N 张新卡」" in WORKBENCH_INSTRUCTIONS
    assert "同一个 `internship` 经历分组下" in WORKBENCH_INSTRUCTIONS


def test_system_prompt_path_env_override_and_empty_guard(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    """验证通过 WORKBENCH_SYSTEM_PROMPT_PATH 覆写提示词路径以及空文件保护。"""
    custom_file = tmp_path / "custom_prompt.md"
    custom_file.write_text("自定义工作台提示词内容\n", encoding="utf-8")
    monkeypatch.setenv("WORKBENCH_SYSTEM_PROMPT_PATH", str(custom_file))
    clear_prompt_cache()
    try:
        assert load_workbench_system_prompt() == "自定义工作台提示词内容"
    finally:
        clear_prompt_cache()

    empty_file = tmp_path / "empty_prompt.md"
    empty_file.write_text("   \n", encoding="utf-8")
    monkeypatch.setenv("WORKBENCH_SYSTEM_PROMPT_PATH", str(empty_file))
    clear_prompt_cache()
    try:
        with pytest.raises(ValueError, match="为空"):
            load_workbench_system_prompt()
    finally:
        monkeypatch.delenv("WORKBENCH_SYSTEM_PROMPT_PATH", raising=False)
        clear_prompt_cache()


def test_proposal_tools_expose_parameter_descriptions() -> None:
    """验证三个提案工具的 JSON Schema 均向模型暴露了核心参数说明。"""
    agent = build_workbench_agent()
    tools = agent._function_toolset.tools  # noqa: SLF001

    group_props = tools["propose_experience_group"].function_schema.json_schema["properties"]
    assert "internship" in group_props["type"]["description"]
    assert "30~80" in group_props["description"]["description"]
    assert "解锁主输入框" in group_props["has_next_layer"]["description"]

    content_props = tools["propose_work_content"].function_schema.json_schema["properties"]
    assert "Markdown" in content_props["detailed_record"]["description"]
    assert "解锁主输入框" in content_props["has_next_layer"]["description"]

    hl_props = tools["propose_resume_highlight"].function_schema.json_schema["properties"]
    assert "角度" in hl_props["label"]["description"]
    assert "最底层" in hl_props["has_next_layer"]["description"]


def test_continuation_prompt_distinguishes_feedback_and_next_layer() -> None:
    """验证续跑提示词按反馈与分层续跑场景分别给出清晰引导。"""
    cards = [
        ConfirmationCardPayload(
            card_id="turn_1_card_1",
            turn_id="turn_1",
            operation="create",
            target_level="experience_group",
            path_names=["字节跳动 · 后端研发实习"],
            proposed_payload={"name": "字节跳动 · 后端研发实习", "type": "internship"},
            has_next_layer=True,
            status="applied",
            decision="confirm",
            applied_entity_id=42,
        ),
        ConfirmationCardPayload(
            card_id="turn_1_card_2",
            turn_id="turn_1",
            operation="create",
            target_level="experience_group",
            path_names=["推送服务"],
            proposed_payload={"name": "推送服务", "type": "project"},
            has_next_layer=False,
            status="feedback",
            decision="feedback",
            feedback="合并到同一个实习下面当具体工作内容",
        ),
    ]
    prompt = _build_continuation_prompt(cards)
    assert "不要机械地 1 对 1 重写卡片" in prompt
    assert "experience_group#42" in prompt
    assert "不要强行发出空洞卡片" in prompt
    assert "前端主输入框会再次锁定" in prompt

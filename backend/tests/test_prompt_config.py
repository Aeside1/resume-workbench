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
    """验证系统提示词从独立配置文件导入，且以客观机制说明覆盖三层模型与卡片流转。"""
    assert DEFAULT_WORKBENCH_SYSTEM_PROMPT_PATH.is_file()
    raw = DEFAULT_WORKBENCH_SYSTEM_PROMPT_PATH.read_text(encoding="utf-8").strip()
    assert load_workbench_system_prompt() == raw
    assert WORKBENCH_INSTRUCTIONS == raw

    # 核心领域结构与前端协作机制说明
    assert "底部主输入框会暂时锁定" in WORKBENCH_INSTRUCTIONS
    assert "自动把执行结果回传给你继续下一轮" in WORKBENCH_INSTRUCTIONS
    assert "自由合并、拆分、调整层级或改写内容" in WORKBENCH_INSTRUCTIONS
    assert "internship" in WORKBENCH_INSTRUCTIONS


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
    assert "整体角色与业务背景" in group_props["description"]["description"]
    assert "自动继续下一轮" in group_props["has_next_layer"]["description"]

    content_props = tools["propose_work_content"].function_schema.json_schema["properties"]
    assert "Markdown" in content_props["detailed_record"]["description"]
    assert "自动继续下一轮" in content_props["has_next_layer"]["description"]

    hl_props = tools["propose_resume_highlight"].function_schema.json_schema["properties"]
    assert "角度" in hl_props["label"]["description"]
    assert "第三层" in hl_props["has_next_layer"]["description"]


def test_continuation_prompt_distinguishes_feedback_and_next_layer() -> None:
    """验证续跑提示词按反馈与分层续跑场景分别给出清晰客观引导。"""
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
    assert "合并、拆分、调整层级" in prompt
    assert "experience_group#42" in prompt
    assert "顺畅继续推进下一批确认卡片" in prompt

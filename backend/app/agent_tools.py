"""Agent 读取工具与提案工具注册：严格隔离数据归属、短生命周期 DB 访问且永不直接写库。"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import ValidationError
from pydantic_ai import Agent, ModelRetry, RunContext
from sqlalchemy.orm import Session

from .agent_contracts import ConfirmationCardPayload, ProposalOperation, ProposalTargetLevel
from .database import SessionLocal
from .experience_service import ExperienceGroupService
from .models import ExperienceGroup, ResumeDescription, User, WorkContent
from .resume_description_service import DEFAULT_LABEL, ResumeDescriptionService
from .resume_plan_repository import PlanReferenceRepository
from .schemas import (
    ExperienceGroupCreate,
    ExperienceGroupUpdate,
    ResumeDescriptionCreate,
    ResumeDescriptionUpdate,
    WorkContentCreate,
    WorkContentUpdate,
)


@dataclass
class AgentTurnDeps:
    """单轮 Agent 运行依赖：仅持有标量身份与内存提案收集器，绝不跨流周期持有 DB Session。"""

    user_id: int
    turn_id: str
    pending_proposals: list[ConfirmationCardPayload] = field(default_factory=list)


def _require_user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise ModelRetry("当前用户不存在或已失效")
    return user


def _group_snapshot(group: ExperienceGroup) -> dict[str, Any]:
    return {
        "name": group.name,
        "type": group.type,
        "organization": group.organization,
        "start_date": group.start_date.isoformat() if group.start_date else None,
        "end_date": group.end_date.isoformat() if group.end_date else None,
        "description": group.description,
        "archived": group.archived,
    }


def _content_snapshot(content: WorkContent) -> dict[str, Any]:
    return {
        "title": content.title,
        "detailed_record": content.detailed_record,
        "technical_materials": content.technical_materials,
        "result_data": content.result_data,
        "supplementary_notes": content.supplementary_notes,
        "archived": content.archived,
    }


def _highlight_snapshot(highlight: ResumeDescription) -> dict[str, Any]:
    return {
        "label": highlight.label,
        "content": highlight.content,
        "archived": highlight.archived,
    }


def _parse_iso_date(raw: str | None) -> date | None:
    if raw is None or not raw.strip():
        return None
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise ModelRetry(f"日期格式必须为 YYYY-MM-DD：{raw}") from exc


def _enqueue_proposal(
    ctx: RunContext[AgentTurnDeps],
    *,
    operation: ProposalOperation,
    target_level: ProposalTargetLevel,
    target_id: int | None,
    parent_id: int | None,
    path_names: list[str],
    target_version: str | None,
    before_snapshot: dict[str, Any] | None,
    proposed_payload: dict[str, Any],
    reference_plan_names: list[str],
    has_next_layer: bool,
) -> dict[str, Any]:
    card_index = len(ctx.deps.pending_proposals) + 1
    card_id = f"{ctx.deps.turn_id}_card_{card_index}"
    card = ConfirmationCardPayload(
        card_id=card_id,
        turn_id=ctx.deps.turn_id,
        operation=operation,
        target_level=target_level,
        target_id=target_id,
        parent_id=parent_id,
        path_names=path_names,
        target_version=target_version,
        before_snapshot=before_snapshot,
        proposed_payload=proposed_payload,
        reference_plan_names=reference_plan_names,
        has_next_layer=has_next_layer,
    )
    ctx.deps.pending_proposals.append(card)
    return {
        "card_id": card.card_id,
        "operation": card.operation,
        "target_level": card.target_level,
        "path_names": card.path_names,
        "reference_plan_names": card.reference_plan_names,
        "note": "提案卡片已生成，等待用户审阅并提交本轮决定后执行。",
    }


def _compact_payload(raw: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in raw.items() if v is not None}


def _validate_with_schema(schema_cls: type[Any], data: dict[str, Any]) -> dict[str, Any]:
    try:
        model = schema_cls(**data)
    except ValidationError as exc:
        raise ModelRetry(f"提案字段校验失败：{exc}") from exc
    return model.model_dump(mode="json", exclude_unset=True)


def register_agent_tools(agent: Agent[AgentTurnDeps, str]) -> None:
    """将经历资产读取工具与确认卡片提案工具注册到指定 Agent 实例。"""

    @agent.tool
    def list_experiences(ctx: RunContext[AgentTurnDeps], include_archived: bool = False) -> list[dict[str, Any]]:
        """列出当前用户的全部经历分组及其下的具体工作内容摘要。"""
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            results: list[dict[str, Any]] = []
            for group in exp_service.list_groups(include_archived=include_archived):
                contents = exp_service.list_contents(group.id, include_archived=include_archived)
                results.append(
                    {
                        "id": group.id,
                        "name": group.name,
                        "type": group.type,
                        "organization": group.organization,
                        "start_date": group.start_date.isoformat() if group.start_date else None,
                        "end_date": group.end_date.isoformat() if group.end_date else None,
                        "archived": group.archived,
                        "updated_at": group.updated_at.isoformat(),
                        "work_contents": [
                            {
                                "id": item.id,
                                "title": item.title,
                                "archived": item.archived,
                                "updated_at": item.updated_at.isoformat(),
                            }
                            for item in contents
                        ],
                    }
                )
            return results

    @agent.tool
    def find_experience_assets(
        ctx: RunContext[AgentTurnDeps],
        keyword: str,
        include_archived: bool = False,
    ) -> list[dict[str, Any]]:
        """按关键词检索当前用户的经历分组、具体工作内容与简历亮点。"""
        needle = keyword.strip().lower()
        if not needle:
            return []
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            hl_service = ResumeDescriptionService(db, user)
            matches: list[dict[str, Any]] = []
            for group in exp_service.list_groups(include_archived=include_archived):
                group_hay = " ".join(filter(None, [group.name, group.organization, group.description])).lower()
                contents = exp_service.list_contents(group.id, include_archived=include_archived)
                if needle in group_hay and not contents:
                    matches.append(
                        {
                            "match_level": "experience_group",
                            "experience_group_id": group.id,
                            "experience_group_name": group.name,
                        }
                    )
                for content in contents:
                    highlights = hl_service.list_highlights(content.id, include_archived=include_archived)
                    content_hay = " ".join(
                        filter(
                            None,
                            [
                                group.name,
                                group.organization,
                                content.title,
                                content.detailed_record,
                                content.technical_materials,
                                content.result_data,
                                content.supplementary_notes,
                            ],
                        )
                    ).lower()
                    matched_highlights = [
                        {"id": h.id, "label": h.label, "content": h.content}
                        for h in highlights
                        if needle in f"{h.label} {h.content}".lower()
                    ]
                    if needle in content_hay or matched_highlights:
                        matches.append(
                            {
                                "match_level": "work_content",
                                "experience_group_id": group.id,
                                "experience_group_name": group.name,
                                "work_content_id": content.id,
                                "work_content_title": content.title,
                                "matched_highlights": matched_highlights,
                            }
                        )
            return matches

    @agent.tool
    def read_experience_group(ctx: RunContext[AgentTurnDeps], group_id: int) -> dict[str, Any]:
        """读取指定经历分组详情、其下具体工作内容及被简历方案引用情况。"""
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            try:
                group = exp_service.group(group_id)
            except HTTPException as exc:
                raise ModelRetry(str(exc.detail)) from exc
            contents = exp_service.list_contents(group.id, include_archived=True)
            refs = PlanReferenceRepository(db).plans_referencing_group(group.id)
            return {
                "id": group.id,
                **_group_snapshot(group),
                "updated_at": group.updated_at.isoformat(),
                "reference_plan_names": refs,
                "work_contents": [
                    {
                        "id": item.id,
                        "title": item.title,
                        "archived": item.archived,
                        "updated_at": item.updated_at.isoformat(),
                    }
                    for item in contents
                ],
            }

    @agent.tool
    def read_work_content(ctx: RunContext[AgentTurnDeps], content_id: int) -> dict[str, Any]:
        """读取指定具体工作内容完整白板内容、简历亮点及被简历方案引用情况。"""
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            hl_service = ResumeDescriptionService(db, user)
            try:
                content = exp_service.content(content_id)
            except HTTPException as exc:
                raise ModelRetry(str(exc.detail)) from exc
            group = exp_service.group(content.experience_group_id)
            highlights = hl_service.list_highlights(content.id, include_archived=True)
            refs = PlanReferenceRepository(db).plans_referencing_content(content.id)
            return {
                "id": content.id,
                "experience_group_id": group.id,
                "experience_group_name": group.name,
                **_content_snapshot(content),
                "updated_at": content.updated_at.isoformat(),
                "reference_plan_names": refs,
                "resume_highlights": [
                    {
                        "id": h.id,
                        "label": h.label,
                        "content": h.content,
                        "archived": h.archived,
                        "updated_at": h.updated_at.isoformat(),
                    }
                    for h in highlights
                ],
            }

    @agent.tool
    def read_resume_highlight(ctx: RunContext[AgentTurnDeps], highlight_id: int) -> dict[str, Any]:
        """读取指定简历亮点详情及被简历方案引用情况。"""
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            hl_service = ResumeDescriptionService(db, user)
            try:
                highlight = hl_service.highlight(highlight_id)
            except HTTPException as exc:
                raise ModelRetry(str(exc.detail)) from exc
            content = exp_service.content(highlight.work_content_id)
            group = exp_service.group(content.experience_group_id)
            refs = PlanReferenceRepository(db).plans_referencing_highlight(highlight.id)
            return {
                "id": highlight.id,
                "work_content_id": content.id,
                "path_names": [group.name, content.title, highlight.label],
                **_highlight_snapshot(highlight),
                "updated_at": highlight.updated_at.isoformat(),
                "reference_plan_names": refs,
            }

    @agent.tool
    def propose_experience_group(
        ctx: RunContext[AgentTurnDeps],
        operation: ProposalOperation,
        target_id: int | None = None,
        name: str | None = None,
        type: Literal["internship", "project"] | None = None,
        organization: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        description: str | None = None,
        archived: bool = True,
        has_next_layer: bool = False,
    ) -> dict[str, Any]:
        """生成经历分组（新建/修改/归档/删除）的只读确认卡片，永不直接写库。"""
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            if operation == "create":
                raw = _compact_payload(
                    {
                        "name": name,
                        "type": type,
                        "organization": organization,
                        "start_date": _parse_iso_date(start_date),
                        "end_date": _parse_iso_date(end_date),
                        "description": description,
                    }
                )
                validated = _validate_with_schema(ExperienceGroupCreate, raw)
                return _enqueue_proposal(
                    ctx,
                    operation="create",
                    target_level="experience_group",
                    target_id=None,
                    parent_id=None,
                    path_names=[validated["name"]],
                    target_version=None,
                    before_snapshot=None,
                    proposed_payload=validated,
                    reference_plan_names=[],
                    has_next_layer=has_next_layer,
                )

            if target_id is None:
                raise ModelRetry(f"经历分组 {operation} 操作必须提供 target_id")
            try:
                group = exp_service.group(target_id)
            except HTTPException as exc:
                raise ModelRetry(str(exc.detail)) from exc

            refs = PlanReferenceRepository(db).plans_referencing_group(group.id)
            if operation == "update":
                raw = _compact_payload(
                    {
                        "name": name,
                        "type": type,
                        "organization": organization,
                        "start_date": _parse_iso_date(start_date),
                        "end_date": _parse_iso_date(end_date),
                        "description": description,
                    }
                )
                if not raw:
                    raise ModelRetry("修改经历分组至少需要提供一个更新字段")
                validated = _validate_with_schema(ExperienceGroupUpdate, raw)
                start_eff = _parse_iso_date(validated["start_date"]) if "start_date" in validated else group.start_date
                end_eff = _parse_iso_date(validated["end_date"]) if "end_date" in validated else group.end_date
                if start_eff is not None and end_eff is not None and end_eff < start_eff:
                    raise ModelRetry("结束日期不能早于开始日期")
                payload = validated
            elif operation == "archive":
                payload = {"archived": archived}
            else:
                payload = {}

            return _enqueue_proposal(
                ctx,
                operation=operation,
                target_level="experience_group",
                target_id=group.id,
                parent_id=None,
                path_names=[group.name],
                target_version=group.updated_at.isoformat(),
                before_snapshot=_group_snapshot(group),
                proposed_payload=payload,
                reference_plan_names=refs if operation in ("archive", "delete") else [],
                has_next_layer=has_next_layer,
            )

    @agent.tool
    def propose_work_content(
        ctx: RunContext[AgentTurnDeps],
        operation: ProposalOperation,
        experience_group_id: int | None = None,
        target_id: int | None = None,
        title: str | None = None,
        detailed_record: str | None = None,
        technical_materials: str | None = None,
        result_data: str | None = None,
        supplementary_notes: str | None = None,
        archived: bool = True,
        has_next_layer: bool = False,
    ) -> dict[str, Any]:
        """生成具体工作内容（新建/修改/归档/删除）的只读确认卡片，永不直接写库。"""
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            if operation == "create":
                if experience_group_id is None:
                    raise ModelRetry("新建具体工作内容必须提供 experience_group_id")
                try:
                    group = exp_service.group(experience_group_id)
                except HTTPException as exc:
                    raise ModelRetry(str(exc.detail)) from exc
                raw = _compact_payload(
                    {
                        "title": title,
                        "detailed_record": detailed_record,
                        "technical_materials": technical_materials,
                        "result_data": result_data,
                        "supplementary_notes": supplementary_notes,
                    }
                )
                validated = _validate_with_schema(WorkContentCreate, raw)
                return _enqueue_proposal(
                    ctx,
                    operation="create",
                    target_level="work_content",
                    target_id=None,
                    parent_id=group.id,
                    path_names=[group.name, validated["title"]],
                    target_version=None,
                    before_snapshot=None,
                    proposed_payload=validated,
                    reference_plan_names=[],
                    has_next_layer=has_next_layer,
                )

            if target_id is None:
                raise ModelRetry(f"具体工作内容 {operation} 操作必须提供 target_id")
            try:
                content = exp_service.content(target_id)
            except HTTPException as exc:
                raise ModelRetry(str(exc.detail)) from exc
            group = exp_service.group(content.experience_group_id)
            refs = PlanReferenceRepository(db).plans_referencing_content(content.id)

            if operation == "update":
                raw = _compact_payload(
                    {
                        "title": title,
                        "detailed_record": detailed_record,
                        "technical_materials": technical_materials,
                        "result_data": result_data,
                        "supplementary_notes": supplementary_notes,
                    }
                )
                if not raw:
                    raise ModelRetry("修改具体工作内容至少需要提供一个更新字段")
                payload = _validate_with_schema(WorkContentUpdate, raw)
            elif operation == "archive":
                payload = {"archived": archived}
            else:
                payload = {}

            return _enqueue_proposal(
                ctx,
                operation=operation,
                target_level="work_content",
                target_id=content.id,
                parent_id=group.id,
                path_names=[group.name, content.title],
                target_version=content.updated_at.isoformat(),
                before_snapshot=_content_snapshot(content),
                proposed_payload=payload,
                reference_plan_names=refs if operation in ("archive", "delete") else [],
                has_next_layer=has_next_layer,
            )

    @agent.tool
    def propose_resume_highlight(
        ctx: RunContext[AgentTurnDeps],
        operation: ProposalOperation,
        work_content_id: int | None = None,
        target_id: int | None = None,
        label: str | None = None,
        content: str | None = None,
        archived: bool = True,
        has_next_layer: bool = False,
    ) -> dict[str, Any]:
        """生成简历亮点（新建/修改/归档/删除）的只读确认卡片，永不直接写库。"""
        with SessionLocal() as db:
            user = _require_user(db, ctx.deps.user_id)
            exp_service = ExperienceGroupService(db, user)
            hl_service = ResumeDescriptionService(db, user)
            if operation == "create":
                if work_content_id is None:
                    raise ModelRetry("新建简历亮点必须提供 work_content_id")
                try:
                    work_content = hl_service.content(work_content_id)
                except HTTPException as exc:
                    raise ModelRetry(str(exc.detail)) from exc
                group = exp_service.group(work_content.experience_group_id)
                raw = _compact_payload({"label": label, "content": content})
                validated = _validate_with_schema(ResumeDescriptionCreate, raw)
                if not validated.get("content"):
                    raise ModelRetry("新建简历亮点必须提供非空的 content 正文")
                display_label = validated.get("label") or DEFAULT_LABEL
                return _enqueue_proposal(
                    ctx,
                    operation="create",
                    target_level="resume_highlight",
                    target_id=None,
                    parent_id=work_content.id,
                    path_names=[group.name, work_content.title, display_label],
                    target_version=None,
                    before_snapshot=None,
                    proposed_payload=validated,
                    reference_plan_names=[],
                    has_next_layer=has_next_layer,
                )

            if target_id is None:
                raise ModelRetry(f"简历亮点 {operation} 操作必须提供 target_id")
            try:
                highlight = hl_service.highlight(target_id)
            except HTTPException as exc:
                raise ModelRetry(str(exc.detail)) from exc
            work_content = exp_service.content(highlight.work_content_id)
            group = exp_service.group(work_content.experience_group_id)
            refs = PlanReferenceRepository(db).plans_referencing_highlight(highlight.id)

            if operation == "update":
                raw = _compact_payload({"label": label, "content": content})
                if not raw:
                    raise ModelRetry("修改简历亮点至少需要提供一个更新字段")
                payload = _validate_with_schema(ResumeDescriptionUpdate, raw)
            elif operation == "archive":
                payload = {"archived": archived}
            else:
                payload = {}

            return _enqueue_proposal(
                ctx,
                operation=operation,
                target_level="resume_highlight",
                target_id=highlight.id,
                parent_id=work_content.id,
                path_names=[group.name, work_content.title, highlight.label],
                target_version=highlight.updated_at.isoformat(),
                before_snapshot=_highlight_snapshot(highlight),
                proposed_payload=payload,
                reference_plan_names=refs if operation in ("archive", "delete") else [],
                has_next_layer=has_next_layer,
            )

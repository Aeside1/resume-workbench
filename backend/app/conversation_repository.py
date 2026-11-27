"""对话与对话事件表持久化适配器。"""

from __future__ import annotations

from sqlalchemy import Text, cast, exists, func, or_, select
from sqlalchemy.orm import Session

from .models import Conversation, ConversationEvent, now_utc


class ConversationRepository:
    """对话与事件表仓库，封装归属查询与单调递增事件写入。"""

    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, conversation_id: int) -> Conversation | None:
        return self.db.scalar(select(Conversation).where(Conversation.id == conversation_id))

    def get_for_owner(self, conversation_id: int, user_id: int) -> Conversation | None:
        return self.db.scalar(
            select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == user_id)
        )

    def list_for_owner(self, user_id: int, query: str | None = None) -> list[Conversation]:
        stmt = select(Conversation).where(Conversation.user_id == user_id)
        keyword = (query or "").strip()
        if keyword:
            pattern = f"%{keyword}%"
            has_matching_event = exists(
                select(ConversationEvent.id).where(
                    ConversationEvent.conversation_id == Conversation.id,
                    ConversationEvent.event_type.in_(("user_message", "text_delta", "proposal")),
                    cast(ConversationEvent.payload, Text).ilike(pattern),
                )
            )
            stmt = stmt.where(or_(Conversation.title.ilike(pattern), has_matching_event))
        return list(self.db.scalars(stmt.order_by(Conversation.updated_at.desc(), Conversation.id.desc())).all())

    def create(self, user_id: int, title: str = "新对话") -> Conversation:
        conv = Conversation(user_id=user_id, title=title)
        self.db.add(conv)
        self.db.commit()
        self.db.refresh(conv)
        return conv

    def delete(self, conv: Conversation) -> None:
        self.db.delete(conv)
        self.db.commit()

    def list_events(self, conversation_id: int, after_seq: int = 0) -> list[ConversationEvent]:
        stmt = (
            select(ConversationEvent)
            .where(ConversationEvent.conversation_id == conversation_id, ConversationEvent.seq > after_seq)
            .order_by(ConversationEvent.seq.asc())
        )
        return list(self.db.scalars(stmt).all())

    def has_pending_or_stale_cards(self, conversation_id: int) -> bool:
        """检查对话最新激活轮次是否存在尚未结算的卡片。"""
        conv = self.get_by_id(conversation_id)
        if conv is None:
            return False
        if conv.status == "awaiting_decision":
            return True
        if conv.active_turn_id is None:
            return False
        return self.db.scalar(
            select(ConversationEvent.id)
            .where(
                ConversationEvent.conversation_id == conversation_id,
                ConversationEvent.turn_id == conv.active_turn_id,
                ConversationEvent.event_type == "proposal",
            )
            .limit(1)
        ) is not None and not self._turn_has_decisions(conversation_id, conv.active_turn_id)

    def _turn_has_decisions(self, conversation_id: int, turn_id: str) -> bool:
        return (
            self.db.scalar(
                select(ConversationEvent.id)
                .where(
                    ConversationEvent.conversation_id == conversation_id,
                    ConversationEvent.turn_id == turn_id,
                    ConversationEvent.event_type == "turn_decisions",
                )
                .limit(1)
            )
            is not None
        )

    def append_event(
        self,
        conversation_id: int,
        *,
        turn_id: str | None,
        event_type: str,
        payload: dict,
        autocommit: bool = True,
    ) -> ConversationEvent | None:
        """加行锁分配单调递增 seq 并写入对话事件。"""
        conv = self.db.scalar(
            select(Conversation).where(Conversation.id == conversation_id).with_for_update()
        )
        if conv is None:
            return None
        max_seq = self.db.scalar(
            select(func.coalesce(func.max(ConversationEvent.seq), 0)).where(
                ConversationEvent.conversation_id == conversation_id
            )
        )
        event = ConversationEvent(
            conversation_id=conversation_id,
            seq=int(max_seq or 0) + 1,
            turn_id=turn_id,
            event_type=event_type,
            payload=payload,
        )
        conv.updated_at = now_utc()
        self.db.add(event)
        if autocommit:
            self.db.commit()
            self.db.refresh(event)
        else:
            self.db.flush()
        return event

    def update_status(
        self,
        conversation_id: int,
        *,
        status: str,
        active_turn_id: str | None,
        autocommit: bool = True,
    ) -> None:
        conv = self.get_by_id(conversation_id)
        if conv is None:
            return
        conv.status = status
        conv.active_turn_id = active_turn_id
        conv.updated_at = now_utc()
        if autocommit:
            self.db.commit()
        else:
            self.db.flush()

    def complete_turn(
        self,
        *,
        conversation_id: int,
        messages_json: str,
        status: str,
        active_turn_id: str | None,
        requests_delta: int,
        tool_calls_delta: int,
        input_tokens_delta: int,
        output_tokens_delta: int,
        fallback_title: str | None = None,
    ) -> None:
        conv = self.db.scalar(
            select(Conversation).where(Conversation.id == conversation_id).with_for_update()
        )
        if conv is None:
            return
        conv.messages_json = messages_json
        conv.status = status
        conv.active_turn_id = active_turn_id
        if not conv.title_locked and fallback_title and conv.title in ("新对话", "你好", "开始"):
            conv.title = fallback_title[:200]
        conv.total_requests += requests_delta
        conv.total_tool_calls += tool_calls_delta
        conv.total_input_tokens += input_tokens_delta
        conv.total_output_tokens += output_tokens_delta
        conv.updated_at = now_utc()
        self.db.commit()

    def mark_proposal_cards_stale(
        self,
        conversation_id: int,
        turn_id: str,
        stale_errors: dict[str, str],
    ) -> None:
        """在确认写库遇到版本变更并回滚后，仅标记对应提案卡片为 stale 状态。"""
        if not stale_errors:
            return
        events = list(
            self.db.scalars(
                select(ConversationEvent)
                .where(
                    ConversationEvent.conversation_id == conversation_id,
                    ConversationEvent.turn_id == turn_id,
                    ConversationEvent.event_type == "proposal",
                )
                .order_by(ConversationEvent.seq.asc())
            ).all()
        )
        for ev in events:
            card_id = ev.payload.get("card_id")
            if card_id in stale_errors:
                updated = dict(ev.payload)
                updated["status"] = "stale"
                updated["error_detail"] = stale_errors[card_id]
                ev.payload = updated
        self.db.commit()

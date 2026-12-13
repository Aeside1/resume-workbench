"""对话与 Agent 路由层 Pydantic 请求/响应契约。"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .agent_contracts import (
    ConfirmationCardPayload,
    ConversationEventType,
    ConversationStatus,
    DecisionChoice,
)

MAX_TEXT_ATTACHMENTS = 3
MAX_TEXT_ATTACHMENT_BYTES = 100 * 1024
MAX_TEXT_ATTACHMENT_CHARS = 20_000
ALLOWED_TEXT_ATTACHMENT_EXTENSIONS = (".md", ".markdown", ".txt")


ModelProviderType = Literal["openai-compatible", "openai", "deepseek", "anthropic", "google"]


class ModelConfigInput(BaseModel):
    """前端随请求透传的内存临时模型配置，后端严禁持久化或记录日志。"""

    provider: str | None = Field(default=None, max_length=64)
    model: str | None = Field(default=None, max_length=128)
    api_key: str | None = Field(default=None, max_length=512, repr=False)
    base_url: str | None = Field(default=None, max_length=512)
    context_window: int | None = Field(default=None, ge=4096, le=4_000_000)


class ContextRefItem(BaseModel):
    """对话输入框通过 @ 选中的经历上下文引用标签。"""

    level: Literal["experience_group", "work_content", "resume_highlight"]
    id: int
    name: str | None = Field(default=None, max_length=200)


class ConversationCreate(BaseModel):
    """创建新对话请求体。"""

    title: str | None = Field(default=None, max_length=200)

    @field_validator("title")
    @classmethod
    def trim_optional_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ConversationRename(BaseModel):
    """重命名对话请求体。"""

    title: str = Field(min_length=1, max_length=200)

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("对话标题不能为空")
        return cleaned


class TextAttachmentInput(BaseModel):
    """用户随对话消息上传的纯文本附件（仅允许 .md / .markdown / .txt）。"""

    filename: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=MAX_TEXT_ATTACHMENT_CHARS)
    size_bytes: int | None = Field(default=None, ge=1, le=MAX_TEXT_ATTACHMENT_BYTES)

    @field_validator("filename")
    @classmethod
    def validate_filename(cls, value: str) -> str:
        """校验纯文本附件文件名，禁止路径分隔符并限制扩展名白名单。"""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("附件文件名不能为空")
        if "/" in cleaned or "\\" in cleaned:
            raise ValueError("附件文件名不能包含路径分隔符")
        lower = cleaned.lower()
        if not any(lower.endswith(ext) and len(lower) > len(ext) for ext in ALLOWED_TEXT_ATTACHMENT_EXTENSIONS):
            raise ValueError("仅支持 .md、.markdown、.txt 纯文本附件")
        return cleaned

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        """校验纯文本附件正文，拒绝 NUL 二进制字节、空白正文及超出字节上限的内容。"""
        if "\x00" in value:
            raise ValueError("附件包含非法二进制字符，仅支持纯文本文件")
        if not value.strip():
            raise ValueError("附件内容不能为空")
        if len(value.encode("utf-8")) > MAX_TEXT_ATTACHMENT_BYTES:
            raise ValueError(f"单个附件大小不能超过 {MAX_TEXT_ATTACHMENT_BYTES} 字节")
        return value


class SendMessageRequest(BaseModel):
    """向指定对话发送用户消息的请求体。"""

    model_config = ConfigDict(populate_by_name=True)

    content: str = Field(min_length=1, max_length=20000)
    context_refs: list[ContextRefItem] = Field(default_factory=list)
    attachments: list[TextAttachmentInput] = Field(default_factory=list, max_length=MAX_TEXT_ATTACHMENTS)
    runtime_model_config: ModelConfigInput | None = Field(default=None, alias="model_config")

    @field_validator("content")
    @classmethod
    def trim_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("消息内容不能为空")
        return cleaned

    @model_validator(mode="after")
    def validate_total_attachment_chars(self) -> SendMessageRequest:
        """校验单轮所有纯文本附件的总字符数不超过上限。"""
        total_chars = sum(len(item.content) for item in self.attachments)
        if total_chars > MAX_TEXT_ATTACHMENT_CHARS:
            raise ValueError(f"单轮附件总字数不能超过 {MAX_TEXT_ATTACHMENT_CHARS} 字符")
        return self


class CardDecisionItem(BaseModel):
    """单张确认卡片的决策条目，严禁客户端修改提议正文。"""

    card_id: str = Field(min_length=1, max_length=128)
    decision: DecisionChoice
    feedback: str | None = Field(default=None, max_length=4000)

    @field_validator("feedback")
    @classmethod
    def trim_feedback(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class TurnDecisionsRequest(BaseModel):
    """整轮确认卡片批量提交请求体。"""

    model_config = ConfigDict(populate_by_name=True)

    decisions: list[CardDecisionItem] = Field(min_length=1)
    runtime_model_config: ModelConfigInput | None = Field(default=None, alias="model_config")


class ConversationEventView(BaseModel):
    """单条对话事件视图。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    seq: int
    turn_id: str | None
    event_type: ConversationEventType
    payload: dict
    created_at: datetime


class ConversationTurnCardsView(BaseModel):
    """按轮次聚合解析的确认卡片组及结算状态。"""

    turn_id: str
    settled: bool
    cards: list[ConfirmationCardPayload] = Field(default_factory=list)


class ConversationSummaryView(BaseModel):
    """对话历史侧边栏摘要视图。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    title_locked: bool
    status: ConversationStatus
    active_turn_id: str | None
    has_pending_cards: bool = False
    total_requests: int
    total_tool_calls: int
    total_input_tokens: int
    total_output_tokens: int
    created_at: datetime
    updated_at: datetime


class ConversationDetailView(ConversationSummaryView):
    """单个对话完整详情（含事件流与各轮卡片最新状态）。"""

    events: list[ConversationEventView] = Field(default_factory=list)
    turns: list[ConversationTurnCardsView] = Field(default_factory=list)


class SendMessageResponse(BaseModel):
    """发送消息触发后台运行后的响应体。"""

    conversation_id: int
    turn_id: str
    user_message_seq: int
    status: ConversationStatus


class RetryTurnRequest(BaseModel):
    """重试当前对话最近一次失败轮次的请求体，支持切换模型配置后重试。"""

    model_config = ConfigDict(populate_by_name=True)

    runtime_model_config: ModelConfigInput | None = Field(default=None, alias="model_config")


class RetryTurnResponse(BaseModel):
    """触发失败轮次重试后的响应体。"""

    conversation_id: int
    turn_id: str
    status: ConversationStatus


class TurnDecisionsResponse(BaseModel):
    """整轮卡片提交决策后的执行响应体。"""

    conversation_id: int
    turn_id: str
    status: ConversationStatus
    cards: list[ConfirmationCardPayload] = Field(default_factory=list)
    auto_continued: bool
    next_turn_id: str | None = None


class SystemModelDefaultsView(BaseModel):
    """系统默认模型脱敏状态视图，绝不暴露服务端密钥或接口地址。"""

    provider: str
    model: str
    configured: bool


def _validate_optional_http_url(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if not (cleaned.startswith("http://") or cleaned.startswith("https://")) or len(cleaned.split("://", 1)[1]) == 0:
        raise ValueError("接口地址必须为合法的 http:// 或 https:// URL")
    return cleaned


class FetchModelsRequest(BaseModel):
    """拉取自定义模型服务可用模型列表请求体，仅当次请求内存使用。"""

    provider: ModelProviderType = "openai-compatible"
    base_url: str | None = Field(default=None, max_length=512)
    api_key: str = Field(min_length=1, max_length=512, repr=False)

    @field_validator("base_url")
    @classmethod
    def validate_http_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value)

    @field_validator("api_key")
    @classmethod
    def trim_api_key(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("API Key 不能为空")
        return cleaned

    @model_validator(mode="after")
    def require_base_url_for_openai_compatible(self) -> FetchModelsRequest:
        if self.provider == "openai-compatible" and not self.base_url:
            raise ValueError("OpenAI 兼容协议必须填写 Base URL")
        return self


class FetchModelsResponse(BaseModel):
    """自定义模型列表拉取响应体；若自动规范化或补全了路径，返回 resolved_base_url 供前端同步。"""

    models: list[str] = Field(default_factory=list)
    resolved_base_url: str | None = None


class TestModelConnectionRequest(BaseModel):
    """真实对话连通性测试请求体，仅当次请求内存使用，不落库不入日志。"""

    provider: ModelProviderType = "openai-compatible"
    base_url: str | None = Field(default=None, max_length=512)
    api_key: str = Field(min_length=1, max_length=512, repr=False)
    model: str = Field(min_length=1, max_length=128)

    @field_validator("base_url")
    @classmethod
    def validate_http_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value)

    @field_validator("api_key")
    @classmethod
    def trim_api_key(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("API Key 不能为空")
        return cleaned

    @field_validator("model")
    @classmethod
    def trim_model(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Model Name 不能为空")
        return cleaned

    @model_validator(mode="after")
    def require_base_url_for_openai_compatible(self) -> TestModelConnectionRequest:
        if self.provider == "openai-compatible" and not self.base_url:
            raise ValueError("OpenAI 兼容协议必须填写 Base URL")
        return self


class TestModelConnectionResponse(BaseModel):
    """真实对话连通性测试响应体。"""

    ok: bool = True
    latency_ms: int
    reply_preview: str = ""
    resolved_base_url: str | None = None

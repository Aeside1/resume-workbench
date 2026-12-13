"""Agent 上下文压缩边界与首轮官方压缩接入实现（供 #21 领域两级压缩后续替换）。"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

from pydantic_ai.capabilities import ProcessHistory
from pydantic_ai.messages import ModelMessage
from pydantic_ai_harness.compaction import ClearToolResults, SlidingWindowCompaction


@dataclass(frozen=True)
class CompactionPolicy:
    """上下文压缩阈值配置；仅作用于发送给模型的请求窗口，永不删改持久化历史。

    默认按当前模型的上下文窗口比例触发（65% 清理早期工具返回体，80% 滑动窗口截断），
    适配 128K / 200K / 1M 等现代大窗口模型，避免过短的消息条数上限误伤工具密集型对话
    并减少不必要的 Prompt Cache 失效。
    """

    clear_max_messages: int | None = None
    clear_max_tokens: int | None = None
    clear_max_fraction: float | None = 0.65
    clear_keep_pairs: int = 6
    clear_min_clear_tokens: int | None = 2_000
    window_max_messages: int | None = None
    window_max_tokens: int | None = None
    window_max_fraction: float | None = 0.80
    window_keep_messages: int = 40
    context_window: int | None = None
    fallback_context_window: int = 128_000
    preserve_first_user_message: bool = True


class HistoryCompactor(Protocol):
    """抽象上下文压缩协议：封装发送前消息历史裁剪能力，支持未来无缝替换。"""

    def build_capabilities(self) -> list[Any]:
        """返回挂载到 Agent 的 Pydantic AI capabilities 列表。"""


class OfficialHarnessHistoryCompactor:
    """首轮官方默认压缩实现：组合 ProcessHistory 与 pydantic-ai-harness。"""

    def __init__(self, policy: CompactionPolicy | None = None) -> None:
        self.policy = policy or CompactionPolicy()

    @staticmethod
    def _passthrough_hook(messages: list[ModelMessage]) -> list[ModelMessage]:
        """ProcessHistory 统一拦截入口，预留供 #21 挂载自定义前置裁剪逻辑。"""
        return messages

    def build_capabilities(self) -> list[Any]:
        """按「前置 ProcessHistory -> ClearToolResults -> SlidingWindowCompaction」顺序返回压缩能力。"""
        clear_fraction = None if self.policy.clear_max_tokens is not None else self.policy.clear_max_fraction
        window_fraction = None if self.policy.window_max_tokens is not None else self.policy.window_max_fraction
        # 当测试或调用方显式指定短消息条数阈值时，不因 min_clear_tokens 跳过预期清理
        effective_min_clear = (
            self.policy.clear_min_clear_tokens
            if self.policy.clear_max_messages is None and self.policy.clear_max_tokens is None
            else None
        )
        return [
            ProcessHistory(self._passthrough_hook),
            ClearToolResults(
                max_messages=self.policy.clear_max_messages,
                max_tokens=self.policy.clear_max_tokens,
                max_fraction=clear_fraction,
                context_window=self.policy.context_window,
                fallback_context_window=self.policy.fallback_context_window,
                keep_pairs=self.policy.clear_keep_pairs,
                min_clear_tokens=effective_min_clear,
            ),
            SlidingWindowCompaction(
                max_messages=self.policy.window_max_messages,
                max_tokens=self.policy.window_max_tokens,
                max_fraction=window_fraction,
                context_window=self.policy.context_window,
                fallback_context_window=self.policy.fallback_context_window,
                keep_messages=self.policy.window_keep_messages,
                preserve_first_user_message=self.policy.preserve_first_user_message,
            ),
        ]


def default_history_compactor(
    policy: CompactionPolicy | None = None,
    *,
    context_window: int | None = None,
) -> HistoryCompactor:
    """返回当前生效的默认上下文压缩器实例；传入 context_window 时优先按该窗口的百分比触发压缩。"""
    if policy is not None:
        return OfficialHarnessHistoryCompactor(policy=policy)
    if context_window is not None:
        return OfficialHarnessHistoryCompactor(policy=CompactionPolicy(context_window=context_window))
    return OfficialHarnessHistoryCompactor()

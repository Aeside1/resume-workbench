"""Agent 上下文压缩边界与首轮官方压缩接入实现（供 #21 领域两级压缩后续替换）。"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

from pydantic_ai.capabilities import ProcessHistory
from pydantic_ai.messages import ModelMessage
from pydantic_ai_harness.compaction import ClearToolResults, SlidingWindowCompaction


@dataclass(frozen=True)
class CompactionPolicy:
    """上下文压缩阈值配置；仅作用于发送给模型的请求窗口，永不删改持久化历史。"""

    clear_max_messages: int | None = 40
    clear_max_tokens: int | None = 32_000
    clear_keep_pairs: int = 4
    window_max_messages: int | None = 80
    window_max_tokens: int | None = 48_000
    window_keep_messages: int = 30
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
        return [
            ProcessHistory(self._passthrough_hook),
            ClearToolResults(
                max_messages=self.policy.clear_max_messages,
                max_tokens=self.policy.clear_max_tokens,
                keep_pairs=self.policy.clear_keep_pairs,
            ),
            SlidingWindowCompaction(
                max_messages=self.policy.window_max_messages,
                max_tokens=self.policy.window_max_tokens,
                keep_messages=self.policy.window_keep_messages,
                preserve_first_user_message=self.policy.preserve_first_user_message,
            ),
        ]


def default_history_compactor(policy: CompactionPolicy | None = None) -> HistoryCompactor:
    """返回当前生效的默认上下文压缩器实例。"""
    return OfficialHarnessHistoryCompactor(policy=policy)

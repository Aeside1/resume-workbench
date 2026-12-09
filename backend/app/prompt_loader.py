"""工作台 Agent 提示词配置文件加载器：统一从独立文本配置文件读取系统提示词。"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

DEFAULT_WORKBENCH_SYSTEM_PROMPT_PATH = (
    Path(__file__).resolve().parent / "prompts" / "workbench_system_prompt.md"
)


def resolve_workbench_system_prompt_path() -> Path:
    """解析系统提示词配置文件路径，允许通过 WORKBENCH_SYSTEM_PROMPT_PATH 覆写。"""
    custom_path = os.getenv("WORKBENCH_SYSTEM_PROMPT_PATH", "").strip()
    if custom_path:
        return Path(custom_path).expanduser()
    return DEFAULT_WORKBENCH_SYSTEM_PROMPT_PATH


@lru_cache(maxsize=4)
def _read_prompt_file(path_str: str) -> str:
    path = Path(path_str)
    content = path.read_text(encoding="utf-8").strip()
    if not content:
        raise ValueError(f"系统提示词配置文件为空：{path}")
    return content


def load_workbench_system_prompt() -> str:
    """加载工作台 Agent 系统提示词配置文本。"""
    prompt_path = resolve_workbench_system_prompt_path()
    return _read_prompt_file(str(prompt_path))


def clear_prompt_cache() -> None:
    """清空提示词文件读取缓存（主要用于测试或运行时重载）。"""
    _read_prompt_file.cache_clear()

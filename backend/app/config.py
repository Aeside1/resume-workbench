"""应用环境变量配置加载：优先尊重进程已有环境变量，按需从本地 .env 读取默认模型配置。"""

from __future__ import annotations

import os
from collections.abc import Sequence
from pathlib import Path

from dotenv import load_dotenv

DEFAULT_ENV_FILES: tuple[Path, ...] = (
    Path(__file__).resolve().parents[2] / ".env",
    Path(__file__).resolve().parents[1] / ".env",
)


def load_app_env(env_files: Sequence[Path] | None = None) -> list[Path]:
    """加载本地 .env 配置文件；进程显式传入的环境变量优先，且测试可通过 DISABLE_DOTENV=1 禁用。"""
    if os.getenv("DISABLE_DOTENV", "").strip() == "1":
        return []

    candidates: list[Path] = []
    if env_files is not None:
        candidates.extend(Path(item) for item in env_files)
    else:
        custom_env = os.getenv("APP_ENV_FILE", "").strip()
        if custom_env:
            candidates.append(Path(custom_env))
        candidates.extend(DEFAULT_ENV_FILES)

    loaded: list[Path] = []
    seen: set[Path] = set()
    for path in candidates:
        resolved = path.resolve()
        if resolved in seen or not resolved.is_file():
            continue
        seen.add(resolved)
        load_dotenv(resolved, override=False, encoding="utf-8")
        loaded.append(resolved)
    return loaded

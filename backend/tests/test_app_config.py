"""应用本地 .env 配置加载单元测试。"""

from __future__ import annotations

from pathlib import Path

from app.config import load_app_env


def test_load_app_env_reads_deepseek_config_without_overwriting_existing(tmp_path: Path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(
            [
                "DEEPSEEK_API_KEY=sk-from-dotenv-file",
                "DEEPSEEK_BASE_URL=https://api.deepseek.com",
                "AGENT_DEFAULT_PROVIDER=deepseek",
                "AGENT_DEFAULT_MODEL=deepseek-chat",
            ]
        ),
        encoding="utf-8",
    )

    monkeypatch.delenv("DISABLE_DOTENV", raising=False)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_BASE_URL", raising=False)
    monkeypatch.setenv("AGENT_DEFAULT_MODEL", "deepseek-reasoner")

    loaded = load_app_env([env_file])

    assert loaded == [env_file.resolve()]
    import os

    assert os.getenv("DEEPSEEK_API_KEY") == "sk-from-dotenv-file"
    assert os.getenv("DEEPSEEK_BASE_URL") == "https://api.deepseek.com"
    assert os.getenv("AGENT_DEFAULT_MODEL") == "deepseek-reasoner"


def test_load_app_env_skips_when_disabled(tmp_path: Path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("DEEPSEEK_API_KEY=sk-should-not-load\n", encoding="utf-8")

    monkeypatch.setenv("DISABLE_DOTENV", "1")
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)

    assert load_app_env([env_file]) == []
    import os

    assert os.getenv("DEEPSEEK_API_KEY") is None

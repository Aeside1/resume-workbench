"""接口契约测试：把方案/简历亮点与对话/Agent 相关路由固化为快照，防止前后端路径/字段静默漂移。

快照由本测试生成（缺失时写入并失败，提示核对后提交）；前端 `frontend/src/api.contract.test.ts`
读取对应快照断言前端调用都存在对应后端路由。
"""

import json
from pathlib import Path

from app.main import app


CONTRACTS_DIR = Path(__file__).resolve().parents[2] / "frontend" / "src" / "contracts"
PLAN_CONTRACT = CONTRACTS_DIR / "openapi-plan-paths.json"
CONVERSATION_CONTRACT = CONTRACTS_DIR / "openapi-conversation-paths.json"
# 快照放在前端源码树内：web 镜像的构建上下文只有 `frontend/`，而 `npm run build` 会
# typecheck 测试文件，放在仓库根会导致容器内构建失败。
PLAN_TRACKED_PREFIXES = (
    "/api/resume-plans",
    "/api/resume-descriptions",
    "/api/work-contents/{content_id}/resume-descriptions",
)
CONVERSATION_TRACKED_PREFIXES = ("/api/conversations",)
HTTP_METHODS = ("get", "post", "patch", "delete", "put")


def collect_contract(prefixes: tuple[str, ...]) -> dict:
    schema = app.openapi()
    entries: dict[str, dict] = {}
    for path, operations in schema["paths"].items():
        if not any(path.startswith(prefix) for prefix in prefixes):
            continue
        for method, operation in operations.items():
            if method not in HTTP_METHODS:
                continue
            entry: dict = {}
            body = operation.get("requestBody")
            if body is not None:
                json_schema = body["content"]["application/json"]["schema"]
                ref = json_schema.get("$ref")
                if not ref and "anyOf" in json_schema:
                    ref = next((item.get("$ref") for item in json_schema["anyOf"] if "$ref" in item), None)
                if ref:
                    name = ref.rsplit("/", 1)[-1]
                    entry["request_fields"] = sorted(schema["components"]["schemas"][name].get("properties", {}))
            entries[f"{method.upper()} {path}"] = entry
    return dict(sorted(entries.items()))


def _assert_contract_matches(contract_path: Path, prefixes: tuple[str, ...], label: str) -> None:
    current = collect_contract(prefixes)
    if not contract_path.exists():
        contract_path.parent.mkdir(parents=True, exist_ok=True)
        contract_path.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        raise AssertionError(f"契约快照缺失，已生成 {contract_path}；请核对内容后提交")

    expected = json.loads(contract_path.read_text(encoding="utf-8"))
    added = sorted(set(current) - set(expected))
    removed = sorted(set(expected) - set(current))
    assert not removed, f"契约快照里的{label}路由已从后端消失：{removed}；若是有意删除，请同步更新快照"
    assert not added, f"后端新增了未登记的{label}路由：{added}；请更新快照并确认前端是否需要接入"
    for key, entry in current.items():
        assert expected[key] == entry, f"{key} 的请求体字段与快照不一致：{expected[key]} != {entry}"


def test_plan_routes_match_committed_contract():
    _assert_contract_matches(PLAN_CONTRACT, PLAN_TRACKED_PREFIXES, "方案/亮点")


def test_conversation_routes_match_committed_contract():
    _assert_contract_matches(CONVERSATION_CONTRACT, CONVERSATION_TRACKED_PREFIXES, "对话/Agent")

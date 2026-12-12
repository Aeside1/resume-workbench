# 领域文档

## 开始探索前

- 读取 `docs/CONTEXT.md`。
- 读取 `docs/adr/` 下与当前工作相关的 ADR。
- 使用 `CONTEXT.md` 中定义的领域术语。

## 文档结构

这是一个单上下文仓库：

```text
/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── CONTEXT.md
│   ├── adr/
│   └── agents/
├── backend/
└── frontend/
```

## 术语使用

Issue 标题、设计说明、重构建议和测试名称中的领域概念，应使用 `CONTEXT.md` 中定义的标准术语。

## ADR 冲突

如果当前方案与既有 ADR 冲突，应先明确指出冲突，再决定是否调整方向。

## ADR 维护边界

- **演进用状态表达，禁止叠补丁**：决策被后续推翻或部分推翻时，直接将头部状态更新为 `Superseded` / `Partially Superseded` 并指明取代它的 ADR，清理失效段落，不在文末层层追加修正补遗。
- **只记架构取舍，不混入过程存证**：ADR 记录难以逆转的决策、关键替代方案与非显而易见的代价；不写入测试通过数、打桩跑分、本地 `.worktrees/` 路径、具体代码标识符缓存或手工 `## 修订记录` 流水账（这类信息留在代码、PR 与 Git 历史中）。
- **单一事实源**：已在 `docs/CONTEXT.md` 或 `AGENTS.md` 固化的领域术语、业务边界与编码禁令，在 ADR 中只引用不复述。

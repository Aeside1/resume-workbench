# ADR 008: 采用 Pydantic AI 作为进程内低约束 Agent 引擎

- **状态（Status）**：Accepted（已确认）
- **日期（Date）**：2026-10-22
- **关联文档**：[ARCHITECTURE.md](../ARCHITECTURE.md)、[ADR 007](007-conversation-console-and-confirmation-cards.md)

---

## 1. 背景（Context）

2.0 的对话式经历整理主路径（[ADR 007](007-conversation-console-and-confirmation-cards.md)）对后端 Agent 运行时提出七项硬约束：

1. **多轮工具循环**：支持模型自主读取上下文与调用提案工具，而非单次文本补全；
2. **多协议模型兼容**：同时支持 OpenAI 兼容协议（DeepSeek 等）、Anthropic、Gemini 等；
3. **跨请求会话恢复**：多轮上下文持久化，浏览器断线重连不丢失；
4. **流式事件输出**：文本增量、工具调用与提案事件映射为浏览器 SSE；
5. **强类型结构化提案**：支持 schema 校验与自动重试；
6. **单进程自托管**：部署环境为单台 2C-2G 云服务器（Docker Compose + Python/FastAPI 单体），不另起运行时或重型编排基础设施；
7. **低约束循环**：控制流归模型自主决定，代码只提供工具面、预算与输出契约，不预先写死状态图。

## 2. 决策要点（Decisions）

### 2.1 唯一 Agent 引擎：Pydantic AI，运行于 FastAPI 进程内

- 工具调用循环由 Pydantic AI 内部驱动，不自研 Agent 循环，也不引入图编排框架；
- 控制流交给模型，工程护栏集中在三处：**工具白名单**（读直接执行，写仅产待确认提案）、**预算闸门**（`UsageLimits` 限制请求数、工具调用数与 token 上限）、**结构化输出契约**（提案工具参数或 `ToolOutput` 强制走工具调用交付，跨供应商稳定，不依赖各家 strict JSON schema 支持）；
- 提案模型直接采用 Pydantic 定义，与 FastAPI 现有 schema 同构。

### 2.2 多协议配置在模型层，用户自备 Key 仅存浏览器本地

- 模型以 `provider:model` 与可选 `base_url` 配置；业务层按**能力表**（`streaming` / `tool_call` / `strict_schema` / `context_window`）做降级决策，业务代码禁止出现按供应商名称分支；
- 系统默认提供 DeepSeek；用户可自带 API Key / 模型 / 接口地址，自备配置**仅保存在浏览器本地**，请求时经 HTTPS 附带，后端仅在本次运行内存中使用，不落库、不记日志；
- 跨供应商容灾采用 `FallbackModel`（随库升级复核兼容形态）。

### 2.3 提案闸门：Agent 无直接写库与 shell 能力

- Agent 仅挂载经历资产层的读取工具与提案工具（具体读写范围与审批流见 [ADR 007](007-conversation-console-and-confirmation-cards.md) §2.3、§2.4），不提供文件读写或 shell 执行能力；
- 正式写入在用户确认后经现有 REST 接口完成，因此无需框架级 durable interrupt（一轮交付提案即结束，确认属独立请求），暂不使用 deferred tools。

### 2.4 会话与长任务：会话表 + 事件表，不引入第二套基础设施

- 对话消息通过 `ModelMessagesTypeAdapter` 序列化持久化至 PostgreSQL 会话表；
- 单轮运行可能长于单次 HTTP 连接：在 FastAPI 进程内以 `asyncio` 后台任务驱动流式运行并将事件追加写入事件表，前端断线后按 `session_id` 重放恢复；
- 接受“进程重启仅中断正在运行的当前轮、按轮次边界恢复”的代价，**不引入 Temporal / DBOS / Redis** 等额外组件。

### 2.5 上下文压缩：统一走 `ProcessHistory` 边界，分阶段落地

- 压缩仅作用于发往模型的请求窗口，**永不删除或改写数据库保存的完整对话历史**，统一经 Pydantic AI 的 `ProcessHistory` 钩子接入以保持可替换性；
- **分阶段策略**：2.0 首轮（issue `#10`）先采用 Pydantic AI 官方生态默认压缩兜底防溢出；面向简历整理场景的自建两级压缩（裁剪早期读取工具大体积返回体 + 完整轮次边界滚动摘要）单拆为 issue `#21`，完成后通过同一 `ProcessHistory` 边界平滑替换。

### 2.6 单一通用 Agent

全站只维护一个通用 Agent，由模型自主理解对话意图，不按入口拆分子 Agent 或路由 Profile；快捷操作仅注入任务提示词，不切换循环与工具集合，意图误解由确认卡片（[ADR 007](007-conversation-console-and-confirmation-cards.md) §2.5）兜底。

## 3. 候选方案与取舍（Alternatives Considered）

| 方案 | 结论 | 核心取舍理由 |
| --- | --- | --- |
| **Pydantic AI** | **采纳** | 唯一同时满足单进程 Python、多协议、`UsageLimits`、流式、Pydantic 结构化输出与低约束循环；会话与压缩自拼装成本可控 |
| LangGraph | 否决 | 图编排把外层控制流写死在代码节点与边上，适合阶段固定、需并行扇出或合规多级签字的流程；简历整理是开放式探索，下一步取决于刚读到的内容，过早画图会把新增能力的成本从「加工具/改提示」抬升为「改图结构」 |
| pi SDK / RPC | 否决 | 沿用其「单循环 + 精简工具 + 会话记录」架构判断，但不引入其 Node ≥ 22 多进程运行时（避免多用户进程运维、文件系统会话隔离与 `bash` 安全边界成本） |
| OpenAI Agents SDK / Claude Agent SDK | 否决 | 前者默认绑定 Responses API 跨协议脆弱，后者仅限 Anthropic |
| Agno / Mastra | 否决 | Agno 生态成熟度不足；Mastra 需另起 Node 运行时 |
| 自研最小循环 | 否决 | 重复造工具调用、重试、流式、预算与多协议适配轮子，长期维护成本高 |

> 例外重评触发条件：仅当未来出现外部强制的固定多阶段流程（如合规审核、强制分片并行汇总）时，才对该单一路径局部评估图编排，不影响写作主循环。

## 4. 防腐边界与影响（Guardrails & Consequences）

### 防腐边界

1. **三份框架无关契约**：提案 schema、SSE 事件协议、会话与事件表结构不依赖 Pydantic AI 内部类型，未来可替换引擎层；
2. **锁定依赖小版本**：固定 `pydantic-ai` 小版本，避免主版本演进无预警破坏行为；
3. **单一编排原则**：不叠加第二个编排框架（LangGraph / Temporal / DBOS）；
4. **测试不直连真实模型**：自动化单测使用框架测试模型注入确定性响应，真实多供应商仅做冒烟验证。

### 影响

- **正面**：维持单 Python 进程与单镜像部署形态；多协议切换只改配置；结构化提案与后端契约同构。
- **代价与风险**：需自行维护会话持久化与领域上下文压缩；长任务占用 API 进程内存并需设并发上限，进程重启会中断运行中的单轮；不同供应商模型的规划与提案质量存在差异，需靠能力表、预算上限与端到端评测收口。

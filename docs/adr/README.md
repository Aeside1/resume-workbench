# 架构决策记录（ADR）索引

按 4 个正交架构层组织，每篇只承载一项长期有效的架构决策。开始前可按当前任务涉及的层次查阅对应 ADR；领域术语统一以 [CONTEXT.md](../CONTEXT.md) 为准。

| 层次 | 编号 | 决策主题 | 核心边界 |
| --- | --- | --- | --- |
| **1. 身份与访问边界** | [ADR 001](001-flatten-domain-to-user.md) | 废除多工作区，模型扁平化至用户账号 | 经历资产与简历方案直挂 `User`，服务端由认证上下文解析归属 |
| | [ADR 002](002-guest-read-only-workbench.md) | 免登录游客工作台（前端静态只读示例） | 认证非入口闸门；游客零存储零请求，2.0 默认落地对话页登录引导 |
| **2. 核心领域模型** | [ADR 003](003-resume-plan-reference-and-archive-model.md) | 简历方案引用模型、留档边界与组合—投递分离 | 亮点独立成表双列引用、读时装配 vs 写时留档、409 删除守卫、编排区常驻正文 |
| **3. 前端视觉与空间布局** | [ADR 004](004-heroui-native-visuals-and-token-theming.md) | HeroUI 原生视觉基线与单一语义 Token 主题 | 视觉实体与布局骨架分层、颜色仅在 Token 层定义一次、深浅色同步、信息密度克制 |
| | [ADR 005](005-workbench-shell-canvas-and-focus-region.md) | 工作台顶栏外壳、长画布与非模态专注写作区 | 顶栏导航 + 内容区页头、列表/长画布解耦、专注区文档流内替换、队列落盘与退场动效 |
| | [ADR 006](006-responsive-layout-and-container-queries.md) | 自适应弹性布局与窗口/容器双判据 | `640 / 1024 / 1280` 三条线、壳层 `@media` vs 内容区 `@container`、触控与 `dvh` |
| | [ADR 009](009-brand-identity-and-mark-system.md) | 统一品牌标识体系与流光字标规范 | 流光连韵 `W` 单路径字标、青紫四段渐变 Token、Favicon 白盾与站内无框双载体、唯一自定义 SVG 例外 |
| **4. 2.0 Agent 交互与引擎** | [ADR 007](007-conversation-console-and-confirmation-cards.md) | 对话即控制台与只读确认卡片审批契约 | 对话主控制台仅管资产层、先初稿再追问、分层分轮无依赖、整轮提交走 REST 守卫 |
| | [ADR 008](008-pydantic-ai-in-process-agent-engine.md) | 采用 Pydantic AI 的进程内低约束 Agent 引擎 | 单进程低约束循环、多协议能力表、本地自备 Key、会话事件重放与 `ProcessHistory` 压缩边界 |

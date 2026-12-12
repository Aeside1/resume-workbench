# ADR 006: 工作区在壳内展开与编排区正文常驻

- **状态（Status）**：Superseded by [ADR 007](007-focus-expands-in-content-area.md), [ADR 011](011-conversation-centric-workbench.md)（外壳形态已被取代；§2.2 内容区页头与 §2.3 编排区常驻正文两条结论沿用）
- **日期（Date）**：2026-09-15
- **关联文档**：[ADR 001](001-ui-redesign-workbench-and-focus-canvas.md)、[ADR 007](007-focus-expands-in-content-area.md)、[ADR 011](011-conversation-centric-workbench.md)

---

## 1. 背景（Context）

[ADR 001](001-ui-redesign-workbench-and-focus-canvas.md) 曾规定进入经历画布或简历方案编辑器时隐藏全局导航并接管整屏。实际使用中发现「进入某段经历或某份方案」是高频日常操作，不应切断全局模块导航；同时，简历方案编排区此前需切到「预览」才能看到亮点正文，且条目缺少清晰来源标识。

## 2. 决策要点（Decisions）

### 2.1 外壳形态（已被取代）

本 ADR 曾将外壳划分为 `hub` / `workspace` / `zen` 三种形态（仅 Zen 整屏接管，分组画布与方案编辑器保留侧栏）。该划分随后被两项决策取代：

- [ADR 007](007-focus-expands-in-content-area.md) 取消了 Zen 的整屏接管；
- [ADR 011](011-conversation-centric-workbench.md) 将全局导航迁至顶栏，退役左侧侧边栏并引入以对话为中心的 `conversation` 形态。

### 2.2 「返回 / 标题 / 保存态 / 动作」下沉到内容区页头（沿用）

工作视图（分组画布、简历方案编辑器，及后来由 [ADR 007](007-focus-expands-in-content-area.md) 纳入的专注写作区）的返回入口、对象标题、保存态与场景动作统一由内容区自带页头承担，不占用全局壳层导航。

### 2.3 编排区常驻显示条目正文与组合名（沿用）

- 简历方案编辑器中每条条目直接展示组合名 `具体工作内容标题 · 简历亮点名称`（经历分组已显示于块抬头，不在条目名重复）及完整亮点正文；
- 「预览」回归整体排版与阅读检查职责，不再是查看内容的唯一入口；「文稿中打印工作内容标题」开关仅作用于文稿与预览输出。

## 3. 影响（Consequences）

- **正面**：工作视图与全局导航解耦，模块切换无须先退出子视图；方案编排时所见即所得，减少反复切换预览的往返。
- **代价**：各工作视图需自行接入内容区页头与保存态反馈。

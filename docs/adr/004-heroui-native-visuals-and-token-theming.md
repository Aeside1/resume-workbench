# ADR 004: 全面采用 HeroUI 原生视觉与单一 Token 主题体系

- **状态（Status）**：Accepted（已确认）
- **日期（Date）**：2026-09-19
- **关联文档**：[CONTEXT.md](../CONTEXT.md)、[ADR 003](003-resume-plan-reference-and-archive-model.md)、[ADR 009](009-brand-identity-and-mark-system.md)、[AGENTS.md](../../AGENTS.md)

---

## 1. 背景（Context）

早期界面虽名义引入 HeroUI，实际仍由原生 HTML + 数百处硬编码 hex 色值堆叠，缺乏 `.dark` 深色主题机制，且自定义 CSS 用大量 `!important` 对抗覆写框架默认样式，形成“引入框架却手工重写框架”的高维护成本。

## 2. 决策要点（Decisions）

### 2.1 接受 HeroUI 原生视觉作为设计基线

放弃对组件像素级细节的手工覆写，以 HeroUI 默认视觉为呈现基线，并确保构建链接入 `@tailwindcss/vite` 使 `@heroui/styles` 完整编译生效：

- 不为还原旧自定义 CSS 而在 HeroUI 组件上对抗式覆写外观；
- 允许圆角、阴影、内边距与 hover 动效随 HeroUI 默认值演进，风格向框架靠拢是有意接受的取舍。

### 2.2 视觉实体 HeroUI 化，布局骨架保留语义容器

- **视觉实体**（卡片、按钮、徽章、弹窗、抽屉、标签页、表单控件、分隔线、骨架屏）统一使用 HeroUI 组件；经历资产页的「简历亮点提炼」抽屉采用 HeroUI 原生模态 `Drawer`（背板、焦点陷阱、Esc 与背景 `inert` 交由框架处理，接受切换具体工作内容前需先关闭抽屉的交互代价；简历方案编辑器的非模态历史面板属独立场景，见 [ADR 003](003-resume-plan-reference-and-archive-model.md) §2.5）。
- **布局骨架**（grid/flex 容器、间距、定位、多栏结构）保留原生容器 + 语义 class，颜色、圆角与边框仅读取 HeroUI 语义变量。

### 2.3 颜色仅在 HeroUI 语义 Token 定义一次

- `@heroui/styles` 内置的语义变量集（`--background`、`--surface`、`--foreground`、`--muted`、`--border`、`--accent`、`--success`、`--warning`、`--danger` 等及对应 `.dark` 变体）是主题唯一真相来源，通过在 `<html>` 上切换 `.dark` 统一响应（深浅色同步交付，不拆双轨改造）。
- 样式表中禁止散落硬编码色值；仅允许在根样式 Token 定义层声明品牌主色（如 `--accent`）与成对深浅色私有语义变量（如 `--tag-*`）。

### 2.4 信息密度与界面去繁就简

不在卡片上堆砌零散状态微标签（如 `材料 ✓`、`数据 ✓`），界面视觉重心聚焦经历基本信息、具体工作内容与简历亮点正文。

## 3. 影响（Consequences）

- **正面**：主题维护面收敛到单一语义变量层，深浅色天然同步，消除对抗式样式覆写；日常编码护栏同步固化于 [AGENTS.md](../../AGENTS.md)。
- **代价**：放弃对基础控件的像素级定制，以及模态抽屉打开时点击切换另一具体工作内容的非标交互。

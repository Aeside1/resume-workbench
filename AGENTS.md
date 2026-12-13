# 简历工作台工程协作约定

## Agent skills

### Issue tracker

本仓库使用 **GitHub Issues** 管理需求规格和开发任务（仓库 `Aeside1/resume-workbench`），所有操作走 `gh` CLI。原先的 `.scratch/` 本地 Markdown 约定**已废弃**，不要再往那里写规格或任务。详见 `docs/agents/issue-tracker.md`。

**Spec 拆分与交付粒度（本地 tickets + 整包 feature 合并）**：

- **GitHub Issues 保持精炼**：仅承载顶层需求规格（`spec`）、独立功能或缺陷 issue，避免把过程性拆分碎票发上 GitHub。
- **执行拆分子 tickets 仅落本地**：推进大型 `spec` 时拆分出的执行子 tickets 统一保存在本地 `.worktrees/tickets/<issue号>/`（已被 `.gitignore` 忽略，附本地看板与依赖关系），用于阶段规划与进度跟踪。
- **整包 feature 合并交付**：同一 `spec` issue 下的全部本地 tickets 在该 issue 对应的单一 feature 分支与隔离 worktree 内按切片逐步提交；整体完成、全绿关卡并通过 `code-review` 后，作为一个完整 feature 合并进 `main` 推送 GitHub。

### Issue 起草与发布纪律

**GitHub issue 是协作方的正式文档，不是草稿本。** 严禁边想边建、边建边改：先建票再连续 `gh issue edit` 换标题、扩范围、重写正文，视为违规。

1. **起草只在本地**：草稿写在 `.worktrees/issue-drafts/<slug>.md`（已被 `.gitignore` 忽略），反复推演、增删都在这个文件里完成，不触碰 GitHub。
2. **定稿自检**（发布前逐条确认，给自己看）：
   - 问题能用一句话复述，且与草稿标题一致；
   - 事实与证据可复现（命令、实测数字、取值时间与提交号）；
   - 范围写清楚，**不做什么**也写清楚；
   - 验收项是可执行、可判定的，不是「优化一下」；
   - 「待明确」已收敛为可决策的问题（最好带默认建议），发布后不会被结构性推翻；
   - 术语与 `docs/CONTEXT.md`、相关 ADR 口径一致，冲突处显式标注；
   - 标签、关联票、依赖关系已确定。
3. **发布前必须经用户 review**：把标题 + 全文（或 `--body-file` 的实际内容）交付用户确认，得到明确同意后才可 `gh issue create` / `gh issue edit --title/--body`。
4. **发布后的内容修改同样要先 review**：改范围、改验收、补结论都先给对方看 diff 或整段新旧对照，同意后再写入；只有用户明确说「直接改 / 直接发」才可跳过一次确认，且不构成后续默认。
5. **例外（流程性写入）**：认领 --add-assignee 默认允许；triage 标签、回填 ## Answer、关闭票面按下一节「写权限」执行（需当轮授权，或由用户自己动手）。除此之外的 GitHub 写入一律先 review。

### Issue / PR 写权限（硬约束：默认只读）

GitHub 上的 **issue 与 PR（标题、正文、评论、review、标签、状态、关联）是仓库资产，不是 Agent 的草稿本或工作日志**。过程记录、推演、待办、验收笔记一律留在本地（`.worktrees/issue-drafts/`、`.worktrees/` 下的探针产物）或交付汇报里，**不要往票面 / PR 上贴**。

**Agent 对 issue 与 PR 默认只有读权限**；任何写入都必须由用户在当轮明确授权，逐条执行，不得推断、不得「顺手」、不得从「把这张票做完」推导出「可以改票面 / 往 PR 上补一段」。

| 操作 | 默认 | 允许的情形 |
|---|---|---|
| 读票面 / 评论 / 依赖 / 标签 / PR diff | 允许 | — |
| `--add-assignee @me`（认领） | 允许 | 用户说「认领 #n」「做这张票」 |
| triage 标签（`needs-triage` → `ready-for-agent` 等） | **需授权** | 用户明确说「放行 / 打标签」；否则先问 |
| 新建独立 issue（执行拆分子 tickets 只落本地 `.worktrees/tickets/<n>/`，不建 GitHub 子 issue） | **需授权** | 用户明确要求新建 |
| 评论（包括 `## Answer`、PR 评论、进展汇报） | **需授权** | 用户明确说「回填 / 发评论」；「帮我开着 PR」不等于「可以往 PR 上写评论」 |
| 改标题 / 改正文 / 改 PR 描述 | **需授权** | 用户明确说「直接改」 |
| 推分支（更新已有 PR 的 diff） | 需授权 | 用户要求「开 PR / 更新 PR」；只推代码，不碰 PR 文字 |
| **关闭 / 重开 issue、合并 / 关闭 PR** | **禁止自动执行** | 只能用户自己在验收后动手，或用户明确说「关掉 #n / 合了」 |
| 删除 / 编辑已有评论 | **禁止**（除非用户要求） | 用户明确要求撤销 |


**验收顺序固定，不可跳步**：

```text
实现 → 关卡全绿 → 推分支 + 开 PR（截图/证据在 PR 里可看） → 用户验收 → 用户（或经明确授权的 Agent）关闭票面、回填 Answer
```

**「实现完成」不等于「可以关票」。** 无论交付目标里怎么写「完成定义」，只要用户还没验收，Agent 就不许把票关掉、不许自作主张回填 Answer、不许把标签改成「已完成」一类状态。目标文本里的「关闭」只能理解为「验收通过后的收口动作」，不是 Agent 可以自行触发的权限。

**误写后的处理**：一旦发现自己已经越权写入（擅自关闭 / 擅自评论 / 擅自改标签 / 往 PR 上贴进展），立即停止一切后续 GitHub 写入，把「当前状态 + 我写了什么（逐条链接）+ 可选回滚方式（重开、删除评论、改回标签）」列给用户，由用户选；不许为了「收拾干净」再写一次。


### Triage labels

本仓库使用 5 个标准 triage 标签：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。详见 `docs/agents/triage-labels.md`。

### Domain docs

本仓库使用单上下文领域文档结构：领域文档维护在 `docs/`（`CONTEXT.md` 为术语唯一来源），ADR 文件维护在 `docs/adr/`。详见 `docs/agents/domain.md`。

### Issue 交付流程

认领并交付一张票的完整流程（读票与放行判断 → `gh` 认领 → fork branch + `git worktree` 隔离 → 独立 compose 栈与端口 → 全绿关卡 → 中文 commit → `code-review` → 推分支开 PR → **用户验收** → 回填 `## Answer` 并关闭）见 `docs/agents/issue-delivery.md`。

- Agent 侧强制版：`.pi/skills/issue-delivery/SKILL.md`（skills 自动加载，也可 `/skill:issue-delivery`）。
- 一句话启动：pi 里 `/claim-issue <编号或 URL>`（模板 `.pi/prompts/claim-issue.md`）。
- 硬约束：一个顶层 issue（含其下全部本地执行 tickets）对应一条 fork 分支（`<type>/<n>-<slug>`）和一个 worktree（`.worktrees/issue<n>-<slug>`），按本地切片分步提交、整包合并交付；不动主工作区检出、容器与端口；关卡必须真跑；交付前必过 `code-review`；**issue 与 PR 上的任何写入（评论、改描述、标签、关票、合 PR）以「Issue / PR 写权限」那节的授权表为准——票面与 PR 不是草稿本**。

## 前端组件与样式规范（HeroUI / React Aria）

为防止 HeroUI / React Aria 组件在生产环境或弹窗内渲染失效与交互异常，必须遵循以下规则：

1. **点击交互统一使用 `onPress`**：
   HeroUI `Button` 基于 React Aria，内部使用 `usePress` 机制。点击交互必须使用 `onPress` 属性（或同时兼容 `onClick`），严禁仅写 `onClick` 导致真实浏览器中点击无效。
2. **卡片内嵌套操作严格隔离**：
   当卡片整体可点击跳转时，卡片底部的操作按钮区域（如归档、删除）必须与卡片主体点击区域物理解耦（不在包含按钮的 Footer 上绑定父级点击），并在按钮回调中阻断事件冒泡，防止操作时误触发卡片跳转。
3. **全局基础组件样式以 HeroUI 为准，严禁对抗式覆盖**：
   已接入 `@tailwindcss/vite`，`@heroui/styles` 中的 `@apply` 会被正常编译，HeroUI 组件（Button/Card/Chip/Modal/Select 等）的默认变体样式可直接生效。因此**严禁**再用 `button[data-slot="button"] { … !important }` 这类全局 `!important` 规则去重写框架外观（此类文件已删除，如 `styles/components/buttons.css`）。若个别组件确有需要，应通过语义变量或组件自身的 `variant`/`size` 属性表达，而非覆盖框架。
4. **统一图标与框架组件规范（避免手搓图标并全面适配深浅色模式）**：
   开发界面与交互组件时，尽量避免自行手写内联 SVG 矢量代码或使用纯文本字符（如“x”、“+”等）充当图标，优先统一使用框架（`@heroui/react`）内置提供的组件或官方标准图标（如 `CloseIcon`、`IconPlus` 等）。所有组件与图标必须整体适配 HeroUI 的浅色（Light）与深色（Dark）模式切换，图标颜色统一采用 `currentColor` 随文本语义流转，背景、文本与边框优先使用语义化主题变量（如 `var(--surface)`、`var(--foreground)`、`var(--border)`、`var(--muted)` 等）或配置 `.dark` 变体，严禁写死绝对明暗色值导致暗色模式下失真或元素不可见。
5. **严禁在界面与文案中使用 Emoji 字符**：
   全项目严禁在任何界面展示文本、空状态占位符、操作引导、按钮图标或系统提示中硬编码 Emoji 字符（如 📝、💡、🚀 等），杜绝 AI Demo 的廉价玩具质感。空状态与各类视觉传达应统一使用框架内置标准矢量图标组件或纯净利落的工程级排版布局。
6. **优先复用框架与项目既有能力，严禁无故手写单独维护的替代实现（硬约束）**：
   涉及组件交互、折叠展开、弹窗浮层、动效过渡、状态与表单原语等需求时，**必须优先复用项目已引入框架及统一模块原生维护的能力**（例如 `@heroui/react` 内置组件、`framer-motion` 与 `frontend/src/features/motion.ts` 统一动画配置、后端既有框架/SDK 原语等），杜绝为图省事另起炉灶手写 CSS/JS 替代方案（如手搓 `max-height` / `grid-template-rows` 折叠动画、自建下拉/弹窗状态机等），避免引入大量隐性长期维护成本。仅当框架能力确实无法覆盖的**必要例外场景**才允许自定义实现，且**动手前必须明确向用户发出警告、说明框架限制与后续维护成本，经用户讨论抉择确认后方可采用例外方案**。

## 并行工作区与本地环境隔离

当使用 `git worktree` 并行开发（例如实验分支与 `main` 同时运行）时，严禁与主工作区共用同一套 Docker 容器与端口，必须为当前工作区创建独立的一套：

1. **独立 compose 项目名**：
   一律用 `-p` 指定专属项目名（如 `-p resume-workbench-<slug>`），使容器、网络与数据卷自动带前缀，与主工作区彻底隔离。严禁对主工作区的栈执行 `down`、`stop` 或重建。
2. **端口不得与主工作区冲突**：
   主工作区默认占用 `5173`（web）、`8000`（api）、`5432`（db）。并行工作区必须改用另一组端口（约定自 `5174` / `8001` / `5433` 起顺延），启动前先用 `docker ps` 确认未被占用。
3. **隔离配置以本地文件维护，不进版本库**：
   覆盖用的 compose 文件放在已被 `.gitignore` 忽略的 `.worktrees/` 下。注意 Compose 合并时对 `ports` 是**追加而非替换**（`-f` 叠加会导致新旧端口同时保留、依旧冲突），因此必须写**独立完整的 compose 文件**，并用 `--project-directory` 指向当前工作区以保证 `build` 上下文正确。
4. **前端 API 地址与后端 CORS 必须指向本工作区**：
   前端构建期用 `--build-arg VITE_API_URL=http://localhost:<api端口>` 注入，否则会回退到默认的 `8000` 而把页面请求打到主工作区的 API；后端用 `CORS_ORIGINS` 环境变量（逗号分隔）放开本工作区的来源端口，否则浏览器会因跨源被拦截。
5. **启动与验证**：
   在 worktree 根目录执行：

   ```bash
   docker compose -p resume-workbench-<slug> --project-directory . \
     -f ../docker-compose.<slug>.yml up -d --build
   ```

   启动后必须确认三点：`docker ps` 中两套容器端口互不冲突；`curl http://localhost:<api端口>/api/health` 返回 `{"status":"ok"}`；前端首页可访问。

## Git 协作规范

1. **Commit Message 统一使用中文**：
   本仓库的所有 Git 提交信息（commit message）必须统一使用中文编写，采用清晰的 `类型(模块): 简述` 格式，正文列明关键变更点，严禁使用纯英文 commit。

## Review

1. 在每次完成 issue 后交付结果前，请先调用 skill`code-review` 进行验收审查后再向用户汇报回复。

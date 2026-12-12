# ADR 001: 工作台列表与经历长画布解耦

- **状态（Status）**：Partially Superseded（外壳与导航被 [ADR 007](007-focus-expands-in-content-area.md)、[ADR 011](011-conversation-centric-workbench.md) 取代；平台宽度定位被 [ADR 010](010-responsive-and-flexible-layout.md) 取代）
- **日期（Date）**：2026-09-12
- **关联文档**：[CONTEXT.md](../CONTEXT.md)、[ADR 003](003-adopt-heroui-native-visuals-and-single-token-theming.md)、[ADR 007](007-focus-expands-in-content-area.md)、[ADR 010](010-responsive-and-flexible-layout.md)、[ADR 011](011-conversation-centric-workbench.md)

---

## 1. 背景（Context）

早期原型在同一屏内纵向堆叠导航、经历列表和底部长表单，回忆与整理一段经历时需要反复上下滚动，界面被边框和输入框切碎，难以连贯通读与推敲。

## 2. 决策要点（Decisions）

### 2.1 经历列表与经历长画布解耦

将经历管理拆分为两个内容视图：

- **经历列表页**：以卡片流展示各经历分组摘要，负责浏览、新建与归档筛选；
- **经历长画布**：点击某段经历后进入独立长画布，自上而下顺序排布「经历概况 → 具体工作内容卡片流（支持块级查看/就地编辑及简历亮点挂接）」，宽屏下右侧配备吸附式伴随大纲（TOC Mini-map）用于定位与统计。

> 外壳形态演进：本 ADR 原设的「左侧全局侧边栏 + 进画布隐藏侧栏接管整屏」已先后被 [ADR 007](007-focus-expands-in-content-area.md)（内容区展开）与 [ADR 011](011-conversation-centric-workbench.md)（顶栏全局导航、对话页为默认入口）取代，列表与长画布的内容区解耦继续有效。

### 2.2 信息密度与设计去繁就简

- 不在卡片上堆砌零散的状态微标签（如 `材料 ✓`、`数据 ✓`）；
- 界面聚焦经历基本信息、具体工作内容与简历亮点正文，减少视觉噪音。

### 2.3 平台与主题设计规范

- **UI 设计系统**：采用 HeroUI 设计规范并提供浅色 / 深色双主题（具体落地规则见 [ADR 003](003-adopt-heroui-native-visuals-and-single-token-theming.md)）；
- **平台宽度**：原「第一阶段仅面向桌面宽屏」已被 [ADR 010](010-responsive-and-flexible-layout.md) 取代，全站按三档窄屏与桌面弹性让位。

## 3. 影响（Consequences）

- **正面**：单段经历的阅读与写作获得连续画布心流，消除列表与底部表单之间的视线断层。
- **代价**：浏览其他经历或切换模块需先返回或通过顶栏导航切换，而非单页同屏浏览。

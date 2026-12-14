import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConfirmationCardPayload } from '../../api'
import { restoreMatchMedia, stubViewportWidth } from '../../test/matchMedia'
import { ConfirmCardDeck } from './ConfirmCardDeck'

afterEach(() => {
  restoreMatchMedia()
  cleanup()
})

function makeCard(overrides: Partial<ConfirmationCardPayload> = {}): ConfirmationCardPayload {
  return {
    card_id: 'card_1',
    turn_id: 'turn_1',
    operation: 'create',
    target_level: 'resume_highlight',
    target_id: null,
    parent_id: 10,
    path_names: ['星河科技 · 后端开发实习', '支付对账自动化', '技术深度版'],
    target_version: null,
    before_snapshot: null,
    proposed_payload: {
      label: '技术深度版',
      content: '设计并实现支付对账规则引擎，支撑每日自动对账。'
    },
    reference_plan_names: [],
    has_next_layer: false,
    status: 'pending',
    decision: null,
    feedback: null,
    error_detail: null,
    applied_entity_id: null,
    ...overrides
  }
}

describe('ConfirmCardDeck 只读确认卡片组件', () => {
  it('头部明确展示操作与资产层级胶囊，面包屑按公司/项目与职位图标分段，正文保持完全只读', () => {
    const card = makeCard({ group_type: 'internship' })
    render(
      <ConfirmCardDeck
        turnId="turn_1"
        cards={[card]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    const region = screen.getByRole('region', {
      name: '新建简历亮点：星河科技 · 后端开发实习 / 支付对账自动化 / 技术深度版'
    })
    expect(within(region).getByText('新建')).toBeInTheDocument()
    const levelBadge = region.querySelector('[data-level-badge="resume_highlight"]')
    expect(levelBadge).toHaveTextContent('简历亮点')

    const pathNav = within(region).getByRole('navigation', { name: '卡片所属对象' })
    expect(within(pathNav).getByText('星河科技')).toBeInTheDocument()
    expect(within(pathNav).getByText('后端开发实习')).toBeInTheDocument()
    expect(pathNav.querySelector('[data-icon-kind="公司"]')).toBeInTheDocument()
    expect(pathNav.querySelector('[data-icon-kind="职位"]')).toBeInTheDocument()
    expect(within(pathNav).getByText('支付对账自动化')).toBeInTheDocument()
    expect(within(pathNav).getByText('技术深度版')).toBeInTheDocument()
    expect(within(pathNav).queryByRole('link')).not.toBeInTheDocument()

    // 简历亮点正文保留星芒图标与亮点标题行，去掉冗余「亮点角度」「简历正文条目」提示文本，且完全只读
    expect(within(region).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(region).queryByText('亮点角度')).not.toBeInTheDocument()
    expect(within(region).queryByText('简历正文条目')).not.toBeInTheDocument()
    expect(within(region).getByRole('heading', { name: '技术深度版' })).toBeInTheDocument()
    expect(region.querySelector('.cc-highlight-sheet')).toBeInTheDocument()
    expect(within(region).getByText('设计并实现支付对账规则引擎，支撑每日自动对账。')).toBeInTheDocument()

    // 控制栏极简：单卡不出现翻页器、不出现「提交本轮决定」、无统计小字、无「全部确认」
    expect(screen.queryByRole('button', { name: '全部确认' })).not.toBeInTheDocument()
    expect(screen.queryByText(/未选/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '提交本轮决定' })).not.toBeInTheDocument()
  })

  it('单张卡片点击确认、拒绝或提交反馈后直接提交，无需额外点击提交本轮决定', () => {
    const onSubmit = vi.fn()
    const card = makeCard({ card_id: 'single_1' })
    const { rerender } = render(
      <ConfirmCardDeck
        turnId="turn_single"
        cards={[card]}
        settled={false}
        onSubmitDecisions={onSubmit}
      />
    )

    expect(screen.queryByRole('button', { name: '提交本轮决定' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确认' }))
    expect(onSubmit).toHaveBeenLastCalledWith([{ card_id: 'single_1', decision: 'confirm' }])

    fireEvent.click(screen.getByRole('button', { name: '拒绝' }))
    expect(onSubmit).toHaveBeenLastCalledWith([{ card_id: 'single_1', decision: 'reject' }])

    fireEvent.click(screen.getByRole('button', { name: '反馈' }))
    fireEvent.change(screen.getByLabelText('对这张卡片的反馈'), { target: { value: '换个更有量化感的表述' } })
    fireEvent.click(screen.getByRole('button', { name: '提交反馈' }))
    expect(onSubmit).toHaveBeenLastCalledWith([
      { card_id: 'single_1', decision: 'feedback', feedback: '换个更有量化感的表述' }
    ])

    // 切为多卡时才渲染「提交本轮决定」
    rerender(
      <ConfirmCardDeck
        turnId="turn_multi_check"
        cards={[card, makeCard({ card_id: 'single_2', path_names: ['星河科技', '工作2', '角度2'] })]}
        settled={false}
        onSubmitDecisions={onSubmit}
      />
    )
    expect(screen.getByRole('button', { name: '提交本轮决定' })).toBeDisabled()
  })

  it('区分公司实习与独立项目图标，并为经历分组、工作内容、简历亮点呈现对应版式隐喻', () => {
    const projectCard = makeCard({
      card_id: 'c_project_work',
      operation: 'create',
      target_level: 'work_content',
      group_type: 'project',
      path_names: ['分布式缓存引擎', '一致性哈希分片'],
      proposed_payload: {
        title: '一致性哈希分片',
        detailed_record: '实现虚拟节点哈希环与平滑扩容迁移。'
      }
    })
    render(
      <ConfirmCardDeck
        turnId="turn_proj"
        cards={[projectCard]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )
    const region = screen.getByRole('region', {
      name: '新建工作内容：分布式缓存引擎 / 一致性哈希分片'
    })
    expect(region.querySelector('[data-level-badge="work_content"]')).toHaveTextContent('工作内容')
    expect(region.querySelector('[data-icon-kind="项目"]')).toBeInTheDocument()
    expect(region.querySelector('[data-icon-kind="公司"]')).not.toBeInTheDocument()
    expect(region.querySelector('.cc-work-sheet')).toBeInTheDocument()
  })

  it('简历亮点与经历分组描述等操作卡片正文支持安全 Markdown 语法渲染', () => {
    const mdCard = makeCard({
      card_id: 'c_md_hl',
      operation: 'create',
      target_level: 'resume_highlight',
      proposed_payload: {
        label: '架构沉淀版',
        content:
          '为旧系统各仓库构建**面向人类开发者与 Agent 的多层级模块 README 体系**，沉淀项目结构与开发约定，**降低项目接手与 AI 辅助开发时的上下文获取成本**。'
      }
    })
    render(
      <ConfirmCardDeck
        turnId="turn_md"
        cards={[mdCard]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    const strongs = Array.from(document.querySelectorAll('.cc-highlight strong')).map((el) => el.textContent)
    expect(strongs).toEqual([
      '面向人类开发者与 Agent 的多层级模块 README 体系',
      '降低项目接手与 AI 辅助开发时的上下文获取成本'
    ])
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument()
  })

  it('正确渲染新建经历分组、新建具体工作内容（含长文折叠）、归档、被引用删除与修改保底视图', () => {
    const longRecord = '第一段工作内容详细记录。'.repeat(40)
    const cards: ConfirmationCardPayload[] = [
      makeCard({
        card_id: 'c_group',
        operation: 'create',
        target_level: 'experience_group',
        path_names: ['星河科技 · 后端开发实习'],
        proposed_payload: {
          name: '星河科技 · 后端开发实习',
          type: 'internship',
          organization: '星河科技',
          start_date: '2025-07-01',
          end_date: '2025-12-01',
          description: '参与交易平台后端开发。'
        }
      }),
      makeCard({
        card_id: 'c_work',
        operation: 'create',
        target_level: 'work_content',
        path_names: ['星河科技', '支付对账自动化'],
        proposed_payload: {
          title: '支付对账自动化',
          detailed_record: longRecord
        }
      }),
      makeCard({
        card_id: 'c_archive',
        operation: 'archive',
        target_level: 'work_content',
        target_id: 22,
        path_names: ['星河科技', '内部运维脚本'],
        before_snapshot: { title: '内部运维脚本', detailed_record: '维护日常脚本' },
        reference_plan_names: ['后端开发 · 2026 秋招']
      }),
      makeCard({
        card_id: 'c_delete',
        operation: 'delete',
        target_level: 'resume_highlight',
        target_id: 33,
        path_names: ['星河科技', '订单优化', '技术深度版'],
        before_snapshot: { label: '技术深度版', content: '引入二级缓存降低延迟。' },
        reference_plan_names: ['后端开发 · 2026 秋招']
      }),
      makeCard({
        card_id: 'c_update',
        operation: 'update',
        target_level: 'resume_highlight',
        target_id: 44,
        path_names: ['星河科技', '订单优化', '结果导向版'],
        before_snapshot: { content: '旧版本正文' },
        proposed_payload: { content: '新版本正文' }
      })
    ]

    render(
      <ConfirmCardDeck
        turnId="turn_types"
        cards={cards}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    // 1. 经历分组
    expect(screen.getByText('实习经历')).toBeInTheDocument()
    expect(screen.getByText('实习')).toBeInTheDocument()
    expect(screen.getAllByText('星河科技').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('2025-07-01 – 2025-12-01')).toBeInTheDocument()
    expect(screen.getByText('参与交易平台后端开发。')).toBeInTheDocument()

    // 2. 具体工作内容（长正文可展开/收起）
    fireEvent.click(screen.getByRole('button', { name: '下一张卡片' }))
    expect(screen.getByRole('heading', { name: '支付对账自动化' })).toBeInTheDocument()
    const expandBtn = screen.getByRole('button', { name: '展开完整正文' })
    fireEvent.click(expandBtn)
    expect(screen.getByRole('button', { name: '收起正文' })).toBeInTheDocument()

    // 3. 归档
    fireEvent.click(screen.getByRole('button', { name: '下一张卡片' }))
    expect(screen.getByText('归档')).toBeInTheDocument()
    expect(screen.getByText('后端开发 · 2026 秋招')).toBeInTheDocument()

    // 4. 被引用删除：确认按钮变为「暂不可删除」并禁用
    fireEvent.click(screen.getByRole('button', { name: '下一张卡片' }))
    expect(screen.getByText('删除')).toBeInTheDocument()
    expect(screen.getByText('引入二级缓存降低延迟。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '暂不可删除' })).toBeDisabled()

    // 5. 改写简历亮点字符级对照视图（原文 / 新文）
    fireEvent.click(screen.getByRole('button', { name: '下一张卡片' }))
    expect(screen.getByText('修改')).toBeInTheDocument()
    expect(screen.getByText('原文')).toBeInTheDocument()
    expect(screen.getByText('新文')).toBeInTheDocument()
    expect(document.querySelector('del')).toHaveTextContent('旧')
    expect(document.querySelector('ins')).toHaveTextContent('新')
  })

  it('单卡反复改选、跨卡反馈草稿严格隔离，选定后自动跳下一张未决定卡片', () => {
    const onSubmit = vi.fn()
    const cards = [
      makeCard({ card_id: 'c1', path_names: ['经历A', '工作1', '版本一'] }),
      makeCard({ card_id: 'c2', path_names: ['经历A', '工作1', '版本二'] })
    ]

    render(
      <ConfirmCardDeck
        turnId="turn_multi"
        cards={cards}
        settled={false}
        onSubmitDecisions={onSubmit}
      />
    )

    expect(screen.getByText('1 / 2')).toBeInTheDocument()

    // 在卡 1 点「反馈」并保存意见 -> 自动跳转到卡 2
    fireEvent.click(screen.getByRole('button', { name: '反馈' }))
    const input1 = screen.getByLabelText('对这张卡片的反馈')
    fireEvent.change(input1, { target: { value: '请补充并发 QPS 数据' } })
    fireEvent.click(screen.getByRole('button', { name: '保存反馈' }))

    expect(screen.getByText('2 / 2')).toBeInTheDocument()

    // 卡 2 点「反馈」，意见框应为空（不与卡 1 串台）
    fireEvent.click(screen.getByRole('button', { name: '反馈' }))
    const input2 = screen.getByLabelText('对这张卡片的反馈')
    expect(input2).toHaveValue('')
    fireEvent.change(input2, { target: { value: '精简至 35 字以内' } })
    fireEvent.click(screen.getByRole('button', { name: '保存反馈' }))

    // 翻回卡 1，验证卡 1 意见保留且可改选为「确认」
    fireEvent.click(screen.getByRole('button', { name: '上一张卡片' }))
    expect(screen.getByText('请补充并发 QPS 数据')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确认' }))

    // 跳到未决定的情况没有了（因为卡 2 已选），全部选定可提交
    const submitBtn = screen.getByRole('button', { name: '提交本轮决定' })
    expect(submitBtn).toBeEnabled()
    fireEvent.click(submitBtn)

    expect(onSubmit).toHaveBeenCalledWith([
      { card_id: 'c1', decision: 'confirm' },
      { card_id: 'c2', decision: 'feedback', feedback: '精简至 35 字以内' }
    ])
  })

  it('已失效（stale）卡片禁用确认并展示失效提示，提交后摘要行支持展开回看', () => {
    const staleCard = makeCard({
      card_id: 'c_stale',
      status: 'stale',
      error_detail: '目标工作内容已在页面被修改'
    })

    const { rerender } = render(
      <ConfirmCardDeck
        turnId="turn_stale"
        cards={[staleCard]}
        settled={false}
        submitError="部分卡片提交受阻"
        onSubmitDecisions={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: '确认' })).toBeDisabled()
    expect(screen.getByText('卡片已失效')).toBeInTheDocument()
    expect(screen.getByText('目标工作内容已在页面被修改')).toBeInTheDocument()
    expect(screen.getByText('部分卡片提交受阻')).toBeInTheDocument()

    // 结算收起状态
    const settledCards: ConfirmationCardPayload[] = [
      makeCard({ card_id: 's1', status: 'applied', decision: 'confirm', applied_entity_id: 101 }),
      makeCard({
        card_id: 's2',
        status: 'feedback',
        decision: 'feedback',
        path_names: ['星河科技', '支付对账', '结果导向版'],
        feedback: '增加降本百分比',
        proposed_payload: { label: '结果导向版', content: '上线后节省财务对账人力。' }
      }),
      makeCard({
        card_id: 's3',
        status: 'rejected',
        decision: 'reject',
        path_names: ['星河科技', '支付对账', '精简版']
      })
    ]

    rerender(
      <ConfirmCardDeck
        turnId="turn_stale"
        cards={settledCards}
        settled
        onSubmitDecisions={vi.fn()}
      />
    )

    const committedList = screen.getByLabelText('本轮已执行结果')
    expect(within(committedList).getByText(/已写入 · 支付对账自动化 · 技术深度版/)).toBeInTheDocument()
    expect(within(committedList).getByText(/已反馈修改意见 · 支付对账 · 结果导向版/)).toBeInTheDocument()
    expect(within(committedList).getByText(/已拒绝 · 支付对账 · 精简版/)).toBeInTheDocument()

    // 点击摘要行展开回看正文与意见，再次点击收起（由 framer-motion AnimatePresence 托管卸载）
    const feedbackRow = within(committedList).getByRole('button', { name: /已反馈修改意见/ })
    expect(feedbackRow).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(feedbackRow)
    expect(feedbackRow).toHaveAttribute('aria-expanded', 'true')
    expect(within(committedList).getByText('上线后节省财务对账人力。')).toBeInTheDocument()
    expect(within(committedList).getByText('增加降本百分比')).toBeInTheDocument()

    fireEvent.click(feedbackRow)
    expect(feedbackRow).toHaveAttribute('aria-expanded', 'false')
  })

  it('修改具体工作内容：左右对照、折叠「展开未改动内容」（无段数统计）、展开后顶栏出现「恢复折叠」并可复位', () => {
    const beforeDoc = [
      '## 段落一\n\n未改动开头段一。',
      '## 段落二\n\n未改动开头段二。',
      '## 段落三\n\n改动前的直接上文。',
      '## 段落四\n\n原功能实现描述，包含旧逻辑。',
      '## 段落五\n\n改动后的直接下文。',
      '## 段落六\n\n未改动末尾段一。',
      '## 段落七\n\n未改动末尾段二。'
    ].join('\n\n')

    const afterDoc = [
      '## 段落一\n\n未改动开头段一。',
      '## 段落二\n\n未改动开头段二。',
      '## 段落三\n\n改动前的直接上文。',
      '## 段落四\n\n新功能实现描述，包含新规则与 <script>alert(1)</script> 文本。',
      '## 段落五\n\n改动后的直接下文。',
      '## 段落六\n\n未改动末尾段一。',
      '## 段落七\n\n未改动末尾段二。'
    ].join('\n\n')

    const workEditCard = makeCard({
      card_id: 'c_work_edit',
      operation: 'update',
      target_level: 'work_content',
      target_id: 20,
      path_names: ['星河科技', '支付对账自动化'],
      before_snapshot: {
        title: '支付对账工具',
        detailed_record: beforeDoc
      },
      proposed_payload: {
        title: '支付对账自动化平台',
        detailed_record: afterDoc
      }
    })

    const { container } = render(
      <ConfirmCardDeck
        turnId="turn_work_diff"
        cards={[workEditCard]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    // 标题对照与 XSS 安全免疫
    expect(screen.getByText('工作标题')).toBeInTheDocument()
    expect(container.querySelector('script')).toBeNull()

    // 初始折叠态：直接上下文可见，窗口外连续 >= 2 块被折叠；无「恢复折叠」、无段数统计
    expect(screen.getAllByText('改动前的直接上文。').length).toBeGreaterThan(0)
    expect(screen.queryByText('未改动开头段一。')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '恢复折叠' })).not.toBeInTheDocument()

    const gapButtons = screen.getAllByRole('button', { name: '展开未改动内容' })
    expect(gapButtons).toHaveLength(2)
    expect(screen.queryByText(/展开\s*\d+/)).not.toBeInTheDocument()

    // 点击第一个「展开未改动内容」：内容无缝融入正文流，正文内不留收起条，顶栏右侧浮现「恢复折叠」
    fireEvent.click(gapButtons[0])
    expect(screen.getAllByText('未改动开头段一。').length).toBeGreaterThan(0)
    expect(screen.getAllByText('未改动开头段二。').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /收起/ })).not.toBeInTheDocument()

    const resetBtn = screen.getByRole('button', { name: '恢复折叠' })
    expect(resetBtn).toBeInTheDocument()
    fireEvent.click(resetBtn)

    // 复位后恢复默认折叠
    expect(screen.queryByText('未改动开头段一。')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '恢复折叠' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '展开未改动内容' })).toHaveLength(2)
  })

  it('窄屏（≤640px）修改具体工作内容转为单列上下对照，带区块标签且未改动上下文仅展示一份', () => {
    stubViewportWidth(390)
    const beforeDoc = [
      '上下文段。',
      '原实现细节。',
      '原即将删除段。'
    ].join('\n\n')
    const afterDoc = [
      '上下文段。',
      '新实现细节。',
      '新增扩展段。'
    ].join('\n\n')

    const card = makeCard({
      card_id: 'c_mobile_diff',
      operation: 'update',
      target_level: 'work_content',
      target_id: 21,
      path_names: ['星河科技', '对账服务'],
      before_snapshot: { title: '对账服务', detailed_record: beforeDoc },
      proposed_payload: { detailed_record: afterDoc }
    })

    render(
      <ConfirmCardDeck
        turnId="turn_mobile_diff"
        cards={[card]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    // 上下文段在单列模式只展示一次（不重复渲染）
    expect(screen.getAllByText('上下文段。')).toHaveLength(1)
    // 明确区块标签
    expect(screen.getByText('原文')).toBeInTheDocument()
    expect(screen.getByText('修改后')).toBeInTheDocument()
  })

  it('被引用拦截（reference_conflict）更新 reference_plan_names 时自动撤销该卡 confirm 为 undecided 并保留其他卡草稿', () => {
    const c1 = makeCard({
      card_id: 'c_keep_feedback',
      path_names: ['经历A', '工作1', '版本一']
    })
    const c2Delete = makeCard({
      card_id: 'c_delete_blocked',
      operation: 'delete',
      target_level: 'work_content',
      target_id: 20,
      path_names: ['经历A', '旧工作项'],
      before_snapshot: { title: '旧工作项', detailed_record: '旧内容' },
      proposed_payload: {},
      reference_plan_names: []
    })

    const { rerender } = render(
      <ConfirmCardDeck
        turnId="turn_ref_reset"
        cards={[c1, c2Delete]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    // 卡 1 填写并保存反馈，自动跳到卡 2
    fireEvent.click(screen.getByRole('button', { name: '反馈' }))
    fireEvent.change(screen.getByLabelText('对这张卡片的反馈'), { target: { value: '保留关键指标' } })
    fireEvent.click(screen.getByRole('button', { name: '保存反馈' }))
    expect(screen.getByText('2 / 2')).toBeInTheDocument()

    // 卡 2 先选「确认」，全部选定可提交
    fireEvent.click(screen.getByRole('button', { name: '确认' }))
    expect(screen.getByRole('button', { name: '提交本轮决定' })).toBeEnabled()

    // 后端返回 409 reference_conflict 并带回 reference_plan_names
    rerender(
      <ConfirmCardDeck
        turnId="turn_ref_reset"
        cards={[
          c1,
          {
            ...c2Delete,
            reference_plan_names: ['后端校招方案'],
            error_detail: '该具体工作内容正被简历方案引用'
          }
        ]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    // 卡 2 从 confirm 自动复位为 undecided（禁止提交与禁用确认按钮），卡 1 的反馈草稿仍完整保留
    expect(screen.getByRole('button', { name: '暂不可删除' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '提交本轮决定' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '上一张卡片' }))
    expect(screen.getByRole('button', { name: '反馈' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('保留关键指标')).toBeInTheDocument()
  })

  it('修改具体工作内容额外字段 result_data 与新建卡片统一展示「结果数据」', () => {
    const updateWork = makeCard({
      card_id: 'c_work_result',
      operation: 'update',
      target_level: 'work_content',
      target_id: 22,
      path_names: ['经历A', '网关治理'],
      before_snapshot: { title: '网关治理', result_data: 'P99 180ms' },
      proposed_payload: { result_data: 'P99 95ms' }
    })
    render(
      <ConfirmCardDeck
        turnId="turn_work_result"
        cards={[updateWork]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )
    expect(screen.getByText('结果数据')).toBeInTheDocument()
  })

  it('超长三层面包屑标记单行弹性截断层级并通过 Tooltip 容器挂载完整路径回看', () => {
    const longPathCard = makeCard({
      card_id: 'c_long_path',
      group_type: 'internship',
      path_names: [
        '安点科技有限公司 · 基础架构与后端开发实习生',
        '面向人类开发者与 Agent 的多层级模块 README 体系与基线压测平台建设',
        '性能基线与自动验证闭环版'
      ],
      proposed_payload: {
        label: '性能基线与自动验证闭环版',
        content: '沉淀标准化压测脚本与多层级文档。'
      }
    })
    render(
      <ConfirmCardDeck
        turnId="turn_long_path"
        cards={[longPathCard]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    const pathNav = screen.getByRole('navigation', { name: '卡片所属对象' })
    expect(pathNav).toHaveAttribute(
      'data-full-path',
      '安点科技有限公司 · 基础架构与后端开发实习生 › 面向人类开发者与 Agent 的多层级模块 README 体系与基线压测平台建设 › 性能基线与自动验证闭环版'
    )
    expect(pathNav.querySelector('.cc-path-token--primary')).toHaveTextContent('安点科技有限公司')
    expect(pathNav.querySelector('.cc-path-token--role')).toHaveTextContent('基础架构与后端开发实习生')
    expect(pathNav.querySelector('.cc-path-item--middle')).toHaveTextContent(
      '面向人类开发者与 Agent 的多层级模块 README 体系与基线压测平台建设'
    )
    expect(pathNav.querySelector('.cc-path-item.is-current')).toHaveTextContent('性能基线与自动验证闭环版')
  })

  it('Markdown 表格通过带外框滚动容器渲染标准表头与单元格', () => {
    const tableCard = makeCard({
      card_id: 'c_md_table',
      operation: 'create',
      target_level: 'work_content',
      path_names: ['安点科技', '性能压测基线'],
      proposed_payload: {
        title: '性能压测基线',
        detailed_record: '| 指标 | 优化前 | 优化后 |\n| --- | --- | --- |\n| 耗时 | 220s | 21s |'
      }
    })
    render(
      <ConfirmCardDeck
        turnId="turn_md_table"
        cards={[tableCard]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    const wrap = document.querySelector('.cc-md-table-wrap')
    expect(wrap).toBeInTheDocument()
    expect(wrap?.querySelectorAll('thead th')).toHaveLength(3)
    expect(wrap?.querySelectorAll('tbody td')).toHaveLength(3)
    expect(screen.getByText('21s')).toBeInTheDocument()
  })

  it('2.0 操作卡片与修改对照共享统一 Markdown 渲染（支持 ==高亮== 与 prose 排版）', () => {
    const updateCard = makeCard({
      card_id: 'c_md_diff_prose',
      operation: 'update',
      target_level: 'resume_highlight',
      path_names: ['安点科技', '性能压测基线', '量化版'],
      before_snapshot: { label: '量化版', content: '压测耗时从 ==220s== 降到 50s' },
      proposed_payload: { content: '压测耗时从 ==220s== 降到 ==21s==' }
    })
    render(
      <ConfirmCardDeck
        turnId="turn_md_diff_prose"
        cards={[updateCard]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    const diffContainers = document.querySelectorAll('.cc-md.prose')
    expect(diffContainers.length).toBeGreaterThan(0)
    const marks = document.querySelectorAll('mark.md-highlight')
    expect(marks.length).toBeGreaterThan(0)
  })

  it('2.0 修改对照中的代码块 Diff 不会因高亮 span 与 <del>/<ins> 交叉产生畸形 DOM', () => {
    const codeCard = makeCard({
      card_id: 'c_md_code_diff',
      operation: 'update',
      target_level: 'work_content',
      path_names: ['安点科技', '压测脚本'],
      before_snapshot: { detailed_record: '```ts\nconst timeout = 300\n```' },
      proposed_payload: { detailed_record: '```ts\nconst timeout = 45\n```' }
    })
    render(
      <ConfirmCardDeck
        turnId="turn_md_code_diff"
        cards={[codeCard]}
        settled={false}
        onSubmitDecisions={vi.fn()}
      />
    )

    const codeNodes = document.querySelectorAll('.cc-md pre code')
    expect(codeNodes.length).toBeGreaterThanOrEqual(2)
    expect(document.querySelectorAll('.cc-md pre code .hljs-keyword')).toHaveLength(0)
    expect(document.querySelector('.cc-md pre code del')).toHaveTextContent('300')
    expect(document.querySelector('.cc-md pre code ins')).toHaveTextContent('45')
  })
})

import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, type ConfirmationCardPayload } from '../../api'
import type { Session } from '../../session'
import { savePersonalModelConfig } from './modelSettings'
import { ConversationWorkspace } from './ConversationWorkspace'

vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../apiErrors')>('../../apiErrors')
  const { apiModuleMock } = await import('../../test/apiMock')
  return { ...actual, ...apiModuleMock() }
})

const mocked = vi.mocked(api)

const mockSession: Session = {
  token: 'user-token',
  user: { id: 1, email: 'user@example.com' }
}

function makeHighlightCard(id: string, label: string, content: string): ConfirmationCardPayload {
  return {
    card_id: id,
    turn_id: 'turn_1',
    operation: 'create',
    target_level: 'resume_highlight',
    target_id: null,
    parent_id: 20,
    path_names: ['星河科技', '支付对账自动化', label],
    target_version: null,
    before_snapshot: null,
    proposed_payload: { label, content },
    reference_plan_names: [],
    has_next_layer: false,
    status: 'pending',
    decision: null,
    feedback: null,
    error_detail: null,
    applied_entity_id: null
  }
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.resetAllMocks()
  mocked.conversations.mockResolvedValue([])
})

afterEach(cleanup)

describe('ConversationWorkspace 对话主界面与垂直闭环（T4）', () => {
  it('空白首屏以输入框为中心并给出常用开头建议，点击填入输入框', () => {
    render(<ConversationWorkspace session={mockSession} />)

    expect(screen.getByRole('heading', { name: '对话即控制台' })).toBeInTheDocument()
    const starterBtn = screen.getByRole('button', { name: '为某项工作提炼亮点' })
    fireEvent.click(starterBtn)

    const textbox = screen.getByLabelText('输入消息') as HTMLTextAreaElement
    expect(textbox.value).toContain('提炼几版不同侧重的简历亮点')
  })

  it('发送消息创建对话并流式渲染回复、折叠过程与多张确认卡片，待处理期间禁用主输入，提交后收起并解锁', async () => {
    const card1 = makeHighlightCard('c1', '技术深度版', '设计支付对账规则引擎，支持 6 种渠道自动核对。')
    const card2 = makeHighlightCard('c2', '结果导向版', '交付支付对账工具，减少财务每日 2 小时核对时间。')

    mocked.createConversation.mockResolvedValue({
      id: 99,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 99,
      turn_id: 'turn_1',
      user_message_seq: 1,
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({
        seq: 2,
        event_type: 'step',
        data: { turn_id: 'turn_1', phase: 'tool_call', tool_name: 'read_work_content', tool_call_id: 'tc_1' }
      })
      options.onEvent({
        seq: 3,
        event_type: 'step',
        data: { turn_id: 'turn_1', phase: 'tool_result', tool_name: 'read_work_content', tool_call_id: 'tc_1' }
      })
      options.onEvent({
        seq: 4,
        event_type: 'text_delta',
        data: { turn_id: 'turn_1', delta: '我已为你整理两版不同侧重的简历亮点，请逐张确认。' }
      })
      options.onEvent({
        seq: 5,
        event_type: 'proposal',
        data: { ...card1 }
      })
      options.onEvent({
        seq: 6,
        event_type: 'proposal',
        data: { ...card2 }
      })
      options.onEvent({
        seq: 7,
        event_type: 'turn_end',
        data: { turn_id: 'turn_1', has_pending_cards: true, card_count: 2, output: '' }
      })
    })
    mocked.submitTurnDecisions.mockResolvedValue({
      conversation_id: 99,
      turn_id: 'turn_1',
      status: 'idle',
      cards: [
        { ...card1, status: 'applied', decision: 'confirm', applied_entity_id: 501 },
        { ...card2, status: 'rejected', decision: 'reject' }
      ],
      auto_continued: false,
      next_turn_id: null
    })

    render(<ConversationWorkspace session={mockSession} />)

    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '帮我提炼支付对账的简历亮点' } })
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))

    await waitFor(() => expect(screen.getByText('我已为你整理两版不同侧重的简历亮点，请逐张确认。')).toBeInTheDocument())

    // 默认折叠的过程步骤可展开
    const processBtn = screen.getByRole('button', { name: '过程 · 1 步' })
    expect(processBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(processBtn)
    expect(screen.getByText('读取具体工作内容与已有亮点')).toBeInTheDocument()

    // 待处理卡片存在时，底部主输入框与发送按钮禁用
    const composer = screen.getByLabelText('输入消息')
    expect(composer).toBeDisabled()
    expect(composer).toHaveAttribute('placeholder', '请先完成并提交本轮确认卡片的决定')
    expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled()

    // 选定两张卡决定并提交
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确认' }))
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }))

    fireEvent.click(screen.getByRole('button', { name: '提交本轮决定' }))

    await waitFor(() => expect(mocked.submitTurnDecisions).toHaveBeenCalledWith('user-token', 99, 'turn_1', {
      decisions: [
        { card_id: 'c1', decision: 'confirm' },
        { card_id: 'c2', decision: 'reject' }
      ]
    }))

    // 提交后收起为摘要行并解锁主输入框
    const settledList = await screen.findByLabelText('本轮已执行结果')
    expect(within(settledList).getByText(/已写入 · 支付对账自动化 · 技术深度版/)).toBeInTheDocument()
    expect(within(settledList).getByText(/已拒绝 · 支付对账自动化 · 结果导向版/)).toBeInTheDocument()
    expect(screen.getByLabelText('输入消息')).toBeEnabled()
  })

  it('提交决定遇 409 stale 与 reference_conflict 时展示冲突详情并保留其余决定草稿', async () => {
    const c1 = makeHighlightCard('c1', '技术深度版', '内容一')
    const c2: ConfirmationCardPayload = {
      card_id: 'c2',
      turn_id: 'turn_1',
      operation: 'delete',
      target_level: 'work_content',
      target_id: 20,
      parent_id: 10,
      path_names: ['星河科技', '旧脚本'],
      target_version: '2026-01-01T00:00:00Z',
      before_snapshot: { title: '旧脚本', detailed_record: '正文' },
      proposed_payload: {},
      reference_plan_names: [],
      has_next_layer: false,
      status: 'pending',
      decision: null,
      feedback: null,
      error_detail: null,
      applied_entity_id: null
    }

    mocked.conversations.mockResolvedValue([
      {
        id: 12,
        title: '已有对话',
        title_locked: false,
        status: 'awaiting_decision',
        active_turn_id: 'turn_1',
        has_pending_cards: true,
        total_requests: 1,
        total_tool_calls: 1,
        total_input_tokens: 10,
        total_output_tokens: 10,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.conversation.mockResolvedValue({
      id: 12,
      title: '已有对话',
      title_locked: false,
      status: 'awaiting_decision',
      active_turn_id: 'turn_1',
      has_pending_cards: true,
      total_requests: 1,
      total_tool_calls: 1,
      total_input_tokens: 10,
      total_output_tokens: 10,
      created_at: '',
      updated_at: '',
      events: [
        { id: 1, seq: 1, turn_id: 'turn_1', event_type: 'user_message', payload: { turn_id: 'turn_1', content: '删除旧脚本', context_refs: [] }, created_at: '' },
        { id: 2, seq: 2, turn_id: 'turn_1', event_type: 'proposal', payload: c1 as unknown as Record<string, unknown>, created_at: '' },
        { id: 3, seq: 3, turn_id: 'turn_1', event_type: 'proposal', payload: c2 as unknown as Record<string, unknown>, created_at: '' }
      ],
      turns: [{ turn_id: 'turn_1', settled: false, cards: [c1, c2] }]
    })
    mocked.submitTurnDecisions.mockRejectedValueOnce(
      new ApiError('部分确认卡片因目标已变更或被简历方案引用而无法写入', 409, {
        message: '部分确认卡片因目标已变更或被简历方案引用而无法写入',
        conflicts: [
          {
            card_id: 'c2',
            reason: 'reference_conflict',
            message: '该具体工作内容正被简历方案引用，请改选「拒绝」或「反馈」',
            reference_plan_names: ['后端校招方案']
          }
        ]
      })
    )

    render(<ConversationWorkspace session={mockSession} />)
    fireEvent.click(await screen.findByText('已有对话'))
    await waitFor(() => expect(screen.getByText('1 / 2')).toBeInTheDocument())

    // c1 选确认，c2 也先选确认（当时未返回引用列表，提交时触发 409）
    fireEvent.click(screen.getByRole('button', { name: '确认' }))
    fireEvent.click(screen.getByRole('button', { name: '确认' }))
    fireEvent.click(screen.getByRole('button', { name: '提交本轮决定' }))

    await waitFor(() =>
      expect(screen.getByText('该具体工作内容正被简历方案引用，请改选「拒绝」或「反馈」')).toBeInTheDocument()
    )
    expect(screen.getByText('后端校招方案')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '暂不可删除' })).toBeDisabled()

    // c1 原先选的「确认」被完整保留，用户只需改选 c2 为「拒绝」即可重新提交
    fireEvent.click(screen.getByRole('button', { name: '上一张卡片' }))
    expect(screen.getByRole('button', { name: '确认' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('发送消息遇到 503 模型未配置时恢复输入并展示可关闭错误提示', async () => {
    mocked.createConversation.mockResolvedValue({
      id: 50,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockRejectedValueOnce(
      new ApiError('默认模型尚未配置服务端密钥', 503)
    )

    render(<ConversationWorkspace session={mockSession} />)
    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '帮我梳理实习经历' } })
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('默认模型尚未配置服务端密钥')
    expect(screen.getByLabelText('输入消息')).toHaveValue('帮我梳理实习经历')

    fireEvent.click(screen.getByRole('button', { name: '关闭错误提示' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('ConversationWorkspace 分层续流、@ 引用经历与 / 快捷任务（T6）', () => {
  it('提交含反馈或 has_next_layer=true 决定后平滑衔接下一轮 SSE，保持旧轮摘要与新轮待决卡片隔离', async () => {
    const turn1GroupCard: ConfirmationCardPayload = {
      card_id: 'c_group',
      turn_id: 'turn_1',
      operation: 'create',
      target_level: 'experience_group',
      target_id: null,
      parent_id: null,
      path_names: ['云帆科技'],
      target_version: null,
      before_snapshot: null,
      proposed_payload: {
        name: '云帆科技',
        type: 'internship',
        organization: '云帆科技',
        description: '支付清结算系统研发实习'
      },
      reference_plan_names: [],
      has_next_layer: true,
      status: 'pending',
      decision: null,
      feedback: null,
      error_detail: null,
      applied_entity_id: null
    }
    const turn1WorkCard: ConfirmationCardPayload = {
      card_id: 'c_work_draft',
      turn_id: 'turn_1',
      operation: 'create',
      target_level: 'work_content',
      target_id: null,
      parent_id: 10,
      path_names: ['云帆科技', '订单幂等改造'],
      target_version: null,
      before_snapshot: null,
      proposed_payload: {
        title: '订单幂等改造',
        detailed_record: '初稿正文'
      },
      reference_plan_names: [],
      has_next_layer: false,
      status: 'pending',
      decision: null,
      feedback: null,
      error_detail: null,
      applied_entity_id: null
    }
    const turn2WorkCard: ConfirmationCardPayload = {
      ...turn1WorkCard,
      card_id: 'c_work_rewritten',
      turn_id: 'turn_2',
      path_names: ['云帆科技', '订单幂等压测与落库'],
      proposed_payload: {
        title: '订单幂等压测与落库',
        detailed_record: '补充了接口幂等键与压测吞吐提升数据。'
      }
    }

    mocked.experienceGroups.mockResolvedValue([])
    mocked.createConversation.mockResolvedValue({
      id: 77,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 77,
      turn_id: 'turn_1',
      user_message_seq: 1,
      status: 'running'
    })

    let releaseTurn2Stream!: () => void
    let streamCount = 0
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      streamCount += 1
      if (streamCount === 1) {
        options.onEvent({
          seq: 2,
          event_type: 'text_delta',
          data: { turn_id: 'turn_1', delta: '我先整理了经历分组和一项工作初稿，请确认。' }
        })
        options.onEvent({ seq: 3, event_type: 'proposal', data: { ...turn1GroupCard } })
        options.onEvent({ seq: 4, event_type: 'proposal', data: { ...turn1WorkCard } })
        options.onEvent({
          seq: 5,
          event_type: 'turn_end',
          data: { turn_id: 'turn_1', has_pending_cards: true, card_count: 2, output: '' }
        })
        return
      }

      await new Promise<void>((resolve) => {
        releaseTurn2Stream = resolve
      })
      options.onEvent({
        seq: 7,
        event_type: 'step',
        data: { turn_id: 'turn_2', phase: 'tool_call', tool_name: 'propose_work_content', tool_call_id: 'tc_2' }
      })
      options.onEvent({
        seq: 8,
        event_type: 'text_delta',
        data: { turn_id: 'turn_2', delta: '已按你的意见重写，请问当时并发峰值大概是多少？' }
      })
      options.onEvent({ seq: 9, event_type: 'proposal', data: { ...turn2WorkCard } })
      options.onEvent({
        seq: 10,
        event_type: 'turn_end',
        data: { turn_id: 'turn_2', has_pending_cards: true, card_count: 1, output: '' }
      })
    })

    mocked.submitTurnDecisions.mockResolvedValue({
      conversation_id: 77,
      turn_id: 'turn_1',
      status: 'running',
      cards: [
        { ...turn1GroupCard, status: 'applied', decision: 'confirm', applied_entity_id: 301 },
        { ...turn1WorkCard, status: 'feedback', decision: 'feedback', feedback: '请补充压测细节' }
      ],
      auto_continued: true,
      next_turn_id: 'turn_2'
    })

    render(<ConversationWorkspace session={mockSession} />)

    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '我在云帆科技做过订单幂等改造' } })
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))

    await waitFor(() => expect(screen.getByText('1 / 2')).toBeInTheDocument())

    // 第 1 张确认，第 2 张填写反馈并提交
    fireEvent.click(screen.getByRole('button', { name: '确认' }))
    fireEvent.click(screen.getByRole('button', { name: '反馈' }))
    fireEvent.change(screen.getByLabelText('对这张卡片的反馈'), { target: { value: '请补充压测细节' } })
    fireEvent.click(screen.getByRole('button', { name: '保存反馈' }))
    fireEvent.click(screen.getByRole('button', { name: '提交本轮决定' }))

    // 下一轮 SSE 尚未推字前，展示平滑续流运行提示，主输入框保持锁定，第 1 轮收起为摘要行
    expect(await screen.findByText('Agent 正在基于本轮决定继续整理...')).toBeInTheDocument()
    expect(screen.getByLabelText('输入消息')).toBeDisabled()
    expect(screen.getByText(/已写入 · 云帆科技/)).toBeInTheDocument()
    expect(screen.getByText(/已反馈修改意见 · 订单幂等改造/)).toBeInTheDocument()

    // 放行第 2 轮 SSE 事件流
    releaseTurn2Stream()
    await waitFor(() =>
      expect(screen.getByText('已按你的意见重写，请问当时并发峰值大概是多少？')).toBeInTheDocument()
    )

    // 第 1 轮摘要依然可展开回看，第 2 轮独立呈现新的待决卡片
    fireEvent.click(screen.getAllByRole('button', { name: /已反馈修改意见 · 订单幂等改造/ })[0])
    expect(screen.getByText('提交的修改意见')).toBeInTheDocument()
    expect(screen.getByText('请补充压测细节')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '订单幂等压测与落库' })).toBeInTheDocument()
  })

  it('全部卡片直接拒绝且无反馈（auto_continued=false）时，立即恢复主输入并可继续发消息', async () => {
    const card = makeHighlightCard('c_reject', '技术深度版', '一段待拒绝的亮点文案')
    mocked.experienceGroups.mockResolvedValue([])
    mocked.createConversation.mockResolvedValue({
      id: 88,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 88,
      turn_id: 'turn_1',
      user_message_seq: 1,
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({ seq: 2, event_type: 'proposal', data: { ...card } })
      options.onEvent({
        seq: 3,
        event_type: 'turn_end',
        data: { turn_id: 'turn_1', has_pending_cards: true, card_count: 1, output: '' }
      })
    })
    mocked.submitTurnDecisions.mockResolvedValue({
      conversation_id: 88,
      turn_id: 'turn_1',
      status: 'idle',
      cards: [{ ...card, status: 'rejected', decision: 'reject' }],
      auto_continued: false,
      next_turn_id: null
    })

    render(<ConversationWorkspace session={mockSession} />)
    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '试着写一条亮点' } })
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))

    await waitFor(() => expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument())
    expect(screen.getByLabelText('输入消息')).toBeDisabled()

    expect(screen.queryByRole('button', { name: '提交本轮决定' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }))

    await waitFor(() => expect(screen.getByLabelText('输入消息')).toBeEnabled())
    expect(screen.queryByText('Agent 正在基于本轮决定继续整理...')).not.toBeInTheDocument()
    expect(mocked.streamConversationEvents).toHaveBeenCalledTimes(1)
  })

  it('@ 经历选择器支持加载过滤、关联发送 context_refs 及顶部去重上下文标签（失败不阻塞发送）', async () => {
    mocked.experienceGroups.mockResolvedValue([
      {
        id: 10,
        name: '星河科技',
        type: 'internship',
        organization: '星河科技',
        start_date: null,
        end_date: null,
        description: null,
        archived: false,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.workContents.mockResolvedValue([
      {
        id: 20,
        experience_group_id: 10,
        title: '支付对账自动化',
        detailed_record: null,
        technical_materials: null,
        result_data: null,
        supplementary_notes: null,
        position: 0,
        archived: false,
        created_at: '',
        updated_at: ''
      },
      {
        id: 21,
        experience_group_id: 10,
        title: '订单通知网关',
        detailed_record: null,
        technical_materials: null,
        result_data: null,
        supplementary_notes: null,
        position: 1,
        archived: false,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.createConversation.mockResolvedValue({
      id: 66,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 66,
      turn_id: 'turn_1',
      user_message_seq: 1,
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({
        seq: 2,
        event_type: 'proposal',
        data: { ...makeHighlightCard('c_hl', '技术深度版', '支持多渠道核对') }
      })
      options.onEvent({
        seq: 3,
        event_type: 'turn_end',
        data: { turn_id: 'turn_1', has_pending_cards: true, card_count: 1, output: '' }
      })
    })

    render(<ConversationWorkspace session={mockSession} />)

    const composer = screen.getByLabelText('输入消息')
    // 键入 @支付 唤起并过滤经历树
    fireEvent.change(composer, { target: { value: '帮我提炼 @支付', selectionStart: 8 } })
    const picker = await screen.findByRole('dialog', { name: '选择引用的经历' })
    expect(await within(picker).findByText('支付对账自动化')).toBeInTheDocument()
    expect(within(picker).queryByText('订单通知网关')).not.toBeInTheDocument()

    // 选中工作内容并移除触发词，保留自然空格方便继续输入，标签支持发送前移除
    fireEvent.click(within(picker).getByRole('option', { name: /支付对账自动化/ }))
    expect(composer).toHaveValue('帮我提炼 ')
    const selectedRegion = screen.getByLabelText('本轮已关联的经历')
    expect(within(selectedRegion).getByText('支付对账自动化')).toBeInTheDocument()

    // 移除后再通过左下「+」收纳菜单重新打开并展开选择
    fireEvent.click(within(selectedRegion).getByRole('button', { name: '移除引用 支付对账自动化' }))
    expect(screen.queryByLabelText('本轮已关联的经历')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '添加到上下文' }))
    const addMenu = await screen.findByRole('menu', { name: '添加到上下文' })
    fireEvent.click(within(addMenu).getByRole('menuitem', { name: /引用经历/ }))

    const picker2 = await screen.findByRole('dialog', { name: '选择引用的经历' })
    // 默认折叠，先点分组展开箭头再选中工作内容
    expect(within(picker2).queryByRole('option', { name: /支付对账自动化/ })).not.toBeInTheDocument()
    fireEvent.click(within(picker2).getByRole('button', { name: '展开 星河科技' }))
    fireEvent.click(within(picker2).getByRole('option', { name: /支付对账自动化/ }))

    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))

    await waitFor(() =>
      expect(mocked.sendConversationMessage).toHaveBeenCalledWith('user-token', 66, {
        content: '帮我提炼',
        context_refs: [{ level: 'work_content', id: 20, name: '支付对账自动化' }]
      })
    )

    // 对话顶部不再渲染冗余的「当前经历上下文」条，用户消息气泡上保留本条关联的经历引用
    expect(screen.queryByRole('region', { name: '当前对话经历上下文' })).not.toBeInTheDocument()
    const msgRefs = await screen.findByLabelText('本条消息关联的经历')
    expect(within(msgRefs).getByText('支付对账自动化')).toBeInTheDocument()
  })

  it('经历树接口失败不阻塞发消息；/ 快捷任务菜单填入文本任务提示且不附带路由字段', async () => {
    mocked.experienceGroups.mockRejectedValue(new Error('网络超时'))
    mocked.createConversation.mockResolvedValue({
      id: 68,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 68,
      turn_id: 'turn_1',
      user_message_seq: 1,
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({
        seq: 2,
        event_type: 'turn_end',
        data: { turn_id: 'turn_1', has_pending_cards: false, card_count: 0, output: '好的，请告诉我你在哪段经历中负责这项工作？' }
      })
    })

    render(<ConversationWorkspace session={mockSession} />)

    const composer = screen.getByLabelText('输入消息')
    // 键入 / 打开快捷任务提示菜单
    fireEvent.change(composer, { target: { value: '/', selectionStart: 1 } })
    const slashMenu = await screen.findByRole('menu', { name: '快捷任务提示' })
    expect(within(slashMenu).getByRole('menuitem', { name: /导入已有经历资料/ })).toBeInTheDocument()
    expect(within(slashMenu).getByRole('menuitem', { name: /提炼简历亮点/ })).toBeInTheDocument()
    expect(within(slashMenu).getByRole('menuitem', { name: /整理工作内容结构/ })).toBeInTheDocument()
    expect(within(slashMenu).getByRole('menuitem', { name: /准备面试讲述/ })).toBeInTheDocument()
    expect(within(slashMenu).getByRole('menuitem', { name: /继续完善经历/ })).toBeInTheDocument()

    fireEvent.click(within(slashMenu).getByRole('menuitem', { name: /提炼简历亮点/ }))
    expect(composer).toHaveFocus()
    expect((composer as HTMLTextAreaElement).value).toContain('提炼几版不同侧重的简历亮点')

    // 即使经历加载失败，仍能顺利发送消息，且仅传递纯文本任务引导
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))
    await waitFor(() =>
      expect(mocked.sendConversationMessage).toHaveBeenCalledWith('user-token', 68, {
        content: expect.stringContaining('提炼几版不同侧重的简历亮点')
      })
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('ConversationWorkspace 左侧历史管理、回放与个人模型透传（T7）', () => {
  it('历史列表按 updated_at 倒序展示并支持关键词搜索，重命名与删除按钮物理隔离不误切对话', async () => {
    const convOld = {
      id: 1,
      title: '支付对账重构讨论',
      title_locked: true,
      status: 'awaiting_decision' as const,
      active_turn_id: 'turn_1',
      has_pending_cards: true,
      total_requests: 1,
      total_tool_calls: 1,
      total_input_tokens: 10,
      total_output_tokens: 10,
      created_at: '2026-01-01T08:00:00Z',
      updated_at: '2026-01-01T09:00:00Z'
    }
    const convNew = {
      id: 2,
      title: '前端性能优化整理',
      title_locked: false,
      status: 'idle' as const,
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 1,
      total_tool_calls: 1,
      total_input_tokens: 10,
      total_output_tokens: 10,
      created_at: '2026-01-02T08:00:00Z',
      updated_at: '2026-01-02T10:30:00Z'
    }

    mocked.conversations.mockImplementation(async (_token, q) => {
      if (q === '支付') return [convOld]
      return [convOld, convNew]
    })
    mocked.renameConversation.mockResolvedValue({
      ...convOld,
      title: '支付引擎重写',
      title_locked: true,
      updated_at: '2026-01-03T12:00:00Z'
    })
    mocked.deleteConversation.mockResolvedValue(undefined)
    mocked.conversation.mockResolvedValue({
      ...convOld,
      title: '支付引擎重写',
      events: [
        {
          id: 1,
          seq: 1,
          turn_id: 'turn_1',
          event_type: 'user_message',
          payload: { turn_id: 'turn_1', content: '整理支付对账', context_refs: [] },
          created_at: ''
        }
      ],
      turns: []
    })

    render(<ConversationWorkspace session={mockSession} />)

    const listRegion = await screen.findByRole('region', { name: '历史对话列表' })
    await waitFor(() => expect(within(listRegion).getByText('前端性能优化整理')).toBeInTheDocument())
    expect(within(listRegion).getByText('待确认')).toBeInTheDocument()

    // 验证按 updated_at 倒序：convNew 在 convOld 之前
    const buttons = within(listRegion)
      .getAllByRole('button')
      .filter((btn) => btn.classList.contains('conversation-history-item'))
    expect(buttons[0]).toHaveTextContent('前端性能优化整理')
    expect(buttons[1]).toHaveTextContent('支付对账重构讨论')

    // 搜索过滤与清空恢复
    const searchInput = screen.getByLabelText('搜索对话')
    fireEvent.change(searchInput, { target: { value: '支付' } })
    await waitFor(() =>
      expect(mocked.conversations).toHaveBeenCalledWith('user-token', '支付')
    )
    await waitFor(() =>
      expect(within(listRegion).queryByText('前端性能优化整理')).not.toBeInTheDocument()
    )
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    await waitFor(() =>
      expect(within(listRegion).getByText('前端性能优化整理')).toBeInTheDocument()
    )

    // 点击重命名按钮不触发 api.conversation 切换对话
    fireEvent.click(screen.getByRole('button', { name: '重命名对话 支付对账重构讨论' }))
    expect(mocked.conversation).not.toHaveBeenCalled()

    const titleInput = screen.getByLabelText('编辑对话标题')
    fireEvent.change(titleInput, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '保存对话标题' }))
    expect(within(listRegion).getByRole('alert')).toHaveTextContent('对话标题不能为空')

    fireEvent.change(titleInput, { target: { value: '支付引擎重写' } })
    fireEvent.click(screen.getByRole('button', { name: '保存对话标题' }))

    await waitFor(() =>
      expect(mocked.renameConversation).toHaveBeenCalledWith('user-token', 1, '支付引擎重写')
    )
    expect(within(listRegion).getByText('支付引擎重写')).toBeInTheDocument()

    // 切换打开该对话，然后点击删除按钮（依然防冒泡），二次确认删除后回到空白新对话
    fireEvent.click(within(listRegion).getByText('支付引擎重写'))
    await waitFor(() => expect(screen.getByText('整理支付对账')).toBeInTheDocument())

    mocked.conversation.mockClear()
    fireEvent.click(screen.getByRole('button', { name: '删除对话 支付引擎重写' }))
    expect(mocked.conversation).not.toHaveBeenCalled()

    const deleteDialog = await screen.findByRole('dialog', { name: '确认删除对话' })
    fireEvent.click(within(deleteDialog).getByRole('button', { name: '确认删除' }))

    await waitFor(() => expect(mocked.deleteConversation).toHaveBeenCalledWith('user-token', 1))
    expect(await screen.findByRole('heading', { name: '对话即控制台' })).toBeInTheDocument()
    expect(within(listRegion).queryByText('支付引擎重写')).not.toBeInTheDocument()
  })

  it('切换历史对话与刷新记忆后完整回放已结算摘要、未决阻塞态与运行中续流', async () => {
    const settledCard: ConfirmationCardPayload = {
      ...makeHighlightCard('c_done', '技术深度版', '初稿亮点'),
      turn_id: 'turn_1',
      status: 'feedback',
      decision: 'feedback',
      feedback: '请更突出性能提升指标'
    }
    const pendingCard: ConfirmationCardPayload = {
      ...makeHighlightCard('c_pending', '结果导向版', 'P99 延迟从 800ms 降至 120ms'),
      turn_id: 'turn_2',
      status: 'pending'
    }

    sessionStorage.setItem('resume-active-conversation-id', '42')
    mocked.conversations.mockResolvedValue([
      {
        id: 42,
        title: '高并发接口优化',
        title_locked: false,
        status: 'awaiting_decision',
        active_turn_id: 'turn_2',
        has_pending_cards: true,
        total_requests: 2,
        total_tool_calls: 2,
        total_input_tokens: 20,
        total_output_tokens: 30,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.conversation.mockResolvedValue({
      id: 42,
      title: '高并发接口优化',
      title_locked: false,
      status: 'awaiting_decision',
      active_turn_id: 'turn_2',
      has_pending_cards: true,
      total_requests: 2,
      total_tool_calls: 2,
      total_input_tokens: 20,
      total_output_tokens: 30,
      created_at: '',
      updated_at: '',
      events: [
        {
          id: 1,
          seq: 1,
          turn_id: 'turn_1',
          event_type: 'user_message',
          payload: { turn_id: 'turn_1', content: '优化了接口', context_refs: [] },
          created_at: ''
        },
        {
          id: 2,
          seq: 2,
          turn_id: 'turn_1',
          event_type: 'proposal',
          payload: settledCard as unknown as Record<string, unknown>,
          created_at: ''
        },
        {
          id: 3,
          seq: 3,
          turn_id: 'turn_1',
          event_type: 'turn_decisions',
          payload: { turn_id: 'turn_1', cards: [settledCard], auto_continued: true, next_turn_id: 'turn_2' },
          created_at: ''
        },
        {
          id: 4,
          seq: 4,
          turn_id: 'turn_2',
          event_type: 'text_delta',
          payload: { turn_id: 'turn_2', delta: '已按你的意见重拟一版结果导向亮点。' },
          created_at: ''
        },
        {
          id: 5,
          seq: 5,
          turn_id: 'turn_2',
          event_type: 'proposal',
          payload: pendingCard as unknown as Record<string, unknown>,
          created_at: ''
        }
      ],
      turns: [
        { turn_id: 'turn_1', settled: true, cards: [settledCard] },
        { turn_id: 'turn_2', settled: false, cards: [pendingCard] }
      ]
    })

    render(<ConversationWorkspace session={mockSession} />)

    await waitFor(() =>
      expect(mocked.conversation).toHaveBeenCalledWith('user-token', 42)
    )
    expect(await screen.findByText('已按你的意见重拟一版结果导向亮点。')).toBeInTheDocument()

    // 第 1 轮已结算卡片默认收起为摘要行，点击展开回看修改意见
    const summaryBtn = screen.getByRole('button', { name: /已反馈修改意见 · 支付对账自动化 · 技术深度版/ })
    fireEvent.click(summaryBtn)
    expect(screen.getByText('请更突出性能提升指标')).toBeInTheDocument()

    // 第 2 轮待确认卡片使主输入保持禁用，用户可继续完成决策
    expect(screen.getByLabelText('输入消息')).toBeDisabled()
    expect(screen.getByText('P99 延迟从 800ms 降至 120ms')).toBeInTheDocument()
  })

  it('保存个人模型配置后在发消息与 submitTurnDecisions 两处均透传 model_config，401 鉴权失败给出安全可读提示', async () => {
    savePersonalModelConfig({
      baseUrl: 'https://custom-llm.example/v1',
      apiKey: 'sk-sensitive-token-xyz123456',
      modelName: 'gpt-4o-mini'
    })

    const card = makeHighlightCard('c_model', '技术深度版', '支持 6 种渠道核对')
    mocked.createConversation.mockResolvedValue({
      id: 95,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage
      .mockRejectedValueOnce(new ApiError('模型鉴权失败 sk-sensitive-token-xyz123456', 401))
      .mockResolvedValueOnce({
        conversation_id: 95,
        turn_id: 'turn_1',
        user_message_seq: 1,
        status: 'running'
      })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({ seq: 2, event_type: 'proposal', data: { ...card } })
      options.onEvent({
        seq: 3,
        event_type: 'turn_end',
        data: { turn_id: 'turn_1', has_pending_cards: true, card_count: 1, output: '' }
      })
    })
    mocked.submitTurnDecisions.mockResolvedValue({
      conversation_id: 95,
      turn_id: 'turn_1',
      status: 'running',
      cards: [{ ...card, status: 'feedback', decision: 'feedback', feedback: '精简一点' }],
      auto_continued: true,
      next_turn_id: 'turn_2'
    })

    render(<ConversationWorkspace session={mockSession} />)

    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '梳理支付对账' } })
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))

    // 401 模型鉴权错误提示可读且绝不泄露敏感 API Key
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('模型或接口鉴权失败（401/403）')
    expect(alert.textContent).not.toContain('sk-sensitive-token-xyz123456')

    // 重试发送，验证 model_config 透传至 sendConversationMessage 与 submitTurnDecisions
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))
    await waitFor(() =>
      expect(mocked.sendConversationMessage).toHaveBeenLastCalledWith('user-token', 95, {
        content: '梳理支付对账',
        model_config: {
          provider: 'openai-compatible',
          base_url: 'https://custom-llm.example/v1',
          api_key: 'sk-sensitive-token-xyz123456',
          model: 'gpt-4o-mini'
        }
      })
    )

    await waitFor(() => expect(screen.getByRole('button', { name: '反馈' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: '提交本轮决定' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '反馈' }))
    fireEvent.change(screen.getByLabelText('对这张卡片的反馈'), { target: { value: '精简一点' } })
    fireEvent.click(screen.getByRole('button', { name: '提交反馈' }))

    await waitFor(() =>
      expect(mocked.submitTurnDecisions).toHaveBeenCalledWith('user-token', 95, 'turn_1', {
        decisions: [{ card_id: 'c_model', decision: 'feedback', feedback: '精简一点' }],
        model_config: {
          provider: 'openai-compatible',
          base_url: 'https://custom-llm.example/v1',
          api_key: 'sk-sensitive-token-xyz123456',
          model: 'gpt-4o-mini'
        }
      })
    )
  })

  it('支持 @ 筛选并引用三级简历亮点，单条亮点拉取失败不阻塞，发送时透传 level=resume_highlight', async () => {
    mocked.experienceGroups.mockResolvedValue([
      {
        id: 10,
        name: '星河科技',
        type: 'internship',
        organization: '星河科技',
        start_date: null,
        end_date: null,
        description: null,
        archived: false,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.workContents.mockResolvedValue([
      {
        id: 20,
        experience_group_id: 10,
        title: '支付对账自动化',
        detailed_record: null,
        technical_materials: null,
        result_data: null,
        supplementary_notes: null,
        position: 0,
        archived: false,
        created_at: '',
        updated_at: ''
      },
      {
        id: 21,
        experience_group_id: 10,
        title: '订单通知网关',
        detailed_record: null,
        technical_materials: null,
        result_data: null,
        supplementary_notes: null,
        position: 1,
        archived: false,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.resumeHighlights.mockImplementation(async (_token, workId) => {
      if (workId === 20) {
        return [
          {
            id: 301,
            work_content_id: 20,
            label: '压测降本亮点',
            content: '支持 6 渠道自动核对，节省每日 2 小时人力。',
            position: 0,
            archived: false,
            created_at: '',
            updated_at: ''
          }
        ]
      }
      throw new Error('单条亮点加载失败')
    })
    mocked.createConversation.mockResolvedValue({
      id: 108,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 108,
      turn_id: 'turn_1',
      user_message_seq: 1,
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({
        seq: 2,
        event_type: 'turn_end',
        data: { turn_id: 'turn_1', has_pending_cards: false, card_count: 0, output: '已收到亮点，你希望突出哪一侧重？' }
      })
    })

    render(<ConversationWorkspace session={mockSession} />)

    const composer = screen.getByLabelText('输入消息')
    fireEvent.change(composer, { target: { value: '请改写 @压测', selectionStart: 7 } })
    const picker = await screen.findByRole('dialog', { name: '选择引用的经历' })
    expect(await within(picker).findByText('压测降本亮点')).toBeInTheDocument()
    expect(within(picker).queryByText('订单通知网关')).not.toBeInTheDocument()

    fireEvent.click(within(picker).getByRole('option', { name: /压测降本亮点/ }))
    const selectedRegion = screen.getByLabelText('本轮已关联的经历')
    expect(within(selectedRegion).getByText('压测降本亮点')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))
    await waitFor(() =>
      expect(mocked.sendConversationMessage).toHaveBeenCalledWith('user-token', 108, {
        content: '请改写',
        context_refs: [{ level: 'resume_highlight', id: 301, name: '压测降本亮点' }]
      })
    )

    expect(screen.queryByRole('region', { name: '当前对话经历上下文' })).not.toBeInTheDocument()
    const msgRefs = await screen.findByLabelText('本条消息关联的经历')
    expect(within(msgRefs).getByText('压测降本亮点')).toBeInTheDocument()
  })

  it('主输入框随内容自动增高并在超出上限后切为内部滚动，清空后恢复默认高度', () => {
    render(<ConversationWorkspace session={mockSession} />)
    const composer = screen.getByLabelText('输入消息') as HTMLTextAreaElement
    expect(composer).toHaveAttribute('rows', '1')

    let mockScrollHeight = 132
    Object.defineProperty(composer, 'scrollHeight', {
      configurable: true,
      get: () => mockScrollHeight
    })

    fireEvent.change(composer, { target: { value: '第一行\n第二行\n第三行' } })
    expect(composer.style.height).toBe('132px')
    expect(composer.style.overflowY).toBe('hidden')

    mockScrollHeight = 320
    fireEvent.change(composer, { target: { value: '超长多行输入\n'.repeat(12) } })
    expect(composer.style.height).toBe('220px')
    expect(composer.style.overflowY).toBe('auto')

    mockScrollHeight = 52
    fireEvent.change(composer, { target: { value: '' } })
    expect(composer.style.height).toBe('52px')
    expect(composer.style.overflowY).toBe('hidden')
  })

  it('对话框工具条支持模型选择器在系统默认与个人模型间即时切换，支持「配置 API Key 与模型」跳转弹窗', async () => {
    const onOpenSettings = vi.fn()
    mocked.createConversation.mockResolvedValue({
      id: 120,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 120,
      turn_id: 'turn_1',
      user_message_seq: 1,
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({
        seq: 2,
        event_type: 'turn_end',
        data: { turn_id: 'turn_1', has_pending_cards: false, card_count: 0, output: '收到' }
      })
    })

    // 1. 尚未配置个人模型时打开模型选择器，展示引导与跳转配置按钮
    const { rerender } = render(
      <ConversationWorkspace
        session={mockSession}
        defaultModelName="deepseek-v4.1-flash"
        onOpenModelSettings={onOpenSettings}
      />
    )
    const trigger = screen.getByRole('button', { name: '选择对话模型，当前：deepseek-v4.1-flash' })
    expect(trigger).toHaveTextContent('deepseek-v4.1-flash')
    fireEvent.click(trigger)

    const modelDialog = await screen.findByRole('dialog', { name: '选择对话模型' })
    expect(within(modelDialog).getByText('DeepSeek · deepseek-v4.1-flash')).toBeInTheDocument()
    expect(within(modelDialog).getByText('尚未配置个人 API Key')).toBeInTheDocument()

    fireEvent.click(within(modelDialog).getByRole('button', { name: '配置 API Key 与模型' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)

    // 2. 存入个人模型配置并列表多个模型，模型选择器支持选择个人模型或切回默认
    savePersonalModelConfig({
      baseUrl: 'https://api.custom.test/v1',
      apiKey: 'sk-custom-key-001',
      modelName: 'gpt-4o-mini',
      mode: 'custom',
      availableModels: ['gpt-4o-mini', 'gpt-4.1']
    })
    rerender(
      <ConversationWorkspace
        session={mockSession}
        modelSettingsRevision={1}
        defaultModelName="deepseek-v4.1-flash"
        onOpenModelSettings={onOpenSettings}
      />
    )

    const customTrigger = screen.getByRole('button', { name: '选择对话模型，当前：gpt-4o-mini' })
    expect(customTrigger).toHaveTextContent('gpt-4o-mini')
    fireEvent.click(customTrigger)

    const picker = await screen.findByRole('dialog', { name: '选择对话模型' })
    fireEvent.click(within(picker).getByRole('option', { name: /gpt-4\.1/ }))

    expect(screen.getByRole('button', { name: '选择对话模型，当前：gpt-4.1' })).toBeInTheDocument()

    // 使用个人模型发送消息携带 model_config
    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '用个人模型测试' } })
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))
    await waitFor(() =>
      expect(mocked.sendConversationMessage).toHaveBeenLastCalledWith('user-token', 120, {
        content: '用个人模型测试',
        model_config: {
          provider: 'openai-compatible',
          base_url: 'https://api.custom.test/v1',
          api_key: 'sk-custom-key-001',
          model: 'gpt-4.1'
        }
      })
    )

    // 切回系统默认后再发送，不附带 model_config（且个人凭证仍保留可切回）
    fireEvent.click(screen.getByRole('button', { name: '选择对话模型，当前：gpt-4.1' }))
    const picker2 = await screen.findByRole('dialog', { name: '选择对话模型' })
    fireEvent.click(within(picker2).getByRole('option', { name: /DeepSeek · deepseek-v4\.1-flash/ }))

    expect(screen.getByRole('button', { name: '选择对话模型，当前：deepseek-v4.1-flash' })).toHaveTextContent(
      'deepseek-v4.1-flash'
    )
    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '用系统默认测试' } })
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }))
    await waitFor(() =>
      expect(mocked.sendConversationMessage).toHaveBeenLastCalledWith('user-token', 120, {
        content: '用系统默认测试'
      })
    )
  })

  it('左下「+」收纳菜单支持打开「引用经历」三层可折叠树与「快捷任务」，展开箭头物理隔离不误选且搜索自动展开', async () => {
    mocked.experienceGroups.mockResolvedValue([
      {
        id: 10,
        name: '星河科技',
        type: 'internship',
        organization: '星河科技',
        start_date: null,
        end_date: null,
        description: null,
        archived: false,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.workContents.mockResolvedValue([
      {
        id: 20,
        experience_group_id: 10,
        title: '支付对账自动化',
        detailed_record: null,
        technical_materials: null,
        result_data: null,
        supplementary_notes: null,
        position: 0,
        archived: false,
        created_at: '',
        updated_at: ''
      },
      {
        id: 21,
        experience_group_id: 10,
        title: '订单通知网关',
        detailed_record: null,
        technical_materials: null,
        result_data: null,
        supplementary_notes: null,
        position: 1,
        archived: false,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.resumeHighlights.mockImplementation(async (_token, workId) => {
      if (workId === 20) {
        return [
          {
            id: 301,
            work_content_id: 20,
            label: '压测降本亮点',
            content: '支持 6 渠道自动核对。',
            position: 0,
            archived: false,
            created_at: '',
            updated_at: ''
          }
        ]
      }
      return []
    })

    render(<ConversationWorkspace session={mockSession} />)

    // 1. 点击左下「+」打开收纳菜单，点击「引用经历」
    const addTrigger = screen.getByRole('button', { name: '添加到上下文' })
    expect(addTrigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(addTrigger)

    const addMenu = await screen.findByRole('menu', { name: '添加到上下文' })
    expect(within(addMenu).getByRole('menuitem', { name: /引用经历/ })).toBeInTheDocument()
    expect(within(addMenu).getByRole('menuitem', { name: /快捷任务/ })).toBeInTheDocument()
    fireEvent.click(within(addMenu).getByRole('menuitem', { name: /引用经历/ }))

    const picker = await screen.findByRole('dialog', { name: '选择引用的经历' })
    await waitFor(() =>
      expect(within(picker).getByRole('option', { name: /星河科技/ })).toBeInTheDocument()
    )

    // 2. 默认折叠：顶层经历分组可见，工作内容与简历亮点默认收起
    expect(within(picker).queryByRole('option', { name: /支付对账自动化/ })).not.toBeInTheDocument()
    expect(within(picker).queryByRole('option', { name: /订单通知网关/ })).not.toBeInTheDocument()
    expect(within(picker).queryByRole('option', { name: /压测降本亮点/ })).not.toBeInTheDocument()

    // 3. 点击分组展开箭头：展开工作内容且严禁误选分组本身
    const groupToggle = within(picker).getByRole('button', { name: '展开 星河科技' })
    expect(groupToggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(groupToggle)

    expect(within(picker).getByRole('button', { name: '折叠 星河科技' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    expect(within(picker).getByRole('option', { name: /支付对账自动化/ })).toBeInTheDocument()
    expect(within(picker).getByRole('option', { name: /订单通知网关/ })).toBeInTheDocument()
    expect(within(picker).queryByRole('option', { name: /压测降本亮点/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('本轮已关联的经历')).not.toBeInTheDocument()

    // 4. 点工作内容展开箭头：展开三级简历亮点且不误选工作内容
    const workToggle = within(picker).getByRole('button', { name: '展开 支付对账自动化' })
    fireEvent.click(workToggle)

    expect(within(picker).getByRole('button', { name: '折叠 支付对账自动化' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    expect(within(picker).getByRole('option', { name: /压测降本亮点/ })).toBeInTheDocument()
    expect(screen.queryByLabelText('本轮已关联的经历')).not.toBeInTheDocument()

    // 5. 先手动折叠回初始态，输入搜索关键词应自动展开命中路径，清空后恢复折叠态
    fireEvent.click(within(picker).getByRole('button', { name: '折叠 支付对账自动化' }))
    fireEvent.click(within(picker).getByRole('button', { name: '折叠 星河科技' }))
    expect(within(picker).queryByRole('option', { name: /支付对账自动化/ })).not.toBeInTheDocument()

    const searchInput = within(picker).getByLabelText('筛选经历、工作内容或简历亮点')
    fireEvent.change(searchInput, { target: { value: '压测' } })
    expect(within(picker).getByRole('option', { name: /星河科技/ })).toBeInTheDocument()
    expect(within(picker).getByRole('option', { name: /支付对账自动化/ })).toBeInTheDocument()
    expect(within(picker).getByRole('option', { name: /压测降本亮点/ })).toBeInTheDocument()
    expect(within(picker).queryByRole('option', { name: /订单通知网关/ })).not.toBeInTheDocument()

    // 清空搜索恢复原折叠态
    fireEvent.change(searchInput, { target: { value: '' } })
    expect(within(picker).queryByRole('option', { name: /支付对账自动化/ })).not.toBeInTheDocument()
    expect(within(picker).queryByRole('option', { name: /压测降本亮点/ })).not.toBeInTheDocument()

    // 6. 逐层展开并选中三级简历亮点
    fireEvent.click(within(picker).getByRole('button', { name: '展开 星河科技' }))
    fireEvent.click(within(picker).getByRole('button', { name: '展开 支付对账自动化' }))
    fireEvent.click(within(picker).getByRole('option', { name: /压测降本亮点/ }))

    const selectedRegion = screen.getByLabelText('本轮已关联的经历')
    expect(within(selectedRegion).getByText('压测降本亮点')).toBeInTheDocument()

    // 7. 通过「+」收纳菜单打开「快捷任务」并填入引导文案
    fireEvent.click(screen.getByRole('button', { name: '添加到上下文' }))
    const addMenu2 = await screen.findByRole('menu', { name: '添加到上下文' })
    fireEvent.click(within(addMenu2).getByRole('menuitem', { name: /快捷任务/ }))

    const slashMenu = await screen.findByRole('menu', { name: '快捷任务提示' })
    fireEvent.click(within(slashMenu).getByRole('menuitem', { name: /准备面试讲述/ }))
    expect((screen.getByLabelText('输入消息') as HTMLTextAreaElement).value).toContain(
      '面试现场口述的表达要点'
    )
  })

  it('支持通过「+」菜单上传 .md 纯文本附件、拦截非法文件、仅附件直接发送及历史折叠回看正文', async () => {
    mocked.createConversation.mockResolvedValue({
      id: 130,
      title: '新对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 0,
      total_tool_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      created_at: '',
      updated_at: '',
      events: [],
      turns: []
    })
    mocked.sendConversationMessage.mockResolvedValue({
      conversation_id: 130,
      turn_id: 'turn_import_1',
      user_message_seq: 1,
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({
        seq: 2,
        event_type: 'text_delta',
        data: { turn_id: 'turn_import_1', delta: '我已阅读附件内容并完成查重，先为你整理经历分组。' }
      })
      options.onEvent({
        seq: 3,
        event_type: 'turn_end',
        data: { turn_id: 'turn_import_1', has_pending_cards: false, card_count: 0, output: '' }
      })
    })

    render(<ConversationWorkspace session={mockSession} />)

    // 1. 「+」菜单首项为「上传纯文本文件」，点击可触发隐藏文件输入
    fireEvent.click(screen.getByRole('button', { name: '添加到上下文' }))
    const addMenu = await screen.findByRole('menu', { name: '添加到上下文' })
    const uploadMenuItem = within(addMenu).getByRole('menuitem', { name: /上传纯文本文件/ })
    expect(uploadMenuItem).toBeInTheDocument()

    const fileInput = screen.getByTestId('conversation-file-input') as HTMLInputElement
    const clickSpy = vi.spyOn(fileInput, 'click')
    fireEvent.click(uploadMenuItem)
    expect(clickSpy).toHaveBeenCalledTimes(1)

    // 2. 拒绝 .pdf 与超过 100 KB 文件并展示可关闭报错，不阻断继续输入
    const badPdf = new File(['%PDF-1.4'], 'resume.pdf', { type: 'application/pdf' })
    fireEvent.change(fileInput, { target: { files: [badPdf] } })
    const pdfAlert = await screen.findByRole('alert')
    expect(pdfAlert).toHaveTextContent('仅支持上传纯文本文件（.md / .markdown / .txt）')
    fireEvent.click(screen.getByRole('button', { name: '关闭附件错误提示' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    const oversizedTxt = new File(['x'.repeat(100 * 1024 + 5)], 'huge.txt', { type: 'text/plain' })
    fireEvent.change(fileInput, { target: { files: [oversizedTxt] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('单个纯文本文件不能超过 100 KB')

    // 3. 上传合法 .md 文件展示芯片，文本框为空时发送按钮立即可用
    const mdContent = '# 星河科技后端实习\n- 负责支付对账规则引擎改造，日均核对 50 万笔流水。'
    const validMd = new File([mdContent], 'internship-notes.md', { type: 'text/markdown' })
    fireEvent.change(fileInput, { target: { files: [validMd] } })

    const attachmentRegion = await screen.findByLabelText('待发送的纯文本附件')
    expect(within(attachmentRegion).getByText('internship-notes.md')).toBeInTheDocument()
    expect(within(attachmentRegion).getByText(`${mdContent.length} 字`)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    const sendBtn = screen.getByRole('button', { name: '发送消息' })
    expect(sendBtn).toBeEnabled()

    // 4. 仅上传附件不输入正文直接发送：附带默认导入文案与 attachments
    fireEvent.click(sendBtn)
    await waitFor(() =>
      expect(mocked.sendConversationMessage).toHaveBeenCalledWith('user-token', 130, {
        content:
          '请阅读附件中的经历资料，先查重再按经历分组、具体工作内容、简历亮点分层分轮帮我整理导入。',
        attachments: [
          {
            filename: 'internship-notes.md',
            content: mdContent,
            size_bytes: new TextEncoder().encode(mdContent).byteLength
          }
        ]
      })
    )

    // 发送后待发附件芯片清空，消息流展示可折叠只读附件卡片
    expect(screen.queryByLabelText('待发送的纯文本附件')).not.toBeInTheDocument()
    const historyAttachments = await screen.findByLabelText('本条消息附带的纯文本文件')
    expect(within(historyAttachments).getByText('internship-notes.md')).toBeInTheDocument()
    expect(within(historyAttachments).queryByText(/日均核对 50 万笔流水/)).not.toBeInTheDocument()

    // 点击「查看内容」展开纯文本正文，再点「收起」折叠
    fireEvent.click(within(historyAttachments).getByRole('button', { name: '查看附件 internship-notes.md' }))
    expect(within(historyAttachments).getByText(/日均核对 50 万笔流水/)).toBeInTheDocument()

    fireEvent.click(within(historyAttachments).getByRole('button', { name: '收起附件 internship-notes.md' }))
    await waitFor(() => {
      expect(within(historyAttachments).queryByText(/日均核对 50 万笔流水/)).not.toBeInTheDocument()
    })
  })

  it('历史对话回放正确反序列化 user_message 中的纯文本附件并支持展开查看', async () => {
    mocked.conversations.mockResolvedValue([
      {
        id: 140,
        title: '旧简历导入记录',
        title_locked: false,
        status: 'idle',
        active_turn_id: null,
        has_pending_cards: false,
        total_requests: 1,
        total_tool_calls: 1,
        total_input_tokens: 100,
        total_output_tokens: 80,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.conversation.mockResolvedValue({
      id: 140,
      title: '旧简历导入记录',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 1,
      total_tool_calls: 1,
      total_input_tokens: 100,
      total_output_tokens: 80,
      created_at: '',
      updated_at: '',
      events: [
        {
          id: 1,
          seq: 1,
          turn_id: 'turn_1',
          event_type: 'user_message',
          payload: {
            turn_id: 'turn_1',
            content: '帮我导入这份旧简历',
            context_refs: [],
            attachments: [
              {
                filename: 'old-resume.txt',
                size_bytes: 96,
                char_count: 38,
                content: '2024.06-2024.09 云帆科技后端实习：负责分布式定时任务调度重构。'
              }
            ]
          },
          created_at: ''
        }
      ],
      turns: []
    })

    render(<ConversationWorkspace session={mockSession} />)
    fireEvent.click(await screen.findByText('旧简历导入记录'))

    const attachmentsRegion = await screen.findByLabelText('本条消息附带的纯文本文件')
    expect(within(attachmentsRegion).getByText('old-resume.txt')).toBeInTheDocument()
    expect(within(attachmentsRegion).getByText('38 字')).toBeInTheDocument()
    expect(within(attachmentsRegion).queryByText(/分布式定时任务调度重构/)).not.toBeInTheDocument()

    fireEvent.click(within(attachmentsRegion).getByRole('button', { name: '查看附件 old-resume.txt' }))
    expect(within(attachmentsRegion).getByText(/分布式定时任务调度重构/)).toBeInTheDocument()
  })

  it('结构化错误卡片展示错误码、建议与可展开诊断详情，点击重试本轮可无缝恢复流式回复', async () => {
    mocked.conversations.mockResolvedValue([
      {
        id: 201,
        title: '上游异常重试测试',
        title_locked: false,
        status: 'error',
        active_turn_id: null,
        has_pending_cards: false,
        total_requests: 1,
        total_tool_calls: 0,
        total_input_tokens: 9636,
        total_output_tokens: 10,
        created_at: '',
        updated_at: ''
      }
    ])
    mocked.conversation.mockResolvedValue({
      id: 201,
      title: '上游异常重试测试',
      title_locked: false,
      status: 'error',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 1,
      total_tool_calls: 0,
      total_input_tokens: 9636,
      total_output_tokens: 10,
      created_at: '',
      updated_at: '',
      events: [
        {
          id: 1,
          seq: 1,
          turn_id: 'turn_err_1',
          event_type: 'user_message',
          payload: {
            turn_id: 'turn_err_1',
            content: '继续整理下一段经历',
            context_refs: [],
            attachments: []
          },
          created_at: ''
        },
        {
          id: 2,
          seq: 2,
          turn_id: 'turn_err_1',
          event_type: 'error',
          payload: {
            turn_id: 'turn_err_1',
            code: 'upstream_masked_error',
            title: '上游模型服务返回异常',
            message: '上游模型服务返回了异常响应，已中止本轮且未将错误内容写入对话历史。',
            hint: '可点击「重试」再次尝试，或在底部切换其他可用模型继续当前对话。',
            detail: '[上游错误] AI服务异常',
            retryable: true,
            replace_assistant_text: true,
            has_pending_cards: false,
            meta: {
              provider: 'deepseek',
              model: 'deepseek-v4.1-flash',
              http_status: 200,
              request_id: 'chatcmpl-lingxi-12345',
              input_tokens: 9636,
              attempts: 3
            }
          },
          created_at: ''
        }
      ],
      turns: []
    })
    mocked.retryConversationTurn.mockResolvedValue({
      conversation_id: 201,
      turn_id: 'turn_retry_2',
      status: 'running'
    })
    mocked.streamConversationEvents.mockImplementation(async (_token, _id, options) => {
      options.onEvent({
        seq: 3,
        event_type: 'text_delta',
        data: { turn_id: 'turn_retry_2', delta: '重试后已成功恢复输出。' }
      })
      options.onEvent({
        seq: 4,
        event_type: 'turn_end',
        data: { turn_id: 'turn_retry_2', has_pending_cards: false, card_count: 0, output: '重试后已成功恢复输出。' }
      })
    })

    render(<ConversationWorkspace session={mockSession} />)
    fireEvent.click(await screen.findByText('上游异常重试测试'))

    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('上游模型服务返回异常')).toBeInTheDocument()
    expect(within(alert).getByText('upstream_masked_error')).toBeInTheDocument()
    expect(within(alert).getByText(/可点击「重试」再次尝试/)).toBeInTheDocument()

    // 默认折叠诊断详情，点击后展示模型、Request ID、输入 Token 与原始报错
    expect(within(alert).queryByText('chatcmpl-lingxi-12345')).not.toBeInTheDocument()
    fireEvent.click(within(alert).getByRole('button', { name: '查看诊断详情' }))
    expect(within(alert).getByText('deepseek / deepseek-v4.1-flash')).toBeInTheDocument()
    expect(within(alert).getByText('chatcmpl-lingxi-12345')).toBeInTheDocument()
    expect(within(alert).getByText('9636')).toBeInTheDocument()
    expect(within(alert).getByText('[上游错误] AI服务异常')).toBeInTheDocument()

    // 点击「重试本轮」调用 retryConversationTurn 并消费流式回复
    fireEvent.click(within(alert).getByRole('button', { name: '重试本轮' }))
    await waitFor(() =>
      expect(mocked.retryConversationTurn).toHaveBeenCalledWith('user-token', 201, {})
    )
    expect(await screen.findByText('重试后已成功恢复输出。')).toBeInTheDocument()
  })

  it('桌面端支持通过侧边折叠轨道（SidebarRail）主动折叠与重新展开左侧对话历史栏并持久化状态', async () => {
    window.localStorage.removeItem('resume-conversation-sidebar-collapsed')
    mocked.conversations.mockResolvedValue([])

    render(<ConversationWorkspace session={mockSession} />)

    const historyPanel = await screen.findByLabelText('对话历史')
    expect(historyPanel).not.toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByRole('button', { name: '展开对话历史' })).not.toBeInTheDocument()

    // 主动折叠（通过侧边栏右缘的 SidebarRail 轨道按钮）
    const collapseRail = screen.getByRole('button', { name: '收起对话历史' })
    expect(collapseRail).toHaveAttribute('aria-expanded', 'true')
    expect(collapseRail).toHaveAttribute('aria-controls', 'conversation-history-panel')
    fireEvent.click(collapseRail)

    expect(historyPanel).toHaveAttribute('aria-hidden', 'true')
    expect(window.localStorage.getItem('resume-conversation-sidebar-collapsed')).toBe('true')
    const expandRail = await screen.findByRole('button', { name: '展开对话历史' })
    expect(expandRail).toBe(collapseRail)
    expect(expandRail).toHaveAttribute('aria-expanded', 'false')

    // 主动重新展开
    fireEvent.click(expandRail)
    expect(historyPanel).not.toHaveAttribute('aria-hidden', 'true')
    expect(expandRail).toHaveAttribute('aria-expanded', 'true')
    expect(window.localStorage.getItem('resume-conversation-sidebar-collapsed')).toBe('false')
    window.localStorage.removeItem('resume-conversation-sidebar-collapsed')
  })

  it('历史已过去的报错轮次与含待确认卡片的报错轮次不展示误导性的「点击重试」文案', async () => {
    mocked.conversations.mockResolvedValue([
      {
        id: 202,
        title: '半路报错但已恢复的对话',
        title_locked: false,
        status: 'idle',
        active_turn_id: null,
        has_pending_cards: false,
        total_requests: 2,
        total_tool_calls: 1,
        total_input_tokens: 500,
        total_output_tokens: 120,
        created_at: '',
        updated_at: '2026-12-12T10:00:00Z'
      }
    ])
    mocked.conversation.mockResolvedValue({
      id: 202,
      title: '半路报错但已恢复的对话',
      title_locked: false,
      status: 'idle',
      active_turn_id: null,
      has_pending_cards: false,
      total_requests: 2,
      total_tool_calls: 1,
      total_input_tokens: 500,
      total_output_tokens: 120,
      created_at: '',
      updated_at: '2026-12-12T10:00:00Z',
      events: [
        {
          id: 1,
          seq: 1,
          turn_id: 'turn_old_err',
          event_type: 'user_message',
          payload: { turn_id: 'turn_old_err', content: '帮我整理', context_refs: [] },
          created_at: ''
        },
        {
          id: 2,
          seq: 2,
          turn_id: 'turn_old_err',
          event_type: 'error',
          payload: {
            turn_id: 'turn_old_err',
            code: 'agent_runtime_error',
            title: '模型执行异常',
            message: '本轮模型执行发生异常，已安全中止且未损坏当前对话状态。',
            hint: '可点击「重试」再次尝试，或展开下方技术详情并尝试切换模型。',
            detail: 'status_code: 400',
            has_pending_cards: true
          },
          created_at: ''
        },
        {
          id: 3,
          seq: 3,
          turn_id: 'turn_later_ok',
          event_type: 'user_message',
          payload: { turn_id: 'turn_later_ok', content: '继续', context_refs: [] },
          created_at: ''
        },
        {
          id: 4,
          seq: 4,
          turn_id: 'turn_later_ok',
          event_type: 'turn_end',
          payload: { turn_id: 'turn_later_ok', output: '后续已正常完成。', has_pending_cards: false },
          created_at: ''
        }
      ],
      turns: []
    })

    render(<ConversationWorkspace session={mockSession} />)
    fireEvent.click(await screen.findByText('半路报错但已恢复的对话'))

    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('模型执行异常')).toBeInTheDocument()
    expect(within(alert).queryByText(/可点击「重试」/)).not.toBeInTheDocument()
    expect(within(alert).queryByRole('button', { name: '重试本轮' })).not.toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: '查看诊断详情' })).toBeInTheDocument()
  })
})

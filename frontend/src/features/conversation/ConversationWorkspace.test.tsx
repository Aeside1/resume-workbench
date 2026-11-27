import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, type ConfirmationCardPayload } from '../../api'
import type { Session } from '../../session'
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

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Card, CloseIcon, Input, TextArea } from '@heroui/react'
import {
  AlertCircle,
  Briefcase,
  ChevronDown,
  ChevronRight,
  History,
  LogIn,
  MessageSquare,
  MessageSquarePlus,
  SendHorizontal,
  Sparkles
} from 'lucide-react'
import {
  ApiError,
  api,
  type CardDecisionItem,
  type ConversationSummaryView
} from '../../api'
import { isGuestSession, type Session } from '../../session'
import { ConfirmCardBody, SafeMarkdown } from './ConfirmCardBody'
import { ConfirmCardDeck } from './ConfirmCardDeck'
import {
  applyConversationEvent,
  applySettledTurn,
  applyTurnConflicts,
  createEmptyConversationState,
  hydrateConversationState,
  type ConversationTurnState,
  type ConversationViewState,
  type ToolStepItem
} from './conversationState'

const COMPACT_MEDIA_QUERY = '(max-width: 640px)'

function useCompactMediaQuery(): boolean {
  const read = () => (typeof window === 'undefined' ? false : window.matchMedia(COMPACT_MEDIA_QUERY).matches)
  const [matches, setMatches] = useState(read)

  useEffect(() => {
    const list = window.matchMedia(COMPACT_MEDIA_QUERY)
    const sync = () => setMatches(list.matches)
    sync()
    list.addEventListener('change', sync)
    return () => list.removeEventListener('change', sync)
  }, [])

  return matches
}

export type ConversationWorkspaceProps = {
  session: Session
  onRequestAuth?: () => void
  onExploreSamples?: () => void
}

const STARTER_PROMPTS = [
  {
    label: '从一段经历开始',
    prompt: '我想整理一段新的实习或项目经历，请一步步引导我补充关键细节。'
  },
  {
    label: '继续完善某段经历',
    prompt: '请帮我查看已有经历分组，找出可以继续完善或补充量化结果的工作内容。'
  },
  {
    label: '为某项工作提炼亮点',
    prompt: '请先列出我已有的经历和工作内容，再帮我为其中一项工作提炼几版不同侧重的简历亮点。'
  }
] as const

function ProcessFold({ steps }: { steps: ToolStepItem[] }) {
  const [open, setOpen] = useState(false)
  if (steps.length === 0) return null

  return (
    <div className="cc-process">
      <button
        type="button"
        className="cc-process-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown size={14} aria-hidden="true" />
        ) : (
          <ChevronRight size={14} aria-hidden="true" />
        )}
        <span>过程 · {steps.length} 步</span>
      </button>
      {open && (
        <ul className="cc-process-list">
          {steps.map((step) => (
            <li key={step.toolCallId}>{step.label}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TurnRow({
  turn,
  isRunningTurn,
  isSubmittingTurn,
  submitError,
  onSubmitDecisions
}: {
  turn: ConversationTurnState
  isRunningTurn: boolean
  isSubmittingTurn: boolean
  submitError: string | null
  onSubmitDecisions: (turnId: string, decisions: CardDecisionItem[]) => Promise<void>
}) {
  const hasAgentContent =
    turn.steps.length > 0 ||
    turn.assistantText.length > 0 ||
    turn.cards.length > 0 ||
    Boolean(turn.error) ||
    isRunningTurn

  return (
    <>
      {turn.userMessage && (
        <div className="cc-user">
          <div className="cc-user-bubble">{turn.userMessage.content}</div>
        </div>
      )}

      {hasAgentContent && (
        <div className="cc-agent" data-turn-id={turn.turnId}>
          <span className="cc-agent-name">Agent</span>
          <div className="cc-agent-body">
            <ProcessFold steps={turn.steps} />

            {turn.assistantText ? (
              <SafeMarkdown source={turn.assistantText} />
            ) : (
              isRunningTurn &&
              turn.cards.length === 0 && (
                <p className="cc-agent-thinking">正在分析并整理回复...</p>
              )
            )}

            {turn.cards.length > 0 && (
              <ConfirmCardDeck
                turnId={turn.turnId}
                cards={turn.cards}
                settled={turn.settled}
                isSubmitting={isSubmittingTurn}
                submitError={submitError}
                onSubmitDecisions={(decisions) => onSubmitDecisions(turn.turnId, decisions)}
              />
            )}

            {turn.error && (
              <div className="cc-turn-error" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{turn.error.message}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

// 供测试或外围引用（保留模块导出清洁）
export { ConfirmCardBody }

export function ConversationWorkspace({
  session,
  onRequestAuth,
  onExploreSamples
}: ConversationWorkspaceProps) {
  const isGuest = isGuestSession(session)
  const isCompact = useCompactMediaQuery()
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const closeHistory = useCallback(() => setIsHistoryOpen(false), [])
  const isHistoryPanelOpen = isCompact && isHistoryOpen

  const [historyList, setHistoryList] = useState<ConversationSummaryView[]>([])
  const [conversation, setConversation] = useState<ConversationViewState>(createEmptyConversationState)
  const [inputValue, setInputValue] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [submittingTurnId, setSubmittingTurnId] = useState<string | null>(null)
  const [turnSubmitErrors, setTurnSubmitErrors] = useState<Record<string, string>>({})
  const [globalError, setGlobalError] = useState<string | null>(null)

  const streamAbortRef = useRef<AbortController | null>(null)
  const lastSeqRef = useRef(0)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    lastSeqRef.current = conversation.lastSeq
  }, [conversation.lastSeq])

  useEffect(() => {
    if (!isCompact) setIsHistoryOpen(false)
  }, [isCompact])

  useEffect(() => {
    if (!isHistoryPanelOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsHistoryOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isHistoryPanelOpen])

  const abortActiveStream = useCallback(() => {
    streamAbortRef.current?.abort()
    streamAbortRef.current = null
    setIsStreaming(false)
  }, [])

  useEffect(() => () => abortActiveStream(), [abortActiveStream])

  const refreshHistoryList = useCallback(() => {
    if (isGuest) return
    Promise.resolve(api.conversations(session.token))
      .then((list) => {
        if (Array.isArray(list)) setHistoryList(list)
      })
      .catch(() => {})
  }, [isGuest, session.token])

  useEffect(() => {
    refreshHistoryList()
  }, [refreshHistoryList])

  const startStream = useCallback(
    async (conversationId: number, afterSeq: number) => {
      abortActiveStream()
      const controller = new AbortController()
      streamAbortRef.current = controller
      setIsStreaming(true)

      try {
        await api.streamConversationEvents(session.token, conversationId, {
          afterSeq,
          signal: controller.signal,
          onEvent: (frame) => {
            setConversation((prev) =>
              applyConversationEvent(prev, frame.seq, frame.event_type, frame.data)
            )
          }
        })
      } catch (err) {
        if (controller.signal.aborted) return
        setGlobalError(err instanceof Error ? err.message : '对话事件流连接中断，请重试')
      } finally {
        if (streamAbortRef.current === controller) {
          streamAbortRef.current = null
          setIsStreaming(false)
          refreshHistoryList()
        }
      }
    },
    [abortActiveStream, refreshHistoryList, session.token]
  )

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [conversation.turns])

  const handleNewConversation = () => {
    abortActiveStream()
    setConversation(createEmptyConversationState())
    setTurnSubmitErrors({})
    setGlobalError(null)
    closeHistory()
  }

  const handleSelectConversation = async (id: number) => {
    abortActiveStream()
    setGlobalError(null)
    setTurnSubmitErrors({})
    closeHistory()
    try {
      const detail = await api.conversation(session.token, id)
      const hydrated = hydrateConversationState(detail)
      setConversation(hydrated)
      if (detail.status === 'running') {
        void startStream(detail.id, hydrated.lastSeq)
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '加载对话详情失败')
    }
  }

  const hasPendingCards = conversation.turns.some(
    (turn) => !turn.settled && turn.cards.length > 0
  )
  const isBusyRunning =
    conversation.status === 'running' || isSending || isStreaming
  const inputLocked = hasPendingCards || isBusyRunning

  const handleSend = async () => {
    const trimmed = inputValue.trim()
    if (!trimmed || inputLocked) return

    setGlobalError(null)
    setIsSending(true)
    setInputValue('')

    let targetConversationId = conversation.conversationId
    try {
      if (targetConversationId === null) {
        const created = await api.createConversation(session.token)
        targetConversationId = created.id
        setConversation((prev) => ({
          ...prev,
          conversationId: created.id,
          title: created.title
        }))
      }

      const sent = await api.sendConversationMessage(session.token, targetConversationId, {
        content: trimmed
      })

      setConversation((prev) =>
        applyConversationEvent(
          { ...prev, conversationId: targetConversationId },
          sent.user_message_seq,
          'user_message',
          { turn_id: sent.turn_id, content: trimmed, context_refs: [] },
          sent.turn_id
        )
      )
      refreshHistoryList()
      void startStream(targetConversationId, sent.user_message_seq)
    } catch (err) {
      setInputValue(trimmed)
      setGlobalError(err instanceof Error ? err.message : '发送消息失败，请稍后重试')
    } finally {
      setIsSending(false)
    }
  }

  const handleSubmitDecisions = async (turnId: string, decisions: CardDecisionItem[]) => {
    if (conversation.conversationId === null) return
    const conversationId = conversation.conversationId
    setSubmittingTurnId(turnId)
    setTurnSubmitErrors((prev) => {
      const next = { ...prev }
      delete next[turnId]
      return next
    })

    try {
      const res = await api.submitTurnDecisions(session.token, conversationId, turnId, {
        decisions
      })
      setConversation((prev) =>
        applySettledTurn(prev, turnId, res.cards, res.auto_continued, res.next_turn_id)
      )
      refreshHistoryList()
      if (res.auto_continued) {
        void startStream(conversationId, lastSeqRef.current)
      }
    } catch (err) {
      if (err instanceof ApiError && err.conflicts.length > 0) {
        setConversation((prev) => ({
          ...prev,
          turns: applyTurnConflicts(prev.turns, turnId, err.conflicts)
        }))
      }
      setTurnSubmitErrors((prev) => ({
        ...prev,
        [turnId]: err instanceof Error ? err.message : '提交决定失败，请调整后重试'
      }))
    } finally {
      setSubmittingTurnId(null)
    }
  }

  const handleStarterClick = (prompt: string) => {
    if (inputLocked) return
    setInputValue(prompt)
    composerInputRef.current?.focus()
  }

  if (isGuest) {
    return (
      <div className="conversation-guest-shell">
        <Card
          className="conversation-guest-card"
          role="region"
          aria-label="登录后使用 Agent 对话"
        >
          <Card.Header>
            <div className="conversation-guest-heading">
              <span className="conversation-guest-badge" aria-hidden="true">
                <MessageSquare size={18} />
              </span>
              <div>
                <p className="eyebrow">对话控制台</p>
                <Card.Title>登录后使用 Agent 对话</Card.Title>
              </div>
            </div>
            <Card.Description className="conversation-guest-description">
              登录后可以通过自然语言与 Agent 梳理实习或项目经历、整理具体工作内容并提炼简历亮点；所有改动均经确认卡片审阅后写入。
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <div className="conversation-guest-actions">
              <Button variant="primary" onPress={onRequestAuth}>
                <LogIn size={16} aria-hidden="true" />
                <span>登录 / 注册</span>
              </Button>
              {onExploreSamples && (
                <Button variant="secondary" onPress={onExploreSamples}>
                  <Briefcase size={16} aria-hidden="true" />
                  <span>浏览只读示例</span>
                </Button>
              )}
            </div>
          </Card.Content>
        </Card>
      </div>
    )
  }

  const isBlankConversation = conversation.turns.length === 0
  const composerPlaceholder = hasPendingCards
    ? '请先完成并提交本轮确认卡片的决定'
    : isBusyRunning
      ? 'Agent 正在回复中，请稍候...'
      : '输入消息，例如「帮我为支付对账自动化提炼几版简历亮点」，Enter 发送、Shift+Enter 换行'

  const renderComposer = (centered: boolean) => (
    <div className={centered ? 'conversation-blank-composer' : 'conversation-composer-shell'}>
      <div className="conversation-composer-row">
        <div className="conversation-composer-field">
          <TextArea
            ref={composerInputRef}
            aria-label="输入消息"
            rows={centered ? 3 : 2}
            fullWidth
            disabled={inputLocked}
            value={inputValue}
            onChange={(event) => setInputValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void handleSend()
              }
            }}
            placeholder={composerPlaceholder}
          />
        </div>
        <Button
          isIconOnly
          variant="primary"
          aria-label="发送消息"
          isDisabled={inputLocked || !inputValue.trim()}
          onPress={() => void handleSend()}
        >
          <SendHorizontal size={16} aria-hidden="true" />
        </Button>
      </div>
    </div>
  )

  return (
    <div
      className={[
        'conversation-workspace',
        isCompact ? 'conversation-workspace--compact' : ''
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {isHistoryPanelOpen && (
        <div
          className="conversation-history-scrim"
          aria-hidden="true"
          onClick={closeHistory}
        />
      )}

      <aside
        id="conversation-history-panel"
        aria-label="对话历史"
        aria-hidden={isCompact && !isHistoryPanelOpen ? true : undefined}
        inert={isCompact && !isHistoryPanelOpen ? true : undefined}
        className={[
          'conversation-history',
          isCompact ? 'conversation-history--drawer' : '',
          isHistoryPanelOpen ? 'conversation-history--drawer-open' : ''
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="conversation-history-header">
          <Button
            variant="secondary"
            fullWidth
            onPress={handleNewConversation}
          >
            <MessageSquarePlus size={16} aria-hidden="true" />
            <span>新对话</span>
          </Button>
          {isCompact && (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="关闭对话历史"
              onPress={closeHistory}
            >
              <CloseIcon width={16} height={16} aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className="conversation-history-search">
          <Input aria-label="搜索对话" placeholder="搜索对话" fullWidth disabled />
        </div>

        <div className="conversation-history-list" role="region" aria-label="历史对话列表">
          {historyList.length === 0 ? (
            <div className="conversation-history-empty">
              <MessageSquare size={20} aria-hidden="true" />
              <p className="conversation-history-empty-title">暂无历史对话</p>
              <p className="conversation-history-empty-copy">
                发送第一条消息后，对话将自动保存于此。
              </p>
            </div>
          ) : (
            historyList.map((item) => (
              <button
                key={item.id}
                type="button"
                className={[
                  'conversation-history-item',
                  conversation.conversationId === item.id ? 'is-active' : ''
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => void handleSelectConversation(item.id)}
              >
                <span className="conversation-history-item-title">{item.title}</span>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="conversation-main" aria-label="主对话区">
        {isCompact && (
          <div className="conversation-mobile-bar">
            <Button
              size="sm"
              variant="ghost"
              aria-label="打开对话历史"
              aria-expanded={isHistoryPanelOpen}
              aria-controls="conversation-history-panel"
              onPress={() => setIsHistoryOpen(true)}
            >
              <History size={16} aria-hidden="true" />
              <span>对话历史</span>
            </Button>
          </div>
        )}

        {globalError && (
          <div className="conversation-banner-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span className="conversation-banner-error-text">{globalError}</span>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="关闭错误提示"
              onPress={() => setGlobalError(null)}
            >
              <CloseIcon width={14} height={14} aria-hidden="true" />
            </Button>
          </div>
        )}

        {isBlankConversation ? (
          <div className="conversation-stage conversation-stage--blank">
            <div className="conversation-blank-hero">
              <span className="conversation-placeholder-icon" aria-hidden="true">
                <Sparkles size={22} />
              </span>
              <h2 className="conversation-placeholder-title">对话即控制台</h2>
              <p className="conversation-placeholder-copy">
                通过自然语言梳理过往经历、整理具体工作内容与简历亮点；所有写入操作都会以只读确认卡片形式交由你审阅确认。
              </p>

              {renderComposer(true)}

              <div className="conversation-starter-grid" aria-label="常用对话开头">
                {STARTER_PROMPTS.map((starter) => (
                  <Button
                    key={starter.label}
                    variant="secondary"
                    size="sm"
                    className="conversation-starter-btn"
                    onPress={() => handleStarterClick(starter.prompt)}
                  >
                    {starter.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="conversation-scroll" ref={scrollRef}>
              <div className="cc-thread">
                {conversation.turns.map((turn) => (
                  <TurnRow
                    key={turn.turnId}
                    turn={turn}
                    isRunningTurn={
                      isBusyRunning && conversation.activeTurnId === turn.turnId
                    }
                    isSubmittingTurn={submittingTurnId === turn.turnId}
                    submitError={turnSubmitErrors[turn.turnId] ?? null}
                    onSubmitDecisions={handleSubmitDecisions}
                  />
                ))}
              </div>
            </div>
            {renderComposer(false)}
          </>
        )}
      </section>
    </div>
  )
}

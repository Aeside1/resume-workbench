import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, CloseIcon } from '@heroui/react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  Briefcase,
  ChevronDown,
  ChevronRight,
  FileText,
  History,
  LogIn,
  MessageSquare,
  RotateCcw,
  Settings,
  Sparkles
} from 'lucide-react'
import {
  ApiError,
  api,
  type CardDecisionItem,
  type ContextRefItem,
  type ConversationSummaryView,
  type TextAttachmentView
} from '../../api'
import { isGuestSession, type Session } from '../../session'
import {
  CONTENT_SETTLE_FROM,
  CONTENT_SETTLE_TO,
  CONTENT_SETTLE_TRANSITION,
  DISCLOSURE_TRANSITION,
  POPOVER_TRANSITION
} from '../motion'
import { useMediaQuery } from '../useMediaQuery'
import { ConfirmCardBody, SafeMarkdown } from './ConfirmCardBody'
import { ConfirmCardDeck } from './ConfirmCardDeck'
import { ConversationComposer } from './ConversationComposer'
import { ConversationHistorySidebar } from './ConversationHistorySidebar'
import {
  applyConversationEvent,
  applyRetryStarted,
  applySettledTurn,
  applyTurnConflicts,
  clearActiveConversationStorage,
  createEmptyConversationState,
  formatContextRefLabel,
  formatConversationError,
  hydrateConversationState,
  readActiveConversationStorage,
  writeActiveConversationStorage,
  type ConversationTurnState,
  type ConversationViewState,
  type ExperienceContextGroupNode,
  type ExperienceContextWorkNode,
  type ToolStepItem,
  type TurnErrorState
} from './conversationState'
import {
  DEFAULT_SYSTEM_MODEL_NAME,
  DEFAULT_SYSTEM_PROVIDER,
  loadPersonalModelState,
  readRuntimeModelConfigPayload,
  selectPersonalModelName,
  selectPersonalProfileModel,
  setPersonalModelMode,
  type SystemModelDefaultsInfo
} from './modelSettings'
import { ModelSettingsModal } from './ModelSettingsModal'
import {
  DEFAULT_ATTACHMENT_SEND_PROMPT,
  formatAttachmentCharCount,
  mergePendingAttachments,
  parsePlainTextFile
} from './textAttachments'

const COMPACT_MEDIA_QUERY = '(max-width: 640px)'
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'resume-conversation-sidebar-collapsed'

function readSidebarCollapsedPreference(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false
  return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'
}

function writeSidebarCollapsedPreference(collapsed: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? 'true' : 'false')
}

export type ConversationWorkspaceProps = {
  session: Session
  onRequestAuth?: () => void
  onExploreSamples?: () => void
  modelSettingsRevision?: number
  defaultModelName?: string
  systemModelDefaults?: SystemModelDefaultsInfo
  onOpenModelSettings?: () => void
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
        <motion.span
          className="cc-expand-chevron"
          aria-hidden="true"
          initial={false}
          animate={{ rotate: open ? 90 : 0 }}
          transition={DISCLOSURE_TRANSITION}
        >
          <ChevronRight size={14} />
        </motion.span>
        <span>过程 · {steps.length} 步</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="process-list"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={DISCLOSURE_TRANSITION}
            style={{ overflow: 'hidden' }}
          >
            <ul className="cc-process-list">
              {steps.map((step) => (
                <li key={step.toolCallId}>{step.label}</li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function renderContextLevelIcon(level: ContextRefItem['level'], size = 12) {
  if (level === 'experience_group') {
    return <Briefcase size={size} aria-hidden="true" />
  }
  if (level === 'resume_highlight') {
    return <Sparkles size={size} aria-hidden="true" />
  }
  return <FileText size={size} aria-hidden="true" />
}

function UserAttachmentCard({ attachment }: { attachment: TextAttachmentView }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="cc-user-attachment">
      <div className="cc-user-attachment-head">
        <FileText size={14} aria-hidden="true" className="cc-user-attachment-icon" />
        <span className="cc-user-attachment-name">{attachment.filename}</span>
        <span className="cc-user-attachment-meta">
          {formatAttachmentCharCount(attachment.char_count)}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="cc-user-attachment-toggle"
          aria-expanded={expanded}
          aria-label={expanded ? `收起附件 ${attachment.filename}` : `查看附件 ${attachment.filename}`}
          onPress={() => setExpanded((prev) => !prev)}
        >
          <span>{expanded ? '收起' : '查看内容'}</span>
          <motion.span
            className="cc-expand-chevron"
            aria-hidden="true"
            initial={false}
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={DISCLOSURE_TRANSITION}
          >
            <ChevronDown size={13} />
          </motion.span>
        </Button>
      </div>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="attachment-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={DISCLOSURE_TRANSITION}
            style={{ overflow: 'hidden' }}
          >
            <pre className="cc-user-attachment-body">{attachment.content}</pre>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function TurnErrorCard({
  error,
  canRetry,
  hasPendingTurnCards,
  isRetrying,
  onRetry,
  onOpenModelSettings
}: {
  error: TurnErrorState
  canRetry: boolean
  hasPendingTurnCards: boolean
  isRetrying: boolean
  onRetry: () => void
  onOpenModelSettings: () => void
}) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const metaRows: Array<{ label: string; value: string }> = []
  if (error.meta?.provider || error.meta?.model) {
    const modelLabel = [error.meta.provider, error.meta.model].filter(Boolean).join(' / ')
    if (modelLabel) metaRows.push({ label: '模型', value: modelLabel })
  }
  if (error.meta?.httpStatus !== undefined) {
    metaRows.push({ label: 'HTTP 状态', value: String(error.meta.httpStatus) })
  }
  if (error.meta?.requestId) {
    metaRows.push({ label: 'Request ID', value: error.meta.requestId })
  }
  if (error.meta?.inputTokens !== undefined) {
    metaRows.push({ label: '输入 Token', value: String(error.meta.inputTokens) })
  }
  if (error.meta?.attempts !== undefined && error.meta.attempts > 0) {
    metaRows.push({ label: '尝试次数', value: String(error.meta.attempts) })
  }
  const hasDiagnostics = Boolean(error.detail || metaRows.length > 0)
  // 仅当存在「重试本轮」按钮时展示重试引导；已有待确认卡片时提示先处理卡片；历史已过去的报错轮次不显示过期重试引导
  const resolvedHint = canRetry
    ? error.hint
    : hasPendingTurnCards
      ? '出错前已生成待确认卡片，请先在下方处理卡片；也可展开诊断详情查看报错原因。'
      : null

  return (
    <div className="cc-turn-error" role="alert">
      <div className="cc-turn-error-head">
        <AlertCircle size={16} className="cc-turn-error-icon" aria-hidden="true" />
        <div className="cc-turn-error-title-group">
          <strong className="cc-turn-error-title">{error.title || '本轮执行异常'}</strong>
          {error.code && <code className="cc-turn-error-code">{error.code}</code>}
        </div>
      </div>
      <p className="cc-turn-error-message">{error.message}</p>
      {resolvedHint && <p className="cc-turn-error-hint">{resolvedHint}</p>}

      {(canRetry || hasDiagnostics) && (
        <div className="cc-turn-error-actions">
          {canRetry && (
            <>
              <Button
                size="sm"
                variant="secondary"
                isDisabled={isRetrying}
                onPress={onRetry}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>{isRetrying ? '重试中...' : '重试本轮'}</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isDisabled={isRetrying}
                onPress={onOpenModelSettings}
              >
                <Settings size={13} aria-hidden="true" />
                <span>模型设置</span>
              </Button>
            </>
          )}
          {hasDiagnostics && (
            <Button
              size="sm"
              variant="ghost"
              className="cc-turn-error-detail-toggle"
              aria-expanded={detailsOpen}
              onPress={() => setDetailsOpen((prev) => !prev)}
            >
              <span>{detailsOpen ? '收起诊断详情' : '查看诊断详情'}</span>
              <motion.span
                className="cc-expand-chevron"
                aria-hidden="true"
                initial={false}
                animate={{ rotate: detailsOpen ? 180 : 0 }}
                transition={DISCLOSURE_TRANSITION}
              >
                <ChevronDown size={13} />
              </motion.span>
            </Button>
          )}
        </div>
      )}

      <AnimatePresence initial={false}>
        {detailsOpen && hasDiagnostics && (
          <motion.div
            key="error-diagnostics"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={DISCLOSURE_TRANSITION}
            style={{ overflow: 'hidden' }}
          >
            <div className="cc-turn-error-diagnostics">
              {metaRows.length > 0 && (
                <dl className="cc-turn-error-meta">
                  {metaRows.map((row) => (
                    <div key={row.label} className="cc-turn-error-meta-row">
                      <dt>{row.label}</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {error.detail && (
                <pre className="cc-turn-error-raw">{error.detail}</pre>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function TurnRow({
  turn,
  isRunningTurn,
  isSubmittingTurn,
  submitError,
  canRetry,
  isRetrying,
  onSubmitDecisions,
  onRetryFailedTurn,
  onOpenModelSettings
}: {
  turn: ConversationTurnState
  isRunningTurn: boolean
  isSubmittingTurn: boolean
  submitError: string | null
  canRetry: boolean
  isRetrying: boolean
  onSubmitDecisions: (turnId: string, decisions: CardDecisionItem[]) => Promise<void>
  onRetryFailedTurn: () => Promise<void>
  onOpenModelSettings: () => void
}) {
  const hasAgentContent =
    turn.steps.length > 0 ||
    turn.assistantText.length > 0 ||
    turn.cards.length > 0 ||
    Boolean(turn.error) ||
    isRunningTurn

  const runningHint =
    turn.isContinuation || !turn.userMessage
      ? 'Agent 正在基于本轮决定继续整理...'
      : '正在分析并整理回复...'

  return (
    <>
      {turn.userMessage && (
        <div className="cc-user">
          <div className="cc-user-stack">
            {turn.userMessage.contextRefs.length > 0 && (
              <div className="cc-user-refs" aria-label="本条消息关联的经历">
                {turn.userMessage.contextRefs.map((ref) => (
                  <span key={`${ref.level}:${ref.id}`} className="cc-user-ref-tag">
                    {renderContextLevelIcon(ref.level)}
                    <span>{formatContextRefLabel(ref)}</span>
                  </span>
                ))}
              </div>
            )}
            {(turn.userMessage.attachments?.length ?? 0) > 0 && (
              <div className="cc-user-attachments" aria-label="本条消息附带的纯文本文件">
                {turn.userMessage.attachments!.map((att, idx) => (
                  <UserAttachmentCard key={`${att.filename}-${idx}`} attachment={att} />
                ))}
              </div>
            )}
            <div className="cc-user-bubble">{turn.userMessage.content}</div>
          </div>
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
                <p className="cc-agent-thinking">{runningHint}</p>
              )
            )}

            {turn.cards.length > 0 && (
              <ConfirmCardDeck
                key={turn.turnId}
                turnId={turn.turnId}
                cards={turn.cards}
                settled={turn.settled}
                isSubmitting={isSubmittingTurn}
                submitError={submitError}
                onSubmitDecisions={(decisions) => onSubmitDecisions(turn.turnId, decisions)}
              />
            )}

            {turn.error && (
              <TurnErrorCard
                error={turn.error}
                canRetry={canRetry}
                hasPendingTurnCards={!turn.settled && turn.cards.length > 0}
                isRetrying={isRetrying}
                onRetry={() => void onRetryFailedTurn()}
                onOpenModelSettings={onOpenModelSettings}
              />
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
  onExploreSamples,
  modelSettingsRevision = 0,
  defaultModelName = DEFAULT_SYSTEM_MODEL_NAME,
  systemModelDefaults,
  onOpenModelSettings
}: ConversationWorkspaceProps) {
  const resolvedSystemDefaults: SystemModelDefaultsInfo = systemModelDefaults ?? {
    provider: DEFAULT_SYSTEM_PROVIDER,
    model: defaultModelName,
    configured: true
  }
  const isGuest = isGuestSession(session)
  const isCompact = useMediaQuery(COMPACT_MEDIA_QUERY)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(readSidebarCollapsedPreference)
  const closeHistory = useCallback(() => setIsHistoryOpen(false), [])
  const toggleDesktopSidebar = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev
      writeSidebarCollapsedPreference(next)
      return next
    })
  }, [])
  const isHistoryPanelOpen = isCompact && isHistoryOpen

  const [historyList, setHistoryList] = useState<ConversationSummaryView[]>([])
  const [historyQuery, setHistoryQuery] = useState('')
  const [conversation, setConversation] = useState<ConversationViewState>(createEmptyConversationState)
  const [inputValue, setInputValue] = useState('')
  const [selectedContextRefs, setSelectedContextRefs] = useState<ContextRefItem[]>([])
  const [pendingAttachments, setPendingAttachments] = useState<TextAttachmentView[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [experienceTree, setExperienceTree] = useState<ExperienceContextGroupNode[]>([])
  const [experienceLoading, setExperienceLoading] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [submittingTurnId, setSubmittingTurnId] = useState<string | null>(null)
  const [turnSubmitErrors, setTurnSubmitErrors] = useState<Record<string, string>>({})
  const [globalError, setGlobalError] = useState<string | null>(null)
  const [localModelRevision, setLocalModelRevision] = useState(0)
  const [fallbackSettingsOpen, setFallbackSettingsOpen] = useState(false)

  const personalModelState = useMemo(
    () => (isGuest ? null : loadPersonalModelState()),
    [isGuest, modelSettingsRevision, localModelRevision]
  )

  const handleSelectDefaultModel = useCallback(() => {
    setPersonalModelMode('default')
    setLocalModelRevision((prev) => prev + 1)
  }, [])

  const handleSelectCustomModel = useCallback((modelName: string, profileId?: string) => {
    if (profileId) {
      selectPersonalProfileModel(profileId, modelName)
    } else {
      selectPersonalModelName(modelName)
    }
    setLocalModelRevision((prev) => prev + 1)
  }, [])

  const handleOpenModelSettings = useCallback(() => {
    if (onOpenModelSettings) {
      onOpenModelSettings()
      return
    }
    setFallbackSettingsOpen(true)
  }, [onOpenModelSettings])

  const streamAbortRef = useRef<AbortController | null>(null)
  const lastSeqRef = useRef(0)
  const historyQueryRef = useRef('')
  const experienceLoadedRef = useRef(false)
  const restoredSessionRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const pendingAttachmentsRef = useRef<TextAttachmentView[]>([])

  useEffect(() => {
    pendingAttachmentsRef.current = pendingAttachments
  }, [pendingAttachments])

  useEffect(() => {
    lastSeqRef.current = conversation.lastSeq
  }, [conversation.lastSeq])

  useEffect(() => {
    historyQueryRef.current = historyQuery
  }, [historyQuery])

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

  const refreshHistoryList = useCallback(
    (overrideQuery?: string) => {
      if (isGuest) return
      const activeQuery = (overrideQuery !== undefined ? overrideQuery : historyQueryRef.current).trim()
      const req = activeQuery
        ? api.conversations(session.token, activeQuery)
        : api.conversations(session.token)
      Promise.resolve(req)
        .then((list) => {
          if (Array.isArray(list)) setHistoryList(list)
        })
        .catch(() => {})
    },
    [isGuest, session.token]
  )

  const loadExperienceTree = useCallback(async () => {
    if (isGuest) return
    setExperienceLoading(true)
    try {
      const groups = await Promise.resolve(api.experienceGroups(session.token, false))
      if (!Array.isArray(groups)) return
      const settled = await Promise.allSettled(
        groups.map(async (group) => {
          const works = await Promise.resolve(api.workContents(session.token, group.id, false))
          const safeWorks = Array.isArray(works) ? works : []
          const worksSettled = await Promise.allSettled(
            safeWorks.map(async (work) => {
              const highlights = await Promise.resolve(
                api.resumeHighlights(session.token, work.id, false)
              )
              return {
                id: work.id,
                title: work.title,
                highlights: Array.isArray(highlights)
                  ? highlights.map((hl) => ({ id: hl.id, label: hl.label }))
                  : []
              } satisfies ExperienceContextWorkNode
            })
          )
          const workContents: ExperienceContextWorkNode[] = worksSettled.map((res, idx) =>
            res.status === 'fulfilled'
              ? res.value
              : { id: safeWorks[idx].id, title: safeWorks[idx].title, highlights: [] }
          )
          return {
            id: group.id,
            name: group.name,
            workContents
          } satisfies ExperienceContextGroupNode
        })
      )
      const nodes: ExperienceContextGroupNode[] = settled.map((res, idx) =>
        res.status === 'fulfilled'
          ? res.value
          : { id: groups[idx].id, name: groups[idx].name, workContents: [] }
      )
      setExperienceTree(nodes)
      experienceLoadedRef.current = true
    } catch {
      // 经历树加载失败不阻塞发消息
    } finally {
      setExperienceLoading(false)
    }
  }, [isGuest, session.token])

  const ensureExperienceTree = useCallback(() => {
    if (!experienceLoadedRef.current && !experienceLoading) {
      void loadExperienceTree()
    }
  }, [experienceLoading, loadExperienceTree])

  useEffect(() => {
    if (isGuest) return
    const q = historyQuery.trim()
    if (!q) {
      refreshHistoryList('')
      return
    }
    const timer = window.setTimeout(() => {
      refreshHistoryList(q)
    }, 120)
    return () => window.clearTimeout(timer)
  }, [historyQuery, isGuest, refreshHistoryList])

  useEffect(() => {
    void loadExperienceTree()
  }, [loadExperienceTree])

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
            if (frame.event_type === 'turn_end') {
              refreshHistoryList()
            }
          }
        })
      } catch (err) {
        if (controller.signal.aborted) return
        setConversation((prev) =>
          prev.status === 'running'
            ? { ...prev, status: 'error', activeTurnId: null }
            : prev
        )
        setGlobalError(formatConversationError(err, '对话事件流连接中断，请重试'))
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

  const handleNewConversation = useCallback(() => {
    abortActiveStream()
    setConversation(createEmptyConversationState())
    setSelectedContextRefs([])
    setPendingAttachments([])
    setAttachmentError(null)
    setTurnSubmitErrors({})
    setGlobalError(null)
    if (!isGuest) clearActiveConversationStorage()
    closeHistory()
  }, [abortActiveStream, closeHistory, isGuest])

  const handleSelectConversation = useCallback(
    async (id: number, options?: { silentMissing?: boolean }) => {
      abortActiveStream()
      setGlobalError(null)
      setSelectedContextRefs([])
      setPendingAttachments([])
      setAttachmentError(null)
      setTurnSubmitErrors({})
      closeHistory()
      try {
        const detail = await api.conversation(session.token, id)
        const hydrated = hydrateConversationState(detail)
        setConversation(hydrated)
        if (!isGuest) writeActiveConversationStorage(detail.id)
        if (detail.status === 'running') {
          void startStream(detail.id, hydrated.lastSeq)
        }
      } catch (err) {
        if (options?.silentMissing && err instanceof ApiError && err.status === 404) {
          if (!isGuest) clearActiveConversationStorage()
          return
        }
        setGlobalError(formatConversationError(err, '加载对话详情失败'))
      }
    },
    [abortActiveStream, closeHistory, isGuest, session.token, startStream]
  )

  // 从其他顶栏页签切回或页面刷新后自动恢复上次对话状态（游客态严格不读写存储）
  useEffect(() => {
    if (isGuest || restoredSessionRef.current) return
    restoredSessionRef.current = true
    const storedId = readActiveConversationStorage()
    if (storedId !== null) {
      void handleSelectConversation(storedId, { silentMissing: true })
    }
  }, [handleSelectConversation, isGuest])

  const handleRenameConversation = useCallback(
    async (id: number, newTitle: string) => {
      const updated = await api.renameConversation(session.token, id, newTitle)
      setHistoryList((prev) =>
        prev.map((item) => (item.id === id ? updated : item))
      )
      setConversation((prev) =>
        prev.conversationId === id ? { ...prev, title: updated.title } : prev
      )
    },
    [session.token]
  )

  const handleDeleteConversation = useCallback(
    async (id: number) => {
      try {
        await api.deleteConversation(session.token, id)
        setHistoryList((prev) => prev.filter((item) => item.id !== id))
        if (conversation.conversationId === id) {
          handleNewConversation()
        } else if (!isGuest && readActiveConversationStorage() === id) {
          clearActiveConversationStorage()
        }
      } catch (err) {
        setGlobalError(formatConversationError(err, '删除对话失败，请稍后重试'))
      }
    },
    [conversation.conversationId, handleNewConversation, isGuest, session.token]
  )

  const handleSelectContextRef = useCallback((ref: ContextRefItem) => {
    setSelectedContextRefs((prev) => {
      if (prev.some((item) => item.level === ref.level && item.id === ref.id)) {
        return prev
      }
      return [...prev, ref]
    })
  }, [])

  const handleToggleContextRef = useCallback((ref: ContextRefItem) => {
    setSelectedContextRefs((prev) => {
      const exists = prev.some((item) => item.level === ref.level && item.id === ref.id)
      if (exists) {
        return prev.filter((item) => !(item.level === ref.level && item.id === ref.id))
      }
      return [...prev, ref]
    })
  }, [])

  const handleRemoveContextRef = useCallback((ref: ContextRefItem) => {
    setSelectedContextRefs((prev) =>
      prev.filter((item) => !(item.level === ref.level && item.id === ref.id))
    )
  }, [])

  const handleAddFiles = useCallback(async (files: FileList | File[]) => {
    const fileList = Array.from(files)
    if (fileList.length === 0) return

    const results = await Promise.all(fileList.map((file) => parsePlainTextFile(file)))
    const parseErrors: string[] = []
    const validAttachments: TextAttachmentView[] = []

    for (const res of results) {
      if (res.ok) {
        validAttachments.push(res.attachment)
      } else {
        parseErrors.push(res.error)
      }
    }

    const merged = mergePendingAttachments(pendingAttachmentsRef.current, validAttachments)
    pendingAttachmentsRef.current = merged.attachments
    setPendingAttachments(merged.attachments)

    const allErrors = [...parseErrors, ...merged.errors]
    setAttachmentError(allErrors.length > 0 ? allErrors.join('；') : null)
  }, [])

  const handleRemoveAttachment = useCallback((filename: string) => {
    setPendingAttachments((prev) => {
      const next = prev.filter((item) => item.filename !== filename)
      pendingAttachmentsRef.current = next
      return next
    })
    setAttachmentError(null)
  }, [])

  const handleClearAttachmentError = useCallback(() => {
    setAttachmentError(null)
  }, [])

  const hasPendingCards = conversation.turns.some(
    (turn) => !turn.settled && turn.cards.length > 0
  )
  const isBusyRunning =
    conversation.status === 'running' || isSending || isRetrying || isStreaming
  const inputLocked = hasPendingCards || isBusyRunning

  const handleSend = async () => {
    const trimmed = inputValue.trim()
    const attachmentsSnapshot = [...pendingAttachments]
    if ((!trimmed && attachmentsSnapshot.length === 0) || inputLocked) return

    const effectiveContent = trimmed || DEFAULT_ATTACHMENT_SEND_PROMPT
    const refsSnapshot = [...selectedContextRefs]
    const modelConfig = readRuntimeModelConfigPayload()
    setGlobalError(null)
    setAttachmentError(null)
    setIsSending(true)
    setInputValue('')
    setSelectedContextRefs([])
    setPendingAttachments([])
    pendingAttachmentsRef.current = []

    let targetConversationId = conversation.conversationId
    try {
      if (targetConversationId === null) {
        const created = await api.createConversation(session.token)
        targetConversationId = created.id
        if (!isGuest) writeActiveConversationStorage(created.id)
        setConversation((prev) => ({
          ...prev,
          conversationId: created.id,
          title: created.title
        }))
      }

      const sent = await api.sendConversationMessage(session.token, targetConversationId, {
        content: effectiveContent,
        ...(refsSnapshot.length > 0 ? { context_refs: refsSnapshot } : {}),
        ...(attachmentsSnapshot.length > 0
          ? {
              attachments: attachmentsSnapshot.map((item) => ({
                filename: item.filename,
                content: item.content,
                size_bytes: item.size_bytes
              }))
            }
          : {}),
        ...(modelConfig ? { model_config: modelConfig } : {})
      })

      setConversation((prev) =>
        applyConversationEvent(
          { ...prev, conversationId: targetConversationId },
          sent.user_message_seq,
          'user_message',
          {
            turn_id: sent.turn_id,
            content: effectiveContent,
            context_refs: refsSnapshot,
            attachments: attachmentsSnapshot
          },
          sent.turn_id
        )
      )
      refreshHistoryList()
      void startStream(targetConversationId, sent.user_message_seq)
    } catch (err) {
      setInputValue(trimmed)
      setSelectedContextRefs(refsSnapshot)
      setPendingAttachments(attachmentsSnapshot)
      pendingAttachmentsRef.current = attachmentsSnapshot
      setGlobalError(formatConversationError(err, '发送消息失败，请稍后重试'))
    } finally {
      setIsSending(false)
    }
  }

  const handleSubmitDecisions = async (turnId: string, decisions: CardDecisionItem[]) => {
    if (conversation.conversationId === null) return
    const conversationId = conversation.conversationId
    const modelConfig = readRuntimeModelConfigPayload()
    setSubmittingTurnId(turnId)
    setTurnSubmitErrors((prev) => {
      const next = { ...prev }
      delete next[turnId]
      return next
    })

    try {
      const res = await api.submitTurnDecisions(session.token, conversationId, turnId, {
        decisions,
        ...(modelConfig ? { model_config: modelConfig } : {})
      })
      setConversation((prev) =>
        applySettledTurn(prev, turnId, res.cards, res.auto_continued, res.next_turn_id)
      )
      refreshHistoryList()
      if (res.cards.some((card) => card.status === 'applied')) {
        void loadExperienceTree()
      }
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
        [turnId]: formatConversationError(err, '提交决定失败，请调整后重试')
      }))
    } finally {
      setSubmittingTurnId(null)
    }
  }

  const handleRetryFailedTurn = async () => {
    if (conversation.conversationId === null || isBusyRunning || hasPendingCards) return
    const conversationId = conversation.conversationId
    const modelConfig = readRuntimeModelConfigPayload()
    setGlobalError(null)
    setIsRetrying(true)
    try {
      const retried = await api.retryConversationTurn(session.token, conversationId, {
        ...(modelConfig ? { model_config: modelConfig } : {})
      })
      setConversation((prev) => applyRetryStarted(prev, retried.turn_id))
      refreshHistoryList()
      void startStream(conversationId, lastSeqRef.current)
    } catch (err) {
      setGlobalError(formatConversationError(err, '重试失败，请稍后再试'))
    } finally {
      setIsRetrying(false)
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
      : '描述你的经历或工作细节，输入 @ 引用经历、/ 快捷任务'

  const renderComposer = (centered: boolean) => (
    <ConversationComposer
      centered={centered}
      disabled={inputLocked}
      isRunning={isBusyRunning}
      placeholder={composerPlaceholder}
      value={inputValue}
      onChange={setInputValue}
      selectedRefs={selectedContextRefs}
      onSelectRef={handleSelectContextRef}
      onToggleRef={handleToggleContextRef}
      onRemoveRef={handleRemoveContextRef}
      pendingAttachments={pendingAttachments}
      attachmentError={attachmentError}
      onAddFiles={(files) => void handleAddFiles(files)}
      onRemoveAttachment={handleRemoveAttachment}
      onClearAttachmentError={handleClearAttachmentError}
      experienceTree={experienceTree}
      experienceLoading={experienceLoading}
      onEnsureExperienceTree={ensureExperienceTree}
      defaultModelName={resolvedSystemDefaults.model}
      systemModelDefaults={resolvedSystemDefaults}
      personalModelState={personalModelState}
      onSelectDefaultModel={handleSelectDefaultModel}
      onSelectCustomModel={handleSelectCustomModel}
      onOpenModelSettings={handleOpenModelSettings}
      inputRef={composerInputRef}
      onSend={() => void handleSend()}
    />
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
      <AnimatePresence>
        {isHistoryPanelOpen && (
          <motion.div
            key="history-scrim"
            className="conversation-history-scrim"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={POPOVER_TRANSITION}
            onClick={closeHistory}
          />
        )}
      </AnimatePresence>

      <ConversationHistorySidebar
        isCompact={isCompact}
        isOpen={isHistoryPanelOpen}
        isCollapsed={isSidebarCollapsed}
        historyList={historyList}
        activeConversationId={conversation.conversationId}
        searchQuery={historyQuery}
        onSearchQueryChange={setHistoryQuery}
        onClose={closeHistory}
        onNewConversation={handleNewConversation}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
      />

      {!isCompact && (
        <button
          type="button"
          className={[
            'conversation-sidebar-rail',
            isSidebarCollapsed ? 'conversation-sidebar-rail--collapsed' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          aria-label={isSidebarCollapsed ? '展开对话历史' : '收起对话历史'}
          aria-controls="conversation-history-panel"
          aria-expanded={!isSidebarCollapsed}
          onClick={toggleDesktopSidebar}
        >
          <span className="conversation-sidebar-rail-pill" aria-hidden="true">
            <span className="conversation-sidebar-rail-bar conversation-sidebar-rail-bar--top" />
            <span className="conversation-sidebar-rail-bar conversation-sidebar-rail-bar--bottom" />
          </span>
          <span className="conversation-sidebar-rail-tooltip" aria-hidden="true">
            {isSidebarCollapsed ? '展开对话历史' : '收起对话历史'}
          </span>
        </button>
      )}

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
          <motion.div
            key="conversation-blank"
            className="conversation-stage conversation-stage--blank"
            initial={CONTENT_SETTLE_FROM}
            animate={CONTENT_SETTLE_TO}
            transition={CONTENT_SETTLE_TRANSITION}
          >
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
          </motion.div>
        ) : (
          <>
            <div className="conversation-scroll" ref={scrollRef}>
              <motion.div
                key={`conversation-thread-${conversation.conversationId ?? 'draft'}`}
                className="cc-thread"
                initial={CONTENT_SETTLE_FROM}
                animate={CONTENT_SETTLE_TO}
                transition={CONTENT_SETTLE_TRANSITION}
              >
                {conversation.turns.map((turn, idx) => {
                  const isLastTurn = idx === conversation.turns.length - 1
                  const canRetryTurn =
                    isLastTurn &&
                    Boolean(turn.error) &&
                    conversation.status === 'error' &&
                    !isBusyRunning &&
                    !hasPendingCards
                  return (
                    <TurnRow
                      key={turn.turnId}
                      turn={turn}
                      isRunningTurn={
                        isBusyRunning && conversation.activeTurnId === turn.turnId
                      }
                      isSubmittingTurn={submittingTurnId === turn.turnId}
                      submitError={turnSubmitErrors[turn.turnId] ?? null}
                      canRetry={canRetryTurn}
                      isRetrying={isRetrying}
                      onSubmitDecisions={handleSubmitDecisions}
                      onRetryFailedTurn={handleRetryFailedTurn}
                      onOpenModelSettings={handleOpenModelSettings}
                    />
                  )
                })}
              </motion.div>
            </div>
            {renderComposer(false)}
          </>
        )}
      </section>
      {!onOpenModelSettings && (
        <ModelSettingsModal
          isOpen={fallbackSettingsOpen}
          token={session.token}
          defaultModelName={resolvedSystemDefaults.model}
          systemModelDefaults={resolvedSystemDefaults}
          onClose={() => setFallbackSettingsOpen(false)}
          onSaved={() => setLocalModelRevision((prev) => prev + 1)}
        />
      )}
    </div>
  )
}

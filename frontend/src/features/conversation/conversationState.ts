import {
  ApiError,
  type ConfirmationCardPayload,
  type ContextRefItem,
  type ConversationDetailView,
  type ConversationEventType,
  type ConversationStatus,
  type ConversationSummaryView,
  type DecisionConflict,
  type TextAttachmentView
} from '../../api'

export const WORK_CONTENT_FIELD_LABELS = {
  title: '工作标题',
  detailed_record: '详细工作内容',
  technical_materials: '技术材料',
  result_data: '结果数据',
  supplementary_notes: '补充说明'
} as const

export const ACTIVE_CONVERSATION_STORAGE_KEY = 'resume-active-conversation-id'

export function readActiveConversationStorage(): number | null {
  if (typeof window === 'undefined' || !window.sessionStorage) return null
  const raw = window.sessionStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY)
  if (!raw) return null
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

export function writeActiveConversationStorage(id: number | null): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return
  if (id === null) {
    window.sessionStorage.removeItem(ACTIVE_CONVERSATION_STORAGE_KEY)
    return
  }
  window.sessionStorage.setItem(ACTIVE_CONVERSATION_STORAGE_KEY, String(id))
}

export function clearActiveConversationStorage(): void {
  writeActiveConversationStorage(null)
}

export function sanitizeSensitiveErrorText(raw: string): string {
  return raw
    .replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, '[已脱敏密钥]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1[已脱敏令牌]')
}

export function formatConversationError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const clean = sanitizeSensitiveErrorText(err.message || fallback)
    if (err.status === 401 || err.status === 403) {
      if (/key|token|auth|api|模型|鉴权|密钥/i.test(clean)) {
        return '模型或接口鉴权失败（401/403），请检查右上角「设置」中的个人模型配置或恢复系统默认模型。'
      }
      return clean
    }
    if (err.status === 408 || err.status === 504) {
      return '模型响应超时，请检查个人模型 Base URL 与网络连通性后重试。'
    }
    return clean || fallback
  }
  if (err instanceof Error) {
    const msg = sanitizeSensitiveErrorText(err.message || fallback)
    if (/timeout|timed out|abort/i.test(msg)) {
      return '请求超时或连接中断，请检查网络及模型服务地址后重试。'
    }
    return msg
  }
  return fallback
}

export function sortConversationsByUpdatedDesc(
  list: ConversationSummaryView[]
): ConversationSummaryView[] {
  return [...list].sort((a, b) => {
    const ta = Date.parse(a.updated_at || a.created_at || '') || 0
    const tb = Date.parse(b.updated_at || b.created_at || '') || 0
    if (tb !== ta) return tb - ta
    return b.id - a.id
  })
}

export function formatConversationTimestamp(iso: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  if (sameDay) return `${hh}:${mm}`
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${m}-${d} ${hh}:${mm}`
}

export type ToolStepItem = {
  toolCallId: string
  toolName: string
  label: string
  completed: boolean
}

export type TurnErrorMeta = {
  provider?: string
  model?: string
  httpStatus?: number
  requestId?: string
  inputTokens?: number
  attempts?: number
}

export type TurnErrorState = {
  code?: string
  title?: string
  message: string
  hint?: string
  detail?: string
  retryable?: boolean
  meta?: TurnErrorMeta
}

export type ConversationTurnState = {
  turnId: string
  isContinuation?: boolean
  userMessage?: {
    content: string
    contextRefs: ContextRefItem[]
    attachments?: TextAttachmentView[]
  }
  steps: ToolStepItem[]
  assistantText: string
  cards: ConfirmationCardPayload[]
  settled: boolean
  error?: TurnErrorState | null
}

export type ExperienceContextHighlightNode = {
  id: number
  label: string
}

export type ExperienceContextWorkNode = {
  id: number
  title: string
  highlights: ExperienceContextHighlightNode[]
}

export type ExperienceContextGroupNode = {
  id: number
  name: string
  workContents: ExperienceContextWorkNode[]
}

export type ConversationContextTag = {
  key: string
  label: string
  level: 'experience_group' | 'work_content' | 'resume_highlight'
}

export function formatContextRefLabel(ref: ContextRefItem): string {
  if (ref.name) return ref.name
  if (ref.level === 'experience_group') return `经历 #${ref.id}`
  if (ref.level === 'resume_highlight') return `简历亮点 #${ref.id}`
  return `工作内容 #${ref.id}`
}

export type ConversationViewState = {
  conversationId: number | null
  title: string
  status: ConversationStatus
  activeTurnId: string | null
  lastSeq: number
  seenSeqs: Record<number, true>
  turns: ConversationTurnState[]
}

const TOOL_STEP_LABELS: Record<string, string> = {
  list_experiences: '列出已有经历分组与工作内容',
  find_experience_assets: '检索相关经历资产',
  read_experience_group: '读取经历分组详情与引用情况',
  read_work_content: '读取具体工作内容与已有亮点',
  read_resume_highlight: '读取简历亮点与引用情况',
  propose_experience_group: '生成经历分组确认卡片',
  propose_work_content: '生成具体工作内容确认卡片',
  propose_resume_highlight: '生成简历亮点确认卡片'
}

export function formatToolStepLabel(toolName: string): string {
  return TOOL_STEP_LABELS[toolName] ?? `执行工具 ${toolName}`
}

export function createEmptyConversationState(): ConversationViewState {
  return {
    conversationId: null,
    title: '新对话',
    status: 'idle',
    activeTurnId: null,
    lastSeq: 0,
    seenSeqs: {},
    turns: []
  }
}

function ensureTurn(
  turns: ConversationTurnState[],
  turnId: string
): { nextTurns: ConversationTurnState[]; index: number } {
  const existingIndex = turns.findIndex((item) => item.turnId === turnId)
  if (existingIndex >= 0) {
    return { nextTurns: [...turns], index: existingIndex }
  }
  const created: ConversationTurnState = {
    turnId,
    steps: [],
    assistantText: '',
    cards: [],
    settled: false,
    error: null
  }
  return { nextTurns: [...turns, created], index: turns.length }
}

function toCardPayload(raw: Record<string, unknown>, fallbackTurnId: string): ConfirmationCardPayload {
  return {
    card_id: String(raw.card_id ?? ''),
    turn_id: String(raw.turn_id ?? fallbackTurnId),
    operation: (raw.operation as ConfirmationCardPayload['operation']) ?? 'create',
    target_level: (raw.target_level as ConfirmationCardPayload['target_level']) ?? 'resume_highlight',
    group_type:
      raw.group_type === 'internship' || raw.group_type === 'project' ? raw.group_type : null,
    target_id: typeof raw.target_id === 'number' ? raw.target_id : null,
    parent_id: typeof raw.parent_id === 'number' ? raw.parent_id : null,
    path_names: Array.isArray(raw.path_names) ? raw.path_names.map(String) : [],
    target_version: typeof raw.target_version === 'string' ? raw.target_version : null,
    before_snapshot:
      raw.before_snapshot && typeof raw.before_snapshot === 'object'
        ? (raw.before_snapshot as Record<string, unknown>)
        : null,
    proposed_payload:
      raw.proposed_payload && typeof raw.proposed_payload === 'object'
        ? (raw.proposed_payload as Record<string, unknown>)
        : {},
    reference_plan_names: Array.isArray(raw.reference_plan_names)
      ? raw.reference_plan_names.map(String)
      : [],
    has_next_layer: Boolean(raw.has_next_layer),
    status: (raw.status as ConfirmationCardPayload['status']) ?? 'pending',
    decision: (raw.decision as ConfirmationCardPayload['decision']) ?? null,
    feedback: typeof raw.feedback === 'string' ? raw.feedback : null,
    error_detail: typeof raw.error_detail === 'string' ? raw.error_detail : null,
    applied_entity_id: typeof raw.applied_entity_id === 'number' ? raw.applied_entity_id : null
  }
}

export function applyConversationEvent(
  state: ConversationViewState,
  seq: number,
  eventType: ConversationEventType,
  payload: Record<string, unknown>,
  fallbackTurnId?: string | null
): ConversationViewState {
  if (seq > 0 && state.seenSeqs[seq]) {
    return state
  }

  const nextSeenSeqs = seq > 0 ? { ...state.seenSeqs, [seq]: true as const } : state.seenSeqs
  const nextLastSeq = Math.max(state.lastSeq, seq)
  const turnId =
    (typeof payload.turn_id === 'string' && payload.turn_id) ||
    fallbackTurnId ||
    state.activeTurnId ||
    `turn_seq_${seq}`

  const { nextTurns, index } = ensureTurn(state.turns, turnId)
  const current = nextTurns[index]

  if (eventType === 'user_message') {
    const rawRefs = Array.isArray(payload.context_refs) ? payload.context_refs : []
    const contextRefs: ContextRefItem[] = rawRefs
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        level:
          item.level === 'experience_group'
            ? 'experience_group'
            : item.level === 'resume_highlight'
              ? 'resume_highlight'
              : 'work_content',
        id: Number(item.id ?? 0),
        name: typeof item.name === 'string' ? item.name : null
      }))
    const rawAttachments = Array.isArray(payload.attachments) ? payload.attachments : []
    const attachments: TextAttachmentView[] = rawAttachments
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => {
        const content = typeof item.content === 'string' ? item.content : ''
        const filename =
          typeof item.filename === 'string' && item.filename.trim()
            ? item.filename.trim()
            : '未命名文档.txt'
        const charCount =
          typeof item.char_count === 'number' && Number.isFinite(item.char_count)
            ? item.char_count
            : content.length
        const sizeBytes =
          typeof item.size_bytes === 'number' && Number.isFinite(item.size_bytes)
            ? item.size_bytes
            : new TextEncoder().encode(content).byteLength
        return {
          filename,
          content,
          char_count: charCount,
          size_bytes: sizeBytes
        }
      })
    nextTurns[index] = {
      ...current,
      userMessage: {
        content: String(payload.content ?? ''),
        contextRefs,
        attachments
      }
    }
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: nextTurns,
      status: 'running',
      activeTurnId: turnId
    }
  }

  if (eventType === 'step') {
    const toolName = String(payload.tool_name ?? '')
    const toolCallId = String(payload.tool_call_id ?? `${toolName}_${current.steps.length}`)
    const completed = payload.phase === 'tool_result'
    const existingStepIdx = current.steps.findIndex((s) => s.toolCallId === toolCallId)
    const nextSteps = [...current.steps]
    if (existingStepIdx >= 0) {
      nextSteps[existingStepIdx] = {
        ...nextSteps[existingStepIdx],
        completed: nextSteps[existingStepIdx].completed || completed
      }
    } else {
      nextSteps.push({
        toolCallId,
        toolName,
        label: formatToolStepLabel(toolName),
        completed
      })
    }
    nextTurns[index] = { ...current, steps: nextSteps }
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: nextTurns
    }
  }

  if (eventType === 'text_delta') {
    const delta = typeof payload.delta === 'string' ? payload.delta : ''
    nextTurns[index] = {
      ...current,
      assistantText: current.assistantText + delta
    }
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: nextTurns
    }
  }

  if (eventType === 'proposal') {
    const card = toCardPayload(payload, turnId)
    const existingCardIdx = current.cards.findIndex((c) => c.card_id === card.card_id)
    const nextCards = [...current.cards]
    if (existingCardIdx >= 0) {
      nextCards[existingCardIdx] = card
    } else {
      nextCards.push(card)
    }
    nextTurns[index] = { ...current, cards: nextCards }
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: nextTurns
    }
  }

  if (eventType === 'turn_decisions') {
    const rawCards = Array.isArray(payload.cards) ? payload.cards : []
    const settledCards = rawCards
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => toCardPayload(item, turnId))
    nextTurns[index] = {
      ...current,
      cards: settledCards.length > 0 ? settledCards : current.cards,
      settled: true
    }
    const autoContinued = Boolean(payload.auto_continued)
    const nextTurnId = typeof payload.next_turn_id === 'string' ? payload.next_turn_id : null
    let finalTurns = nextTurns
    if (autoContinued && nextTurnId) {
      const ensured = ensureTurn(nextTurns, nextTurnId)
      finalTurns = ensured.nextTurns
      finalTurns[ensured.index] = {
        ...finalTurns[ensured.index],
        isContinuation: true
      }
    }
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: finalTurns,
      status: autoContinued ? 'running' : 'idle',
      activeTurnId: autoContinued ? nextTurnId : null
    }
  }

  if (eventType === 'turn_end') {
    const output = typeof payload.output === 'string' ? payload.output : ''
    const nextText = current.assistantText ? current.assistantText : output
    const hasPendingCards = Boolean(payload.has_pending_cards) || (!current.settled && current.cards.length > 0)
    nextTurns[index] = {
      ...current,
      assistantText: nextText
    }
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: nextTurns,
      status: hasPendingCards ? 'awaiting_decision' : 'idle',
      activeTurnId: hasPendingCards ? turnId : null
    }
  }

  if (eventType === 'error') {
    const hasPendingCards = Boolean(payload.has_pending_cards) || (!current.settled && current.cards.length > 0)
    const rawMsg =
      typeof payload.message === 'string'
        ? sanitizeSensitiveErrorText(payload.message)
        : '本轮对话执行异常，请稍后重试'
    const rawMeta =
      payload.meta && typeof payload.meta === 'object'
        ? (payload.meta as Record<string, unknown>)
        : null
    const meta: TurnErrorMeta | undefined = rawMeta
      ? {
          provider: typeof rawMeta.provider === 'string' ? rawMeta.provider : undefined,
          model: typeof rawMeta.model === 'string' ? rawMeta.model : undefined,
          httpStatus: typeof rawMeta.http_status === 'number' ? rawMeta.http_status : undefined,
          requestId: typeof rawMeta.request_id === 'string' ? rawMeta.request_id : undefined,
          inputTokens: typeof rawMeta.input_tokens === 'number' ? rawMeta.input_tokens : undefined,
          attempts: typeof rawMeta.attempts === 'number' ? rawMeta.attempts : undefined
        }
      : undefined
    const shouldReplaceText = Boolean(payload.replace_assistant_text)
    nextTurns[index] = {
      ...current,
      assistantText: shouldReplaceText ? '' : current.assistantText,
      error: {
        code: typeof payload.code === 'string' ? payload.code : undefined,
        title: typeof payload.title === 'string' ? payload.title : undefined,
        message: rawMsg,
        hint: typeof payload.hint === 'string' ? sanitizeSensitiveErrorText(payload.hint) : undefined,
        detail: typeof payload.detail === 'string' ? sanitizeSensitiveErrorText(payload.detail) : undefined,
        retryable: typeof payload.retryable === 'boolean' ? payload.retryable : true,
        meta
      }
    }
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: nextTurns,
      status: hasPendingCards ? 'awaiting_decision' : 'error',
      activeTurnId: hasPendingCards ? turnId : null
    }
  }

  return {
    ...state,
    lastSeq: nextLastSeq,
    seenSeqs: nextSeenSeqs
  }
}

export function hydrateConversationState(detail: ConversationDetailView): ConversationViewState {
  let state: ConversationViewState = {
    conversationId: detail.id,
    title: detail.title,
    status: detail.status,
    activeTurnId: detail.active_turn_id,
    lastSeq: 0,
    seenSeqs: {},
    turns: []
  }

  for (const event of detail.events) {
    state = applyConversationEvent(state, event.seq, event.event_type, event.payload, event.turn_id)
  }

  if (detail.turns.length > 0) {
    const turnsMap = new Map(detail.turns.map((item) => [item.turn_id, item]))
    const nextTurns = state.turns.map((turn) => {
      const serverTurn = turnsMap.get(turn.turnId)
      if (!serverTurn) return turn
      return {
        ...turn,
        settled: serverTurn.settled,
        cards: serverTurn.cards
      }
    })
    state = { ...state, turns: nextTurns }
  }

  if (detail.status === 'running' && detail.active_turn_id) {
    const ensured = ensureTurn(state.turns, detail.active_turn_id)
    if (!ensured.nextTurns[ensured.index].userMessage) {
      ensured.nextTurns[ensured.index] = {
        ...ensured.nextTurns[ensured.index],
        isContinuation: true
      }
    }
    state = { ...state, turns: ensured.nextTurns }
  }

  return {
    ...state,
    status: detail.status,
    activeTurnId: detail.active_turn_id
  }
}

export function applyTurnConflicts(
  turns: ConversationTurnState[],
  turnId: string,
  conflicts: DecisionConflict[]
): ConversationTurnState[] {
  const byCard = new Map(conflicts.map((item) => [item.card_id, item]))
  return turns.map((turn) => {
    if (turn.turnId !== turnId) return turn
    return {
      ...turn,
      cards: turn.cards.map((card) => {
        const conflict = byCard.get(card.card_id)
        if (!conflict) return card
        return {
          ...card,
          status: conflict.reason === 'stale' ? 'stale' : card.status,
          error_detail: conflict.message,
          reference_plan_names:
            conflict.reference_plan_names.length > 0
              ? conflict.reference_plan_names
              : card.reference_plan_names
        }
      })
    }
  })
}

export function applySettledTurn(
  state: ConversationViewState,
  turnId: string,
  cards: ConfirmationCardPayload[],
  autoContinued: boolean,
  nextTurnId: string | null
): ConversationViewState {
  let nextTurns = state.turns.map((turn) =>
    turn.turnId === turnId ? { ...turn, settled: true, cards } : turn
  )
  if (autoContinued && nextTurnId) {
    const ensured = ensureTurn(nextTurns, nextTurnId)
    nextTurns = ensured.nextTurns
    nextTurns[ensured.index] = {
      ...nextTurns[ensured.index],
      isContinuation: true
    }
  }
  return {
    ...state,
    turns: nextTurns,
    status: autoContinued ? 'running' : 'idle',
    activeTurnId: autoContinued ? nextTurnId : null
  }
}

export function applyRetryStarted(
  state: ConversationViewState,
  nextTurnId: string
): ConversationViewState {
  const ensured = ensureTurn(state.turns, nextTurnId)
  const nextTurns = ensured.nextTurns
  nextTurns[ensured.index] = {
    ...nextTurns[ensured.index],
    isContinuation: true
  }
  return {
    ...state,
    turns: nextTurns,
    status: 'running',
    activeTurnId: nextTurnId
  }
}

/**
 * 合并用户 `@` 显式引用（历史消息 + 当前草稿）与对话提案 `path_names` 中已识别的经历对象，
 * 去重后用于对话顶部上下文标签展示。
 */
export function deriveConversationContextTags(
  turns: ConversationTurnState[],
  draftRefs: ContextRefItem[],
  experienceTree: ExperienceContextGroupNode[] = []
): ConversationContextTag[] {
  const workGroupNameMap = new Map<number, string>()
  const highlightPathMap = new Map<number, { groupName: string; workTitle: string }>()
  for (const group of experienceTree) {
    for (const work of group.workContents) {
      workGroupNameMap.set(work.id, group.name)
      for (const highlight of work.highlights) {
        highlightPathMap.set(highlight.id, { groupName: group.name, workTitle: work.title })
      }
    }
  }

  const tags: ConversationContextTag[] = []
  const byLabel = new Map<string, number>()

  const upsertTag = (
    level: 'experience_group' | 'work_content' | 'resume_highlight',
    label: string,
    shortItemName?: string
  ) => {
    const trimmed = label.trim()
    if (!trimmed) return

    const existingIdx = byLabel.get(trimmed)
    if (existingIdx !== undefined) return

    // 若之前仅有孤立工作内容名或亮点名（因当时未加载经历树），出现完整路径时就地升级，避免重复展示
    if ((level === 'work_content' || level === 'resume_highlight') && shortItemName) {
      const bareIdx = byLabel.get(shortItemName)
      if (bareIdx !== undefined && tags[bareIdx].level === level) {
        byLabel.delete(shortItemName)
        tags[bareIdx] = {
          key: `${level}:${trimmed}`,
          label: trimmed,
          level
        }
        byLabel.set(trimmed, bareIdx)
        return
      }
    }

    const idx = tags.length
    tags.push({
      key: `${level}:${trimmed}`,
      label: trimmed,
      level
    })
    byLabel.set(trimmed, idx)
  }

  const addRef = (ref: ContextRefItem) => {
    const rawName = (ref.name ?? '').trim()
    if (!rawName) return
    if (ref.level === 'work_content') {
      const groupName = workGroupNameMap.get(ref.id)
      const fullLabel = groupName ? `${groupName} › ${rawName}` : rawName
      upsertTag('work_content', fullLabel, rawName)
      return
    }
    if (ref.level === 'resume_highlight') {
      const path = highlightPathMap.get(ref.id)
      const fullLabel = path ? `${path.groupName} › ${path.workTitle} › ${rawName}` : rawName
      upsertTag('resume_highlight', fullLabel, rawName)
      return
    }
    upsertTag('experience_group', rawName)
  }

  for (const turn of turns) {
    for (const ref of turn.userMessage?.contextRefs ?? []) {
      addRef(ref)
    }
    for (const card of turn.cards) {
      const names = card.path_names.map((n) => n.trim()).filter(Boolean)
      if (names.length === 0) continue
      if (card.target_level === 'experience_group') {
        upsertTag('experience_group', names[0])
      } else if (names.length >= 2) {
        upsertTag('work_content', `${names[0]} › ${names[1]}`, names[1])
      } else {
        upsertTag('experience_group', names[0])
      }
    }
  }

  for (const ref of draftRefs) {
    addRef(ref)
  }

  return tags
}

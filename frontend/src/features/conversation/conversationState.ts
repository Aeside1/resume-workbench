import type {
  ConfirmationCardPayload,
  ContextRefItem,
  ConversationDetailView,
  ConversationEventType,
  ConversationStatus,
  DecisionConflict
} from '../../api'

export type ToolStepItem = {
  toolCallId: string
  toolName: string
  label: string
  completed: boolean
}

export type ConversationTurnState = {
  turnId: string
  userMessage?: {
    content: string
    contextRefs: ContextRefItem[]
  }
  steps: ToolStepItem[]
  assistantText: string
  cards: ConfirmationCardPayload[]
  settled: boolean
  error?: {
    code?: string
    message: string
  } | null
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
        level: item.level === 'experience_group' ? 'experience_group' : 'work_content',
        id: Number(item.id ?? 0),
        name: typeof item.name === 'string' ? item.name : null
      }))
    nextTurns[index] = {
      ...current,
      userMessage: {
        content: String(payload.content ?? ''),
        contextRefs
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
    return {
      ...state,
      lastSeq: nextLastSeq,
      seenSeqs: nextSeenSeqs,
      turns: nextTurns,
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
    nextTurns[index] = {
      ...current,
      error: {
        code: typeof payload.code === 'string' ? payload.code : undefined,
        message: typeof payload.message === 'string' ? payload.message : '本轮对话执行异常，请稍后重试'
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
  const nextTurns = state.turns.map((turn) =>
    turn.turnId === turnId ? { ...turn, settled: true, cards } : turn
  )
  return {
    ...state,
    turns: nextTurns,
    status: autoContinued ? 'running' : 'idle',
    activeTurnId: autoContinued ? nextTurnId : null
  }
}

import { ApiError, isReferenceBlocked, type DecisionConflict } from './apiErrors'
import { createGuestBackend } from './guest/backend'
import { isGuestToken, type SessionUser } from './session'

export { ApiError, isReferenceBlocked, type DecisionConflict }

export type AuthResponse = { token: string; user: SessionUser }
export type ExperienceGroup = { id: number; user_id?: number; name: string; type: 'internship' | 'project'; organization: string | null; start_date: string | null; end_date: string | null; description: string | null; archived: boolean; created_at: string; updated_at: string }
export type WorkContent = { id: number; experience_group_id: number; title: string; detailed_record: string | null; technical_materials: string | null; result_data: string | null; supplementary_notes: string | null; position: number; archived: boolean; created_at: string; updated_at: string }

/**
 * 简历亮点（术语见 CONTEXT.md）：具体工作内容下的一种可直接放进简历的写法。
 * 代码标识符沿用 ResumeDescription，界面与文档统一叫「简历亮点」。
 */
export type ResumeHighlight = { id: number; work_content_id: number; label: string; content: string; position: number; archived: boolean; created_at: string; updated_at: string }

/** 简历方案（术语见 CONTEXT.md）：面向一次求职准备的一套可编辑简历组合 */
export type ResumePlan = { id: number; user_id: number; name: string; purpose: string | null; archived: boolean; created_at: string; updated_at: string }

/** 简历条目引用的解析状态：ok / 没选亮点 / 来源已不存在 */
export type PlanItemStatus = 'ok' | 'missing_highlight' | 'missing_source'

export type PlanItem = { id: number; plan_experience_group_id: number; work_content_id: number | null; resume_description_id: number | null; position: number; work_content_title: string | null; highlight_label: string | null; highlight_content: string | null; status: PlanItemStatus }

/** 经历块：简历大纲里引用的一段经历分组，块内承载若干简历条目 */
export type PlanBlock = { id: number; plan_id: number; experience_group_id: number; position: number; show_work_content_titles: boolean; name: string; type: 'internship' | 'project'; organization: string | null; start_date: string | null; end_date: string | null; items: PlanItem[] }

export type ResumePlanDetail = ResumePlan & { experience_groups: PlanBlock[] }

export type PlanDocument = { markdown: string; outline: { name: string; purpose: string | null; sections: Array<{ section: 'internship' | 'project'; title: string; blocks: PlanBlock[] }> } }

export type PlanCandidates = { experience_groups: Array<{ id: number; name: string; type: 'internship' | 'project'; organization: string | null; start_date: string | null; end_date: string | null; already_added: boolean; work_contents: Array<{ id: number; title: string; already_added: boolean; highlights: Array<{ id: number; label: string; content: string; position: number; already_added: boolean }> }> }> }

/** 方案留档：source=revision（结构性自动留档）/ export（导出快照，切片 05） */
export type PlanArchive = { id: number; plan_id: number; source: 'revision' | 'export'; summary: string | null; created_at: string }

export type ExperienceGroupPayload = Omit<ExperienceGroup, 'id' | 'user_id' | 'archived' | 'created_at' | 'updated_at'>
export type ExperienceGroupPatch = Partial<Pick<ExperienceGroup, 'name' | 'type' | 'organization' | 'start_date' | 'end_date' | 'description'>>
export type WorkContentPayload = Omit<WorkContent, 'id' | 'experience_group_id' | 'position' | 'archived' | 'created_at' | 'updated_at'>
export type WorkContentPatch = Partial<Pick<WorkContent, 'title' | 'detailed_record' | 'technical_materials' | 'result_data' | 'supplementary_notes'>>
export type ResumeHighlightPayload = { label?: string; content?: string }
export type ResumeHighlightPatch = Partial<Pick<ResumeHighlight, 'label' | 'content'>>
export type ResumePlanPayload = { name: string; purpose?: string | null }
export type ResumePlanPatch = Partial<Pick<ResumePlan, 'name' | 'purpose'>>

/* ---------------- 2.0 对话与只读确认卡片契约 ---------------- */

export type ProposalOperation = 'create' | 'update' | 'archive' | 'delete'
export type ProposalTargetLevel = 'experience_group' | 'work_content' | 'resume_highlight'
export type ProposalStatus = 'pending' | 'applied' | 'feedback' | 'rejected' | 'stale'
export type DecisionChoice = 'confirm' | 'feedback' | 'reject'
export type ConversationStatus = 'idle' | 'running' | 'awaiting_decision' | 'error'
export type ConversationEventType =
  | 'user_message'
  | 'text_delta'
  | 'step'
  | 'proposal'
  | 'turn_decisions'
  | 'turn_end'
  | 'error'

export type ModelConfigInput = {
  provider?: string | null
  model?: string | null
  api_key?: string | null
  base_url?: string | null
  context_window?: number | null
}

export type ContextRefItem = {
  level: 'experience_group' | 'work_content' | 'resume_highlight'
  id: number
  name?: string | null
}

export type TextAttachmentInput = {
  filename: string
  content: string
  size_bytes?: number
}

export type TextAttachmentView = {
  filename: string
  size_bytes: number
  char_count: number
  content: string
}

export type ConfirmationCardPayload = {
  card_id: string
  turn_id: string
  operation: ProposalOperation
  target_level: ProposalTargetLevel
  group_type?: 'internship' | 'project' | null
  target_id: number | null
  parent_id: number | null
  path_names: string[]
  target_version: string | null
  before_snapshot: Record<string, unknown> | null
  proposed_payload: Record<string, unknown>
  reference_plan_names: string[]
  has_next_layer: boolean
  status: ProposalStatus
  decision: DecisionChoice | null
  feedback: string | null
  error_detail: string | null
  applied_entity_id: number | null
}

export type ConversationEventView = {
  id: number
  seq: number
  turn_id: string | null
  event_type: ConversationEventType
  payload: Record<string, unknown>
  created_at: string
}

export type ConversationTurnCardsView = {
  turn_id: string
  settled: boolean
  cards: ConfirmationCardPayload[]
}

export type ConversationSummaryView = {
  id: number
  title: string
  title_locked: boolean
  status: ConversationStatus
  active_turn_id: string | null
  has_pending_cards: boolean
  total_requests: number
  total_tool_calls: number
  total_input_tokens: number
  total_output_tokens: number
  created_at: string
  updated_at: string
}

export type ConversationDetailView = ConversationSummaryView & {
  events: ConversationEventView[]
  turns: ConversationTurnCardsView[]
}

export type SendMessagePayload = {
  content: string
  context_refs?: ContextRefItem[]
  attachments?: TextAttachmentInput[]
  model_config?: ModelConfigInput | null
}

export type SendMessageResponse = {
  conversation_id: number
  turn_id: string
  user_message_seq: number
  status: ConversationStatus
}

export type CardDecisionItem = {
  card_id: string
  decision: DecisionChoice
  feedback?: string | null
}

export type TurnDecisionsPayload = {
  decisions: CardDecisionItem[]
  model_config?: ModelConfigInput | null
}

export type TurnDecisionsResponse = {
  conversation_id: number
  turn_id: string
  status: ConversationStatus
  cards: ConfirmationCardPayload[]
  auto_continued: boolean
  next_turn_id: string | null
}

export type RetryTurnPayload = {
  model_config?: ModelConfigInput
}

export type RetryTurnResponse = {
  conversation_id: number
  turn_id: string
  status: ConversationStatus
}

export type ConversationStreamFrame = {
  seq: number
  event_type: ConversationEventType
  data: Record<string, unknown>
}

export type StreamConversationOptions = {
  afterSeq?: number
  signal?: AbortSignal
  onEvent: (frame: ConversationStreamFrame) => void
}

export type SystemModelDefaultsView = {
  provider: string
  model: string
  configured: boolean
}

export type FetchCustomModelsPayload = {
  provider?: string
  base_url?: string | null
  api_key: string
}

export type FetchCustomModelsResponse = {
  models: string[]
  resolved_base_url?: string | null
}

export type TestCustomModelConnectionPayload = {
  provider?: string
  base_url?: string | null
  api_key: string
  model: string
}

export type TestCustomModelConnectionResponse = {
  ok: boolean
  latency_ms: number
  reply_preview: string
  resolved_base_url?: string | null
}

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

function formatErrorMessage(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && typeof (detail as { message?: unknown }).message === 'string') {
    return (detail as { message: string }).message
  }
  if (Array.isArray(detail) && detail[0] && typeof detail[0].msg === 'string') {
    return detail[0].msg
  }
  return '请求失败，请稍后重试'
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${API_URL}${path}`, { ...init, headers })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new ApiError(formatErrorMessage(body.detail), response.status, body.detail)
  }
  return response.status === 204 ? (undefined as T) : response.json()
}

function parseSseChunk(rawBlock: string): ConversationStreamFrame | null {
  const lines = rawBlock.split('\n')
  let id: number | null = null
  let eventType = 'message'
  const dataLines: string[] = []

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue
    const sepIndex = line.indexOf(':')
    const field = sepIndex >= 0 ? line.slice(0, sepIndex) : line
    const rawValue = sepIndex >= 0 ? line.slice(sepIndex + 1) : ''
    const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue

    if (field === 'id') {
      const parsed = Number(value.trim())
      if (!Number.isNaN(parsed)) id = parsed
    } else if (field === 'event') {
      eventType = value.trim()
    } else if (field === 'data') {
      dataLines.push(value)
    }
  }

  if (dataLines.length === 0) return null
  try {
    const parsedData = JSON.parse(dataLines.join('\n')) as Record<string, unknown>
    const seq = typeof parsedData.seq === 'number' ? parsedData.seq : id ?? 0
    return {
      seq,
      event_type: eventType as ConversationEventType,
      data: parsedData
    }
  } catch {
    return null
  }
}

async function consumeConversationStream(
  token: string,
  conversationId: number,
  options: StreamConversationOptions
): Promise<void> {
  const afterSeq = options.afterSeq ?? 0
  const headers = new Headers({
    Accept: 'text/event-stream',
    Authorization: `Bearer ${token}`
  })
  if (afterSeq > 0) {
    headers.set('Last-Event-ID', String(afterSeq))
  }
  const query = afterSeq > 0 ? `?after_seq=${afterSeq}` : ''
  const response = await fetch(`${API_URL}/api/conversations/${conversationId}/events${query}`, {
    method: 'GET',
    headers,
    signal: options.signal
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new ApiError(formatErrorMessage(body.detail), response.status, body.detail)
  }
  if (!response.body) return

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')

      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const frame = parseSseChunk(block)
        if (frame) options.onEvent(frame)
        boundary = buffer.indexOf('\n\n')
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, '\n')
    const tail = buffer.trim()
    if (tail) {
      const frame = parseSseChunk(tail)
      if (frame) options.onEvent(frame)
    }
  } finally {
    reader.releaseLock()
  }
}

/** 数据源：已登录走服务端，游客态走只读示例内容 */
export type Backend = {
  me(): Promise<SessionUser>
  experienceGroups(includeArchived: boolean): Promise<ExperienceGroup[]>
  createExperienceGroup(payload: ExperienceGroupPayload): Promise<ExperienceGroup>
  updateExperienceGroup(id: number, payload: ExperienceGroupPatch): Promise<ExperienceGroup>
  archiveExperienceGroup(id: number): Promise<ExperienceGroup>
  restoreExperienceGroup(id: number): Promise<ExperienceGroup>
  deleteExperienceGroup(id: number): Promise<void>
  workContents(groupId: number, includeArchived: boolean): Promise<WorkContent[]>
  createWorkContent(groupId: number, payload: WorkContentPayload): Promise<WorkContent>
  updateWorkContent(id: number, payload: WorkContentPatch): Promise<WorkContent>
  reorderWorkContents(groupId: number, ids: number[]): Promise<WorkContent[]>
  archiveWorkContent(id: number): Promise<WorkContent>
  restoreWorkContent(id: number): Promise<WorkContent>
  deleteWorkContent(id: number): Promise<void>
  resumeHighlights(contentId: number, includeArchived: boolean): Promise<ResumeHighlight[]>
  createResumeHighlight(contentId: number, payload: ResumeHighlightPayload): Promise<ResumeHighlight>
  updateResumeHighlight(id: number, payload: ResumeHighlightPatch): Promise<ResumeHighlight>
  copyResumeHighlight(id: number): Promise<ResumeHighlight>
  archiveResumeHighlight(id: number): Promise<ResumeHighlight>
  restoreResumeHighlight(id: number): Promise<ResumeHighlight>
  deleteResumeHighlight(id: number): Promise<void>
  resumePlans(includeArchived: boolean): Promise<ResumePlan[]>
  createResumePlan(payload: ResumePlanPayload): Promise<ResumePlan>
  resumePlan(id: number): Promise<ResumePlanDetail>
  updateResumePlan(id: number, payload: ResumePlanPatch): Promise<ResumePlan>
  archiveResumePlan(id: number): Promise<ResumePlan>
  restoreResumePlan(id: number): Promise<ResumePlan>
  deleteResumePlan(id: number): Promise<void>
  addPlanBlock(planId: number, experienceGroupId: number): Promise<PlanBlock>
  updatePlanBlock(planId: number, blockId: number, payload: { show_work_content_titles: boolean }): Promise<PlanBlock>
  removePlanBlock(planId: number, blockId: number): Promise<void>
  reorderPlanBlocks(planId: number, blockIds: number[]): Promise<PlanBlock[]>
  addPlanItem(planId: number, payload: { block_id: number; work_content_id: number; resume_description_id?: number }): Promise<PlanItem>
  updatePlanItem(planId: number, itemId: number, payload: { resume_description_id: number }): Promise<PlanItem>
  removePlanItem(planId: number, itemId: number): Promise<void>
  reorderPlanItems(planId: number, blockId: number, itemIds: number[]): Promise<PlanItem[]>
  planCandidates(planId: number): Promise<PlanCandidates>
  planDocument(planId: number): Promise<PlanDocument>
  planArchives(planId: number): Promise<PlanArchive[]>
  restorePlanArchive(planId: number, archiveId: number): Promise<ResumePlanDetail>
  forkResumePlan(id: number): Promise<ResumePlanDetail>
  conversations(query?: string): Promise<ConversationSummaryView[]>
  createConversation(title?: string): Promise<ConversationDetailView>
  conversation(id: number): Promise<ConversationDetailView>
  renameConversation(id: number, title: string): Promise<ConversationSummaryView>
  deleteConversation(id: number): Promise<void>
  sendConversationMessage(id: number, payload: SendMessagePayload): Promise<SendMessageResponse>
  streamConversationEvents(id: number, options: StreamConversationOptions): Promise<void>
  submitTurnDecisions(id: number, turnId: string, payload: TurnDecisionsPayload): Promise<TurnDecisionsResponse>
  retryConversationTurn(id: number, payload?: RetryTurnPayload): Promise<RetryTurnResponse>
  systemModelDefaults(): Promise<SystemModelDefaultsView>
  fetchCustomModels(payload: FetchCustomModelsPayload): Promise<FetchCustomModelsResponse>
  testCustomModelConnection(
    payload: TestCustomModelConnectionPayload
  ): Promise<TestCustomModelConnectionResponse>
}

function httpBackend(token: string): Backend {
  return {
    me: () => request<SessionUser>('/api/auth/me', {}, token),
    experienceGroups: (includeArchived) => request<ExperienceGroup[]>(`/api/experience-groups?include_archived=${includeArchived}`, {}, token),
    createExperienceGroup: (payload) => request<ExperienceGroup>('/api/experience-groups', { method: 'POST', body: JSON.stringify(payload) }, token),
    updateExperienceGroup: (id, payload) => request<ExperienceGroup>(`/api/experience-groups/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
    archiveExperienceGroup: (id) => request<ExperienceGroup>(`/api/experience-groups/${id}/archive`, { method: 'POST' }, token),
    restoreExperienceGroup: (id) => request<ExperienceGroup>(`/api/experience-groups/${id}/restore`, { method: 'POST' }, token),
    deleteExperienceGroup: (id) => request<void>(`/api/experience-groups/${id}`, { method: 'DELETE' }, token),
    workContents: (groupId, includeArchived) => request<WorkContent[]>(`/api/experience-groups/${groupId}/work-contents?include_archived=${includeArchived}`, {}, token),
    createWorkContent: (groupId, payload) => request<WorkContent>(`/api/experience-groups/${groupId}/work-contents`, { method: 'POST', body: JSON.stringify(payload) }, token),
    updateWorkContent: (id, payload) => request<WorkContent>(`/api/work-contents/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
    reorderWorkContents: (groupId, ids) => request<WorkContent[]>(`/api/experience-groups/${groupId}/work-contents/reorder`, { method: 'POST', body: JSON.stringify({ work_content_ids: ids }) }, token),
    archiveWorkContent: (id) => request<WorkContent>(`/api/work-contents/${id}/archive`, { method: 'POST' }, token),
    restoreWorkContent: (id) => request<WorkContent>(`/api/work-contents/${id}/restore`, { method: 'POST' }, token),
    deleteWorkContent: (id) => request<void>(`/api/work-contents/${id}`, { method: 'DELETE' }, token),
    resumeHighlights: (contentId, includeArchived) => request<ResumeHighlight[]>(`/api/work-contents/${contentId}/resume-descriptions?include_archived=${includeArchived}`, {}, token),
    createResumeHighlight: (contentId, payload) => request<ResumeHighlight>(`/api/work-contents/${contentId}/resume-descriptions`, { method: 'POST', body: JSON.stringify(payload) }, token),
    updateResumeHighlight: (id, payload) => request<ResumeHighlight>(`/api/resume-descriptions/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
    copyResumeHighlight: (id) => request<ResumeHighlight>(`/api/resume-descriptions/${id}/copy`, { method: 'POST' }, token),
    archiveResumeHighlight: (id) => request<ResumeHighlight>(`/api/resume-descriptions/${id}/archive`, { method: 'POST' }, token),
    restoreResumeHighlight: (id) => request<ResumeHighlight>(`/api/resume-descriptions/${id}/restore`, { method: 'POST' }, token),
    deleteResumeHighlight: (id) => request<void>(`/api/resume-descriptions/${id}`, { method: 'DELETE' }, token),
    resumePlans: (includeArchived) => request<ResumePlan[]>(`/api/resume-plans?include_archived=${includeArchived}`, {}, token),
    createResumePlan: (payload) => request<ResumePlan>('/api/resume-plans', { method: 'POST', body: JSON.stringify(payload) }, token),
    resumePlan: (id) => request<ResumePlanDetail>(`/api/resume-plans/${id}`, {}, token),
    updateResumePlan: (id, payload) => request<ResumePlan>(`/api/resume-plans/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
    archiveResumePlan: (id) => request<ResumePlan>(`/api/resume-plans/${id}/archive`, { method: 'POST' }, token),
    restoreResumePlan: (id) => request<ResumePlan>(`/api/resume-plans/${id}/restore`, { method: 'POST' }, token),
    deleteResumePlan: (id) => request<void>(`/api/resume-plans/${id}`, { method: 'DELETE' }, token),
    addPlanBlock: (planId, experienceGroupId) => request<PlanBlock>(`/api/resume-plans/${planId}/experience-groups`, { method: 'POST', body: JSON.stringify({ experience_group_id: experienceGroupId }) }, token),
    updatePlanBlock: (planId, blockId, payload) => request<PlanBlock>(`/api/resume-plans/${planId}/experience-groups/${blockId}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
    removePlanBlock: (planId, blockId) => request<void>(`/api/resume-plans/${planId}/experience-groups/${blockId}`, { method: 'DELETE' }, token),
    reorderPlanBlocks: (planId, blockIds) => request<PlanBlock[]>(`/api/resume-plans/${planId}/experience-groups/reorder`, { method: 'POST', body: JSON.stringify({ block_ids: blockIds }) }, token),
    addPlanItem: (planId, payload) => request<PlanItem>(`/api/resume-plans/${planId}/items`, { method: 'POST', body: JSON.stringify(payload) }, token),
    updatePlanItem: (planId, itemId, payload) => request<PlanItem>(`/api/resume-plans/${planId}/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
    removePlanItem: (planId, itemId) => request<void>(`/api/resume-plans/${planId}/items/${itemId}`, { method: 'DELETE' }, token),
    reorderPlanItems: (planId, blockId, itemIds) => request<PlanItem[]>(`/api/resume-plans/${planId}/experience-groups/${blockId}/items/reorder`, { method: 'POST', body: JSON.stringify({ item_ids: itemIds }) }, token),
    planCandidates: (planId) => request<PlanCandidates>(`/api/resume-plans/${planId}/candidates`, {}, token),
    planDocument: (planId) => request<PlanDocument>(`/api/resume-plans/${planId}/document`, {}, token),
    planArchives: (planId) => request<PlanArchive[]>(`/api/resume-plans/${planId}/archives`, {}, token),
    restorePlanArchive: (planId, archiveId) => request<ResumePlanDetail>(`/api/resume-plans/${planId}/archives/${archiveId}/restore`, { method: 'POST' }, token),
    forkResumePlan: (id) => request<ResumePlanDetail>(`/api/resume-plans/${id}/fork`, { method: 'POST' }, token),
    conversations: (query) => {
      const qs = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''
      return request<ConversationSummaryView[]>(`/api/conversations${qs}`, {}, token)
    },
    createConversation: (title) =>
      request<ConversationDetailView>('/api/conversations', { method: 'POST', body: JSON.stringify(title ? { title } : {}) }, token),
    conversation: (id) => request<ConversationDetailView>(`/api/conversations/${id}`, {}, token),
    renameConversation: (id, title) =>
      request<ConversationSummaryView>(`/api/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }, token),
    deleteConversation: (id) => request<void>(`/api/conversations/${id}`, { method: 'DELETE' }, token),
    sendConversationMessage: (id, payload) =>
      request<SendMessageResponse>(`/api/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify(payload) }, token),
    streamConversationEvents: (id, options) => consumeConversationStream(token, id, options),
    submitTurnDecisions: (id, turnId, payload) =>
      request<TurnDecisionsResponse>(
        `/api/conversations/${id}/turns/${encodeURIComponent(turnId)}/decisions`,
        { method: 'POST', body: JSON.stringify(payload) },
        token
      ),
    retryConversationTurn: (id, payload) =>
      request<RetryTurnResponse>(
        `/api/conversations/${id}/retry`,
        { method: 'POST', body: JSON.stringify(payload ?? {}) },
        token
      ),
    systemModelDefaults: () =>
      request<SystemModelDefaultsView>('/api/conversations/model-defaults', {}, token),
    fetchCustomModels: (payload) =>
      request<FetchCustomModelsResponse>(
        '/api/conversations/models',
        { method: 'POST', body: JSON.stringify(payload) },
        token
      ),
    testCustomModelConnection: (payload) =>
      request<TestCustomModelConnectionResponse>(
        '/api/conversations/models/test',
        { method: 'POST', body: JSON.stringify(payload) },
        token
      )
  }
}

const guestBackend = createGuestBackend()

function backendFor(token: string): Backend {
  return isGuestToken(token) ? guestBackend : httpBackend(token)
}

/** 门面：按 token 分派到对应数据源，组件只拿 `session.token` 调用 */
export const api = {
  register: (email: string, password: string) => request<AuthResponse>('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password }) }),
  login: (email: string, password: string) => request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: (token: string) =>
    isGuestToken(token)
      ? Promise.resolve(undefined as void)
      : request<void>('/api/auth/logout', { method: 'POST' }, token),
  me: (token: string) => backendFor(token).me(),
  experienceGroups: (token: string, includeArchived = false) => backendFor(token).experienceGroups(includeArchived),
  createExperienceGroup: (token: string, payload: ExperienceGroupPayload) => backendFor(token).createExperienceGroup(payload),
  updateExperienceGroup: (token: string, id: number, payload: ExperienceGroupPatch) => backendFor(token).updateExperienceGroup(id, payload),
  archiveExperienceGroup: (token: string, id: number) => backendFor(token).archiveExperienceGroup(id),
  restoreExperienceGroup: (token: string, id: number) => backendFor(token).restoreExperienceGroup(id),
  deleteExperienceGroup: (token: string, id: number) => backendFor(token).deleteExperienceGroup(id),
  workContents: (token: string, groupId: number, includeArchived = false) => backendFor(token).workContents(groupId, includeArchived),
  createWorkContent: (token: string, groupId: number, payload: WorkContentPayload) => backendFor(token).createWorkContent(groupId, payload),
  updateWorkContent: (token: string, id: number, payload: WorkContentPatch) => backendFor(token).updateWorkContent(id, payload),
  reorderWorkContents: (token: string, groupId: number, ids: number[]) => backendFor(token).reorderWorkContents(groupId, ids),
  archiveWorkContent: (token: string, id: number) => backendFor(token).archiveWorkContent(id),
  restoreWorkContent: (token: string, id: number) => backendFor(token).restoreWorkContent(id),
  deleteWorkContent: (token: string, id: number) => backendFor(token).deleteWorkContent(id),
  resumeHighlights: (token: string, contentId: number, includeArchived = false) => backendFor(token).resumeHighlights(contentId, includeArchived),
  createResumeHighlight: (token: string, contentId: number, payload: ResumeHighlightPayload = {}) => backendFor(token).createResumeHighlight(contentId, payload),
  updateResumeHighlight: (token: string, id: number, payload: ResumeHighlightPatch) => backendFor(token).updateResumeHighlight(id, payload),
  copyResumeHighlight: (token: string, id: number) => backendFor(token).copyResumeHighlight(id),
  archiveResumeHighlight: (token: string, id: number) => backendFor(token).archiveResumeHighlight(id),
  restoreResumeHighlight: (token: string, id: number) => backendFor(token).restoreResumeHighlight(id),
  deleteResumeHighlight: (token: string, id: number) => backendFor(token).deleteResumeHighlight(id),
  resumePlans: (token: string, includeArchived = false) => backendFor(token).resumePlans(includeArchived),
  createResumePlan: (token: string, payload: ResumePlanPayload) => backendFor(token).createResumePlan(payload),
  resumePlan: (token: string, id: number) => backendFor(token).resumePlan(id),
  updateResumePlan: (token: string, id: number, payload: ResumePlanPatch) => backendFor(token).updateResumePlan(id, payload),
  archiveResumePlan: (token: string, id: number) => backendFor(token).archiveResumePlan(id),
  restoreResumePlan: (token: string, id: number) => backendFor(token).restoreResumePlan(id),
  deleteResumePlan: (token: string, id: number) => backendFor(token).deleteResumePlan(id),
  addPlanBlock: (token: string, planId: number, experienceGroupId: number) => backendFor(token).addPlanBlock(planId, experienceGroupId),
  updatePlanBlock: (token: string, planId: number, blockId: number, payload: { show_work_content_titles: boolean }) => backendFor(token).updatePlanBlock(planId, blockId, payload),
  removePlanBlock: (token: string, planId: number, blockId: number) => backendFor(token).removePlanBlock(planId, blockId),
  reorderPlanBlocks: (token: string, planId: number, blockIds: number[]) => backendFor(token).reorderPlanBlocks(planId, blockIds),
  addPlanItem: (token: string, planId: number, payload: { block_id: number; work_content_id: number; resume_description_id?: number }) => backendFor(token).addPlanItem(planId, payload),
  updatePlanItem: (token: string, planId: number, itemId: number, payload: { resume_description_id: number }) => backendFor(token).updatePlanItem(planId, itemId, payload),
  removePlanItem: (token: string, planId: number, itemId: number) => backendFor(token).removePlanItem(planId, itemId),
  reorderPlanItems: (token: string, planId: number, blockId: number, itemIds: number[]) => backendFor(token).reorderPlanItems(planId, blockId, itemIds),
  planCandidates: (token: string, planId: number) => backendFor(token).planCandidates(planId),
  planDocument: (token: string, planId: number) => backendFor(token).planDocument(planId),
  planArchives: (token: string, planId: number) => backendFor(token).planArchives(planId),
  restorePlanArchive: (token: string, planId: number, archiveId: number) => backendFor(token).restorePlanArchive(planId, archiveId),
  /** Fork（界面称「复制简历方案」）：只复制引用，不复制内容与历史 */
  forkResumePlan: (token: string, id: number) => backendFor(token).forkResumePlan(id),
  conversations: (token: string, query?: string) => backendFor(token).conversations(query),
  createConversation: (token: string, title?: string) => backendFor(token).createConversation(title),
  conversation: (token: string, id: number) => backendFor(token).conversation(id),
  renameConversation: (token: string, id: number, title: string) => backendFor(token).renameConversation(id, title),
  deleteConversation: (token: string, id: number) => backendFor(token).deleteConversation(id),
  sendConversationMessage: (token: string, id: number, payload: SendMessagePayload) => backendFor(token).sendConversationMessage(id, payload),
  streamConversationEvents: (token: string, id: number, options: StreamConversationOptions) => backendFor(token).streamConversationEvents(id, options),
  submitTurnDecisions: (token: string, id: number, turnId: string, payload: TurnDecisionsPayload) => backendFor(token).submitTurnDecisions(id, turnId, payload),
  retryConversationTurn: (token: string, id: number, payload?: RetryTurnPayload) => backendFor(token).retryConversationTurn(id, payload),
  systemModelDefaults: (token: string) => backendFor(token).systemModelDefaults(),
  fetchCustomModels: (token: string, payload: FetchCustomModelsPayload) => backendFor(token).fetchCustomModels(payload),
  testCustomModelConnection: (token: string, payload: TestCustomModelConnectionPayload) =>
    backendFor(token).testCustomModelConnection(payload)
}

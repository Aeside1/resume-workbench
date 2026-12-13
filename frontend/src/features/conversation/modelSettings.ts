import type { ModelConfigInput } from '../../api'

export const MODEL_SETTINGS_STORAGE_KEY = 'resume-personal-model-config'
export const DEFAULT_SYSTEM_PROVIDER = 'deepseek'
export const DEFAULT_SYSTEM_MODEL_NAME = 'deepseek-v4.1-flash'

export const MIN_CONTEXT_WINDOW = 4_096
export const MAX_CONTEXT_WINDOW = 4_000_000
export const COMPACTION_CLEAR_PERCENT = 65
export const COMPACTION_WINDOW_PERCENT = 80

export type PersonalModelMode = 'default' | 'custom'
export type ModelProviderProtocol = 'openai-compatible' | 'anthropic' | 'google'

export type SystemModelDefaultsInfo = {
  provider: string
  model: string
  configured: boolean
}

export type ModelProviderPreset = {
  id: string
  label: string
  provider: ModelProviderProtocol
  baseUrl: string
  placeholderModel: string
  suggestedContextWindow?: number
}

export const MODEL_PROTOCOL_OPTIONS: Array<{
  value: ModelProviderProtocol
  label: string
  defaultBaseUrl: string
  baseUrlPlaceholder: string
}> = [
  {
    value: 'openai-compatible',
    label: 'OpenAI 兼容',
    defaultBaseUrl: '',
    baseUrlPlaceholder: '例如：https://api.openai.com/v1'
  },
  {
    value: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com',
    baseUrlPlaceholder: '留空使用官方地址 https://api.anthropic.com'
  },
  {
    value: 'google',
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    baseUrlPlaceholder: '留空使用官方地址 https://generativelanguage.googleapis.com'
  }
]

export const MODEL_PROVIDER_PRESETS: ModelProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    placeholderModel: 'deepseek-chat',
    suggestedContextWindow: 64_000
  },
  {
    id: 'openai',
    label: 'OpenAI',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    placeholderModel: 'gpt-4.1-mini',
    suggestedContextWindow: 128_000
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    placeholderModel: 'claude-sonnet-4-5',
    suggestedContextWindow: 200_000
  },
  {
    id: 'google',
    label: 'Google Gemini',
    provider: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com',
    placeholderModel: 'gemini-2.5-flash',
    suggestedContextWindow: 1_000_000
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    placeholderModel: 'deepseek-ai/DeepSeek-V3',
    suggestedContextWindow: 64_000
  },
  {
    id: 'dashscope',
    label: '阿里云百炼',
    provider: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    placeholderModel: 'qwen-plus',
    suggestedContextWindow: 128_000
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    placeholderModel: 'openai/gpt-4.1-mini',
    suggestedContextWindow: 128_000
  },
  {
    id: 'ollama',
    label: 'Ollama 本地',
    provider: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    placeholderModel: 'qwen2.5:14b',
    suggestedContextWindow: 32_768
  }
]

export const CONTEXT_WINDOW_QUICK_PRESETS: Array<{ label: string; tokens: number }> = [
  { label: '64K', tokens: 64_000 },
  { label: '128K', tokens: 128_000 },
  { label: '200K', tokens: 200_000 },
  { label: '1M', tokens: 1_000_000 }
]

export type PersonalModelProfile = {
  id: string
  name: string
  provider: ModelProviderProtocol
  baseUrl: string
  apiKey: string
  modelName: string
  contextWindow: number | null
  availableModels: string[]
}

export type PersonalModelConfig = {
  id?: string
  name?: string
  provider?: ModelProviderProtocol
  baseUrl: string
  apiKey: string
  modelName: string
  contextWindow?: number | null
  mode?: PersonalModelMode
  availableModels?: string[]
}

export type StoredPersonalModelState = {
  version: 2
  mode: PersonalModelMode
  activeProfileId: string | null
  profiles: PersonalModelProfile[]
  /** 指向当前 activeProfile 的便捷只读镜像，保证旧调用方零破坏兼容 */
  provider: ModelProviderProtocol
  baseUrl: string
  apiKey: string
  modelName: string
  contextWindow: number | null
  availableModels: string[]
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  'openai-compatible': 'OpenAI 兼容',
  anthropic: 'Anthropic',
  google: 'Google Gemini'
}

/** 将后端 provider 标识格式化为界面可读名称，避免硬编码厂商名 */
export function formatProviderDisplayName(provider: string | null | undefined): string {
  const key = (provider ?? '').trim().toLowerCase()
  if (!key) return PROVIDER_DISPLAY_NAMES[DEFAULT_SYSTEM_PROVIDER]
  return PROVIDER_DISPLAY_NAMES[key] ?? provider!.trim()
}

export function normalizeProtocol(raw: unknown): ModelProviderProtocol {
  if (raw === 'anthropic' || raw === 'google') return raw
  return 'openai-compatible'
}

/** 规范化模型服务 Base URL：去首尾空白与多余尾斜杠，自动剥离误贴的接口路径尾缀 */
export function normalizeBaseUrl(raw: string): string {
  let normalized = raw.trim().replace(/\/+$/, '')
  const lower = normalized.toLowerCase()
  for (const suffix of ['/chat/completions', '/completions', '/messages', '/models']) {
    if (lower.endsWith(suffix)) {
      normalized = normalized.slice(0, -suffix.length).replace(/\/+$/, '')
      break
    }
  }
  return normalized
}

const NON_CHAT_MODEL_PATTERN =
  /(^|[-_/])(embedding|text-embedding|whisper|tts|dall-e|image|moderation|rerank|babbage|davinci|ada|curie|audio|realtime|transcribe|omni-moderation)/i

/** 从拉取的模型列表中挑选更适合作为默认选中的对话模型（避开 embedding/tts/dall-e 等非对话模型） */
export function pickRecommendedModel(models: string[]): string {
  if (models.length === 0) return ''
  const chatCandidate = models.find((id) => !NON_CHAT_MODEL_PATTERN.test(id))
  return chatCandidate ?? models[0]
}

/** 解析用户输入的上下文窗口（支持 128000、128K、1M 等格式） */
export function parseContextWindowInput(raw: string | number | null | undefined): {
  value: number | null
  error: string | null
} {
  if (raw === null || raw === undefined) return { value: null, error: null }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { value: null, error: '上下文窗口需填写有效数字' }
    const rounded = Math.round(raw)
    if (rounded < MIN_CONTEXT_WINDOW || rounded > MAX_CONTEXT_WINDOW) {
      return {
        value: null,
        error: `上下文窗口需在 ${MIN_CONTEXT_WINDOW.toLocaleString()} ~ ${MAX_CONTEXT_WINDOW.toLocaleString()} tokens 之间`
      }
    }
    return { value: rounded, error: null }
  }
  const cleaned = raw.trim().replace(/[,\s_]/g, '')
  if (!cleaned) return { value: null, error: null }
  const match = /^(\d+(?:\.\d+)?)([kKmM])?$/.exec(cleaned)
  if (!match) {
    return { value: null, error: '上下文窗口格式无效，可填写如 128000、128K 或 1M' }
  }
  const num = Number(match[1])
  const unit = (match[2] ?? '').toLowerCase()
  const multiplier = unit === 'm' ? 1_000_000 : unit === 'k' ? 1_000 : 1
  const tokens = Math.round(num * multiplier)
  if (!Number.isFinite(tokens) || tokens < MIN_CONTEXT_WINDOW || tokens > MAX_CONTEXT_WINDOW) {
    return {
      value: null,
      error: `上下文窗口需在 ${MIN_CONTEXT_WINDOW.toLocaleString()} ~ ${MAX_CONTEXT_WINDOW.toLocaleString()} tokens 之间`
    }
  }
  return { value: tokens, error: null }
}

/** 格式化上下文窗口 tokens 为简洁文案（如 128K / 1M / 64,000） */
export function formatContextWindowLabel(tokens: number | null | undefined): string {
  if (!tokens || !Number.isFinite(tokens)) return '自动估算'
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) {
    return `${tokens / 1_000_000}M`
  }
  if (tokens >= 1_000 && tokens % 1_000 === 0) {
    return `${tokens / 1_000}K`
  }
  return tokens.toLocaleString()
}

function normalizeModelList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

export function deriveProfileName(
  name: string | undefined,
  provider: ModelProviderProtocol,
  baseUrl: string
): string {
  const trimmed = (name ?? '').trim()
  if (trimmed) return trimmed
  const normalized = normalizeBaseUrl(baseUrl)
  const matchedPreset = MODEL_PROVIDER_PRESETS.find(
    (p) => p.provider === provider && p.baseUrl === normalized
  )
  if (matchedPreset) return matchedPreset.label
  if (normalized) {
    try {
      const host = new URL(normalized).hostname.replace(/^api\./i, '')
      if (host) return host
    } catch {
      // ignore invalid url
    }
  }
  return formatProviderDisplayName(provider)
}

function createProfileId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `prof_${crypto.randomUUID().slice(0, 8)}`
  }
  return `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

export function validateBaseUrlAndKey(
  baseUrlRaw: string,
  apiKeyRaw: string,
  provider: ModelProviderProtocol = 'openai-compatible'
): string | null {
  const baseUrl = normalizeBaseUrl(baseUrlRaw)
  const apiKey = apiKeyRaw.trim()

  if (!baseUrl) {
    if (provider === 'openai-compatible') {
      return '请填写 Base URL'
    }
  } else {
    try {
      const parsed = new URL(baseUrl)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return 'Base URL 必须以 http:// 或 https:// 开头'
      }
    } catch {
      return 'Base URL 格式无效，请填写完整的接口地址'
    }
  }

  if (!apiKey) {
    return '请填写 API Key'
  }
  return null
}

export function validatePersonalModelConfig(
  draft: Pick<PersonalModelConfig, 'baseUrl' | 'apiKey' | 'modelName'> & {
    provider?: ModelProviderProtocol
    contextWindow?: number | string | null
  }
): string | null {
  const protocol = normalizeProtocol(draft.provider)
  const baseErr = validateBaseUrlAndKey(draft.baseUrl, draft.apiKey, protocol)
  if (baseErr) return baseErr

  if (!draft.modelName.trim()) {
    return '请填写或选择 Model Name'
  }
  if (draft.contextWindow !== undefined && draft.contextWindow !== null && draft.contextWindow !== '') {
    const parsed = parseContextWindowInput(draft.contextWindow)
    if (parsed.error) return parsed.error
  }
  return null
}

function sanitizeStoredProfile(raw: unknown, fallbackIndex: number): PersonalModelProfile | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Partial<PersonalModelProfile>
  const provider = normalizeProtocol(obj.provider)
  const baseUrl = typeof obj.baseUrl === 'string' ? normalizeBaseUrl(obj.baseUrl) : ''
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : ''
  const modelName = typeof obj.modelName === 'string' ? obj.modelName.trim() : ''
  if (validateBaseUrlAndKey(baseUrl, apiKey, provider) !== null) return null

  const availableModels = normalizeModelList(obj.availableModels)
  const parsedWindow = parseContextWindowInput(obj.contextWindow ?? null)
  const id =
    typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `profile_${fallbackIndex + 1}`
  const name = deriveProfileName(typeof obj.name === 'string' ? obj.name : undefined, provider, baseUrl)

  return {
    id,
    name,
    provider,
    baseUrl,
    apiKey,
    modelName,
    contextWindow: parsedWindow.error ? null : parsedWindow.value,
    availableModels
  }
}

function buildStoredState(
  mode: PersonalModelMode,
  profiles: PersonalModelProfile[],
  activeProfileId: string | null
): StoredPersonalModelState | null {
  if (profiles.length === 0) return null
  const active =
    profiles.find((p) => p.id === activeProfileId) ?? profiles[0]
  return {
    version: 2,
    mode,
    activeProfileId: active.id,
    profiles,
    provider: active.provider,
    baseUrl: active.baseUrl,
    apiKey: active.apiKey,
    modelName: active.modelName,
    contextWindow: active.contextWindow,
    availableModels: active.availableModels
  }
}

function persistState(state: StoredPersonalModelState | null): StoredPersonalModelState | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    if (!state) {
      window.localStorage.removeItem(MODEL_SETTINGS_STORAGE_KEY)
    } else {
      window.localStorage.setItem(
        MODEL_SETTINGS_STORAGE_KEY,
        JSON.stringify({
          version: 2,
          mode: state.mode,
          activeProfileId: state.activeProfileId,
          profiles: state.profiles
        })
      )
    }
  }
  return state
}

export function loadPersonalModelState(): StoredPersonalModelState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const raw = window.localStorage.getItem(MODEL_SETTINGS_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (!parsed || typeof parsed !== 'object') return null

    // 新格式 v2（多渠道列表）
    if (Array.isArray(parsed.profiles)) {
      const profiles = parsed.profiles
        .map((item, idx) => sanitizeStoredProfile(item, idx))
        .filter((item): item is PersonalModelProfile => item !== null)
      if (profiles.length === 0) return null

      const activeId =
        typeof parsed.activeProfileId === 'string' ? parsed.activeProfileId : profiles[0].id
      const active = profiles.find((p) => p.id === activeId) ?? profiles[0]
      const mode: PersonalModelMode =
        parsed.mode === 'default'
          ? 'default'
          : parsed.mode === 'custom'
            ? 'custom'
            : active.modelName
              ? 'custom'
              : 'default'
      return buildStoredState(mode, profiles, active.id)
    }

    // 兼容旧格式 v1（单对象）
    const legacyProfile = sanitizeStoredProfile(
      {
        id: 'default-profile',
        provider: parsed.provider,
        baseUrl: parsed.baseUrl,
        apiKey: parsed.apiKey,
        modelName: parsed.modelName,
        contextWindow: parsed.contextWindow,
        availableModels: parsed.availableModels
      },
      0
    )
    if (!legacyProfile) return null

    const mode: PersonalModelMode =
      parsed.mode === 'default'
        ? 'default'
        : parsed.mode === 'custom'
          ? 'custom'
          : legacyProfile.modelName
            ? 'custom'
            : 'default'
    return buildStoredState(mode, [legacyProfile], legacyProfile.id)
  } catch {
    return null
  }
}

export function loadPersonalModelConfig(): StoredPersonalModelState | null {
  const state = loadPersonalModelState()
  if (!state) return null
  if (validatePersonalModelConfig(state) !== null) return null
  return state
}

/** 新建或更新一个渠道槽位，默认保存后立即设为当前生效渠道 */
export function upsertPersonalModelProfile(
  draft: {
    id?: string
    name?: string
    provider?: ModelProviderProtocol
    baseUrl: string
    apiKey: string
    modelName: string
    contextWindow?: number | null
    availableModels?: string[]
  },
  options?: { activate?: boolean; mode?: PersonalModelMode }
): StoredPersonalModelState {
  const existing = loadPersonalModelState()
  const profiles = existing ? [...existing.profiles] : []
  const provider = normalizeProtocol(draft.provider)
  const baseUrl = normalizeBaseUrl(draft.baseUrl)
  const apiKey = draft.apiKey.trim()
  const modelName = draft.modelName.trim()
  const parsedWindow = parseContextWindowInput(draft.contextWindow ?? null)
  const contextWindow = parsedWindow.error ? null : parsedWindow.value

  const targetId = draft.id?.trim() || createProfileId()
  const existingIdx = profiles.findIndex((p) => p.id === targetId)
  const existingProfile = existingIdx >= 0 ? profiles[existingIdx] : null

  const availableModels =
    draft.availableModels !== undefined
      ? normalizeModelList(draft.availableModels)
      : existingProfile?.availableModels ?? []

  const nextProfile: PersonalModelProfile = {
    id: targetId,
    name: deriveProfileName(draft.name, provider, baseUrl),
    provider,
    baseUrl,
    apiKey,
    modelName,
    contextWindow,
    availableModels
  }

  if (existingIdx >= 0) {
    profiles[existingIdx] = nextProfile
  } else {
    profiles.push(nextProfile)
  }

  const activate = options?.activate ?? true
  const nextActiveId = activate ? nextProfile.id : existing?.activeProfileId ?? nextProfile.id
  const nextMode: PersonalModelMode =
    options?.mode ?? (activate ? 'custom' : existing?.mode ?? 'default')

  const nextState = buildStoredState(nextMode, profiles, nextActiveId)!
  persistState(nextState)
  return nextState
}

/** 删除指定渠道槽位；若全部删除则清空本地存储 */
export function deletePersonalModelProfile(profileId: string): StoredPersonalModelState | null {
  const existing = loadPersonalModelState()
  if (!existing) return null
  const remaining = existing.profiles.filter((p) => p.id !== profileId)
  if (remaining.length === 0) {
    return persistState(null)
  }
  const deletedActive = existing.activeProfileId === profileId
  const nextActiveId = deletedActive ? remaining[0].id : existing.activeProfileId
  const nextMode: PersonalModelMode = deletedActive ? 'default' : existing.mode
  const nextState = buildStoredState(nextMode, remaining, nextActiveId)
  return persistState(nextState)
}

/** 兼容旧单槽位保存入口：更新当前激活渠道（或创建首个渠道） */
export function savePersonalModelConfig(config: PersonalModelConfig): StoredPersonalModelState {
  const existing = loadPersonalModelState()
  const targetId = config.id ?? existing?.activeProfileId ?? 'default-profile'
  return upsertPersonalModelProfile(
    {
      id: targetId,
      name: config.name,
      provider: config.provider ?? existing?.provider ?? 'openai-compatible',
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      modelName: config.modelName,
      contextWindow: config.contextWindow !== undefined ? config.contextWindow : existing?.contextWindow ?? null,
      availableModels: config.availableModels
    },
    { activate: true, mode: config.mode ?? 'custom' }
  )
}

export function setPersonalModelMode(
  mode: PersonalModelMode,
  profileId?: string
): StoredPersonalModelState | null {
  const state = loadPersonalModelState()
  if (!state) return null
  const targetProfile =
    (profileId ? state.profiles.find((p) => p.id === profileId) : null) ??
    state.profiles.find((p) => p.id === state.activeProfileId) ??
    state.profiles[0]
  if (!targetProfile) return null

  if (mode === 'custom') {
    const resolvedModel = targetProfile.modelName || targetProfile.availableModels[0] || ''
    if (!resolvedModel || validateBaseUrlAndKey(targetProfile.baseUrl, targetProfile.apiKey, targetProfile.provider) !== null) {
      return null
    }
    return upsertPersonalModelProfile(
      { ...targetProfile, modelName: resolvedModel },
      { activate: true, mode: 'custom' }
    )
  }

  const nextState = buildStoredState('default', state.profiles, targetProfile.id)
  return persistState(nextState)
}

/** 切换到指定渠道与指定模型（用于对话框模型选择器跨渠道一键切换） */
export function selectPersonalProfileModel(
  profileId: string,
  modelName?: string
): StoredPersonalModelState | null {
  const state = loadPersonalModelState()
  if (!state) return null
  const profile = state.profiles.find((p) => p.id === profileId)
  if (!profile) return null
  const trimmedModel = (modelName ?? profile.modelName ?? profile.availableModels[0] ?? '').trim()
  if (!trimmedModel) return null
  const mergedModels = profile.availableModels.includes(trimmedModel)
    ? profile.availableModels
    : [trimmedModel, ...profile.availableModels]
  return upsertPersonalModelProfile(
    {
      ...profile,
      modelName: trimmedModel,
      availableModels: mergedModels
    },
    { activate: true, mode: 'custom' }
  )
}

/** 兼容旧单渠道模型切换入口：在当前激活渠道下切换模型名 */
export function selectPersonalModelName(modelName: string): StoredPersonalModelState | null {
  const trimmed = modelName.trim()
  const state = loadPersonalModelState()
  if (!state || !state.activeProfileId || !trimmed) return null
  return selectPersonalProfileModel(state.activeProfileId, trimmed)
}

export function clearPersonalModelConfig(): void {
  persistState(null)
}

export function toRuntimeModelConfigInput(
  config: StoredPersonalModelState | PersonalModelConfig | null
): ModelConfigInput | undefined {
  if (!config) return undefined
  if (config.mode === 'default') return undefined
  if (validatePersonalModelConfig(config) !== null) return undefined
  const provider = normalizeProtocol(config.provider)
  const normalizedBaseUrl = normalizeBaseUrl(config.baseUrl)
  const payload: ModelConfigInput = {
    provider,
    model: config.modelName.trim(),
    api_key: config.apiKey.trim(),
    ...(normalizedBaseUrl ? { base_url: normalizedBaseUrl } : {})
  }
  if (typeof config.contextWindow === 'number' && config.contextWindow >= MIN_CONTEXT_WINDOW) {
    payload.context_window = config.contextWindow
  }
  return payload
}

export function readRuntimeModelConfigPayload(): ModelConfigInput | undefined {
  return toRuntimeModelConfigInput(loadPersonalModelState())
}

import type { ModelConfigInput } from '../../api'

export const MODEL_SETTINGS_STORAGE_KEY = 'resume-personal-model-config'
export const DEFAULT_SYSTEM_MODEL_NAME = 'deepseek-v4.1-flash'

export type PersonalModelMode = 'default' | 'custom'

export type PersonalModelConfig = {
  baseUrl: string
  apiKey: string
  modelName: string
  mode?: PersonalModelMode
  availableModels?: string[]
}

export type StoredPersonalModelState = {
  mode: PersonalModelMode
  baseUrl: string
  apiKey: string
  modelName: string
  availableModels: string[]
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

export function validateBaseUrlAndKey(baseUrlRaw: string, apiKeyRaw: string): string | null {
  const baseUrl = baseUrlRaw.trim()
  const apiKey = apiKeyRaw.trim()

  if (!baseUrl) {
    return '请填写 Base URL'
  }
  try {
    const parsed = new URL(baseUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Base URL 必须以 http:// 或 https:// 开头'
    }
  } catch {
    return 'Base URL 格式无效，请填写完整的接口地址'
  }

  if (!apiKey) {
    return '请填写 API Key'
  }
  return null
}

export function validatePersonalModelConfig(
  draft: Pick<PersonalModelConfig, 'baseUrl' | 'apiKey' | 'modelName'>
): string | null {
  const baseErr = validateBaseUrlAndKey(draft.baseUrl, draft.apiKey)
  if (baseErr) return baseErr

  if (!draft.modelName.trim()) {
    return '请填写或选择 Model Name'
  }
  return null
}

export function loadPersonalModelState(): StoredPersonalModelState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const raw = window.localStorage.getItem(MODEL_SETTINGS_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredPersonalModelState> | null
    if (!parsed || typeof parsed !== 'object') return null

    const baseUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : ''
    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : ''
    const modelName = typeof parsed.modelName === 'string' ? parsed.modelName.trim() : ''
    const availableModels = normalizeModelList(parsed.availableModels)

    if (validateBaseUrlAndKey(baseUrl, apiKey) !== null) return null

    const mode: PersonalModelMode =
      parsed.mode === 'default'
        ? 'default'
        : parsed.mode === 'custom'
          ? 'custom'
          : modelName
            ? 'custom'
            : 'default'

    return {
      mode,
      baseUrl,
      apiKey,
      modelName,
      availableModels
    }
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

export function savePersonalModelConfig(config: PersonalModelConfig): StoredPersonalModelState {
  const existing = loadPersonalModelState()
  const baseUrl = config.baseUrl.trim()
  const apiKey = config.apiKey.trim()
  const modelName = config.modelName.trim()
  const mode: PersonalModelMode = config.mode ?? 'custom'
  const availableModels =
    config.availableModels !== undefined
      ? normalizeModelList(config.availableModels)
      : existing?.availableModels ?? []

  const normalized: StoredPersonalModelState = {
    mode,
    baseUrl,
    apiKey,
    modelName,
    availableModels
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(MODEL_SETTINGS_STORAGE_KEY, JSON.stringify(normalized))
  }
  return normalized
}

export function setPersonalModelMode(mode: PersonalModelMode): StoredPersonalModelState | null {
  const state = loadPersonalModelState()
  if (!state) return null
  if (mode === 'custom') {
    const resolvedModel = state.modelName || state.availableModels[0] || ''
    if (!resolvedModel || validateBaseUrlAndKey(state.baseUrl, state.apiKey) !== null) {
      return null
    }
    return savePersonalModelConfig({
      ...state,
      modelName: resolvedModel,
      mode: 'custom'
    })
  }
  return savePersonalModelConfig({
    ...state,
    mode: 'default'
  })
}

export function selectPersonalModelName(modelName: string): StoredPersonalModelState | null {
  const trimmed = modelName.trim()
  const state = loadPersonalModelState()
  if (!state || !trimmed) return null
  const mergedModels = state.availableModels.includes(trimmed)
    ? state.availableModels
    : [trimmed, ...state.availableModels]
  return savePersonalModelConfig({
    ...state,
    mode: 'custom',
    modelName: trimmed,
    availableModels: mergedModels
  })
}

export function clearPersonalModelConfig(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(MODEL_SETTINGS_STORAGE_KEY)
  }
}

export function toRuntimeModelConfigInput(
  config: StoredPersonalModelState | PersonalModelConfig | null
): ModelConfigInput | undefined {
  if (!config) return undefined
  if (config.mode === 'default') return undefined
  if (validatePersonalModelConfig(config) !== null) return undefined
  return {
    provider: 'openai-compatible',
    base_url: config.baseUrl.trim(),
    api_key: config.apiKey.trim(),
    model: config.modelName.trim()
  }
}

export function readRuntimeModelConfigPayload(): ModelConfigInput | undefined {
  return toRuntimeModelConfigInput(loadPersonalModelState())
}

import type { ModelConfigInput } from '../../api'

export const MODEL_SETTINGS_STORAGE_KEY = 'resume-personal-model-config'

export type PersonalModelConfig = {
  baseUrl: string
  apiKey: string
  modelName: string
}

export function validatePersonalModelConfig(draft: PersonalModelConfig): string | null {
  const baseUrl = draft.baseUrl.trim()
  const apiKey = draft.apiKey.trim()
  const modelName = draft.modelName.trim()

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
  if (!modelName) {
    return '请填写 Model Name'
  }
  return null
}

export function loadPersonalModelConfig(): PersonalModelConfig | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const raw = window.localStorage.getItem(MODEL_SETTINGS_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersonalModelConfig> | null
    if (!parsed || typeof parsed !== 'object') return null

    const config: PersonalModelConfig = {
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      modelName: typeof parsed.modelName === 'string' ? parsed.modelName.trim() : ''
    }
    if (validatePersonalModelConfig(config) !== null) return null
    return config
  } catch {
    return null
  }
}

export function savePersonalModelConfig(config: PersonalModelConfig): PersonalModelConfig {
  const normalized: PersonalModelConfig = {
    baseUrl: config.baseUrl.trim(),
    apiKey: config.apiKey.trim(),
    modelName: config.modelName.trim()
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(MODEL_SETTINGS_STORAGE_KEY, JSON.stringify(normalized))
  }
  return normalized
}

export function clearPersonalModelConfig(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(MODEL_SETTINGS_STORAGE_KEY)
  }
}

export function toRuntimeModelConfigInput(
  config: PersonalModelConfig | null
): ModelConfigInput | undefined {
  if (!config) return undefined
  if (validatePersonalModelConfig(config) !== null) return undefined
  return {
    provider: 'openai-compatible',
    base_url: config.baseUrl.trim(),
    api_key: config.apiKey.trim(),
    model: config.modelName.trim()
  }
}

export function readRuntimeModelConfigPayload(): ModelConfigInput | undefined {
  return toRuntimeModelConfigInput(loadPersonalModelConfig())
}

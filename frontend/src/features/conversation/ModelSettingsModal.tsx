import { useEffect, useMemo, useState } from 'react'
import { Button, Input, Label, Modal } from '@heroui/react'
import { Check, Eye, EyeOff, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react'
import { api } from '../../api'
import {
  formatConversationError,
  sanitizeSensitiveErrorText
} from './conversationState'
import {
  DEFAULT_SYSTEM_MODEL_NAME,
  clearPersonalModelConfig,
  loadPersonalModelState,
  savePersonalModelConfig,
  validateBaseUrlAndKey,
  validatePersonalModelConfig,
  type PersonalModelMode
} from './modelSettings'

export type ModelSettingsModalProps = {
  isOpen: boolean
  token?: string
  defaultModelName?: string
  onClose: () => void
  onSaved?: (usingPersonalModel: boolean) => void
}

function redactKeyFromMessage(message: string, apiKey: string): string {
  const sanitized = sanitizeSensitiveErrorText(message)
  const trimmedKey = apiKey.trim()
  if (trimmedKey.length >= 4 && sanitized.includes(trimmedKey)) {
    return sanitized.split(trimmedKey).join('[已脱敏密钥]')
  }
  return sanitized
}

export function ModelSettingsModal({
  isOpen,
  token = '',
  defaultModelName = DEFAULT_SYSTEM_MODEL_NAME,
  onClose,
  onSaved
}: ModelSettingsModalProps) {
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [mode, setMode] = useState<PersonalModelMode>('default')
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [modelFilter, setModelFilter] = useState('')
  const [showApiKey, setShowApiKey] = useState(false)
  const [isFetchingModels, setIsFetchingModels] = useState(false)
  const [fetchNotice, setFetchNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    const existing = loadPersonalModelState()
    setBaseUrl(existing?.baseUrl ?? '')
    setApiKey(existing?.apiKey ?? '')
    setModelName(existing?.modelName ?? '')
    setMode(existing?.mode ?? 'default')
    setAvailableModels(existing?.availableModels ?? [])
    setModelFilter('')
    setShowApiKey(false)
    setIsFetchingModels(false)
    setFetchNotice('')
    setError('')
  }, [isOpen])

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase()
    if (!q) return availableModels
    return availableModels.filter((item) => item.toLowerCase().includes(q))
  }, [availableModels, modelFilter])

  if (!isOpen) return null

  const hasSavedOrValidCreds = validateBaseUrlAndKey(baseUrl, apiKey) === null

  const handleFetchModels = async () => {
    if (isFetchingModels) return
    const credErr = validateBaseUrlAndKey(baseUrl, apiKey)
    if (credErr) {
      setError(credErr)
      return
    }
    setError('')
    setFetchNotice('')
    setIsFetchingModels(true)
    try {
      const res = await api.fetchCustomModels(token, {
        base_url: baseUrl.trim(),
        api_key: apiKey.trim()
      })
      const uniqueModels = Array.from(
        new Set(
          (Array.isArray(res?.models) ? res.models : [])
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean)
        )
      )
      setAvailableModels(uniqueModels)
      if (uniqueModels.length > 0) {
        if (!modelName.trim()) {
          setModelName(uniqueModels[0])
        }
        setFetchNotice(`已获取 ${uniqueModels.length} 个可用模型，可直接点选或手动输入。`)
      } else {
        setFetchNotice('接口已连通，但未返回可用模型列表，请手动填写 Model Name。')
      }
    } catch (err) {
      const msg = formatConversationError(err, '获取模型列表失败，请检查 Base URL 与 API Key')
      setError(redactKeyFromMessage(msg, apiKey))
    } finally {
      setIsFetchingModels(false)
    }
  }

  const handleSave = () => {
    const draft = { baseUrl, apiKey, modelName }
    const validationError = validatePersonalModelConfig(draft)
    if (validationError) {
      setError(validationError)
      return
    }
    const mergedModels = availableModels.includes(modelName.trim())
      ? availableModels
      : availableModels.length > 0
        ? [modelName.trim(), ...availableModels]
        : [modelName.trim()]

    savePersonalModelConfig({
      ...draft,
      mode: 'custom',
      availableModels: mergedModels
    })
    setMode('custom')
    setError('')
    onSaved?.(true)
    onClose()
  }

  const handleUseDefaultKeepConfig = () => {
    if (hasSavedOrValidCreds) {
      savePersonalModelConfig({
        baseUrl,
        apiKey,
        modelName,
        mode: 'default',
        availableModels
      })
    }
    setMode('default')
    setError('')
    onSaved?.(false)
    onClose()
  }

  const handleRestoreDefault = () => {
    clearPersonalModelConfig()
    setBaseUrl('')
    setApiKey('')
    setModelName('')
    setMode('default')
    setAvailableModels([])
    setModelFilter('')
    setFetchNotice('')
    setError('')
    onSaved?.(false)
    onClose()
  }

  return (
    <Modal.Root isOpen={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Modal.Backdrop>
        <Modal.Container size="md">
          <Modal.Dialog aria-label="个人模型设置">
            <form
              className="model-settings-form"
              onSubmit={(event) => {
                event.preventDefault()
                handleSave()
              }}
            >
              <Modal.Header>
                <Modal.Heading>个人模型设置</Modal.Heading>
                <Modal.CloseTrigger aria-label="关闭设置弹窗" />
              </Modal.Header>

              <Modal.Body>
                <div className="model-settings-status" role="status">
                  <span className="model-settings-status-label">当前生效模型</span>
                  <span className="model-settings-status-value">
                    {mode === 'custom' && modelName.trim()
                      ? `个人模型（OpenAI 兼容：${modelName.trim()}）`
                      : `系统默认模型（DeepSeek · ${defaultModelName}）`}
                  </span>
                </div>

                <div className="model-settings-notice">
                  <ShieldCheck size={16} aria-hidden="true" className="model-settings-notice-icon" />
                  <p className="model-settings-notice-text">
                    配置仅保存在当前浏览器本地（localStorage），服务端不保存、不落日志，更换浏览器或设备需重新配置。
                  </p>
                </div>

                {error && (
                  <p className="model-settings-error" role="alert">
                    {error}
                  </p>
                )}

                {fetchNotice && !error && (
                  <p className="model-settings-hint" role="status">
                    {fetchNotice}
                  </p>
                )}

                <div className="field">
                  <Label htmlFor="model-base-url">Base URL（OpenAI 兼容接口地址）</Label>
                  <Input
                    id="model-base-url"
                    fullWidth
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    placeholder="例如：https://api.openai.com/v1"
                    autoComplete="off"
                  />
                </div>

                <div className="field">
                  <Label htmlFor="model-api-key">API Key</Label>
                  <div className="model-settings-secret-row">
                    <Input
                      id="model-api-key"
                      type={showApiKey ? 'text' : 'password'}
                      fullWidth
                      value={apiKey}
                      onChange={(event) => setApiKey(event.target.value)}
                      placeholder="填写对应接口的 API Key"
                      autoComplete="off"
                    />
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                      onPress={() => setShowApiKey((prev) => !prev)}
                    >
                      {showApiKey ? (
                        <EyeOff size={16} aria-hidden="true" />
                      ) : (
                        <Eye size={16} aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="model-settings-fetch-row">
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={isFetchingModels}
                    onPress={() => void handleFetchModels()}
                  >
                    <RefreshCw
                      size={14}
                      aria-hidden="true"
                      className={isFetchingModels ? 'model-settings-spin' : undefined}
                    />
                    <span>{isFetchingModels ? '正在获取模型列表...' : '获取模型列表'}</span>
                  </Button>
                </div>

                <div className="field">
                  <Label htmlFor="model-name">Model Name</Label>
                  <Input
                    id="model-name"
                    fullWidth
                    value={modelName}
                    onChange={(event) => setModelName(event.target.value)}
                    placeholder="例如：gpt-4o-mini 或 deepseek-chat"
                    autoComplete="off"
                  />
                </div>

                {availableModels.length > 0 && (
                  <div className="model-settings-list-box">
                    <div className="model-settings-list-head">
                      <span className="model-settings-list-title">可用模型列表</span>
                      {availableModels.length > 5 && (
                        <Input
                          aria-label="筛选可用模型"
                          placeholder="输入关键词筛选模型"
                          fullWidth
                          value={modelFilter}
                          onChange={(event) => setModelFilter(event.target.value)}
                        />
                      )}
                    </div>
                    <div className="model-settings-list" role="listbox" aria-label="可用模型列表">
                      {filteredModels.length === 0 ? (
                        <p className="conversation-picker-empty">没有匹配的可用模型</p>
                      ) : (
                        filteredModels.map((id) => {
                          const selected = modelName.trim() === id
                          return (
                            <button
                              key={id}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={`conversation-picker-item ${selected ? 'is-selected' : ''}`}
                              onClick={() => setModelName(id)}
                            >
                              <span className="conversation-picker-item-label">{id}</span>
                              {selected && (
                                <Check size={14} aria-hidden="true" className="conversation-picker-check" />
                              )}
                            </button>
                          )
                        })
                      )}
                    </div>
                  </div>
                )}
              </Modal.Body>

              <Modal.Footer className="model-settings-footer">
                <div className="model-settings-footer-left">
                  {mode === 'custom' && hasSavedOrValidCreds && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={handleUseDefaultKeepConfig}
                    >
                      切回系统默认（保留配置）
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={handleRestoreDefault}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>恢复系统默认模型（DeepSeek）</span>
                  </Button>
                </div>
                <div className="model-settings-footer-actions">
                  <Button size="sm" variant="ghost" onPress={onClose}>
                    取消
                  </Button>
                  <Button size="sm" variant="primary" onPress={handleSave}>
                    保存配置
                  </Button>
                </div>
              </Modal.Footer>
            </form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  )
}

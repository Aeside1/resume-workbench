import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Chip,
  Input,
  InputGroup,
  Label,
  ListBox,
  ListBoxItem,
  Modal,
  SearchField,
  Select,
  Spinner
} from '@heroui/react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  PlugZap,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2
} from 'lucide-react'
import { api } from '../../api'
import { DISCLOSURE_TRANSITION } from '../motion'
import {
  formatConversationError,
  sanitizeSensitiveErrorText
} from './conversationState'
import {
  COMPACTION_CLEAR_PERCENT,
  COMPACTION_WINDOW_PERCENT,
  CONTEXT_WINDOW_QUICK_PRESETS,
  DEFAULT_SYSTEM_MODEL_NAME,
  DEFAULT_SYSTEM_PROVIDER,
  MODEL_PROTOCOL_OPTIONS,
  MODEL_PROVIDER_PRESETS,
  deletePersonalModelProfile,
  deriveProfileName,
  formatContextWindowLabel,
  formatProviderDisplayName,
  loadPersonalModelState,
  normalizeBaseUrl,
  normalizeProtocol,
  parseContextWindowInput,
  pickRecommendedModel,
  setPersonalModelMode,
  upsertPersonalModelProfile,
  validateBaseUrlAndKey,
  validatePersonalModelConfig,
  type ModelProviderPreset,
  type ModelProviderProtocol,
  type PersonalModelProfile,
  type StoredPersonalModelState,
  type SystemModelDefaultsInfo
} from './modelSettings'

export type ModelSettingsModalProps = {
  isOpen: boolean
  token?: string
  defaultModelName?: string
  systemModelDefaults?: SystemModelDefaultsInfo
  onClose: () => void
  onSaved?: (usingPersonalModel: boolean) => void
}

function buildCredSignature(
  provider: ModelProviderProtocol,
  baseUrl: string,
  apiKey: string
): string {
  return `${provider}\n${normalizeBaseUrl(baseUrl)}\n${apiKey.trim()}`
}

function redactKeyFromMessage(message: string, apiKey: string): string {
  const sanitized = sanitizeSensitiveErrorText(message)
  const trimmedKey = apiKey.trim()
  if (trimmedKey.length >= 4 && sanitized.includes(trimmedKey)) {
    return sanitized.split(trimmedKey).join('[已脱敏密钥]')
  }
  return sanitized
}

const PRESET_LABEL_SET = new Set(MODEL_PROVIDER_PRESETS.map((item) => item.label))

export function ModelSettingsModal({
  isOpen,
  token = '',
  defaultModelName = DEFAULT_SYSTEM_MODEL_NAME,
  systemModelDefaults,
  onClose,
  onSaved
}: ModelSettingsModalProps) {
  const resolvedSystemDefaults: SystemModelDefaultsInfo = systemModelDefaults ?? {
    provider: DEFAULT_SYSTEM_PROVIDER,
    model: defaultModelName,
    configured: true
  }
  const systemProviderLabel = formatProviderDisplayName(resolvedSystemDefaults.provider)

  const [savedState, setSavedState] = useState<StoredPersonalModelState | null>(null)
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null)
  const [profileName, setProfileName] = useState('')
  const [provider, setProvider] = useState<ModelProviderProtocol>('openai-compatible')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [contextWindowInput, setContextWindowInput] = useState('')
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [fetchedCredSignature, setFetchedCredSignature] = useState('')
  const [isModelListOpen, setIsModelListOpen] = useState(false)
  const [modelFilter, setModelFilter] = useState('')
  const [showApiKey, setShowApiKey] = useState(false)
  const [isFetchingModels, setIsFetchingModels] = useState(false)
  const [isTestingConnection, setIsTestingConnection] = useState(false)
  const [fetchNotice, setFetchNotice] = useState('')
  const [testNotice, setTestNotice] = useState('')
  const [listInvalidatedHint, setListInvalidatedHint] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [error, setError] = useState('')

  const loadProfileIntoForm = (profile: PersonalModelProfile | null) => {
    setEditingProfileId(profile?.id ?? null)
    setProfileName(profile?.name ?? '')
    setProvider(profile?.provider ?? 'openai-compatible')
    setBaseUrl(profile?.baseUrl ?? '')
    setApiKey(profile?.apiKey ?? '')
    setModelName(profile?.modelName ?? '')
    setContextWindowInput(
      profile?.contextWindow ? formatContextWindowLabel(profile.contextWindow) : ''
    )
    const models = profile?.availableModels ?? []
    setAvailableModels(models)
    setFetchedCredSignature(
      profile && models.length > 0
        ? buildCredSignature(profile.provider, profile.baseUrl, profile.apiKey)
        : ''
    )
    setIsModelListOpen(false)
    setModelFilter('')
    setShowApiKey(false)
    setFetchNotice('')
    setTestNotice('')
    setListInvalidatedHint(false)
    setConfirmingDelete(false)
    setError('')
  }

  useEffect(() => {
    if (!isOpen) return
    const existing = loadPersonalModelState()
    setSavedState(existing)
    const activeProfile =
      existing?.profiles.find((p) => p.id === existing.activeProfileId) ??
      existing?.profiles[0] ??
      null
    loadProfileIntoForm(activeProfile)
    setIsFetchingModels(false)
    setIsTestingConnection(false)
  }, [isOpen])

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase()
    if (!q) return availableModels
    return availableModels.filter((item) => item.toLowerCase().includes(q))
  }, [availableModels, modelFilter])

  const parsedContextWindow = useMemo(
    () => parseContextWindowInput(contextWindowInput),
    [contextWindowInput]
  )

  if (!isOpen) return null

  const activeSavedProfile =
    savedState?.profiles.find((p) => p.id === savedState.activeProfileId) ?? null
  const isUsingPersonalEffective = Boolean(
    savedState && savedState.mode === 'custom' && activeSavedProfile?.modelName
  )
  const isModelNotInFetchedList = Boolean(
    availableModels.length > 0 &&
      modelName.trim() &&
      !availableModels.includes(modelName.trim())
  )
  const protocolMeta =
    MODEL_PROTOCOL_OPTIONS.find((opt) => opt.value === provider) ?? MODEL_PROTOCOL_OPTIONS[0]

  const invalidateStaleModelsIfNeeded = (
    nextProvider: ModelProviderProtocol,
    nextBaseUrl: string,
    nextApiKey: string
  ) => {
    setError('')
    setTestNotice('')
    setConfirmingDelete(false)
    if (!fetchedCredSignature) return
    const nextSig = buildCredSignature(nextProvider, nextBaseUrl, nextApiKey)
    if (nextSig !== fetchedCredSignature) {
      if (availableModels.length > 0) {
        setAvailableModels([])
        setIsModelListOpen(false)
        setModelFilter('')
        setFetchNotice('')
        setListInvalidatedHint(true)
      }
      setFetchedCredSignature('')
    }
  }

  const handleApplyPreset = (preset: ModelProviderPreset) => {
    setProvider(preset.provider)
    setBaseUrl(preset.baseUrl)
    if (!profileName.trim() || PRESET_LABEL_SET.has(profileName.trim())) {
      setProfileName(preset.label)
    }
    if (!contextWindowInput.trim() && preset.suggestedContextWindow) {
      setContextWindowInput(formatContextWindowLabel(preset.suggestedContextWindow))
    }
    invalidateStaleModelsIfNeeded(preset.provider, preset.baseUrl, apiKey)
  }

  const handleProtocolChange = (nextProtocol: ModelProviderProtocol) => {
    const prevMeta = MODEL_PROTOCOL_OPTIONS.find((opt) => opt.value === provider)
    const nextMeta = MODEL_PROTOCOL_OPTIONS.find((opt) => opt.value === nextProtocol)
    let nextUrl = baseUrl
    // 若当前地址为空或是旧协议官方默认地址，则自动切到新协议默认地址
    if (
      nextMeta &&
      (!baseUrl.trim() || (prevMeta?.defaultBaseUrl && normalizeBaseUrl(baseUrl) === prevMeta.defaultBaseUrl))
    ) {
      nextUrl = nextMeta.defaultBaseUrl
      setBaseUrl(nextUrl)
    }
    setProvider(nextProtocol)
    invalidateStaleModelsIfNeeded(nextProtocol, nextUrl, apiKey)
  }

  const handleBaseUrlChange = (nextValue: string) => {
    setBaseUrl(nextValue)
    invalidateStaleModelsIfNeeded(provider, nextValue, apiKey)
  }

  const handleApiKeyChange = (nextValue: string) => {
    setApiKey(nextValue)
    invalidateStaleModelsIfNeeded(provider, baseUrl, nextValue)
  }

  const handleFetchModels = async () => {
    if (isFetchingModels || isTestingConnection) return
    const credErr = validateBaseUrlAndKey(baseUrl, apiKey, provider)
    if (credErr) {
      setError(credErr)
      return
    }
    const normalizedInputUrl = normalizeBaseUrl(baseUrl)
    const trimmedKey = apiKey.trim()
    setError('')
    setFetchNotice('')
    setTestNotice('')
    setListInvalidatedHint(false)
    setConfirmingDelete(false)
    setIsFetchingModels(true)
    try {
      const res = await api.fetchCustomModels(token, {
        provider,
        base_url: normalizedInputUrl || null,
        api_key: trimmedKey
      })
      const uniqueModels = Array.from(
        new Set(
          (Array.isArray(res?.models) ? res.models : [])
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean)
        )
      )
      const resolvedUrl =
        typeof res?.resolved_base_url === 'string' && res.resolved_base_url.trim()
          ? normalizeBaseUrl(res.resolved_base_url)
          : normalizedInputUrl

      if (resolvedUrl && resolvedUrl !== baseUrl.trim()) {
        setBaseUrl(resolvedUrl)
      }

      setAvailableModels(uniqueModels)
      setFetchedCredSignature(buildCredSignature(provider, resolvedUrl, trimmedKey))
      setModelFilter('')

      if (uniqueModels.length > 0) {
        setIsModelListOpen(true)
        if (!modelName.trim()) {
          setModelName(pickRecommendedModel(uniqueModels))
        }
        const adjustSuffix =
          resolvedUrl && normalizedInputUrl && resolvedUrl !== normalizedInputUrl
            ? `，已自动同步接口地址为 ${resolvedUrl}`
            : ''
        setFetchNotice(`已获取 ${uniqueModels.length} 个可用模型${adjustSuffix}，点选模型后会自动收起列表。`)
      } else {
        setIsModelListOpen(false)
        setFetchNotice('接口已连通，但未返回可用模型列表，请手动填写 Model Name。')
      }
    } catch (err) {
      const msg = formatConversationError(err, '获取模型列表失败，请检查 Base URL 与 API Key')
      setError(redactKeyFromMessage(msg, apiKey))
    } finally {
      setIsFetchingModels(false)
    }
  }

  const handleTestConnection = async () => {
    if (isTestingConnection || isFetchingModels) return
    const normalizedUrl = normalizeBaseUrl(baseUrl)
    const trimmedKey = apiKey.trim()
    const trimmedModel = modelName.trim()
    const validationErr = validatePersonalModelConfig({
      provider,
      baseUrl: normalizedUrl,
      apiKey: trimmedKey,
      modelName: trimmedModel
    })
    if (validationErr) {
      setError(validationErr)
      return
    }
    setError('')
    setTestNotice('')
    setConfirmingDelete(false)
    setIsTestingConnection(true)
    try {
      const res = await api.testCustomModelConnection(token, {
        provider,
        base_url: normalizedUrl || null,
        api_key: trimmedKey,
        model: trimmedModel
      })
      if (res.resolved_base_url && res.resolved_base_url !== baseUrl.trim()) {
        setBaseUrl(res.resolved_base_url)
      }
      const replySegment = res.reply_preview ? `，模型回复：${res.reply_preview}` : ''
      setTestNotice(`对话连通性测试通过（耗时 ${res.latency_ms} ms${replySegment}）。`)
    } catch (err) {
      const msg = formatConversationError(err, '连接测试失败，请检查协议、接口地址、API Key 或模型名称')
      setError(redactKeyFromMessage(msg, apiKey))
    } finally {
      setIsTestingConnection(false)
    }
  }

  const handleSave = () => {
    const normalizedUrl = normalizeBaseUrl(baseUrl)
    const trimmedKey = apiKey.trim()
    const trimmedModel = modelName.trim()
    const draft = {
      provider,
      baseUrl: normalizedUrl,
      apiKey: trimmedKey,
      modelName: trimmedModel,
      contextWindow: contextWindowInput
    }
    const validationError = validatePersonalModelConfig(draft)
    if (validationError) {
      setError(validationError)
      return
    }

    const validAvailableModels =
      fetchedCredSignature === buildCredSignature(provider, normalizedUrl, trimmedKey)
        ? availableModels
        : []
    const mergedModels = validAvailableModels.includes(trimmedModel)
      ? validAvailableModels
      : validAvailableModels.length > 0
        ? [trimmedModel, ...validAvailableModels]
        : [trimmedModel]

    const saved = upsertPersonalModelProfile(
      {
        id: editingProfileId ?? undefined,
        name: deriveProfileName(profileName, provider, normalizedUrl),
        provider,
        baseUrl: normalizedUrl,
        apiKey: trimmedKey,
        modelName: trimmedModel,
        contextWindow: parsedContextWindow.value,
        availableModels: mergedModels
      },
      { activate: true, mode: 'custom' }
    )
    setSavedState(saved)
    setError('')
    onSaved?.(true)
    onClose()
  }

  const handleSwitchToDefaultKeepConfig = () => {
    setPersonalModelMode('default')
    setSavedState(loadPersonalModelState())
    setError('')
    setConfirmingDelete(false)
    onSaved?.(false)
    onClose()
  }

  const handleConfirmDeleteProfile = () => {
    if (!editingProfileId) return
    const nextState = deletePersonalModelProfile(editingProfileId)
    setSavedState(nextState)
    setConfirmingDelete(false)
    if (!nextState) {
      loadProfileIntoForm(null)
      onSaved?.(false)
      onClose()
      return
    }
    const nextProfile =
      nextState.profiles.find((p) => p.id === nextState.activeProfileId) ??
      nextState.profiles[0] ??
      null
    loadProfileIntoForm(nextProfile)
    onSaved?.(nextState.mode === 'custom')
  }

  const baseUrlLabel =
    provider === 'openai-compatible'
      ? 'Base URL（OpenAI 兼容接口地址）'
      : `Base URL（可选，留空走 ${formatProviderDisplayName(provider)} 官方地址）`

  const clearThresholdTokens = parsedContextWindow.value
    ? Math.round((parsedContextWindow.value * COMPACTION_CLEAR_PERCENT) / 100)
    : null
  const windowThresholdTokens = parsedContextWindow.value
    ? Math.round((parsedContextWindow.value * COMPACTION_WINDOW_PERCENT) / 100)
    : null

  return (
    <Modal.Root isOpen={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Modal.Backdrop>
        <Modal.Container size="lg" scroll="inside">
          <Modal.Dialog aria-label="个人模型设置">
            <Modal.Header>
              <Modal.Heading>个人模型设置</Modal.Heading>
              <Modal.CloseTrigger aria-label="关闭设置弹窗" />
            </Modal.Header>

            <Modal.Body className="model-settings-body">
              <div className="model-settings-status" role="status">
                <div className="model-settings-status-main">
                  <div className="model-settings-status-top">
                    <span className="model-settings-status-label">当前生效模型</span>
                    <Chip
                      size="sm"
                      variant="soft"
                      color={
                        isUsingPersonalEffective
                          ? 'accent'
                          : resolvedSystemDefaults.configured
                            ? 'default'
                            : 'warning'
                      }
                    >
                      {isUsingPersonalEffective
                        ? activeSavedProfile!.name
                        : resolvedSystemDefaults.configured
                          ? '系统默认'
                          : '服务端未配置密钥'}
                    </Chip>
                  </div>
                  <span className="model-settings-status-value">
                    {isUsingPersonalEffective
                      ? `${formatProviderDisplayName(activeSavedProfile!.provider)} · ${activeSavedProfile!.modelName}${
                          activeSavedProfile!.contextWindow
                            ? `（${formatContextWindowLabel(activeSavedProfile!.contextWindow)}）`
                            : ''
                        }`
                      : `${systemProviderLabel} · ${resolvedSystemDefaults.model}`}
                  </span>
                </div>

                {isUsingPersonalEffective && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={handleSwitchToDefaultKeepConfig}
                  >
                    切回系统默认
                  </Button>
                )}
              </div>

              {savedState && savedState.profiles.length > 0 && (
                <div className="model-settings-profiles" role="region" aria-label="已保存的个人渠道">
                  <span className="model-settings-section-label">个人渠道配置</span>
                  <div className="model-settings-profile-list">
                    {savedState.profiles.map((prof) => {
                      const isEditing = editingProfileId === prof.id
                      const isActive =
                        savedState.mode === 'custom' && savedState.activeProfileId === prof.id
                      return (
                        <button
                          key={prof.id}
                          type="button"
                          className={[
                            'model-settings-profile-pill',
                            isEditing ? 'is-editing' : '',
                            isActive ? 'is-active' : ''
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          aria-pressed={isEditing}
                          onClick={() => loadProfileIntoForm(prof)}
                        >
                          {isActive && (
                            <span
                              className="model-settings-profile-dot"
                              aria-label="当前生效"
                            />
                          )}
                          <span className="model-settings-profile-name">{prof.name}</span>
                          {prof.modelName && (
                            <span className="model-settings-profile-model">{prof.modelName}</span>
                          )}
                        </button>
                      )
                    })}
                    <Button
                      size="sm"
                      variant={editingProfileId === null ? 'secondary' : 'ghost'}
                      className="model-settings-add-profile-btn"
                      onPress={() => loadProfileIntoForm(null)}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>新增渠道</span>
                    </Button>
                  </div>
                </div>
              )}

              {!isUsingPersonalEffective && !resolvedSystemDefaults.configured && (
                <Alert status="warning">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>
                      服务端尚未配置默认模型密钥，请填写下方个人模型配置后再发起对话。
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              {error && (
                <Alert status="danger" role="alert">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{error}</Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              {testNotice && !error && (
                <Alert status="success" role="status">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{testNotice}</Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              {fetchNotice && !error && !testNotice && (
                <Alert status="success" role="status">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{fetchNotice}</Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              {listInvalidatedHint && !error && !fetchNotice && !testNotice && (
                <Alert status="warning" role="status">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>
                      协议、接口地址或 API Key 已修改，原可用模型列表已清空，请重新获取模型列表或手动填写 Model Name。
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              <div className="model-settings-presets" role="group" aria-label="常见服务商快捷预设">
                <span className="model-settings-section-label">快速填充服务商</span>
                <div className="model-settings-preset-chips">
                  {MODEL_PROVIDER_PRESETS.map((preset) => {
                    const matched =
                      provider === preset.provider &&
                      normalizeBaseUrl(baseUrl) === preset.baseUrl
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`model-settings-preset-btn ${matched ? 'is-selected' : ''}`}
                        onClick={() => handleApplyPreset(preset)}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="model-settings-grid-2">
                <div className="field">
                  <Label htmlFor="model-profile-name">渠道名称</Label>
                  <Input
                    id="model-profile-name"
                    fullWidth
                    value={profileName}
                    onChange={(event) => setProfileName(event.target.value)}
                    placeholder="例如：硅基流动、公司中转"
                    autoComplete="off"
                  />
                </div>

                <div className="field">
                  <Label htmlFor="model-protocol">接口协议</Label>
                  <Select
                    id="model-protocol"
                    aria-label="接口协议"
                    selectedKey={provider}
                    onSelectionChange={(key) =>
                      handleProtocolChange(normalizeProtocol(String(key)))
                    }
                  >
                    <Select.Trigger>
                      <Select.Value />
                      <Select.Indicator>
                        <ChevronDown size={15} aria-hidden="true" />
                      </Select.Indicator>
                    </Select.Trigger>
                    <Select.Popover className="experience-type-popover">
                      <ListBox>
                        {MODEL_PROTOCOL_OPTIONS.map((opt) => (
                          <ListBoxItem key={opt.value} id={opt.value} textValue={opt.label}>
                            {opt.label}
                          </ListBoxItem>
                        ))}
                      </ListBox>
                    </Select.Popover>
                  </Select>
                </div>
              </div>

              <div className="field">
                <Label htmlFor="model-base-url">{baseUrlLabel}</Label>
                <Input
                  id="model-base-url"
                  fullWidth
                  value={baseUrl}
                  onChange={(event) => handleBaseUrlChange(event.target.value)}
                  placeholder={protocolMeta.baseUrlPlaceholder}
                  autoComplete="off"
                />
              </div>

              <div className="field">
                <Label htmlFor="model-api-key">API Key</Label>
                <InputGroup fullWidth>
                  <InputGroup.Input
                    id="model-api-key"
                    type={showApiKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(event) => handleApiKeyChange(event.target.value)}
                    placeholder="填写对应接口的 API Key"
                    autoComplete="off"
                  />
                  <InputGroup.Suffix>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                      onPress={() => setShowApiKey((prev) => !prev)}
                    >
                      {showApiKey ? (
                        <EyeOff size={15} aria-hidden="true" />
                      ) : (
                        <Eye size={15} aria-hidden="true" />
                      )}
                    </Button>
                  </InputGroup.Suffix>
                </InputGroup>
              </div>

              <div className="field">
                <div className="model-settings-field-head">
                  <Label htmlFor="model-name">Model Name</Label>
                  <div className="model-settings-field-actions">
                    {availableModels.length > 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-expanded={isModelListOpen}
                        onPress={() => setIsModelListOpen((prev) => !prev)}
                      >
                        {isModelListOpen ? (
                          <ChevronUp size={14} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={14} aria-hidden="true" />
                        )}
                        <span>
                          {isModelListOpen
                            ? '收起列表'
                            : `展开列表（${availableModels.length}）`}
                        </span>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      isDisabled={isFetchingModels || isTestingConnection}
                      onPress={() => void handleFetchModels()}
                    >
                      {isFetchingModels ? (
                        <Spinner size="sm" aria-hidden="true" />
                      ) : (
                        <RefreshCw size={14} aria-hidden="true" />
                      )}
                      <span>{isFetchingModels ? '正在获取...' : '获取模型列表'}</span>
                    </Button>
                  </div>
                </div>
                <Input
                  id="model-name"
                  fullWidth
                  value={modelName}
                  onChange={(event) => {
                    setModelName(event.target.value)
                    setError('')
                    setTestNotice('')
                  }}
                  placeholder="例如：gpt-4.1-mini 或 deepseek-chat，也可点击右侧拉取选择"
                  autoComplete="off"
                />
              </div>

              <AnimatePresence initial={false}>
                {availableModels.length > 0 && isModelListOpen && (
                  <motion.div
                    key="model-list-panel"
                    className="model-settings-list-collapse"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={DISCLOSURE_TRANSITION}
                  >
                    <div className="model-settings-list-box">
                      <div className="model-settings-list-head">
                        <div className="model-settings-list-head-row">
                          <span className="model-settings-list-title">可用模型列表</span>
                          <div className="model-settings-list-head-right">
                            <span className="model-settings-list-count">
                              {modelFilter.trim()
                                ? `匹配 ${filteredModels.length} / ${availableModels.length}`
                                : `共 ${availableModels.length} 个`}
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="model-settings-list-close-btn"
                              aria-label="收起可用模型列表"
                              onPress={() => setIsModelListOpen(false)}
                            >
                              收起
                            </Button>
                          </div>
                        </div>
                        {availableModels.length > 5 && (
                          <SearchField
                            fullWidth
                            aria-label="筛选可用模型"
                            value={modelFilter}
                            onChange={setModelFilter}
                          >
                            <SearchField.Group>
                              <SearchField.SearchIcon />
                              <SearchField.Input placeholder="输入关键词筛选模型" />
                              <SearchField.ClearButton aria-label="清空模型筛选" />
                            </SearchField.Group>
                          </SearchField>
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
                                onClick={() => {
                                  setModelName(id)
                                  setError('')
                                  setTestNotice('')
                                  setIsModelListOpen(false)
                                }}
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
                  </motion.div>
                )}
              </AnimatePresence>

              {isModelNotInFetchedList && !error && (
                <Alert status="warning" role="status">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>
                      当前填写的「{modelName.trim()}」不在接口返回的模型列表中，请确认拼写或展开列表点选。
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              <div className="field">
                <div className="model-settings-field-head">
                  <Label htmlFor="model-context-window">上下文窗口（Context Window，可选）</Label>
                  <div className="model-settings-window-presets" role="group" aria-label="常用上下文窗口">
                    {CONTEXT_WINDOW_QUICK_PRESETS.map((item) => {
                      const active = parsedContextWindow.value === item.tokens
                      return (
                        <button
                          key={item.label}
                          type="button"
                          className={`model-settings-mini-chip ${active ? 'is-selected' : ''}`}
                          onClick={() => {
                            setContextWindowInput(item.label)
                            setError('')
                          }}
                        >
                          {item.label}
                        </button>
                      )
                    })}
                    {contextWindowInput.trim() && (
                      <button
                        type="button"
                        className="model-settings-mini-chip"
                        onClick={() => {
                          setContextWindowInput('')
                          setError('')
                        }}
                      >
                        自动
                      </button>
                    )}
                  </div>
                </div>
                <Input
                  id="model-context-window"
                  fullWidth
                  value={contextWindowInput}
                  onChange={(event) => {
                    setContextWindowInput(event.target.value)
                    setError('')
                  }}
                  placeholder="留空自动估算；支持填 128000、128K、200K 或 1M"
                  autoComplete="off"
                />
                <p
                  className={
                    parsedContextWindow.error
                      ? 'model-settings-field-error'
                      : 'model-settings-field-desc'
                  }
                >
                  {parsedContextWindow.error
                    ? parsedContextWindow.error
                    : clearThresholdTokens && windowThresholdTokens
                      ? `按百分比触发压缩：约 ${clearThresholdTokens.toLocaleString()} tokens（${COMPACTION_CLEAR_PERCENT}%）清理早期工具输出，约 ${windowThresholdTokens.toLocaleString()} tokens（${COMPACTION_WINDOW_PERCENT}%）触发滑动窗口压缩。`
                      : `用于按百分比触发上下文压缩：达到 ${COMPACTION_CLEAR_PERCENT}% 清理早期工具输出，达到 ${COMPACTION_WINDOW_PERCENT}% 触发滑动窗口压缩。`}
                </p>
              </div>

              <div className="model-settings-privacy">
                <ShieldCheck size={14} aria-hidden="true" className="model-settings-privacy-icon" />
                <p className="model-settings-privacy-text">
                  配置仅保存在当前浏览器本地（localStorage），服务端不保存、不落日志，更换浏览器或设备需重新配置。
                </p>
              </div>
            </Modal.Body>

            <Modal.Footer className="model-settings-footer">
              <div className="model-settings-footer-left">
                {editingProfileId &&
                  (confirmingDelete ? (
                    <div className="model-settings-clear-confirm" role="group" aria-label="确认删除渠道">
                      <span className="model-settings-clear-prompt">确定删除此渠道？</span>
                      <Button
                        size="sm"
                        variant="danger"
                        onPress={handleConfirmDeleteProfile}
                      >
                        确认删除
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={() => setConfirmingDelete(false)}
                      >
                        保留
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="model-settings-clear-btn"
                      onPress={() => setConfirmingDelete(true)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>删除此渠道</span>
                    </Button>
                  ))}
              </div>
              <div className="model-settings-footer-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={isTestingConnection || isFetchingModels}
                  onPress={() => void handleTestConnection()}
                >
                  {isTestingConnection ? (
                    <Spinner size="sm" aria-hidden="true" />
                  ) : (
                    <PlugZap size={14} aria-hidden="true" />
                  )}
                  <span>{isTestingConnection ? '测试中...' : '测试连接'}</span>
                </Button>
                <Button size="sm" variant="ghost" onPress={onClose}>
                  取消
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={isFetchingModels || isTestingConnection}
                  onPress={handleSave}
                >
                  保存配置
                </Button>
              </div>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  )
}

import { useEffect, useState } from 'react'
import { Button, Input, Label, Modal } from '@heroui/react'
import { Eye, EyeOff, RotateCcw, ShieldCheck } from 'lucide-react'
import {
  clearPersonalModelConfig,
  loadPersonalModelConfig,
  savePersonalModelConfig,
  validatePersonalModelConfig
} from './modelSettings'

export type ModelSettingsModalProps = {
  isOpen: boolean
  onClose: () => void
  onSaved?: (usingPersonalModel: boolean) => void
}

export function ModelSettingsModal({
  isOpen,
  onClose,
  onSaved
}: ModelSettingsModalProps) {
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [showApiKey, setShowApiKey] = useState(false)
  const [usingPersonal, setUsingPersonal] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    const existing = loadPersonalModelConfig()
    setBaseUrl(existing?.baseUrl ?? '')
    setApiKey(existing?.apiKey ?? '')
    setModelName(existing?.modelName ?? '')
    setUsingPersonal(Boolean(existing))
    setShowApiKey(false)
    setError('')
  }, [isOpen])

  if (!isOpen) return null

  const handleSave = () => {
    const draft = { baseUrl, apiKey, modelName }
    const validationError = validatePersonalModelConfig(draft)
    if (validationError) {
      setError(validationError)
      return
    }
    savePersonalModelConfig(draft)
    setUsingPersonal(true)
    setError('')
    onSaved?.(true)
    onClose()
  }

  const handleRestoreDefault = () => {
    clearPersonalModelConfig()
    setBaseUrl('')
    setApiKey('')
    setModelName('')
    setUsingPersonal(false)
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
                    {usingPersonal
                      ? `个人模型（OpenAI 兼容：${modelName || '已配置'}）`
                      : '系统默认模型（DeepSeek）'}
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
              </Modal.Body>

              <Modal.Footer className="model-settings-footer">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={handleRestoreDefault}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>恢复系统默认模型（DeepSeek）</span>
                </Button>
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

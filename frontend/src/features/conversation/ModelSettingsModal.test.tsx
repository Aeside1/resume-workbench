import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../../api'
import { ModelSettingsModal } from './ModelSettingsModal'
import {
  DEFAULT_SYSTEM_MODEL_NAME,
  MODEL_SETTINGS_STORAGE_KEY,
  clearPersonalModelConfig,
  loadPersonalModelConfig,
  loadPersonalModelState,
  readRuntimeModelConfigPayload,
  savePersonalModelConfig,
  selectPersonalModelName,
  setPersonalModelMode,
  validatePersonalModelConfig
} from './modelSettings'

vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../apiErrors')>('../../apiErrors')
  const { apiModuleMock } = await import('../../test/apiMock')
  return { ...actual, ...apiModuleMock() }
})

const mocked = vi.mocked(api)

beforeEach(() => {
  localStorage.clear()
  vi.resetAllMocks()
})

afterEach(cleanup)

describe('modelSettings 与 ModelSettingsModal 浏览器本地个人模型配置（阶段 1）', () => {
  it('支持默认/个人模式切换并保留凭证与可用模型列表，旧格式存储自动兼容为 custom', () => {
    expect(loadPersonalModelConfig()).toBeNull()
    expect(readRuntimeModelConfigPayload()).toBeUndefined()

    expect(
      validatePersonalModelConfig({ baseUrl: 'invalid-url', apiKey: 'k', modelName: 'm' })
    ).toContain('Base URL')

    // 模拟旧格式 localStorage（无 mode 与 availableModels）
    localStorage.setItem(
      MODEL_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        baseUrl: 'https://legacy.example.com/v1',
        apiKey: 'sk-legacy-123',
        modelName: 'gpt-4o-mini'
      })
    )
    expect(loadPersonalModelState()).toEqual({
      mode: 'custom',
      baseUrl: 'https://legacy.example.com/v1',
      apiKey: 'sk-legacy-123',
      modelName: 'gpt-4o-mini',
      availableModels: []
    })

    // 切回系统默认时保留全部凭证与列表，仅把 mode 置为 default
    savePersonalModelConfig({
      baseUrl: ' https://api.example.com/v1 ',
      apiKey: ' sk-secret-123 ',
      modelName: ' gpt-4o-mini ',
      availableModels: ['gpt-4o-mini', 'gpt-4.1']
    })
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'openai-compatible',
      base_url: 'https://api.example.com/v1',
      api_key: 'sk-secret-123',
      model: 'gpt-4o-mini'
    })

    setPersonalModelMode('default')
    expect(readRuntimeModelConfigPayload()).toBeUndefined()
    expect(loadPersonalModelState()).toEqual({
      mode: 'default',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-secret-123',
      modelName: 'gpt-4o-mini',
      availableModels: ['gpt-4o-mini', 'gpt-4.1']
    })

    // 随时切回或选择另一可用模型
    selectPersonalModelName('gpt-4.1')
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'openai-compatible',
      base_url: 'https://api.example.com/v1',
      api_key: 'sk-secret-123',
      model: 'gpt-4.1'
    })

    clearPersonalModelConfig()
    expect(loadPersonalModelConfig()).toBeNull()
    expect(readRuntimeModelConfigPayload()).toBeUndefined()
  })

  it('弹窗支持获取可用模型列表、点选保存至 localStorage、拉取失败脱敏提示及恢复系统默认模型', async () => {
    const onClose = vi.fn()
    const onSaved = vi.fn()

    mocked.fetchCustomModels
      .mockRejectedValueOnce(new ApiError('上游鉴权失败 sk-local-test-999', 401))
      .mockResolvedValueOnce({ models: ['qwen-plus', 'qwen-max', 'deepseek-chat'] })

    const { rerender } = render(
      <ModelSettingsModal isOpen token="user-token" onClose={onClose} onSaved={onSaved} />
    )

    const dialog = screen.getByRole('dialog', { name: '个人模型设置' })
    expect(
      within(dialog).getByText(`系统默认模型（DeepSeek · ${DEFAULT_SYSTEM_MODEL_NAME}）`)
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(/配置仅保存在当前浏览器本地（localStorage），服务端不保存、不落日志/)
    ).toBeInTheDocument()

    // 空表单点击保存显示校验错误
    fireEvent.click(within(dialog).getByRole('button', { name: '保存配置' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('请填写 Base URL')
    expect(onClose).not.toHaveBeenCalled()

    const baseUrlInput = within(dialog).getByLabelText('Base URL（OpenAI 兼容接口地址）')
    const apiKeyInput = within(dialog).getByLabelText('API Key') as HTMLInputElement
    const modelInput = within(dialog).getByLabelText('Model Name') as HTMLInputElement

    expect(apiKeyInput.type).toBe('password')
    fireEvent.click(within(dialog).getByRole('button', { name: '显示 API Key' }))
    expect(apiKeyInput.type).toBe('text')

    fireEvent.change(baseUrlInput, { target: { value: 'https://custom.llm.test/v1' } })
    fireEvent.change(apiKeyInput, { target: { value: 'sk-local-test-999' } })

    // 首次获取失败：脱敏错误提示，不泄露密钥
    fireEvent.click(within(dialog).getByRole('button', { name: '获取模型列表' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('模型或接口鉴权失败（401/403）')
    expect(alert.textContent).not.toContain('sk-local-test-999')

    // 再次获取成功：自动填入第一项，也可点击列表切换其它模型并保存
    fireEvent.click(within(dialog).getByRole('button', { name: '获取模型列表' }))
    await waitFor(() =>
      expect(mocked.fetchCustomModels).toHaveBeenLastCalledWith('user-token', {
        base_url: 'https://custom.llm.test/v1',
        api_key: 'sk-local-test-999'
      })
    )
    const modelList = await within(dialog).findByRole('listbox', { name: '可用模型列表' })
    expect(modelInput.value).toBe('qwen-plus')
    fireEvent.click(within(modelList).getByRole('option', { name: 'qwen-max' }))
    expect(modelInput.value).toBe('qwen-max')

    fireEvent.click(within(dialog).getByRole('button', { name: '保存配置' }))

    expect(onSaved).toHaveBeenCalledWith(true)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(loadPersonalModelState()).toEqual({
      mode: 'custom',
      baseUrl: 'https://custom.llm.test/v1',
      apiKey: 'sk-local-test-999',
      modelName: 'qwen-max',
      availableModels: ['qwen-plus', 'qwen-max', 'deepseek-chat']
    })

    // 再次打开弹窗回显，点恢复系统默认模型后彻底清空 localStorage
    rerender(<ModelSettingsModal isOpen={false} token="user-token" onClose={onClose} onSaved={onSaved} />)
    rerender(<ModelSettingsModal isOpen token="user-token" onClose={onClose} onSaved={onSaved} />)
    const reopened = screen.getByRole('dialog', { name: '个人模型设置' })
    expect(within(reopened).getByLabelText('Base URL（OpenAI 兼容接口地址）')).toHaveValue(
      'https://custom.llm.test/v1'
    )
    fireEvent.click(
      within(reopened).getByRole('button', { name: '恢复系统默认模型（DeepSeek）' })
    )
    expect(onSaved).toHaveBeenLastCalledWith(false)
    expect(loadPersonalModelConfig()).toBeNull()
  })
})

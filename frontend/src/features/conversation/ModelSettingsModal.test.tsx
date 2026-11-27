import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelSettingsModal } from './ModelSettingsModal'
import {
  MODEL_SETTINGS_STORAGE_KEY,
  clearPersonalModelConfig,
  loadPersonalModelConfig,
  readRuntimeModelConfigPayload,
  savePersonalModelConfig,
  validatePersonalModelConfig
} from './modelSettings'

beforeEach(() => {
  localStorage.clear()
})

afterEach(cleanup)

describe('modelSettings 与 ModelSettingsModal 浏览器本地个人模型配置（T7）', () => {
  it('正确读写与清空 localStorage，并在恢复系统默认时返回 undefined', () => {
    expect(loadPersonalModelConfig()).toBeNull()
    expect(readRuntimeModelConfigPayload()).toBeUndefined()

    expect(
      validatePersonalModelConfig({ baseUrl: 'invalid-url', apiKey: 'k', modelName: 'm' })
    ).toContain('Base URL')

    savePersonalModelConfig({
      baseUrl: ' https://api.example.com/v1 ',
      apiKey: ' sk-secret-123 ',
      modelName: ' gpt-4o-mini '
    })
    expect(localStorage.getItem(MODEL_SETTINGS_STORAGE_KEY)).toBeTruthy()
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'openai-compatible',
      base_url: 'https://api.example.com/v1',
      api_key: 'sk-secret-123',
      model: 'gpt-4o-mini'
    })

    clearPersonalModelConfig()
    expect(loadPersonalModelConfig()).toBeNull()
    expect(readRuntimeModelConfigPayload()).toBeUndefined()
  })

  it('弹窗支持表单校验、API Key 显隐切换、保存至 localStorage 及恢复系统默认模型', () => {
    const onClose = vi.fn()
    const onSaved = vi.fn()

    const { rerender } = render(
      <ModelSettingsModal isOpen onClose={onClose} onSaved={onSaved} />
    )

    const dialog = screen.getByRole('dialog', { name: '个人模型设置' })
    expect(within(dialog).getByText('系统默认模型（DeepSeek）')).toBeInTheDocument()
    expect(
      within(dialog).getByText(/配置仅保存在当前浏览器本地（localStorage），服务端不保存、不落日志/)
    ).toBeInTheDocument()

    // 空表单点击保存显示校验错误
    fireEvent.click(within(dialog).getByRole('button', { name: '保存配置' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('请填写 Base URL')
    expect(onClose).not.toHaveBeenCalled()

    const baseUrlInput = within(dialog).getByLabelText('Base URL（OpenAI 兼容接口地址）')
    const apiKeyInput = within(dialog).getByLabelText('API Key') as HTMLInputElement
    const modelInput = within(dialog).getByLabelText('Model Name')

    expect(apiKeyInput.type).toBe('password')
    fireEvent.click(within(dialog).getByRole('button', { name: '显示 API Key' }))
    expect(apiKeyInput.type).toBe('text')

    fireEvent.change(baseUrlInput, { target: { value: 'https://custom.llm.test/v1' } })
    fireEvent.change(apiKeyInput, { target: { value: 'sk-local-test-999' } })
    fireEvent.change(modelInput, { target: { value: 'qwen-plus' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '保存配置' }))

    expect(onSaved).toHaveBeenCalledWith(true)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'openai-compatible',
      base_url: 'https://custom.llm.test/v1',
      api_key: 'sk-local-test-999',
      model: 'qwen-plus'
    })

    // 再次打开弹窗回显，点恢复系统默认模型后清除 localStorage
    rerender(<ModelSettingsModal isOpen={false} onClose={onClose} onSaved={onSaved} />)
    rerender(<ModelSettingsModal isOpen onClose={onClose} onSaved={onSaved} />)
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

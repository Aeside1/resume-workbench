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
  normalizeBaseUrl,
  parseContextWindowInput,
  pickRecommendedModel,
  readRuntimeModelConfigPayload,
  savePersonalModelConfig,
  selectPersonalModelName,
  selectPersonalProfileModel,
  setPersonalModelMode,
  upsertPersonalModelProfile,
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

describe('modelSettings 与 ModelSettingsModal 多渠道个人模型配置', () => {
  it('支持多渠道槽位、上下文窗口解析透传、Base URL 尾缀规范化与旧格式无缝兼容', () => {
    expect(loadPersonalModelConfig()).toBeNull()
    expect(readRuntimeModelConfigPayload()).toBeUndefined()

    expect(
      validatePersonalModelConfig({ baseUrl: 'invalid-url', apiKey: 'k', modelName: 'm' })
    ).toContain('Base URL')

    // 自动剥离误粘贴的 /chat/completions 与末尾斜杠
    expect(normalizeBaseUrl(' https://api.example.com/v1/chat/completions/ ')).toBe(
      'https://api.example.com/v1'
    )
    expect(normalizeBaseUrl('https://api.example.com/v1/models')).toBe(
      'https://api.example.com/v1'
    )

    // 上下文窗口解析（支持纯数字、K、M 与范围校验）
    expect(parseContextWindowInput('128K')).toEqual({ value: 128_000, error: null })
    expect(parseContextWindowInput('1M')).toEqual({ value: 1_000_000, error: null })
    expect(parseContextWindowInput('200000')).toEqual({ value: 200_000, error: null })
    expect(parseContextWindowInput('512').error).toContain('4,096')
    expect(parseContextWindowInput('abc').error).toContain('格式无效')

    // 自动推荐跳过 embedding / dall-e / whisper 等非对话模型
    expect(
      pickRecommendedModel(['dall-e-3', 'text-embedding-3-small', 'whisper-1', 'gpt-4o-mini'])
    ).toBe('gpt-4o-mini')

    // 模拟旧格式 v1 localStorage（无 profiles）自动升级为 v2 单渠道
    localStorage.setItem(
      MODEL_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        baseUrl: 'https://legacy.example.com/v1',
        apiKey: 'sk-legacy-123',
        modelName: 'gpt-4o-mini'
      })
    )
    const migrated = loadPersonalModelState()
    expect(migrated?.mode).toBe('custom')
    expect(migrated?.baseUrl).toBe('https://legacy.example.com/v1')
    expect(migrated?.profiles).toHaveLength(1)

    // 多渠道保存、透传 context_window 及跨渠道一键切换
    const state1 = savePersonalModelConfig({
      name: '中转 A',
      baseUrl: ' https://api.example.com/v1/chat/completions ',
      apiKey: ' sk-secret-123 ',
      modelName: ' gpt-4o-mini ',
      contextWindow: 128_000,
      availableModels: ['gpt-4o-mini', 'gpt-4.1']
    })
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'openai-compatible',
      base_url: 'https://api.example.com/v1',
      api_key: 'sk-secret-123',
      model: 'gpt-4o-mini',
      context_window: 128_000
    })

    const state2 = upsertPersonalModelProfile(
      {
        name: 'Claude 官方',
        provider: 'anthropic',
        baseUrl: '',
        apiKey: 'sk-ant-456',
        modelName: 'claude-sonnet-4-5',
        contextWindow: 200_000,
        availableModels: ['claude-sonnet-4-5']
      },
      { activate: true }
    )
    expect(state2.profiles).toHaveLength(2)
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'anthropic',
      api_key: 'sk-ant-456',
      model: 'claude-sonnet-4-5',
      context_window: 200_000
    })

    // 切回系统默认保留全部渠道，再跨渠道切回中转 A 的 gpt-4.1
    setPersonalModelMode('default')
    expect(readRuntimeModelConfigPayload()).toBeUndefined()
    expect(loadPersonalModelState()?.profiles).toHaveLength(2)

    selectPersonalProfileModel(state1.activeProfileId!, 'gpt-4.1')
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'openai-compatible',
      base_url: 'https://api.example.com/v1',
      api_key: 'sk-secret-123',
      model: 'gpt-4.1',
      context_window: 128_000
    })

    selectPersonalModelName('gpt-4o-mini')
    expect(readRuntimeModelConfigPayload()?.model).toBe('gpt-4o-mini')

    clearPersonalModelConfig()
    expect(loadPersonalModelConfig()).toBeNull()
    expect(readRuntimeModelConfigPayload()).toBeUndefined()
  })

  it('支持快捷预设、拉取列表展开/自动收起、真实连通性测试、自定义上下文窗口、多渠道增删与错误脱敏', async () => {
    const onClose = vi.fn()
    const onSaved = vi.fn()

    mocked.fetchCustomModels
      .mockRejectedValueOnce(new ApiError('上游鉴权失败 sk-local-test-999', 401))
      .mockResolvedValueOnce({
        models: ['text-embedding-3-small', 'qwen-plus', 'qwen-max', 'deepseek-chat'],
        resolved_base_url: 'https://custom.llm.test/v1'
      })
    mocked.testCustomModelConnection.mockResolvedValueOnce({
      ok: true,
      latency_ms: 312,
      reply_preview: 'OK',
      resolved_base_url: 'https://custom.llm.test/v1'
    })

    const { rerender } = render(
      <ModelSettingsModal isOpen token="user-token" onClose={onClose} onSaved={onSaved} />
    )

    const dialog = screen.getByRole('dialog', { name: '个人模型设置' })
    expect(within(dialog).getByText(`DeepSeek · ${DEFAULT_SYSTEM_MODEL_NAME}`)).toBeInTheDocument()
    expect(
      within(dialog).getByText(/配置仅保存在当前浏览器本地（localStorage），服务端不保存、不落日志/)
    ).toBeInTheDocument()

    // 点选「硅基流动」快捷预设自动填充名称、Base URL 与推荐上下文窗口
    fireEvent.click(within(dialog).getByRole('button', { name: '硅基流动' }))
    const nameInput = within(dialog).getByLabelText('渠道名称') as HTMLInputElement
    const baseUrlInput = within(dialog).getByLabelText('Base URL（OpenAI 兼容接口地址）') as HTMLInputElement
    const apiKeyInput = within(dialog).getByLabelText('API Key') as HTMLInputElement
    const modelInput = within(dialog).getByLabelText('Model Name') as HTMLInputElement
    const contextInput = within(dialog).getByLabelText('上下文窗口（Context Window，可选）') as HTMLInputElement

    expect(nameInput.value).toBe('硅基流动')
    expect(baseUrlInput.value).toBe('https://api.siliconflow.cn/v1')
    expect(contextInput.value).toBe('64K')

    // 切换为自定义地址与 200K 上下文窗口（展示 65% / 80% 实时压缩阈值）
    fireEvent.change(baseUrlInput, { target: { value: 'https://custom.llm.test' } })
    fireEvent.change(apiKeyInput, { target: { value: 'sk-local-test-999' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '200K' }))
    expect(contextInput.value).toBe('200K')
    expect(within(dialog).getByText(/130,000 tokens（65%）/)).toBeInTheDocument()
    expect(within(dialog).getByText(/160,000 tokens（80%）/)).toBeInTheDocument()

    // 首次拉取失败：脱敏不泄露密钥
    fireEvent.click(within(dialog).getByRole('button', { name: '获取模型列表' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('模型或接口鉴权失败（401/403）')
    expect(alert.textContent).not.toContain('sk-local-test-999')

    // 再次拉取成功：自动回填 /v1、跳过 embedding 选 qwen-plus，并展开列表
    fireEvent.click(within(dialog).getByRole('button', { name: '获取模型列表' }))
    await waitFor(() =>
      expect(mocked.fetchCustomModels).toHaveBeenLastCalledWith('user-token', {
        provider: 'openai-compatible',
        base_url: 'https://custom.llm.test',
        api_key: 'sk-local-test-999'
      })
    )
    const modelList = await within(dialog).findByRole('listbox', { name: '可用模型列表' })
    expect(baseUrlInput.value).toBe('https://custom.llm.test/v1')
    expect(modelInput.value).toBe('qwen-plus')

    // 点选模型后自动收起列表，不遮挡下方表单；也可通过「展开列表」再打开并手动收起
    fireEvent.click(within(modelList).getByRole('option', { name: 'qwen-max' }))
    expect(modelInput.value).toBe('qwen-max')
    await waitFor(() =>
      expect(within(dialog).queryByRole('listbox', { name: '可用模型列表' })).not.toBeInTheDocument()
    )
    fireEvent.click(within(dialog).getByRole('button', { name: '展开列表（4）' }))
    expect(await within(dialog).findByRole('listbox', { name: '可用模型列表' })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: '收起可用模型列表' }))
    await waitFor(() =>
      expect(within(dialog).queryByRole('listbox', { name: '可用模型列表' })).not.toBeInTheDocument()
    )

    // 点击「测试连接」走真实对话探测并展示延迟与回复
    fireEvent.click(within(dialog).getByRole('button', { name: '测试连接' }))
    await waitFor(() =>
      expect(mocked.testCustomModelConnection).toHaveBeenCalledWith('user-token', {
        provider: 'openai-compatible',
        base_url: 'https://custom.llm.test/v1',
        api_key: 'sk-local-test-999',
        model: 'qwen-max'
      })
    )
    expect(await within(dialog).findByText(/对话连通性测试通过（耗时 312 ms，模型回复：OK）/)).toBeInTheDocument()

    // 保存第一个渠道
    fireEvent.click(within(dialog).getByRole('button', { name: '保存配置' }))
    expect(onSaved).toHaveBeenCalledWith(true)
    expect(loadPersonalModelState()?.profiles).toHaveLength(1)
    expect(readRuntimeModelConfigPayload()?.context_window).toBe(200_000)

    // 再次打开弹窗，新增第二个渠道（Anthropic 预设），验证多渠道并存与单渠道删除
    rerender(<ModelSettingsModal isOpen={false} token="user-token" onClose={onClose} onSaved={onSaved} />)
    rerender(<ModelSettingsModal isOpen token="user-token" onClose={onClose} onSaved={onSaved} />)
    const reopened = screen.getByRole('dialog', { name: '个人模型设置' })
    fireEvent.click(within(reopened).getByRole('button', { name: '新增渠道' }))
    fireEvent.click(within(reopened).getByRole('button', { name: 'Anthropic' }))
    fireEvent.change(within(reopened).getByLabelText('API Key'), { target: { value: 'sk-ant-second' } })
    fireEvent.change(within(reopened).getByLabelText('Model Name'), { target: { value: 'claude-sonnet-4-5' } })
    fireEvent.click(within(reopened).getByRole('button', { name: '保存配置' }))

    const twoState = loadPersonalModelState()
    expect(twoState?.profiles).toHaveLength(2)
    expect(readRuntimeModelConfigPayload()).toEqual({
      provider: 'anthropic',
      base_url: 'https://api.anthropic.com',
      api_key: 'sk-ant-second',
      model: 'claude-sonnet-4-5',
      context_window: 200_000
    })

    // 再次打开删除当前渠道，保留第一个渠道
    rerender(<ModelSettingsModal isOpen={false} token="user-token" onClose={onClose} onSaved={onSaved} />)
    rerender(<ModelSettingsModal isOpen token="user-token" onClose={onClose} onSaved={onSaved} />)
    const thirdOpen = screen.getByRole('dialog', { name: '个人模型设置' })
    fireEvent.click(within(thirdOpen).getByRole('button', { name: '删除此渠道' }))
    fireEvent.click(within(thirdOpen).getByRole('button', { name: '确认删除' }))
    expect(loadPersonalModelState()?.profiles).toHaveLength(1)
    expect(loadPersonalModelState()?.profiles[0].modelName).toBe('qwen-max')
  })

  it('服务端未配置默认密钥时给出清晰警告提示，且不硬编码 DeepSeek 厂商名', () => {
    render(
      <ModelSettingsModal
        isOpen
        token="user-token"
        systemModelDefaults={{ provider: 'openai', model: 'gpt-4.1-mini', configured: false }}
        onClose={vi.fn()}
      />
    )
    const dialog = screen.getByRole('dialog', { name: '个人模型设置' })
    expect(within(dialog).getByText('OpenAI · gpt-4.1-mini')).toBeInTheDocument()
    expect(within(dialog).getByText('服务端未配置密钥')).toBeInTheDocument()
    expect(
      within(dialog).getByText(/服务端尚未配置默认模型密钥，请填写下方个人模型配置后再发起对话/)
    ).toBeInTheDocument()
  })
})

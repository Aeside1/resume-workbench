import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { api } from './api'
import { pasteMarkdown } from './test/pasteMarkdown'
import { GUEST_TOKEN } from './session'
import { restoreMatchMedia, stubViewportWidth } from './test/matchMedia'

vi.mock('./api', async () => (await import('./test/apiMock')).apiModuleMock())
const mocked = vi.mocked(api)

const topNav = () => screen.getByRole('navigation', { name: '主导航' })

function openUserMenu() {
  fireEvent.click(screen.getByRole('button', { name: '账号与设置' }))
  return screen.getByRole('menu', { name: '用户菜单' })
}

function goToModule(label: '对话' | '工作台概览' | '经历内容' | '简历方案') {
  fireEvent.click(within(topNav()).getByRole('button', { name: label }))
}

/**
 * 认证页已不是默认入口（ADR 002 / ADR 007）：未登录先落到对话页登录引导，
 * 可直接点击「登录 / 注册」进入认证页。
 */
function renderAppAtAuth() {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '登录 / 注册' }))
}

async function loginAs(email: string) {
  renderAppAtAuth()
  fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'password123' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  await waitFor(() => expect(screen.getByRole('heading', { name: '对话即控制台' })).toBeInTheDocument())
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.resetAllMocks()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  mocked.experienceGroups.mockResolvedValue([])
  mocked.workContents.mockResolvedValue([])
  mocked.resumeHighlights.mockResolvedValue([])
  mocked.resumePlans.mockResolvedValue([])
})

afterEach(() => {
  restoreMatchMedia()
  cleanup()
})

describe('认证后的工作台（2.0 顶栏导航与默认对话页）', () => {
  it('登录后默认进入对话页占位骨架，左上无旧全局侧栏、头像浮窗展示账号信息', async () => {
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'a@example.com' } })
    await loginAs('a@example.com')

    expect(screen.getByRole('complementary', { name: '对话历史' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '对话即控制台' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '当前工作区' })).not.toBeInTheDocument()

    const menu = openUserMenu()
    expect(within(menu).getByText('a@example.com')).toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('menuitem', { name: '设置' }))
    const dialog = await screen.findByRole('dialog', { name: '个人模型设置' })
    expect(within(dialog).getByText(/仅保存在当前浏览器本地/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Base URL（OpenAI 兼容接口地址）')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('API Key')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Model Name')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))

    // 从对话输入框模型选择器点击「配置 API Key 与模型」也可直接打开个人模型设置弹窗
    fireEvent.click(screen.getByRole('button', { name: /选择对话模型/ }))
    const modelPopover = await screen.findByRole('dialog', { name: '选择对话模型' })
    fireEvent.click(within(modelPopover).getByRole('button', { name: '配置 API Key 与模型' }))
    expect(await screen.findByRole('dialog', { name: '个人模型设置' })).toBeInTheDocument()
  })

  it('注册后可以进入工作台并通过头像浮窗退出登录回到游客对话页', async () => {
    mocked.register.mockResolvedValue({ token: 'token', user: { id: 1, email: 'new@example.com' } })
    mocked.logout.mockResolvedValue(undefined)

    renderAppAtAuth()
    fireEvent.click(screen.getByRole('button', { name: '还没有账号？注册' }))
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'password123' } })
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await waitFor(() => expect(screen.getByRole('heading', { name: '对话即控制台' })).toBeInTheDocument())

    const menu = openUserMenu()
    fireEvent.click(within(menu).getByRole('menuitem', { name: '退出登录' }))

    // 退出登录回到游客对话页，而不是回到登录页（ADR 002 / ADR 007）
    await waitFor(() => expect(screen.getByRole('region', { name: '登录后使用 Agent 对话' })).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: '登录工作台' })).not.toBeInTheDocument()
  })

  it('通过顶栏页签切换对话、工作台概览、经历内容与简历方案，切出对话页时左侧历史栏隐藏', async () => {
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'navigation@example.com' } })
    await loginAs('navigation@example.com')

    expect(screen.getByRole('complementary', { name: '对话历史' })).toBeInTheDocument()

    goToModule('工作台概览')
    expect(screen.queryByRole('complementary', { name: '对话历史' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'navigation@example.com' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '继续整理你的职业经历' })).toBeInTheDocument()

    goToModule('简历方案')
    expect(screen.queryByRole('complementary', { name: '对话历史' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '简历方案' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'navigation@example.com' })).not.toBeInTheDocument()

    goToModule('经历内容')
    expect(screen.queryByRole('complementary', { name: '对话历史' })).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '经历分组' })).toBeInTheDocument()

    goToModule('对话')
    expect(screen.getByRole('complementary', { name: '对话历史' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '对话即控制台' })).toBeInTheDocument()
  })

  it('窄屏（≤640px）对话页默认隐藏历史栏，点击页内入口可打开滑出面板并支持关闭', async () => {
    stubViewportWidth(390)
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'mobile-chat@example.com' } })
    await loginAs('mobile-chat@example.com')

    const historyPanel = screen.getByLabelText('对话历史')
    expect(historyPanel).toHaveClass('conversation-history--drawer')
    expect(historyPanel).toHaveAttribute('aria-hidden', 'true')

    fireEvent.click(screen.getByRole('button', { name: '打开对话历史' }))
    expect(historyPanel).toHaveClass('conversation-history--drawer-open')
    expect(historyPanel).not.toHaveAttribute('aria-hidden')

    fireEvent.click(within(historyPanel).getByRole('button', { name: '关闭对话历史' }))
    expect(historyPanel).not.toHaveClass('conversation-history--drawer-open')
  })

  it('可以创建经历分组并维护具体工作内容', async () => {
    const createdGroup = { id: 10, user_id: 1, name: '电商中台重构', type: 'project' as const, organization: '美团', start_date: '2024-01-01', end_date: '2024-06-01', description: '核心链路重构', archived: false, created_at: '', updated_at: '' }
    const createdContent = { id: 20, experience_group_id: 10, title: '梳理状态流转', detailed_record: '重构下单与支付链路', technical_materials: 'React、TypeScript', result_data: '异常率降低 40%', supplementary_notes: null, position: 0, archived: false, created_at: '', updated_at: '' }
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'creator@example.com' } })
    mocked.createExperienceGroup.mockResolvedValue(createdGroup)
    mocked.createWorkContent.mockResolvedValue(createdContent)

    await loginAs('creator@example.com')
    goToModule('经历内容')
    await waitFor(() => expect(screen.getByText('经历分组')).toBeInTheDocument())

    fireEvent.click(screen.getAllByRole('button', { name: /新建经历分组/ })[0])
    const modal = await screen.findByRole('dialog', { name: '新建经历分组' })
    fireEvent.change(within(modal).getByLabelText('经历名称'), { target: { value: '电商中台重构' } })
    fireEvent.click(within(modal).getByRole('button', { name: '创建经历分组' }))

    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: '电商中台重构' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /添加具体工作内容/ }))
    fireEvent.change(screen.getByLabelText('工作项标题'), { target: { value: '梳理状态流转' } })
    pasteMarkdown(screen.getByLabelText('草稿正文'), '重构下单与支付链路')
    fireEvent.click(screen.getByRole('button', { name: '添加工作内容' }))

    await waitFor(() => expect(mocked.createWorkContent).toHaveBeenCalled())
    expect(screen.getByRole('heading', { level: 3, name: '梳理状态流转' })).toBeInTheDocument()
  })

  it('可以编辑和删除具体工作内容，并渲染拖动手柄而非上下移按钮', async () => {
    const group = { id: 10, user_id: 1, name: '平台项目', type: 'project' as const, organization: null, start_date: null, end_date: null, description: null, archived: false, created_at: '', updated_at: '' }
    const first = { id: 20, experience_group_id: 10, title: '第一项', detailed_record: '第一项记录', technical_materials: 'Rust', result_data: null, supplementary_notes: null, position: 0, archived: false, created_at: '', updated_at: '' }
    const second = { id: 21, experience_group_id: 10, title: '第二项', detailed_record: '第二项记录', technical_materials: null, result_data: null, supplementary_notes: null, position: 1, archived: false, created_at: '', updated_at: '' }
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'content-actions@example.com' } })
    mocked.experienceGroups.mockResolvedValue([group])
    mocked.workContents.mockResolvedValue([first, second])
    mocked.updateWorkContent.mockResolvedValue({ ...first, title: '第一项（已编辑）' })
    mocked.deleteWorkContent.mockResolvedValue(undefined as any)

    await loginAs('content-actions@example.com')
    goToModule('经历内容')
    await waitFor(() => expect(screen.getByText('平台项目')).toBeInTheDocument())
    fireEvent.click(screen.getByText('平台项目'))
    await waitFor(() => expect(screen.getByRole('heading', { level: 3, name: '第一项' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: '上移' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '下移' })).not.toBeInTheDocument()
    expect(screen.getAllByLabelText('拖拽调整排序')).toHaveLength(2)

    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[0])
    fireEvent.change(screen.getByLabelText('工作项标题'), { target: { value: '第一项（已编辑）' } })
    fireEvent.mouseDown(document.body)
    await waitFor(() => expect(mocked.updateWorkContent).toHaveBeenCalled())

    fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0])
    const modalConfirmBtn = await screen.findByRole('button', { name: '确认删除' })
    fireEvent.click(modalConfirmBtn)
    await waitFor(() => expect(mocked.deleteWorkContent).toHaveBeenCalledWith('token', 20))
  })

  it('未归档的工作项正常展示在画布中，已归档项不参与渲染', async () => {
    const group = { id: 10, user_id: 1, name: '平台项目', type: 'project' as const, organization: null, start_date: null, end_date: null, description: null, archived: false, created_at: '', updated_at: '' }
    const first = { id: 20, experience_group_id: 10, title: '第一项', detailed_record: null, technical_materials: null, result_data: null, supplementary_notes: null, position: 0, archived: false, created_at: '', updated_at: '' }
    const archived = { id: 22, experience_group_id: 10, title: '已归档项', detailed_record: null, technical_materials: null, result_data: null, supplementary_notes: null, position: 1, archived: true, created_at: '', updated_at: '' }
    const second = { id: 21, experience_group_id: 10, title: '第二项', detailed_record: null, technical_materials: null, result_data: null, supplementary_notes: null, position: 2, archived: false, created_at: '', updated_at: '' }
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'visible-order@example.com' } })
    mocked.experienceGroups.mockResolvedValue([group])
    mocked.workContents.mockImplementation(async (_token, _groupId, includeArchived) => includeArchived ? [first, archived, second] : [first, second])

    await loginAs('visible-order@example.com')
    goToModule('经历内容')

    await waitFor(() => expect(screen.getByText('平台项目')).toBeInTheDocument())
    fireEvent.click(screen.getByText('平台项目'))
    await waitFor(() => expect(screen.getByRole('heading', { level: 3, name: '第一项' })).toBeInTheDocument())
    expect(screen.getByRole('heading', { level: 3, name: '第二项' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: '已归档项' })).not.toBeInTheDocument()
  })

  it('归档经历分组后进入归档箱，支持恢复与彻底删除', async () => {
    const group = { id: 10, user_id: 1, name: '平台项目', type: 'project' as const, organization: null, start_date: null, end_date: null, description: null, archived: false, created_at: '', updated_at: '' }
    const archivedGroup = { ...group, archived: true }
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'archive-group@example.com' } })
    mocked.experienceGroups.mockResolvedValue([group])
    mocked.workContents.mockResolvedValue([])
    mocked.archiveExperienceGroup.mockResolvedValue(archivedGroup)
    mocked.deleteExperienceGroup.mockResolvedValue(undefined as any)

    await loginAs('archive-group@example.com')
    goToModule('经历内容')

    await waitFor(() => expect(screen.getByRole('button', { name: '归档经历分组' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '归档经历分组' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('已移至归档箱'))
    expect(screen.queryByRole('button', { name: '归档经历分组' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /归档箱/ }))
    expect(screen.getByRole('button', { name: '恢复经历分组' })).toBeInTheDocument()
    const deleteBtn = screen.getByRole('button', { name: '彻底删除经历分组' })
    expect(deleteBtn).toBeInTheDocument()

    fireEvent.click(deleteBtn)
    const modalConfirmBtn = screen.getByRole('button', { name: '确认彻底删除' })
    fireEvent.click(modalConfirmBtn)

    await waitFor(() => {
      expect(mocked.deleteExperienceGroup).toHaveBeenCalledWith('token', 10)
      expect(screen.getByRole('alert')).toHaveTextContent('已彻底删除')
    })
  })

  it('展开专注在全局顶栏之下展开：一屏仅一条内容区页头、面包屑随大标题实时更新（04k & ADR 011）', async () => {
    const group = { id: 10, user_id: 1, name: '平台项目', type: 'project' as const, organization: null, start_date: null, end_date: null, description: null, archived: false, created_at: '', updated_at: '' }
    const item = { id: 20, experience_group_id: 10, title: '第一项', detailed_record: '第一项记录', technical_materials: null, result_data: null, supplementary_notes: null, position: 0, archived: false, created_at: '', updated_at: '' }
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'focus-region@example.com' } })
    mocked.experienceGroups.mockResolvedValue([group])
    mocked.workContents.mockResolvedValue([item])
    mocked.updateWorkContent.mockResolvedValue({ ...item, title: '第一项（改）' })

    await loginAs('focus-region@example.com')
    goToModule('经历内容')

    await waitFor(() => expect(screen.getByText('平台项目')).toBeInTheDocument())
    fireEvent.click(screen.getByText('平台项目'))
    await waitFor(() => expect(screen.getByRole('heading', { level: 3, name: '第一项' })).toBeInTheDocument())

    expect(screen.getByRole('button', { name: '返回经历内容' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '面包屑导航' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '展开专注模式' }))
    const zenRegion = await screen.findByRole('region', { name: /专注写作区: 第一项/ })

    // 关键断言：全局顶栏导航常驻，内容区页头换成专注页头而不是叠加两条
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '返回经历内容' })).not.toBeInTheDocument()
    const breadcrumb = screen.getByRole('navigation', { name: '面包屑导航' })
    expect(within(breadcrumb).getByText('平台项目')).toBeInTheDocument()
    expect(within(breadcrumb).getByText('第一项')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '返回画布' })).toBeInTheDocument()

    // 就地编辑大标题 → 页头末级实时更新（ADR 005 §2.3）
    fireEvent.change(within(zenRegion).getByLabelText('工作项大标题'), { target: { value: '第一项（改）' } })
    await waitFor(() => expect(within(breadcrumb).getByText('第一项（改）')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '收起伴随栏' }))
    await waitFor(() => expect(screen.queryByLabelText('伴随提炼栏')).not.toBeInTheDocument())
    fireEvent.change(within(zenRegion).getByLabelText('工作项大标题'), { target: { value: '第一项（再改）' } })
    expect(screen.queryByLabelText('伴随提炼栏')).not.toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('region', { name: /专注写作区/ })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '面包屑导航' })).toBeInTheDocument()

    await waitFor(() => expect(screen.queryByRole('region', { name: /专注写作区/ })).not.toBeInTheDocument())
    expect(screen.queryByRole('navigation', { name: '面包屑导航' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '返回经历内容' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '展开专注模式' }))
    await screen.findByRole('region', { name: /专注写作区/ })
    fireEvent.click(within(screen.getByRole('navigation', { name: '面包屑导航' })).getByRole('link', { name: '经历内容' }))

    expect(screen.queryByRole('region', { name: /专注写作区/ })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: '经历分组' })).toBeInTheDocument())
  })

  it('在画布有未保存编辑时点击顶栏导航触发确认，取消留在本页、确认后离开', async () => {
    const group = { id: 10, user_id: 1, name: '平台项目', type: 'project' as const, organization: null, start_date: null, end_date: null, description: null, archived: false, created_at: '', updated_at: '' }
    const item = { id: 20, experience_group_id: 10, title: '第一项', detailed_record: '第一项记录', technical_materials: null, result_data: null, supplementary_notes: null, position: 0, archived: false, created_at: '', updated_at: '' }
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'dirty-nav@example.com' } })
    mocked.experienceGroups.mockResolvedValue([group])
    mocked.workContents.mockResolvedValue([item])

    await loginAs('dirty-nav@example.com')
    goToModule('经历内容')
    await waitFor(() => expect(screen.getByText('平台项目')).toBeInTheDocument())
    fireEvent.click(screen.getByText('平台项目'))
    await waitFor(() => expect(screen.getByRole('heading', { level: 3, name: '第一项' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    fireEvent.change(screen.getByLabelText('工作项标题'), { target: { value: '未保存改动' } })

    goToModule('对话')
    const discardModal1 = await screen.findByRole('dialog', { name: '放弃未保存的修改' })
    fireEvent.click(within(discardModal1).getByRole('button', { name: '继续编辑' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '放弃未保存的修改' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { level: 2, name: '平台项目' })).toBeInTheDocument()

    goToModule('对话')
    const discardModal2 = await screen.findByRole('dialog', { name: '放弃未保存的修改' })
    fireEvent.click(within(discardModal2).getByRole('button', { name: '放弃修改并离开' }))
    expect(await screen.findByRole('heading', { name: '对话即控制台' })).toBeInTheDocument()
  })
})

describe('身份切换（ADR 002 §2.4）', () => {
  it('退出登录清空工作台状态：账号里的经历不会带进游客态', async () => {
    const group = { id: 10, user_id: 1, name: '账号专属经历', type: 'project' as const, organization: null, start_date: null, end_date: null, description: null, archived: false, created_at: '', updated_at: '' }
    mocked.login.mockResolvedValue({ token: 'token', user: { id: 1, email: 'privacy@example.com' } })
    mocked.logout.mockResolvedValue(undefined as any)
    mocked.experienceGroups.mockImplementation(async (token) => (token === GUEST_TOKEN ? [] : [group]))
    mocked.workContents.mockResolvedValue([])

    await loginAs('privacy@example.com')
    sessionStorage.setItem('resume-active-conversation-id', '101')
    goToModule('经历内容')

    await waitFor(() => expect(screen.getByText('账号专属经历')).toBeInTheDocument())
    fireEvent.click(screen.getByText('账号专属经历'))
    await waitFor(() => expect(screen.getByRole('button', { name: '返回经历内容' })).toBeInTheDocument())

    const menu = openUserMenu()
    fireEvent.click(within(menu).getByRole('menuitem', { name: '退出登录' }))

    // 退出后回到游客对话页，清空激活对话记忆，切至经历内容也看不到原账号专属经历
    await waitFor(() => expect(screen.getByRole('region', { name: '登录后使用 Agent 对话' })).toBeInTheDocument())
    expect(sessionStorage.getItem('resume-active-conversation-id')).toBeNull()
    goToModule('经历内容')
    expect(await screen.findByText('示例内容 · 只读')).toBeInTheDocument()
    expect(screen.queryByText('账号专属经历')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '返回经历内容' })).not.toBeInTheDocument()
  })
})

import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Briefcase, FileText, LayoutDashboard, MessageSquare } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell, type AppNavItem } from './AppShell'
import { GUEST_SESSION, type Session } from '../session'
import { restoreMatchMedia, stubViewportWidth } from '../test/matchMedia'

const mockSession: Session = {
  token: 'test-token',
  user: { id: 1, email: 'user@example.com' }
}

const makeNavItems = (activeId = 'conversation', onSelect = vi.fn()): AppNavItem[] => [
  {
    id: 'conversation',
    label: '对话',
    icon: <MessageSquare size={15} />,
    active: activeId === 'conversation',
    onSelect: () => onSelect('conversation')
  },
  {
    id: 'dashboard',
    label: '工作台概览',
    icon: <LayoutDashboard size={15} />,
    active: activeId === 'dashboard',
    onSelect: () => onSelect('dashboard')
  },
  {
    id: 'experiences',
    label: '经历内容',
    icon: <Briefcase size={15} />,
    active: activeId === 'experiences',
    onSelect: () => onSelect('experiences')
  },
  {
    id: 'plans',
    label: '简历方案',
    icon: <FileText size={15} />,
    active: activeId === 'plans',
    onSelect: () => onSelect('plans')
  }
]

beforeEach(() => vi.resetAllMocks())
afterEach(() => {
  restoreMatchMedia()
  cleanup()
})

describe('AppShell 全局顶栏导航', () => {
  it('渲染品牌标识与四个顶栏页签导航，无旧左侧全局导航残留', () => {
    const onSelect = vi.fn()
    const { container } = render(
      <AppShell session={mockSession} onLogout={vi.fn()} navigationItems={makeNavItems('conversation', onSelect)}>
        <div>主内容</div>
      </AppShell>
    )

    expect(screen.getByText('简历工作台')).toBeInTheDocument()
    expect(container.querySelector('.app-brand-mark svg[data-brand-mark="plain"]')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: '主导航' })
    expect(within(nav).getByRole('button', { name: '对话' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('button', { name: '工作台概览' })).not.toHaveAttribute('aria-current')
    expect(within(nav).getByRole('button', { name: '经历内容' })).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: '简历方案' })).toBeInTheDocument()

    // 旧左侧全局导航与侧栏折叠开关已退役
    expect(screen.queryByRole('complementary', { name: '主导航' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '收起侧栏' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '展开侧栏' })).not.toBeInTheDocument()
    // 模型选择与主题开关不常驻顶栏
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: '深色模式' })).not.toBeInTheDocument()

    fireEvent.click(within(nav).getByRole('button', { name: '经历内容' }))
    expect(onSelect).toHaveBeenCalledWith('experiences')
  })
})

describe('AppShell 右上角用户头像浮窗菜单', () => {
  it('已登录态点击头像弹出菜单，包含邮箱、无重复文案深色开关、设置入口与退出登录', () => {
    const onLogout = vi.fn()
    const onOpenSettings = vi.fn()
    render(
      <AppShell
        session={mockSession}
        onLogout={onLogout}
        onOpenSettings={onOpenSettings}
        navigationItems={makeNavItems()}
      >
        <div>主内容</div>
      </AppShell>
    )

    const avatarBtn = screen.getByRole('button', { name: '账号与设置' })
    expect(avatarBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(avatarBtn)

    const menu = screen.getByRole('menu', { name: '用户菜单' })
    expect(avatarBtn).toHaveAttribute('aria-expanded', 'true')
    expect(within(menu).getByText('个人职业工作台')).toBeInTheDocument()
    expect(within(menu).getByText('user@example.com')).toBeInTheDocument()
    // 主题开关只保留单一「深色模式」文案，不重复文字
    expect(within(menu).getAllByText('深色模式')).toHaveLength(1)
    expect(within(menu).getByRole('switch', { name: '深色模式' })).toBeInTheDocument()

    fireEvent.click(within(menu).getByRole('menuitem', { name: '设置' }))
    expect(onOpenSettings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu', { name: '用户菜单' })).not.toBeInTheDocument()

    fireEvent.click(avatarBtn)
    fireEvent.click(within(screen.getByRole('menu', { name: '用户菜单' })).getByRole('menuitem', { name: '退出登录' }))
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('游客态头像浮窗展示未登录只读标识与登录入口，不显示退出登录', () => {
    const onRequestAuth = vi.fn()
    render(
      <AppShell
        session={GUEST_SESSION}
        onRequestAuth={onRequestAuth}
        navigationItems={makeNavItems()}
      >
        <div>主内容</div>
      </AppShell>
    )

    fireEvent.click(screen.getByRole('button', { name: '账号与设置' }))
    const menu = screen.getByRole('menu', { name: '用户菜单' })
    expect(within(menu).getByText('游客工作台')).toBeInTheDocument()
    expect(within(menu).getByText('未登录 · 示例只读')).toBeInTheDocument()
    expect(within(menu).queryByRole('menuitem', { name: '退出登录' })).not.toBeInTheDocument()

    fireEvent.click(within(menu).getByRole('menuitem', { name: '登录 / 注册' }))
    expect(onRequestAuth).toHaveBeenCalledOnce()
  })

  it('按 Escape 或点击外部区域可关闭头像浮窗', () => {
    render(
      <AppShell session={mockSession} onLogout={vi.fn()} navigationItems={makeNavItems()}>
        <div>主内容</div>
      </AppShell>
    )

    fireEvent.click(screen.getByRole('button', { name: '账号与设置' }))
    expect(screen.getByRole('menu', { name: '用户菜单' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: '用户菜单' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '账号与设置' }))
    expect(screen.getByRole('menu', { name: '用户菜单' })).toBeInTheDocument()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu', { name: '用户菜单' })).not.toBeInTheDocument()
  })
})

describe('AppShell 形态切换（conversation / hub / workspace / focus）', () => {
  it('默认处于 conversation 形态', () => {
    const { container } = render(
      <AppShell session={mockSession} onLogout={vi.fn()} navigationItems={makeNavItems()}>
        <div>主内容</div>
      </AppShell>
    )

    expect(container.querySelector('.app-shell')).toHaveClass('app-shell--conversation')
    expect(container.querySelector('.app-main')).toHaveClass('app-main--conversation')
  })

  it('hub 与 workspace 形态使用对应外壳类，全宽渲染内容区', () => {
    const { container, rerender } = render(
      <AppShell session={mockSession} onLogout={vi.fn()} mode="hub" navigationItems={makeNavItems('experiences')}>
        <div>主内容</div>
      </AppShell>
    )
    expect(container.querySelector('.app-shell')).toHaveClass('app-shell--hub')
    expect(container.querySelector('.app-main')).toHaveClass('app-main--hub')

    rerender(
      <AppShell session={mockSession} onLogout={vi.fn()} mode="workspace" navigationItems={makeNavItems('experiences')}>
        <div>主内容</div>
      </AppShell>
    )
    expect(container.querySelector('.app-shell')).toHaveClass('app-shell--workspace')
    expect(container.querySelector('.app-main')).toHaveClass('app-main--workspace')
  })

  it('专注形态（isFocusOpen）保留全局顶栏并锁住内容区剩余高度', () => {
    const { container } = render(
      <AppShell
        session={mockSession}
        onLogout={vi.fn()}
        mode="workspace"
        isFocusOpen
        navigationItems={makeNavItems('experiences')}
      >
        <div>主内容</div>
      </AppShell>
    )

    expect(screen.getByText('简历工作台')).toBeInTheDocument()
    expect(container.querySelector('.app-shell')).toHaveClass('app-shell--focus')
    expect(container.querySelector('.app-main')).toHaveClass('app-main--focus')
  })
})

describe('AppShell 窄屏响应式（ADR 006：640px 分界）', () => {
  it('窗口 641px：顶栏直接展示四个导航页签，不出现菜单抽屉按钮', () => {
    stubViewportWidth(641)
    render(
      <AppShell session={mockSession} onLogout={vi.fn()} navigationItems={makeNavItems()}>
        <div>主内容</div>
      </AppShell>
    )

    expect(screen.queryByRole('button', { name: '打开导航菜单' })).not.toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument()
  })

  it('窗口 ≤640px：隐藏顶栏页签并收敛至菜单抽屉，点导航项 / 关闭 / Esc 收起，变宽自动收起', () => {
    const onSelect = vi.fn()
    const viewport = stubViewportWidth(390)
    render(
      <AppShell session={mockSession} onLogout={vi.fn()} navigationItems={makeNavItems('conversation', onSelect)}>
        <div>主内容</div>
      </AppShell>
    )

    const drawer = screen.getByLabelText('导航菜单抽屉')
    expect(drawer).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByRole('navigation', { name: '主导航' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }))
    expect(drawer).toHaveClass('app-nav-drawer--open')
    expect(drawer).not.toHaveAttribute('aria-hidden')

    const drawerNav = within(drawer).getByRole('navigation', { name: '主导航' })
    fireEvent.click(within(drawerNav).getByRole('button', { name: '简历方案' }))
    expect(onSelect).toHaveBeenCalledWith('plans')
    expect(drawer).not.toHaveClass('app-nav-drawer--open')

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }))
    expect(drawer).toHaveClass('app-nav-drawer--open')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(drawer).not.toHaveClass('app-nav-drawer--open')

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }))
    fireEvent.click(within(drawer).getByRole('button', { name: '关闭导航菜单' }))
    expect(drawer).not.toHaveClass('app-nav-drawer--open')

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }))
    expect(drawer).toHaveClass('app-nav-drawer--open')
    act(() => viewport.set(1024))
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument()
    expect(screen.queryByLabelText('导航菜单抽屉')).not.toBeInTheDocument()
  })
})

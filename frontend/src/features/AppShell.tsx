import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { Button, CloseIcon } from '@heroui/react'
import { FileText } from 'lucide-react'
import type { Session } from '../session'
import { GlobalTopbar, type AppNavItem } from './GlobalTopbar'

export type { AppNavItem } from './GlobalTopbar'

/**
 * 外壳形态（ADR 011 + 04k）：
 * - `conversation`：顶栏 + 对话工作台（左对话历史占位 + 右主对话区，仅对话页出现左侧栏）
 * - `hub`：顶栏 + 全宽内容区（工作台概览 / 经历内容列表 / 简历方案列表）
 * - `workspace`：顶栏 + 全宽内容区（经历画布 / 简历方案编辑器 / 展开专注）
 */
export type AppShellMode = 'conversation' | 'hub' | 'workspace'

/**
 * 窄屏导航分界（ADR 010）：
 * 窗口 `≤ 640px` 时顶栏自动收敛一级导航至顶栏菜单抽屉；
 * `> 640px` 时直接在顶栏展示全部全高带图标页签。
 */
const COMPACT_NAV_MEDIA_QUERY = '(max-width: 640px)'

function useMediaQuery(query: string): boolean {
  const read = () => (typeof window === 'undefined' ? false : window.matchMedia(query).matches)
  const [matches, setMatches] = useState(read)

  useEffect(() => {
    const list = window.matchMedia(query)
    const sync = () => setMatches(list.matches)
    sync()
    list.addEventListener('change', sync)
    return () => list.removeEventListener('change', sync)
  }, [query])

  return matches
}

type Props = {
  session: Session
  /** 已登录态退出登录；游客态不传 */
  onLogout?: () => void
  /** 游客态的登录入口 */
  onRequestAuth?: () => void
  /** 头像浮窗内的设置入口占位回调 */
  onOpenSettings?: () => void
  children: ReactNode
  mode?: AppShellMode
  /** 展开专注（04k）：锁住顶栏以下剩余高度，页面级不滚动、写作区内部滚动 */
  isFocusOpen?: boolean
  navigationItems?: AppNavItem[]
}

export function AppShell({
  session,
  onLogout,
  onRequestAuth,
  onOpenSettings,
  children,
  mode = 'conversation',
  isFocusOpen = false,
  navigationItems = []
}: Props) {
  const isCompactNav = useMediaQuery(COMPACT_NAV_MEDIA_QUERY)
  const [isNavDrawerOpen, setIsNavDrawerOpen] = useState(false)
  const closeNavDrawer = useCallback(() => setIsNavDrawerOpen(false), [])
  const isDrawerOpen = isCompactNav && isNavDrawerOpen

  useEffect(() => {
    if (!isCompactNav) setIsNavDrawerOpen(false)
  }, [isCompactNav])

  useEffect(() => {
    if (!isDrawerOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsNavDrawerOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isDrawerOpen])

  const shellLayoutClass = isFocusOpen
    ? 'app-shell--focus'
    : mode === 'conversation'
      ? 'app-shell--conversation'
      : mode === 'workspace'
        ? 'app-shell--workspace'
        : 'app-shell--hub'

  const mainClass = isFocusOpen
    ? 'app-main--focus'
    : mode === 'conversation'
      ? 'app-main--conversation'
      : mode === 'workspace'
        ? 'app-main--workspace'
        : 'app-main--hub'

  return (
    <div
      className={['app-shell', shellLayoutClass, isCompactNav ? 'app-shell--compact-nav' : '']
        .filter(Boolean)
        .join(' ')}
    >
      <GlobalTopbar
        session={session}
        navigationItems={navigationItems}
        isCompactNav={isCompactNav}
        isNavDrawerOpen={isDrawerOpen}
        onOpenNavDrawer={() => setIsNavDrawerOpen(true)}
        onOpenSettings={onOpenSettings}
        onLogout={onLogout}
        onRequestAuth={onRequestAuth}
      />

      {isCompactNav && (
        <>
          {isDrawerOpen && (
            <div className="app-nav-scrim" aria-hidden="true" onClick={closeNavDrawer} />
          )}
          <aside
            id="app-navigation-drawer"
            aria-label="导航菜单抽屉"
            aria-hidden={!isDrawerOpen ? true : undefined}
            inert={!isDrawerOpen ? true : undefined}
            className={['app-nav-drawer', isDrawerOpen ? 'app-nav-drawer--open' : '']
              .filter(Boolean)
              .join(' ')}
          >
            <div className="app-nav-drawer-header">
              <div className="app-brand">
                <span className="app-brand-mark" aria-hidden="true">
                  <FileText size={15} strokeWidth={2.2} />
                </span>
                <span className="app-brand-name">简历工作台</span>
              </div>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭导航菜单"
                onPress={closeNavDrawer}
              >
                <CloseIcon width={16} height={16} aria-hidden="true" />
              </Button>
            </div>

            <nav role="navigation" aria-label="主导航" className="app-nav-drawer-list">
              {navigationItems.map((item) => (
                <Button
                  key={item.id}
                  variant={item.active ? 'secondary' : 'ghost'}
                  fullWidth
                  className="app-nav-drawer-item"
                  aria-current={item.active ? 'page' : undefined}
                  onPress={() => {
                    closeNavDrawer()
                    item.onSelect()
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Button>
              ))}
            </nav>
          </aside>
        </>
      )}

      <main className={`app-main ${mainClass}`}>{children}</main>
    </div>
  )
}

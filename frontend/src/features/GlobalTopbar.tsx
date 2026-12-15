import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@heroui/react'
import { LogIn, LogOut, Menu, Moon, Settings, User } from 'lucide-react'
import { BrandMark } from '../components/ui/BrandMark'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { isGuestSession, type Session } from '../session'

export type AppNavItem = {
  id: string
  label: string
  icon: ReactNode
  active?: boolean
  onSelect: () => void
}

type GlobalTopbarProps = {
  session: Session
  navigationItems: AppNavItem[]
  isCompactNav: boolean
  isNavDrawerOpen: boolean
  onOpenNavDrawer: () => void
  onOpenSettings?: () => void
  onLogout?: () => void
  onRequestAuth?: () => void
}

export function GlobalTopbar({
  session,
  navigationItems,
  isCompactNav,
  isNavDrawerOpen,
  onOpenNavDrawer,
  onOpenSettings,
  onLogout,
  onRequestAuth
}: GlobalTopbarProps) {
  const isGuest = isGuestSession(session)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!userMenuOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setUserMenuOpen(false)
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [userMenuOpen])

  const identityTitle = isGuest ? '游客工作台' : '个人职业工作台'
  const identityDetail = isGuest ? '未登录 · 示例只读' : session.user.email

  return (
    <header className="app-topbar">
      <div className="app-topbar-start">
        {isCompactNav && (
          <Button
            isIconOnly
            variant="ghost"
            className="app-topbar-menu-btn"
            aria-label="打开导航菜单"
            aria-expanded={isNavDrawerOpen}
            aria-controls="app-navigation-drawer"
            onPress={onOpenNavDrawer}
          >
            <Menu size={18} aria-hidden="true" />
          </Button>
        )}

        <div className="app-brand">
          <span className="app-brand-mark" aria-hidden="true">
            <BrandMark size={28} />
          </span>
          <span className="app-brand-name">简历工作台</span>
        </div>

        {!isCompactNav && navigationItems.length > 0 && (
          <>
            <span className="app-topbar-divider" aria-hidden="true" />
            <nav className="app-topbar-nav" aria-label="主导航">
              {navigationItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={['app-topbar-tab', item.active ? 'is-active' : ''].filter(Boolean).join(' ')}
                  aria-current={item.active ? 'page' : undefined}
                  onClick={item.onSelect}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </>
        )}
      </div>

      <div className="app-topbar-end">
        <div className="app-user-menu" ref={userMenuRef}>
          <button
            type="button"
            className={['app-topbar-avatar', userMenuOpen ? 'is-open' : ''].filter(Boolean).join(' ')}
            aria-label="账号与设置"
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            onClick={() => setUserMenuOpen((open) => !open)}
          >
            <User size={15} aria-hidden="true" />
          </button>

          {userMenuOpen && (
            <div className="app-user-popover" role="menu" aria-label="用户菜单">
              <div className="app-user-profile">
                <span className="app-user-profile-avatar" aria-hidden="true">
                  <User size={16} />
                </span>
                <div className="app-user-profile-meta">
                  <span className="app-user-profile-name">{identityTitle}</span>
                  <span className="app-user-profile-email">{identityDetail}</span>
                </div>
              </div>

              <div className="app-user-popover-sep" />

              <div className="app-user-popover-theme">
                <span className="app-user-popover-theme-label">
                  <Moon size={15} aria-hidden="true" />
                  <span>深色模式</span>
                </span>
                <ThemeToggle showLabel={false} />
              </div>

              <button
                type="button"
                className="app-user-popover-item"
                role="menuitem"
                onClick={() => {
                  setUserMenuOpen(false)
                  onOpenSettings?.()
                }}
              >
                <Settings size={15} aria-hidden="true" />
                <span>设置</span>
              </button>

              <div className="app-user-popover-sep" />

              {isGuest ? (
                <button
                  type="button"
                  className="app-user-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setUserMenuOpen(false)
                    onRequestAuth?.()
                  }}
                >
                  <LogIn size={15} aria-hidden="true" />
                  <span>登录 / 注册</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="app-user-popover-item is-danger"
                  role="menuitem"
                  onClick={() => {
                    setUserMenuOpen(false)
                    onLogout?.()
                  }}
                >
                  <LogOut size={15} aria-hidden="true" />
                  <span>退出登录</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

export interface SidebarCollapseRailProps {
  /** 侧栏所在方向：left（左侧栏，如对话历史）或 right（右侧栏，如 Zen 简历亮点） */
  side: 'left' | 'right'
  isCollapsed: boolean
  controlsId: string
  expandLabel: string
  collapseLabel: string
  onToggle: () => void
  className?: string
}

/**
 * 桌面端极简折角竖条折叠把手（对话历史侧栏与 Zen 简历亮点栏共用）。
 */
export function SidebarCollapseRail({
  side,
  isCollapsed,
  controlsId,
  expandLabel,
  collapseLabel,
  onToggle,
  className = ''
}: SidebarCollapseRailProps) {
  const label = isCollapsed ? expandLabel : collapseLabel

  return (
    <button
      type="button"
      className={[
        'sidebar-collapse-rail',
        `sidebar-collapse-rail--${side}`,
        isCollapsed ? 'sidebar-collapse-rail--collapsed' : '',
        className
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={label}
      aria-controls={controlsId}
      aria-expanded={!isCollapsed}
      onClick={onToggle}
    >
      <span className="sidebar-collapse-rail-pill" aria-hidden="true">
        <span className="sidebar-collapse-rail-bar sidebar-collapse-rail-bar--top" />
        <span className="sidebar-collapse-rail-bar sidebar-collapse-rail-bar--bottom" />
      </span>
      <span className="sidebar-collapse-rail-tooltip" aria-hidden="true">
        {label}
      </span>
    </button>
  )
}

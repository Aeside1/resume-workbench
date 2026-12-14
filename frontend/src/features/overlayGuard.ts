const OVERLAY_ROLE_SELECTOR = '[role="dialog"], [role="listbox"]'
const OVERLAY_TARGET_SELECTOR = `${OVERLAY_ROLE_SELECTOR}, [data-slot="popover-content"]`

/**
 * 判断事件目标是否落在弹窗或下拉浮层内（如 HeroUI Select.Popover / Modal）。
 */
export function isOverlayElement(target: EventTarget | null): boolean {
  return !!(target instanceof Element && target.closest(OVERLAY_TARGET_SELECTOR))
}

/**
 * 判断当前页面是否存在真正可见的模态对话框或下拉列表浮层（如确认框、HeroUI Select Popover）。
 * 过滤掉隐藏或正在退场的节点，避免已关闭的残余 DOM 误阻断 Esc 快捷键。
 */
export function hasVisibleOverlay(): boolean {
  const overlays = document.querySelectorAll(OVERLAY_ROLE_SELECTOR)
  for (const el of overlays) {
    if (el.closest('[hidden], [aria-hidden="true"], [data-exiting="true"]')) {
      continue
    }
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') {
      continue
    }
    return true
  }
  return false
}

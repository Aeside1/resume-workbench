import { useId } from 'react'

/**
 * 品牌标识「流光连韵 W」的主笔画闭合路径（viewBox 0 0 128 128）。
 *
 * 造型与色阶规格见 `docs/adr/009-brand-identity-and-mark-system.md`：
 * - 单笔连贯、微倾右扬、具现代书法提按粗细韵律的 W（Resume Workbench）；
 * - 站内默认无框（`variant="plain"`），仅浏览器 Favicon 等独立载体使用白盾（`variant="shield"`）。
 */
export const BRAND_MARK_PATH =
  'M 14.5 52.8 C 12.8 52.2 13.4 49.6 15.5 48.2 C 21.8 44 28.5 40.2 33.2 41.2 C 37.5 42.2 38.2 47.2 37.8 55.5 C 37.2 66.5 36.8 77.8 38.2 84.5 C 38.9 87.5 41 87.6 42.8 84.5 C 50.8 70.5 59.8 52.5 67.2 42.2 C 71.8 35.8 79.2 37.2 79 46.2 C 78.8 55.2 77.8 67.5 78.8 74.8 C 79.3 78.2 81.5 78.5 83.8 75.2 C 94.5 60 104.5 41.5 115.2 25.5 C 116.6 23.4 119 24.8 117.6 27.4 C 109.2 43.8 98.5 69 87.8 86.2 C 80.5 98 70.2 97.2 67.6 86 C 65.6 77.2 66.5 64 67.8 53.5 C 61.2 64.5 51.8 84.2 44.8 95.8 C 37.2 108.2 26.8 106.8 24.4 94.2 C 22.4 83.5 23.6 66 23.8 56.2 C 23.9 52.5 22.2 51.8 19.2 52.6 C 17.2 53.2 15.6 53.2 14.5 52.8 Z'

export type BrandMarkProps = {
  /** 图标渲染尺寸（像素），默认 28 */
  size?: number
  /**
   * 载体形态：
   * - `plain`：站内默认无框纯标（顶栏、抽屉、认证页）
   * - `shield`：带纯白圆角方盾底板（适用于独立应用图标或外部预览场景）
   */
  variant?: 'plain' | 'shield'
  className?: string
}

/**
 * 简历工作台统一品牌标识组件。
 *
 * 使用 React `useId()` 为每个实例生成独立 `<linearGradient>` ID，
 * 避免顶栏与移动端抽屉同时挂载时发生 SVG 渐变引用冲突。
 */
export function BrandMark({ size = 28, variant = 'plain', className }: BrandMarkProps) {
  const gradientId = useId()
  const isShield = variant === 'shield'
  const glyphTransform = isShield
    ? 'translate(8, 9) scale(0.86) translate(-2, 0)'
    : 'translate(-2, 0)'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className={className}
      data-brand-mark={variant}
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="22"
          y1="92"
          x2="102"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="var(--brand-mark-stop-1, #10E4B2)" />
          <stop offset="28%" stopColor="var(--brand-mark-stop-2, #38BDF8)" />
          <stop offset="60%" stopColor="var(--brand-mark-stop-3, #7C3AED)" />
          <stop offset="100%" stopColor="var(--brand-mark-stop-4, #D946EF)" />
        </linearGradient>
      </defs>
      {isShield && (
        <>
          <rect x="2" y="2" width="124" height="124" rx="28" fill="var(--brand-mark-shield-bg, #FFFFFF)" />
          <rect
            x="2.75"
            y="2.75"
            width="122.5"
            height="122.5"
            rx="27.25"
            stroke="var(--brand-mark-shield-border, #E2E8F0)"
            strokeWidth="1.5"
          />
        </>
      )}
      <g transform={glyphTransform}>
        <path d={BRAND_MARK_PATH} fill={`url(#${gradientId})`} />
      </g>
    </svg>
  )
}

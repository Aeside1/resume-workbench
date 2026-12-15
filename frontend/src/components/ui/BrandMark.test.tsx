import '@testing-library/jest-dom/vitest'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BRAND_MARK_PATH, BrandMark } from './BrandMark'

afterEach(cleanup)

describe('BrandMark 统一品牌标识（ADR 009）', () => {
  it('默认以无框纯标（plain）渲染单路径流光渐变 W，不渲染白盾底板', () => {
    const { container } = render(<BrandMark size={28} />)
    const svg = container.querySelector('svg[data-brand-mark="plain"]')
    expect(svg).toBeInTheDocument()
    expect(svg).toHaveAttribute('width', '28')
    expect(svg).toHaveAttribute('height', '28')
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg?.querySelectorAll('rect')).toHaveLength(0)

    const stops = Array.from(svg?.querySelectorAll('linearGradient stop') ?? [])
    expect(stops).toHaveLength(4)
    expect(stops.map(stop => stop.getAttribute('offset'))).toEqual(['0%', '28%', '60%', '100%'])
    expect(stops.map(stop => stop.getAttribute('stop-color'))).toEqual([
      'var(--brand-mark-stop-1, #10E4B2)',
      'var(--brand-mark-stop-2, #38BDF8)',
      'var(--brand-mark-stop-3, #7C3AED)',
      'var(--brand-mark-stop-4, #D946EF)'
    ])

    const path = svg?.querySelector('path')
    expect(path).toHaveAttribute('d', BRAND_MARK_PATH)
  })

  it('shield 形态渲染纯白圆角方盾与边框，适用于独立载体场景', () => {
    const { container } = render(<BrandMark size={36} variant="shield" />)
    const svg = container.querySelector('svg[data-brand-mark="shield"]')
    expect(svg).toBeInTheDocument()
    expect(svg?.querySelectorAll('rect')).toHaveLength(2)
  })

  it('多个 BrandMark 同时挂载时生成彼此独立的渐变 ID，防止跨容器引用冲突', () => {
    const { container } = render(
      <>
        <BrandMark size={28} />
        <BrandMark size={36} />
      </>
    )
    const gradients = Array.from(container.querySelectorAll('linearGradient'))
    expect(gradients).toHaveLength(2)
    expect(gradients[0].id).toBeTruthy()
    expect(gradients[1].id).toBeTruthy()
    expect(gradients[0].id).not.toBe(gradients[1].id)

    const paths = Array.from(container.querySelectorAll('path'))
    expect(paths[0]).toHaveAttribute('fill', `url(#${gradients[0].id})`)
    expect(paths[1]).toHaveAttribute('fill', `url(#${gradients[1].id})`)
  })
})

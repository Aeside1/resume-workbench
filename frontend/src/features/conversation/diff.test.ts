import { describe, expect, it } from 'vitest'
import { buildWindows, diffBlocks, diffChars, splitBlocks, type BlockOp } from './diff'

describe('diff 纯函数模块（切口 5）', () => {
  describe('splitBlocks 顶层块切分', () => {
    it('将标题块与其紧邻的首个非标题内容块归组，避免悬空标题', () => {
      const md = [
        '## 背景',
        '',
        '财务每天人工核对账单。',
        '',
        '## 实现要点',
        '',
        '- 拉取渠道文件',
        '- 按订单号匹配'
      ].join('\n')

      const blocks = splitBlocks(md)
      expect(blocks).toEqual([
        '## 背景\n\n财务每天人工核对账单。',
        '## 实现要点\n\n- 拉取渠道文件\n- 按订单号匹配'
      ])
    })

    it('保护内部包含空行的代码块（fence）与多行列表不被切碎', () => {
      const md = [
        '```ts',
        'function reconcile() {',
        '',
        '  return true',
        '}',
        '```',
        '',
        '- 第一条任务',
        '',
        '  第一条补充段落',
        '',
        '- 第二条任务'
      ].join('\n')

      const blocks = splitBlocks(md)
      expect(blocks).toHaveLength(2)
      expect(blocks[0]).toContain('return true')
      expect(blocks[1]).toContain('第一条补充段落')
      expect(blocks[1]).toContain('第二条任务')
    })
  })

  describe('diffBlocks 锚点对齐与相似度配对', () => {
    it('相似段落配对为 modify，完全无关段落拆为 delete + insert 不左右错行', () => {
      const before = [
        '## 背景\n\n财务每日手工核对账单。',
        '## 方案\n\n开发支付对账工具，目前支持 2 种渠道。',
        '## 备注\n\n后续接入退款流水。'
      ]
      const after = [
        '## 背景\n\n财务每日手工核对账单。',
        '## 方案\n\n开发支付对账规则引擎，目前支持 6 种支付渠道并自动告警。',
        '## 备注\n\n后续接入退款流水。'
      ]

      const ops = diffBlocks(before, after)
      expect(ops.map((op) => op.kind)).toEqual(['equal', 'modify', 'equal'])

      // 完全无关的旧段与新段（Dice < 0.3）不应强行配成 modify
      const unrelatedOps = diffBlocks(
        ['旧段：清理历史临时脚本与测试数据表'],
        ['新段：重构分布式事务补偿任务与监控大盘']
      )
      expect(unrelatedOps.map((op) => op.kind)).toEqual(['delete', 'insert'])
    })
  })

  describe('diffChars 字符级差异与短相同片段合并', () => {
    it('准确输出增删高亮，并把夹在改动间 1~2 字符的碎相同片段合并为整段对比', () => {
      const segs = diffChars(
        '重构订单查询链路，将接口 P99 降至 120ms。',
        '重构订单查询链路，将订单接口 P99 从 800ms 降至 120ms。'
      )
      expect(segs.some((s) => s.type === 'ins' && s.text.includes('800ms'))).toBe(true)

      // 夹在两次改动中间的单个连接字（「将」「在」等短片段）不应切得过于零碎
      const merged = diffChars('A1B2C', 'X1Y2Z')
      const eqTexts = merged.filter((s) => s.type === 'eq').map((s) => s.text)
      expect(eqTexts).toEqual([])
      expect(merged).toEqual([
        { type: 'del', text: 'A1B2C' },
        { type: 'ins', text: 'X1Y2Z' }
      ])
    })
  })

  describe('buildWindows 上下文窗口与 >=2 块折叠边界', () => {
    const eq = (n: number): BlockOp => ({ kind: 'equal', text: `第 ${n} 段` })
    const mod = (n: number): BlockOp => ({
      kind: 'modify',
      before: `旧 ${n}`,
      after: `新 ${n}`,
      afterIndex: n
    })

    it('全文 <= 4 块或无改动时直接全显不折叠', () => {
      const shortOps = [eq(0), eq(1), mod(2), eq(3)]
      expect(buildWindows(shortOps, 1, new Set())).toEqual([
        { kind: 'op', index: 0 },
        { kind: 'op', index: 1 },
        { kind: 'op', index: 2 },
        { kind: 'op', index: 3 }
      ])

      const allEqual = [eq(0), eq(1), eq(2), eq(3), eq(4), eq(5)]
      expect(buildWindows(allEqual, 1, new Set()).every((item) => item.kind === 'op')).toBe(true)
    })

    it('前后各保留 1 块上下文；窗口外单块未改间隔直接并入，连续 >= 2 块才折叠且可展开', () => {
      // index 3 改动 -> 可见 [2,3,4]
      // index 0..1 共 2 块不可见 -> 折叠 gap(0, 1)
      // index 7 改动 -> 可见 [6,7,8]
      // 中间 index 5 仅 1 块不可见 -> 直接并入显示不折叠！
      // 末尾 index 9..11 共 3 块不可见 -> 折叠 gap(9, 11)
      const ops: BlockOp[] = [
        eq(0),
        eq(1),
        eq(2),
        mod(3),
        eq(4),
        eq(5),
        eq(6),
        mod(7),
        eq(8),
        eq(9),
        eq(10),
        eq(11)
      ]

      const collapsed = buildWindows(ops, 1, new Set())
      expect(collapsed).toEqual([
        { kind: 'gap', from: 0, to: 1 },
        { kind: 'op', index: 2 },
        { kind: 'op', index: 3 },
        { kind: 'op', index: 4 },
        { kind: 'op', index: 5 },
        { kind: 'op', index: 6 },
        { kind: 'op', index: 7 },
        { kind: 'op', index: 8 },
        { kind: 'gap', from: 9, to: 11 }
      ])

      // 展开 gap(0, 1) 后无缝融入正文
      const expandedFirst = buildWindows(ops, 1, new Set(['0-1']))
      expect(expandedFirst.slice(0, 3)).toEqual([
        { kind: 'op', index: 0 },
        { kind: 'op', index: 1 },
        { kind: 'op', index: 2 }
      ])
      expect(expandedFirst.at(-1)).toEqual({ kind: 'gap', from: 9, to: 11 })
    })
  })
})

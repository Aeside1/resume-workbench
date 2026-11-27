/**
 * Markdown 块级 + 字符级 Diff 与简化上下文折叠纯函数模块（零组件耦合）。
 *
 * - 块切分：使用 markdown-it 解析顶层块（保护 fence 代码块与多行列表不被切碎），
 *   并将标题与紧邻首块自动归组，避免悬空标题。
 * - 块级对齐：精确相等块作锚点，锚点之间按双字符 multiset Dice 相似度（>= 0.30）
 *   保序 DP 配对为修改，其余拆分为纯删除 / 纯新增，防止无关段落左右错行。
 * - 字符级高亮：对修改块做码点级 LCS，并合并夹在改动间 1~2 字符的碎相同片段。
 * - 上下文窗口：每处改动前后保留 `context` 块上下文；窗口外连续 >= 2 块未改内容折叠，
 *   单块间隔直接并入，全文 <= 4 块直接全显。
 */
import MarkdownIt from 'markdown-it'

export type Segment = { type: 'eq' | 'del' | 'ins'; text: string }

export type BlockOp =
  | { kind: 'equal'; text: string }
  | { kind: 'modify'; before: string; after: string; afterIndex: number }
  | { kind: 'insert'; after: string; afterIndex: number }
  | { kind: 'delete'; before: string }

export type DisplayItem =
  | { kind: 'op'; index: number }
  | { kind: 'gap'; from: number; to: number }

const blockMd = new MarkdownIt()
const SIMILARITY_THRESHOLD = 0.3
const MIN_FOLD_BLOCKS = 2

/** 用 markdown-it 顶层块切分源码，并将标题与其紧邻的首个非标题内容块合为一块 */
export function splitBlocks(markdown: string): string[] {
  if (!markdown.trim()) return []
  const lines = markdown.split(/\r?\n/)
  const tokens = blockMd.parse(markdown, {})
  const raw: Array<{ isHeading: boolean; text: string }> = []

  for (const token of tokens) {
    if (token.level !== 0 || !token.map) continue
    const [start, end] = token.map
    const text = lines.slice(start, end).join('\n').trim()
    if (!text) continue
    raw.push({ isHeading: token.type === 'heading_open', text })
  }

  const blocks: string[] = []
  for (let i = 0; i < raw.length; i++) {
    if (raw[i].isHeading && i + 1 < raw.length && !raw[i + 1].isHeading) {
      blocks.push(`${raw[i].text}\n\n${raw[i + 1].text}`)
      i++
    } else {
      blocks.push(raw[i].text)
    }
  }
  return blocks
}

function lcsTable<T>(a: T[], b: T[]): number[][] {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  return table
}

/** 双字符 multiset Dice 相似度，判断两块是否为同一段的修改而非无关段落 */
export function blockSimilarity(before: string, after: string): number {
  const cleanA = Array.from(before.replace(/\s+/g, ''))
  const cleanB = Array.from(after.replace(/\s+/g, ''))
  if (!cleanA.length && !cleanB.length) return 1
  if (!cleanA.length || !cleanB.length) return 0
  if (cleanA.length === 1 || cleanB.length === 1) {
    const setB = new Set(cleanB)
    const hits = cleanA.filter((ch) => setB.has(ch)).length
    return (2 * hits) / (cleanA.length + cleanB.length)
  }

  const counts = new Map<string, number>()
  for (let i = 0; i < cleanA.length - 1; i++) {
    const gram = cleanA[i] + cleanA[i + 1]
    counts.set(gram, (counts.get(gram) ?? 0) + 1)
  }

  let intersection = 0
  for (let j = 0; j < cleanB.length - 1; j++) {
    const gram = cleanB[j] + cleanB[j + 1]
    const left = counts.get(gram) ?? 0
    if (left > 0) {
      intersection++
      counts.set(gram, left - 1)
    }
  }
  return (2 * intersection) / (cleanA.length - 1 + cleanB.length - 1)
}

/** 在两个精确锚点之间，按相似度保序配对修改块；不相似的保持为独立删除 / 新增 */
function pairChangedRun(
  deletes: Array<{ text: string }>,
  inserts: Array<{ text: string; afterIndex: number }>
): BlockOp[] {
  const m = deletes.length
  const n = inserts.length
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      const sim = blockSimilarity(deletes[i].text, inserts[j].text)
      const pairScore = sim >= SIMILARITY_THRESHOLD ? sim + dp[i + 1][j + 1] : -1
      dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], pairScore)
    }
  }

  const ops: BlockOp[] = []
  let i = 0
  let j = 0
  while (i < m || j < n) {
    if (i < m && j < n) {
      const sim = blockSimilarity(deletes[i].text, inserts[j].text)
      if (sim >= SIMILARITY_THRESHOLD && Math.abs(dp[i][j] - (sim + dp[i + 1][j + 1])) < 1e-9) {
        ops.push({
          kind: 'modify',
          before: deletes[i].text,
          after: inserts[j].text,
          afterIndex: inserts[j].afterIndex
        })
        i++
        j++
        continue
      }
      if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ kind: 'delete', before: deletes[i].text })
        i++
      } else {
        ops.push({ kind: 'insert', after: inserts[j].text, afterIndex: inserts[j].afterIndex })
        j++
      }
    } else if (i < m) {
      ops.push({ kind: 'delete', before: deletes[i].text })
      i++
    } else {
      ops.push({ kind: 'insert', after: inserts[j].text, afterIndex: inserts[j].afterIndex })
      j++
    }
  }
  return ops
}

export function diffBlocks(before: string[], after: string[]): BlockOp[] {
  const table = lcsTable(before, after)
  const raw: Array<{ kind: 'equal' | 'delete' | 'insert'; text: string; afterIndex: number }> = []
  let i = 0
  let j = 0
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      raw.push({ kind: 'equal', text: before[i], afterIndex: j })
      i++
      j++
    } else if (j < after.length && (i === before.length || table[i][j + 1] >= table[i + 1][j])) {
      raw.push({ kind: 'insert', text: after[j], afterIndex: j })
      j++
    } else {
      raw.push({ kind: 'delete', text: before[i], afterIndex: -1 })
      i++
    }
  }

  const ops: BlockOp[] = []
  let k = 0
  while (k < raw.length) {
    if (raw[k].kind === 'equal') {
      ops.push({ kind: 'equal', text: raw[k].text })
      k++
      continue
    }
    const deletes: Array<{ text: string }> = []
    const inserts: Array<{ text: string; afterIndex: number }> = []
    while (k < raw.length && raw[k].kind !== 'equal') {
      if (raw[k].kind === 'delete') deletes.push({ text: raw[k].text })
      else inserts.push({ text: raw[k].text, afterIndex: raw[k].afterIndex })
      k++
    }
    ops.push(...pairChangedRun(deletes, inserts))
  }
  return ops
}

export function diffChars(before: string, after: string): Segment[] {
  const a = Array.from(before)
  const b = Array.from(after)
  const table = lcsTable(a, b)
  const segments: Segment[] = []
  const push = (type: Segment['type'], ch: string) => {
    const last = segments[segments.length - 1]
    if (last && last.type === type) last.text += ch
    else segments.push({ type, text: ch })
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push('eq', a[i])
      i++
      j++
    } else if (j < b.length && (i === a.length || table[i][j + 1] >= table[i + 1][j])) {
      push('ins', b[j])
      j++
    } else {
      push('del', a[i])
      i++
    }
  }
  return mergeShortEquals(segments)
}

/** 两处改动之间只隔 1~2 个相同字符时并入改动，保证中文与技术术语阅读连贯 */
function mergeShortEquals(segments: Segment[]): Segment[] {
  const result: Segment[] = []
  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx]
    const prev = segments[idx - 1]
    const next = segments[idx + 1]
    if (
      seg.type === 'eq' &&
      Array.from(seg.text).length <= 2 &&
      prev &&
      next &&
      prev.type !== 'eq' &&
      next.type !== 'eq'
    ) {
      result.push({ type: 'del', text: seg.text }, { type: 'ins', text: seg.text })
    } else {
      result.push({ ...seg })
    }
  }
  const ordered: Segment[] = []
  let k = 0
  while (k < result.length) {
    if (result[k].type === 'eq') {
      ordered.push(result[k])
      k++
      continue
    }
    let del = ''
    let ins = ''
    while (k < result.length && result[k].type !== 'eq') {
      if (result[k].type === 'del') del += result[k].text
      else ins += result[k].text
      k++
    }
    if (del) ordered.push({ type: 'del', text: del })
    if (ins) ordered.push({ type: 'ins', text: ins })
  }
  return ordered
}

/** 每处改动带前后各 `context` 块上下文；间隔不足 2 块直接并入显示；展开后无缝融入正文流 */
export function buildWindows(ops: BlockOp[], context: number, expanded: Set<string>): DisplayItem[] {
  if (ops.length <= 4) {
    return ops.map((_, index) => ({ kind: 'op', index }))
  }
  const hasChange = ops.some((op) => op.kind !== 'equal')
  if (!hasChange) {
    return ops.map((_, index) => ({ kind: 'op', index }))
  }

  const visible = new Array<boolean>(ops.length).fill(false)
  ops.forEach((op, index) => {
    if (op.kind === 'equal') return
    for (let k = Math.max(0, index - context); k <= Math.min(ops.length - 1, index + context); k++) {
      visible[k] = true
    }
  })

  const items: DisplayItem[] = []
  let k = 0
  while (k < ops.length) {
    if (visible[k]) {
      items.push({ kind: 'op', index: k })
      k++
      continue
    }
    const from = k
    while (k < ops.length && !visible[k]) k++
    const to = k - 1
    if (to - from + 1 < MIN_FOLD_BLOCKS || expanded.has(`${from}-${to}`)) {
      for (let x = from; x <= to; x++) items.push({ kind: 'op', index: x })
    } else {
      items.push({ kind: 'gap', from, to })
    }
  }
  return items
}

import type { ExperienceContextGroupNode } from './conversationState'

export type SlashTaskPrompt = {
  id: string
  title: string
  description: string
  prompt: string
}

/**
 * 快捷任务提示列表（严格遵循 ADR 009 §3.3：仅作为本轮消息文本任务引导，不切换工具面或路由）
 */
export const SLASH_TASK_PROMPTS: readonly SlashTaskPrompt[] = [
  {
    id: 'import',
    title: '导入已有经历资料',
    description: '上传 .md / .txt 纯文本文件或粘贴旧简历、笔记，由 Agent 查重并分层拆解导入',
    prompt:
      '请阅读我提供的已有经历资料（上传的纯文本文件或下方粘贴内容），先对照我现有的经历资产查重，再按经历分组、具体工作内容、简历亮点的顺序分轮生成确认卡片帮我导入。'
  },
  {
    id: 'highlights',
    title: '提炼简历亮点',
    description: '基于经历与工作内容，生成几版不同侧重的简历亮点',
    prompt: '请基于这段经历与具体工作内容，帮我提炼几版不同侧重的简历亮点（如结果导向、技术深度等）。'
  },
  {
    id: 'structure',
    title: '整理工作内容结构',
    description: '将零散叙述梳理成结构清晰、便于复盘的具体工作内容',
    prompt: '请将我描述的工作细节整理成结构清晰、重点明确的具体工作内容。'
  },
  {
    id: 'interview',
    title: '准备面试讲述',
    description: '围绕背景、方案、难点与结果梳理面试口述要点与追问方向',
    prompt: '请结合这段工作内容，帮我梳理适合面试现场口述的表达要点，以及面试官可能追问的细节方向。'
  },
  {
    id: 'enrich',
    title: '继续完善经历',
    description: '检查已有经历与工作内容的缺失维度并逐个追问补全',
    prompt: '请查看我当前的经历分组与具体工作内容，找出可以进一步补充细节或量化结果的部分并向我追问。'
  }
] as const

export type ComposerTrigger = {
  mode: 'mention' | 'slash'
  query: string
  start: number
  end: number
}

/**
 * 在行首或空白之后检测 `@关键词` 或 `/关键词` 触发词，避免误伤邮箱地址或 URL 路径。
 */
export function detectComposerTrigger(value: string, cursorPos: number): ComposerTrigger | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, value.length))
  const before = value.slice(0, safeCursor)
  const match = before.match(/(?:^|\s)([@/])([^\s@/]*)$/)
  if (!match) return null

  const symbol = match[1]
  const query = match[2] ?? ''
  const symbolIndex = before.lastIndexOf(symbol)
  if (symbolIndex < 0) return null

  return {
    mode: symbol === '@' ? 'mention' : 'slash',
    query,
    start: symbolIndex,
    end: safeCursor
  }
}

/**
 * 选中 `@` 经历后从输入框移除触发词 `@xxx`，保留周围其余自然语言输入。
 */
export function removeTriggerToken(value: string, start: number, end: number): string {
  const before = value.slice(0, start)
  const after = value.slice(end)
  if (!before && !after) return ''
  if (before.endsWith(' ') && after.startsWith(' ')) {
    return `${before}${after.slice(1)}`
  }
  if (!before) return after.replace(/^\s+/, '')
  return `${before}${after}`.replace(/\s{2,}$/, ' ')
}

/**
 * 选中 `/` 快捷任务后，替换触发词或附着到当前草稿文本中。
 */
export function applySlashPrompt(
  value: string,
  prompt: string,
  triggerRange: { start: number; end: number } | null
): string {
  if (triggerRange) {
    const before = value.slice(0, triggerRange.start)
    const after = value.slice(triggerRange.end).trimStart()
    const prefix = before && !/\s$/.test(before) ? `${before} ` : before
    const suffix = after ? `\n${after}` : ''
    return `${prefix}${prompt}${suffix}`
  }

  const trimmed = value.trim()
  if (!trimmed) return prompt
  if (trimmed.includes(prompt)) return value
  return `${prompt}\n${trimmed}`
}

export function filterSlashPrompts(keyword: string): SlashTaskPrompt[] {
  const q = keyword.trim().toLowerCase()
  if (!q) return [...SLASH_TASK_PROMPTS]
  return SLASH_TASK_PROMPTS.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q)
  )
}

export function filterExperienceTree(
  tree: ExperienceContextGroupNode[],
  keyword: string
): ExperienceContextGroupNode[] {
  const q = keyword.trim().toLowerCase()
  if (!q) return tree

  const result: ExperienceContextGroupNode[] = []
  for (const group of tree) {
    if (group.name.toLowerCase().includes(q)) {
      result.push(group)
      continue
    }

    const matchedWorks = []
    for (const work of group.workContents) {
      if (work.title.toLowerCase().includes(q)) {
        matchedWorks.push(work)
        continue
      }
      const matchedHighlights = work.highlights.filter((hl) =>
        hl.label.toLowerCase().includes(q)
      )
      if (matchedHighlights.length > 0) {
        matchedWorks.push({ ...work, highlights: matchedHighlights })
      }
    }

    if (matchedWorks.length > 0) {
      result.push({ ...group, workContents: matchedWorks })
    }
  }
  return result
}

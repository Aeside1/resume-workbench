import MarkdownIt from 'markdown-it'
import markdownItMark from 'markdown-it-mark'
import { common, createLowlight } from 'lowlight'

/** 编辑器可选的常用代码块编程语言（与 lowlight common 集合保持一致） */
export const CODE_BLOCK_LANGUAGES = [
  { id: 'plaintext', label: '纯文本', aliases: ['text', 'txt', 'plain'] },
  { id: 'typescript', label: 'TypeScript', aliases: ['ts', 'tsx'] },
  { id: 'javascript', label: 'JavaScript', aliases: ['js', 'jsx', 'mjs', 'cjs'] },
  { id: 'python', label: 'Python', aliases: ['py'] },
  { id: 'go', label: 'Go', aliases: ['golang'] },
  { id: 'rust', label: 'Rust', aliases: ['rs'] },
  { id: 'java', label: 'Java', aliases: [] },
  { id: 'cpp', label: 'C++', aliases: ['c++', 'cc', 'cxx', 'hpp'] },
  { id: 'c', label: 'C', aliases: ['h'] },
  { id: 'csharp', label: 'C#', aliases: ['cs', 'c#'] },
  { id: 'sql', label: 'SQL', aliases: ['mysql', 'postgresql', 'pgsql', 'sqlite'] },
  { id: 'bash', label: 'Bash / Shell', aliases: ['sh', 'shell', 'zsh'] },
  { id: 'json', label: 'JSON', aliases: [] },
  { id: 'yaml', label: 'YAML', aliases: ['yml'] },
  { id: 'xml', label: 'HTML / XML', aliases: ['html', 'svg'] },
  { id: 'css', label: 'CSS', aliases: ['scss', 'less'] },
  { id: 'markdown', label: 'Markdown', aliases: ['md'] },
  { id: 'diff', label: 'Diff', aliases: ['patch'] },
  { id: 'makefile', label: 'Makefile', aliases: ['make'] }
] as const

/** 将代码块语言标识归一化为预设 id；不在预设中的自定义语言保持小写原样 */
export function normalizeCodeLanguage(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toLowerCase()
  if (!cleaned) return 'plaintext'
  for (const item of CODE_BLOCK_LANGUAGES) {
    if (item.id === cleaned || (item.aliases as readonly string[]).includes(cleaned)) {
      return item.id
    }
  }
  return cleaned
}

/** 获取代码块语言右上角展示文案（纯文本及其别名返回空串不显示标签） */
export function getCodeLanguageDisplayLabel(raw?: string | null): string {
  const normalized = normalizeCodeLanguage(raw)
  if (normalized === 'plaintext') return ''
  const preset = CODE_BLOCK_LANGUAGES.find((item) => item.id === normalized)
  return preset ? preset.label : normalized
}

/** 全站共享的 lowlight 常用语言集实例（只读渲染与 Tiptap 代码块共用，避免重复注册） */
export const sharedLowlight = createLowlight(common)

type HastNode = {
  type: string
  value?: string
  tagName?: string
  properties?: { className?: string[] | string }
  children?: HastNode[]
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function serializeHastNodes(nodes: HastNode[]): string {
  let out = ''
  for (const node of nodes) {
    if (node.type === 'text') {
      out += escapeHtml(node.value ?? '')
      continue
    }
    if (node.type === 'element' && node.tagName) {
      const rawClass = node.properties?.className
      const classAttr = Array.isArray(rawClass)
        ? rawClass.join(' ')
        : typeof rawClass === 'string'
          ? rawClass
          : ''
      const classPart = classAttr ? ` class="${escapeHtml(classAttr)}"` : ''
      const inner = node.children ? serializeHastNodes(node.children) : ''
      out += `<${node.tagName}${classPart}>${inner}</${node.tagName}>`
    }
  }
  return out
}

function highlightCode(code: string, language: string): string {
  const rawLang = language.trim().toLowerCase()
  const resolvedLang = rawLang && sharedLowlight.registered(rawLang)
    ? rawLang
    : normalizeCodeLanguage(rawLang)
  try {
    if (resolvedLang && resolvedLang !== 'plaintext' && sharedLowlight.registered(resolvedLang)) {
      const tree = sharedLowlight.highlight(resolvedLang, code) as unknown as { children?: HastNode[] }
      return serializeHastNodes(tree.children ?? [])
    }
  } catch {
    // 未知或解析失败语言安全回退至纯文本转义
  }
  return escapeHtml(code)
}

/**
 * 规范化中文输入中常见的行首未空格标题（如 `#核心方案` -> `# 核心方案`），
 * 自动跳过围栏代码块（``` / ~~~），避免误伤 `#include` 或 Python 注释。
 */
export function normalizeMarkdownInput(markdown: string): string {
  if (!markdown) return ''
  const lines = markdown.split('\n')
  let activeFence: { char: string; len: number } | null = null

  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
      if (fenceMatch) {
        const marker = fenceMatch[1]
        const char = marker[0]
        const len = marker.length
        if (!activeFence) {
          activeFence = { char, len }
        } else if (activeFence.char === char && len >= activeFence.len && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
          activeFence = null
        }
        return line
      }
      if (activeFence) return line
      return line.replace(/^(\s*#{1,6})([^#\s])/, '$1 $2')
    })
    .join('\n')
}

/**
 * 创建全站统一配置的 MarkdownIt 实例：
 * - 关闭原始 HTML（防 XSS）
 * - 支持 GFM 表格（带横向滚动容器）、删除线、自动链接、单换行可见
 * - 支持 Obsidian `==高亮==`（输出 `<mark class="md-highlight">`）
 * - 默认启用 lowlight 代码块语法高亮；Diff 哨兵场景可传 `enableCodeHighlight: false`
 *   避免 token span 与行内 <del>/<ins> 标签交叉。
 */
export function createSharedMarkdownIt(options?: { enableCodeHighlight?: boolean }): MarkdownIt {
  const enableCodeHighlight = options?.enableCodeHighlight ?? true
  const md = new MarkdownIt({
    html: false,
    breaks: true,
    linkify: true,
    highlight: enableCodeHighlight
      ? (str, lang) => {
          const highlighted = highlightCode(str, lang)
          const trimmedLang = (lang ?? '').trim()
          const langClass = trimmedLang ? ` class="hljs language-${escapeHtml(trimmedLang)}"` : ' class="hljs"'
          const displayLabel = getCodeLanguageDisplayLabel(trimmedLang)
          const dataLangAttr = displayLabel ? ` data-language="${escapeHtml(displayLabel)}"` : ''
          return `<pre${dataLangAttr}><code${langClass}>${highlighted}</code></pre>`
        }
      : undefined
  })

  md.use(markdownItMark)

  md.renderer.rules.mark_open = () => '<mark class="md-highlight">'
  md.renderer.rules.table_open = () => '<div class="md-table-wrap cc-md-table-wrap"><table>'
  md.renderer.rules.table_close = () => '</table></div>'

  return md
}

const sharedMd = createSharedMarkdownIt()

/** 全站唯一只读 Markdown 转安全 HTML 入口 */
export function renderMarkdownHtml(markdown: string): string {
  const normalized = normalizeMarkdownInput(markdown || '')
  return sharedMd.render(normalized)
}

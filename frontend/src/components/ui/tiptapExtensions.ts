import { Extension, markInputRule, mergeAttributes, type AnyExtension, type JSONContent } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { TableKit } from '@tiptap/extension-table'
import { Markdown, MarkdownManager } from '@tiptap/markdown'
import { CodeBlockNodeView } from './CodeBlockNodeView'
import { getCodeLanguageDisplayLabel, normalizeMarkdownInput, sharedLowlight } from './markdownRenderer'

/** 在官方 CodeBlockLowlight 基础上挂载 ReactNodeViewRenderer，提供右上角语言下拉选择器 */
const InteractiveCodeBlockLowlight = CodeBlockLowlight.extend({
  renderHTML({ node, HTMLAttributes }) {
    const rawLang = typeof node.attrs.language === 'string' ? node.attrs.language.trim() : ''
    const displayLabel = getCodeLanguageDisplayLabel(rawLang)
    const preAttrs = mergeAttributes(
      this.options.HTMLAttributes,
      HTMLAttributes,
      displayLabel ? { 'data-language': displayLabel } : {}
    )
    const codeAttrs = rawLang
      ? { class: `${this.options.languageClassPrefix}${rawLang}` }
      : {}
    return ['pre', preAttrs, ['code', codeAttrs, 0]]
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView)
  }
})

/**
 * 适配中文紧贴输入的 mark 正则（使用零宽后行断言，绝不消费前置汉字，仅避开反斜杠转义）：
 * 例如「采用**分层架构**、*低延迟*与==核心优势==」「~~旧方案~~」均可原地即时渲染。
 */
const CJK_BOLD_INPUT_REGEX = /(?<![\\*])(\*\*(?!\s+\*\*)([^*\n]+?)(?<!\s)\*\*)$/
const CJK_ITALIC_INPUT_REGEX = /(?<![\\*])(\*(?!\s+\*)(?!\*)([^*\n]+?)(?<!\s)\*)$/
const CJK_HIGHLIGHT_INPUT_REGEX = /(?<![\\=])(==(?!\s+==)([^=\n]+?)(?<!\s)==)$/
const CJK_STRIKE_INPUT_REGEX = /(?<![\\~])(~~(?!\s+~~)([^~\n]+?)(?<!\s)~~)$/

/**
 * 在不关闭 StarterKit 原生扩展的前提下，补充中文紧贴输入规则与常用删除线快捷键。
 */
const ResumeChineseEditingEnhancements = Extension.create({
  name: 'resumeChineseEditingEnhancements',

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-x': () => this.editor.commands.toggleStrike()
    }
  },

  addInputRules() {
    const { marks } = this.editor.schema
    const rules = []
    if (marks.bold) {
      rules.push(markInputRule({ find: CJK_BOLD_INPUT_REGEX, type: marks.bold }))
    }
    if (marks.italic) {
      rules.push(markInputRule({ find: CJK_ITALIC_INPUT_REGEX, type: marks.italic }))
    }
    if (marks.strike) {
      rules.push(markInputRule({ find: CJK_STRIKE_INPUT_REGEX, type: marks.strike }))
    }
    if (marks.highlight) {
      rules.push(markInputRule({ find: CJK_HIGHLIGHT_INPUT_REGEX, type: marks.highlight }))
    }
    return rules
  }
})

const MARKDOWN_CONFIG = {
  markedOptions: {
    gfm: true,
    breaks: true
  },
  indentation: {
    style: 'space' as const,
    size: 2
  }
}

/** 创建简历工作台 Tiptap v3 统一扩展集 */
export function createTiptapExtensions(options?: { withNodeViews?: boolean }): AnyExtension[] {
  const withNodeViews = options?.withNodeViews ?? true
  const codeBlockExt = (withNodeViews ? InteractiveCodeBlockLowlight : CodeBlockLowlight).configure({
    lowlight: sharedLowlight,
    enableTabIndentation: true,
    tabSize: 2,
    exitOnTripleEnter: true,
    exitOnArrowDown: true
  })

  return [
    StarterKit.configure({
      codeBlock: false,
      undoRedo: { depth: 100 },
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https'
      }
    }),
    Highlight.configure({
      multicolor: false,
      HTMLAttributes: { class: 'md-highlight' }
    }),
    codeBlockExt,
    TableKit.configure({
      table: {
        resizable: false,
        renderWrapper: true
      }
    }),
    Markdown.configure(MARKDOWN_CONFIG),
    ResumeChineseEditingEnhancements
  ]
}

let cachedStandaloneManager: MarkdownManager | null = null

/** 获取独立于 Editor 实例的 MarkdownManager（用于往返转换与单元测试） */
export function getStandaloneMarkdownManager(): MarkdownManager {
  if (!cachedStandaloneManager) {
    cachedStandaloneManager = new MarkdownManager({
      extensions: createTiptapExtensions({ withNodeViews: false }),
      ...MARKDOWN_CONFIG
    })
  }
  return cachedStandaloneManager
}

export function parseMarkdownToJson(markdown: string): JSONContent {
  const normalized = normalizeMarkdownInput(markdown || '')
  if (!normalized) {
    return { type: 'doc', content: [{ type: 'paragraph' }] }
  }
  return getStandaloneMarkdownManager().parse(normalized)
}

const LITERAL_DOUBLE_EQUALS_TOKEN = '\uE010'

function protectLiteralDoubleEquals(node: JSONContent, inCodeBlock = false): JSONContent {
  const isCodeBlock = inCodeBlock || node.type === 'codeBlock'
  if (node.type === 'text' && typeof node.text === 'string') {
    const hasCodeMark = (node.marks ?? []).some((m) => m.type === 'code')
    if (!isCodeBlock && !hasCodeMark && node.text.includes('==')) {
      return {
        ...node,
        text: node.text.replaceAll('==', LITERAL_DOUBLE_EQUALS_TOKEN)
      }
    }
    return node
  }
  if (!Array.isArray(node.content)) return node
  let changed = false
  const nextContent = node.content.map((child) => {
    const nextChild = protectLiteralDoubleEquals(child, isCodeBlock)
    if (nextChild !== child) changed = true
    return nextChild
  })
  return changed ? { ...node, content: nextContent } : node
}

export function serializeJsonToMarkdown(doc: JSONContent): string {
  const protectedDoc = protectLiteralDoubleEquals(doc)
  return getStandaloneMarkdownManager()
    .serialize(protectedDoc)
    .replaceAll(LITERAL_DOUBLE_EQUALS_TOKEN, '\\==')
}

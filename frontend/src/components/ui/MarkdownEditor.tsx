import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Editor } from '@tiptap/core'
import { EditorContent } from '@tiptap/react'
import { EditorState } from '@tiptap/pm/state'
import { normalizeMarkdownInput, renderMarkdownHtml } from './markdownRenderer'
import {
  createTiptapExtensions,
  parseMarkdownToJson,
  serializeJsonToMarkdown
} from './tiptapExtensions'
import { MarkdownToolbar } from './MarkdownToolbar'

export { renderMarkdownHtml as markdownToHtml } from './markdownRenderer'
export { MarkdownToolbar } from './MarkdownToolbar'

export interface MarkdownViewProps {
  content?: string | null
  className?: string
  placeholder?: string
}

export function MarkdownView({
  content,
  className = '',
  placeholder = '暂无记录内容'
}: MarkdownViewProps) {
  const html = useMemo(() => renderMarkdownHtml(content || ''), [content])
  if (!content?.trim()) return <p className="typography-text text-muted">{placeholder}</p>
  return (
    <div
      className={`md-view-container prose prose-sm max-w-none markdown-body-render ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

export interface MarkdownEditorProps {
  value: string
  onChange: (val: string) => void
  placeholder?: string
  rows?: number
  className?: string
  id?: string
  cacheKey?: string
  showToolbar?: boolean
}

/** 页面生命周期内的 Tiptap Editor 缓存，借助 mount/unmount 跨编辑进出保留完整 Undo/Redo 栈 */
const globalEditorCache = new Map<string, Editor>()

export function clearMarkdownEditorCache(key?: string) {
  if (key) {
    const existing = globalEditorCache.get(key)
    existing?.destroy()
    globalEditorCache.delete(key)
  } else {
    for (const editor of globalEditorCache.values()) {
      editor.destroy()
    }
    globalEditorCache.clear()
  }
}

function getEditorMarkdown(editor: Editor): string {
  if (editor.isEmpty) return ''
  return serializeJsonToMarkdown(editor.getJSON())
}

function isDocEmpty(editor: Editor): boolean {
  const { doc } = editor.state
  return (
    doc.childCount === 1 &&
    doc.firstChild?.type.name === 'paragraph' &&
    doc.firstChild.content.size === 0
  )
}

function syncEditorEmptyAttr(editor: Editor): void {
  const emptyAttr = String(isDocEmpty(editor))
  if (editor.view.dom.getAttribute('data-empty') !== emptyAttr) {
    editor.view.dom.setAttribute('data-empty', emptyAttr)
  }
}

function replaceEditorDocWithMarkdown(editor: Editor, markdown: string): void {
  const nextJson = parseMarkdownToJson(markdown)
  const nextDoc = editor.schema.nodeFromJSON(nextJson)
  if (!nextDoc.eq(editor.state.doc)) {
    const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, nextDoc.content)
    editor.view.dispatch(tr)
  }
}

function buildEditorAttributes(
  editor: Editor,
  opts: { id?: string; placeholder: string; rows: number }
): Record<string, string> {
  return {
    id: opts.id || '',
    role: 'textbox',
    'aria-multiline': 'true',
    ...(opts.id ? { 'aria-labelledby': `${opts.id}-label` } : { 'aria-label': opts.placeholder }),
    'data-placeholder': opts.placeholder,
    'data-empty': String(isDocEmpty(editor)),
    class: 'md-editor-content prose prose-sm max-w-none markdown-body-render',
    style: `min-height: ${opts.rows * 28}px`
  }
}

/**
 * 无头 Tiptap v3 即时渲染编辑器：
 * - 接入官方 EditorContent 与 ReactNodeViewRenderer（支持代码块右上角选择语言）
 * - 支持全套 Markdown 敲完即渲染（含 GFM 表格、`==高亮==`、代码语法高亮）
 * - 完整守护中文 IME 组词、自动保存回声、跨进出撤销栈与可选纯文本源码模式
 */
export function MarkdownEditor({
  value,
  onChange,
  placeholder = '在此输入工作内容...',
  rows = 3,
  className = '',
  id,
  cacheKey,
  showToolbar = true
}: MarkdownEditorProps) {
  const editorRef = useRef<Editor | null>(null)
  const changeRef = useRef(onChange)
  const latestValueRef = useRef(value)
  const prevPropValueRef = useRef(value)
  const publishedRef = useRef(value)
  const pendingFocusAfterSourceRef = useRef(false)
  const pendingHistoryResetRef = useRef(false)
  const attrsRef = useRef({ id, placeholder, rows })
  const [editorInstance, setEditorInstance] = useState<Editor | null>(null)
  const [, setRenderTick] = useState(0)
  const [isSourceMode, setIsSourceMode] = useState(false)
  const [sourceDraft, setSourceDraft] = useState(value)

  latestValueRef.current = value
  attrsRef.current = { id, placeholder, rows }

  useLayoutEffect(() => {
    changeRef.current = onChange
  }, [onChange])

  useLayoutEffect(() => {
    let completionTimer: ReturnType<typeof setTimeout> | undefined

    const publish = (editor: Editor) => {
      if (editor.isDestroyed) return
      if (editor.view.composing) return
      const markdown = getEditorMarkdown(editor)
      if (markdown !== publishedRef.current) {
        publishedRef.current = markdown
        setSourceDraft(markdown)
        changeRef.current(markdown)
      }
    }

    const publishAfterComposition = (editor: Editor) => {
      clearTimeout(completionTimer)
      // 等待浏览器最终 input 与 ProseMirror compositionend 输入规则完成
      completionTimer = setTimeout(() => publish(editor), 0)
      return false
    }

    const cached = cacheKey ? globalEditorCache.get(cacheKey) : undefined
    let editor: Editor

    if (cached) {
      editor = cached
      if (editor.isDestroyed) {
        // 先挂载到游离容器确保本 effect 内可同步读取 editor.view.dom，再由下方 <EditorContent> 接管 DOM 与 Portals
        editor.mount(document.createElement('div'))
      }
      const cachedMarkdown = getEditorMarkdown(editor)
      if (cachedMarkdown !== latestValueRef.current) {
        replaceEditorDocWithMarkdown(editor, latestValueRef.current)
      }
    } else {
      const normalized = normalizeMarkdownInput(latestValueRef.current || '')
      editor = new Editor({
        // 游离容器仅用于首帧同步初始化 view.dom，随后交由 <EditorContent> 迁入实际挂载点
        element: document.createElement('div'),
        extensions: createTiptapExtensions(),
        content: normalized,
        contentType: 'markdown'
      })
      if (cacheKey) {
        globalEditorCache.set(cacheKey, editor)
      }
    }

    const syncDomAttributes = () => {
      if (editor.isDestroyed) return
      editor.setOptions({
        editorProps: {
          attributes: buildEditorAttributes(editor, attrsRef.current),
          handleDOMEvents: {
            compositionend: () => publishAfterComposition(editor),
            blur: () => publishAfterComposition(editor)
          },
          handlePaste(view, event) {
            const markdown = event.clipboardData?.getData('text/plain')
            if (!markdown || event.clipboardData?.getData('text/html') || view.composing) return false
            // 代码块内保持原文粘贴；其他位置按同一 Markdown 规则即时解析渲染
            if (view.state.selection.$from.parent.type.spec.code) return false
            const normalizedPaste = normalizeMarkdownInput(markdown)
            editor.commands.insertContent(normalizedPaste, { contentType: 'markdown' })
            return true
          }
        }
      })
    }

    const handleTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (editor.isDestroyed) return
      syncEditorEmptyAttr(editor)
      setRenderTick((tick) => tick + 1)
      if (transaction.docChanged) {
        publish(editor)
      }
    }

    syncDomAttributes()
    editor.on('transaction', handleTransaction)

    editorRef.current = editor
    setEditorInstance(editor)
    setRenderTick((tick) => tick + 1)

    return () => {
      clearTimeout(completionTimer)
      editor.off('transaction', handleTransaction)
      editorRef.current = null
      if (cacheKey) {
        // 仅从 DOM 卸载，保留 Editor 实例与完整 Undo/Redo 历史栈
        if (!editor.isDestroyed) {
          editor.unmount()
        }
      } else {
        editor.destroy()
      }
    }
  }, [cacheKey])

  useLayoutEffect(() => {
    const editor = editorRef.current
    if (!editor || editor.isDestroyed) return
    const nextAttrs = buildEditorAttributes(editor, { id, placeholder, rows })
    const dom = editor.view.dom
    for (const [key, attrValue] of Object.entries(nextAttrs)) {
      if (attrValue) {
        dom.setAttribute(key, attrValue)
      } else {
        dom.removeAttribute(key)
      }
    }
    if (id) {
      dom.removeAttribute('aria-label')
    } else {
      dom.removeAttribute('aria-labelledby')
    }

    const label = id ? document.getElementById(`${id}-label`) : null
    const focus = () => {
      if (!isSourceMode) editor.commands.focus()
    }
    label?.addEventListener('click', focus)
    return () => label?.removeEventListener('click', focus)
  }, [editorInstance, id, placeholder, rows, isSourceMode])

  useLayoutEffect(() => {
    const propChanged = value !== prevPropValueRef.current
    prevPropValueRef.current = value
    if (!propChanged) return

    if (isSourceMode) {
      if (value !== publishedRef.current) {
        publishedRef.current = value
        setSourceDraft(value)
        // 源码态收到外部文档更新时标记重置历史，避免切回即时渲染后污染旧文档撤销栈
        pendingHistoryResetRef.current = true
      }
      return
    }
    const editor = editorRef.current
    // 父表单回传本次输入只作确认，不回写 DOM；聚焦或中文组词中的本地草稿优先
    if (
      !editor ||
      editor.isDestroyed ||
      value === publishedRef.current ||
      editor.isFocused ||
      editor.view.composing
    ) {
      return
    }
    const nextJson = parseMarkdownToJson(value)
    const nextDoc = editor.schema.nodeFromJSON(nextJson)
    publishedRef.current = value
    setSourceDraft(value)
    if (!nextDoc.eq(editor.state.doc)) {
      // 未聚焦接受外部文档更新时重置 EditorState，清除上一份文档的撤销记录
      const freshState = EditorState.create({
        doc: nextDoc,
        plugins: editor.state.plugins
      })
      editor.view.updateState(freshState)
      syncEditorEmptyAttr(editor)
      setRenderTick((tick) => tick + 1)
    }
  }, [value, isSourceMode])

  useLayoutEffect(() => {
    if (!isSourceMode && pendingFocusAfterSourceRef.current) {
      pendingFocusAfterSourceRef.current = false
      const editor = editorRef.current
      if (editor && !editor.isDestroyed) {
        editor.commands.focus()
      }
    }
  }, [isSourceMode])

  const handleToggleSourceMode = () => {
    const editor = editorRef.current
    if (!isSourceMode) {
      const currentMd =
        editor && !editor.isDestroyed
          ? getEditorMarkdown(editor)
          : publishedRef.current
      publishedRef.current = currentMd
      setSourceDraft(currentMd)
      setIsSourceMode(true)
    } else {
      pendingFocusAfterSourceRef.current = true
      setIsSourceMode(false)
      if (editor && !editor.isDestroyed) {
        publishedRef.current = sourceDraft
        if (pendingHistoryResetRef.current) {
          pendingHistoryResetRef.current = false
          const nextDoc = editor.schema.nodeFromJSON(parseMarkdownToJson(sourceDraft))
          const freshState = EditorState.create({
            doc: nextDoc,
            plugins: editor.state.plugins
          })
          editor.view.updateState(freshState)
        } else {
          replaceEditorDocWithMarkdown(editor, sourceDraft)
        }
        syncEditorEmptyAttr(editor)
        setRenderTick((tick) => tick + 1)
      }
    }
  }

  const handleSourceChange = (nextMarkdown: string) => {
    setSourceDraft(nextMarkdown)
    if (nextMarkdown !== publishedRef.current) {
      publishedRef.current = nextMarkdown
      changeRef.current(nextMarkdown)
    }
  }

  return (
    <div className={`md-editor-wrapper ${className}`.trim()}>
      {showToolbar && (
        <MarkdownToolbar
          editor={editorInstance}
          isSourceMode={isSourceMode}
          onToggleSourceMode={handleToggleSourceMode}
        />
      )}
      <EditorContent
        editor={editorInstance}
        className="md-editor-live"
        hidden={isSourceMode}
      />
      {/* 编辑器自有外壳的等宽源码编辑区（与 Zen 大标题同属 ADR 004 单点例外，仅切源码模式时挂载） */}
      {isSourceMode && (
        <textarea
          id={id ? `${id}-source` : undefined}
          className="md-editor-source"
          value={sourceDraft}
          placeholder={placeholder}
          aria-label="Markdown 源码编辑区"
          style={{ minHeight: `${rows * 28}px` }}
          onChange={(e) => handleSourceChange(e.target.value)}
        />
      )}
    </div>
  )
}

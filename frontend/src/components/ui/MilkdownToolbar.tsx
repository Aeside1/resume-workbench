import { type ReactNode } from 'react'
import { Button, ListBox, ListBoxItem, Select, Separator, Tooltip } from '@heroui/react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Bold,
  ChevronDown,
  Code,
  Columns3,
  Eye,
  FileCode2,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
  Redo2,
  Rows3,
  SquareCode,
  Strikethrough,
  Table,
  TableProperties,
  TextQuote,
  Trash2,
  Undo2
} from 'lucide-react'
import type { Editor } from '@tiptap/core'
import { DISCLOSURE_TRANSITION } from '../../features/motion'
import { CODE_BLOCK_LANGUAGES, normalizeCodeLanguage } from './markdownRenderer'

export interface MilkdownToolbarProps {
  editor: Editor | null
  isSourceMode?: boolean
  onToggleSourceMode?: () => void
  className?: string
}

interface ToolbarButtonProps {
  title: string
  isActive?: boolean
  disabled?: boolean
  danger?: boolean
  onPress: () => void
  children: ReactNode
}

function ToolbarButton({
  title,
  isActive,
  disabled,
  danger,
  onPress,
  children
}: ToolbarButtonProps) {
  return (
    <Tooltip>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        className={`milkdown-toolbar-btn${isActive ? ' is-active' : ''}${danger ? ' is-danger' : ''}`}
        aria-label={title}
        isDisabled={disabled}
        // 按压工具栏按钮时不把焦点从编辑器移走，保持选区
        preventFocusOnPress
        onPress={onPress}
      >
        {children}
      </Button>
      <Tooltip.Content>{title}</Tooltip.Content>
    </Tooltip>
  )
}

export function MilkdownToolbar({
  editor,
  isSourceMode = false,
  onToggleSourceMode,
  className = ''
}: MilkdownToolbarProps) {
  if (!editor) {
    return <div className={`milkdown-toolbar-skeleton ${className}`.trim()} />
  }

  const inTable = !isSourceMode && editor.isActive('table')
  const inCodeBlock = !isSourceMode && editor.isActive('codeBlock')
  const rawCodeLang = inCodeBlock
    ? (editor.getAttributes('codeBlock').language as string | null | undefined)
    : undefined
  const activeCodeLang = normalizeCodeLanguage(rawCodeLang)
  const hasPresetCodeLang = CODE_BLOCK_LANGUAGES.some((item) => item.id === activeCodeLang)

  return (
    <div
      className={`milkdown-toolbar-stack ${className}`.trim()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="milkdown-toolbar"
        role="toolbar"
        aria-label="Markdown 格式工具栏"
        onMouseDown={(e) => e.preventDefault()}
      >
        {/* 撤销 / 重做 */}
        <div className="milkdown-toolbar-group">
          <ToolbarButton
            title="撤销 (Ctrl+Z)"
            disabled={isSourceMode || !editor.can().undo()}
            onPress={() => editor.chain().focus().undo().run()}
          >
            <Undo2 size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="重做 (Ctrl+Y)"
            disabled={isSourceMode || !editor.can().redo()}
            onPress={() => editor.chain().focus().redo().run()}
          >
            <Redo2 size={14} aria-hidden="true" />
          </ToolbarButton>
        </div>

        <Separator orientation="vertical" className="milkdown-toolbar-divider" />

        {/* 标题层级 */}
        <div className="milkdown-toolbar-group">
          <ToolbarButton
            title="正文段落"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('paragraph') && !editor.isActive('codeBlock')}
            onPress={() => editor.chain().focus().setParagraph().run()}
          >
            <Pilcrow size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="一级标题 (# )"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('heading', { level: 1 })}
            onPress={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          >
            <Heading1 size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="二级标题 (## )"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('heading', { level: 2 })}
            onPress={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            <Heading2 size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="三级标题 (### )"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('heading', { level: 3 })}
            onPress={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            <Heading3 size={14} aria-hidden="true" />
          </ToolbarButton>
        </div>

        <Separator orientation="vertical" className="milkdown-toolbar-divider" />

        {/* 行内标记 */}
        <div className="milkdown-toolbar-group">
          <ToolbarButton
            title="粗体 (**文本**)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('bold')}
            onPress={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="斜体 (*文本*)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('italic')}
            onPress={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="删除线 (~~文本~~)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('strike')}
            onPress={() => editor.chain().focus().toggleStrike().run()}
          >
            <Strikethrough size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="亮点/Trade-off高亮 (==文本==)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('highlight')}
            onPress={() => editor.chain().focus().toggleHighlight().run()}
          >
            <Highlighter size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="行内代码 (`代码`)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('code')}
            onPress={() => editor.chain().focus().toggleCode().run()}
          >
            <Code size={14} aria-hidden="true" />
          </ToolbarButton>
        </div>

        <Separator orientation="vertical" className="milkdown-toolbar-divider" />

        {/* 块级结构 */}
        <div className="milkdown-toolbar-group">
          <ToolbarButton
            title="引用块 (> 引用)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('blockquote')}
            onPress={() => editor.chain().focus().toggleBlockquote().run()}
          >
            <TextQuote size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="无序列表 (- 列表)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('bulletList')}
            onPress={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="有序列表 (1. 列表)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('orderedList')}
            onPress={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="代码块 (```代码```)"
            disabled={isSourceMode}
            isActive={!isSourceMode && editor.isActive('codeBlock')}
            onPress={() => editor.chain().focus().toggleCodeBlock().run()}
          >
            <SquareCode size={14} aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="插入表格"
            disabled={isSourceMode || inTable}
            isActive={inTable}
            onPress={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          >
            <Table size={14} aria-hidden="true" />
          </ToolbarButton>
        </div>

        {/* 右侧源码 / 即时渲染切换 */}
        {onToggleSourceMode && (
          <div className="milkdown-toolbar-group milkdown-toolbar-trailing">
            <Tooltip>
              <Button
                size="sm"
                variant="ghost"
                className={`milkdown-toolbar-source-btn${isSourceMode ? ' is-active' : ''}`}
                aria-label={isSourceMode ? '切回即时渲染' : '切换到 Markdown 源码'}
                aria-pressed={isSourceMode}
                preventFocusOnPress
                onPress={onToggleSourceMode}
              >
                {isSourceMode ? (
                  <>
                    <Eye size={13} aria-hidden="true" />
                    <span>即时渲染</span>
                  </>
                ) : (
                  <>
                    <FileCode2 size={13} aria-hidden="true" />
                    <span>源码</span>
                  </>
                )}
              </Button>
              <Tooltip.Content>
                {isSourceMode ? '切回所见即所得即时渲染视图' : '查看并直接编辑原始 Markdown 源码'}
              </Tooltip.Content>
            </Tooltip>
          </div>
        )}
      </div>

      {/* 表格上下文操作条：仅当光标位于表格内时出现 */}
      <AnimatePresence initial={false}>
        {inTable && (
          <motion.div
            key="table-context-bar"
            className="milkdown-table-bar"
            role="toolbar"
            aria-label="表格操作条"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={DISCLOSURE_TRANSITION}
          >
            <div
              className="milkdown-table-bar-inner"
              onMouseDown={(e) => e.preventDefault()}
            >
              <span className="milkdown-table-bar-label">
                <Table size={13} aria-hidden="true" />
                <span>表格</span>
              </span>

              <div className="milkdown-toolbar-group">
                <ToolbarButton
                  title="在上方插入行"
                  onPress={() => editor.chain().focus().addRowBefore().run()}
                >
                  <BetweenHorizontalStart size={14} aria-hidden="true" />
                </ToolbarButton>
                <ToolbarButton
                  title="在下方插入行"
                  onPress={() => editor.chain().focus().addRowAfter().run()}
                >
                  <BetweenHorizontalEnd size={14} aria-hidden="true" />
                </ToolbarButton>
                <ToolbarButton
                  title="删除当前行"
                  onPress={() => editor.chain().focus().deleteRow().run()}
                >
                  <Rows3 size={14} aria-hidden="true" />
                </ToolbarButton>
              </div>

              <Separator orientation="vertical" className="milkdown-toolbar-divider" />

              <div className="milkdown-toolbar-group">
                <ToolbarButton
                  title="在左侧插入列"
                  onPress={() => editor.chain().focus().addColumnBefore().run()}
                >
                  <BetweenVerticalStart size={14} aria-hidden="true" />
                </ToolbarButton>
                <ToolbarButton
                  title="在右侧插入列"
                  onPress={() => editor.chain().focus().addColumnAfter().run()}
                >
                  <BetweenVerticalEnd size={14} aria-hidden="true" />
                </ToolbarButton>
                <ToolbarButton
                  title="删除当前列"
                  onPress={() => editor.chain().focus().deleteColumn().run()}
                >
                  <Columns3 size={14} aria-hidden="true" />
                </ToolbarButton>
              </div>

              <Separator orientation="vertical" className="milkdown-toolbar-divider" />

              <div className="milkdown-toolbar-group">
                <ToolbarButton
                  title="切换表头行"
                  onPress={() => editor.chain().focus().toggleHeaderRow().run()}
                >
                  <TableProperties size={14} aria-hidden="true" />
                </ToolbarButton>
                <ToolbarButton
                  title="删除整个表格"
                  danger
                  onPress={() => editor.chain().focus().deleteTable().run()}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </ToolbarButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 代码块上下文操作条：仅当光标位于代码块内时展开，支持切换高亮语言 */}
      <AnimatePresence initial={false}>
        {inCodeBlock && (
          <motion.div
            key="codeblock-context-bar"
            className="milkdown-table-bar milkdown-code-bar"
            role="toolbar"
            aria-label="代码块操作条"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={DISCLOSURE_TRANSITION}
          >
            <div className="milkdown-table-bar-inner">
              <span className="milkdown-table-bar-label">
                <SquareCode size={13} aria-hidden="true" />
                <span>代码块</span>
              </span>

              <Select
                aria-label="代码块语言"
                className="milkdown-code-lang-select"
                selectedKey={activeCodeLang}
                onSelectionChange={(key) => {
                  if (key === null) return
                  const nextKey = String(key)
                  editor
                    .chain()
                    .focus()
                    .updateAttributes('codeBlock', {
                      language: nextKey === 'plaintext' ? null : nextKey
                    })
                    .run()
                }}
              >
                <Select.Trigger className="milkdown-code-lang-trigger">
                  <Select.Value />
                  <Select.Indicator>
                    <ChevronDown size={13} aria-hidden="true" />
                  </Select.Indicator>
                </Select.Trigger>
                <Select.Popover className="milkdown-code-lang-popover">
                  <ListBox aria-label="编程语言列表">
                    {!hasPresetCodeLang && activeCodeLang && (
                      <ListBoxItem id={activeCodeLang} textValue={activeCodeLang}>
                        {activeCodeLang}
                      </ListBoxItem>
                    )}
                    {CODE_BLOCK_LANGUAGES.map((lang) => (
                      <ListBoxItem key={lang.id} id={lang.id} textValue={lang.label}>
                        {lang.label}
                      </ListBoxItem>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>

              <div
                className="milkdown-toolbar-group"
                onMouseDown={(e) => e.preventDefault()}
              >
                <ToolbarButton
                  title="转为正文段落"
                  onPress={() => editor.chain().focus().toggleCodeBlock().run()}
                >
                  <Pilcrow size={14} aria-hidden="true" />
                </ToolbarButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { ListBox, ListBoxItem, Select } from '@heroui/react'
import { ChevronDown } from 'lucide-react'
import { CODE_BLOCK_LANGUAGES, normalizeCodeLanguage } from './markdownRenderer'

/**
 * Tiptap 官方 ReactNodeViewRenderer 代码块视图：
 * 在每个代码块右上角直接提供语言下拉选择器（复用 HeroUI Select），
 * 点击语言标签即可切换语法高亮并同步 Markdown 围栏语言标识。
 */
export function CodeBlockNodeView({
  node,
  updateAttributes,
  editor
}: ReactNodeViewProps) {
  const rawLang = typeof node.attrs.language === 'string' ? node.attrs.language.trim() : ''
  const activeLang = normalizeCodeLanguage(rawLang)
  const hasPreset = CODE_BLOCK_LANGUAGES.some((item) => item.id === activeLang)

  return (
    <NodeViewWrapper className="md-codeblock-node">
      <div className="md-codeblock-toolbar" contentEditable={false}>
        <Select
          aria-label="代码块语言"
          className="md-codeblock-lang-select"
          isDisabled={!editor.isEditable}
          selectedKey={activeLang}
          onSelectionChange={(key) => {
            if (key === null) return
            const nextKey = String(key)
            updateAttributes({
              language: nextKey === 'plaintext' ? null : nextKey
            })
            if (!editor.isDestroyed) {
              editor.commands.focus()
            }
          }}
        >
          <Select.Trigger className="md-codeblock-lang-trigger">
            <Select.Value />
            <Select.Indicator>
              <ChevronDown size={12} aria-hidden="true" />
            </Select.Indicator>
          </Select.Trigger>
          <Select.Popover className="md-codeblock-lang-popover">
            <ListBox aria-label="编程语言列表">
              {!hasPreset && activeLang && (
                <ListBoxItem id={activeLang} textValue={activeLang}>
                  {activeLang}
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
      </div>
      <pre className="md-codeblock-pre">
        <NodeViewContent<'code'> as="code" className={rawLang ? `language-${rawLang}` : undefined} />
      </pre>
    </NodeViewWrapper>
  )
}

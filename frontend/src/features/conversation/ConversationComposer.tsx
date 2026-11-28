import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Button, CloseIcon, Input, TextArea } from '@heroui/react'
import {
  AtSign,
  Briefcase,
  Check,
  FileText,
  SendHorizontal,
  Slash,
  Sparkles
} from 'lucide-react'
import type { ContextRefItem } from '../../api'
import {
  applySlashPrompt,
  detectComposerTrigger,
  filterExperienceTree,
  filterSlashPrompts,
  removeTriggerToken,
  type SlashTaskPrompt
} from './composerCommands'
import {
  formatContextRefLabel,
  type ExperienceContextGroupNode
} from './conversationState'

export type ConversationComposerProps = {
  centered: boolean
  disabled: boolean
  placeholder: string
  value: string
  onChange: (value: string) => void
  selectedRefs: ContextRefItem[]
  onSelectRef: (ref: ContextRefItem) => void
  onToggleRef: (ref: ContextRefItem) => void
  onRemoveRef: (ref: ContextRefItem) => void
  experienceTree: ExperienceContextGroupNode[]
  experienceLoading: boolean
  onEnsureExperienceTree: () => void
  inputRef: RefObject<HTMLTextAreaElement | null>
  onSend: () => void
}

type ActiveMenu = 'mention' | 'slash' | null

function isSameRef(a: ContextRefItem, b: Pick<ContextRefItem, 'level' | 'id'>): boolean {
  return a.level === b.level && a.id === b.id
}

export function ConversationComposer({
  centered,
  disabled,
  placeholder,
  value,
  onChange,
  selectedRefs,
  onSelectRef,
  onToggleRef,
  onRemoveRef,
  experienceTree,
  experienceLoading,
  onEnsureExperienceTree,
  inputRef,
  onSend
}: ConversationComposerProps) {
  const [activeMenu, setActiveMenu] = useState<ActiveMenu>(null)
  const [triggerRange, setTriggerRange] = useState<{
    mode: 'mention' | 'slash'
    start: number
    end: number
  } | null>(null)
  const [filterQuery, setFilterQuery] = useState('')
  const containerRef = useRef<HTMLDivElement | null>(null)

  const closeMenu = () => {
    setActiveMenu(null)
    setTriggerRange(null)
    setFilterQuery('')
  }

  useEffect(() => {
    if (disabled) {
      closeMenu()
    }
  }, [disabled])

  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    const maxHeight = centered ? 220 : 180
    el.style.height = 'auto'
    const contentHeight = el.scrollHeight
    if (contentHeight > maxHeight) {
      el.style.height = `${maxHeight}px`
      el.style.overflowY = 'auto'
    } else {
      el.style.height = contentHeight > 0 ? `${contentHeight}px` : ''
      el.style.overflowY = 'hidden'
    }
  }, [value, centered, inputRef])

  useEffect(() => {
    if (!activeMenu) return

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        closeMenu()
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu()
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeMenu])

  const handleToggleMentionMenu = () => {
    if (disabled) return
    if (activeMenu === 'mention') {
      closeMenu()
      return
    }
    setTriggerRange(null)
    setFilterQuery('')
    setActiveMenu('mention')
    onEnsureExperienceTree()
  }

  const handleToggleSlashMenu = () => {
    if (disabled) return
    if (activeMenu === 'slash') {
      closeMenu()
      return
    }
    setTriggerRange(null)
    setFilterQuery('')
    setActiveMenu('slash')
  }

  const handleTextChange = (nextValue: string, cursorPos: number) => {
    onChange(nextValue)
    if (disabled) return

    const trigger = detectComposerTrigger(nextValue, cursorPos)
    if (trigger) {
      setActiveMenu(trigger.mode)
      setTriggerRange({ mode: trigger.mode, start: trigger.start, end: trigger.end })
      setFilterQuery(trigger.query)
      if (trigger.mode === 'mention') {
        onEnsureExperienceTree()
      }
      return
    }

    if (triggerRange !== null) {
      closeMenu()
    }
  }

  const handlePickExperienceRef = (ref: ContextRefItem) => {
    if (triggerRange && triggerRange.mode === 'mention') {
      onSelectRef(ref)
      onChange(removeTriggerToken(value, triggerRange.start, triggerRange.end))
    } else {
      onToggleRef(ref)
    }
    closeMenu()
    inputRef.current?.focus()
  }

  const handlePickSlashPrompt = (item: SlashTaskPrompt) => {
    const range =
      triggerRange && triggerRange.mode === 'slash'
        ? { start: triggerRange.start, end: triggerRange.end }
        : null
    onChange(applySlashPrompt(value, item.prompt, range))
    closeMenu()
    inputRef.current?.focus()
  }

  const filteredTree = filterExperienceTree(experienceTree, filterQuery)
  const filteredPrompts = filterSlashPrompts(filterQuery)

  return (
    <div
      ref={containerRef}
      className={centered ? 'conversation-blank-composer' : 'conversation-composer-shell'}
    >
      <div className="conversation-composer-inner">
        {activeMenu === 'mention' && !disabled && (
          <div
            className="conversation-picker-popover"
            role="dialog"
            aria-label="选择引用的经历"
          >
            <div className="conversation-picker-head">
              <span className="conversation-picker-title">引用已有经历</span>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭经历选择器"
                onPress={closeMenu}
              >
                <CloseIcon width={14} height={14} aria-hidden="true" />
              </Button>
            </div>
            <div className="conversation-picker-search">
              <Input
                aria-label="筛选经历、工作内容或简历亮点"
                placeholder="输入关键词筛选经历分组、工作内容或简历亮点"
                fullWidth
                value={filterQuery}
                onChange={(event) => setFilterQuery(event.target.value)}
              />
            </div>
            <div className="conversation-picker-list" role="listbox" aria-label="经历列表">
              {experienceLoading && experienceTree.length === 0 ? (
                <p className="conversation-picker-empty">正在加载已有经历...</p>
              ) : filteredTree.length === 0 ? (
                <p className="conversation-picker-empty">
                  {experienceTree.length === 0
                    ? '暂无可引用的已有经历，可直接输入口述内容。'
                    : '未找到匹配的经历分组、工作内容或简历亮点。'}
                </p>
              ) : (
                filteredTree.map((group) => {
                  const groupSelected = selectedRefs.some((r) =>
                    isSameRef(r, { level: 'experience_group', id: group.id })
                  )
                  return (
                    <div key={group.id} className="conversation-picker-group">
                      <button
                        type="button"
                        role="option"
                        aria-selected={groupSelected}
                        className={`conversation-picker-item is-group ${groupSelected ? 'is-selected' : ''}`}
                        onClick={() =>
                          handlePickExperienceRef({
                            level: 'experience_group',
                            id: group.id,
                            name: group.name
                          })
                        }
                      >
                        <Briefcase size={15} aria-hidden="true" className="conversation-picker-icon" />
                        <span className="conversation-picker-item-label">{group.name}</span>
                        <span className="conversation-picker-item-kind">经历分组</span>
                        {groupSelected && (
                          <Check size={14} aria-hidden="true" className="conversation-picker-check" />
                        )}
                      </button>

                      {group.workContents.map((work) => {
                        const workSelected = selectedRefs.some((r) =>
                          isSameRef(r, { level: 'work_content', id: work.id })
                        )
                        return (
                          <div key={`wc-${work.id}`} className="conversation-picker-work">
                            <button
                              type="button"
                              role="option"
                              aria-selected={workSelected}
                              className={`conversation-picker-item is-child ${workSelected ? 'is-selected' : ''}`}
                              onClick={() =>
                                handlePickExperienceRef({
                                  level: 'work_content',
                                  id: work.id,
                                  name: work.title
                                })
                              }
                            >
                              <FileText size={14} aria-hidden="true" className="conversation-picker-icon" />
                              <span className="conversation-picker-item-label">{work.title}</span>
                              <span className="conversation-picker-item-kind">工作内容</span>
                              {workSelected && (
                                <Check size={14} aria-hidden="true" className="conversation-picker-check" />
                              )}
                            </button>

                            {work.highlights.map((hl) => {
                              const hlSelected = selectedRefs.some((r) =>
                                isSameRef(r, { level: 'resume_highlight', id: hl.id })
                              )
                              return (
                                <button
                                  key={`hl-${hl.id}`}
                                  type="button"
                                  role="option"
                                  aria-selected={hlSelected}
                                  className={`conversation-picker-item is-grandchild ${hlSelected ? 'is-selected' : ''}`}
                                  onClick={() =>
                                    handlePickExperienceRef({
                                      level: 'resume_highlight',
                                      id: hl.id,
                                      name: hl.label
                                    })
                                  }
                                >
                                  <Sparkles size={13} aria-hidden="true" className="conversation-picker-icon" />
                                  <span className="conversation-picker-item-label">{hl.label}</span>
                                  <span className="conversation-picker-item-kind">简历亮点</span>
                                  {hlSelected && (
                                    <Check size={14} aria-hidden="true" className="conversation-picker-check" />
                                  )}
                                </button>
                              )
                            })}
                          </div>
                        )
                      })}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}

        {activeMenu === 'slash' && !disabled && (
          <div
            className="conversation-picker-popover"
            role="menu"
            aria-label="快捷任务提示"
          >
            <div className="conversation-picker-head">
              <span className="conversation-picker-title">快捷任务提示</span>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭快捷任务菜单"
                onPress={closeMenu}
              >
                <CloseIcon width={14} height={14} aria-hidden="true" />
              </Button>
            </div>
            <div className="conversation-picker-list">
              {filteredPrompts.length === 0 ? (
                <p className="conversation-picker-empty">未找到匹配的快捷任务提示，可继续自由输入。</p>
              ) : (
                filteredPrompts.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className="conversation-picker-item is-slash"
                    onClick={() => handlePickSlashPrompt(item)}
                  >
                    <Sparkles size={15} aria-hidden="true" className="conversation-picker-icon" />
                    <span className="conversation-picker-slash-body">
                      <span className="conversation-picker-item-label">{item.title}</span>
                      <span className="conversation-picker-item-desc">{item.description}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {selectedRefs.length > 0 && (
          <div className="conversation-selected-refs" aria-label="本轮已关联的经历">
            {selectedRefs.map((ref) => {
              const label = formatContextRefLabel(ref)
              return (
                <span key={`${ref.level}:${ref.id}`} className="conversation-context-chip is-removable">
                  {ref.level === 'experience_group' ? (
                    <Briefcase size={13} aria-hidden="true" />
                  ) : ref.level === 'resume_highlight' ? (
                    <Sparkles size={13} aria-hidden="true" />
                  ) : (
                    <FileText size={13} aria-hidden="true" />
                  )}
                  <span className="conversation-context-chip-text">{label}</span>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    className="conversation-context-chip-remove"
                    aria-label={`移除引用 ${label}`}
                    isDisabled={disabled}
                    onPress={() => onRemoveRef(ref)}
                  >
                    <CloseIcon width={12} height={12} aria-hidden="true" />
                  </Button>
                </span>
              )
            })}
          </div>
        )}

        <div className="conversation-composer-row">
          <div className="conversation-composer-field">
            <TextArea
              ref={inputRef}
              aria-label="输入消息"
              rows={1}
              fullWidth
              disabled={disabled}
              value={value}
              onChange={(event) =>
                handleTextChange(
                  event.target.value,
                  event.target.selectionStart ?? event.target.value.length
                )
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void onSend()
                }
              }}
              placeholder={placeholder}
            />
          </div>
          <Button
            isIconOnly
            variant="primary"
            aria-label="发送消息"
            isDisabled={disabled || !value.trim()}
            onPress={onSend}
          >
            <SendHorizontal size={16} aria-hidden="true" />
          </Button>
        </div>

        <div className="conversation-composer-tools" aria-label="输入辅助工具">
          <Button
            size="sm"
            variant="ghost"
            aria-label="@ 引用经历"
            aria-expanded={activeMenu === 'mention'}
            isDisabled={disabled}
            onPress={handleToggleMentionMenu}
          >
            <AtSign size={14} aria-hidden="true" />
            <span>引用经历</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="/ 快捷任务"
            aria-expanded={activeMenu === 'slash'}
            isDisabled={disabled}
            onPress={handleToggleSlashMenu}
          >
            <Slash size={14} aria-hidden="true" />
            <span>快捷任务</span>
          </Button>
        </div>
      </div>
    </div>
  )
}

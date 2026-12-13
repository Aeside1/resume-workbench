import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type RefObject } from 'react'
import { Button, CloseIcon, Input, TextArea } from '@heroui/react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowUp,
  AtSign,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Paperclip,
  Plus,
  Settings,
  Slash,
  Sparkles
} from 'lucide-react'
import type { ContextRefItem, TextAttachmentView } from '../../api'
import { POPOVER_TRANSITION } from '../motion'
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
import {
  DEFAULT_SYSTEM_MODEL_NAME,
  DEFAULT_SYSTEM_PROVIDER,
  formatProviderDisplayName,
  type StoredPersonalModelState,
  type SystemModelDefaultsInfo
} from './modelSettings'
import {
  TEXT_ATTACHMENT_ACCEPT,
  formatAttachmentCharCount
} from './textAttachments'

export type ConversationComposerProps = {
  centered: boolean
  disabled: boolean
  isRunning?: boolean
  placeholder: string
  value: string
  onChange: (value: string) => void
  selectedRefs: ContextRefItem[]
  onSelectRef: (ref: ContextRefItem) => void
  onToggleRef: (ref: ContextRefItem) => void
  onRemoveRef: (ref: ContextRefItem) => void
  pendingAttachments?: TextAttachmentView[]
  attachmentError?: string | null
  onAddFiles?: (files: FileList | File[]) => void
  onRemoveAttachment?: (filename: string) => void
  onClearAttachmentError?: () => void
  experienceTree: ExperienceContextGroupNode[]
  experienceLoading: boolean
  onEnsureExperienceTree: () => void
  defaultModelName?: string
  systemModelDefaults?: SystemModelDefaultsInfo
  personalModelState?: StoredPersonalModelState | null
  onSelectDefaultModel?: () => void
  onSelectCustomModel?: (modelName: string, profileId?: string) => void
  onOpenModelSettings?: () => void
  inputRef: RefObject<HTMLTextAreaElement | null>
  onSend: () => void
}

type ActiveMenu = 'add' | 'mention' | 'slash' | 'model' | null

function isSameRef(a: ContextRefItem, b: Pick<ContextRefItem, 'level' | 'id'>): boolean {
  return a.level === b.level && a.id === b.id
}

export function ConversationComposer({
  centered,
  disabled,
  isRunning = false,
  placeholder,
  value,
  onChange,
  selectedRefs,
  onSelectRef,
  onToggleRef,
  onRemoveRef,
  pendingAttachments = [],
  attachmentError = null,
  onAddFiles,
  onRemoveAttachment,
  onClearAttachmentError,
  experienceTree,
  experienceLoading,
  onEnsureExperienceTree,
  defaultModelName = DEFAULT_SYSTEM_MODEL_NAME,
  systemModelDefaults,
  personalModelState = null,
  onSelectDefaultModel,
  onSelectCustomModel,
  onOpenModelSettings,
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
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<number>>(() => new Set())
  const [expandedWorkIds, setExpandedWorkIds] = useState<Set<number>>(() => new Set())
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const dragDepthRef = useRef(0)

  const closeMenu = () => {
    setActiveMenu(null)
    setTriggerRange(null)
    setFilterQuery('')
  }

  useEffect(() => {
    if (
      disabled &&
      (activeMenu === 'add' || activeMenu === 'mention' || activeMenu === 'slash')
    ) {
      closeMenu()
    }
  }, [disabled, activeMenu])

  useEffect(() => {
    if (isRunning) {
      closeMenu()
    }
  }, [isRunning])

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

  const handleToggleAddMenu = () => {
    if (disabled) return
    if (activeMenu === 'add') {
      closeMenu()
      return
    }
    setTriggerRange(null)
    setFilterQuery('')
    setActiveMenu('add')
  }

  const handleTriggerFileUpload = () => {
    if (disabled) return
    closeMenu()
    fileInputRef.current?.click()
  }

  const hasDraggedFiles = (event: DragEvent<HTMLDivElement>): boolean => {
    const types = event.dataTransfer?.types
    if (!types) return false
    return Array.from(types).includes('Files')
  }

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !onAddFiles || !hasDraggedFiles(event)) return
    event.preventDefault()
    dragDepthRef.current += 1
    setIsDraggingFiles(true)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !onAddFiles || !hasDraggedFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !onAddFiles) return
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !onAddFiles) return
    event.preventDefault()
    dragDepthRef.current = 0
    setIsDraggingFiles(false)
    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      onAddFiles(event.dataTransfer.files)
    }
  }

  const handleOpenMentionFromAddMenu = () => {
    if (disabled) return
    setTriggerRange(null)
    setFilterQuery('')
    setActiveMenu('mention')
    onEnsureExperienceTree()
  }

  const handleOpenSlashFromAddMenu = () => {
    if (disabled) return
    setTriggerRange(null)
    setFilterQuery('')
    setActiveMenu('slash')
  }

  const handleToggleModelMenu = () => {
    if (isRunning) return
    if (activeMenu === 'model') {
      closeMenu()
      return
    }
    setTriggerRange(null)
    setFilterQuery('')
    setActiveMenu('model')
  }

  const toggleGroupExpanded = (groupId: number) => {
    setExpandedGroupIds((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })
  }

  const toggleWorkExpanded = (workId: number) => {
    setExpandedWorkIds((prev) => {
      const next = new Set(prev)
      if (next.has(workId)) next.delete(workId)
      else next.add(workId)
      return next
    })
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

  const isFiltering = filterQuery.trim().length > 0
  const filteredTree = filterExperienceTree(experienceTree, filterQuery)
  const filteredPrompts = filterSlashPrompts(filterQuery)

  const personalProfiles = personalModelState?.profiles ?? []
  const hasPersonalCreds = personalProfiles.length > 0
  const activePersonalProfile =
    personalProfiles.find((p) => p.id === personalModelState?.activeProfileId) ??
    personalProfiles[0] ??
    null
  const isUsingCustomModel = Boolean(
    hasPersonalCreds &&
      personalModelState?.mode === 'custom' &&
      activePersonalProfile?.modelName
  )
  const resolvedSystemDefaults: SystemModelDefaultsInfo = systemModelDefaults ?? {
    provider: DEFAULT_SYSTEM_PROVIDER,
    model: defaultModelName,
    configured: true
  }
  const systemProviderLabel = formatProviderDisplayName(resolvedSystemDefaults.provider)
  const activeModelName = isUsingCustomModel
    ? activePersonalProfile!.modelName
    : resolvedSystemDefaults.model

  const canSend = !disabled && (Boolean(value.trim()) || pendingAttachments.length > 0)

  return (
    <div
      ref={containerRef}
      className={centered ? 'conversation-blank-composer' : 'conversation-composer-shell'}
    >
      <div className="conversation-composer-inner">
        <input
          ref={fileInputRef}
          type="file"
          className="conversation-file-input"
          data-testid="conversation-file-input"
          aria-label="选择纯文本文件"
          aria-hidden="true"
          tabIndex={-1}
          accept={TEXT_ATTACHMENT_ACCEPT}
          multiple
          disabled={disabled}
          onChange={(event) => {
            const files = event.target.files
            if (files && files.length > 0) {
              onAddFiles?.(files)
            }
            event.target.value = ''
          }}
        />

        <AnimatePresence>
          {activeMenu === 'add' && !disabled && (
            <motion.div
              key="popover-add"
              className="conversation-picker-popover conversation-add-popover"
              role="menu"
              aria-label="添加到上下文"
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.98 }}
              transition={POPOVER_TRANSITION}
            >
            <div className="conversation-picker-head">
              <span className="conversation-picker-title">添加到上下文</span>
            </div>
            <div className="conversation-picker-list">
              <button
                type="button"
                role="menuitem"
                className="conversation-picker-item conversation-add-item"
                onClick={handleTriggerFileUpload}
              >
                <Paperclip size={15} aria-hidden="true" className="conversation-picker-icon" />
                <span className="conversation-picker-item-label">上传纯文本文件</span>
                <span className="conversation-add-shortcut" aria-hidden="true">.md / .txt</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="conversation-picker-item conversation-add-item"
                onClick={handleOpenMentionFromAddMenu}
              >
                <AtSign size={15} aria-hidden="true" className="conversation-picker-icon" />
                <span className="conversation-picker-item-label">引用经历</span>
                <span className="conversation-add-shortcut" aria-hidden="true">@</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="conversation-picker-item conversation-add-item"
                onClick={handleOpenSlashFromAddMenu}
              >
                <Slash size={15} aria-hidden="true" className="conversation-picker-icon" />
                <span className="conversation-picker-item-label">快捷任务</span>
                <span className="conversation-add-shortcut" aria-hidden="true">/</span>
              </button>
            </div>
          </motion.div>
        )}

        {activeMenu === 'mention' && !disabled && (
          <motion.div
            key="popover-mention"
            className="conversation-picker-popover"
            role="dialog"
            aria-label="选择引用的经历"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={POPOVER_TRANSITION}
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
                  const hasWorks = group.workContents.length > 0
                  const groupExpanded =
                    hasWorks && (isFiltering || expandedGroupIds.has(group.id))

                  return (
                    <div key={group.id} className="conversation-picker-group">
                      <div className="conversation-tree-row is-group">
                        {hasWorks ? (
                          <button
                            type="button"
                            className="conversation-tree-toggle"
                            aria-expanded={groupExpanded}
                            aria-label={groupExpanded ? `折叠 ${group.name}` : `展开 ${group.name}`}
                            onClick={(event) => {
                              event.stopPropagation()
                              toggleGroupExpanded(group.id)
                            }}
                          >
                            {groupExpanded ? (
                              <ChevronDown size={14} aria-hidden="true" />
                            ) : (
                              <ChevronRight size={14} aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          <span className="conversation-tree-toggle-spacer" aria-hidden="true" />
                        )}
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
                          <span className="conversation-picker-item-kind">
                            {hasWorks ? `${group.workContents.length} 项工作` : '经历分组'}
                          </span>
                          {groupSelected && (
                            <Check size={14} aria-hidden="true" className="conversation-picker-check" />
                          )}
                        </button>
                      </div>

                      {groupExpanded &&
                        group.workContents.map((work) => {
                          const workSelected = selectedRefs.some((r) =>
                            isSameRef(r, { level: 'work_content', id: work.id })
                          )
                          const hasHighlights = work.highlights.length > 0
                          const workExpanded =
                            hasHighlights && (isFiltering || expandedWorkIds.has(work.id))

                          return (
                            <div key={`wc-${work.id}`} className="conversation-picker-work">
                              <div className="conversation-tree-row is-child">
                                {hasHighlights ? (
                                  <button
                                    type="button"
                                    className="conversation-tree-toggle"
                                    aria-expanded={workExpanded}
                                    aria-label={
                                      workExpanded ? `折叠 ${work.title}` : `展开 ${work.title}`
                                    }
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      toggleWorkExpanded(work.id)
                                    }}
                                  >
                                    {workExpanded ? (
                                      <ChevronDown size={14} aria-hidden="true" />
                                    ) : (
                                      <ChevronRight size={14} aria-hidden="true" />
                                    )}
                                  </button>
                                ) : (
                                  <span
                                    className="conversation-tree-toggle-spacer"
                                    aria-hidden="true"
                                  />
                                )}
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
                                  <FileText
                                    size={14}
                                    aria-hidden="true"
                                    className="conversation-picker-icon"
                                  />
                                  <span className="conversation-picker-item-label">
                                    {work.title}
                                  </span>
                                  <span className="conversation-picker-item-kind">
                                    {hasHighlights
                                      ? `${work.highlights.length} 条亮点`
                                      : '工作内容'}
                                  </span>
                                  {workSelected && (
                                    <Check
                                      size={14}
                                      aria-hidden="true"
                                      className="conversation-picker-check"
                                    />
                                  )}
                                </button>
                              </div>

                              {workExpanded &&
                                work.highlights.map((hl) => {
                                  const hlSelected = selectedRefs.some((r) =>
                                    isSameRef(r, { level: 'resume_highlight', id: hl.id })
                                  )
                                  return (
                                    <div
                                      key={`hl-${hl.id}`}
                                      className="conversation-tree-row is-grandchild"
                                    >
                                      <span
                                        className="conversation-tree-toggle-spacer is-grandchild-spacer"
                                        aria-hidden="true"
                                      />
                                      <button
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
                                        <Sparkles
                                          size={13}
                                          aria-hidden="true"
                                          className="conversation-picker-icon"
                                        />
                                        <span className="conversation-picker-item-label">
                                          {hl.label}
                                        </span>
                                        <span className="conversation-picker-item-kind">
                                          简历亮点
                                        </span>
                                        {hlSelected && (
                                          <Check
                                            size={14}
                                            aria-hidden="true"
                                            className="conversation-picker-check"
                                          />
                                        )}
                                      </button>
                                    </div>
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
          </motion.div>
        )}

        {activeMenu === 'slash' && !disabled && (
          <motion.div
            key="popover-slash"
            className="conversation-picker-popover"
            role="menu"
            aria-label="快捷任务提示"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={POPOVER_TRANSITION}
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
          </motion.div>
        )}

        {activeMenu === 'model' && !isRunning && (
          <motion.div
            key="popover-model"
            className="conversation-picker-popover conversation-picker-popover--model"
            role="dialog"
            aria-label="选择对话模型"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={POPOVER_TRANSITION}
          >
            <div className="conversation-picker-head">
              <span className="conversation-picker-title">选择对话模型</span>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭模型选择器"
                onPress={closeMenu}
              >
                <CloseIcon width={14} height={14} aria-hidden="true" />
              </Button>
            </div>

            <div className="conversation-picker-list" role="listbox" aria-label="对话模型列表">
              <div className="conversation-picker-section">
                <div className="conversation-picker-section-title">系统默认</div>
                <button
                  type="button"
                  role="option"
                  aria-selected={!isUsingCustomModel}
                  className={`conversation-picker-item ${!isUsingCustomModel ? 'is-selected' : ''}`}
                  onClick={() => {
                    onSelectDefaultModel?.()
                    closeMenu()
                  }}
                >
                  <Cpu size={14} aria-hidden="true" className="conversation-picker-icon" />
                  <span className="conversation-picker-item-label">
                    {systemProviderLabel} · {resolvedSystemDefaults.model}
                  </span>
                  <span className="conversation-picker-item-kind">
                    {resolvedSystemDefaults.configured ? '系统默认' : '未配置密钥'}
                  </span>
                  {!isUsingCustomModel && (
                    <Check size={14} aria-hidden="true" className="conversation-picker-check" />
                  )}
                </button>
              </div>

              {!hasPersonalCreds ? (
                <div className="conversation-picker-section">
                  <div className="conversation-picker-section-title">个人配置</div>
                  <p className="conversation-picker-empty is-compact">尚未配置个人 API Key</p>
                </div>
              ) : (
                personalProfiles.map((prof) => {
                  const profModels = Array.from(
                    new Set(
                      [...(prof.availableModels ?? []), prof.modelName ?? '']
                        .map((m) => m.trim())
                        .filter(Boolean)
                    )
                  )
                  const sectionTitle =
                    personalProfiles.length > 1
                      ? `${prof.name} · ${formatProviderDisplayName(prof.provider)}`
                      : `个人配置 · ${prof.name}`
                  return (
                    <div key={prof.id} className="conversation-picker-section">
                      <div className="conversation-picker-section-title">{sectionTitle}</div>
                      {profModels.length === 0 ? (
                        <p className="conversation-picker-empty is-compact">
                          已配置密钥，请在设置中拉取或填写模型名
                        </p>
                      ) : (
                        profModels.map((modelId) => {
                          const selected =
                            isUsingCustomModel &&
                            activePersonalProfile?.id === prof.id &&
                            activePersonalProfile?.modelName === modelId
                          return (
                            <button
                              key={`${prof.id}:${modelId}`}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={`conversation-picker-item ${selected ? 'is-selected' : ''}`}
                              onClick={() => {
                                onSelectCustomModel?.(modelId, prof.id)
                                closeMenu()
                              }}
                            >
                              <Sparkles size={14} aria-hidden="true" className="conversation-picker-icon" />
                              <span className="conversation-picker-item-label">{modelId}</span>
                              <span className="conversation-picker-item-kind">
                                {personalProfiles.length > 1 ? prof.name : '个人模型'}
                              </span>
                              {selected && (
                                <Check size={14} aria-hidden="true" className="conversation-picker-check" />
                              )}
                            </button>
                          )
                        })
                      )}
                    </div>
                  )
                })
              )}
            </div>

            {onOpenModelSettings && (
              <div className="conversation-picker-footer">
                <Button
                  size="sm"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    closeMenu()
                    onOpenModelSettings()
                  }}
                >
                  <Settings size={14} aria-hidden="true" />
                  <span>配置 API Key 与模型</span>
                </Button>
              </div>
            )}
          </motion.div>
        )}
        </AnimatePresence>

        {attachmentError && (
          <div className="conversation-attachment-error" role="alert">
            <AlertCircle size={15} aria-hidden="true" className="conversation-attachment-error-icon" />
            <span className="conversation-attachment-error-text">{attachmentError}</span>
            {onClearAttachmentError && (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                className="conversation-attachment-error-close"
                aria-label="关闭附件错误提示"
                onPress={onClearAttachmentError}
              >
                <CloseIcon width={12} height={12} aria-hidden="true" />
              </Button>
            )}
          </div>
        )}

        <div
          className={[
            'conversation-composer-box',
            disabled ? 'is-disabled' : '',
            isDraggingFiles ? 'is-drag-over' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isDraggingFiles && (
            <div className="conversation-drop-hint" aria-live="polite">
              <Paperclip size={14} aria-hidden="true" />
              <span>释放以上传纯文本文件（.md / .markdown / .txt）</span>
            </div>
          )}

          {pendingAttachments.length > 0 && (
            <div className="conversation-pending-attachments" aria-label="待发送的纯文本附件">
              {pendingAttachments.map((att) => (
                <span key={att.filename} className="conversation-attachment-chip">
                  <FileText size={13} aria-hidden="true" className="conversation-attachment-chip-icon" />
                  <span className="conversation-attachment-chip-name">{att.filename}</span>
                  <span className="conversation-attachment-chip-meta">
                    {formatAttachmentCharCount(att.char_count)}
                  </span>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    className="conversation-context-chip-remove"
                    aria-label={`移除附件 ${att.filename}`}
                    isDisabled={disabled}
                    onPress={() => onRemoveAttachment?.(att.filename)}
                  >
                    <CloseIcon width={12} height={12} aria-hidden="true" />
                  </Button>
                </span>
              ))}
            </div>
          )}

          {selectedRefs.length > 0 && (
            <div className="conversation-selected-refs" aria-label="本轮已关联的经历">
              {selectedRefs.map((ref) => {
                const label = formatContextRefLabel(ref)
                return (
                  <span
                    key={`${ref.level}:${ref.id}`}
                    className="conversation-context-chip is-removable"
                  >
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

          <div className="conversation-composer-field">
            <TextArea
              ref={inputRef}
              aria-label="输入消息"
              className="conversation-composer-textarea"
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
                  if (canSend) void onSend()
                }
              }}
              placeholder={placeholder}
            />
          </div>

          <div className="conversation-composer-bar" aria-label="输入控制栏">
            <div className="conversation-composer-bar-left">
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                className="conversation-add-trigger"
                aria-label="添加到上下文"
                aria-haspopup="menu"
                aria-expanded={activeMenu === 'add'}
                isDisabled={disabled}
                onPress={handleToggleAddMenu}
              >
                <Plus size={16} aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="conversation-model-trigger"
                aria-label={`选择对话模型，当前：${activeModelName}`}
                aria-expanded={activeMenu === 'model'}
                isDisabled={isRunning}
                onPress={handleToggleModelMenu}
              >
                {isUsingCustomModel ? (
                  <Sparkles size={14} aria-hidden="true" className="conversation-model-trigger-icon" />
                ) : (
                  <Cpu size={14} aria-hidden="true" className="conversation-model-trigger-icon" />
                )}
                <span className="conversation-model-trigger-name">{activeModelName}</span>
                <ChevronDown size={13} aria-hidden="true" className="conversation-model-trigger-chevron" />
              </Button>
            </div>

            <div className="conversation-composer-bar-right">
              <Button
                isIconOnly
                variant="primary"
                className="conversation-send-btn"
                aria-label="发送消息"
                isDisabled={!canSend}
                onPress={onSend}
              >
                <ArrowUp size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

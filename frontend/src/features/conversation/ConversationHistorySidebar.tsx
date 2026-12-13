import { useState } from 'react'
import { Button, CloseIcon, Input, Modal } from '@heroui/react'
import { motion } from 'framer-motion'
import {
  Check,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Trash2
} from 'lucide-react'
import type { ConversationSummaryView } from '../../api'
import { DISCLOSURE_TRANSITION } from '../motion'
import {
  formatConversationTimestamp,
  sortConversationsByUpdatedDesc
} from './conversationState'

const DESKTOP_SIDEBAR_WIDTH = 260

export type ConversationHistorySidebarProps = {
  isCompact: boolean
  isOpen: boolean
  isCollapsed?: boolean
  historyList: ConversationSummaryView[]
  activeConversationId: number | null
  searchQuery: string
  onSearchQueryChange: (query: string) => void
  onClose: () => void
  onNewConversation: () => void
  onSelectConversation: (id: number) => void | Promise<void>
  onRenameConversation: (id: number, newTitle: string) => Promise<void>
  onDeleteConversation: (id: number) => Promise<void>
}

function getStatusBadge(
  item: ConversationSummaryView
): { label: string; tone: 'running' | 'pending' | 'error' } | null {
  if (item.status === 'running') {
    return { label: '运行中', tone: 'running' }
  }
  if (item.has_pending_cards || item.status === 'awaiting_decision') {
    return { label: '待确认', tone: 'pending' }
  }
  if (item.status === 'error') {
    return { label: '异常', tone: 'error' }
  }
  return null
}

export function ConversationHistorySidebar({
  isCompact,
  isOpen,
  isCollapsed = false,
  historyList,
  activeConversationId,
  searchQuery,
  onSearchQueryChange,
  onClose,
  onNewConversation,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation
}: ConversationHistorySidebarProps) {
  const [editingId, setEditingId] = useState<number | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameError, setRenameError] = useState('')
  const [savingRename, setSavingRename] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState<ConversationSummaryView | null>(null)
  const [deleting, setDeleting] = useState(false)

  const sortedList = sortConversationsByUpdatedDesc(historyList)
  const hasQuery = Boolean(searchQuery.trim())

  const startRename = (item: ConversationSummaryView) => {
    setEditingId(item.id)
    setRenameDraft(item.title)
    setRenameError('')
  }

  const cancelRename = () => {
    setEditingId(null)
    setRenameDraft('')
    setRenameError('')
  }

  const confirmRename = async () => {
    if (editingId === null || savingRename) return
    const trimmed = renameDraft.trim()
    if (!trimmed) {
      setRenameError('对话标题不能为空')
      return
    }
    setSavingRename(true)
    setRenameError('')
    try {
      await onRenameConversation(editingId, trimmed)
      setEditingId(null)
      setRenameDraft('')
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : '重命名失败，请稍后重试')
    } finally {
      setSavingRename(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await onDeleteConversation(deleteTarget.id)
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const isHidden = isCompact ? !isOpen : isCollapsed

  return (
    <>
      <motion.aside
        id="conversation-history-panel"
        aria-label="对话历史"
        aria-hidden={isHidden ? true : undefined}
        inert={isHidden ? true : undefined}
        initial={false}
        animate={
          isCompact
            ? { x: isOpen ? 0 : '-100%', opacity: isOpen ? 1 : 0.96 }
            : { x: 0, width: isCollapsed ? 0 : DESKTOP_SIDEBAR_WIDTH, opacity: isCollapsed ? 0 : 1 }
        }
        transition={DISCLOSURE_TRANSITION}
        className={[
          'conversation-history',
          isCompact ? 'conversation-history--drawer' : '',
          isCompact && isOpen ? 'conversation-history--drawer-open' : '',
          !isCompact && isCollapsed ? 'conversation-history--collapsed' : ''
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="conversation-history-inner">
          <div className="conversation-history-header">
            <Button variant="secondary" fullWidth onPress={onNewConversation}>
              <MessageSquarePlus size={16} aria-hidden="true" />
              <span>新对话</span>
            </Button>
            {isCompact && (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭对话历史"
                onPress={onClose}
              >
                <CloseIcon width={16} height={16} aria-hidden="true" />
              </Button>
            )}
          </div>

        <div className="conversation-history-search">
          <Input
            aria-label="搜索对话"
            placeholder="搜索对话"
            fullWidth
            value={searchQuery}
            onChange={(event) => onSearchQueryChange(event.target.value)}
          />
          {searchQuery && (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              className="conversation-history-search-clear"
              aria-label="清空搜索"
              onPress={() => onSearchQueryChange('')}
            >
              <CloseIcon width={12} height={12} aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className="conversation-history-list" role="region" aria-label="历史对话列表">
          {sortedList.length === 0 ? (
            <div className="conversation-history-empty">
              <MessageSquare size={20} aria-hidden="true" />
              <p className="conversation-history-empty-title">
                {hasQuery ? '未找到匹配的对话' : '暂无历史对话'}
              </p>
              <p className="conversation-history-empty-copy">
                {hasQuery
                  ? '尝试更换关键词，或清空搜索查看全部对话。'
                  : '发送第一条消息后，对话将自动保存于此。'}
              </p>
            </div>
          ) : (
            sortedList.map((item) => {
              const isEditing = editingId === item.id
              const badge = getStatusBadge(item)
              const timeLabel = formatConversationTimestamp(item.updated_at || item.created_at)

              if (isEditing) {
                return (
                  <div
                    key={item.id}
                    className="conversation-history-row is-editing"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <form
                      className="conversation-history-rename-form"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void confirmRename()
                      }}
                    >
                      <Input
                        aria-label="编辑对话标题"
                        fullWidth
                        autoFocus
                        value={renameDraft}
                        onChange={(event) => setRenameDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            event.preventDefault()
                            cancelRename()
                          }
                        }}
                      />
                      {renameError && (
                        <p className="conversation-history-rename-error" role="alert">
                          {renameError}
                        </p>
                      )}
                      <div className="conversation-history-rename-actions">
                        <Button
                          isIconOnly
                          size="sm"
                          variant="primary"
                          aria-label="保存对话标题"
                          isDisabled={savingRename}
                          onPress={() => void confirmRename()}
                        >
                          <Check size={14} aria-hidden="true" />
                        </Button>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          aria-label="取消重命名"
                          isDisabled={savingRename}
                          onPress={cancelRename}
                        >
                          <CloseIcon width={14} height={14} aria-hidden="true" />
                        </Button>
                      </div>
                    </form>
                  </div>
                )
              }

              return (
                <div
                  key={item.id}
                  className={[
                    'conversation-history-row',
                    activeConversationId === item.id ? 'is-active' : ''
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <button
                    type="button"
                    className={[
                      'conversation-history-item',
                      activeConversationId === item.id ? 'is-active' : ''
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => void onSelectConversation(item.id)}
                  >
                    <span className="conversation-history-item-title">{item.title}</span>
                    {(badge || timeLabel) && (
                      <span className="conversation-history-item-meta">
                        {badge && (
                          <span className={`conversation-history-badge is-${badge.tone}`}>
                            {badge.label}
                          </span>
                        )}
                        {timeLabel && (
                          <span className="conversation-history-time">{timeLabel}</span>
                        )}
                      </span>
                    )}
                  </button>

                  <div
                    className="conversation-history-actions"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="conversation-history-action-btn"
                      aria-label={`重命名对话 ${item.title}`}
                      onPress={() => startRename(item)}
                    >
                      <Pencil size={13} aria-hidden="true" />
                    </Button>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="conversation-history-action-btn is-danger"
                      aria-label={`删除对话 ${item.title}`}
                      onPress={() => setDeleteTarget(item)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )
            })
          )}
        </div>
        </div>
      </motion.aside>

      {deleteTarget && (
        <Modal.Root
          isOpen={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open && !deleting) setDeleteTarget(null)
          }}
        >
          <Modal.Backdrop>
            <Modal.Container size="sm">
              <Modal.Dialog aria-label="确认删除对话">
                <Modal.Header>
                  <Modal.Heading className="delete-title">确认删除对话</Modal.Heading>
                  <Modal.CloseTrigger aria-label="关闭弹窗" />
                </Modal.Header>
                <Modal.Body>
                  <div className="delete-warning-box">
                    <p className="delete-warning-text">
                      确定要删除对话 <strong>“{deleteTarget.title}”</strong> 吗？
                    </p>
                    <p className="delete-warning-subtext">
                      删除后该对话的消息记录与未确认提案将一并移除，已确认写入经历资产的内容不受影响。
                    </p>
                  </div>
                </Modal.Body>
                <Modal.Footer>
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={deleting}
                    onPress={() => setDeleteTarget(null)}
                  >
                    取消
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    isDisabled={deleting}
                    onPress={() => void handleConfirmDelete()}
                  >
                    确认删除
                  </Button>
                </Modal.Footer>
              </Modal.Dialog>
            </Modal.Container>
          </Modal.Backdrop>
        </Modal.Root>
      )}
    </>
  )
}

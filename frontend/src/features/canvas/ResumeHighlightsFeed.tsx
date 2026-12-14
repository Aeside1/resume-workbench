import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Card, Input, Spinner } from '@heroui/react'
import { Check, Copy, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { api, isReferenceBlocked, type ResumeHighlight, type WorkContent } from '../../api'
import type { Session } from '../../session'
import { toast } from '../../components/ui/Toast'
import { MarkdownView, MarkdownEditor, clearMarkdownEditorCache } from '../../components/ui/MarkdownEditor'
import { LIST_ITEM_EXIT_TRANSITION, LIST_ITEM_TRANSITION } from '../motion'
import { hasVisibleOverlay } from '../overlayGuard'
import { ReferenceBlockedModal } from '../ReferenceBlockedModal'

export type ResumeHighlightsFeedProps = {
  workContent: WorkContent | null
  session: Session
  /** 游客态只读示例内容 */
  readOnly?: boolean
  className?: string
}

type HighlightPatch = Partial<Pick<ResumeHighlight, 'label' | 'content'>>

/**
 * 简历亮点列表（术语见 CONTEXT.md）。
 *
 * 每条亮点是服务端独立记录（`resume_descriptions`），这里直接读写该资源：
 * 编辑按条防抖 PATCH，不再把整份列表序列化进 `work_contents.supplementary_notes`。
 * 旧 JSON 里的历史版本已由 migrate_003 搬运，这里不再读取它们。
 */
export function ResumeHighlightsFeed({
  workContent,
  session,
  readOnly = false,
  className = ''
}: ResumeHighlightsFeedProps) {
  const [highlights, setHighlights] = useState<ResumeHighlight[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null)
  const [error, setError] = useState('')
  /** 删除被阻断（被简历方案引用）时的模态提示（04j） */
  const [blockedDelete, setBlockedDelete] = useState<{ title: string; message: string } | null>(null)
  const token = session.token
  const workContentId = workContent?.id ?? null

  /** 待写入的按条改动：同一亮点的多次输入合并成一次 PATCH */
  const pendingRef = useRef<Map<number, HighlightPatch>>(new Map())
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flushPending = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const entries = Array.from(pendingRef.current.entries())
    pendingRef.current.clear()
    for (const [highlightId, patch] of entries) {
      try {
        const saved = await api.updateResumeHighlight(token, highlightId, patch)
        setHighlights((items) => items.map((item) => (item.id === saved.id ? saved : item)))
      } catch (e) {
        setError((e as Error).message)
      }
    }
  }, [token])

  const scheduleSave = useCallback(
    (highlightId: number, patch: HighlightPatch) => {
      pendingRef.current.set(highlightId, { ...pendingRef.current.get(highlightId), ...patch })
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        void flushPending()
      }, 500)
    },
    [flushPending]
  )

  useEffect(() => {
    if (workContentId === null) {
      setHighlights([])
      return
    }
    let cancelled = false
    setIsLoading(true)
    setError('')
    setEditingId(null)
    setConfirmingDeleteId(null)
    api
      .resumeHighlights(token, workContentId)
      .then((items) => {
        if (!cancelled) setHighlights(items)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token, workContentId])

  // 关闭抽屉 / 切换工作内容 / 卸载前，把在途编辑落库
  useEffect(() => {
    return () => {
      void flushPending()
    }
  }, [flushPending])

  const handleUpdateLabel = (highlightId: number, label: string) => {
    setHighlights((items) => items.map((item) => (item.id === highlightId ? { ...item, label } : item)))
    scheduleSave(highlightId, { label })
  }

  const handleUpdateContent = (highlightId: number, content: string) => {
    setHighlights((items) => items.map((item) => (item.id === highlightId ? { ...item, content } : item)))
    scheduleSave(highlightId, { content })
  }

  const handleFinishEditing = useCallback(() => {
    void flushPending()
    setEditingId(null)
  }, [flushPending])

  // 亮点编辑态按 Esc 先保存并退出该条亮点编辑，阻止外层 Zen / 抽屉被连带关闭
  useEffect(() => {
    if (editingId === null) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (e.isComposing || e.keyCode === 229) return
      if (hasVisibleOverlay()) return
      e.preventDefault()
      e.stopImmediatePropagation()
      handleFinishEditing()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [editingId, handleFinishEditing])

  const handleAddHighlight = async () => {
    if (!workContent) return
    await flushPending()
    try {
      const created = await api.createResumeHighlight(token, workContent.id)
      setHighlights((items) => [...items, created])
      setConfirmingDeleteId(null)
      setEditingId(created.id)
      toast.success('已新建简历亮点')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const handleDuplicateHighlight = async (highlight: ResumeHighlight) => {
    await flushPending()
    try {
      const clone = await api.copyResumeHighlight(token, highlight.id)
      setHighlights((items) => [...items, clone])
      setConfirmingDeleteId(null)
      toast.success(`已复制出“${clone.label}”`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const handleDeleteHighlight = async (highlight: ResumeHighlight) => {
    const { label, content } = highlight
    setConfirmingDeleteId(null)
    clearMarkdownEditorCache(`highlight-${highlight.id}`)
    pendingRef.current.delete(highlight.id)
    if (editingId === highlight.id) setEditingId(null)
    try {
      await api.deleteResumeHighlight(token, highlight.id)
      setHighlights((items) => items.filter((item) => item.id !== highlight.id))
      toast.success(`已删除简历亮点“${label}”`, {
        action: {
          label: '撤销',
          onClick: () => {
            void (async () => {
              try {
                // 撤销等价于按原内容新建一条；删除无法还原原顺序与 id
                const restored = await api.createResumeHighlight(token, highlight.work_content_id, { label, content })
                setHighlights((items) => [...items, restored])
              } catch (e) {
                setError((e as Error).message)
              }
            })()
          }
        }
      })
    } catch (e) {
      // 亮点被方案引用而删不掉：弹窗告知（内联红字在抽屉里可能被滚出视野）
      setBlockedDelete({
        title: isReferenceBlocked(e) ? '无法彻底删除' : '删除失败',
        message: (e as Error).message
      })
    }
  }

  if (!workContent) return null

  return (
    <div className={`resume-versions-feed ${className}`}>
      <div className="resume-versions-scroll-body">
        {error && (
          <Alert status="danger" role="alert">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{error}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}

        {isLoading ? (
          <div className="resume-drawer-loading" role="status">
            <Spinner size="sm" aria-hidden="true" />
            <span>正在载入简历亮点…</span>
          </div>
        ) : highlights.length === 0 ? (
          <div className="resume-drawer-empty">
            <div className="empty-icon-box" aria-hidden="true">
              <Sparkles size={26} strokeWidth={1.6} />
            </div>
            <p className="empty-heading">暂无简历亮点</p>
            <p className="empty-subtext">
              {readOnly
                ? '登录后可以为这条工作内容沉淀多种直接放进简历的写法。'
                : '为这条工作内容沉淀几种可直接放进简历的写法，之后在简历方案里按岗位组合。'}
            </p>
          </div>
        ) : (
          <div className="resume-versions-list" role="feed" aria-label="简历亮点列表">
            <AnimatePresence initial={false}>
              {highlights.map((highlight) => {
                const isEditing = editingId === highlight.id
                const isConfirmingDelete = confirmingDeleteId === highlight.id
                return (
                  <motion.div
                    key={highlight.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, transition: LIST_ITEM_EXIT_TRANSITION }}
                    transition={LIST_ITEM_TRANSITION}
                  >
                    <Card
                      role="article"
                      className={`resume-version-card ${isEditing ? 'resume-version-card--editing' : 'resume-version-card--readonly'}`}
                      aria-label={`简历亮点: ${highlight.label}`}
                    >
                      <Card.Header className="resume-version-card-header">
                        {isEditing ? (
                          <Input
                            id={`highlight-label-${highlight.id}`}
                            type="text"
                            className="version-label-input"
                            value={highlight.label}
                            autoFocus
                            aria-label={`${highlight.label || '简历亮点'} 名称`}
                            placeholder="亮点名称，例如：技术深度版"
                            onChange={(e) => handleUpdateLabel(highlight.id, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                handleFinishEditing()
                              }
                            }}
                          />
                        ) : readOnly ? (
                          <div className="version-label-readonly">
                            <Sparkles className="version-sparkle-icon" size={13} aria-hidden="true" />
                            <Card.Title className="version-label-text">{highlight.label || '未命名亮点'}</Card.Title>
                          </div>
                        ) : (
                          <div
                            className="version-label-display"
                            onClick={() => {
                              setConfirmingDeleteId(null)
                              setEditingId(highlight.id)
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                setConfirmingDeleteId(null)
                                setEditingId(highlight.id)
                              }
                            }}
                          >
                            <Sparkles className="version-sparkle-icon" size={13} aria-hidden="true" />
                            <Card.Title className="version-label-text">{highlight.label || '未命名亮点'}</Card.Title>
                            <Pencil className="edit-pencil-icon" size={12} aria-hidden="true" />
                          </div>
                        )}

                        {!readOnly && (
                          <div className="version-actions">
                            {isConfirmingDelete ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  className="version-action-btn"
                                  aria-label={`确认删除 ${highlight.label}`}
                                  onPress={() => void handleDeleteHighlight(highlight)}
                                >
                                  确认删除
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="version-action-btn"
                                  aria-label={`取消删除 ${highlight.label}`}
                                  onPress={() => setConfirmingDeleteId(null)}
                                >
                                  取消
                                </Button>
                              </>
                            ) : (
                              <>
                                {isEditing ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    className="version-action-btn"
                                    aria-label={`完成编辑 ${highlight.label}`}
                                    onPress={handleFinishEditing}
                                  >
                                    <Check size={12} aria-hidden="true" />
                                    <span>完成</span>
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="version-action-btn"
                                    aria-label={`编辑 ${highlight.label}`}
                                    onPress={() => setEditingId(highlight.id)}
                                  >
                                    <Pencil size={12} aria-hidden="true" />
                                    <span>编辑</span>
                                  </Button>
                                )}

                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="version-action-btn"
                                  aria-label={`复制 ${highlight.label}`}
                                  onPress={() => void handleDuplicateHighlight(highlight)}
                                >
                                  <Copy size={13} aria-hidden="true" />
                                  <span>复制</span>
                                </Button>

                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="version-action-btn"
                                  aria-label={`删除 ${highlight.label}`}
                                  onPress={() => setConfirmingDeleteId(highlight.id)}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </Card.Header>

                      {isEditing ? (
                        <Card.Content className="resume-version-card-content">
                          <MarkdownEditor
                            id={`highlight-${highlight.id}`}
                            cacheKey={`highlight-${highlight.id}`}
                            value={highlight.content}
                            rows={4}
                            placeholder="编写这条简历亮点的完整正文（支持 Markdown，包含行动动词、量化结果与关键细节）..."
                            onChange={(val) => handleUpdateContent(highlight.id, val)}
                          />
                        </Card.Content>
                      ) : readOnly ? (
                        <Card.Content className="version-content-preview-container">
                          <MarkdownView content={highlight.content} placeholder="暂无亮点内容" />
                        </Card.Content>
                      ) : (
                        <Card.Content
                          className="version-content-preview-container"
                          onClick={() => {
                            setConfirmingDeleteId(null)
                            setEditingId(highlight.id)
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setConfirmingDeleteId(null)
                              setEditingId(highlight.id)
                            }
                          }}
                        >
                          <MarkdownView
                            content={highlight.content}
                            placeholder="暂无亮点内容，点击开始编写（支持 Markdown）..."
                          />
                        </Card.Content>
                      )}
                    </Card>
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </div>
        )}
      </div>

      {!readOnly && (
        <footer className="resume-versions-footer">
          <Button
            type="button"
            variant="secondary"
            fullWidth
            onPress={() => void handleAddHighlight()}
            aria-label="新建简历亮点"
          >
            <Plus className="add-version-icon" size={16} aria-hidden="true" />
            <span>新建简历亮点</span>
          </Button>
        </footer>
      )}

      <ReferenceBlockedModal
        isOpen={blockedDelete !== null}
        title={blockedDelete?.title}
        message={blockedDelete?.message ?? ''}
        onClose={() => setBlockedDelete(null)}
      />
    </div>
  )
}

import { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import { Button, Card, IconChevronLeft, ScrollShadow, Surface } from '@heroui/react'
import { Sparkles } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { EASE_OUT_SMOOTH, INSTANT_TRANSITION } from '../motion'
import { useMediaQuery } from '../useMediaQuery'
import { usePrefersReducedMotion } from '../usePrefersReducedMotion'
import { hasVisibleOverlay } from '../overlayGuard'
import type { WorkContent } from '../../api'
import type { Session } from '../../session'
import { MarkdownEditor } from '../../components/ui/MarkdownEditor'
import { SidebarCollapseRail } from '../../components/ui/SidebarCollapseRail'
import { SaveStatusChip } from '../SaveStatusChip'
import { parseSupplementaryNotes } from './supplementaryNotes'
import { ResumeDescriptionDrawer } from './ResumeDescriptionDrawer'
import { ResumeHighlightsFeed } from './ResumeHighlightsFeed'
import {
  buildInitialDraft,
  getContentSignature,
  toContentPayload,
  type ContentDraft
} from './WorkContentBlock'
import { useSaveQueue } from '../useSaveQueue'
import { useTransientSaveStatus, type SaveStatus } from '../useTransientSaveStatus'

/** 窄屏分界与全站 ADR 006 保持一致：<= 1024px 时右侧简历亮点改用 HeroUI Drawer，绝不挤压主写作区 */
const COMPACT_ZEN_MEDIA_QUERY = '(max-width: 1024px)'

export type ZenFocusEditorProps = {
  isOpen: boolean
  workContent: WorkContent | null
  /** 游客态只读透传给右侧简历亮点流 */
  readOnly?: boolean
  onClose: () => void
  onSaveContent: (draft: ContentDraft, targetId: number) => Promise<void> | void
  /** 简历亮点列表直接读写服务端资源，因此写作区需要携带会话 */
  session: Session
  /** 把写作区的保存态同步上抛给容器汇总表（保持与画布一致的落盘反馈） */
  onSaveStatusChange?: (status: SaveStatus) => void
}

/**
 * Zen 专注写作区（具体经历内容的专属沉浸空间）。
 *
 * 不再叠放臃肿的次级顶栏与面包屑：
 * - 画布左上角轻巧提供「返回经历」（与物理 Esc 共用同一条先 flush 再退出的链路）；
 * - 桌面端右侧「简历亮点」栏通过共享折角把手丝滑折叠；窄屏直接复用 HeroUI Drawer。
 */
export function ZenFocusEditor({
  isOpen,
  workContent,
  readOnly = false,
  onClose,
  onSaveContent,
  session,
  onSaveStatusChange
}: ZenFocusEditorProps) {
  const parsedData = useMemo(
    () => (workContent ? parseSupplementaryNotes(workContent.supplementary_notes) : null),
    [workContent?.supplementary_notes]
  )

  const [draft, setDraft] = useState<ContentDraft>(() =>
    workContent ? buildInitialDraft(workContent, parsedData?.note) : {
      title: '',
      detailed_record: '',
      technical_materials: '',
      result_data: '',
      supplementary_notes: ''
    }
  )

  const isCompactZen = useMediaQuery(COMPACT_ZEN_MEDIA_QUERY)
  const [isDesktopHighlightsOpen, setIsDesktopHighlightsOpen] = useState(true)
  const [isCompactHighlightsOpen, setIsCompactHighlightsOpen] = useState(false)
  const [displaySaveStatus, setDisplaySaveStatus] = useState<SaveStatus>('idle')
  // 侧栏是宽度补间，MotionConfig 的 reducedMotion="user" 不降级宽度，这里显式处理
  const shouldReduceMotion = usePrefersReducedMotion()

  // 保存成功 2.5s 自动归零，与画布卡片及全局顶栏保持同一口径（unsaved 不归零）
  const applyDisplaySaveStatus = useTransientSaveStatus(setDisplaySaveStatus)
  const handleQueueStatusChange = useCallback(
    (next: SaveStatus) => {
      applyDisplaySaveStatus(next)
      onSaveStatusChange?.(next)
    },
    [applyDisplaySaveStatus, onSaveStatusChange]
  )

  const draftRef = useRef(draft)
  draftRef.current = draft

  /**
   * 落盘走保存队列（issue #8）：在途时不丢弃后续草稿，回来补发一笔；防抖与卸载兜底也在队列里。
   */
  const { request: requestSave, flush: flushSave, resetBaseline } =
    useSaveQueue<ContentDraft>({
      getSignature: getContentSignature,
      isSavable: (value) => !!value.title.trim(),
      onStatusChange: handleQueueStatusChange,
      persist: (value) => {
        if (!workContent) return
        return onSaveContent(
          toContentPayload(value, workContent.supplementary_notes),
          workContent.id
        )
      }
    })

  const handleTitleChange = (val: string) => {
    setDraft((prev) => {
      const updated = { ...prev, title: val }
      draftRef.current = updated
      return updated
    })
  }

  const handleRecordChange = (val: string) => {
    setDraft((prev) => {
      const updated = { ...prev, detailed_record: val }
      draftRef.current = updated
      return updated
    })
  }

  /**
   * 区分「换绑到另一条工作内容」与「父级保存回写同一条」：
   * 写作期间本地草稿为唯一真源，父级以新对象回写同一条时不覆盖在途输入。
   */
  const lastSeenWorkContentIdRef = useRef<number | null>(null)

  useEffect(() => {
    if (!workContent) return
    const isOtherContent = lastSeenWorkContentIdRef.current !== workContent.id
    lastSeenWorkContentIdRef.current = workContent.id
    if (!isOtherContent) return
    const parsed = parseSupplementaryNotes(workContent.supplementary_notes)
    const initial = buildInitialDraft(workContent, parsed.note)
    setDraft(initial)
    resetBaseline(initial)
  }, [workContent, resetBaseline])

  // 视口从窄切宽时自动关闭窄屏 Drawer
  useEffect(() => {
    if (!isCompactZen) {
      setIsCompactHighlightsOpen(false)
    }
  }, [isCompactZen])

  // 输入停顿 800ms 自动保存
  useEffect(() => {
    if (!isOpen || !workContent) return
    requestSave(draft)
  }, [draft, isOpen, workContent, requestSave])

  // 退出路径统一走这里：先把最新草稿交给队列（不等结果），再关闭
  const handleExit = useCallback(() => {
    flushSave(draftRef.current)
    onClose()
  }, [flushSave, onClose])

  // 监听物理 Escape 键：精准守卫中文 IME、模态/下拉层（含窄屏 HeroUI Drawer）与右侧亮点编辑态
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (e.isComposing || e.keyCode === 229) return

      // 存在可见弹窗、HeroUI Drawer 或下拉列表时，交由框架浮层自行处理
      if (hasVisibleOverlay()) return

      // 右侧正在编辑某条简历亮点时，Esc 仅交由亮点列表退出该条编辑，不关闭整个 Zen
      if (document.querySelector('.resume-version-card--editing')) return

      handleExit()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, handleExit])

  if (!isOpen || !workContent) return null

  return (
    <Surface
      className="zen-focus-region"
      role="region"
      aria-label={`专注写作区: ${draft.title || workContent.title}`}
    >
      <div className="zen-workspace">
        {/* 左侧主写作区（右侧简历亮点栏收起或窄屏下独占整宽） */}
        <ScrollShadow className="zen-main-writer" orientation="vertical" size={48}>
          <div className="zen-writer-canvas">
            {/* 极简轻行：返回经历 + 静默保存状态 + 窄屏简历亮点入口 */}
            <div className="zen-writer-meta">
              <Button
                size="sm"
                variant="ghost"
                className="zen-exit-btn"
                aria-label="退出专注"
                onPress={handleExit}
              >
                <IconChevronLeft />
                <span>返回经历</span>
              </Button>

              <div className="zen-writer-meta-end">
                <SaveStatusChip saveStatus={displaySaveStatus} />
                {isCompactZen && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="zen-highlights-trigger"
                    aria-label="展开简历亮点"
                    aria-expanded={isCompactHighlightsOpen}
                    onPress={() => setIsCompactHighlightsOpen(true)}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>简历亮点</span>
                  </Button>
                )}
              </div>
            </div>

            {/* 大标题输入 */}
            <div className="zen-title-container">
              <input
                id={`zen-title-${workContent.id}`}
                type="text"
                className="zen-title-input"
                value={draft.title}
                placeholder="输入工作项大标题..."
                aria-label="工作项大标题"
                onChange={(e) => handleTitleChange(e.target.value)}
              />
            </div>

            {/* 沉浸 Markdown 编辑画布 */}
            <div className="zen-editor-wrapper">
              <label
                id={`zen-editor-${workContent.id}-label`}
                htmlFor={`zen-editor-${workContent.id}`}
                className="sr-only"
              >
                草稿正文
              </label>
              <MarkdownEditor
                id={`zen-editor-${workContent.id}`}
                cacheKey={`zen-wc-${workContent.id}-record`}
                value={draft.detailed_record}
                placeholder="在此自由书写项目背景、架构设计、排障推演、核心代码块或量化结果（支持完整 Markdown 排版）..."
                rows={20}
                onChange={handleRecordChange}
              />
            </div>
          </div>
        </ScrollShadow>

        {/* 桌面端：共享极简折角竖条折叠把手 + 右侧可收起简历亮点栏 */}
        {!isCompactZen && (
          <>
            <SidebarCollapseRail
              side="right"
              isCollapsed={!isDesktopHighlightsOpen}
              controlsId="zen-highlights-panel"
              expandLabel="展开简历亮点"
              collapseLabel="收起简历亮点"
              onToggle={() => setIsDesktopHighlightsOpen((prev) => !prev)}
            />

            <AnimatePresence initial={false}>
              {isDesktopHighlightsOpen && (
                <motion.aside
                  id="zen-highlights-panel"
                  key="zen-highlights-sidebar"
                  className="zen-highlights-sidebar"
                  aria-label="简历亮点栏"
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: 380, opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={shouldReduceMotion ? INSTANT_TRANSITION : { duration: 0.26, ease: EASE_OUT_SMOOTH }}
                >
                  <Card variant="secondary" className="zen-highlights-card">
                    <Card.Header className="zen-highlights-header">
                      <Card.Title className="zen-highlights-heading">
                        <Sparkles className="zen-highlights-icon" size={15} aria-hidden="true" />
                        简历亮点
                      </Card.Title>
                    </Card.Header>

                    <Card.Content className="zen-highlights-body">
                      <ResumeHighlightsFeed
                        workContent={workContent}
                        session={session}
                        readOnly={readOnly}
                      />
                    </Card.Content>
                  </Card>
                </motion.aside>
              )}
            </AnimatePresence>
          </>
        )}

        {/* 窄屏 / 平板：直接复用 HeroUI Drawer（自带背板、焦点陷阱、滑入动效与 Esc 关闭） */}
        {isCompactZen && (
          <ResumeDescriptionDrawer
            isOpen={isCompactHighlightsOpen}
            workContent={workContent}
            session={session}
            readOnly={readOnly}
            onClose={() => setIsCompactHighlightsOpen(false)}
          />
        )}
      </div>
    </Surface>
  )
}

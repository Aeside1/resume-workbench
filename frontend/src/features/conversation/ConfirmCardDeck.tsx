import { useEffect, useState } from 'react'
import { Button, TextArea, Tooltip } from '@heroui/react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderKanban,
  MessageSquarePlus,
  Sparkles,
  X
} from 'lucide-react'
import type {
  CardDecisionItem,
  ConfirmationCardPayload,
  DecisionChoice,
  ProposalOperation
} from '../../api'
import { CARD_SWITCH_TRANSITION, DISCLOSURE_TRANSITION } from '../motion'
import { ConfirmCardBody } from './ConfirmCardBody'

type PendingDecision = 'undecided' | DecisionChoice

const OP_LABELS: Record<ProposalOperation, string> = {
  create: '新建',
  update: '修改',
  archive: '归档',
  delete: '删除'
}

const OP_CLASS: Record<ProposalOperation, string> = {
  create: 'create',
  update: 'update',
  archive: 'archive',
  delete: 'delete'
}

type CardGroupKind = 'internship' | 'project'

const INTERNSHIP_HINT_RE = /(实习|公司|科技|有限|集团|网络|信息|银行|研究院|工程师|研发|开发|产品|运营|设计|算法)/

function resolveCardGroupType(card: ConfirmationCardPayload): CardGroupKind {
  if (card.group_type === 'internship' || card.group_type === 'project') {
    return card.group_type
  }
  const payloadType = card.proposed_payload?.type
  if (payloadType === 'internship' || payloadType === 'project') {
    return payloadType
  }
  const snapshotType = card.before_snapshot?.type
  if (snapshotType === 'internship' || snapshotType === 'project') {
    return snapshotType
  }
  const headName = card.path_names[0] ?? ''
  if (headName.includes('·') || INTERNSHIP_HINT_RE.test(headName)) {
    return 'internship'
  }
  return 'project'
}

function splitGroupPathSegment(raw: string): { primary: string; role: string | null } {
  const parts = raw.split(/\s*·\s*/).map((part) => part.trim()).filter(Boolean)
  if (parts.length >= 2) {
    return { primary: parts[0], role: parts.slice(1).join(' · ') }
  }
  return { primary: raw, role: null }
}

function getCardLevelMeta(card: ConfirmationCardPayload, groupKind: CardGroupKind): {
  label: string
  icon: typeof Building2
} {
  if (card.target_level === 'experience_group') {
    return groupKind === 'internship'
      ? { label: '实习经历', icon: Building2 }
      : { label: '项目经历', icon: FolderKanban }
  }
  if (card.target_level === 'work_content') {
    return { label: '工作内容', icon: FileText }
  }
  return { label: '简历亮点', icon: Sparkles }
}

function GroupPathSegment({ name, groupKind }: { name: string; groupKind: CardGroupKind }) {
  const { primary, role } = splitGroupPathSegment(name)
  const PrimaryIcon = groupKind === 'internship' ? Building2 : FolderKanban
  const primaryIconLabel = groupKind === 'internship' ? '公司' : '项目'

  return (
    <span className="cc-path-group" data-group-kind={groupKind}>
      <span className="cc-path-token cc-path-token--primary">
        <PrimaryIcon
          size={13}
          aria-hidden="true"
          className="cc-path-token-icon"
          data-icon-kind={primaryIconLabel}
        />
        <span className="cc-path-name">{primary}</span>
      </span>
      {role && (
        <>
          <span className="cc-path-dot" aria-hidden="true">·</span>
          <span className="cc-path-token cc-path-token--role">
            <Briefcase
              size={13}
              aria-hidden="true"
              className="cc-path-token-icon"
              data-icon-kind="职位"
            />
            <span className="cc-path-name">{role}</span>
          </span>
        </>
      )}
    </span>
  )
}

function getCardSummary(card: ConfirmationCardPayload): string {
  if (card.target_level === 'resume_highlight' && card.path_names.length >= 2) {
    return card.path_names.slice(-2).join(' · ')
  }
  if (card.path_names.length > 0) {
    return card.path_names[card.path_names.length - 1]
  }
  if (typeof card.proposed_payload.title === 'string') return card.proposed_payload.title
  if (typeof card.proposed_payload.name === 'string') return card.proposed_payload.name
  if (typeof card.proposed_payload.label === 'string') return card.proposed_payload.label
  return '资产提议'
}

export type ConfirmCardDeckProps = {
  turnId: string
  cards: ConfirmationCardPayload[]
  settled: boolean
  isSubmitting?: boolean
  submitError?: string | null
  onSubmitDecisions: (decisions: CardDecisionItem[]) => Promise<void> | void
}

function SettledCardRow({ card }: { card: ConfirmationCardPayload }) {
  const [expanded, setExpanded] = useState(false)
  const statusLabel =
    card.status === 'applied'
      ? '已写入'
      : card.status === 'feedback'
        ? '已反馈修改意见'
        : card.status === 'stale'
          ? '已失效'
          : '已拒绝'
  const summary = getCardSummary(card)
  const groupKind = resolveCardGroupType(card)
  const levelMeta = getCardLevelMeta(card, groupKind)
  const LevelIcon = levelMeta.icon

  return (
    <section
      className={`cc-card cc-card--done ${card.status === 'rejected' ? 'is-rejected' : ''}`}
      aria-label={`${statusLabel}：${levelMeta.label} ${summary}`}
    >
      <button
        type="button"
        className="cc-done-row"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        {card.status === 'applied' ? (
          <Check size={14} aria-hidden="true" />
        ) : card.status === 'feedback' ? (
          <MessageSquarePlus size={14} aria-hidden="true" />
        ) : card.status === 'stale' ? (
          <AlertTriangle size={14} aria-hidden="true" />
        ) : (
          <X size={14} aria-hidden="true" />
        )}
        <span className={`cc-done-level cc-done-level--${card.target_level}`}>
          <LevelIcon size={12} aria-hidden="true" />
          <span>{levelMeta.label}</span>
        </span>
        <span className="cc-done-text">
          {statusLabel} · {summary}
        </span>
        <span className="cc-done-toggle">
          <span>{expanded ? '收起' : '展开'}</span>
          <motion.span
            className="cc-expand-chevron"
            aria-hidden="true"
            initial={false}
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={DISCLOSURE_TRANSITION}
          >
            <ChevronDown size={13} />
          </motion.span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="settled-body"
            className="cc-done-collapse"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={DISCLOSURE_TRANSITION}
          >
            <div className="cc-card-body cc-card-body--readonly">
              <ConfirmCardBody card={card} />
              {card.status === 'feedback' && card.feedback && (
                <div className="cc-card-feedback-note is-inline">
                  <span>提交的修改意见</span>
                  <p>{card.feedback}</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

export function ConfirmCardDeck({
  turnId,
  cards,
  settled,
  isSubmitting = false,
  submitError = null,
  onSubmitDecisions
}: ConfirmCardDeckProps) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [slideDirection, setSlideDirection] = useState<1 | -1>(1)
  const [decisions, setDecisions] = useState<Record<string, PendingDecision>>({})
  const [savedFeedbacks, setSavedFeedbacks] = useState<Record<string, string>>({})
  const [draftFeedbacks, setDraftFeedbacks] = useState<Record<string, string>>({})
  const [feedbackOpenMap, setFeedbackOpenMap] = useState<Record<string, boolean>>({})

  useEffect(() => {
    setActiveIndex((idx) => (cards.length === 0 ? 0 : Math.min(idx, cards.length - 1)))
  }, [cards.length])

  // 当后端返回 stale 标记或存在引用删除阻断时，撤销该卡原本可能选中的 confirm 决定，保留其余卡选择与全部草稿
  useEffect(() => {
    setDecisions((prev) => {
      let changed = false
      const next = { ...prev }
      for (const card of cards) {
        const isBlockedDelete =
          card.operation === 'delete' && card.reference_plan_names.length > 0
        if ((card.status === 'stale' || isBlockedDelete) && next[card.card_id] === 'confirm') {
          next[card.card_id] = 'undecided'
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [cards])

  if (cards.length === 0) return null

  if (settled) {
    return (
      <div className="cc-committed-list" aria-label="本轮已执行结果">
        {cards.map((card) => (
          <SettledCardRow key={card.card_id} card={card} />
        ))}
      </div>
    )
  }

  const safeIndex = Math.min(activeIndex, cards.length - 1)
  const currentCard = cards[safeIndex]
  const currentId = currentCard.card_id
  const currentDecision: PendingDecision = decisions[currentId] ?? 'undecided'
  const currentSavedFeedback = savedFeedbacks[currentId] ?? ''
  const currentDraftFeedback = draftFeedbacks[currentId] ?? currentSavedFeedback
  const isFeedbackOpen = Boolean(feedbackOpenMap[currentId])

  const isCardDecided = (card: ConfirmationCardPayload, map: Record<string, PendingDecision>) => {
    const dec = map[card.card_id] ?? 'undecided'
    if (dec === 'undecided') return false
    if (dec === 'feedback') return Boolean((savedFeedbacks[card.card_id] ?? '').trim())
    return true
  }

  const navigateToIndex = (targetIndex: number) => {
    if (targetIndex === activeIndex) return
    setSlideDirection(targetIndex > activeIndex ? 1 : -1)
    setActiveIndex(targetIndex)
  }

  const advanceToNextUndecided = (fromIndex: number, nextMap: Record<string, PendingDecision>) => {
    const forward = cards.findIndex((c, idx) => idx > fromIndex && !isCardDecided(c, nextMap))
    if (forward >= 0) {
      setSlideDirection(1)
      setActiveIndex(forward)
      return
    }
    const backward = cards.findIndex((c, idx) => idx < fromIndex && !isCardDecided(c, nextMap))
    if (backward >= 0) {
      setSlideDirection(-1)
      setActiveIndex(backward)
    }
  }

  const isSingleCard = cards.length === 1

  const handleDecision = (decision: PendingDecision) => {
    if (isSubmitting) return
    if (isSingleCard && (decision === 'confirm' || decision === 'reject')) {
      setDecisions({ ...decisions, [currentId]: decision })
      void onSubmitDecisions([{ card_id: currentId, decision }])
      return
    }
    const nextMap = { ...decisions, [currentId]: decision }
    setDecisions(nextMap)
    if (decision !== 'undecided') {
      advanceToNextUndecided(safeIndex, nextMap)
    }
  }

  const handleSaveFeedback = () => {
    const trimmed = currentDraftFeedback.trim()
    if (!trimmed || isSubmitting) return
    setSavedFeedbacks((prev) => ({ ...prev, [currentId]: trimmed }))
    setDraftFeedbacks((prev) => ({ ...prev, [currentId]: trimmed }))
    setFeedbackOpenMap((prev) => ({ ...prev, [currentId]: false }))
    const nextMap: Record<string, PendingDecision> = { ...decisions, [currentId]: 'feedback' }
    setDecisions(nextMap)
    if (isSingleCard) {
      void onSubmitDecisions([{ card_id: currentId, decision: 'feedback', feedback: trimmed }])
      return
    }
    advanceToNextUndecided(safeIndex, nextMap)
  }

  const allDecided = cards.every((card) => isCardDecided(card, decisions))

  const handleSubmit = () => {
    if (!allDecided || isSubmitting) return
    const payload: CardDecisionItem[] = cards.map((card) => {
      const dec = decisions[card.card_id] as DecisionChoice
      return dec === 'feedback'
        ? { card_id: card.card_id, decision: 'feedback', feedback: savedFeedbacks[card.card_id] }
        : { card_id: card.card_id, decision: dec }
    })
    void onSubmitDecisions(payload)
  }

  const opLabel = OP_LABELS[currentCard.operation]
  const opClass = OP_CLASS[currentCard.operation]
  const groupKind = resolveCardGroupType(currentCard)
  const levelMeta = getCardLevelMeta(currentCard, groupKind)
  const LevelIcon = levelMeta.icon
  const isFeedbackSelected = currentDecision === 'feedback'
  const isRejectSelected = currentDecision === 'reject'
  const isConfirmSelected = currentDecision === 'confirm'
  const isDeleteBlocked =
    currentCard.operation === 'delete' && currentCard.reference_plan_names.length > 0
  const isStale = currentCard.status === 'stale'
  const confirmDisabled = isDeleteBlocked || isStale || isSubmitting
  const pathNames = currentCard.path_names.length > 0 ? currentCard.path_names : [getCardSummary(currentCard)]
  const fullPathText = pathNames.join(' › ')
  const isSinglePath = pathNames.length === 1

  return (
    <div className="cc-deck" data-turn-id={turnId}>
      <motion.section
        key={currentCard.card_id}
        className={`cc-card cc-card--${opClass} cc-card--level-${currentCard.target_level}`}
        data-target-level={currentCard.target_level}
        aria-label={`${opLabel}${levelMeta.label}：${pathNames.join(' / ')}`}
        initial={cards.length > 1 ? { opacity: 0, x: slideDirection > 0 ? 14 : -14 } : false}
        animate={{ opacity: 1, x: 0 }}
        transition={CARD_SWITCH_TRANSITION}
      >
        <header className="cc-card-header">
          <div className="cc-card-meta-row">
            <div className="cc-card-category">
              <span className="cc-card-category-label">{opLabel}</span>
              <span
                className={`cc-card-level-badge cc-card-level-badge--${currentCard.target_level}`}
                data-level-badge={currentCard.target_level}
              >
                <LevelIcon size={13} aria-hidden="true" />
                <span>{levelMeta.label}</span>
              </span>
            </div>
            <Tooltip delay={260} closeDelay={100}>
              <Tooltip.Trigger className="cc-card-path-trigger" tabIndex={0}>
                <nav
                  className="cc-card-path"
                  aria-label="卡片所属对象"
                  data-full-path={fullPathText}
                >
                  {pathNames.map((part, idx) => {
                    const isCurrent = idx === pathNames.length - 1
                    const isMiddle = idx > 0 && !isCurrent
                    return (
                      <span
                        className={[
                          'cc-path-item',
                          isCurrent ? 'is-current' : 'is-parent',
                          isMiddle ? 'cc-path-item--middle' : '',
                          isSinglePath ? 'cc-path-item--only' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        key={`${idx}-${part}`}
                      >
                        {idx > 0 && <ChevronRight size={13} aria-hidden="true" className="cc-path-sep" />}
                        {idx === 0 ? (
                          <GroupPathSegment name={part} groupKind={groupKind} />
                        ) : (
                          <span className="cc-path-name">{part}</span>
                        )}
                      </span>
                    )
                  })}
                </nav>
              </Tooltip.Trigger>
              <Tooltip.Content placement="top end" showArrow className="cc-path-tooltip">
                <span>{fullPathText}</span>
              </Tooltip.Content>
            </Tooltip>
          </div>
        </header>

        <div className="cc-card-body">
          <ConfirmCardBody card={currentCard} />
        </div>

        {(isStale || currentCard.error_detail) && (
          <div className="cc-card-conflict" role="alert">
            <AlertTriangle size={15} aria-hidden="true" />
            <div className="cc-card-conflict-body">
              <p className="cc-card-conflict-title">
                {isStale ? '卡片已失效' : '提交受阻'}
              </p>
              <p className="cc-card-conflict-msg">
                {currentCard.error_detail ?? '关联对象已被修改，请改选「反馈」重写或「拒绝」。'}
              </p>
            </div>
          </div>
        )}

        {currentSavedFeedback && !isFeedbackOpen && (
          <div className={`cc-card-feedback-note ${isFeedbackSelected ? '' : 'is-inactive'}`}>
            <div className="cc-card-feedback-head">
              <span>{isFeedbackSelected ? '已登记修改意见' : '已保存的反馈草稿'}</span>
              <button
                type="button"
                className="cc-link"
                onClick={() => {
                  setDraftFeedbacks((prev) => ({ ...prev, [currentId]: currentSavedFeedback }))
                  setFeedbackOpenMap((prev) => ({ ...prev, [currentId]: true }))
                }}
              >
                编辑意见
              </button>
            </div>
            <p>{currentSavedFeedback}</p>
          </div>
        )}

        <AnimatePresence initial={false}>
          {isFeedbackOpen && (
            <motion.div
              key="feedback-form"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={DISCLOSURE_TRANSITION}
              style={{ overflow: 'hidden' }}
            >
              <div className="cc-card-feedback-form">
                <div className="cc-card-feedback-field">
                  <TextArea
                    aria-label="对这张卡片的反馈"
                    rows={2}
                    fullWidth
                    autoFocus
                    value={currentDraftFeedback}
                    onChange={(event) => {
                      const val = event.target.value
                      setDraftFeedbacks((prev) => ({ ...prev, [currentId]: val }))
                    }}
                    placeholder="告诉 Agent 这张卡片哪里不合适、希望怎么调整"
                  />
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => setFeedbackOpenMap((prev) => ({ ...prev, [currentId]: false }))}
                >
                  取消
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={!currentDraftFeedback.trim() || isSubmitting}
                  onPress={handleSaveFeedback}
                >
                  {isSingleCard ? (isSubmitting ? '正在提交...' : '提交反馈') : '保存反馈'}
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <footer className="cc-card-footer">
          {isSingleCard && isSubmitting && (
            <span className="cc-card-submitting-hint">正在执行...</span>
          )}
          <div className="cc-card-actions" role="group" aria-label="本卡片处理决定">
            <Button
              size="sm"
              variant={isFeedbackSelected ? 'primary' : 'outline'}
              className={`cc-decision-btn cc-decision-btn--feedback ${isFeedbackSelected ? 'is-selected' : ''}`}
              aria-pressed={isFeedbackSelected}
              isDisabled={isSubmitting}
              onPress={() => {
                if (!isSingleCard && !isFeedbackOpen && currentSavedFeedback && !isFeedbackSelected) {
                  handleDecision('feedback')
                } else {
                  setFeedbackOpenMap((prev) => ({ ...prev, [currentId]: !prev[currentId] }))
                }
              }}
            >
              {isFeedbackSelected && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
              反馈
            </Button>
            <Button
              size="sm"
              variant={isRejectSelected ? 'danger' : 'outline'}
              className={`cc-decision-btn cc-decision-btn--reject ${isRejectSelected ? 'is-selected' : ''}`}
              aria-pressed={isRejectSelected}
              isDisabled={isSubmitting}
              onPress={() => handleDecision(isSingleCard ? 'reject' : isRejectSelected ? 'undecided' : 'reject')}
            >
              {isRejectSelected && <X size={15} strokeWidth={2.5} aria-hidden="true" />}
              拒绝
            </Button>
            <Button
              size="sm"
              variant="outline"
              className={`cc-decision-btn cc-decision-btn--confirm ${isConfirmSelected ? 'is-selected' : ''}`}
              aria-pressed={isConfirmSelected}
              isDisabled={confirmDisabled}
              onPress={() => handleDecision(isSingleCard ? 'confirm' : isConfirmSelected ? 'undecided' : 'confirm')}
            >
              {isConfirmSelected && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
              {isDeleteBlocked ? '暂不可删除' : '确认'}
            </Button>
          </div>
        </footer>
      </motion.section>

      {submitError && (
        <div className="cc-round-error" role="alert">
          {submitError}
        </div>
      )}

      {!isSingleCard && (
        <div className="cc-round-bar" aria-label="本轮卡片切换与提交">
          <div className="cc-card-pager">
            <Button
              size="sm"
              variant="ghost"
              isIconOnly
              aria-label="上一张卡片"
              isDisabled={safeIndex === 0 || isSubmitting}
              onPress={() => navigateToIndex(Math.max(0, safeIndex - 1))}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <span className="cc-card-pager-count">
              {safeIndex + 1} / {cards.length}
            </span>
            <Button
              size="sm"
              variant="ghost"
              isIconOnly
              aria-label="下一张卡片"
              isDisabled={safeIndex === cards.length - 1 || isSubmitting}
              onPress={() => navigateToIndex(Math.min(cards.length - 1, safeIndex + 1))}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
          <Button
            size="sm"
            variant="primary"
            className="cc-round-submit"
            isDisabled={!allDecided || isSubmitting}
            onPress={handleSubmit}
          >
            {isSubmitting ? '正在执行...' : '提交本轮决定'}
          </Button>
        </div>
      )}
    </div>
  )
}

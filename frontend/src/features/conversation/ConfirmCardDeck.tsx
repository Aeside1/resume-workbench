import { useEffect, useState } from 'react'
import { Button, TextArea } from '@heroui/react'
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  MessageSquarePlus,
  X
} from 'lucide-react'
import type {
  CardDecisionItem,
  ConfirmationCardPayload,
  DecisionChoice,
  ProposalOperation
} from '../../api'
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

  return (
    <section
      className={`cc-card cc-card--done ${card.status === 'rejected' ? 'is-rejected' : ''}`}
      aria-label={`${statusLabel}：${summary}`}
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
        <span className="cc-done-text">
          {statusLabel} · {summary}
        </span>
        <span className="cc-done-toggle">{expanded ? '收起' : '展开'}</span>
      </button>
      {expanded && (
        <div className="cc-card-body cc-card-body--readonly">
          <ConfirmCardBody card={card} />
          {card.status === 'feedback' && card.feedback && (
            <div className="cc-card-feedback-note is-inline">
              <span>提交的修改意见</span>
              <p>{card.feedback}</p>
            </div>
          )}
        </div>
      )}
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

  const advanceToNextUndecided = (fromIndex: number, nextMap: Record<string, PendingDecision>) => {
    const forward = cards.findIndex((c, idx) => idx > fromIndex && !isCardDecided(c, nextMap))
    if (forward >= 0) {
      setActiveIndex(forward)
      return
    }
    const backward = cards.findIndex((c, idx) => idx < fromIndex && !isCardDecided(c, nextMap))
    if (backward >= 0) {
      setActiveIndex(backward)
    }
  }

  const handleDecision = (decision: PendingDecision) => {
    const nextMap = { ...decisions, [currentId]: decision }
    setDecisions(nextMap)
    if (decision !== 'undecided') {
      advanceToNextUndecided(safeIndex, nextMap)
    }
  }

  const handleSaveFeedback = () => {
    const trimmed = currentDraftFeedback.trim()
    if (!trimmed) return
    setSavedFeedbacks((prev) => ({ ...prev, [currentId]: trimmed }))
    setDraftFeedbacks((prev) => ({ ...prev, [currentId]: trimmed }))
    setFeedbackOpenMap((prev) => ({ ...prev, [currentId]: false }))
    const nextMap: Record<string, PendingDecision> = { ...decisions, [currentId]: 'feedback' }
    setDecisions(nextMap)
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
  const isFeedbackSelected = currentDecision === 'feedback'
  const isRejectSelected = currentDecision === 'reject'
  const isConfirmSelected = currentDecision === 'confirm'
  const isDeleteBlocked =
    currentCard.operation === 'delete' && currentCard.reference_plan_names.length > 0
  const isStale = currentCard.status === 'stale'
  const confirmDisabled = isDeleteBlocked || isStale || isSubmitting
  const pathNames = currentCard.path_names.length > 0 ? currentCard.path_names : [getCardSummary(currentCard)]

  return (
    <div className="cc-deck" data-turn-id={turnId}>
      <section
        className={`cc-card cc-card--${opClass}`}
        aria-label={`${opLabel}：${pathNames.join(' / ')}`}
      >
        <header className="cc-card-header">
          <div className="cc-card-meta-row">
            <div className="cc-card-category">
              <span className="cc-card-category-label">{opLabel}</span>
            </div>
            <nav className="cc-card-path" aria-label="卡片所属对象">
              {pathNames.map((part, idx) => (
                <span
                  className={`cc-path-item ${idx === pathNames.length - 1 ? 'is-current' : ''}`}
                  key={`${idx}-${part}`}
                >
                  {idx > 0 && <ChevronRight size={14} aria-hidden="true" className="cc-path-sep" />}
                  <span className="cc-path-name">{part}</span>
                </span>
              ))}
            </nav>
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

        {isFeedbackOpen && (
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
              isDisabled={!currentDraftFeedback.trim()}
              onPress={handleSaveFeedback}
            >
              保存反馈
            </Button>
          </div>
        )}

        <footer className="cc-card-footer">
          <div className="cc-card-actions" role="group" aria-label="本卡片处理决定">
            <Button
              size="sm"
              variant={isFeedbackSelected ? 'primary' : 'outline'}
              className={`cc-decision-btn cc-decision-btn--feedback ${isFeedbackSelected ? 'is-selected' : ''}`}
              aria-pressed={isFeedbackSelected}
              isDisabled={isSubmitting}
              onPress={() => {
                if (!isFeedbackOpen && currentSavedFeedback && !isFeedbackSelected) {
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
              onPress={() => handleDecision(isRejectSelected ? 'undecided' : 'reject')}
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
              onPress={() => handleDecision(isConfirmSelected ? 'undecided' : 'confirm')}
            >
              {isConfirmSelected && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
              {isDeleteBlocked ? '暂不可删除' : '确认'}
            </Button>
          </div>
        </footer>
      </section>

      {submitError && (
        <div className="cc-round-error" role="alert">
          {submitError}
        </div>
      )}

      <div className="cc-round-bar" aria-label="本轮卡片切换与提交">
        {cards.length > 1 && (
          <div className="cc-card-pager">
            <Button
              size="sm"
              variant="ghost"
              isIconOnly
              aria-label="上一张卡片"
              isDisabled={safeIndex === 0 || isSubmitting}
              onPress={() => setActiveIndex((idx) => Math.max(0, idx - 1))}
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
              onPress={() => setActiveIndex((idx) => Math.min(cards.length - 1, idx + 1))}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        )}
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
    </div>
  )
}

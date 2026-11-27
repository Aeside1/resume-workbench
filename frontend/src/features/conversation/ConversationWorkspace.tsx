import { useCallback, useEffect, useState } from 'react'
import { Button, Card, CloseIcon, Input, TextArea } from '@heroui/react'
import {
  Briefcase,
  History,
  LogIn,
  MessageSquare,
  MessageSquarePlus,
  SendHorizontal,
  Sparkles
} from 'lucide-react'
import { isGuestSession, type Session } from '../../session'
import { toast } from '../../components/ui/Toast'

const COMPACT_MEDIA_QUERY = '(max-width: 640px)'

function useCompactMediaQuery(): boolean {
  const read = () => (typeof window === 'undefined' ? false : window.matchMedia(COMPACT_MEDIA_QUERY).matches)
  const [matches, setMatches] = useState(read)

  useEffect(() => {
    const list = window.matchMedia(COMPACT_MEDIA_QUERY)
    const sync = () => setMatches(list.matches)
    sync()
    list.addEventListener('change', sync)
    return () => list.removeEventListener('change', sync)
  }, [])

  return matches
}

export type ConversationWorkspaceProps = {
  session: Session
  onRequestAuth?: () => void
  onExploreSamples?: () => void
}

const STARTER_PROMPTS = [
  '从一段经历开始',
  '继续完善某段经历',
  '为某项工作提炼亮点'
] as const

export function ConversationWorkspace({
  session,
  onRequestAuth,
  onExploreSamples
}: ConversationWorkspaceProps) {
  const isGuest = isGuestSession(session)
  const isCompact = useCompactMediaQuery()
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const closeHistory = useCallback(() => setIsHistoryOpen(false), [])
  const isHistoryPanelOpen = isCompact && isHistoryOpen

  useEffect(() => {
    if (!isCompact) setIsHistoryOpen(false)
  }, [isCompact])

  useEffect(() => {
    if (!isHistoryPanelOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsHistoryOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isHistoryPanelOpen])

  if (isGuest) {
    return (
      <div className="conversation-guest-shell">
        <Card
          className="conversation-guest-card"
          role="region"
          aria-label="登录后使用 Agent 对话"
        >
          <Card.Header>
            <div className="conversation-guest-heading">
              <span className="conversation-guest-badge" aria-hidden="true">
                <MessageSquare size={18} />
              </span>
              <div>
                <p className="eyebrow">对话控制台</p>
                <Card.Title>登录后使用 Agent 对话</Card.Title>
              </div>
            </div>
            <Card.Description className="conversation-guest-description">
              登录后可以通过自然语言与 Agent 梳理实习或项目经历、整理具体工作内容并提炼简历亮点；所有改动均经确认卡片审阅后写入。
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <div className="conversation-guest-actions">
              <Button variant="primary" onPress={onRequestAuth}>
                <LogIn size={16} aria-hidden="true" />
                <span>登录 / 注册</span>
              </Button>
              {onExploreSamples && (
                <Button variant="secondary" onPress={onExploreSamples}>
                  <Briefcase size={16} aria-hidden="true" />
                  <span>浏览只读示例</span>
                </Button>
              )}
            </div>
          </Card.Content>
        </Card>
      </div>
    )
  }

  return (
    <div
      className={[
        'conversation-workspace',
        isCompact ? 'conversation-workspace--compact' : ''
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {isHistoryPanelOpen && (
        <div
          className="conversation-history-scrim"
          aria-hidden="true"
          onClick={closeHistory}
        />
      )}

      <aside
        id="conversation-history-panel"
        aria-label="对话历史"
        aria-hidden={isCompact && !isHistoryPanelOpen ? true : undefined}
        inert={isCompact && !isHistoryPanelOpen ? true : undefined}
        className={[
          'conversation-history',
          isCompact ? 'conversation-history--drawer' : '',
          isHistoryPanelOpen ? 'conversation-history--drawer-open' : ''
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="conversation-history-header">
          <Button
            variant="secondary"
            fullWidth
            onPress={() => toast.info('新对话能力将在后续版本接入')}
          >
            <MessageSquarePlus size={16} aria-hidden="true" />
            <span>新对话</span>
          </Button>
          {isCompact && (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="关闭对话历史"
              onPress={closeHistory}
            >
              <CloseIcon width={16} height={16} aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className="conversation-history-search">
          <Input aria-label="搜索对话" placeholder="搜索对话" fullWidth disabled />
        </div>

        <div className="conversation-history-list" role="region" aria-label="历史对话列表">
          <div className="conversation-history-empty">
            <MessageSquare size={20} aria-hidden="true" />
            <p className="conversation-history-empty-title">暂无历史对话</p>
            <p className="conversation-history-empty-copy">
              对话记录将保留在这里，支持新建、重命名与搜索。
            </p>
          </div>
        </div>
      </aside>

      <section className="conversation-main" aria-label="主对话区">
        {isCompact && (
          <div className="conversation-mobile-bar">
            <Button
              size="sm"
              variant="ghost"
              aria-label="打开对话历史"
              aria-expanded={isHistoryPanelOpen}
              aria-controls="conversation-history-panel"
              onPress={() => setIsHistoryOpen(true)}
            >
              <History size={16} aria-hidden="true" />
              <span>对话历史</span>
            </Button>
          </div>
        )}

        <div className="conversation-stage">
          <div className="conversation-placeholder-hero">
            <span className="conversation-placeholder-icon" aria-hidden="true">
              <Sparkles size={22} />
            </span>
            <h2 className="conversation-placeholder-title">对话即控制台</h2>
            <p className="conversation-placeholder-copy">
              通过自然语言梳理过往经历、整理具体工作内容与简历亮点；所有写入操作都会以只读确认卡片形式交由你审阅确认。
            </p>
            <div className="conversation-starter-list" aria-label="常用对话开头示例">
              {STARTER_PROMPTS.map((prompt) => (
                <span key={prompt} className="conversation-starter-chip">
                  {prompt}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="conversation-composer-shell">
          <div className="conversation-composer-row">
            <div className="conversation-composer-field">
              <TextArea
                aria-label="输入消息"
                rows={2}
                fullWidth
                disabled
                placeholder="输入消息（Agent 对话引擎将在后续版本接入）"
              />
            </div>
            <Button isIconOnly variant="primary" aria-label="发送消息" isDisabled>
              <SendHorizontal size={16} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}

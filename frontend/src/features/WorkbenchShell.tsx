import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Card, Kbd } from '@heroui/react'
import {
  ArrowRight,
  Briefcase,
  FileText,
  LayoutDashboard,
  MessageSquare,
  PanelRight,
  PanelRightClose
} from 'lucide-react'
import { motion } from 'framer-motion'
import { api, type ExperienceGroup, type ResumePlan } from '../api'
import { isGuestSession, type Session } from '../session'
import { AppShell, type AppNavItem, type AppShellMode } from './AppShell'
import { ConfirmDiscardModal } from './ConfirmDiscardModal'
import { FocusTopbar, type FocusBreadcrumbLevel } from './FocusTopbar'
import { GuestBanner } from './GuestBanner'
import { WorkAreaHeader } from './WorkAreaHeader'
import { ConversationWorkspace } from './conversation/ConversationWorkspace'
import {
  DEFAULT_SYSTEM_MODEL_NAME,
  DEFAULT_SYSTEM_PROVIDER,
  formatProviderDisplayName,
  type SystemModelDefaultsInfo
} from './conversation/modelSettings'
import { ModelSettingsModal } from './conversation/ModelSettingsModal'
import { ExperienceHubPanel } from './hub/ExperienceHubPanel'
import { GuestPlanGate } from './plans/GuestPlanGate'
import { PlanEditor } from './plans/PlanEditor'
import { PlanHubPanel } from './plans/PlanHubPanel'
import { FocusCanvasContainer, type ZenTopbarState } from './canvas/FocusCanvasContainer'
import type { SaveStatus } from './useTransientSaveStatus'
import { CONTENT_SETTLE_FROM, CONTENT_SETTLE_TO, CONTENT_SETTLE_TRANSITION } from './motion'
import { ToastProvider, toast } from '../components/ui/Toast'

type Props = { session: Session; onLogout?: () => void; onRequestAuth?: () => void }
type View = 'conversation' | 'dashboard' | 'experiences' | 'plans'

/** 内容区是否展开了某个对象（分组画布 / 简历方案编辑器）；外壳形态由它推导（04g） */
type WorkbenchStage = 'hub' | 'expanded'

export function WorkbenchShell({ session, onLogout, onRequestAuth }: Props) {
  const isGuest = isGuestSession(session)
  const [view, setView] = useState<View>('conversation')
  const [stage, setStage] = useState<WorkbenchStage>('hub')
  const [activeExperience, setActiveExperience] = useState<ExperienceGroup | null>(null)
  const [activePlan, setActivePlan] = useState<ResumePlan | null>(null)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [isCanvasDirty, setIsCanvasDirty] = useState(false)
  const [pendingDiscardPrompt, setPendingDiscardPrompt] = useState<{
    message: string
    confirmLabel: string
    onProceed: () => void
  } | null>(null)
  const [isModelSettingsOpen, setIsModelSettingsOpen] = useState(false)
  const [modelSettingsRevision, setModelSettingsRevision] = useState(0)
  const [systemModelDefaults, setSystemModelDefaults] = useState<SystemModelDefaultsInfo>({
    provider: DEFAULT_SYSTEM_PROVIDER,
    model: DEFAULT_SYSTEM_MODEL_NAME,
    configured: true
  })

  useEffect(() => {
    if (isGuest) return
    Promise.resolve(api.systemModelDefaults(session.token))
      .then((res) => {
        if (!res || typeof res !== 'object') return
        setSystemModelDefaults((prev) => ({
          provider:
            typeof res.provider === 'string' && res.provider.trim()
              ? res.provider.trim()
              : prev.provider,
          model:
            typeof res.model === 'string' && res.model.trim()
              ? res.model.trim()
              : prev.model,
          configured: typeof res.configured === 'boolean' ? res.configured : prev.configured
        }))
      })
      .catch(() => {})
  }, [isGuest, session.token])
  // 展开专注后页头由内容区自己渲染（FocusTopbar，04k）：
  // 工作项实时标题、伴随栏开合、关闭命令（计数下行）均由外壳持有。
  const [zen, setZen] = useState<ZenTopbarState>({ isOpen: false, title: '' })
  const [isCompanionOpen, setIsCompanionOpen] = useState(true)
  const [zenExitSignal, setZenExitSignal] = useState(0)
  // 退出动画进行中（04m）：页头跟着写作区一起淡出，动画结束由容器提交关闭
  const [isFocusExiting, setIsFocusExiting] = useState(false)
  // 「从关到开」那一次才重置伴随栏；否则标题每敲一个字都会调用 onZenChange
  // 并把用户刚收起的伴随栏重新展开。
  const zenOpenRef = useRef(false)

  // 脏判据修正（issue 12 D1）：所有离开路径都要读「当前」值，而 setState 是异步的，
  // 因此同时写入 ref，避免用陈旧闭包值误弹「放弃修改」确认框。
  const canvasDirtyRef = useRef(false)
  const updateCanvasDirty = useCallback((dirty: boolean) => {
    canvasDirtyRef.current = dirty
    setIsCanvasDirty(dirty)
  }, [])

  const resetZenState = useCallback(() => {
    setZen({ isOpen: false, title: '' })
    setIsFocusExiting(false)
    // 这两条离开路径直接卸载画布，不会下发 isOpen:false，所以开合跟踪要在这里显式归零，
    // 否则下次展开专注时伴随栏不会按「新会话」的约定重新展开。
    zenOpenRef.current = false
    updateCanvasDirty(false)
  }, [updateCanvasDirty])

  const handleSelectExperience = (group: ExperienceGroup) => {
    setActiveExperience(group)
    setStage('expanded')
    updateCanvasDirty(false)
  }

  const commitExitFocus = useCallback(() => {
    setStage('hub')
    setActiveExperience(null)
    resetZenState()
  }, [resetZenState])

  const handleExitFocus = useCallback(() => {
    if (canvasDirtyRef.current) {
      setPendingDiscardPrompt({
        message: '当前有未保存的工作内容编辑，确定要放弃修改并退出吗？',
        confirmLabel: '放弃修改并退出',
        onProceed: commitExitFocus
      })
      return
    }
    commitExitFocus()
  }, [commitExitFocus])

  // 简历方案编辑器同样进入专注场景（ADR 005 §2.5）：内容区页头换面包屑，
  // 让中间那一栏（简历编排主工作面）拿到全部宽度。方案的结构性变更即时落库，
  // 因此不需要「未保存就离开」的确认。
  const handleSelectPlan = (plan: ResumePlan) => {
    setActivePlan(plan)
    setStage('expanded')
    resetZenState()
  }

  const handleExitPlan = () => {
    setStage('hub')
    setActivePlan(null)
    resetZenState()
  }

  const commitNavChange = useCallback((nextView: View) => {
    setView(nextView)
    setStage('hub')
    setActiveExperience(null)
    setActivePlan(null)
    resetZenState()
  }, [resetZenState])

  const handleNavClick = useCallback((nextView: View) => {
    if (canvasDirtyRef.current) {
      setPendingDiscardPrompt({
        message: '当前有未保存的工作内容编辑，确定要放弃修改并离开吗？',
        confirmLabel: '放弃修改并离开',
        onProceed: () => commitNavChange(nextView)
      })
      return
    }
    commitNavChange(nextView)
  }, [commitNavChange])

  // FocusCanvasContainer 上报专注展开状态与（就地编辑中的）工作项实时标题
  const handleZenChange = useCallback(({ isOpen, title }: ZenTopbarState) => {
    if (isOpen && !zenOpenRef.current) setIsCompanionOpen(true)
    if (!isOpen) setIsFocusExiting(false)
    zenOpenRef.current = isOpen
    setZen({ isOpen, title })
  }, [])

  // 退出动画开始（容器上报）：页头与写作区一起淡出（04m）。
  // 直接离开画布的路径（面包屑第 1 级 / 顶栏导航）不触发它——那块交给外壳自己的视图切换动画。
  const handleZenCloseStart = useCallback(() => setIsFocusExiting(true), [])

  // 面包屑中间级 / 顶栏返回按钮 = 从 Zen 回到画布。
  // 关闭命令下发给 Zen 自身（与 Esc 同一条 handleExit 路径，先 flush 再关），
  // 而不是由外壳直接卸载，否则会绕过 flush 保存（ADR 004 §2.4）。
  const handleBackToCanvas = useCallback(() => setZenExitSignal((n) => n + 1), [])

  const handleOpenSettings = useCallback(() => {
    if (isGuest) {
      toast.info('请先登录后再配置个人模型，配置仅保存在本地浏览器')
      return
    }
    setIsModelSettingsOpen(true)
  }, [isGuest])

  const handleModelSettingsSaved = useCallback(
    (usingPersonalModel: boolean) => {
      setModelSettingsRevision((prev) => prev + 1)
      const providerLabel = formatProviderDisplayName(systemModelDefaults.provider)
      toast.success(
        usingPersonalModel
          ? '已保存并启用个人模型配置（仅保存在当前浏览器本地）'
          : `已切换为系统默认模型（${providerLabel} · ${systemModelDefaults.model}）`
      )
    },
    [systemModelDefaults.model, systemModelDefaults.provider]
  )

  const navigationItems: AppNavItem[] = [
    {
      id: 'conversation',
      label: '对话',
      icon: <MessageSquare size={15} aria-hidden="true" />,
      active: view === 'conversation',
      onSelect: () => handleNavClick('conversation')
    },
    {
      id: 'dashboard',
      label: '工作台概览',
      icon: <LayoutDashboard size={15} aria-hidden="true" />,
      active: view === 'dashboard',
      onSelect: () => handleNavClick('dashboard')
    },
    {
      id: 'experiences',
      label: '经历内容',
      icon: <Briefcase size={15} aria-hidden="true" />,
      active: view === 'experiences',
      onSelect: () => handleNavClick('experiences')
    },
    {
      id: 'plans',
      label: '简历方案',
      icon: <FileText size={15} aria-hidden="true" />,
      active: view === 'plans',
      onSelect: () => handleNavClick('plans')
    }
  ]

  const isFocusOpen = view === 'experiences' && stage === 'expanded' && zen.isOpen
  const isWorkspaceOpen = stage === 'expanded'
  const shellMode: AppShellMode =
    view === 'conversation' ? 'conversation' : stage === 'hub' ? 'hub' : 'workspace'

  // 专注页头（内容区自带）的面包屑：经历内容 / <分组名> / <工作项标题>；末级不可点且实时更新。
  const focusTrail: FocusBreadcrumbLevel[] = activeExperience
    ? [
        { label: '经历内容', onPress: handleExitFocus },
        { label: activeExperience.name, onPress: handleBackToCanvas },
        { label: zen.title.trim() || '未命名工作项' }
      ]
    : [{ label: '经历内容' }]

  const focusActions = isFocusOpen ? (
    <>
      <span className="focus-esc-hint">
        <Kbd>Esc</Kbd>
        <span>退出专注</span>
      </span>
      <Button
        size="sm"
        variant={isCompanionOpen ? 'secondary' : 'ghost'}
        aria-label={isCompanionOpen ? '收起伴随栏' : '展开伴随栏'}
        onPress={() => setIsCompanionOpen((prev) => !prev)}
      >
        {isCompanionOpen
          ? <PanelRightClose size={14} aria-hidden="true" />
          : <PanelRight size={14} aria-hidden="true" />}
        <span>{isCompanionOpen ? '收起伴随栏' : '展开伴随栏'}</span>
      </Button>
    </>
  ) : undefined

  return (
    <ToastProvider>
      <AppShell
        session={session}
        onLogout={onLogout}
        onRequestAuth={onRequestAuth}
        onOpenSettings={handleOpenSettings}
        navigationItems={navigationItems}
        mode={shellMode}
        isFocusOpen={isFocusOpen}
      >
        {isGuest && view !== 'conversation' && <GuestBanner onRequestAuth={onRequestAuth} />}
        <motion.div
          key={
            view === 'experiences'
              ? isWorkspaceOpen && activeExperience
                ? `canvas-${activeExperience.id}`
                : 'hub-experiences'
              : view === 'plans' && activePlan
                ? `plan-${activePlan.id}`
                : view
          }
          initial={CONTENT_SETTLE_FROM}
          animate={CONTENT_SETTLE_TO}
          transition={CONTENT_SETTLE_TRANSITION}
          className="workbench-view-container"
        >
          {view === 'conversation' && (
            <ConversationWorkspace
              session={session}
              onRequestAuth={onRequestAuth}
              onExploreSamples={isGuest ? () => handleNavClick('experiences') : undefined}
              modelSettingsRevision={modelSettingsRevision}
              defaultModelName={systemModelDefaults.model}
              systemModelDefaults={systemModelDefaults}
              onOpenModelSettings={handleOpenSettings}
            />
          )}

          {view === 'experiences' && (
            isWorkspaceOpen && activeExperience ? (
              <>
                {/* 展开专注时页头换成专注页头（面包屑 + 保存态 + 场景动作），
                    与画布页头是「二选一」而不是叠加——一屏只有一条页头（04k） */}
                {isFocusOpen ? (
                  <FocusTopbar
                    trail={focusTrail}
                    backLabel="返回画布"
                    onBack={handleBackToCanvas}
                    saveStatus={saveStatus}
                    actions={focusActions}
                    isExiting={isFocusExiting}
                  />
                ) : (
                  <WorkAreaHeader
                    backLabel="返回经历内容"
                    onBack={handleExitFocus}
                    saveStatus={saveStatus}
                  />
                )}
                <FocusCanvasContainer
                  session={session}
                  group={activeExperience}
                  readOnly={isGuest}
                  onSaveStatusChange={setSaveStatus}
                  onDirtyChange={updateCanvasDirty}
                  onUpdateGroup={setActiveExperience}
                  onZenChange={handleZenChange}
                  isCompanionOpen={isCompanionOpen}
                  zenExitSignal={zenExitSignal}
                  onZenCloseStart={handleZenCloseStart}
                />
              </>
            ) : (
              <ExperienceHubPanel
                session={session}
                readOnly={isGuest}
                onSelectExperience={handleSelectExperience}
                onGoToConversation={isGuest ? undefined : () => handleNavClick('conversation')}
              />
            )
          )}

          {view === 'dashboard' && (
            <div className="dashboard-view">
              <div className="page-heading">
                <div>
                  <p className="eyebrow">个人职业工作台</p>
                  <h2 className="workbench-title">{isGuest ? '游客工作台' : session.user.email}</h2>
                </div>
                <p className="page-context">{isGuest ? '未登录 · 示例只读' : '查看最近编辑的内容'}</p>
              </div>

              <section className="dashboard-section" aria-label="工作台快速入口">
                <div className="dashboard-section-header">
                  <h3 className="dashboard-section-title">继续整理你的职业经历</h3>
                  <p className="dashboard-section-desc">
                    通过对话快速梳理经历与亮点，在经历内容中精细微调，并在简历方案中按岗位组合输出。
                  </p>
                </div>

                <div className="dashboard-grid">
                  <Card
                    role="article"
                    className="dashboard-entry-card dashboard-entry-card--primary"
                  >
                    <div
                      className="dashboard-entry-body"
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNavClick('conversation')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleNavClick('conversation')
                        }
                      }}
                    >
                      <Card.Header className="dashboard-entry-header">
                        <div className="dashboard-entry-top">
                          <span className="dashboard-entry-icon dashboard-entry-icon--primary" aria-hidden="true">
                            <MessageSquare size={18} />
                          </span>
                          <span className="entry-kicker">主控制台</span>
                        </div>
                        <Card.Title className="dashboard-entry-title">对话梳理</Card.Title>
                      </Card.Header>
                      <Card.Content className="dashboard-entry-content">
                        <p className="entry-copy">
                          粘贴已有资料或口述零散经历，由 Agent 协助归纳并提炼简历亮点。
                        </p>
                      </Card.Content>
                      <Card.Footer className="dashboard-entry-footer">
                        <span className="entry-action">
                          进入对话
                          <ArrowRight className="entry-action-arrow" size={14} aria-hidden="true" />
                        </span>
                      </Card.Footer>
                    </div>
                  </Card>

                  <Card role="article" className="dashboard-entry-card">
                    <div
                      className="dashboard-entry-body"
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNavClick('experiences')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleNavClick('experiences')
                        }
                      }}
                    >
                      <Card.Header className="dashboard-entry-header">
                        <div className="dashboard-entry-top">
                          <span className="dashboard-entry-icon" aria-hidden="true">
                            <Briefcase size={18} />
                          </span>
                          <span className="entry-kicker">经历资产</span>
                        </div>
                        <Card.Title className="dashboard-entry-title">经历内容</Card.Title>
                      </Card.Header>
                      <Card.Content className="dashboard-entry-content">
                        <p className="entry-copy">
                          管理实习与项目经历分组，精细调整具体工作内容与简历亮点。
                        </p>
                      </Card.Content>
                      <Card.Footer className="dashboard-entry-footer">
                        <span className="entry-action">
                          进入经历内容
                          <ArrowRight className="entry-action-arrow" size={14} aria-hidden="true" />
                        </span>
                      </Card.Footer>
                    </div>
                  </Card>

                  <Card role="article" className="dashboard-entry-card">
                    <div
                      className="dashboard-entry-body"
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNavClick('plans')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleNavClick('plans')
                        }
                      }}
                    >
                      <Card.Header className="dashboard-entry-header">
                        <div className="dashboard-entry-top">
                          <span className="dashboard-entry-icon" aria-hidden="true">
                            <FileText size={18} />
                          </span>
                          <span className="entry-kicker">组合输出</span>
                        </div>
                        <Card.Title className="dashboard-entry-title">简历方案</Card.Title>
                      </Card.Header>
                      <Card.Content className="dashboard-entry-content">
                        <p className="entry-copy">
                          按目标岗位方向挑选简历亮点组合编排，随时预览并导出 Markdown 文稿。
                        </p>
                      </Card.Content>
                      <Card.Footer className="dashboard-entry-footer">
                        <span className="entry-action">
                          进入简历方案
                          <ArrowRight className="entry-action-arrow" size={14} aria-hidden="true" />
                        </span>
                      </Card.Footer>
                    </div>
                  </Card>
                </div>
              </section>
            </div>
          )}

          {view === 'plans' && (
            isGuest ? (
              /* 游客态只给简历方案入口与登录引导 */
              <GuestPlanGate onRequestAuth={onRequestAuth} />
            ) : activePlan ? (
              <PlanEditor
                session={session}
                plan={activePlan}
                saveStatus={saveStatus}
                onSaveStatusChange={setSaveStatus}
                onExit={handleExitPlan}
              />
            ) : (
              <PlanHubPanel session={session} onSelectPlan={handleSelectPlan} />
            )
          )}
        </motion.div>
      </AppShell>
      {!isGuest && (
        <ModelSettingsModal
          isOpen={isModelSettingsOpen}
          token={session.token}
          defaultModelName={systemModelDefaults.model}
          systemModelDefaults={systemModelDefaults}
          onClose={() => setIsModelSettingsOpen(false)}
          onSaved={handleModelSettingsSaved}
        />
      )}
      <ConfirmDiscardModal
        isOpen={pendingDiscardPrompt !== null}
        message={pendingDiscardPrompt?.message ?? ''}
        confirmLabel={pendingDiscardPrompt?.confirmLabel}
        onClose={() => setPendingDiscardPrompt(null)}
        onConfirm={() => {
          const action = pendingDiscardPrompt?.onProceed
          setPendingDiscardPrompt(null)
          action?.()
        }}
      />
    </ToastProvider>
  )
}

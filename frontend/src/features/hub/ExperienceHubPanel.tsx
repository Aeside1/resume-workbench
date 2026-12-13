import { useEffect, useState } from 'react'
import { Alert, Button, Chip, Spinner, Tabs } from '@heroui/react'
import { Archive, FilePlus2, MessageSquare, Plus } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { api, isReferenceBlocked, type ExperienceGroup } from '../../api'
import type { Session } from '../../session'
import { useToast } from '../../components/ui/Toast'
import { LIST_ITEM_EXIT_TRANSITION, LIST_ITEM_TRANSITION } from '../motion'
import { CreateExperienceDraft, CreateExperienceModal } from './CreateExperienceModal'
import { EditExperienceDraft, EditExperienceModal } from './EditExperienceModal'
import { ConfirmDeleteModal } from './ConfirmDeleteModal'
import { EmptyStateCard } from './EmptyStateCard'
import { ExperienceGroupCard } from './ExperienceGroupCard'
import { ReferenceBlockedModal } from '../ReferenceBlockedModal'

const isTestEnv = import.meta.env.MODE === 'test'

export type ExperienceHubPanelProps = {
  session: Session
  /** 游客态只读示例内容 */
  readOnly?: boolean
  onSelectExperience: (group: ExperienceGroup) => void
  /** 跳转回 2.0 对话主控制台快速梳理资料 */
  onGoToConversation?: () => void
}

export function ExperienceHubPanel({
  session,
  readOnly = false,
  onSelectExperience,
  onGoToConversation
}: ExperienceHubPanelProps) {
  const [groups, setGroups] = useState<ExperienceGroup[]>([])
  const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [groupToEdit, setGroupToEdit] = useState<ExperienceGroup | null>(null)
  const [groupToDelete, setGroupToDelete] = useState<ExperienceGroup | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  /** 删除被阻断（被简历方案引用）时的模态提示（04j） */
  const [blockedDelete, setBlockedDelete] = useState<{ title: string; message: string } | null>(null)
  const toast = useToast()

  useEffect(() => {
    let isCancelled = false
    setLoading(true)
    setError('')

    // 拉取全部经历分组（包含已归档），便于在两个 Tab 之间平滑切换
    api.experienceGroups(session.token, true)
      .then((result) => {
        if (isCancelled) return
        setGroups(result)
        setLoading(false)
      })
      .catch((e) => {
        if (!isCancelled) {
          setError((e as Error).message)
          setLoading(false)
        }
      })

    return () => {
      isCancelled = true
    }
  }, [session.token])

  const handleCreateGroup = async (draft: CreateExperienceDraft) => {
    try {
      const created = await api.createExperienceGroup(session.token, {
        name: draft.name,
        type: draft.type,
        organization: draft.organization || null,
        start_date: draft.start_date || null,
        end_date: draft.end_date || null,
        description: draft.description || null
      })

      setGroups((current) => [created, ...current])
      setIsCreateOpen(false)
      setActiveTab('active')
      onSelectExperience(created)
    } catch (e) {
      setError((e as Error).message)
      throw e
    }
  }

  const handleUpdateGroup = async (draft: EditExperienceDraft) => {
    if (!groupToEdit) return
    try {
      const updated = await api.updateExperienceGroup(session.token, groupToEdit.id, {
        name: draft.name,
        type: draft.type,
        organization: draft.organization || null,
        start_date: draft.start_date || null,
        end_date: draft.end_date || null,
        description: draft.description || null
      })

      setGroups((items) => items.map((g) => (g.id === updated.id ? updated : g)))
      toast.success(`经历分组“${updated.name}”已成功保存修改。`)
      setGroupToEdit(null)
    } catch (e) {
      setError((e as Error).message)
      throw e
    }
  }

  const handleArchiveGroup = async (group: ExperienceGroup) => {
    try {
      const updated = await api.archiveExperienceGroup(session.token, group.id)
      setGroups((items) => items.map((g) => (g.id === updated.id ? updated : g)))
      toast.success(`经历分组“${group.name}”已移至归档箱，可在“归档箱”中查看或恢复。`, {
        action: {
          label: '撤销',
          onClick: () => handleRestoreGroup(group)
        }
      })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const handleRestoreGroup = async (group: ExperienceGroup) => {
    try {
      const updated = await api.restoreExperienceGroup(session.token, group.id)
      setGroups((items) => items.map((g) => (g.id === updated.id ? updated : g)))
      toast.success(`经历分组“${group.name}”已恢复到在用经历列表。`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  /** 删除失败的统一反馈：阻断（被引用）与一般失败都弹窗 */
  const handleDeleteFailure = (failure: unknown) => {
    setBlockedDelete({
      title: isReferenceBlocked(failure) ? '无法彻底删除' : '删除失败',
      message: (failure as Error).message
    })
  }

  const handleRequestDelete = (group: ExperienceGroup) => {
    setGroupToDelete(group)
  }

  const handleConfirmDelete = async () => {
    if (!groupToDelete) return
    const target = groupToDelete
    try {
      await api.deleteExperienceGroup(session.token, target.id)
      setGroups((items) => items.filter((g) => g.id !== target.id))
      toast.success(`经历分组“${target.name}”已彻底删除。`)
      setGroupToDelete(null)
    } catch (e) {
      // 先关确认弹窗，避免阻断弹窗叠在它上面；用户可重新发起删除
      setGroupToDelete(null)
      handleDeleteFailure(e)
    }
  }

  const activeGroups = groups.filter((g) => !g.archived)
  const archivedGroups = groups.filter((g) => g.archived)
  const displayGroups = activeTab === 'active' ? activeGroups : archivedGroups

  return (
    <div className="experience-hub-panel">
      <div className="hub-top-bar">
        <div className="hub-title-section">
          <div className="hub-title-row">
            <h2 className="hub-heading">经历分组</h2>
            <Chip size="sm">
              <Chip.Label>{displayGroups.length} 个经历分组</Chip.Label>
            </Chip>
          </div>
          <p className="hub-subtitle">
            管理实习与项目经历分组，精细调整具体工作内容与简历亮点。
          </p>
        </div>

        <div className="hub-actions-bar">
          <Tabs
            className="hub-tabs"
            selectedKey={activeTab}
            onSelectionChange={(key) => setActiveTab(key as 'active' | 'archived')}
          >
            <Tabs.ListContainer>
              <Tabs.List aria-label="经历分组视图">
                <Tabs.Tab id="active">
                  在用经历
                  <Chip size="sm">{activeGroups.length}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
                <Tabs.Tab id="archived">
                  归档箱
                  <Chip size="sm">{archivedGroups.length}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>

          {!readOnly && (
            <Button
              variant="primary"
              onPress={() => setIsCreateOpen(true)}
            >
              <Plus size={16} aria-hidden="true" />
              新建经历分组
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert status="danger" role="alert">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{error}</Alert.Description>
          </Alert.Content>
        </Alert>
      )}
      {toast.ToastPortal}

      <div>
        {loading && displayGroups.length === 0 && (
          <div className="hub-loading-state" role="status">
            <Spinner size="sm" aria-hidden="true" />
            <span>正在载入经历分组…</span>
          </div>
        )}

        {!loading && displayGroups.length === 0 && (
          activeTab === 'active' ? (
            <EmptyStateCard
              title="开始整理一段经历"
              description={
                readOnly
                  ? '登录后可以创建经历分组，沉淀你的实习或项目经历。'
                  : '还没有在用经历分组。你可以前往「对话」粘贴已有资料由 Agent 快速梳理，或在此手动新建经历分组。'
              }
              actionLabel={readOnly ? undefined : '新建经历分组'}
              actionIcon={readOnly ? undefined : <Plus size={16} aria-hidden="true" />}
              onAction={readOnly ? undefined : () => setIsCreateOpen(true)}
              secondaryActionLabel={!readOnly && onGoToConversation ? '去对话快速梳理' : undefined}
              secondaryActionIcon={!readOnly && onGoToConversation ? <MessageSquare size={15} aria-hidden="true" /> : undefined}
              onSecondaryAction={!readOnly ? onGoToConversation : undefined}
              icon={<FilePlus2 size={32} aria-hidden="true" />}
            />
          ) : (
            <EmptyStateCard
              title="归档箱是空的"
              description="没有已归档的经历分组。在在用经历中归档的内容会存放在这里，可随时恢复或彻底删除。"
              actionLabel="查看在用经历"
              onAction={() => setActiveTab('active')}
              icon={<Archive size={32} aria-hidden="true" />}
            />
          )
        )}

        <div className="experience-card-grid" aria-label={activeTab === 'active' ? '在用经历分组列表' : '已归档经历分组列表'}>
          {isTestEnv ? (
            displayGroups.map((group) => (
              <div key={group.id} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <ExperienceGroupCard
                  group={group}
                  readOnly={readOnly}
                  onSelect={onSelectExperience}
                  onEdit={(target) => setGroupToEdit(target)}
                  onArchive={handleArchiveGroup}
                  onRestore={handleRestoreGroup}
                  onDelete={handleRequestDelete}
                />
              </div>
            ))
          ) : (
            <AnimatePresence mode="popLayout" initial={false}>
              {displayGroups.map((group) => (
                <motion.div
                  key={group.id}
                  layout
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92, transition: LIST_ITEM_EXIT_TRANSITION }}
                  transition={LIST_ITEM_TRANSITION}
                  style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
                >
                  <ExperienceGroupCard
                    group={group}
                    readOnly={readOnly}
                    onSelect={onSelectExperience}
                    onEdit={(target) => setGroupToEdit(target)}
                    onArchive={handleArchiveGroup}
                    onRestore={handleRestoreGroup}
                    onDelete={handleRequestDelete}
                  />
                </motion.div>
              ))}
            </AnimatePresence>
          )}
        </div>
      </div>

      <CreateExperienceModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreateGroup}
      />

      <EditExperienceModal
        isOpen={Boolean(groupToEdit)}
        group={groupToEdit}
        onClose={() => setGroupToEdit(null)}
        onSubmit={handleUpdateGroup}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(groupToDelete)}
        groupName={groupToDelete?.name ?? ''}
        onClose={() => setGroupToDelete(null)}
        onConfirm={handleConfirmDelete}
      />

      <ReferenceBlockedModal
        isOpen={blockedDelete !== null}
        title={blockedDelete?.title}
        message={blockedDelete?.message ?? ''}
        onClose={() => setBlockedDelete(null)}
      />
    </div>
  )
}

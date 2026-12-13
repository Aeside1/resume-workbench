import { Button, Card, Chip } from '@heroui/react'
import { Archive, Building2, Calendar, FolderKanban, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import type { ExperienceGroup } from '../../api'

export type ExperienceGroupCardProps = {
  group: ExperienceGroup
  /** 游客态只读：不渲染编辑 / 归档 / 删除 */
  readOnly?: boolean
  onSelect: (group: ExperienceGroup) => void
  onEdit?: (group: ExperienceGroup) => void
  onArchive?: (group: ExperienceGroup) => void
  onRestore?: (group: ExperienceGroup) => void
  onDelete?: (group: ExperienceGroup) => void
}

export function ExperienceGroupCard({
  group,
  readOnly = false,
  onSelect,
  onEdit,
  onArchive,
  onRestore,
  onDelete
}: ExperienceGroupCardProps) {
  const isArchived = group.archived
  const isProject = group.type === 'project'
  const GroupTypeIcon = isProject ? FolderKanban : Building2
  const dateText = group.start_date || group.end_date
    ? `${group.start_date || '至今'} — ${group.end_date || '至今'}`
    : '未设置起止时间'

  const handleBodyClick = () => {
    onSelect(group)
  }

  // 卡片主体与 Footer 操作区物理分离，操作按钮不会误触跳转
  const handleEdit = () => onEdit?.(group)
  const handleArchive = () => onArchive?.(group)
  const handleRestore = () => onRestore?.(group)
  const handleDelete = () => onDelete?.(group)

  return (
    <Card
      role="article"
      className={`experience-group-card ${isArchived ? 'experience-group-card--archived' : ''}`}
    >
      <div
        className="group-card-clickable-area"
        onClick={handleBodyClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleBodyClick()
          }
        }}
      >
        <Card.Header className="group-card-header">
          <div className="group-card-title-group">
            <div className="group-card-badges">
              <Chip
                size="md"
                className={`group-card-type-chip ${isProject ? 'chip-project' : 'chip-type-internship'}`}
              >
                <GroupTypeIcon size={14} className="group-card-type-icon" aria-hidden="true" />
                <Chip.Label>{isProject ? '项目经历' : '实习经历'}</Chip.Label>
              </Chip>
              {isArchived && (
                <Chip size="md" className="chip-archived">
                  <Chip.Label>已归档</Chip.Label>
                </Chip>
              )}
            </div>

            <h3 className="group-card-name" title={group.name}>
              {group.name}
            </h3>

            <div className="group-card-org-row">
              <GroupTypeIcon size={15} aria-hidden="true" className="group-card-org-icon" />
              <p className="group-card-org" title={group.organization || undefined}>
                {group.organization || '未填写归属'}
              </p>
            </div>
          </div>
        </Card.Header>

        <Card.Content className="group-card-content">
          <div className="group-card-date">
            <Calendar size={14} aria-hidden="true" />
            <span>{dateText}</span>
          </div>

          <p className="group-card-description" title={group.description || undefined}>
            {group.description || '还没有整体说明。'}
          </p>
        </Card.Content>
      </div>

      {!readOnly && (
        <Card.Footer className="group-card-footer">
          <div className="group-card-actions">
            {isArchived ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="恢复经历分组"
                  onPress={handleRestore}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  恢复经历分组
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  aria-label="彻底删除经历分组"
                  onPress={handleDelete}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  彻底删除
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="编辑经历分组"
                  onPress={handleEdit}
                >
                  <Pencil size={14} aria-hidden="true" />
                  编辑
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="归档经历分组"
                  onPress={handleArchive}
                >
                  <Archive size={14} aria-hidden="true" />
                  归档经历分组
                </Button>
              </>
            )}
          </div>
        </Card.Footer>
      )}
    </Card>
  )
}

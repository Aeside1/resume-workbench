import { FormEvent, ReactNode, useState } from 'react'
import { Button, Card, Switch } from '@heroui/react'
import { FileText, Plus } from 'lucide-react'
import { motion, Reorder, useDragControls } from 'framer-motion'
import type { ExperienceGroup, WorkContent } from '../../api'
import { DISCLOSURE_TRANSITION } from '../motion'
import { ExperienceOverviewSection } from './ExperienceOverviewSection'
import { WorkContentBlock, ContentDraft } from './WorkContentBlock'
import { WorkContentFormFields } from './WorkContentFormFields'
import type { SaveStatus } from '../useTransientSaveStatus'

/**
 * 键盘排序的位移：返回新顺序，越界返回 null。
 * 拖拽与方向键最终都交出「一份完整的新顺序」，所以排序只有一个入口（onReorderContents）。
 */
function moveContentByOffset(
  contents: WorkContent[],
  index: number,
  offset: -1 | 1
): WorkContent[] | null {
  const target = index + offset
  if (target < 0 || target >= contents.length) return null
  const next = [...contents]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  return next
}

export type FocusCanvasDocumentProps = {
  group: ExperienceGroup
  /** 游客态只读示例内容 */
  readOnly?: boolean
  contents: WorkContent[]
  showArchived?: boolean
  onToggleShowArchived?: (show: boolean) => void
  editingId: number | null
  isCreatingNew: boolean
  onStartEdit: (item: WorkContent) => void
  onCancelEdit: () => void
  onSaveContent: (draft: ContentDraft, editingId: number | null) => Promise<void> | void
  /** 就地编辑的保存态上抛（由卡片的保存队列发布，与顶栏 Chip 同口径，issue #8） */
  onSaveStatusChange?: (workContentId: number, status: SaveStatus) => void
  /** 唯一的排序入口：拖拽结束与方向键都交出「完整的新顺序」，不存在 index ↔ index 的中间层 */
  onReorderContents?: (newContents: WorkContent[]) => void
  onDeleteContent: (item: WorkContent) => void
  onArchiveContent?: (item: WorkContent) => void
  activeDrawerWorkContentId?: number | null
  onOpenDrawer?: (item: WorkContent) => void
  onOpenZenMode?: (item: WorkContent) => void
  onStartCreateNew: () => void
  onCancelCreateNew: () => void
  /**
   * 窄屏（内容区 < 1024）时把大纲插到「经历概况」与「具体工作内容」之间：
   * 大纲是导航，落到整页最底部就得多滚一趟才能用（用户反馈）。宽屏仍用右侧伴随栏。
   */
  navigationSlot?: ReactNode
  onUpdateGroup?: (payload: Partial<Pick<ExperienceGroup, 'name' | 'type' | 'organization' | 'start_date' | 'end_date' | 'description'>>) => Promise<void> | void
}

const emptyNewDraft: ContentDraft = {
  title: '',
  detailed_record: '',
  technical_materials: '',
  result_data: '',
  supplementary_notes: ''
}

export function FocusCanvasDocument({
  group,
  readOnly = false,
  contents,
  showArchived = false,
  onToggleShowArchived,
  editingId,
  isCreatingNew,
  onStartEdit,
  onCancelEdit,
  onSaveContent,
  onSaveStatusChange,
  onReorderContents,
  onDeleteContent,
  onArchiveContent,
  activeDrawerWorkContentId,
  onOpenDrawer,
  onOpenZenMode,
  onStartCreateNew,
  onCancelCreateNew,
  navigationSlot,
  onUpdateGroup
}: FocusCanvasDocumentProps) {
  const [newDraft, setNewDraft] = useState<ContentDraft>(emptyNewDraft)

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!newDraft.title.trim()) return
    onSaveContent(newDraft, null)
    setNewDraft(emptyNewDraft)
  }

  const handleCancelNew = () => {
    setNewDraft(emptyNewDraft)
    onCancelCreateNew()
  }

  const handleKeyboardReorder = (index: number, offset: -1 | 1) => {
    const next = moveContentByOffset(contents, index, offset)
    if (next) onReorderContents?.(next)
  }

  return (
    <div className="focus-canvas-document">
      <ExperienceOverviewSection group={group} onUpdate={readOnly ? undefined : onUpdateGroup} />

      {navigationSlot && <div className="focus-canvas-inline-nav">{navigationSlot}</div>}

      <section className="focus-work-contents-section" aria-label="具体工作内容列表">
        <div className="work-contents-header">
          <div className="work-contents-header-title">
            <FileText size={17} className="section-title-icon" aria-hidden="true" />
            <h3 className="section-title">具体工作内容</h3>
          </div>

          {!readOnly && onToggleShowArchived && (
            <div className="work-contents-header-controls">
              <Switch
                size="sm"
                isSelected={showArchived}
                onChange={onToggleShowArchived}
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  显示已归档
                </Switch.Content>
              </Switch>
            </div>
          )}
        </div>

        <div className="work-contents-list">
          <Reorder.Group
            axis="y"
            values={contents}
            onReorder={(newOrder) => onReorderContents?.(newOrder)}
            style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '20px' }}
          >
            {contents.map((item, index) => (
              <FocusWorkContentItem
                readOnly={readOnly}
                key={item.id}
                item={item}
                index={index}
                canMoveUp={index > 0}
                canMoveDown={index < contents.length - 1}
                editingId={editingId}
                onStartEdit={onStartEdit}
                onCancelEdit={onCancelEdit}
                onSaveContent={onSaveContent}
                onSaveStatusChange={onSaveStatusChange}
                onDeleteContent={onDeleteContent}
                onArchiveContent={onArchiveContent}
                activeDrawerWorkContentId={activeDrawerWorkContentId}
                onOpenDrawer={onOpenDrawer}
                onOpenZenMode={onOpenZenMode}
                onKeyboardReorder={handleKeyboardReorder}
              />
            ))}
          </Reorder.Group>

          {!readOnly && (isCreatingNew ? (
            <motion.div
              key="creating-new-card"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={DISCLOSURE_TRANSITION}
            >
              <Card className="work-content-card creating-new-card" aria-label="新建具体工作内容">
                <form className="work-content-edit-form" onSubmit={handleCreateSubmit}>
                  <div className="edit-form-header">
                    <span className="edit-form-kicker">
                      <Plus size={14} aria-hidden="true" />
                      新建具体工作内容
                    </span>
                  </div>

                  <WorkContentFormFields
                    prefixId="new-wc"
                    draft={newDraft}
                    onChange={setNewDraft}
                  />

                  <div className="edit-form-actions">
                    <Button
                      type="submit"
                      variant="primary"
                    >
                      添加工作内容
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onPress={handleCancelNew}
                    >
                      取消
                    </Button>
                  </div>
                </form>
              </Card>
            </motion.div>
          ) : (
            <Button
              variant="ghost"
              className="add-content-dashed-btn"
              onPress={onStartCreateNew}
            >
              <Plus size={18} aria-hidden="true" />
              <span>添加具体工作内容</span>
            </Button>
          ))}
        </div>
      </section>
    </div>
  )
}

function FocusWorkContentItem({
  item,
  index,
  canMoveUp,
  canMoveDown,
  readOnly,
  editingId,
  onStartEdit,
  onCancelEdit,
  onSaveContent,
  onSaveStatusChange,
  onDeleteContent,
  onArchiveContent,
  activeDrawerWorkContentId,
  onOpenDrawer,
  onOpenZenMode,
  onKeyboardReorder
}: {
  item: WorkContent
  index: number
  canMoveUp: boolean
  canMoveDown: boolean
  readOnly: boolean
  editingId: number | null
  onStartEdit: (item: WorkContent) => void
  onCancelEdit: () => void
  onSaveContent: (draft: ContentDraft, editingId: number | null) => Promise<void> | void
  onSaveStatusChange?: (workContentId: number, status: SaveStatus) => void
  onDeleteContent: (item: WorkContent) => void
  onArchiveContent?: (item: WorkContent) => void
  activeDrawerWorkContentId?: number | null
  onOpenDrawer?: (item: WorkContent) => void
  onOpenZenMode?: (item: WorkContent) => void
  onKeyboardReorder: (index: number, offset: -1 | 1) => void
}) {
  const dragControls = useDragControls()
  const isEditing = editingId === item.id
  const isActive = activeDrawerWorkContentId === item.id

  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={dragControls}
      style={{ listStyle: 'none', position: 'relative' }}
      whileDrag={{ scale: 1.01, zIndex: 10, boxShadow: 'var(--overlay-shadow)' }}
    >
      <WorkContentBlock
        item={item}
        index={index}
        readOnly={readOnly}
        isEditing={isEditing}
        isActive={isActive}
        onStartEdit={() => onStartEdit(item)}
        onCancelEdit={onCancelEdit}
        onSave={(draft) => onSaveContent(draft, item.id)}
        onSaveStatusChange={
          onSaveStatusChange ? (status) => onSaveStatusChange(item.id, status) : undefined
        }
        onDelete={() => onDeleteContent(item)}
        onArchive={onArchiveContent ? () => onArchiveContent(item) : undefined}
        onOpenDrawer={() => onOpenDrawer?.(item)}
        onOpenZenMode={() => onOpenZenMode?.(item)}
        onDragHandlePointerDown={(e) => {
          if (!isEditing && !readOnly) {
            dragControls.start(e)
          }
        }}
        onKeyboardReorder={(direction) => onKeyboardReorder(index, direction)}
        canMoveUp={canMoveUp}
        canMoveDown={canMoveDown}
      />
    </Reorder.Item>
  )
}

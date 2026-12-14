import { useEffect, useRef, useState } from 'react'
import { Button, Card, Chip, Switch } from '@heroui/react'
import { ArrowDown, ArrowUp, Building2, FolderKanban, GripVertical, Plus, Sparkles, Trash2 } from 'lucide-react'
import { Reorder, useDragControls } from 'framer-motion'
import type { PlanBlock, PlanItem } from '../../api'
import { MarkdownView } from '../../components/ui/MarkdownEditor'

export type PlanBlockCardProps = {
  block: PlanBlock
  index: number
  total: number
  onAddHighlight: (block: PlanBlock) => void
  onRemoveBlock: (block: PlanBlock) => void
  onMoveBlock: (block: PlanBlock, direction: -1 | 1) => void
  onToggleTitles: (block: PlanBlock, value: boolean) => void
  onRemoveItem: (block: PlanBlock, item: PlanItem) => void
  onMoveItem: (block: PlanBlock, index: number, direction: -1 | 1) => void
  onCommitItemsOrder: (block: PlanBlock, nextItems: PlanItem[]) => void
}

const STATUS_LABEL: Record<PlanItem['status'], string> = {
  ok: '',
  missing_highlight: '待选简历亮点',
  missing_source: '引用已失效'
}

/** 条目名 = 具体工作内容标题 · 简历亮点名称（04g 口径） */
function itemName(item: PlanItem): string {
  return [item.work_content_title, item.highlight_label].filter(Boolean).join(' · ')
}

/**
 * 简历大纲里的一段经历（经历块）：抬头 + 块内简历条目 + 挑亮点入口。
 *
 * 排序有两级：同板块块之间的上移/下移在这里；块内条目统一复用 framer-motion Reorder
 * （与经历画布工作项排序同源，松手才提交完整序列），并保留右侧上移/下移按钮供键盘与窄屏操作。
 */
export function PlanBlockCard({
  block,
  index,
  total,
  onAddHighlight,
  onRemoveBlock,
  onMoveBlock,
  onToggleTitles,
  onRemoveItem,
  onMoveItem,
  onCommitItemsOrder
}: PlanBlockCardProps) {
  const [localItems, setLocalItems] = useState<PlanItem[]>(block.items)
  const latestItemsRef = useRef<PlanItem[]>(block.items)
  latestItemsRef.current = localItems

  useEffect(() => {
    latestItemsRef.current = block.items
    setLocalItems(block.items)
  }, [block.items])

  const handleReorderLocalItems = (nextItems: PlanItem[]) => {
    latestItemsRef.current = nextItems
    setLocalItems(nextItems)
  }

  const period = [block.start_date?.slice(0, 7), block.end_date?.slice(0, 7)].filter(Boolean).join(' – ')
  const subtitle = [block.organization, period].filter(Boolean).join(' · ')
  const BlockIcon = block.type === 'internship' ? Building2 : FolderKanban

  return (
    <Card role="article" className="plan-block-card" aria-label={`经历块 ${block.name}`}>
      <Card.Header className="plan-block-header">
        <div className="plan-block-heading">
          <div className="plan-block-title-row">
            <BlockIcon size={15} className="plan-block-type-icon" aria-hidden="true" />
            <h4 className="plan-block-name">{block.name}</h4>
          </div>
          {subtitle && <p className="plan-block-subtitle">{subtitle}</p>}
        </div>

        <div className="plan-block-actions">
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={`上移经历块 ${block.name}`}
            isDisabled={index === 0}
            onPress={() => onMoveBlock(block, -1)}
          >
            <ArrowUp size={14} aria-hidden="true" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={`下移经历块 ${block.name}`}
            isDisabled={index === total - 1}
            onPress={() => onMoveBlock(block, 1)}
          >
            <ArrowDown size={14} aria-hidden="true" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={`移除经历块 ${block.name}`}
            onPress={() => onRemoveBlock(block)}
          >
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        </div>
      </Card.Header>

      <Card.Content className="plan-block-content">
        <div className="plan-block-toggle">
          <Switch
            isSelected={block.show_work_content_titles}
            onChange={(isSelected) => onToggleTitles(block, isSelected)}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              文稿中打印工作内容标题
            </Switch.Content>
          </Switch>
        </div>

        {localItems.length > 0 ? (
          <Reorder.Group
            axis="y"
            values={localItems}
            onReorder={handleReorderLocalItems}
            className="plan-item-list"
            aria-label={`${block.name} 的简历条目`}
          >
            {localItems.map((item, itemIndex) => (
              <PlanReorderItemRow
                key={item.id}
                block={block}
                item={item}
                itemIndex={itemIndex}
                totalItems={localItems.length}
                onMoveItem={onMoveItem}
                onRemoveItem={onRemoveItem}
                onDragFinish={() => onCommitItemsOrder(block, latestItemsRef.current)}
              />
            ))}
          </Reorder.Group>
        ) : (
          <ul className="plan-item-list" aria-label={`${block.name} 的简历条目`}>
            <li className="plan-item-empty">还没有简历亮点：点下面的「添加亮点」从这段经历里挑。</li>
          </ul>
        )}

        <Button
          size="sm"
          variant="secondary"
          aria-label={`添加亮点到 ${block.name}`}
          onPress={() => onAddHighlight(block)}
        >
          <Plus size={14} aria-hidden="true" />
          添加亮点
        </Button>
      </Card.Content>
    </Card>
  )
}

function PlanReorderItemRow({
  block,
  item,
  itemIndex,
  totalItems,
  onMoveItem,
  onRemoveItem,
  onDragFinish
}: {
  block: PlanBlock
  item: PlanItem
  itemIndex: number
  totalItems: number
  onMoveItem: (block: PlanBlock, index: number, direction: -1 | 1) => void
  onRemoveItem: (block: PlanBlock, item: PlanItem) => void
  onDragFinish: () => void
}) {
  const dragControls = useDragControls()

  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onDragFinish}
      className="plan-item-row"
      whileDrag={{ scale: 1.01, zIndex: 10, boxShadow: 'var(--overlay-shadow)' }}
    >
      <span
        className="plan-item-drag"
        style={{ touchAction: 'none' }}
        aria-label={`拖拽排序条目 ${itemName(item) || item.id}`}
        role="button"
        tabIndex={0}
        onPointerDown={(event) => dragControls.start(event)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' && itemIndex > 0) {
            event.preventDefault()
            onMoveItem(block, itemIndex, -1)
          } else if (event.key === 'ArrowDown' && itemIndex < totalItems - 1) {
            event.preventDefault()
            onMoveItem(block, itemIndex, 1)
          }
        }}
      >
        <GripVertical size={14} aria-hidden="true" />
      </span>

      <div className="plan-item-main">
        {item.status === 'ok' ? (
          <div className="plan-item-label-row">
            <Sparkles size={13} className="plan-item-label-icon" aria-hidden="true" />
            <span className="plan-item-label">{itemName(item)}</span>
          </div>
        ) : (
          <Chip size="sm" color="warning" variant="soft">
            <Chip.Label>{STATUS_LABEL[item.status]}</Chip.Label>
          </Chip>
        )}
        {item.status === 'ok' && (
          <div className="plan-item-content">
            <MarkdownView content={item.highlight_content ?? ''} placeholder="这条亮点还没有正文。" />
          </div>
        )}
      </div>

      <div className="plan-item-actions">
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={`上移条目 ${itemName(item) || item.id}`}
          isDisabled={itemIndex === 0}
          onPress={() => onMoveItem(block, itemIndex, -1)}
        >
          <ArrowUp size={13} aria-hidden="true" />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={`下移条目 ${itemName(item) || item.id}`}
          isDisabled={itemIndex === totalItems - 1}
          onPress={() => onMoveItem(block, itemIndex, 1)}
        >
          <ArrowDown size={13} aria-hidden="true" />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={`移除条目 ${itemName(item) || item.id}`}
          onPress={() => onRemoveItem(block, item)}
        >
          <Trash2 size={13} aria-hidden="true" />
        </Button>
      </div>
    </Reorder.Item>
  )
}

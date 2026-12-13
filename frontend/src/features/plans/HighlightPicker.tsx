import { useEffect, useMemo, useState } from 'react'
import { Button, Chip, Modal, SearchField, Tooltip } from '@heroui/react'
import { Building2, Check, FileText, FolderKanban, Plus, Sparkles } from 'lucide-react'
import type { PlanBlock, PlanCandidates, PlanItem } from '../../api'

export type HighlightPickerProps = {
  isOpen: boolean
  block: PlanBlock | null
  candidates: PlanCandidates | null
  items: PlanItem[]
  onClose: () => void
  /** 勾选 = 加入简历；再点一次 = 从简历里移除 */
  onToggle: (workContentId: number, highlightId: number, existingItemId: number | null) => Promise<void> | void
}

/** 提取紧凑的纯文本摘要用于挑选时快速浏览简历亮点内容 */
function summarizeHighlightContent(raw: string): string {
  return raw
    .replace(/[*_`~=]+/g, '')
    .replace(/^#+\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 挑简历亮点（经历块内「+ 添加亮点」）。
 *
 * 交互按设计评审定稿：**一层平铺 + 搜索**，不做「分组 → 工作内容 → 亮点」的三级下钻；
 * 每条亮点直接展示名称与紧凑正文摘要，方便对照内容挑选。
 */
export function HighlightPicker({ isOpen, block, candidates, items, onClose, onToggle }: HighlightPickerProps) {
  const [keyword, setKeyword] = useState('')

  useEffect(() => {
    if (isOpen) setKeyword('')
  }, [isOpen])

  const group = useMemo(
    () => candidates?.experience_groups.find((entry) => entry.id === block?.experience_group_id) ?? null,
    [candidates, block?.experience_group_id]
  )

  const visibleContents = useMemo(() => {
    const contents = group?.work_contents ?? []
    const needle = keyword.trim().toLowerCase()
    if (!needle) return contents
    return contents.filter(
      (content) =>
        content.title.toLowerCase().includes(needle) ||
        content.highlights.some(
          (highlight) =>
            highlight.label.toLowerCase().includes(needle) || highlight.content.toLowerCase().includes(needle)
        )
    )
  }, [group, keyword])

  const itemIdOf = (highlightId: number) =>
    items.find((item) => item.resume_description_id === highlightId)?.id ?? null

  if (!isOpen || !block) return null

  const GroupIcon = block.type === 'internship' ? Building2 : FolderKanban

  return (
    <Modal.Root isOpen={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Modal.Backdrop>
        <Modal.Container size="lg" scroll="inside">
          <Modal.Dialog aria-label="添加简历亮点">
            <Modal.Header>
              <Modal.Heading>添加简历亮点</Modal.Heading>
              <Modal.CloseTrigger aria-label="关闭弹窗" />
            </Modal.Header>

            <Modal.Body className="modal-scroll-body">
              <SearchField
                fullWidth
                aria-label="搜索简历亮点"
                value={keyword}
                onChange={setKeyword}
              >
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input placeholder="搜索具体工作内容或简历亮点" />
                  <SearchField.ClearButton aria-label="清空搜索" />
                </SearchField.Group>
              </SearchField>

              <p className="plan-picker-context">
                <GroupIcon size={13} aria-hidden="true" />
                <span>{block.name}</span>
              </p>

              <ul className="plan-picker-list">
                {visibleContents.map((content) => (
                  <li key={content.id} className="plan-picker-row plan-picker-row--stacked">
                    <div className="plan-picker-row-main">
                      <div className="plan-picker-row-title">
                        <FileText size={14} className="plan-picker-type-icon" aria-hidden="true" />
                        <span>{content.title}</span>
                        {content.already_added && (
                          <Chip size="sm" variant="soft" color="accent">
                            <Chip.Label>已在简历里</Chip.Label>
                          </Chip>
                        )}
                      </div>
                      {content.highlights.length === 0 && (
                        <p className="plan-picker-row-subtitle">
                          这条具体工作内容还没有简历亮点，先去经历资产里提炼一条。
                        </p>
                      )}
                    </div>

                    {content.highlights.length > 0 && (
                      <div className="plan-highlight-options">
                        {content.highlights.map((highlight) => {
                          const existingItemId = itemIdOf(highlight.id)
                          const isSelected = existingItemId !== null
                          const summary = summarizeHighlightContent(highlight.content)
                          return (
                            <Tooltip key={highlight.id} delay={450}>
                              <Button
                                size="sm"
                                variant={isSelected ? 'secondary' : 'outline'}
                                className={`plan-highlight-option-btn ${isSelected ? 'is-selected' : ''}`}
                                aria-pressed={isSelected}
                                aria-label={`${isSelected ? '移出简历' : '加入简历'}：${highlight.label}`}
                                onPress={() => void onToggle(content.id, highlight.id, existingItemId)}
                              >
                                <span className="plan-highlight-option-top">
                                  <span className="plan-highlight-option-title">
                                    <Sparkles size={13} className="plan-highlight-sparkle" aria-hidden="true" />
                                    <span>{highlight.label}</span>
                                  </span>
                                  <span className="plan-highlight-option-status">
                                    {isSelected ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                                  </span>
                                </span>
                                {summary && (
                                  <span className="plan-highlight-option-preview">
                                    {summary}
                                  </span>
                                )}
                              </Button>
                              <Tooltip.Content className="plan-highlight-tooltip">
                                {summary || '这条亮点还没有正文'}
                              </Tooltip.Content>
                            </Tooltip>
                          )
                        })}
                      </div>
                    )}
                  </li>
                ))}
                {visibleContents.length === 0 && <li className="plan-picker-empty">没有匹配的简历亮点。</li>}
              </ul>
            </Modal.Body>

            <Modal.Footer>
              <Button size="sm" variant="ghost" onPress={onClose}>
                完成
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  )
}

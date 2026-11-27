import { useMemo, useState } from 'react'
import { Button } from '@heroui/react'
import MarkdownIt from 'markdown-it'
import type { ConfirmationCardPayload } from '../../api'

const md = new MarkdownIt({ html: false, breaks: true, linkify: true })

export function SafeMarkdown({ source, className = '' }: { source: string; className?: string }) {
  const html = useMemo(() => md.render(source), [source])
  return <div className={`cc-md ${className}`} dangerouslySetInnerHTML={{ __html: html }} />
}

const FIELD_LABELS: Record<string, string> = {
  name: '经历名称',
  type: '经历类型',
  organization: '组织',
  start_date: '开始时间',
  end_date: '结束时间',
  description: '背景描述',
  title: '工作标题',
  detailed_record: '详细工作内容',
  technical_materials: '技术材料',
  result_data: '成果与数据',
  supplementary_notes: '补充说明',
  label: '亮点标签',
  content: '亮点正文'
}

function formatDateRange(start: unknown, end: unknown): string | null {
  const s = typeof start === 'string' && start.trim() ? start.trim() : null
  const e = typeof end === 'string' && end.trim() ? end.trim() : null
  if (!s && !e) return null
  return `${s ?? '未知'} – ${e ?? '至今'}`
}

function formatFieldValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '（空）'
  if (key === 'type') return value === 'internship' ? '实习' : '项目'
  return String(value)
}

function LongWorkText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  const isLong = text.length > 360 || text.split('\n').length > 8
  const displaySource = isLong && !expanded ? `${text.slice(0, 320)}…` : text

  return (
    <div className="cc-work-text">
      <SafeMarkdown source={displaySource} />
      {isLong && (
        <Button
          size="sm"
          variant="ghost"
          className="cc-expand-btn"
          onPress={() => setExpanded((prev) => !prev)}
        >
          {expanded ? '收起正文' : '展开完整正文'}
        </Button>
      )}
    </div>
  )
}

export function ConfirmCardBody({ card }: { card: ConfirmationCardPayload }) {
  const { operation, target_level, proposed_payload, before_snapshot, reference_plan_names } = card

  if (operation === 'create' && target_level === 'experience_group') {
    const typeLabel = proposed_payload.type === 'internship' ? '实习' : '项目'
    const org = typeof proposed_payload.organization === 'string' ? proposed_payload.organization : null
    const dateRange = formatDateRange(proposed_payload.start_date, proposed_payload.end_date)
    const description =
      typeof proposed_payload.description === 'string' ? proposed_payload.description : null

    return (
      <div className="cc-group-proposal">
        <div>
          <span>经历类型</span>
          <strong>{typeLabel}</strong>
        </div>
        {org && (
          <div>
            <span>组织</span>
            <strong>{org}</strong>
          </div>
        )}
        {dateRange && (
          <div>
            <span>时间</span>
            <strong>{dateRange}</strong>
          </div>
        )}
        {description && <p>{description}</p>}
      </div>
    )
  }

  if (operation === 'create' && target_level === 'work_content') {
    const title = typeof proposed_payload.title === 'string' ? proposed_payload.title : ''
    const sections = [
      proposed_payload.detailed_record,
      proposed_payload.technical_materials && `**技术材料**：${proposed_payload.technical_materials}`,
      proposed_payload.result_data && `**结果数据**：${proposed_payload.result_data}`,
      proposed_payload.supplementary_notes && `**补充说明**：${proposed_payload.supplementary_notes}`
    ]
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .join('\n\n')

    return (
      <div className="cc-work-proposal">
        {title && <h4 className="cc-work-title">{title}</h4>}
        {sections ? (
          <LongWorkText text={sections} />
        ) : (
          <p className="cc-empty-copy">暂无补充正文</p>
        )}
      </div>
    )
  }

  if (operation === 'create' && target_level === 'resume_highlight') {
    const content = typeof proposed_payload.content === 'string' ? proposed_payload.content : ''
    return <p className="cc-highlight">{content}</p>
  }

  if (operation === 'archive' || operation === 'delete') {
    const snapshot = before_snapshot ?? {}
    const levelLabel =
      target_level === 'experience_group'
        ? '经历分组'
        : target_level === 'work_content'
          ? '具体工作内容'
          : '简历亮点'
    const titleText =
      target_level === 'experience_group'
        ? String(snapshot.name ?? card.path_names.at(-1) ?? '')
        : target_level === 'work_content'
          ? String(snapshot.title ?? card.path_names.at(-1) ?? '')
          : String(snapshot.label ?? card.path_names.at(-1) ?? '')
    const bodyText =
      target_level === 'experience_group'
        ? typeof snapshot.description === 'string'
          ? snapshot.description
          : ''
        : target_level === 'work_content'
          ? typeof snapshot.detailed_record === 'string'
            ? snapshot.detailed_record
            : ''
          : typeof snapshot.content === 'string'
            ? snapshot.content
            : ''

    return (
      <div className="cc-archive">
        {target_level === 'resume_highlight' && bodyText ? (
          <p className="cc-highlight">{bodyText}</p>
        ) : (
          <div className="cc-archive-object">
            <span className="cc-tree-kind">{levelLabel}</span>
            <span className="cc-tree-title">{titleText}</span>
            {bodyText && <p className="cc-tree-body">{bodyText}</p>}
          </div>
        )}

        <ul className="cc-impact">
          {operation === 'archive' ? (
            <>
              <li>归档后不再出现在简历方案的「添加」候选中。</li>
              {reference_plan_names.length > 0 ? (
                <li>
                  目前被 {reference_plan_names.length} 份简历方案引用：
                  <strong>{reference_plan_names.join('、')}</strong>
                  。归档不影响已有方案；如要移除引用，可在简历方案页面操作。
                </li>
              ) : (
                <li>归档后可随时在归档箱中恢复。</li>
              )}
            </>
          ) : reference_plan_names.length > 0 ? (
            <li>
              目前正被 {reference_plan_names.length} 份简历方案引用：
              <strong>{reference_plan_names.join('、')}</strong>
              ；需先从对应方案中移除后才能删除。
            </li>
          ) : (
            <li>彻底删除后不可恢复，请确认后再执行。</li>
          )}
        </ul>
      </div>
    )
  }

  // 修改（update）保底纯只读新旧对照（T5 将替换为左右对照 Diff 视图）
  const snapshot = before_snapshot ?? {}
  const changedKeys = Object.keys(proposed_payload)
  return (
    <div className="cc-update-fallback">
      {changedKeys.map((key) => (
        <div key={key} className="cc-update-field">
          <span className="cc-update-field-label">{FIELD_LABELS[key] ?? key}</span>
          <div className="cc-pair">
            <div className="cc-pair-col">
              <span className="cc-pair-label">原文</span>
              <div className="cc-pair-box cc-pair-box--old">
                {formatFieldValue(key, snapshot[key])}
              </div>
            </div>
            <div className="cc-pair-col">
              <span className="cc-pair-label">修改后</span>
              <div className="cc-pair-box cc-pair-box--new">
                {formatFieldValue(key, proposed_payload[key])}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

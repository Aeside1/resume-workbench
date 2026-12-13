import { useMemo, useState } from 'react'
import { Button } from '@heroui/react'
import { motion } from 'framer-motion'
import { Building2, Calendar, ChevronDown, FileText, FolderKanban, Sparkles } from 'lucide-react'
import MarkdownIt from 'markdown-it'
import type { ConfirmationCardPayload } from '../../api'
import { DISCLOSURE_TRANSITION } from '../motion'
import { WORK_CONTENT_FIELD_LABELS } from './conversationState'
import { EditDiffBody } from './EditDiffBody'

const md = new MarkdownIt({ html: false, breaks: true, linkify: true })

// 为 GFM 表格统一包一层横向滚动圆角容器，防止宽表撑破对话区或卡片布局
md.renderer.rules.table_open = () => '<div class="cc-md-table-wrap"><table>'
md.renderer.rules.table_close = () => '</table></div>'

export function SafeMarkdown({ source, className = '' }: { source: string; className?: string }) {
  const html = useMemo(() => md.render(source), [source])
  return (
    <div
      className={`prose prose-sm max-w-none cc-md ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

function formatDateRange(start: unknown, end: unknown): string | null {
  const s = typeof start === 'string' && start.trim() ? start.trim() : null
  const e = typeof end === 'string' && end.trim() ? end.trim() : null
  if (!s && !e) return null
  return `${s ?? '未知'} – ${e ?? '至今'}`
}

const LONG_WORK_COLLAPSED_HEIGHT = 156

function LongWorkText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  const isLong = text.length > 360 || text.split('\n').length > 8

  if (!isLong) {
    return (
      <div className="cc-work-text">
        <SafeMarkdown source={text} />
      </div>
    )
  }

  return (
    <div className="cc-work-text">
      <motion.div
        className="cc-work-collapse"
        initial={false}
        animate={{ height: expanded ? 'auto' : LONG_WORK_COLLAPSED_HEIGHT }}
        transition={DISCLOSURE_TRANSITION}
      >
        <SafeMarkdown source={text} />
        <motion.div
          className="cc-work-fade"
          aria-hidden="true"
          initial={false}
          animate={{ opacity: expanded ? 0 : 1 }}
          transition={DISCLOSURE_TRANSITION}
        />
      </motion.div>
      <Button
        size="sm"
        variant="outline"
        className="cc-expand-btn"
        aria-expanded={expanded}
        onPress={() => setExpanded((prev) => !prev)}
      >
        <span>{expanded ? '收起正文' : '展开完整正文'}</span>
        <motion.span
          className="cc-expand-chevron"
          aria-hidden="true"
          initial={false}
          animate={{ rotate: expanded ? 180 : 0 }}
          transition={DISCLOSURE_TRANSITION}
        >
          <ChevronDown size={14} />
        </motion.span>
      </Button>
    </div>
  )
}

export function ConfirmCardBody({ card }: { card: ConfirmationCardPayload }) {
  const { operation, target_level, proposed_payload, before_snapshot, reference_plan_names } = card

  if (operation === 'create' && target_level === 'experience_group') {
    const isInternship = proposed_payload.type === 'internship'
    const typeLabel = isInternship ? '实习' : '项目'
    const TypeIcon = isInternship ? Building2 : FolderKanban
    const org = typeof proposed_payload.organization === 'string' ? proposed_payload.organization : null
    const dateRange = formatDateRange(proposed_payload.start_date, proposed_payload.end_date)
    const description =
      typeof proposed_payload.description === 'string' ? proposed_payload.description : null

    return (
      <div className="cc-group-proposal">
        <div className="cc-group-meta-strip">
          <span className="cc-group-meta-item">
            <TypeIcon size={13} aria-hidden="true" />
            <span className="cc-group-meta-label">经历类型</span>
            <strong>{typeLabel}</strong>
          </span>
          {org && (
            <span className="cc-group-meta-item">
              <Building2 size={13} aria-hidden="true" />
              <span className="cc-group-meta-label">组织</span>
              <strong>{org}</strong>
            </span>
          )}
          {dateRange && (
            <span className="cc-group-meta-item">
              <Calendar size={13} aria-hidden="true" />
              <span className="cc-group-meta-label">时间</span>
              <strong>{dateRange}</strong>
            </span>
          )}
        </div>
        {description && <SafeMarkdown source={description} className="cc-group-summary" />}
      </div>
    )
  }

  if (operation === 'create' && target_level === 'work_content') {
    const title = typeof proposed_payload.title === 'string' ? proposed_payload.title : ''
    const sections = [
      proposed_payload.detailed_record,
      proposed_payload.technical_materials &&
        `**${WORK_CONTENT_FIELD_LABELS.technical_materials}**：${proposed_payload.technical_materials}`,
      proposed_payload.result_data &&
        `**${WORK_CONTENT_FIELD_LABELS.result_data}**：${proposed_payload.result_data}`,
      proposed_payload.supplementary_notes &&
        `**${WORK_CONTENT_FIELD_LABELS.supplementary_notes}**：${proposed_payload.supplementary_notes}`
    ]
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .join('\n\n')

    return (
      <div className="cc-work-proposal">
        {title && (
          <div className="cc-work-header">
            <FileText size={15} aria-hidden="true" className="cc-work-header-icon" />
            <h4 className="cc-work-title">{title}</h4>
          </div>
        )}
        <div className="cc-work-sheet">
          {sections ? (
            <LongWorkText text={sections} />
          ) : (
            <p className="cc-empty-copy">暂无补充正文</p>
          )}
        </div>
      </div>
    )
  }

  if (operation === 'create' && target_level === 'resume_highlight') {
    const label =
      typeof proposed_payload.label === 'string' && proposed_payload.label.trim()
        ? proposed_payload.label.trim()
        : null
    const content = typeof proposed_payload.content === 'string' ? proposed_payload.content : ''
    return (
      <div className="cc-highlight-proposal">
        {label && (
          <div className="cc-highlight-header">
            <Sparkles size={15} aria-hidden="true" className="cc-highlight-header-icon" />
            <h4 className="cc-highlight-title">{label}</h4>
          </div>
        )}
        <div className="cc-highlight-sheet">
          <span className="cc-highlight-bullet" aria-hidden="true" />
          <SafeMarkdown source={content} className="cc-highlight" />
        </div>
      </div>
    )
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
          <SafeMarkdown source={bodyText} className="cc-highlight" />
        ) : (
          <div className="cc-archive-object">
            <span className="cc-tree-kind">{levelLabel}</span>
            <span className="cc-tree-title">{titleText}</span>
            {bodyText && <SafeMarkdown source={bodyText} className="cc-tree-body" />}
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

  return <EditDiffBody card={card} />
}

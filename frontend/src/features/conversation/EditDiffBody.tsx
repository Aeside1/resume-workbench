import { useEffect, useMemo, useState } from 'react'
import { Button } from '@heroui/react'
import { ChevronsUpDown, RotateCcw } from 'lucide-react'
import MarkdownIt from 'markdown-it'
import type { ConfirmationCardPayload } from '../../api'
import { buildWindows, diffBlocks, diffChars, splitBlocks, type BlockOp, type Segment } from './diff'

const CONTEXT_BLOCKS = 1
const COMPACT_DIFF_QUERY = '(max-width: 640px)'

// 安全渲染：关闭原始 HTML，使用私有哨兵标记包裹逐行增删后再替换成受控 <del>/<ins>
const safeMd = new MarkdownIt({ html: false, breaks: true, linkify: true })
const DEL_START = '\uE000DELS\uE001'
const DEL_END = '\uE000DELE\uE001'
const INS_START = '\uE000INSS\uE001'
const INS_END = '\uE000INSE\uE001'

function stripSentinels(text: string): string {
  return text.replace(/[\uE000\uE001]/g, '')
}

function wrapLines(text: string, start: string, end: string): string {
  return stripSentinels(text)
    .split('\n')
    .map((line) => (line.length > 0 ? `${start}${line}${end}` : ''))
    .join('\n')
}

function buildMarkedMarkdown(segments: Segment[], mode: 'old' | 'new'): string {
  return segments
    .map((seg) => {
      if (seg.type === 'eq') return stripSentinels(seg.text)
      if (seg.type === 'del') return mode === 'new' ? '' : wrapLines(seg.text, DEL_START, DEL_END)
      return mode === 'old' ? '' : wrapLines(seg.text, INS_START, INS_END)
    })
    .join('')
}

function renderSafeDiffHtml(markedSource: string): string {
  const rendered = safeMd.render(markedSource)
  return rendered
    .replaceAll(DEL_START, '<del>')
    .replaceAll(DEL_END, '</del>')
    .replaceAll(INS_START, '<ins>')
    .replaceAll(INS_END, '</ins>')
}

export function DiffMarkdown({
  source,
  markedSegments,
  mode,
  className = ''
}: {
  source?: string
  markedSegments?: Segment[]
  mode?: 'old' | 'new'
  className?: string
}) {
  const html = useMemo(() => {
    if (markedSegments && mode) {
      return renderSafeDiffHtml(buildMarkedMarkdown(markedSegments, mode))
    }
    return safeMd.render(stripSentinels(source ?? ''))
  }, [markedSegments, mode, source])

  return <div className={`cc-md ${className}`} dangerouslySetInnerHTML={{ __html: html }} />
}

function InlineCharText({ segments, mode }: { segments: Segment[]; mode: 'old' | 'new' }) {
  return (
    <span className="cc-char-inline">
      {segments.map((seg, idx) => {
        if (seg.type === 'eq') return <span key={idx}>{seg.text}</span>
        if (seg.type === 'del') {
          return mode === 'old' ? <del key={idx}>{seg.text}</del> : null
        }
        return mode === 'new' ? <ins key={idx}>{seg.text}</ins> : null
      })}
    </span>
  )
}

function useCompactDiff(): boolean {
  const read = () => (typeof window === 'undefined' ? false : window.matchMedia(COMPACT_DIFF_QUERY).matches)
  const [matches, setMatches] = useState(read)

  useEffect(() => {
    const list = window.matchMedia(COMPACT_DIFF_QUERY)
    const sync = () => setMatches(list.matches)
    sync()
    list.addEventListener('change', sync)
    return () => list.removeEventListener('change', sync)
  }, [])

  return matches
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

function formatFieldText(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '（空）'
  if (key === 'type') return value === 'internship' ? '实习' : '项目'
  return String(value)
}

function CharPairDiff({
  beforeText,
  afterText,
  isCompact,
  isHighlight = false
}: {
  beforeText: string
  afterText: string
  isCompact: boolean
  isHighlight?: boolean
}) {
  const segments = useMemo(() => diffChars(beforeText, afterText), [beforeText, afterText])
  const contentClass = isHighlight ? 'cc-highlight' : ''

  return (
    <div className={`cc-pair ${isCompact ? 'cc-pair--stacked' : ''}`}>
      <div className="cc-pair-col">
        <span className="cc-pair-label">原文</span>
        <div className={isHighlight ? 'cc-pair-text' : 'cc-pair-box cc-pair-box--old'}>
          {isHighlight ? (
            <DiffMarkdown markedSegments={segments} mode="old" className={contentClass} />
          ) : (
            <InlineCharText segments={segments} mode="old" />
          )}
        </div>
      </div>
      <div className="cc-pair-col">
        <span className="cc-pair-label">修改后</span>
        <div className={isHighlight ? 'cc-pair-text' : 'cc-pair-box cc-pair-box--new'}>
          {isHighlight ? (
            <DiffMarkdown markedSegments={segments} mode="new" className={contentClass} />
          ) : (
            <InlineCharText segments={segments} mode="new" />
          )}
        </div>
      </div>
    </div>
  )
}

function BlockRow({ op, isCompact }: { op: BlockOp; isCompact: boolean }) {
  const modifySegments = useMemo(
    () => (op.kind === 'modify' ? diffChars(op.before, op.after) : null),
    [op]
  )

  if (isCompact) {
    if (op.kind === 'equal') {
      return (
        <div className="cc-stacked-row cc-row--context">
          <DiffMarkdown source={op.text} />
        </div>
      )
    }
    if (op.kind === 'modify' && modifySegments) {
      return (
        <div className="cc-stacked-row cc-row--modify">
          <div className="cc-stacked-part cc-stacked-part--old">
            <span className="cc-diff-slot-label">原文</span>
            <DiffMarkdown markedSegments={modifySegments} mode="old" />
          </div>
          <div className="cc-stacked-part cc-stacked-part--new">
            <span className="cc-diff-slot-label">修改后</span>
            <DiffMarkdown markedSegments={modifySegments} mode="new" />
          </div>
        </div>
      )
    }
    if (op.kind === 'insert') {
      return (
        <div className="cc-stacked-row cc-row--insert">
          <span className="cc-diff-slot-label cc-diff-slot-label--ins">新增</span>
          <DiffMarkdown source={op.after} />
        </div>
      )
    }
    return (
      <div className="cc-stacked-row cc-row--delete">
        <span className="cc-diff-slot-label cc-diff-slot-label--del">删除</span>
        <DiffMarkdown source={op.before} />
      </div>
    )
  }

  if (op.kind === 'equal') {
    return (
      <div className="cc-sbs cc-row--context">
        <DiffMarkdown source={op.text} />
        <DiffMarkdown source={op.text} />
      </div>
    )
  }

  if (op.kind === 'modify' && modifySegments) {
    return (
      <div className="cc-sbs cc-row--modify">
        <DiffMarkdown markedSegments={modifySegments} mode="old" />
        <DiffMarkdown markedSegments={modifySegments} mode="new" />
      </div>
    )
  }

  if (op.kind === 'insert') {
    return (
      <div className="cc-sbs cc-row--insert">
        <div className="cc-sbs-empty" aria-label="原文无此段" />
        <DiffMarkdown source={op.after} />
      </div>
    )
  }

  return (
    <div className="cc-sbs cc-row--delete">
      <DiffMarkdown source={op.before} />
      <div className="cc-sbs-empty" aria-label="修改后删除此段" />
    </div>
  )
}

function WorkContentMarkdownDiff({
  beforeRecord,
  afterRecord,
  isCompact
}: {
  beforeRecord: string
  afterRecord: string
  isCompact: boolean
}) {
  const beforeBlocks = useMemo(() => splitBlocks(beforeRecord), [beforeRecord])
  const afterBlocks = useMemo(() => splitBlocks(afterRecord), [afterRecord])
  const [expandedGaps, setExpandedGaps] = useState<Set<string>>(() => new Set())

  const ops = useMemo(() => diffBlocks(beforeBlocks, afterBlocks), [beforeBlocks, afterBlocks])
  const items = useMemo(() => buildWindows(ops, CONTEXT_BLOCKS, expandedGaps), [ops, expandedGaps])
  const hasExpandedGaps = expandedGaps.size > 0

  return (
    <div className={`cc-diff ${isCompact ? 'cc-diff--stacked' : 'cc-diff--sbs'}`}>
      {(!isCompact || hasExpandedGaps) && (
        <div className="cc-diff-head">
          {!isCompact && (
            <div className="cc-sbs cc-sbs-head">
              <span>原文</span>
              <span>修改后</span>
            </div>
          )}
          {hasExpandedGaps && (
            <Button
              size="sm"
              variant="ghost"
              className="cc-diff-reset"
              onPress={() => setExpandedGaps(new Set())}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>恢复折叠</span>
            </Button>
          )}
        </div>
      )}

      {items.map((item) => {
        if (item.kind === 'gap') {
          const key = `${item.from}-${item.to}`
          return (
            <button
              key={key}
              type="button"
              className="cc-gap"
              onClick={() => setExpandedGaps((prev) => new Set(prev).add(key))}
            >
              <ChevronsUpDown size={14} aria-hidden="true" />
              <span>展开未改动内容</span>
            </button>
          )
        }
        return <BlockRow key={item.index} op={ops[item.index]} isCompact={isCompact} />
      })}
    </div>
  )
}

export function EditDiffBody({ card }: { card: ConfirmationCardPayload }) {
  const isCompact = useCompactDiff()
  const snapshot = card.before_snapshot ?? {}
  const proposed = card.proposed_payload

  if (card.target_level === 'resume_highlight') {
    const labelChanged =
      typeof proposed.label === 'string' &&
      proposed.label !== (typeof snapshot.label === 'string' ? snapshot.label : '')
    const hasContentChange = typeof proposed.content === 'string'
    const beforeContent = typeof snapshot.content === 'string' ? snapshot.content : ''
    const afterContent = typeof proposed.content === 'string' ? proposed.content : beforeContent

    return (
      <div className="cc-edit-diff">
        {labelChanged && (
          <div className="cc-update-field">
            <span className="cc-update-field-label">亮点标签</span>
            <CharPairDiff
              beforeText={formatFieldText('label', snapshot.label)}
              afterText={formatFieldText('label', proposed.label)}
              isCompact={isCompact}
            />
          </div>
        )}
        {hasContentChange && (
          <CharPairDiff
            beforeText={beforeContent}
            afterText={afterContent}
            isCompact={isCompact}
            isHighlight
          />
        )}
      </div>
    )
  }

  if (card.target_level === 'work_content') {
    const titleChanged =
      typeof proposed.title === 'string' &&
      proposed.title !== (typeof snapshot.title === 'string' ? snapshot.title : '')
    const hasDetailedRecord = typeof proposed.detailed_record === 'string'
    const beforeRecord = typeof snapshot.detailed_record === 'string' ? snapshot.detailed_record : ''
    const afterRecord = typeof proposed.detailed_record === 'string' ? proposed.detailed_record : beforeRecord
    const extraKeys = (['technical_materials', 'result_data', 'supplementary_notes'] as const).filter(
      (key) => key in proposed && proposed[key] !== snapshot[key]
    )

    return (
      <div className="cc-edit-diff">
        {titleChanged && (
          <div className="cc-update-field">
            <span className="cc-update-field-label">工作标题</span>
            <CharPairDiff
              beforeText={formatFieldText('title', snapshot.title)}
              afterText={formatFieldText('title', proposed.title)}
              isCompact={isCompact}
            />
          </div>
        )}

        {hasDetailedRecord && (
          <WorkContentMarkdownDiff
            beforeRecord={beforeRecord}
            afterRecord={afterRecord}
            isCompact={isCompact}
          />
        )}

        {extraKeys.map((key) => (
          <div key={key} className="cc-update-field">
            <span className="cc-update-field-label">{FIELD_LABELS[key] ?? key}</span>
            <CharPairDiff
              beforeText={formatFieldText(key, snapshot[key])}
              afterText={formatFieldText(key, proposed[key])}
              isCompact={isCompact}
            />
          </div>
        ))}
      </div>
    )
  }

  // experience_group 修改对照
  const keys = Object.keys(proposed)
  return (
    <div className="cc-edit-diff">
      {keys.map((key) => (
        <div key={key} className="cc-update-field">
          <span className="cc-update-field-label">{FIELD_LABELS[key] ?? key}</span>
          <CharPairDiff
            beforeText={formatFieldText(key, snapshot[key])}
            afterText={formatFieldText(key, proposed[key])}
            isCompact={isCompact}
          />
        </div>
      ))}
    </div>
  )
}

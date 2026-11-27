export type DecisionConflictReason = 'stale' | 'reference_conflict' | 'validation_error'

export type DecisionConflict = {
  card_id: string
  reason: DecisionConflictReason
  message: string
  reference_plan_names: string[]
}

function extractConflicts(detail: unknown): DecisionConflict[] {
  if (!detail || typeof detail !== 'object') return []
  const rawConflicts = (detail as { conflicts?: unknown }).conflicts
  if (!Array.isArray(rawConflicts)) return []
  return rawConflicts
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item): DecisionConflict => ({
      card_id: typeof item.card_id === 'string' ? item.card_id : '',
      reason:
        item.reason === 'stale' || item.reason === 'reference_conflict'
          ? item.reason
          : 'validation_error',
      message: typeof item.message === 'string' ? item.message : '确认卡片执行冲突',
      reference_plan_names: Array.isArray(item.reference_plan_names)
        ? item.reference_plan_names.filter((name): name is string => typeof name === 'string')
        : []
    }))
    .filter((item) => Boolean(item.card_id))
}

/**
 * 带 HTTP 状态码与可选结构化详情的接口错误。
 *
 * 调用方需要区分「被引用而拒绝删除（409）」「卡片提交冲突（409 conflicts）」与一般失败，
 * 因此保留 status、原始 detail 与结构化 conflicts。
 */
export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown
  readonly conflicts: DecisionConflict[]

  constructor(message: string, status: number, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
    this.conflicts = extractConflicts(detail)
  }
}

/** 是否属于「被简历方案引用」而拒绝删除（409） */
export function isReferenceBlocked(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409
}

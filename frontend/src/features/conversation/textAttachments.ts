import type { TextAttachmentView } from '../../api'

/** 单条消息最多附带的纯文本文件数量（与后端硬限制对齐） */
export const MAX_TEXT_ATTACHMENTS = 3

/** 单个纯文本文件最大体积：100 KB（与后端硬限制对齐） */
export const MAX_TEXT_ATTACHMENT_BYTES = 100 * 1024

/** 单条消息所有纯文本附件合计最大字符数（与后端硬限制对齐） */
export const MAX_TEXT_ATTACHMENT_CHARS = 20_000

/** 允许上传的纯文本文件扩展名白名单（小写） */
export const ALLOWED_TEXT_EXTENSIONS = ['.md', '.markdown', '.txt'] as const

/** 隐藏文件选择框 accept 属性 */
export const TEXT_ATTACHMENT_ACCEPT = '.md,.markdown,.txt,text/plain,text/markdown'

/** 仅上传附件未输入文字时的默认发送提示词 */
export const DEFAULT_ATTACHMENT_SEND_PROMPT =
  '请阅读附件中的经历资料，先查重再按经历分组、具体工作内容、简历亮点分层分轮帮我整理导入。'

export type ParsePlainTextResult =
  | { ok: true; attachment: TextAttachmentView }
  | { ok: false; error: string }

export type MergeAttachmentsResult = {
  attachments: TextAttachmentView[]
  errors: string[]
}

function getLowercaseExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === filename.length - 1) return ''
  return filename.slice(dotIdx).toLowerCase()
}

function isAllowedExtension(ext: string): boolean {
  return (ALLOWED_TEXT_EXTENSIONS as readonly string[]).includes(ext)
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    const buffer = await file.arrayBuffer()
    return new Uint8Array(buffer)
  }

  if (typeof FileReader !== 'undefined') {
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(reader.result)
        } else {
          reject(new Error('无法读取文件字节流'))
        }
      }
      reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
      reader.readAsArrayBuffer(file)
    })
    return new Uint8Array(buffer)
  }

  if (typeof file.text === 'function') {
    const rawText = await file.text()
    return new TextEncoder().encode(rawText)
  }

  throw new Error('当前环境不支持读取本地文件内容')
}

function decodePlainTextBytes(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // UTF-8 解码失败时尝试 GB18030 兜底（常见 Windows 本地记事本编码）
  }

  try {
    return new TextDecoder('gb18030', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * 校验并解析单个纯文本文件：白名单扩展名、非空与 100 KB 限制、NUL 二进制伪装检测、
 * UTF-8 / GB18030 解码及换行归一化。
 */
export async function parsePlainTextFile(file: File): Promise<ParsePlainTextResult> {
  const filename = (file.name || '').trim()
  const ext = getLowercaseExtension(filename)
  if (!isAllowedExtension(ext)) {
    return {
      ok: false,
      error: `仅支持上传纯文本文件（.md / .markdown / .txt），无法读取「${filename || '未命名文件'}」`
    }
  }

  if (file.size === 0) {
    return {
      ok: false,
      error: `文件「${filename}」内容为空，请确认后重新上传`
    }
  }

  if (file.size > MAX_TEXT_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: `单个纯文本文件不能超过 100 KB，请拆分后上传或直接粘贴关键段落（${filename}）`
    }
  }

  let bytes: Uint8Array
  try {
    bytes = await readFileBytes(file)
  } catch {
    return {
      ok: false,
      error: `读取文件「${filename}」失败，请重新选择后重试`
    }
  }

  if (bytes.byteLength === 0) {
    return {
      ok: false,
      error: `文件「${filename}」内容为空，请确认后重新上传`
    }
  }

  if (bytes.byteLength > MAX_TEXT_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: `单个纯文本文件不能超过 100 KB，请拆分后上传或直接粘贴关键段落（${filename}）`
    }
  }

  // 检测原始字节是否含 0x00 NUL 字节，拦截将 PDF / DOCX / 图片等二进制文件改后缀伪装上传
  if (bytes.includes(0)) {
    return {
      ok: false,
      error: `文件「${filename}」包含二进制控制字符，仅支持上传纯文本文件（.md / .markdown / .txt）`
    }
  }

  const decoded = decodePlainTextBytes(bytes)
  if (decoded === null) {
    return {
      ok: false,
      error: `文件「${filename}」无法按 UTF-8 或 GB18030 文本解码，请另存为 UTF-8 纯文本后重试`
    }
  }

  const normalized = decoded.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!normalized.trim()) {
    return {
      ok: false,
      error: `文件「${filename}」内容为空，请确认后重新上传`
    }
  }

  const utf8Bytes = new TextEncoder().encode(normalized).byteLength
  if (utf8Bytes > MAX_TEXT_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: `单个纯文本文件不能超过 100 KB，请拆分后上传或直接粘贴关键段落（${filename}）`
    }
  }

  const charCount = normalized.length
  if (charCount > MAX_TEXT_ATTACHMENT_CHARS) {
    return {
      ok: false,
      error: `纯文本附件不能超过 20,000 字，请拆分后上传或直接粘贴关键段落（${filename}）`
    }
  }

  return {
    ok: true,
    attachment: {
      filename,
      content: normalized,
      size_bytes: utf8Bytes,
      char_count: charCount
    }
  }
}

/**
 * 将新解析的纯文本附件合并至待发列表：校验最多 3 个文件、总字数 <= 20,000 与同名去重。
 */
export function mergePendingAttachments(
  existing: TextAttachmentView[],
  incoming: TextAttachmentView[]
): MergeAttachmentsResult {
  const next = [...existing]
  const errors: string[] = []
  const seenNames = new Set(existing.map((item) => item.filename.toLowerCase()))
  let totalChars = existing.reduce((sum, item) => sum + item.char_count, 0)

  for (const item of incoming) {
    const key = item.filename.toLowerCase()
    if (seenNames.has(key)) {
      errors.push(`已添加同名文件「${item.filename}」，未重复添加`)
      continue
    }

    if (next.length >= MAX_TEXT_ATTACHMENTS) {
      errors.push(`单条消息最多上传 ${MAX_TEXT_ATTACHMENTS} 个纯文本文件，已跳过「${item.filename}」`)
      continue
    }

    if (totalChars + item.char_count > MAX_TEXT_ATTACHMENT_CHARS) {
      errors.push(
        `纯文本附件合计不能超过 20,000 字，已跳过「${item.filename}」`
      )
      continue
    }

    next.push(item)
    seenNames.add(key)
    totalChars += item.char_count
  }

  return { attachments: next, errors }
}

/**
 * 格式化附件字数展示（如 `850 字` / `1.2k 字`）。
 */
export function formatAttachmentCharCount(charCount: number): string {
  const safe = Math.max(0, Math.round(charCount))
  if (safe < 1000) return `${safe} 字`
  return `${(safe / 1000).toFixed(1).replace(/\.0$/, '')}k 字`
}

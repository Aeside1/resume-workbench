import { describe, expect, it } from 'vitest'
import type { TextAttachmentView } from '../../api'
import {
  MAX_TEXT_ATTACHMENTS,
  MAX_TEXT_ATTACHMENT_BYTES,
  MAX_TEXT_ATTACHMENT_CHARS,
  formatAttachmentCharCount,
  mergePendingAttachments,
  parsePlainTextFile
} from './textAttachments'

function makeFile(parts: BlobPart[], name: string, type = 'text/plain'): File {
  return new File(parts, name, { type })
}

describe('textAttachments 纯文本附件读取与硬安全校验', () => {
  it('正常解析 .md / .markdown / .txt 文件并统一换行为 LF', async () => {
    const file = makeFile(['# 实习经历\r\n- 负责支付对账系统\r- 降本增效'], 'Resume.MD')
    const result = await parsePlainTextFile(file)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.attachment.filename).toBe('Resume.MD')
      expect(result.attachment.content).toBe('# 实习经历\n- 负责支付对账系统\n- 降本增效')
      expect(result.attachment.char_count).toBe(result.attachment.content.length)
      expect(result.attachment.size_bytes).toBeGreaterThan(0)
    }

    const txtResult = await parsePlainTextFile(makeFile(['纯文本经历记录'], 'notes.txt'))
    expect(txtResult.ok).toBe(true)

    const markdownResult = await parsePlainTextFile(makeFile(['## 项目'], 'project.markdown'))
    expect(markdownResult.ok).toBe(true)
  })

  it('拦截非白名单扩展名（.pdf / .docx / .png / 无后缀）', async () => {
    for (const badName of ['resume.pdf', 'cv.docx', 'avatar.png', 'README']) {
      const res = await parsePlainTextFile(makeFile(['hello'], badName))
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.error).toContain('仅支持上传纯文本文件（.md / .markdown / .txt）')
      }
    }
  })

  it('拦截空文件、纯空白文件及超过 100 KB 的文件', async () => {
    const emptyRes = await parsePlainTextFile(makeFile([], 'empty.txt'))
    expect(emptyRes.ok).toBe(false)
    if (!emptyRes.ok) expect(emptyRes.error).toContain('内容为空')

    const blankRes = await parsePlainTextFile(makeFile(['   \r\n\t  '], 'blank.md'))
    expect(blankRes.ok).toBe(false)
    if (!blankRes.ok) expect(blankRes.error).toContain('内容为空')

    const oversized = makeFile(['a'.repeat(MAX_TEXT_ATTACHMENT_BYTES + 1)], 'huge.txt')
    const overRes = await parsePlainTextFile(oversized)
    expect(overRes.ok).toBe(false)
    if (!overRes.ok) {
      expect(overRes.error).toContain('单个纯文本文件不能超过 100 KB')
    }
  })

  it('拦截包含 NUL 字节的二进制伪装文件（改后缀为 .txt / .md）', async () => {
    const fakePdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0x01, 0x02])
    const fakeFile = makeFile([fakePdfBytes], 'fake-resume.txt')
    const res = await parsePlainTextFile(fakeFile)

    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error).toContain('二进制')
    }
  })

  it('UTF-8 解码失败时使用 GB18030 兜底解码，无法解码时报错', async () => {
    // 「简历」在 GB18030 中的编码字节：0xBC 0xF2 0xC0 0xFA
    const gbBytes = new Uint8Array([0xbc, 0xf2, 0xc0, 0xfa])
    const gbFile = makeFile([gbBytes], 'legacy-gb.txt')
    const res = await parsePlainTextFile(gbFile)

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.attachment.content).toBe('简历')
    }

    // 构造既非合法 UTF-8 也非合法 GB18030 的截断字节序列（0xFF）
    const invalidBytes = new Uint8Array([0xff, 0xff])
    const badRes = await parsePlainTextFile(makeFile([invalidBytes], 'corrupted.txt'))
    expect(badRes.ok).toBe(false)
    if (!badRes.ok) {
      expect(badRes.error).toContain('无法按 UTF-8 或 GB18030')
    }
  })

  it('mergePendingAttachments 严格校验最多 3 个文件、20,000 字上限与同名去重', () => {
    const makeAtt = (filename: string, charCount: number): TextAttachmentView => ({
      filename,
      content: 'x'.repeat(charCount),
      char_count: charCount,
      size_bytes: charCount
    })

    // 最多 3 个文件 + 同名去重
    const existing = [makeAtt('a.md', 500), makeAtt('b.txt', 500)]
    const merged = mergePendingAttachments(existing, [
      makeAtt('A.MD', 300),
      makeAtt('c.md', 600),
      makeAtt('d.txt', 600)
    ])

    expect(merged.attachments.map((item) => item.filename)).toEqual(['a.md', 'b.txt', 'c.md'])
    expect(merged.attachments).toHaveLength(MAX_TEXT_ATTACHMENTS)
    expect(merged.errors).toHaveLength(2)
    expect(merged.errors[0]).toContain('同名文件')
    expect(merged.errors[1]).toContain('最多上传 3 个纯文本文件')

    // 合计超过 20,000 字拒绝超限文件
    const nearLimit = [makeAtt('part1.md', MAX_TEXT_ATTACHMENT_CHARS - 200)]
    const charResult = mergePendingAttachments(nearLimit, [
      makeAtt('too-long.md', 500),
      makeAtt('fits.md', 150)
    ])
    expect(charResult.attachments.map((item) => item.filename)).toEqual(['part1.md', 'fits.md'])
    expect(charResult.errors).toEqual(['纯文本附件合计不能超过 20,000 字，已跳过「too-long.md」'])
  })

  it('formatAttachmentCharCount 格式化字数显示', () => {
    expect(formatAttachmentCharCount(850)).toBe('850 字')
    expect(formatAttachmentCharCount(1200)).toBe('1.2k 字')
    expect(formatAttachmentCharCount(2000)).toBe('2k 字')
  })
})

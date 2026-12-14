import { describe, expect, it } from 'vitest'
import {
  markdownToHtml,
  parseMarkdownToJson,
  serializeJsonToMarkdown
} from './liveMarkdown'

describe('工作记录 Markdown 往返（Tiptap v3 Markdown + 统一只读渲染）', () => {
  it.each([
    '**技术方案** 与 ==核心优势==',
    '==高亮中的 **重点**== 与 **粗体中的 ==高亮==**',
    '~~已废弃旧方案~~ 与 **粗体**',
    '`==原始代码==` 和 `**不加粗**`',
    '- 第一项\n- 第二项\n  - 子项',
    '第一行\n第二行\n\n新段落',
    '1. 有序条目\n2. 后续条目',
    '> 引用 **重点**\n\n## 标题',
    '\\==保留符号\\== 和 \\*\\*原文\\*\\*',
    '| 指标 | 优化前 | 优化后 |\n| --- | --- | --- |\n| 耗时 | 220s | 21s |'
  ])('保存重开不改变内容与格式：%s', (content) => {
    const doc = parseMarkdownToJson(content)
    const serialized = serializeJsonToMarkdown(doc)
    expect(parseMarkdownToJson(serialized)).toEqual(doc)
  })

  it('代码中的语法保持原文，嵌套格式真正生成节点', () => {
    expect(markdownToHtml('`==原始代码==`').trim()).toBe('<p><code>==原始代码==</code></p>')
    expect(markdownToHtml('~~已删除文本~~')).toContain('<s>已删除文本</s>')
    const content = document.createElement('div')
    content.innerHTML = markdownToHtml('==高亮中的 **重点**==')
    expect(content.querySelector('strong mark, mark strong')?.textContent).toBe('重点')
  })

  it('只读态支持 GFM 表格与横向滚动容器，且代码块输出 lowlight 语法高亮', () => {
    const tableHtml = markdownToHtml('| 列1 | 列2 |\n| --- | --- |\n| A | B |')
    expect(tableHtml).toContain('class="md-table-wrap cc-md-table-wrap"')
    expect(tableHtml).toContain('<thead>')
    expect(tableHtml).toContain('<td>A</td>')

    const codeHtml = markdownToHtml('```ts\nconst score = 100\n```')
    expect(codeHtml).toContain('language-ts')
    expect(codeHtml).toContain('hljs-keyword')
  })

  it('用户 HTML 与危险链接不会变成可执行内容', () => {
    const html = markdownToHtml('<img src=x onerror=alert(1)> [链接](javascript:alert(1))')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('href="javascript:')
  })

  it('支持各类 # 标题的正确解析与渲染（含行首无空格容错且不误伤代码块内注释）', () => {
    expect(markdownToHtml('# 一级标题')).toContain('<h1>一级标题</h1>')
    expect(markdownToHtml('## 二级标题')).toContain('<h2>二级标题</h2>')
    expect(markdownToHtml('### 三级标题')).toContain('<h3>三级标题</h3>')
    expect(markdownToHtml('#无空格标题')).toContain('<h1>无空格标题</h1>')
    expect(markdownToHtml('###技术方案')).toContain('<h3>技术方案</h3>')
    const pyCode = markdownToHtml('```python\n#注释不变\nx = 1\n```')
    expect(pyCode).toContain('#注释不变')
    expect(pyCode).not.toContain('<h1>')
  })
})

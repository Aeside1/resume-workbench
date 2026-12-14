import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor } from './MarkdownEditor'

beforeAll(() => {
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  Range.prototype.getClientRects = () => Object.assign([], { item: () => null })
})

describe('MarkdownToolbar Markdown 富文本工具栏', () => {
  afterEach(cleanup)

  it('MarkdownEditor 默认渲染完整的 Markdown 格式工具栏', () => {
    render(
      <MarkdownEditor
        value="# 初始标题"
        onChange={vi.fn()}
      />
    )

    // 验证工具栏存在
    const toolbar = screen.getByRole('toolbar', { name: 'Markdown 格式工具栏' })
    expect(toolbar).toBeInTheDocument()

    // 验证历史按钮
    expect(screen.getByRole('button', { name: '撤销 (Ctrl+Z)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重做 (Ctrl+Y)' })).toBeInTheDocument()

    // 验证标题层级按钮
    expect(screen.getByRole('button', { name: '正文段落' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '一级标题 (# )' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '二级标题 (## )' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '三级标题 (### )' })).toBeInTheDocument()

    // 验证行内标记按钮
    expect(screen.getByRole('button', { name: '粗体 (**文本**)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '斜体 (*文本*)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除线 (~~文本~~)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '亮点/Trade-off高亮 (==文本==)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '行内代码 (`代码`)' })).toBeInTheDocument()

    // 验证块级格式按钮
    expect(screen.getByRole('button', { name: '引用块 (> 引用)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '无序列表 (- 列表)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '有序列表 (1. 列表)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '代码块 (```代码```)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '插入表格' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '切换到 Markdown 源码' })).toBeInTheDocument()
  })

  it('showToolbar 为 false 时不渲染工具栏', () => {
    render(
      <MarkdownEditor
        value="普通文本"
        onChange={vi.fn()}
        showToolbar={false}
      />
    )

    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
  })

  it('点击工具栏按钮触发对应的 ProseMirror 操作命令并保持正文不被破坏', () => {
    const handleChange = vi.fn()
    render(
      <MarkdownEditor
        value="一段测试普通文本"
        onChange={handleChange}
      />
    )

    const editor = screen.getByRole('textbox')
    fireEvent.focus(editor)

    // 无序列表 Toggle：一次包裹为 ul，再次还原为段落
    const listBtn = screen.getByRole('button', { name: '无序列表 (- 列表)' })
    fireEvent.click(listBtn)
    expect(editor.querySelector('ul')).toBeInTheDocument()

    fireEvent.click(listBtn)
    expect(editor.querySelector('ul')).not.toBeInTheDocument()
    expect(editor.querySelector('p')).toHaveTextContent('一段测试普通文本')
  })

  it('高亮按钮使用规范的矢量 SVG 图标，杜绝生硬突兀的文本', () => {
    render(<MarkdownEditor value="测试文本" onChange={vi.fn()} />)
    const highlightBtn = screen.getByRole('button', { name: '亮点/Trade-off高亮 (==文本==)' })
    expect(highlightBtn.querySelector('svg')).toBeInTheDocument()
    expect(highlightBtn).not.toHaveTextContent('==H==')
  })

  it('代码块按钮支持智能 Toggle，并可通过正文段落按钮一键还原', async () => {
    render(<MarkdownEditor value="一段测试普通文本" onChange={vi.fn()} />)
    const editor = screen.getByRole('textbox')
    const codeBlockBtn = screen.getByRole('button', { name: '代码块 (```代码```)' })
    const paragraphBtn = screen.getByRole('button', { name: '正文段落' })

    // 代码块按钮本身使用标准 SVG
    expect(codeBlockBtn.querySelector('svg')).toBeInTheDocument()

    // 聚焦编辑器并将光标放入段落中
    fireEvent.focus(editor)
    // 点击代码块按钮，切换为 pre / code_block（ReactNodeViewRenderer 通过微任务挂载 Portal）
    fireEvent.click(codeBlockBtn)
    await waitFor(() => {
      expect(editor.querySelector('pre')).toBeInTheDocument()
    })

    // 再次点击代码块按钮，一键 Toggle 还原回普通段落
    fireEvent.click(codeBlockBtn)
    await waitFor(() => {
      expect(editor.querySelector('pre')).not.toBeInTheDocument()
      expect(editor.querySelector('p')).toBeInTheDocument()
    })

    // 重新转为代码块，验证点击 P 按钮也能还原为普通段落
    fireEvent.click(codeBlockBtn)
    await waitFor(() => {
      expect(editor.querySelector('pre')).toBeInTheDocument()
    })
    fireEvent.click(paragraphBtn)
    await waitFor(() => {
      expect(editor.querySelector('pre')).not.toBeInTheDocument()
      expect(editor.querySelector('p')).toBeInTheDocument()
    })
  })

  it('点击插入表格后展开表格上下文操作条，支持增删行列与删除表格', () => {
    render(<MarkdownEditor value="正文" onChange={vi.fn()} />)
    const editor = screen.getByRole('textbox')
    fireEvent.focus(editor)

    expect(screen.queryByRole('toolbar', { name: '表格操作条' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '插入表格' }))
    expect(editor.querySelector('table')).toBeInTheDocument()
    expect(editor.querySelectorAll('tr')).toHaveLength(3)
    expect(editor.querySelectorAll('tr')[0].querySelectorAll('th, td')).toHaveLength(3)

    // 光标落在表格内，上下文操作条可见
    const tableBar = screen.getByRole('toolbar', { name: '表格操作条' })
    expect(tableBar).toBeInTheDocument()

    // 下方插入行：3 -> 4
    fireEvent.click(screen.getByRole('button', { name: '在下方插入行' }))
    expect(editor.querySelectorAll('tr')).toHaveLength(4)

    // 右侧插入列：3 -> 4
    fireEvent.click(screen.getByRole('button', { name: '在右侧插入列' }))
    expect(editor.querySelectorAll('tr')[0].querySelectorAll('th, td')).toHaveLength(4)

    // 删除整个表格
    fireEvent.click(screen.getByRole('button', { name: '删除整个表格' }))
    expect(editor.querySelector('table')).not.toBeInTheDocument()
  })

  it('支持切换 Markdown 源码模式与切回即时渲染并保持内容同步', () => {
    const handleChange = vi.fn()
    render(<MarkdownEditor value="**旧文案**" onChange={handleChange} />)

    const toggleBtn = screen.getByRole('button', { name: '切换到 Markdown 源码' })
    fireEvent.click(toggleBtn)

    const sourceArea = screen.getByRole('textbox', { name: 'Markdown 源码编辑区' }) as HTMLTextAreaElement
    expect(sourceArea.value).toBe('**旧文案**')
    // 源码模式下格式按钮禁用
    expect(screen.getByRole('button', { name: '粗体 (**文本**)' })).toBeDisabled()

    fireEvent.change(sourceArea, { target: { value: '==新亮点==\n\n| 指标 | 值 |\n| --- | --- |\n| QPS | 20k |' } })
    expect(handleChange).toHaveBeenLastCalledWith('==新亮点==\n\n| 指标 | 值 |\n| --- | --- |\n| QPS | 20k |')

    fireEvent.click(screen.getByRole('button', { name: '切回即时渲染' }))
    const richEditor = screen.getByRole('textbox')
    expect(richEditor.querySelector('mark.md-highlight')).toHaveTextContent('新亮点')
    expect(richEditor.querySelector('table')).toBeInTheDocument()
    expect(richEditor).toHaveTextContent('20k')
  })

  it('代码块右上角直接提供语言下拉选择器，切换语言实时高亮并同步 Markdown 围栏标识', async () => {
    const handleChange = vi.fn()
    render(<MarkdownEditor value="def solve(): return 42" onChange={handleChange} />)

    const editor = screen.getByRole('textbox')
    fireEvent.focus(editor)

    // 转为代码块后，右上角直接挂载语言下拉选择器（顶部不再展开多余的代码块操作条）
    fireEvent.click(screen.getByRole('button', { name: '代码块 (```代码```)' }))
    expect(screen.queryByRole('toolbar', { name: '代码块操作条' })).not.toBeInTheDocument()

    const langTrigger = await screen.findByRole('button', { name: /代码块语言/ })
    expect(langTrigger.closest('.md-codeblock-node')).not.toBeNull()

    // 打开右上角语言选择器并选择 Python
    fireEvent.click(langTrigger)
    fireEvent.click(screen.getByRole('option', { name: 'Python' }))

    await waitFor(() => {
      expect(editor.querySelector('pre code.language-python')).toBeInTheDocument()
    })
    expect(handleChange).toHaveBeenLastCalledWith(expect.stringContaining('```python'))

    // 切回纯文本，清除围栏语言标识
    fireEvent.click(screen.getByRole('button', { name: /代码块语言/ }))
    fireEvent.click(screen.getByRole('option', { name: '纯文本' }))
    await waitFor(() => {
      expect(editor.querySelector('pre code.language-python')).not.toBeInTheDocument()
    })
    expect(handleChange).toHaveBeenLastCalledWith(expect.not.stringContaining('```python'))
  })
})

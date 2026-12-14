import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const artifacts = path.resolve(process.env.EDITOR_ARTIFACTS || '../.worktrees/live-editor-artifacts')
await mkdir(artifacts, { recursive: true })

let devServer = null
let baseUrl = process.env.EDITOR_BASE_URL
if (!baseUrl) {
  const { createServer } = await import('vite')
  devServer = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: Number(process.env.EDITOR_PORT || 5274) }
  })
  await devServer.listen()
  const address = devServer.httpServer.address()
  assert.ok(address && typeof address === 'object', 'vite dev server 未能监听 TCP 端口')
  baseUrl = `http://127.0.0.1:${address.port}`
}

const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--edge-skip-compat-layer-relaunch'],
  defaultViewport: { width: 1440, height: 1100 }
})
const page = await browser.newPage()
page.setDefaultTimeout(10000)
const errors = []
const results = []
const saved = []
page.on('pageerror', error => errors.push(error.message))

const group = {
  id: 10,
  name: '编辑器回归验证',
  type: 'project',
  organization: '本地测试',
  description: '验证 Tiptap v3 即时渲染、GFM 表格、代码高亮与中文 IME 体验',
  archived: false
}
let item = {
  id: 20,
  experience_group_id: 10,
  title: '写时渲染验收',
  detailed_record: '这是 ==核心优势== 与 **技术方案**\n\n| 指标 | 优化前 | 优化后 |\n| --- | --- | --- |\n| 耗时 | 220s | 21s |\n\n```ts\nconst speedUp = 10\n```',
  technical_materials: '',
  result_data: '',
  supplementary_notes: '',
  position: 0,
  archived: false
}
let created = null

// 只替换 /api 网络响应，页面、React 表单、Tiptap 编辑引擎及浏览器输入均执行真实代码。
await page.setRequestInterception(true)
page.on('request', async request => {
  const url = new URL(request.url())
  if (!url.pathname.startsWith('/api/')) return request.continue()
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*'
  }
  if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers })
  let body
  if (url.pathname === '/api/auth/me') body = { id: 1, email: 'editor@example.test' }
  else if (url.pathname === '/api/conversations') body = []
  else if (url.pathname === '/api/conversations/model-defaults') {
    body = { provider: 'deepseek', model: 'deepseek-v4.1-flash', configured: true }
  } else if (url.pathname === '/api/experience-groups') body = [group]
  else if (/^\/api\/work-contents\/\d+\/resume-descriptions$/.test(url.pathname)) body = []
  else if (url.pathname === '/api/experience-groups/10/work-contents') {
    if (request.method() === 'POST') {
      const payload = JSON.parse(request.postData())
      created = { ...item, ...payload, id: 21, position: 1 }
      saved.push(payload)
      body = created
    } else body = created ? [item, created] : [item]
  } else if (url.pathname === '/api/work-contents/20' && request.method() === 'PATCH') {
    const payload = JSON.parse(request.postData())
    saved.push(payload)
    item = { ...item, ...payload }
    body = item
  } else {
    errors.push('未配置测试请求：' + request.method() + ' ' + url.pathname)
    return request.respond({ status: 500, headers })
  }
  await request.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) })
})

await page.evaluateOnNewDocument(() => {
  localStorage.setItem(
    'resume-session',
    JSON.stringify({ token: 'editor-test', user: { id: 1, email: 'editor@example.test' } })
  )
})

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const selector = '.milkdown-live-content[contenteditable="true"]'
async function field(index = 0) {
  return (await page.$$(selector))[index]
}
async function text(index = 0) {
  return (await field(index)).evaluate(el => el.textContent)
}
async function shortcut(key, shift = false) {
  await page.keyboard.down('Control')
  if (shift) await page.keyboard.down('Shift')
  await page.keyboard.press(key)
  if (shift) await page.keyboard.up('Shift')
  await page.keyboard.up('Control')
}
async function replaceText(value, index = 0) {
  await (await field(index)).click()
  await shortcut('KeyA')
  await page.keyboard.press('Backspace')
  await page.keyboard.type(value, { delay: 8 })
}
async function clickButton(name, scope = '') {
  for (const button of await page.$$(scope + 'button')) {
    if (await button.evaluate((el, label) => el.textContent?.trim() === label, name)) {
      await button.click()
      return
    }
  }
  throw new Error('找不到按钮：' + name)
}
async function clickAriaButton(ariaLabel) {
  const btn = await page.$(`button[aria-label="${ariaLabel}"]`)
  assert.ok(btn, '找不到按钮：' + ariaLabel)
  await btn.click()
}
async function check(name, run) {
  try {
    await run()
    results.push({ name, passed: true })
    console.log('PASS ' + name)
  } catch (error) {
    results.push({ name, passed: false, message: error.message })
    console.error('FAIL ' + name + ': ' + error.message)
    await page.screenshot({ path: path.join(artifacts, 'failure-' + results.length + '.png'), fullPage: true })
  }
}
async function enterCanvas() {
  await page.waitForSelector('nav[aria-label="主导航"] button')
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('nav[aria-label="主导航"] button')].find(el =>
      el.textContent?.includes('经历内容')
    )
    btn?.click()
  })
  await page.waitForSelector('.group-card-clickable-area')
  await page.click('.group-card-clickable-area')
  await page.waitForSelector('#work-content-20')
}

const cdp = await page.createCDPSession()
async function compose(candidates, committed) {
  for (const candidate of candidates) {
    await cdp.send('Input.imeSetComposition', {
      text: candidate,
      selectionStart: candidate.length,
      selectionEnd: candidate.length
    })
    await pause(35)
  }
  await cdp.send('Input.insertText', { text: committed })
  await pause(40)
}

try {
  await page.goto(baseUrl)
  await enterCanvas()

  await check('只读卡片直接渲染高亮、GFM 表格与代码块语法高亮', async () => {
    const card = await page.$('#work-content-20')
    assert.ok(card, '找不到工作内容卡片')
    const info = await card.evaluate(el => ({
      hasProse: !!el.querySelector('.markdown-body-render.prose'),
      hasMark: !!el.querySelector('mark.md-highlight'),
      tableWrap: !!el.querySelector('.md-table-wrap table'),
      tableHeaders: el.querySelectorAll('thead th').length,
      hasHljs: !!el.querySelector('pre code .hljs-keyword')
    }))
    assert.equal(info.hasProse, true)
    assert.equal(info.hasMark, true)
    assert.equal(info.tableWrap, true)
    assert.equal(info.tableHeaders, 3)
    assert.equal(info.hasHljs, true)
  })

  // 点击前开始逐帧采样，验证首帧即渲染完整富文本、表格与代码高亮
  await page.evaluate(() => {
    window.editorFrames = []
    const sample = () => {
      const editors = [...document.querySelectorAll('.milkdown-live-content')]
      if (editors.length) {
        window.editorFrames.push(
          editors.map(el => ({
            html: el.innerHTML,
            focused: el === document.activeElement,
            markBg: el.querySelector('mark') && getComputedStyle(el.querySelector('mark')).backgroundColor,
            hasTable: !!el.querySelector('table'),
            hasHljs: !!el.querySelector('pre code .hljs-keyword')
          }))
        )
      }
      if (window.editorFrames.length < 5) requestAnimationFrame(sample)
    }
    const editBtn = [...document.querySelectorAll('#work-content-20 button')].find(
      el => el.textContent?.trim() === '编辑'
    )
    editBtn?.addEventListener('click', () => requestAnimationFrame(sample), { once: true })
  })
  await clickButton('编辑', '#work-content-20 ')
  await page.waitForSelector(selector)

  await check('首帧无需聚焦即渲染粗体、高亮、GFM 表格与代码高亮', async () => {
    await page.waitForFunction(() => window.editorFrames.length > 0)
    const first = await page.evaluate(() => window.editorFrames[0][0])
    assert.equal(first.focused, false)
    assert.match(first.html, /<mark/)
    assert.match(first.html, /<strong/)
    assert.ok(first.markBg && first.markBg !== 'rgba(0, 0, 0, 0)', '高亮背景色不应透明')
    assert.equal(first.hasTable, true)
    assert.equal(first.hasHljs, true)
  })
  await page.screenshot({ path: path.join(artifacts, 'first-frame.png'), fullPage: true })

  await check('默认单一编辑面、无隐藏 textarea 或分离 Tab', async () => {
    assert.equal(await page.$$eval('.work-content-edit-form textarea', els => els.length), 0)
    assert.equal(await page.$$eval('.work-content-edit-form [role="tab"]', els => els.length), 0)
    assert.equal(await page.$$eval(selector, els => els.length), 1)
  })

  await check('点击表格单元格展开表格上下文操作条并可增删行列', async () => {
    const cell = await page.$('.milkdown-live-content td')
    assert.ok(cell, '编辑器内应存在表格单元格')
    await cell.click()
    await page.waitForSelector('[role="toolbar"][aria-label="表格操作条"]')
    const beforeRows = await page.$$eval('.milkdown-live-content tr', els => els.length)
    await clickAriaButton('在下方插入行')
    const afterRows = await page.$$eval('.milkdown-live-content tr', els => els.length)
    assert.equal(afterRows, beforeRows + 1)
  })

  await check('工具栏源码模式切换双向同步并还原即时渲染', async () => {
    await clickAriaButton('切换到 Markdown 源码')
    await page.waitForSelector('textarea[aria-label="Markdown 源码编辑区"]')
    const sourceVal = await page.$eval('textarea[aria-label="Markdown 源码编辑区"]', el => el.value)
    assert.match(sourceVal, /==核心优势==/)
    assert.match(sourceVal, /\|\s*指标\s*\|\s*优化前\s*\|\s*优化后\s*\|/)
    await clickAriaButton('切回即时渲染')
    await page.waitForFunction(() => !document.querySelector('textarea[aria-label="Markdown 源码编辑区"]'))
    assert.ok(await page.$('.milkdown-live-content table'))
  })

  await check('代码块上下文操作条支持选择编程语言并实时高亮且不误收卡片', async () => {
    await replaceText('def solve(): return 42')
    await clickAriaButton('代码块 (```代码```)')
    await page.waitForSelector('[role="toolbar"][aria-label="代码块操作条"]')
    await page.click('.milkdown-code-lang-trigger')
    await page.waitForSelector('[role="listbox"]')
    await page.evaluate(() => {
      const options = [...document.querySelectorAll('[role="option"]')]
      const py = options.find(el => el.textContent?.trim() === 'Python')
      if (!py) throw new Error('找不到 Python 选项')
      py.click()
    })
    await page.waitForFunction(() => document.querySelector('.milkdown-live-content pre')?.getAttribute('data-language') === 'Python')
    assert.ok(await page.$('.milkdown-live-content pre code.language-python .hljs-keyword'))
    assert.ok(await page.$('#work-content-20 .work-content-edit-form'), '选择代码块语言不应意外收起卡片编辑态')
  })

  await check('字段标签将焦点放到真实编辑面', async () => {
    await page.click('#wc-20-record-label')
    assert.equal(await (await field()).evaluate(el => el === document.activeElement), true)
  })

  await check('闭合 Markdown 语法后立即渲染（含中文紧贴粗体/斜体/高亮）', async () => {
    await replaceText('采用**分层架构**、*低延迟*与==关键收益==尾随')
    assert.equal(await text(), '采用分层架构、低延迟与关键收益尾随')
    const html = await (await field()).evaluate(el => el.innerHTML)
    assert.match(html, /<strong>分层架构<\/strong>/)
    assert.match(html, /<em>低延迟<\/em>/)
    assert.match(html, /<mark[^>]*>关键收益<\/mark>/)
  })

  await check('粗体与高亮嵌套后保留加粗字重', async () => {
    await replaceText('==high **bold** light== tail')
    assert.equal(await text(), 'high bold light tail')
    const style = await (await field()).evaluate(el => {
      const nested = el.querySelector('strong mark, mark strong')
      return nested && { text: nested.textContent, weight: getComputedStyle(nested).fontWeight }
    })
    assert.equal(style.text, 'bold')
    assert.ok(Number(style.weight) >= 600)
  })

  await check('IME 候选替换、连续中文组词不吞字不跳光标', async () => {
    await replaceText('开头结尾')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await (await field()).evaluate(el => {
      window.compositionEvents = []
      window.compositionParagraph = el.firstChild
      for (const name of ['compositionstart', 'compositionupdate', 'compositionend']) {
        el.addEventListener(name, event => window.compositionEvents.push({ name, trusted: event.isTrusted, data: event.data }))
      }
    })
    for (const candidate of ['z', 'zhong', 'zhong wen']) {
      await cdp.send('Input.imeSetComposition', {
        text: candidate,
        selectionStart: candidate.length,
        selectionEnd: candidate.length
      })
      await pause(80)
      assert.equal(await (await field()).evaluate(el => el.firstChild === window.compositionParagraph), true)
    }
    await cdp.send('Input.insertText', { text: '中文' })
    await pause(50)
    assert.equal(await text(), '开头中文结尾')
    for (let i = 0; i < 6; i++) await compose(['shu', 'shu ru'], '输入')
    assert.equal(await text(), '开头中文' + '输入'.repeat(6) + '结尾')
  })

  await check('取消 IME 组词不留下拼音或吞掉正文', async () => {
    const before = await text()
    await cdp.send('Input.imeSetComposition', { text: 'qu xiao', selectionStart: 7, selectionEnd: 7 })
    await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await pause(50)
    assert.equal(await text(), before)
  })

  await check('列表回车续项、空项回车退出列表', async () => {
    await replaceText('- first')
    await page.keyboard.press('Enter')
    await page.keyboard.type('second')
    assert.equal(await (await field()).$$eval('li', els => els.length), 2)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('outside')
    assert.equal(await (await field()).$$eval('li', els => els.length), 2)
    assert.match(await (await field()).evaluate(el => el.innerHTML), /<\/ul><p>outside<\/p>/)
  })

  await check('编辑完成退出后自动保存，内容与样式完整保持', async () => {
    await replaceText('**技术方案** ==关键收益==')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('#work-content-20 .work-content-edit-form'))
    await pause(150)
    const payload = saved.at(-1)
    assert.ok(payload, '退出编辑后应触发自动保存 PATCH')
    assert.equal(payload.detailed_record, '**技术方案** ==关键收益==')
  })

  await check('Zen 专注模式无次级顶栏、大标题与正文齐平、侧边把手折叠与 390px 窄屏抽屉不挤压写作区', async () => {
    await clickAriaButton('展开专注模式')
    await page.waitForSelector('.zen-focus-region')
    assert.equal(await page.$('nav[aria-label="面包屑导航"]'), null, 'Zen 不应渲染面包屑顶栏')
    assert.ok(await page.$('aside[aria-label="简历亮点栏"]'), '桌面端应默认展开简历亮点栏')

    // 大标题与编辑器正文左边缘严格对齐
    const leftDiff = await page.evaluate(() => {
      const titleRect = document.querySelector('.zen-title-input')?.getBoundingClientRect()
      const editorRect = document.querySelector('.zen-editor-wrapper .milkdown-live-content')?.getBoundingClientRect()
      return titleRect && editorRect ? Math.abs(titleRect.left - editorRect.left) : 999
    })
    assert.ok(leftDiff <= 2, `大标题与正文左边缘应齐平，实测偏差 ${leftDiff}px`)

    // 桌面端侧边极简折角把手收起与重新展开
    await clickAriaButton('收起简历亮点')
    await page.waitForFunction(() => !document.querySelector('aside[aria-label="简历亮点栏"]'))
    await clickAriaButton('展开简历亮点')
    await page.waitForSelector('aside[aria-label="简历亮点栏"]')

    // 切至 390px 窄屏：默认收起不挤压主写作区，打开抽屉后 Esc 优先关抽屉
    await page.setViewport({ width: 390, height: 844 })
    await page.waitForFunction(() => !document.querySelector('aside[aria-label="简历亮点栏"]'))
    const compactMetrics = await page.evaluate(() => ({
      writerWidth: document.querySelector('.zen-main-writer')?.getBoundingClientRect().width ?? 0,
      overflowX: document.documentElement.scrollWidth - window.innerWidth
    }))
    assert.ok(compactMetrics.writerWidth >= 320, `窄屏主写作区宽度应 >= 320px，实测 ${compactMetrics.writerWidth}px`)
    assert.ok(compactMetrics.overflowX <= 1, `窄屏不应横向溢出，实测 ${compactMetrics.overflowX}px`)

    await clickAriaButton('展开简历亮点')
    await page.waitForSelector('.zen-highlights-drawer')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('.zen-highlights-drawer'))
    assert.ok(await page.$('.zen-focus-region'), '窄屏关抽屉的 Esc 不应退出 Zen')

    await page.setViewport({ width: 1440, height: 1100 })
    await pause(120)
    await clickAriaButton('退出专注')
    await page.waitForFunction(() => !document.querySelector('.zen-focus-region'))
    assert.ok(await page.$('#work-content-20'))
  })

  await check('无浏览器运行错误', async () => assert.deepEqual(errors, []))
  await page.screenshot({ path: path.join(artifacts, 'saved.png'), fullPage: true })
} finally {
  await writeFile(
    path.join(artifacts, 'results.json'),
    JSON.stringify({ baseUrl, browser: await browser.version(), results, errors }, null, 2)
  )
  await browser.close()
  if (devServer) await devServer.close()
}
if (results.some(result => !result.passed)) process.exitCode = 1

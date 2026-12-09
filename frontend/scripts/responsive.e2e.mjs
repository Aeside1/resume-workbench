/**
 * 自适应与弹性布局的证伪用例（issue #19 / ADR 010 / ADR 011 2.0 顶栏导航）。
 *
 * 四档宽度（390 / 768 / 1024 / 1440）各跑一遍：
 * 「对话页（含窄屏历史滑出与头像浮窗）→ 经历列表 → 经历画布（含亮点抽屉）→ 简历方案列表 → 方案编辑器（含历史版本面板）」，
 * 每档逐步断言无横向滚动（scrollWidth <= clientWidth）与窄屏触控尺寸 ≥ 44×44，并留截图。
 */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const artifacts = path.resolve(process.env.RESPONSIVE_ARTIFACTS || '../.worktrees/responsive-artifacts')
await mkdir(artifacts, { recursive: true })

let devServer = null
let baseUrl = process.env.RESPONSIVE_BASE_URL
if (!baseUrl) {
  const { createServer } = await import('vite')
  devServer = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: Number(process.env.RESPONSIVE_PORT || 5283) }
  })
  await devServer.listen()
  const address = devServer.httpServer.address()
  assert.ok(address && typeof address === 'object', 'vite dev server 未能监听 TCP 端口')
  baseUrl = `http://127.0.0.1:${address.port}`
}

/** 四档宽度：手机竖屏 / 手机横屏与平板竖屏 / 笔记本拖窄 / 桌面 */
const TIERS = [
  { name: '390', width: 390, height: 844 },
  { name: '768', width: 768, height: 1024 },
  { name: '1024', width: 1024, height: 768 },
  { name: '1440', width: 1440, height: 900 }
]

/** 一段没有任何可断点的长串：粘进正文 / 预览时不得撑破卡片 */
const LONG_TOKEN =
  'https://example.test/very/long/path/that/never/breaks/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?token=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

const group = {
  id: 10,
  name: '自适应布局验证分组',
  type: 'project',
  organization: '本地测试',
  start_date: '2024-01-01',
  end_date: null,
  description: '用来在四种宽度下检查卡片排版与长串断行的示例分组。',
  archived: false,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z'
}
const secondGroup = {
  ...group,
  id: 11,
  name: '第二个分组：名字很长很长很长很长很长很长很长很长很长很长',
  organization: '另一个归属：一个同样很长的组织名称用来挤压卡片',
  description: `长串测试：${LONG_TOKEN}`
}

const makeItem = (id, title, record, position) => ({
  id,
  experience_group_id: 10,
  title,
  detailed_record: record,
  technical_materials: '',
  result_data: '',
  supplementary_notes: '',
  position,
  archived: false,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z'
})

let contents = buildContents()

function buildContents() {
  return [
    makeItem(20, '第一项工作内容', `正文里粘了一段长链接：${LONG_TOKEN}`, 0),
    makeItem(21, '第二项工作内容', '第二条正文', 1),
    makeItem(22, '第三项工作内容', '第三条正文', 2)
  ]
}

const highlight = {
  id: 30,
  work_content_id: 20,
  label: '技术深度版：一个相当长的亮点名称用来检查版本行是否换行',
  content: `把长串写进简历亮点：${LONG_TOKEN}`,
  position: 0,
  archived: false,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z'
}

const plan = {
  id: 1,
  user_id: 1,
  name: '自适应验证方案',
  purpose: '检查窄屏下的编排与历史版本面板',
  archived: false,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z'
}

const planBlock = {
  id: 40,
  plan_id: 1,
  experience_group_id: 10,
  position: 0,
  show_work_content_titles: true,
  name: '自适应布局验证分组',
  type: 'project',
  organization: '本地测试',
  start_date: '2024-01-01',
  end_date: null,
  items: [
    {
      id: 50,
      plan_experience_group_id: 40,
      work_content_id: 20,
      resume_description_id: 30,
      position: 0,
      work_content_title: '第一项工作内容',
      highlight_label: '技术深度版：一个相当长的亮点名称用来检查条目行是否换行',
      highlight_content: `条目正文同样带长串：${LONG_TOKEN}`,
      status: 'ok'
    }
  ]
}

const planDetail = { ...plan, experience_groups: [planBlock] }
const planDocument = {
  markdown: `# 自适应验证方案\n\n- 第一项工作内容：${LONG_TOKEN}\n`,
  outline: { name: plan.name, purpose: plan.purpose, sections: [{ section: 'project', title: '项目经历', blocks: [planBlock] }] }
}
const planArchives = [
  { id: 60, plan_id: 1, source: 'revision', summary: '添加经历块「自适应布局验证分组」', created_at: '2024-01-02T09:30:00Z' },
  { id: 61, plan_id: 1, source: 'revision', summary: '调整条目顺序', created_at: '2024-01-02T10:15:00Z' }
]

const conversationSummary = {
  id: 1,
  title: '长路径确认卡片响应检查',
  title_locked: true,
  status: 'awaiting_decision',
  active_turn_id: 'turn_demo',
  has_pending_cards: true,
  total_requests: 1,
  total_tool_calls: 2,
  total_input_tokens: 100,
  total_output_tokens: 120,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z'
}

const LONG_DIFF_BEFORE = `## 背景

财务每天需要人工核对各支付渠道账单与订单系统流水，渠道多、格式不一。

## 实现要点

- 定时拉取各渠道账单文件并解析
- 按订单号与金额匹配，生成差异报表

## 监控告警

对账任务失败或差异金额超过阈值时发送告警。

## 数据校验

每日对账结束后校验流水总笔数与总金额，防止漏拉账单。

## 异常处理

部分渠道存在延迟到账，在 T+1 再次匹配减少误报。

\`\`\`python
def reconcile(rows):
    return [row for row in rows if row["delta"] != 0]
\`\`\`

## 备注

后续计划接入退款流水与长链接说明：${LONG_TOKEN}`

const LONG_DIFF_AFTER = `## 背景

财务每天需要人工核对各支付渠道账单与订单系统流水，渠道多、格式不一。

## 实现要点

- 定时拉取各渠道账单文件并解析
- 规则引擎按订单号、金额与渠道手续费规则匹配，目前支持 6 种支付渠道

## 监控告警

对账任务失败或差异金额超过阈值时发送告警。

## 数据校验

每日对账结束后校验流水总笔数与总金额，防止漏拉账单。

## 异常处理

部分渠道存在延迟到账，在 T+1 再次匹配减少误报。

\`\`\`python
def reconcile(rows):
    return [row for row in rows if row["delta"] != 0]
\`\`\`

## 结果

上线后财务每天节省约 2 小时人工核对时间。

## 备注

后续计划接入退款流水与长链接说明：${LONG_TOKEN}`

const demoCards = [
  {
    card_id: 'turn_demo_card_1',
    turn_id: 'turn_demo',
    operation: 'create',
    target_level: 'resume_highlight',
    target_id: null,
    parent_id: 20,
    path_names: [
      '星河科技 · 后端开发与高并发交易平台核心链路实习项目',
      '订单查询性能优化与支付对账自动化规则引擎重构项目',
      '技术深度版：一个超长的亮点标签名称用来检验窄屏折行'
    ],
    target_version: null,
    before_snapshot: null,
    proposed_payload: {
      label: '技术深度版：一个超长的亮点标签名称用来检验窄屏折行',
      content: `设计并实现支付对账规则引擎，支撑每日自动对账与长链接验证：${LONG_TOKEN}`
    },
    reference_plan_names: [],
    has_next_layer: false,
    status: 'pending',
    decision: null,
    feedback: null,
    error_detail: null,
    applied_entity_id: null
  },
  {
    card_id: 'turn_demo_card_2',
    turn_id: 'turn_demo',
    operation: 'update',
    target_level: 'work_content',
    target_id: 20,
    parent_id: 10,
    path_names: ['星河科技 · 后端开发实习', '支付对账自动化'],
    target_version: '2026-01-01T00:00:00Z',
    before_snapshot: {
      title: '支付对账自动化',
      detailed_record: LONG_DIFF_BEFORE
    },
    proposed_payload: {
      detailed_record: LONG_DIFF_AFTER
    },
    reference_plan_names: [],
    has_next_layer: false,
    status: 'pending',
    decision: null,
    feedback: null,
    error_detail: null,
    applied_entity_id: null
  },
  {
    card_id: 'turn_demo_card_3',
    turn_id: 'turn_demo',
    operation: 'update',
    target_level: 'resume_highlight',
    target_id: 31,
    parent_id: 20,
    path_names: ['星河科技 · 后端开发实习', '订单接口性能优化', '技术深度版'],
    target_version: '2026-01-01T00:00:00Z',
    before_snapshot: {
      label: '技术深度版',
      content: '重构订单查询链路，引入 Redis 二级缓存与热点 Key 预加载，接口 P99 降至 120ms。'
    },
    proposed_payload: {
      content: '重构订单查询链路，引入 Redis 二级缓存与热点 Key 预加载，将订单接口 P99 从 800ms 降至 120ms。'
    },
    reference_plan_names: [],
    has_next_layer: false,
    status: 'pending',
    decision: null,
    feedback: null,
    error_detail: null,
    applied_entity_id: null
  },
  {
    card_id: 'turn_demo_card_4',
    turn_id: 'turn_demo',
    operation: 'delete',
    target_level: 'resume_highlight',
    target_id: 30,
    parent_id: 20,
    path_names: ['星河科技', '内部运维脚本', '精简版'],
    target_version: '2026-01-01T00:00:00Z',
    before_snapshot: {
      label: '精简版',
      content: '维护团队内部发布与巡检脚本，降低日常运维人力成本。'
    },
    proposed_payload: {},
    reference_plan_names: ['2026 秋招后端主投方案', '高并发专项投递简历'],
    has_next_layer: false,
    status: 'pending',
    decision: null,
    feedback: null,
    error_detail: null,
    applied_entity_id: null
  }
]

const conversationDetail = {
  ...conversationSummary,
  events: [
    {
      id: 1,
      seq: 1,
      turn_id: 'turn_demo',
      event_type: 'user_message',
      payload: {
        turn_id: 'turn_demo',
        content: '请为支付对账自动化提炼简历亮点',
        context_refs: [],
        attachments: [
          {
            filename: 'internship-archive-2025.md',
            size_bytes: 260,
            char_count: 196,
            content: `# 星河科技实习笔记\n- 支付对账规则引擎参考链接：${LONG_TOKEN}`
          }
        ]
      },
      created_at: '2026-01-01T00:00:00Z'
    },
    {
      id: 2,
      seq: 2,
      turn_id: 'turn_demo',
      event_type: 'step',
      payload: { turn_id: 'turn_demo', phase: 'tool_result', tool_name: 'read_work_content', tool_call_id: 'tc_1' },
      created_at: '2026-01-01T00:00:01Z'
    },
    {
      id: 3,
      seq: 3,
      turn_id: 'turn_demo',
      event_type: 'text_delta',
      payload: { turn_id: 'turn_demo', delta: '我已整理好提议卡片，请审阅并完成本轮决定。' },
      created_at: '2026-01-01T00:00:02Z'
    },
    {
      id: 4,
      seq: 4,
      turn_id: 'turn_demo',
      event_type: 'proposal',
      payload: demoCards[0],
      created_at: '2026-01-01T00:00:03Z'
    },
    {
      id: 5,
      seq: 5,
      turn_id: 'turn_demo',
      event_type: 'proposal',
      payload: demoCards[1],
      created_at: '2026-01-01T00:00:04Z'
    },
    {
      id: 6,
      seq: 6,
      turn_id: 'turn_demo',
      event_type: 'proposal',
      payload: demoCards[2],
      created_at: '2026-01-01T00:00:05Z'
    },
    {
      id: 7,
      seq: 7,
      turn_id: 'turn_demo',
      event_type: 'proposal',
      payload: demoCards[3],
      created_at: '2026-01-01T00:00:06Z'
    }
  ],
  turns: [{ turn_id: 'turn_demo', settled: false, cards: demoCards }]
}

const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--edge-skip-compat-layer-relaunch'],
  defaultViewport: { width: TIERS[0].width, height: TIERS[0].height }
})

const errors = []
const results = []
const reorderRequests = []
/** 四档宽度的实测数字（交付时回填，不靠记忆） */
const measurements = []

/** 全局只开一个页面：每档宽度前重置 localStorage 与视口 */
const page = await browser.newPage()
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
page.setDefaultTimeout(15000)
page.on('pageerror', (error) => errors.push(error.message))

await page.setRequestInterception(true)
page.on('request', async (request) => {
  const url = new URL(request.url())
  if (!url.pathname.startsWith('/api/')) return request.continue()
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*'
  }
  if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers })

  const json = (body) => request.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) })
  const method = request.method()
  const p = url.pathname

  if (p === '/api/auth/me') return json({ id: 1, email: 'responsive@example.test' })
  if (p === '/api/experience-groups') return json([group, secondGroup])
  if (p === '/api/experience-groups/10/work-contents' && method === 'GET') return json(contents)
  if (p === '/api/experience-groups/10/work-contents/reorder' && method === 'POST') {
    const ids = JSON.parse(request.postData()).work_content_ids
    reorderRequests.push(ids)
    const byId = new Map(contents.map((item) => [item.id, item]))
    contents = ids.map((id) => byId.get(id))
    return json(contents)
  }
  if (/^\/api\/experience-groups\/\d+\/work-contents$/.test(p)) return json([])
  const highlightMatch = p.match(/^\/api\/work-contents\/(\d+)\/resume-descriptions$/)
  if (highlightMatch) return json([{ ...highlight, work_content_id: Number(highlightMatch[1]) }])
  if (p === '/api/resume-plans') return json([plan])
  if (p === '/api/resume-plans/1') return json(planDetail)
  if (p === '/api/resume-plans/1/document') return json(planDocument)
  if (p === '/api/resume-plans/1/archives') return json(planArchives)
  if (p === '/api/resume-plans/1/candidates') return json({ experience_groups: [] })
  if (p === '/api/conversations') return json([conversationSummary])
  if (p === '/api/conversations/model-defaults' && method === 'GET') {
    return json({ provider: 'deepseek', model: 'deepseek-v4.1-flash', configured: true })
  }
  if (p === '/api/conversations/models' && method === 'POST') {
    return json({ models: ['gpt-4o-mini', 'deepseek-chat'] })
  }
  if (p === '/api/conversations/1' && method === 'GET') return json(conversationDetail)
  if (p === '/api/conversations/1/turns/turn_demo/decisions' && method === 'POST') {
    return json({
      conversation_id: 1,
      turn_id: 'turn_demo',
      status: 'idle',
      cards: [
        { ...demoCards[0], status: 'applied', decision: 'confirm', applied_entity_id: 901 },
        { ...demoCards[1], status: 'applied', decision: 'confirm', applied_entity_id: 20 },
        { ...demoCards[2], status: 'applied', decision: 'confirm', applied_entity_id: 31 },
        { ...demoCards[3], status: 'rejected', decision: 'reject' }
      ],
      auto_continued: false,
      next_turn_id: null
    })
  }

  errors.push('未配置测试请求：' + method + ' ' + p)
  return request.respond({ status: 500, headers })
})

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function clickElement(selector) {
  const clicked = await page.evaluate((target) => {
    const el = document.querySelector(target)
    if (!el) return false
    el.scrollIntoView({ block: 'center' })
    el.click()
    return true
  }, selector)
  assert.ok(clicked, `找不到可点击元素：${selector}`)
  await pause(200)
}

const measureOverflow = () =>
  page.evaluate(() => {
    const offenders = []
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('[aria-hidden="true"]')) continue
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      if (rect.right > window.innerWidth + 1 || rect.left < -1) {
        offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(rect.right)}`)
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      clientWidth: document.documentElement.clientWidth,
      offenders: offenders.slice(0, 6)
    }
  })

async function assertNoHorizontalScroll(label) {
  const result = await measureOverflow()
  measurements.push({
    step: label,
    scrollWidth: result.scrollWidth,
    innerWidth: result.innerWidth,
    clientWidth: result.clientWidth
  })
  assert.ok(
    result.scrollWidth <= result.clientWidth,
    `${label}：出现横向滚动（scrollWidth=${result.scrollWidth} > clientWidth=${result.clientWidth}，innerWidth=${result.innerWidth}）；越界元素：${result.offenders.join(' | ') || '无'}`
  )
  return result
}

const canvasContainerWidth = () =>
  page.evaluate(() => {
    const el = document.querySelector('.focus-canvas-wrapper')
    if (!el) return null
    const style = getComputedStyle(el)
    return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  })

const smallTouchTargets = () =>
  page.evaluate(() => {
    const offenders = []
    const buttonSel = 'button, [role="button"], [role="switch"], [role="tab"]'
    const fieldSel = 'input, select, textarea'
    for (const el of document.querySelectorAll(`${buttonSel}, ${fieldSel}`)) {
      if (el.closest('[aria-hidden="true"]') || el.closest('[inert]')) continue
      const rect = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      if (rect.width <= 0 || rect.height <= 0) continue
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue
      const isField = el.matches(fieldSel)
      const tooSmall = isField ? rect.height < 43.5 : rect.width < 43.5 || rect.height < 43.5
      if (tooSmall) {
        const name = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 24)
        offenders.push(`${name} ${Math.round(rect.width)}x${Math.round(rect.height)}`)
      }
    }
    return offenders
  })

async function check(name, run) {
  try {
    await run()
    results.push({ name, passed: true })
    console.log('PASS ' + name)
  } catch (error) {
    results.push({ name, passed: false, message: error.message })
    console.error('FAIL ' + name + ': ' + error.message)
    await page
      .screenshot({ path: path.join(artifacts, 'failure-' + String(results.length).padStart(2, '0') + '.png'), fullPage: true })
      .catch(() => {})
  }
}

/** 窄屏顶栏收敛后先点开菜单抽屉 */
async function openNavDrawerIfNeeded() {
  const menu = await page.$('.app-topbar button[aria-label="打开导航菜单"]')
  if (menu) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await pause(100)
    await menu.click()
    await page.waitForSelector('.app-nav-drawer--open')
    await pause(250)
  }
}

async function clickTopNavModule(label) {
  await openNavDrawerIfNeeded()
  const clicked = await page.evaluate((targetLabel) => {
    const navButtons = [...document.querySelectorAll('nav[aria-label="主导航"] button')]
    const button = navButtons.find((el) => (el.textContent || '').replace(/\s+/g, ' ').trim() === targetLabel)
    if (!button) return false
    button.scrollIntoView({ block: 'center' })
    button.click()
    return true
  }, label)
  assert.ok(clicked, `找不到顶栏主导航按钮「${label}」`)
  await pause(200)
}

async function clickButtonByText(text) {
  const found = await page.evaluate((label) => {
    const button = [...document.querySelectorAll('button')].find((el) => (el.textContent || '').trim().startsWith(label))
    if (!button) return false
    button.scrollIntoView({ block: 'center' })
    button.click()
    return true
  }, text)
  assert.ok(found, `找不到文字为「${text}」的按钮`)
  await pause(150)
}

async function clickButtonByLabel(label) {
  const found = await page.evaluate((name) => {
    const button = [...document.querySelectorAll('button')].find((el) => el.getAttribute('aria-label') === name)
    if (!button) return false
    button.scrollIntoView({ block: 'center' })
    button.click()
    return true
  }, label)
  assert.ok(found, `找不到 aria-label 为「${label}」的按钮`)
  await pause(150)
}

async function goToPlans() {
  await clickTopNavModule('简历方案')
  await page.waitForSelector('.plan-card-grid')
}

async function goToExperiences() {
  await clickTopNavModule('经历内容')
  await page.waitForSelector('.group-card-clickable-area')
}

try {
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem(
      'resume-session',
      JSON.stringify({ token: 'responsive-test', user: { id: 1, email: 'responsive@example.test' } })
    )
  })

  for (const tier of TIERS) {
    const prefix = `${tier.name}`
    contents = buildContents()
    await page.setViewport({ width: tier.width, height: tier.height })
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    const hadStoredConv = await page.evaluate(() => {
      const existed = Boolean(sessionStorage.getItem('resume-active-conversation-id'))
      sessionStorage.clear()
      localStorage.removeItem('resume-personal-model-config')
      return existed
    })
    if (hadStoredConv) {
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    }
    await page.waitForSelector('.conversation-main')
    await pause(200)

    /* ---------------- 0. 对话页首屏与顶栏 / 头像浮窗 ---------------- */
    await check(`${prefix} 对话页默认落地：顶栏导航、历史栏让位、无横向滚动`, async () => {
      await assertNoHorizontalScroll(`${prefix} 对话页`)
      const hasMenuBtn = Boolean(await page.$('.app-topbar button[aria-label="打开导航菜单"]'))
      if (tier.width <= 640) {
        assert.equal(hasMenuBtn, true, `${prefix}：≤640px 应显示顶栏菜单按钮`)
        assert.equal(await page.$('.app-topbar-nav'), null, `${prefix}：≤640px 应隐藏顶栏横向页签`)
        const hiddenHistory = await page.$eval('.conversation-history', (el) => el.getAttribute('aria-hidden'))
        assert.equal(hiddenHistory, 'true', `${prefix}：≤640px 对话历史栏默认应隐藏`)

        // 打开页内对话历史抽屉再关闭（校验抽屉内重命名/删除与列表触控达标）
        await clickButtonByLabel('打开对话历史')
        await page.waitForSelector('.conversation-history--drawer-open')
        await pause(250)
        await assertNoHorizontalScroll(`${prefix} 对话历史抽屉`)
        if (tier.width <= 1024) {
          const drawerSmall = await smallTouchTargets()
          assert.deepEqual(drawerSmall, [], `${prefix} 对话历史抽屉内不达 44×44 的元素：${drawerSmall.join(' | ')}`)
        }
        await page.screenshot({ path: path.join(artifacts, `${prefix}-00a-history-drawer.png`), fullPage: false })
        await clickButtonByLabel('关闭对话历史')
        await pause(250)
      } else {
        assert.equal(hasMenuBtn, false, `${prefix}：>640px 不应出现顶栏菜单按钮`)
        assert.ok(await page.$('.app-topbar-nav'), `${prefix}：>640px 应展示顶栏页签导航`)
        const historyBox = await page.$eval('.conversation-history', (el) => {
          const rect = el.getBoundingClientRect()
          return { width: rect.width, height: rect.height }
        })
        assert.ok(historyBox.width >= 240, `${prefix}：桌面对话历史栏应展开（实测宽 ${Math.round(historyBox.width)}px）`)
      }

      if (tier.width <= 1024) {
        const small = await smallTouchTargets()
        assert.deepEqual(small, [], `${prefix} 对话页不达 44×44 的可见交互元素：${small.join(' | ')}`)
      }
      await page.screenshot({ path: path.join(artifacts, `${prefix}-00-conversation.png`), fullPage: true })
    })

    await check(`${prefix} 顶栏头像浮窗：不越界、主题开关不重复文案、触控达标`, async () => {
      try {
        await clickButtonByLabel('账号与设置')
        await page.waitForSelector('.app-user-popover')
        await pause(150)
        await assertNoHorizontalScroll(`${prefix} 头像浮窗`)
        const popRect = await page.$eval('.app-user-popover', (el) => {
          const r = el.getBoundingClientRect()
          return { left: r.left, right: r.right, width: r.width }
        })
        assert.ok(popRect.left >= -1 && popRect.right <= tier.width + 1, `头像浮窗越界：${JSON.stringify(popRect)}`)

        const themeLabels = await page.$$eval('.app-user-popover-theme', (els) =>
          els.map((el) => (el.textContent || '').match(/深色模式/g)?.length ?? 0)
        )
        assert.deepEqual(themeLabels, [1], '深色模式文案不得重复')

        if (tier.width <= 1024) {
          const small = await smallTouchTargets()
          assert.deepEqual(small, [], `${prefix} 头像浮窗展开时不达 44×44 的元素：${small.join(' | ')}`)
        }
        if (tier.width === 1440) {
          await page.screenshot({ path: path.join(artifacts, `${prefix}-00b-user-popover-light.png`), fullPage: false })
          await clickElement('.app-user-popover [role="switch"][aria-label="深色模式"]')
          await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
          await pause(150)
          await page.screenshot({ path: path.join(artifacts, `${prefix}-00c-user-popover-dark.png`), fullPage: false })
          await clickElement('.app-user-popover [role="switch"][aria-label="深色模式"]')
          await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
        }
      } finally {
        await page.keyboard.press('Escape')
        await pause(150)
      }
    })

    await check(`${prefix} 个人模型设置弹窗：不越界、无横向滚动、触控达标`, async () => {
      try {
        await clickButtonByLabel('账号与设置')
        await page.waitForSelector('.app-user-popover')
        await page.evaluate(() => {
          const item = [...document.querySelectorAll('.app-user-popover [role="menuitem"]')].find(
            (el) => (el.textContent || '').trim() === '设置'
          )
          item?.click()
        })
        await page.waitForSelector('[aria-label="个人模型设置"]')
        await pause(150)
        await assertNoHorizontalScroll(`${prefix} 个人模型设置弹窗`)

        const modalRect = await page.$eval('[aria-label="个人模型设置"]', (el) => {
          const r = el.getBoundingClientRect()
          return { left: r.left, right: r.right, width: r.width }
        })
        assert.ok(
          modalRect.left >= -1 && modalRect.right <= tier.width + 1,
          `个人模型弹窗越界：${JSON.stringify(modalRect)}`
        )

        if (tier.width <= 1024) {
          const small = await smallTouchTargets()
          assert.deepEqual(small, [], `${prefix} 个人模型弹窗内不达 44×44 的元素：${small.join(' | ')}`)
        }

        if (tier.width === 390 || tier.width === 1440) {
          await page.screenshot({
            path: path.join(artifacts, `${prefix}-00j-model-settings-light.png`),
            fullPage: false
          })
        }
        if (tier.width === 1440) {
          await clickButtonByText('取消')
          await page.waitForFunction(() => !document.querySelector('[aria-label="个人模型设置"]'))
          await clickButtonByLabel('账号与设置')
          await page.waitForSelector('.app-user-popover')
          await clickElement('.app-user-popover [role="switch"][aria-label="深色模式"]')
          await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
          await page.evaluate(() => {
            const item = [...document.querySelectorAll('.app-user-popover [role="menuitem"]')].find(
              (el) => (el.textContent || '').trim() === '设置'
            )
            item?.click()
          })
          await page.waitForSelector('[aria-label="个人模型设置"]')
          await pause(150)
          await page.screenshot({
            path: path.join(artifacts, `${prefix}-00k-model-settings-dark.png`),
            fullPage: false
          })
          await clickButtonByText('取消')
          await page.waitForFunction(() => !document.querySelector('[aria-label="个人模型设置"]'))
          await clickButtonByLabel('账号与设置')
          await page.waitForSelector('.app-user-popover')
          await clickElement('.app-user-popover [role="switch"][aria-label="深色模式"]')
          await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
          await page.keyboard.press('Escape')
          await pause(100)
        } else {
          await clickButtonByText('取消')
          await page.waitForFunction(() => !document.querySelector('[aria-label="个人模型设置"]'))
        }
      } finally {
        await page.keyboard.press('Escape')
        await pause(100)
      }
    })

    await check(`${prefix} 输入框「+」菜单、三层可折叠经历树与快捷任务：禁止手动拖拽、不越界、触控达标`, async () => {
      const resizeMode = await page.$eval('.conversation-composer-field textarea', (el) => getComputedStyle(el).resize)
      assert.equal(resizeMode, 'none', `${prefix}：对话输入框必须禁止手动拖拽缩放（resize=none）`)

      // 1. 打开左下「+」收纳菜单，验证包含「上传纯文本文件」、不越界与触控达标
      await clickButtonByLabel('添加到上下文')
      await page.waitForSelector('.conversation-add-popover')
      await pause(120)
      const addMenuTexts = await page.$$eval('.conversation-add-popover [role="menuitem"]', (els) =>
        els.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      )
      assert.ok(
        addMenuTexts[0]?.includes('上传纯文本文件'),
        `${prefix}：「+」菜单首项应为「上传纯文本文件」，实际：${JSON.stringify(addMenuTexts)}`
      )
      await assertNoHorizontalScroll(`${prefix} 左下 + 收纳菜单`)
      if (tier.width <= 1024) {
        const addSmall = await smallTouchTargets()
        assert.deepEqual(addSmall, [], `${prefix} + 收纳菜单打开时不达 44×44 的元素：${addSmall.join(' | ')}`)
      }

      // 2. 点击「引用经历」进入三层可折叠树，验证默认折叠
      await page.evaluate(() => {
        const item = [...document.querySelectorAll('.conversation-add-popover [role="menuitem"]')].find((el) =>
          (el.textContent || '').includes('引用经历')
        )
        item?.click()
      })
      await page.waitForSelector('[aria-label="选择引用的经历"]')
      await pause(150)
      await assertNoHorizontalScroll(`${prefix} @ 经历选择器浮层（折叠态）`)
      if (tier.width <= 1024) {
        const small = await smallTouchTargets()
        assert.deepEqual(small, [], `${prefix} @ 选择器默认折叠时不达 44×44 的元素：${small.join(' | ')}`)
      }

      assert.equal(
        await page.$('.conversation-picker-item.is-child'),
        null,
        `${prefix}：无搜索词时工作内容默认应处于折叠态`
      )
      assert.equal(
        await page.$('.conversation-picker-item.is-grandchild'),
        null,
        `${prefix}：无搜索词时三级简历亮点默认应处于折叠态`
      )

      // 3. 点击顶层分组展开箭头，验证物理隔离（不误选分组）且展开工作内容
      await clickElement('.conversation-tree-row.is-group .conversation-tree-toggle')
      await page.waitForSelector('.conversation-picker-item.is-child')
      await pause(120)
      assert.equal(
        await page.$('.conversation-selected-refs'),
        null,
        `${prefix}：点击分组展开箭头不得误触发选中分组`
      )
      assert.equal(
        await page.$('.conversation-picker-item.is-grandchild'),
        null,
        `${prefix}：仅展开分组时三级简历亮点仍应保持折叠`
      )

      // 4. 点击工作内容展开箭头，验证展开三级亮点且不误选工作内容，校验触控与横向溢出
      await clickElement('.conversation-tree-row.is-child .conversation-tree-toggle')
      await page.waitForSelector('.conversation-picker-item.is-grandchild')
      await pause(120)
      assert.equal(
        await page.$('.conversation-selected-refs'),
        null,
        `${prefix}：点击工作内容展开箭头不得误触发选中工作内容`
      )
      await assertNoHorizontalScroll(`${prefix} @ 经历选择器浮层（三层展开态）`)
      if (tier.width <= 1024) {
        const expandedSmall = await smallTouchTargets()
        assert.deepEqual(
          expandedSmall,
          [],
          `${prefix} @ 选择器三层展开时不达 44×44 的元素：${expandedSmall.join(' | ')}`
        )
      }

      // 5. 点击选中三级简历亮点
      await clickElement('.conversation-picker-item.is-grandchild')
      await page.waitForSelector('.conversation-selected-refs .conversation-context-chip')
      await pause(120)
      await assertNoHorizontalScroll(`${prefix} 选中 @ 三级简历亮点标签`)
      if (tier.width <= 1024) {
        const small = await smallTouchTargets()
        assert.deepEqual(small, [], `${prefix} @ 标签展示时不达 44×44 的元素：${small.join(' | ')}`)
      }
      if (tier.width === 390 || tier.width === 1440) {
        await page.screenshot({ path: path.join(artifacts, `${prefix}-00i-context-chip.png`), fullPage: false })
      }
      await clickElement('.conversation-context-chip-remove')
      await pause(100)

      // 6. 通过左下「+」收纳菜单打开「快捷任务」
      await clickButtonByLabel('添加到上下文')
      await page.waitForSelector('.conversation-add-popover')
      await pause(100)
      await page.evaluate(() => {
        const item = [...document.querySelectorAll('.conversation-add-popover [role="menuitem"]')].find((el) =>
          (el.textContent || '').includes('快捷任务')
        )
        item?.click()
      })
      await page.waitForSelector('[aria-label="快捷任务提示"]')
      await pause(150)
      const slashMenuTexts = await page.$$eval('[aria-label="快捷任务提示"] [role="menuitem"]', (els) =>
        els.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      )
      assert.ok(
        slashMenuTexts[0]?.includes('导入已有经历资料'),
        `${prefix}：快捷任务首项应为「导入已有经历资料」，实际：${JSON.stringify(slashMenuTexts)}`
      )
      await assertNoHorizontalScroll(`${prefix} / 快捷任务菜单`)
      if (tier.width <= 1024) {
        const slashSmall = await smallTouchTargets()
        assert.deepEqual(slashSmall, [], `${prefix} / 快捷任务菜单内不达 44×44 的元素：${slashSmall.join(' | ')}`)
      }
      const baseHeight = await page.$eval('.conversation-composer-field textarea', (el) => el.getBoundingClientRect().height)
      await clickElement('.conversation-picker-item.is-slash')
      await pause(100)
      const draftVal = await page.$eval('.conversation-composer-field textarea', (el) => el.value)
      assert.ok(draftVal.length > 0, `${prefix}：点击 / 快捷任务应填入任务引导文本`)
      const longMultiline = Array.from({ length: 10 }, (_, idx) => `第 ${idx + 1} 行回忆细节`).join('\n')
      await page.$eval('.conversation-composer-field textarea', (el, text) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set
        setter?.call(el, text)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }, longMultiline)
      await pause(80)
      const grownHeight = await page.$eval('.conversation-composer-field textarea', (el) => el.getBoundingClientRect().height)
      assert.ok(grownHeight > baseHeight && grownHeight <= 222, `${prefix}：多行输入后高度应自动增长并受上限约束（base=${Math.round(baseHeight)}, grown=${Math.round(grownHeight)}）`)
      await page.$eval('.conversation-composer-field textarea', (el) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set
        setter?.call(el, '')
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })

      // 7. 检查紧邻「+」右侧的轻量模型胶囊浮层与「配置 API Key 与模型」跳转
      await clickElement('.conversation-model-trigger')
      await page.waitForSelector('[aria-label="选择对话模型"]')
      await pause(150)
      await assertNoHorizontalScroll(`${prefix} 对话模型选择器浮层`)
      if (tier.width <= 1024) {
        const modelSmall = await smallTouchTargets()
        assert.deepEqual(modelSmall, [], `${prefix} 模型选择器浮层内不达 44×44 的元素：${modelSmall.join(' | ')}`)
      }
      if (tier.width === 390 || tier.width === 1440) {
        await page.screenshot({ path: path.join(artifacts, `${prefix}-00l-model-picker.png`), fullPage: false })
      }
      await clickButtonByText('配置 API Key 与模型')
      await page.waitForSelector('[aria-label="个人模型设置"]')
      await pause(120)
      await assertNoHorizontalScroll(`${prefix} 模型选择器跳转至个人模型设置弹窗`)
      await clickButtonByText('取消')
      await page.waitForFunction(() => !document.querySelector('[aria-label="个人模型设置"]'))
    })

    await check(`${prefix} 长路径只读确认卡片：不越界、无横向滚动、触控达标`, async () => {
      if (tier.width <= 640) {
        await clickButtonByLabel('打开对话历史')
        await page.waitForSelector('.conversation-history--drawer-open')
        await pause(200)
      }
      await clickElement('.conversation-history-item')
      await page.waitForSelector('.cc-card')
      await pause(200)
      await assertNoHorizontalScroll(`${prefix} 长路径确认卡片`)
      const cardBoxes = await page.$eval('.cc-card', (el) => {
        const pathEl = el.querySelector('.cc-card-path')
        const bodyEl = el.querySelector('.cc-card-body')
        return {
          cardOverflow: el.scrollWidth > el.clientWidth + 1,
          pathOverflow: pathEl ? pathEl.scrollWidth > pathEl.clientWidth + 1 : false,
          bodyOverflow: bodyEl ? bodyEl.scrollWidth > bodyEl.clientWidth + 1 : false
        }
      })
      assert.equal(cardBoxes.cardOverflow, false, `${prefix} 确认卡片自身内容横向溢出`)
      assert.equal(cardBoxes.pathOverflow, false, `${prefix} 确认卡片头部路径横向溢出`)
      assert.equal(cardBoxes.bodyOverflow, false, `${prefix} 确认卡片正文横向溢出`)

      if (tier.width <= 1024) {
        const small = await smallTouchTargets()
        assert.deepEqual(small, [], `${prefix} 确认卡片内不达 44×44 的元素：${small.join(' | ')}`)
      }
      // 校验历史消息纯文本附件卡片默认折叠、展开查看无横向溢出且触控达标
      assert.ok(await page.$('.cc-user-attachment'), `${prefix}：历史用户消息应渲染纯文本附件折叠卡片`)
      assert.equal(await page.$('.cc-user-attachment-body'), null, `${prefix}：历史纯文本附件默认应折叠`)
      await clickElement('.cc-user-attachment-toggle')
      await page.waitForSelector('.cc-user-attachment-body')
      await pause(120)
      await assertNoHorizontalScroll(`${prefix} 历史纯文本附件展开查看`)
      if (tier.width <= 1024) {
        const attSmall = await smallTouchTargets()
        assert.deepEqual(attSmall, [], `${prefix} 历史纯文本附件展开时不达 44×44 的元素：${attSmall.join(' | ')}`)
      }
      await clickElement('.cc-user-attachment-toggle')
      await pause(80)
      await page.screenshot({ path: path.join(artifacts, `${prefix}-00d-confirm-card.png`), fullPage: true })

      // 翻到第 2 张：修改具体工作内容 Diff 卡片（校验左右/单列对照、折叠展开、无横向溢出）
      await clickButtonByLabel('下一张卡片')
      await page.waitForSelector('.cc-diff')
      await pause(200)
      await assertNoHorizontalScroll(`${prefix} 修改工作内容 Diff（折叠态）`)
      if (tier.width <= 640) {
        assert.ok(await page.$('.cc-diff--stacked'), `${prefix}：≤640px 应切换为单列上下对照`)
      } else {
        assert.ok(await page.$('.cc-diff--sbs'), `${prefix}：>640px 应展示双栏左右对照`)
      }
      await page.screenshot({ path: path.join(artifacts, `${prefix}-00f-edit-diff-collapsed.png`), fullPage: true })

      const gapBtn = await page.$('.cc-gap')
      assert.ok(gapBtn, `${prefix}：长段修改 Diff 应折叠未改动区间为「展开未改动内容」`)
      await clickElement('.cc-gap')
      await page.waitForSelector('.cc-diff-reset')
      await pause(150)
      await assertNoHorizontalScroll(`${prefix} 修改工作内容 Diff（展开态）`)
      if (tier.width <= 1024) {
        const small = await smallTouchTargets()
        assert.deepEqual(small, [], `${prefix} 展开 Diff 后不达 44×44 的元素：${small.join(' | ')}`)
      }
      await page.screenshot({ path: path.join(artifacts, `${prefix}-00g-edit-diff-expanded.png`), fullPage: true })
      await clickElement('.cc-diff-reset')
      await pause(150)

      if (tier.width === 1440) {
        // 深色模式确认 Diff 可读性截图
        await clickButtonByLabel('账号与设置')
        await page.waitForSelector('.app-user-popover')
        await clickElement('.app-user-popover [role="switch"][aria-label="深色模式"]')
        await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
        await page.keyboard.press('Escape')
        await pause(150)
        await page.screenshot({ path: path.join(artifacts, `${prefix}-00h-edit-diff-dark.png`), fullPage: true })
        await clickButtonByLabel('账号与设置')
        await page.waitForSelector('.app-user-popover')
        await clickElement('.app-user-popover [role="switch"][aria-label="深色模式"]')
        await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
        await page.keyboard.press('Escape')
        await pause(150)

        // 切回第 1 张，依次选定全部 4 张卡片并提交看摘要行
        await clickButtonByLabel('上一张卡片')
        await pause(100)
        await clickElement('.cc-card-actions .cc-decision-btn--confirm')
        await pause(100)
        await clickElement('.cc-card-actions .cc-decision-btn--confirm')
        await pause(100)
        await clickElement('.cc-card-actions .cc-decision-btn--confirm')
        await pause(100)
        await clickElement('.cc-card-actions .cc-decision-btn--reject')
        await pause(100)
        await clickElement('.cc-round-submit')
        await page.waitForSelector('.cc-committed-list')
        await pause(150)
        await page.screenshot({ path: path.join(artifacts, `${prefix}-00e-confirm-summary.png`), fullPage: true })
      }
    })

    /* ---------------- 1. 经历列表（顶栏切出后全宽无历史栏） ---------------- */
    await check(`${prefix} 经历列表：全宽无历史栏，不左右滑，卡片不越界`, async () => {
      await goToExperiences()
      await pause(200)
      assert.equal(await page.$('.conversation-history'), null, '切到经历内容后左侧不应渲染对话历史栏')
      await assertNoHorizontalScroll(`${prefix} 经历列表`)
      const card = await page.$eval('.experience-group-card', (el) => el.getBoundingClientRect().right)
      assert.ok(card <= tier.width + 1, `卡片右沿 ${Math.round(card)} 超出视口 ${tier.width}`)
      await page.screenshot({ path: path.join(artifacts, `${prefix}-01-experiences.png`), fullPage: true })
    })

    /* ---------------- 2. 经历画布 ---------------- */
    await check(`${prefix} 经历画布：不左右滑，正文列 ≥ 320`, async () => {
      await clickElement('.group-card-clickable-area')
      await page.waitForSelector('.work-content-card')
      await pause(250)
      await assertNoHorizontalScroll(`${prefix} 经历画布`)
      const main = await page.$eval('.focus-canvas-main-col', (el) => el.getBoundingClientRect().width)
      assert.ok(main >= 320, `正文列只有 ${Math.round(main)}px，小于 320`)
      measurements.push({ step: `${prefix} 经历画布正文列宽`, mainColumnWidth: Math.round(main) })
      const card = await page.$eval('.work-content-card', (el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth
      }))
      assert.ok(
        card.scrollWidth <= card.clientWidth + 1,
        `工作内容卡片内容宽 ${card.scrollWidth} 超出自身 ${card.clientWidth}（长串没断行）`
      )
      await page.screenshot({ path: path.join(artifacts, `${prefix}-02-canvas.png`), fullPage: true })
    })

    await check(`${prefix} 大纲栏：窄屏插到正文中间，宽屏右侧伴随`, async () => {
      const containerWidth = await canvasContainerWidth()
      const layout = await page.$eval('.focus-canvas-layout', (el) => getComputedStyle(el).flexDirection)
      const side = await page.$('.focus-canvas-side-col')
      const inline = await page.$('.focus-canvas-inline-nav')
      if (containerWidth < 1024) {
        assert.equal(side, null, `${prefix}：内容区 ${Math.round(containerWidth)}px（<1024）不该再渲染右侧伴随栏`)
        assert.ok(inline, `${prefix}：窄屏应把大纲插到正文中间`)
        const order = await page.evaluate(() => {
          const top = (sel) => {
            const el = document.querySelector(sel)
            return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null
          }
          return {
            overview: top('.overview-card'),
            outline: top('.focus-canvas-inline-nav'),
            workSection: top('.focus-work-contents-section')
          }
        })
        assert.ok(
          order.overview !== null && order.outline !== null && order.workSection !== null,
          `找不到概览 / 大纲 / 工作内容中的一个：${JSON.stringify(order)}`
        )
        assert.ok(
          order.overview < order.outline && order.outline < order.workSection,
          `大纲应插在经历概况与具体工作内容之间，实际顺序：${JSON.stringify(order)}`
        )
      } else {
        assert.ok(side, `${prefix}：宽屏应保留右侧伴随栏`)
        assert.equal(inline, null, `${prefix}：宽屏不该再插一份正文内大纲`)
        assert.equal(layout, 'row', `${prefix}：桌面应保持左右双栏`)
        const bodyWidth = await page.$eval('.focus-canvas-main-col', (el) => el.getBoundingClientRect().width)
        const sideWidth = await page.$eval('.focus-canvas-side-col', (el) => el.getBoundingClientRect().width)
        assert.ok(sideWidth < bodyWidth, `${prefix}：大纲栏不该比正文还宽`)
      }
    })

    await check(`${prefix} 排序入口：手机上给上下移按钮，桌面只有拖拽手柄`, async () => {
      const moveButton = await page.$('.work-content-card .work-content-move-actions button')
      const handle = await page.$('.work-content-card .work-content-drag-handle')
      const containerWidth = await canvasContainerWidth()
      assert.ok(handle, '拖拽手柄必须始终存在（桌面拖拽保留）')
      const display = await page.$eval('.work-content-card .work-content-move-actions', (el) => getComputedStyle(el).display)
      if (containerWidth < 640) {
        assert.ok(moveButton, `${prefix}：内容区 ${Math.round(containerWidth)}px（<640）时必须能用按钮排序`)
        const box = await (await page.$('.work-content-card .work-content-move-actions button')).boundingBox()
        assert.ok(box && box.width >= 44 && box.height >= 44, `${prefix}：上移按钮 ${JSON.stringify(box)} 小于 44×44`)
        const before = await page.$$eval('.work-content-card', (els) => els.map((el) => el.id))
        await pause(400)
        await clickElement('.work-content-card .work-content-move-actions button[aria-label="下移工作内容"]')
        await page.waitForFunction(
          (expected) => [...document.querySelectorAll('.work-content-card')].map((el) => el.id).join() === expected,
          { timeout: 5000 },
          [before[1], before[0], ...before.slice(2)].join()
        )
        assert.deepEqual(reorderRequests.at(-1), contents.map((item) => item.id), '排序请求必须带着完整的新顺序')
      } else {
        assert.equal(display, 'none', `${prefix}：内容区 ${Math.round(containerWidth)}px（≥640）时不该显示排序按钮（拖拽已够用）`)
      }
    })

    await check(`${prefix} 简历亮点抽屉：不越界、版本行不撑破、铅笔常显`, async () => {
      try {
        await clickElement('#work-content-20 .resume-desc-trigger-btn')
        await page.waitForSelector('.resume-drawer-panel')
        await page.waitForSelector('.resume-version-card')
        await pause(200)
        await assertNoHorizontalScroll(`${prefix} 亮点抽屉`)
        const panel = await page.$eval('.resume-drawer-panel', (el) => {
          const rect = el.getBoundingClientRect()
          return { left: rect.left, right: rect.right, width: rect.width }
        })
        assert.ok(panel.right <= tier.width + 1 && panel.left >= -1, `抽屉面板越界：${JSON.stringify(panel)}`)
        const row = await page.$eval('.resume-version-card-header', (el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))
        assert.ok(row.scrollWidth <= row.clientWidth + 1, `版本行内容宽 ${row.scrollWidth} 超出自身 ${row.clientWidth}`)
        if (tier.width <= 1024) {
          const pencil = await page.$eval('.edit-pencil-icon', (el) => Number(getComputedStyle(el).opacity))
          assert.equal(pencil, 1, `${prefix}：窄屏不该靠悬停才显示改名铅笔`)
        }
        await page.screenshot({ path: path.join(artifacts, `${prefix}-03-drawer.png`), fullPage: true })
      } finally {
        await page.keyboard.press('Escape')
        await pause(250)
        if (await page.$('.resume-drawer-panel')) {
          await clickButtonByLabel('关闭抽屉').catch(() => {})
        }
        await page.waitForFunction(() => !document.querySelector('.resume-drawer-panel'), { timeout: 5000 }).catch(() => {})
        await pause(150)
      }
    })

    /* ---------------- 3. 方案列表 + 方案编辑器 ---------------- */
    await check(`${prefix} 简历方案列表：不左右滑`, async () => {
      await goToPlans()
      await pause(250)
      assert.equal(await page.$('.conversation-history'), null, '切到简历方案后左侧不应渲染对话历史栏')
      await assertNoHorizontalScroll(`${prefix} 简历方案列表`)
      await page.screenshot({ path: path.join(artifacts, `${prefix}-04-plans.png`), fullPage: true })
    })

    await check(`${prefix} 方案编辑器：不左右滑，条目行不撑破`, async () => {
      await clickElement('.plan-card-clickable-area')
      await page.waitForSelector('.plan-block-card')
      await pause(250)
      await assertNoHorizontalScroll(`${prefix} 方案编辑器`)
      const row = await page.$eval('.plan-item-row', (el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))
      assert.ok(row.scrollWidth <= row.clientWidth + 1, `条目行内容宽 ${row.scrollWidth} 超出自身 ${row.clientWidth}`)
      if (tier.width <= 1024) {
        const small = await smallTouchTargets()
        assert.deepEqual(small, [], `方案编辑器里不达 44×44 的可见交互元素：${small.join(' | ')}`)
      }
      await page.screenshot({ path: path.join(artifacts, `${prefix}-05-plan-editor.png`), fullPage: true })
    })

    await check(`${prefix} 历史版本面板：窄屏浮层不越界，宽屏并排一栏`, async () => {
      await clickButtonByLabel('历史版本')
      await page.waitForSelector('.plan-history-panel')
      await pause(250)
      await assertNoHorizontalScroll(`${prefix} 历史版本面板`)
      const panel = await page.$eval('.plan-history-panel', (el) => {
        const rect = el.getBoundingClientRect()
        return { position: getComputedStyle(el).position, width: rect.width, right: rect.right, height: rect.height }
      })
      if (tier.width <= 1024) {
        assert.notEqual(panel.position, 'sticky', `${prefix}：窄屏历史版本应改成滑出浮层`)
        assert.ok(panel.right <= tier.width + 1, `历史版本浮层右沿 ${Math.round(panel.right)} 越界`)
      } else {
        assert.equal(panel.position, 'sticky', `${prefix}：桌面历史版本应与编排区并排`)
      }
      await page.screenshot({ path: path.join(artifacts, `${prefix}-06-plan-history.png`), fullPage: true })
    })

    await check(`${prefix} 文稿预览：长串不撑破`, async () => {
      await clickButtonByText('预览')
      await page.waitForSelector('.plan-document-view')
      await pause(250)
      await assertNoHorizontalScroll(`${prefix} 文稿预览`)
      const view = await page.$eval('.plan-document-view', (el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))
      assert.ok(view.scrollWidth <= view.clientWidth + 1, `预览内容宽 ${view.scrollWidth} 超出自身 ${view.clientWidth}`)
      await page.screenshot({ path: path.join(artifacts, `${prefix}-07-preview.png`), fullPage: true })
      await clickButtonByText('返回编排')
      await pause(200)
    })

    /* ---------------- 3.5 弹窗 ---------------- */
    await check(`${prefix} 新建经历弹窗：贴边不溢出`, async () => {
      await goToExperiences()
      try {
        await clickButtonByText('新建经历分组')
        await page.waitForSelector('.modal__dialog')
        await pause(300)
        await assertNoHorizontalScroll(`${prefix} 新建经历弹窗`)
        const dialog = await page.$eval('.modal__dialog', (el) => {
          const rect = el.getBoundingClientRect()
          return { left: rect.left, right: rect.right, width: rect.width }
        })
        assert.ok(
          dialog.left >= -1 && dialog.right <= tier.width + 1,
          `弹窗越界：${JSON.stringify(dialog)}（视口 ${tier.width}）`
        )
        if (tier.width <= 1024) {
          const small = await smallTouchTargets()
          assert.deepEqual(small, [], `弹窗打开时不达 44×44 的可见交互元素：${small.join(' | ')}`)
        }
        await page.screenshot({ path: path.join(artifacts, `${prefix}-09-modal.png`), fullPage: false })
      } finally {
        await page.keyboard.press('Escape')
        await pause(250)
        if (await page.$('.modal__dialog')) {
          await clickButtonByLabel('关闭弹窗').catch(() => {})
        }
        await page.waitForFunction(() => !document.querySelector('.modal__dialog'), { timeout: 5000 }).catch(() => {})
        await pause(150)
      }
    })

    /* ---------------- 4. 手指尺寸（三档窄屏都要） ---------------- */
    if (tier.width <= 1024) {
      await check(`${prefix} 触控目标：可见交互元素不小于 44×44`, async () => {
        const small = await smallTouchTargets()
        assert.deepEqual(small, [], `小于 44×44 的可见交互元素：${small.join(' | ')}`)
      })

      await check(`${prefix} 抽屉内的触控目标也达标`, async () => {
        try {
          await goToExperiences()
          await clickElement('.group-card-clickable-area')
          await page.waitForSelector('.work-content-card')
          await clickElement('#work-content-20 .resume-desc-trigger-btn')
          await page.waitForSelector('.resume-version-card')
          await pause(200)
          const small = await smallTouchTargets()
          assert.deepEqual(small, [], `抽屉内小于 44×44 的可见交互元素：${small.join(' | ')}`)
        } finally {
          await page.keyboard.press('Escape')
          await pause(250)
          if (await page.$('.resume-drawer-panel')) {
            await clickButtonByLabel('关闭抽屉').catch(() => {})
          }
          await page.waitForFunction(() => !document.querySelector('.resume-drawer-panel'), { timeout: 5000 }).catch(() => {})
          await pause(150)
        }
      })
    }

    /* ---------------- 5. 页面高度：底部内容可达 ---------------- */
    if (tier.width <= 640) {
      await check(`${prefix} 页面高度：底部内容可达（画布页可滚到底）`, async () => {
        await goToExperiences()
        await clickElement('.group-card-clickable-area')
        await page.waitForSelector('.work-content-card')
        await pause(200)
        const reachable = await page.evaluate(async () => {
          window.scrollTo(0, document.documentElement.scrollHeight)
          await new Promise((resolve) => setTimeout(resolve, 200))
          const addButton = document.querySelector('.add-content-dashed-btn')
          if (!addButton) return { ok: false, reason: '找不到底部「添加具体工作内容」按钮' }
          const rect = addButton.getBoundingClientRect()
          return { ok: rect.bottom <= window.innerHeight + 1 && rect.top >= -1, rect: { top: rect.top, bottom: rect.bottom }, innerHeight: window.innerHeight }
        })
        assert.ok(reachable.ok, `画布底部的「添加具体工作内容」滚到底也够不到：${JSON.stringify(reachable)}`)
        await page.screenshot({ path: path.join(artifacts, `${prefix}-08-bottom.png`), fullPage: false })
      })
    }

    await check(`${prefix} 无浏览器运行错误`, async () => assert.deepEqual(errors, []))
  }
} finally {
  await writeFile(
    path.join(artifacts, 'results.json'),
    JSON.stringify(
      { baseUrl, browser: await browser.version(), tiers: TIERS, results, measurements, errors, reorderRequests },
      null,
      2
    )
  )
  await browser.close()
  if (devServer) await devServer.close()
}

const failed = results.filter((result) => !result.passed)
if (failed.length) {
  console.error(`响应式验收失败 ${failed.length} 项：` + path.join(artifacts, 'results.json'))
  process.exitCode = 1
} else {
  console.log(`响应式验收通过（${TIERS.length} 档宽度）：` + path.join(artifacts, 'results.json'))
}

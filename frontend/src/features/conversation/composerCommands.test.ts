import { describe, expect, it } from 'vitest'
import type { ConfirmationCardPayload } from '../../api'
import {
  SLASH_TASK_PROMPTS,
  applySlashPrompt,
  detectComposerTrigger,
  filterExperienceTree,
  filterSlashPrompts,
  removeTriggerToken
} from './composerCommands'
import {
  deriveConversationContextTags,
  type ConversationTurnState,
  type ExperienceContextGroupNode
} from './conversationState'

describe('composerCommands `@` 与 `/` 触发与上下文推导纯函数', () => {
  it('在行首或空白后识别 @ 与 / 触发词，不误伤邮箱和 URL', () => {
    expect(detectComposerTrigger('@', 1)).toEqual({
      mode: 'mention',
      query: '',
      start: 0,
      end: 1
    })
    expect(detectComposerTrigger('整理 @支付', 6)).toEqual({
      mode: 'mention',
      query: '支付',
      start: 3,
      end: 6
    })
    expect(detectComposerTrigger('/亮点', 3)).toEqual({
      mode: 'slash',
      query: '亮点',
      start: 0,
      end: 3
    })
    expect(detectComposerTrigger('user@example.com', 16)).toBeNull()
    expect(detectComposerTrigger('https://example.com/a', 21)).toBeNull()
  })

  it('removeTriggerToken 与 applySlashPrompt 正确保留或替换输入上下文', () => {
    expect(removeTriggerToken('帮我整理 @支付 这段', 5, 8)).toBe('帮我整理 这段')
    expect(removeTriggerToken('@支付 帮我看看', 0, 3)).toBe('帮我看看')

    const prompt = SLASH_TASK_PROMPTS[0].prompt
    expect(applySlashPrompt('/亮点', prompt, { start: 0, end: 3 })).toBe(prompt)
    expect(applySlashPrompt('补充背景 /', prompt, { start: 5, end: 6 })).toBe(
      `补充背景 ${prompt}`
    )
    expect(applySlashPrompt('已有说明', prompt, null)).toBe(`${prompt}\n已有说明`)
  })

  it('SLASH_TASK_PROMPTS 首位为「导入已有经历资料」且支持按关键词筛选', () => {
    expect(SLASH_TASK_PROMPTS[0]).toMatchObject({
      id: 'import',
      title: '导入已有经历资料'
    })
    expect(SLASH_TASK_PROMPTS[0].description).toContain('.md / .txt')
    expect(SLASH_TASK_PROMPTS[0].prompt).toContain('查重')

    expect(filterSlashPrompts('导入').map((item) => item.id)).toEqual(['import'])
    expect(filterSlashPrompts('import').map((item) => item.id)).toEqual(['import'])
    expect(filterSlashPrompts('纯文本').map((item) => item.id)).toEqual(['import'])
  })

  it('filterExperienceTree 支持按分组名、工作内容标题与简历亮点标签三层过滤', () => {
    const tree: ExperienceContextGroupNode[] = [
      {
        id: 1,
        name: '星河科技 · 后端开发实习',
        workContents: [
          {
            id: 10,
            title: '支付对账自动化',
            highlights: [
              { id: 101, label: '技术深度版' },
              { id: 102, label: '结果导向版' }
            ]
          },
          {
            id: 11,
            title: '订单缓存重构',
            highlights: [{ id: 103, label: '高并发抗压版' }]
          }
        ]
      },
      {
        id: 2,
        name: '校园竞赛项目',
        workContents: [{ id: 20, title: '分布式调度器', highlights: [] }]
      }
    ]

    expect(filterExperienceTree(tree, '对账')).toEqual([
      {
        id: 1,
        name: '星河科技 · 后端开发实习',
        workContents: [
          {
            id: 10,
            title: '支付对账自动化',
            highlights: [
              { id: 101, label: '技术深度版' },
              { id: 102, label: '结果导向版' }
            ]
          }
        ]
      }
    ])
    expect(filterExperienceTree(tree, '抗压')).toEqual([
      {
        id: 1,
        name: '星河科技 · 后端开发实习',
        workContents: [
          {
            id: 11,
            title: '订单缓存重构',
            highlights: [{ id: 103, label: '高并发抗压版' }]
          }
        ]
      }
    ])
    expect(filterExperienceTree(tree, '星河科技')).toEqual([tree[0]])
  })

  it('deriveConversationContextTags 合并 @ 引用（含简历亮点）与提案 path_names 并去重', () => {
    const tree: ExperienceContextGroupNode[] = [
      {
        id: 1,
        name: '星河科技',
        workContents: [
          {
            id: 20,
            title: '支付对账自动化',
            highlights: [{ id: 201, label: '技术深度版' }]
          }
        ]
      }
    ]
    const card: ConfirmationCardPayload = {
      card_id: 'c1',
      turn_id: 'turn_1',
      operation: 'create',
      target_level: 'resume_highlight',
      target_id: null,
      parent_id: 20,
      path_names: ['星河科技', '支付对账自动化', '技术深度版'],
      target_version: null,
      before_snapshot: null,
      proposed_payload: { label: '技术深度版', content: '内容' },
      reference_plan_names: [],
      has_next_layer: false,
      status: 'pending',
      decision: null,
      feedback: null,
      error_detail: null,
      applied_entity_id: null
    }
    const turns: ConversationTurnState[] = [
      {
        turnId: 'turn_1',
        userMessage: {
          content: '帮我提炼亮点',
          contextRefs: [
            { level: 'experience_group', id: 1, name: '星河科技' },
            { level: 'work_content', id: 20, name: '支付对账自动化' }
          ]
        },
        steps: [],
        assistantText: '',
        cards: [card, { ...card, card_id: 'c2', path_names: ['星河科技', '支付对账自动化', '结果导向版'] }],
        settled: false
      }
    ]

    const tags = deriveConversationContextTags(
      turns,
      [
        { level: 'experience_group', id: 1, name: '星河科技' },
        { level: 'resume_highlight', id: 201, name: '技术深度版' }
      ],
      tree
    )

    expect(tags).toEqual([
      { key: 'experience_group:星河科技', label: '星河科技', level: 'experience_group' },
      {
        key: 'work_content:星河科技 › 支付对账自动化',
        label: '星河科技 › 支付对账自动化',
        level: 'work_content'
      },
      {
        key: 'resume_highlight:星河科技 › 支付对账自动化 › 技术深度版',
        label: '星河科技 › 支付对账自动化 › 技术深度版',
        level: 'resume_highlight'
      }
    ])
  })
})

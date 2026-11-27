import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe('api.streamConversationEvents（fetch + ReadableStream SSE 消费）', () => {
  it('携带 Bearer Token、after_seq 与 Last-Event-ID 并发帧解析', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      'id: 2\nevent: step\ndata: {"seq":2,"turn_id":"t1","phase":"tool_call","tool_name":"read_work_content","tool_call_id":"c1"}\n\n',
      'id: 3\nevent: text_delta\ndata: {"seq":3,"turn_id":"t1","delta":"你好"}\n\nid: 4\nevent: turn_end\ndata: {"seq":4,"turn_id":"t1","has_pending_cards":false,"card_count":0}\n\n'
    ]

    let idx = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (idx < chunks.length) {
          controller.enqueue(encoder.encode(chunks[idx++]))
        } else {
          controller.close()
        }
      }
    })

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      })
    )
    globalThis.fetch = fetchMock

    const received: Array<{ seq: number; event_type: string }> = []
    await api.streamConversationEvents('jwt-token', 42, {
      afterSeq: 1,
      onEvent: (frame) => received.push({ seq: frame.seq, event_type: frame.event_type })
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/api/conversations/42/events?after_seq=1')
    const headers = new Headers(init.headers)
    expect(headers.get('Authorization')).toBe('Bearer jwt-token')
    expect(headers.get('Last-Event-ID')).toBe('1')
    expect(received).toEqual([
      { seq: 2, event_type: 'step' },
      { seq: 3, event_type: 'text_delta' },
      { seq: 4, event_type: 'turn_end' }
    ])
  })
})

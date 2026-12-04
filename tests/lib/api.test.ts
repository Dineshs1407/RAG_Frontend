import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createChatThread,
  createKnowledgeBase,
  deleteChatThread,
  formatCreatedAt,
  getKnowledgeBase,
  getTrainingRun,
  listChatMessages,
  listChatThreads,
  listDocuments,
  listKnowledgeBases,
  postChatMessage,
  getLatestTrainingRun,
  startTrain,
  streamChatMessage,
  uploadDocument,
} from '../../src/lib/api'

describe('api client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('fetches knowledge bases', async () => {
    const mockData = [{ id: '1', name: 'Docs' }]
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockData), { status: 200 }),
    )

    const result = await listKnowledgeBases()
    expect(result).toEqual(mockData)
  })

  it('handles string and array error details', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 }),
    )
    await expect(getKnowledgeBase('missing')).rejects.toThrow('Not found')

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: ['err1', 'err2'] }), { status: 422 }),
    )
    await expect(createKnowledgeBase({ name: '', description: '' })).rejects.toThrow('err1, err2')

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('bad', { status: 500 }))
    await expect(listDocuments('kb-1')).rejects.toThrow('Request failed (500)')
  })

  it('handles 204 No Content on deleteChatThread', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(deleteChatThread('t-1')).resolves.toBeUndefined()
  })

  it('covers upload, train, and chat endpoints', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))

    await uploadDocument('kb-1', new File(['hello'], 'a.txt', { type: 'text/plain' }))
    await startTrain('kb-1', {
      chunking_method: 'recursive',
      chunk_size: 512,
      chunk_overlap: 50,
      vector_store: 'qdrant',
      parser: 'layout_ocr',
    })
    await getTrainingRun('run-1')
    await getLatestTrainingRun('kb-1')
    await createChatThread('kb-1')
    await listChatThreads('kb-1')
    await listChatMessages('t-1')
    await postChatMessage('t-1', 'hi')

    expect(fetchSpy).toHaveBeenCalledTimes(8)
  })

  it('returns null when latest training run is missing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 404 }))
    await expect(getLatestTrainingRun('kb-1')).resolves.toBeNull()
  })

  it('streams SSE events in streamChatMessage', async () => {
    const ssePayload = [
      'event: user_message\ndata: {"id":"u1","content":"hi"}\n\n',
      'event: sources\ndata: {"sources":[{"filename":"a.pdf"}]}\n\n',
      'event: token\ndata: {"text":"Hello"}\n\n',
      'event: done\ndata: {"assistant_message":{"id":"a1","content":"Hello"}}\n\n',
      'event: error\ndata: {"detail":"oops"}\n\n',
    ].join('')

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(ssePayload))
        controller.close()
      },
    })

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(stream, { status: 200 }))

    const handlers = {
      onUserMessage: vi.fn(),
      onSources: vi.fn(),
      onToken: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    }

    await streamChatMessage('t-1', 'hi', handlers)

    expect(handlers.onUserMessage).toHaveBeenCalledWith({ id: 'u1', content: 'hi' })
    expect(handlers.onSources).toHaveBeenCalledWith([{ filename: 'a.pdf' }])
    expect(handlers.onToken).toHaveBeenCalledWith('Hello')
    expect(handlers.onDone).toHaveBeenCalledWith({ id: 'a1', content: 'Hello' })
    expect(handlers.onError).toHaveBeenCalledWith('oops')
  })

  it('formats ISO timestamps', () => {
    const formatted = formatCreatedAt('2026-01-15T12:30:00Z')
    expect(formatted).toContain('2026')
  })
})

describe('streamChatMessage edge cases', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('throws the server detail when the stream request fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Thread missing' }), { status: 404 }),
    )
    await expect(
      streamChatMessage('t-1', 'hi', {
        onUserMessage: vi.fn(),
        onSources: vi.fn(),
        onToken: vi.fn(),
        onDone: vi.fn(),
        onError: vi.fn(),
      }),
    ).rejects.toThrow('Thread missing')
  })

  it('falls back to a status message when the failed body is not JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('oops', { status: 500 }))
    await expect(
      streamChatMessage('t-1', 'hi', {
        onUserMessage: vi.fn(),
        onSources: vi.fn(),
        onToken: vi.fn(),
        onDone: vi.fn(),
        onError: vi.fn(),
      }),
    ).rejects.toThrow('Request failed (500)')
  })

  it('reassembles events split across chunks and handles defaults', async () => {
    const parts = [
      'event: token\ndata: {"text":"A',
      '"}\n\nevent: ping\n\n',
      'event: done\ndata: {"id":"a2","content":"raw"}\n\n',
      'event: error\ndata: {}\n\n',
      'event: token\ndata: {}\n\n',
    ]
    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      start(controller) {
        for (const part of parts) controller.enqueue(encoder.encode(part))
        controller.close()
      },
    })
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(stream, { status: 200 }))

    const handlers = {
      onUserMessage: vi.fn(),
      onSources: vi.fn(),
      onToken: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    }
    await streamChatMessage('t-1', 'hi', handlers)

    expect(handlers.onToken).toHaveBeenNthCalledWith(1, 'A')
    expect(handlers.onToken).toHaveBeenNthCalledWith(2, '')
    expect(handlers.onDone).toHaveBeenCalledWith({ id: 'a2', content: 'raw' })
    expect(handlers.onError).toHaveBeenCalledWith('Stream failed')
  })

  it('defaults sources to an empty list when the event omits them', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: sources\ndata: {}\n\n'))
        controller.close()
      },
    })
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(stream, { status: 200 }))

    const handlers = {
      onUserMessage: vi.fn(),
      onSources: vi.fn(),
      onToken: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    }
    await streamChatMessage('t-1', 'hi', handlers)
    expect(handlers.onSources).toHaveBeenCalledWith([])
  })
})

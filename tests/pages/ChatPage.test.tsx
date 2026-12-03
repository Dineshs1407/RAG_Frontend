import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createChatThread,
  deleteChatThread,
  getKnowledgeBase,
  listChatMessages,
  listChatThreads,
  streamChatMessage,
  type ChatMessage,
  type ChatThread,
  type KnowledgeBase,
} from '../../src/lib/api'
import { ChatPage } from '../../src/pages/ChatPage'

vi.mock('../../src/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/api')>()),
  getKnowledgeBase: vi.fn(),
  listChatMessages: vi.fn(),
  listChatThreads: vi.fn(),
  createChatThread: vi.fn(),
  deleteChatThread: vi.fn(),
  streamChatMessage: vi.fn(),
}))

const kb: KnowledgeBase = {
  id: 'kb-1',
  name: 'Product docs',
  description: 'Specs',
  s3_prefix: 'kb-1/',
  tab_color: '#b45309',
  created_at: '2026-01-15T12:30:00Z',
  updated_at: '2026-01-15T12:30:00Z',
}

function thread(id: string, title: string): ChatThread {
  return {
    id,
    knowledge_base_id: 'kb-1',
    title,
    created_at: '2026-01-15T12:30:00Z',
    updated_at: '2026-01-15T12:30:00Z',
  }
}

const userMessage: ChatMessage = {
  id: 'm1',
  thread_id: 't1',
  role: 'user',
  content: 'Hello there',
  created_at: '2026-01-15T12:30:00Z',
}

const assistantMessage: ChatMessage = {
  id: 'm2',
  thread_id: 't1',
  role: 'assistant',
  content: '**Bold** answer',
  created_at: '2026-01-15T12:31:00Z',
  metrics: {
    model_id: 'chat-model',
    embedding_model: 'embed',
    latency_ms: 120,
    ttft_ms: 50,
    prompt_tokens: 10,
    completion_tokens: 20,
    total_tokens: 30,
    retrieved_count: 1,
    top_score: 0.9123,
    avg_score: 0.9123,
    sources: [
      {
        chunk_id: 'c1',
        knowledge_base_id: 'kb-1',
        document_id: 'd1',
        filename: 'a.pdf',
        page: 2,
        chunk_index: 0,
        source_type: 'pdf',
        score: 0.91234,
        text: 'chunk text body',
      },
    ],
    chunking_run_id: null,
  },
}

function renderPage(path = '/knowledge-bases/kb-1/chats/t1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/knowledge-bases/:id/chats/:threadId" element={<ChatPage />} />
        <Route path="/knowledge-bases/:id" element={<p>Detail route</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ChatPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getKnowledgeBase).mockResolvedValue(kb)
    vi.mocked(listChatMessages).mockResolvedValue([userMessage, assistantMessage])
    vi.mocked(listChatThreads).mockResolvedValue([thread('t1', 'First chat')])
  })

  it('renders history, markdown, and sidebar threads', async () => {
    renderPage()

    expect(await screen.findByText('Hello there')).toBeInTheDocument()
    expect(screen.getByText('Bold').tagName).toBe('STRONG')
    expect(screen.getByText('First chat')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Product docs' })).toBeInTheDocument()
  })

  it('shows assistant metrics and expands source details', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Hello there')

    expect(screen.getByText('120 ms')).toBeInTheDocument()
    expect(screen.getByText('ttft 50 ms')).toBeInTheDocument()
    expect(screen.getByText('30 tokens')).toBeInTheDocument()
    expect(screen.getByText('top 0.912')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /a\.pdf · p\. 2/ }))
    expect(screen.getByText('chunk text body')).toBeInTheDocument()
    expect(screen.getByText('Chunk ID')).toBeInTheDocument()
    expect(screen.getByText('Chunk index')).toBeInTheDocument()
    expect(screen.getByText('0.912')).toBeInTheDocument()
  })

  it('shows a hierarchical parent with its matched children highlighted', async () => {
    const user = userEvent.setup()
    vi.mocked(listChatMessages).mockResolvedValue([
      userMessage,
      {
        ...assistantMessage,
        metrics: {
          ...assistantMessage.metrics!,
          sources: [
            {
              chunk_id: 'p1',
              filename: 'a.pdf',
              page: 3,
              page_end: 4,
              section: '2 Refunds',
              level: 'parent',
              chunking_method: 'hierarchical',
              score: 0.8,
              text: 'Refunds are issued within thirty days.',
              char_start: 100,
              char_end: 138,
              token_count: 8,
              matched_children: [
                {
                  chunk_id: 'c7',
                  chunk_index: 7,
                  page: 4,
                  page_end: 4,
                  score: 0.8,
                  text: 'thirty days',
                  char_start: 126,
                  char_end: 137,
                  token_count: 2,
                },
              ],
            },
          ],
        },
      },
    ])
    renderPage()
    await screen.findByText('Hello there')

    expect(screen.getByText('parent · 1 matched child')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /a\.pdf · pp\. 3–4/ }))
    expect(screen.getByText('thirty days', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText(/child #7 · p\. 4 · score 0\.800 · 2 tokens/)).toBeInTheDocument()
    expect(screen.getByText('2 Refunds')).toBeInTheDocument()
    expect(screen.getByText('3–4')).toBeInTheDocument()
  })

  it('shows the empty conversation state', async () => {
    vi.mocked(listChatMessages).mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('Start the conversation')).toBeInTheDocument()
  })

  it('shows the empty sidebar state and falls back to New chat titles', async () => {
    vi.mocked(listChatThreads).mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('No chats yet')).toBeInTheDocument()
  })

  it('shows a load error', async () => {
    vi.mocked(listChatMessages).mockRejectedValue(new Error('history unavailable'))
    renderPage()
    expect(await screen.findByText('history unavailable')).toBeInTheDocument()
  })

  it('falls back to a generic load error for non-Error rejections', async () => {
    vi.mocked(listChatMessages).mockRejectedValue('nope')
    renderPage()
    expect(await screen.findByText('Failed to load chat')).toBeInTheDocument()
  })

  it('keeps Send disabled until there is a draft', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Hello there')

    const send = screen.getByRole('button', { name: /send/i })
    expect(send).toBeDisabled()
    await user.type(screen.getByPlaceholderText('Ask about this knowledge base'), 'Hi')
    expect(send).toBeEnabled()
  })

  it('streams a reply into the conversation', async () => {
    const user = userEvent.setup()
    vi.mocked(streamChatMessage).mockImplementation(async (threadId, content, handlers) => {
      handlers.onUserMessage({ ...userMessage, id: 'server-u', content })
      handlers.onSources([{ filename: 'a.pdf', page: 2, score: 0.5, text: 'x' }])
      handlers.onToken('Hel')
      handlers.onToken('lo')
      handlers.onDone({
        id: 'server-a',
        thread_id: threadId,
        role: 'assistant',
        content: 'Hello',
        created_at: '2026-01-15T12:32:00Z',
        metrics: null,
      })
    })
    renderPage()
    await screen.findByText('Hello there')

    await user.type(screen.getByPlaceholderText('Ask about this knowledge base'), 'New question')
    await user.click(screen.getByRole('button', { name: /send/i }))

    expect(await screen.findByText('Hello')).toBeInTheDocument()
    expect(streamChatMessage).toHaveBeenCalledWith('t1', 'New question', expect.any(Object))
    expect(screen.getByText('New question')).toBeInTheDocument()
    await waitFor(() => expect(listChatThreads).toHaveBeenCalledTimes(2))
  })

  it('shows a streamed placeholder while the assistant is thinking', async () => {
    const user = userEvent.setup()
    let release: () => void = () => undefined
    vi.mocked(streamChatMessage).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    renderPage()
    await screen.findByText('Hello there')

    await user.type(screen.getByPlaceholderText('Ask about this knowledge base'), 'Wait')
    await user.click(screen.getByRole('button', { name: /send/i }))

    expect(await screen.findByText('…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled()

    release()
    await waitFor(() => expect(screen.queryByText('Sending…')).not.toBeInTheDocument())
  })

  it('removes the optimistic messages and shows the error from the stream', async () => {
    const user = userEvent.setup()
    vi.mocked(streamChatMessage).mockImplementation(async (_threadId, _content, handlers) => {
      handlers.onError('upstream failed')
    })
    renderPage()
    await screen.findByText('Hello there')

    await user.type(screen.getByPlaceholderText('Ask about this knowledge base'), 'Boom')
    await user.click(screen.getByRole('button', { name: /send/i }))

    expect(await screen.findByText('upstream failed')).toBeInTheDocument()
    expect(screen.queryByText('Boom')).not.toBeInTheDocument()
  })

  it('restores the draft when the request throws', async () => {
    const user = userEvent.setup()
    vi.mocked(streamChatMessage).mockRejectedValue(new Error('network down'))
    renderPage()
    await screen.findByText('Hello there')

    const input = screen.getByPlaceholderText('Ask about this knowledge base')
    await user.type(input, 'Retry me')
    await user.click(screen.getByRole('button', { name: /send/i }))

    expect(await screen.findByText('network down')).toBeInTheDocument()
    expect(input).toHaveValue('Retry me')
  })

  it('uses a generic send error for non-Error failures', async () => {
    const user = userEvent.setup()
    vi.mocked(streamChatMessage).mockRejectedValue('nope')
    renderPage()
    await screen.findByText('Hello there')

    await user.type(screen.getByPlaceholderText('Ask about this knowledge base'), 'Retry')
    await user.click(screen.getByRole('button', { name: /send/i }))

    expect(await screen.findByText('Failed to send message')).toBeInTheDocument()
  })

  it('creates a new chat and opens it', async () => {
    const user = userEvent.setup()
    vi.mocked(createChatThread).mockResolvedValue(thread('t3', 'New chat'))
    renderPage()
    await screen.findByText('Hello there')

    await user.click(screen.getByRole('button', { name: /new chat/i }))

    await waitFor(() => expect(createChatThread).toHaveBeenCalledWith('kb-1'))
    await waitFor(() => expect(listChatMessages).toHaveBeenLastCalledWith('t3'))
  })

  it('shows an error when creating a chat fails', async () => {
    const user = userEvent.setup()
    vi.mocked(createChatThread).mockRejectedValue(new Error('quota'))
    renderPage()
    await screen.findByText('Hello there')

    await user.click(screen.getByRole('button', { name: /new chat/i }))
    expect(await screen.findByText('quota')).toBeInTheDocument()
  })

  it('uses a generic error when creating a chat fails with a non-Error', async () => {
    const user = userEvent.setup()
    vi.mocked(createChatThread).mockRejectedValue('nope')
    renderPage()
    await screen.findByText('Hello there')

    await user.click(screen.getByRole('button', { name: /new chat/i }))
    expect(await screen.findByText('Failed to create chat')).toBeInTheDocument()
  })

  it('does nothing when deletion is cancelled in the confirm dialog', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderPage()
    await screen.findByText('First chat')

    await user.click(screen.getByRole('button', { name: 'Delete First chat' }))
    expect(deleteChatThread).not.toHaveBeenCalled()
  })

  it('moves to the next remaining chat after deleting the open one', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(listChatThreads).mockResolvedValue([thread('t1', 'First chat'), thread('t2', '')])
    vi.mocked(deleteChatThread).mockResolvedValue(undefined)
    renderPage()
    await screen.findByText('First chat')

    await user.click(screen.getByRole('button', { name: 'Delete First chat' }))

    await waitFor(() => expect(deleteChatThread).toHaveBeenCalledWith('t1'))
    await waitFor(() => expect(listChatMessages).toHaveBeenLastCalledWith('t2'))
    expect(screen.getAllByText('New chat').length).toBeGreaterThan(0)
  })

  it('creates a fresh chat when the last one is deleted', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(listChatThreads).mockResolvedValue([thread('t1', 'First chat')])
    vi.mocked(deleteChatThread).mockResolvedValue(undefined)
    vi.mocked(createChatThread).mockResolvedValue(thread('t9', 'New chat'))
    renderPage()
    await screen.findByText('First chat')

    await user.click(screen.getByRole('button', { name: 'Delete First chat' }))

    await waitFor(() => expect(createChatThread).toHaveBeenCalledWith('kb-1'))
    await waitFor(() => expect(listChatMessages).toHaveBeenLastCalledWith('t9'))
  })

  it('keeps the current chat when deleting a different one', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(listChatThreads).mockResolvedValue([
      thread('t1', 'First chat'),
      thread('t2', 'Second chat'),
    ])
    vi.mocked(deleteChatThread).mockResolvedValue(undefined)
    renderPage()
    await screen.findByText('Second chat')

    await user.click(screen.getByRole('button', { name: 'Delete Second chat' }))

    await waitFor(() => expect(deleteChatThread).toHaveBeenCalledWith('t2'))
    await waitFor(() => expect(screen.queryByText('Second chat')).not.toBeInTheDocument())
    expect(listChatMessages).toHaveBeenCalledTimes(1)
  })

  it('shows an error when deletion fails', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(deleteChatThread).mockRejectedValue(new Error('cannot delete'))
    renderPage()
    await screen.findByText('First chat')

    await user.click(screen.getByRole('button', { name: 'Delete First chat' }))
    expect(await screen.findByText('cannot delete')).toBeInTheDocument()
  })

  it('uses a generic error when deletion fails with a non-Error', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(deleteChatThread).mockRejectedValue('nope')
    renderPage()
    await screen.findByText('First chat')

    await user.click(screen.getByRole('button', { name: 'Delete First chat' }))
    expect(await screen.findByText('Failed to delete chat')).toBeInTheDocument()
  })
})

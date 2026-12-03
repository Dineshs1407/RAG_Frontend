import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronDown, ChevronRight, Plus, Send, Trash2 } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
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
  type SourceChunk,
} from '../lib/api'

function pageRange(source: { page?: number | null; page_end?: number | null }): string | null {
  if (source.page == null) return null
  if (source.page_end != null && source.page_end !== source.page) {
    return `pp. ${source.page}–${source.page_end}`
  }
  return `p. ${source.page}`
}

function sourceLabel(source: SourceChunk): string {
  const filename = source.filename ?? 'document'
  const pages = pageRange(source)
  return pages ? `${filename} · ${pages}` : filename
}

/** Parent text with the matched child ranges marked. Parent and child offsets share one origin. */
function HighlightedParent({ source }: { source: SourceChunk }) {
  const text = source.text ?? ''
  const base = source.char_start ?? 0
  const ranges = (source.matched_children ?? [])
    .map((child) => [child.char_start - base, child.char_end - base] as const)
    .filter(([start, end]) => start >= 0 && end <= text.length && start < end)
    .sort((a, b) => a[0] - b[0])

  // Merge overlapping child ranges (children overlap by design).
  const merged: [number, number][] = []
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }

  const parts: ReactNode[] = []
  let cursor = 0
  merged.forEach(([start, end], i) => {
    if (start > cursor) parts.push(text.slice(cursor, start))
    parts.push(<mark key={i}>{text.slice(start, end)}</mark>)
    cursor = end
  })
  if (cursor < text.length) parts.push(text.slice(cursor))
  return <pre className="source-chunk-text">{parts.length ? parts : 'No chunk text'}</pre>
}

function SourceCard({ source, index }: { source: SourceChunk; index: number }) {
  const [open, setOpen] = useState(false)
  const score =
    source.score != null && Number.isFinite(source.score) ? source.score.toFixed(3) : null
  const children = source.matched_children ?? []
  const isParent = source.level === 'parent'

  return (
    <div className={`source-card${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="source-card-toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        <span className="source-card-title">
          {sourceLabel(source)}
          {score ? ` · ${score}` : ''}
        </span>
        {isParent && (
          <span className="source-card-badge">
            parent · {children.length} matched {children.length === 1 ? 'child' : 'children'}
          </span>
        )}
      </button>
      {open && (
        <div className="source-card-body">
          {isParent ? (
            <>
              <p className="source-section-label">
                Parent chunk sent to the model
                {source.token_count != null ? ` · ${source.token_count} tokens` : ''}
                {' · '}matched text highlighted
              </p>
              <HighlightedParent source={source} />
              <p className="source-section-label">Matched child chunks</p>
              <ul className="matched-children">
                {children.map((child) => (
                  <li key={child.chunk_id}>
                    <span className="matched-child-meta">
                      child #{child.chunk_index} · {pageRange(child) ?? 'no page'} · score{' '}
                      {child.score.toFixed(3)} · {child.token_count} tokens
                    </span>
                    <span className="matched-child-text">{child.text}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <pre className="source-chunk-text">
              {source.text || source.snippet || 'No chunk text'}
            </pre>
          )}
          <dl className="source-meta">
            {source.chunk_id && (
              <>
                <dt>Chunk ID</dt>
                <dd>{source.chunk_id}</dd>
              </>
            )}
            {source.knowledge_base_id && (
              <>
                <dt>Knowledge base</dt>
                <dd>{source.knowledge_base_id}</dd>
              </>
            )}
            {source.document_id && (
              <>
                <dt>Document</dt>
                <dd>{source.document_id}</dd>
              </>
            )}
            <dt>Page</dt>
            <dd>
              {source.page == null
                ? '—'
                : source.page_end != null && source.page_end !== source.page
                  ? `${source.page}–${source.page_end}`
                  : source.page}
            </dd>
            {source.section && (
              <>
                <dt>Section</dt>
                <dd>{source.section}</dd>
              </>
            )}
            {source.chunk_index != null && (
              <>
                <dt>Chunk index</dt>
                <dd>{source.chunk_index}</dd>
              </>
            )}
            {source.source_type && (
              <>
                <dt>Type</dt>
                <dd>{source.source_type}</dd>
              </>
            )}
            {source.chunking_method && (
              <>
                <dt>Chunking</dt>
                <dd>{source.chunking_method}</dd>
              </>
            )}
            {score && (
              <>
                <dt>Score</dt>
                <dd>{score}</dd>
              </>
            )}
            <dt>Source #{index + 1}</dt>
            <dd>{source.filename ?? 'document'}</dd>
          </dl>
        </div>
      )}
    </div>
  )
}

export function ChatPage() {
  const { id, threadId } = useParams<{ id: string; threadId: string }>()
  const navigate = useNavigate()
  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeBase | null>(null)
  const [threads, setThreads] = useState<ChatThread[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isCreatingThread, setIsCreatingThread] = useState(false)
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null)
  const [streamingId, setStreamingId] = useState<string | null>(null)

  useEffect(() => {
    if (!id || !threadId) return
    let cancelled = false

    async function load() {
      setIsLoading(true)
      setError('')
      try {
        const [kb, msgs, threadList] = await Promise.all([
          getKnowledgeBase(id!),
          listChatMessages(threadId!),
          listChatThreads(id!),
        ])
        if (!cancelled) {
          setKnowledgeBase(kb)
          setMessages(msgs)
          setThreads(threadList)
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load chat')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [id, threadId])

  async function handleNewChat() {
    if (!id || isCreatingThread) return
    setIsCreatingThread(true)
    setError('')
    try {
      const thread = await createChatThread(id)
      navigate(`/knowledge-bases/${id}/chats/${thread.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create chat')
    } finally {
      setIsCreatingThread(false)
    }
  }

  async function handleDeleteChat(targetThreadId: string) {
    if (!id || deletingThreadId) return
    const confirmed = window.confirm('Delete this chat? This cannot be undone.')
    if (!confirmed) return

    setDeletingThreadId(targetThreadId)
    setError('')
    try {
      await deleteChatThread(targetThreadId)
      const remaining = threads.filter((thread) => thread.id !== targetThreadId)
      setThreads(remaining)

      if (targetThreadId !== threadId) return

      if (remaining.length > 0) {
        navigate(`/knowledge-bases/${id}/chats/${remaining[0].id}`)
        return
      }

      const thread = await createChatThread(id)
      setThreads([thread])
      navigate(`/knowledge-bases/${id}/chats/${thread.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete chat')
    } finally {
      setDeletingThreadId(null)
    }
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!threadId || !draft.trim() || isSending) return

    const content = draft.trim()
    setDraft('')
    setIsSending(true)
    setError('')

    const tempUserId = `user-${crypto.randomUUID()}`
    const tempAssistantId = `stream-${crypto.randomUUID()}`
    setStreamingId(tempAssistantId)
    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        thread_id: threadId,
        role: 'user',
        content,
        created_at: new Date().toISOString(),
      },
      {
        id: tempAssistantId,
        thread_id: threadId,
        role: 'assistant',
        content: '',
        created_at: new Date().toISOString(),
        metrics: {
          model_id: '',
          embedding_model: '',
          latency_ms: 0,
          ttft_ms: null,
          prompt_tokens: null,
          completion_tokens: null,
          total_tokens: null,
          retrieved_count: 0,
          top_score: null,
          avg_score: null,
          sources: [],
          chunking_run_id: null,
        },
      },
    ])

    try {
      await streamChatMessage(threadId, content, {
        onUserMessage: (message) => {
          setMessages((prev) => prev.map((item) => (item.id === tempUserId ? message : item)))
        },
        onSources: (sources) => {
          setMessages((prev) =>
            prev.map((message) =>
              message.id === tempAssistantId
                ? {
                    ...message,
                    metrics: {
                      ...(message.metrics ?? {
                        model_id: '',
                        embedding_model: '',
                        latency_ms: 0,
                        ttft_ms: null,
                        prompt_tokens: null,
                        completion_tokens: null,
                        total_tokens: null,
                        retrieved_count: 0,
                        top_score: null,
                        avg_score: null,
                        sources: [],
                        chunking_run_id: null,
                      }),
                      sources,
                      retrieved_count: sources.length,
                    },
                  }
                : message,
            ),
          )
        },
        onToken: (text) => {
          setMessages((prev) =>
            prev.map((message) =>
              message.id === tempAssistantId
                ? { ...message, content: `${message.content}${text}` }
                : message,
            ),
          )
        },
        onDone: (message) => {
          setMessages((prev) => prev.map((item) => (item.id === tempAssistantId ? message : item)))
          setStreamingId(null)
          if (id) {
            void listChatThreads(id)
              .then(setThreads)
              .catch(() => undefined)
          }
        },
        onError: (detail) => {
          setError(detail)
          setMessages((prev) =>
            prev.filter((item) => item.id !== tempAssistantId && item.id !== tempUserId),
          )
          setStreamingId(null)
        },
      })
    } catch (err) {
      setDraft(content)
      setError(err instanceof Error ? err.message : 'Failed to send message')
      setMessages((prev) =>
        prev.filter((item) => item.id !== tempAssistantId && item.id !== tempUserId),
      )
    } finally {
      setStreamingId(null)
      setIsSending(false)
    }
  }

  return (
    <div className="chat-shell">
      <aside className="chat-sidebar" aria-label="Chat history">
        <div className="chat-sidebar-top">
          <button
            type="button"
            className="btn btn-primary chat-sidebar-new"
            onClick={() => void handleNewChat()}
            disabled={isCreatingThread}
          >
            <Plus aria-hidden="true" />
            {isCreatingThread ? 'Starting…' : 'New chat'}
          </button>
        </div>
        <p className="chat-sidebar-label">Previous chats</p>
        <div className="chat-sidebar-list">
          {threads.length === 0 ? (
            <p className="chat-sidebar-empty">No chats yet</p>
          ) : (
            threads.map((thread) => (
              <div
                key={thread.id}
                className={`chat-sidebar-item${thread.id === threadId ? ' is-active' : ''}`}
              >
                <button
                  type="button"
                  className="chat-sidebar-item-open"
                  onClick={() => id && navigate(`/knowledge-bases/${id}/chats/${thread.id}`)}
                >
                  <span className="chat-sidebar-item-title">{thread.title || 'New chat'}</span>
                </button>
                <button
                  type="button"
                  className="chat-sidebar-item-delete"
                  aria-label={`Delete ${thread.title || 'chat'}`}
                  disabled={deletingThreadId === thread.id}
                  onClick={(event) => {
                    event.stopPropagation()
                    void handleDeleteChat(thread.id)
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <main className="chat-main">
        <div className="chat-main-inner">
          <Link to={id ? `/knowledge-bases/${id}` : '/'} className="detail-back">
            <ArrowLeft aria-hidden="true" />
            {knowledgeBase?.name ?? 'Knowledge base'}
          </Link>

          <div className="chat-header">
            <h1 className="detail-title">Chat</h1>
            <p className="detail-meta">Answers are grounded in this folder’s indexed documents</p>
          </div>

          {isLoading ? (
            <div className="empty-state">
              <h3>Loading chat</h3>
              <p>Fetching conversation</p>
            </div>
          ) : (
            <>
              <div className="chat-thread">
                {messages.length === 0 ? (
                  <div className="empty-state compact">
                    <h3>Start the conversation</h3>
                    <p>Ask a question about the documents in this knowledge base</p>
                  </div>
                ) : (
                  messages.map((message) => (
                    <article key={message.id} className={`chat-bubble chat-bubble-${message.role}`}>
                      <p className="chat-role">
                        {message.role === 'user' ? 'You' : 'Knowledge Chat'}
                      </p>
                      {message.role === 'assistant' ? (
                        <div className="chat-content chat-content-markdown">
                          {message.content ? (
                            <ReactMarkdown>{message.content}</ReactMarkdown>
                          ) : streamingId === message.id ? (
                            '…'
                          ) : null}
                          {streamingId === message.id && message.content ? (
                            <span className="stream-caret" aria-hidden="true" />
                          ) : null}
                        </div>
                      ) : (
                        <p className="chat-content">{message.content}</p>
                      )}
                      {message.role === 'assistant' &&
                        message.metrics &&
                        streamingId !== message.id && (
                          <div className="chat-metrics">
                            {message.metrics.latency_ms > 0 && (
                              <span>{message.metrics.latency_ms} ms</span>
                            )}
                            {message.metrics.ttft_ms != null && (
                              <span>ttft {message.metrics.ttft_ms} ms</span>
                            )}
                            {message.metrics.total_tokens != null && (
                              <span>{message.metrics.total_tokens} tokens</span>
                            )}
                            <span>{message.metrics.retrieved_count} sources</span>
                            {message.metrics.top_score != null && (
                              <span>top {message.metrics.top_score.toFixed(3)}</span>
                            )}
                            {message.metrics.sources && message.metrics.sources.length > 0 && (
                              <div className="source-list">
                                {message.metrics.sources.map((source, index) => (
                                  <SourceCard
                                    key={`${message.id}-${source.chunk_id ?? index}`}
                                    source={source}
                                    index={index}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                    </article>
                  ))
                )}
              </div>

              {error && <p className="field-error page-error">{error}</p>}

              <form className="chat-composer" onSubmit={handleSend}>
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Ask about this knowledge base"
                  disabled={isSending}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isSending || !draft.trim()}
                >
                  <Send aria-hidden="true" />
                  {isSending ? 'Sending…' : 'Send'}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

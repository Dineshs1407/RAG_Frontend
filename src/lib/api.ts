const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init)
  if (!response.ok) {
    let detail = `Request failed (${response.status})`
    try {
      const body = await response.json()
      if (typeof body?.detail === 'string') detail = body.detail
      else if (Array.isArray(body?.detail)) detail = body.detail.map(detailText).join(', ')
    } catch {
      // ignore parse errors
    }
    throw new Error(detail)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

/** FastAPI validation errors are objects like { msg: 'Value error, ...' }. */
function detailText(item: unknown): string {
  if (typeof item === 'object' && item && 'msg' in item) {
    return String((item as { msg: unknown }).msg).replace(/^Value error, /, '')
  }
  return String(item)
}

export type KnowledgeBase = {
  id: string
  name: string
  description: string
  s3_prefix: string
  tab_color: string
  active_training_run_id?: string | null
  created_at: string
  updated_at: string
}

export type DocumentItem = {
  id: string
  knowledge_base_id: string
  filename: string
  version_id: string
  content_hash: string
  content_type: string
  size_bytes: number
  s3_key: string
  status: 'uploaded' | 'indexed' | 'failed'
  created_at: string
}

export type ChunkingMethod = 'fixed' | 'recursive' | 'semantic' | 'hierarchical'

/** layout_ocr is Docling layout plus OCR. granite_vlm is Granite Docling. */
export type DocumentParser = 'layout_ocr' | 'granite_vlm'

/**
 * The settings a run used, as recorded by the backend. Sizes are in tokens,
 * except semantic chunking, which caps chunks in words.
 */
export type ChunkingConfig = {
  method: ChunkingMethod
  unit?: 'tokens' | 'words'
  chunk_size?: number
  chunk_overlap?: number
  parent_tokens?: number
  child_tokens?: number
  child_overlap_tokens?: number
  max_words?: number
  percentile?: number
}

export type TrainingRun = {
  id: string
  knowledge_base_id: string
  status: 'pending' | 'running' | 'succeeded' | 'failed'
  chunking_method: ChunkingMethod
  // Fixed, recursive and semantic runs only (semantic: max words / split
  // percentile); hierarchical settings are in chunking_config.
  chunk_size: number | null
  chunk_overlap: number | null
  chunking_config?: ChunkingConfig | null
  vector_store: 'qdrant'
  embedding_model: string
  qdrant_collection: string
  doc_count: number
  chunk_count: number
  parent_count?: number
  error: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
}

export type ChatThread = {
  id: string
  knowledge_base_id: string
  title: string
  created_at: string
  updated_at: string
}

export type SourceChunk = {
  chunk_id?: string | null
  knowledge_base_id?: string | null
  document_id?: string | null
  filename?: string | null
  page?: number | null
  chunk_index?: number | null
  source_type?: string | null
  training_run_id?: string | null
  score?: number | null
  text?: string | null
  snippet?: string | null
  /** Last page the chunk covers; hierarchical chunks may span pages. */
  page_end?: number | null
  /** Heading path of the section the chunk starts in. */
  section?: string | null
  /** 'leaf' (fixed/recursive chunk) or 'parent' (hierarchical: the context sent to the model). */
  level?: 'leaf' | 'parent' | 'child' | null
  chunking_method?: ChunkingMethod | null
  char_start?: number | null
  char_end?: number | null
  token_count?: number | null
  /** Hierarchical only: the child chunks that matched the question inside this parent. */
  matched_children?: MatchedChild[] | null
}

export type MatchedChild = {
  chunk_id: string
  chunk_index: number
  page: number | null
  page_end?: number | null
  score: number
  text: string
  char_start: number
  char_end: number
  token_count: number
}

export type ChatMessageMetrics = {
  model_id: string
  embedding_model: string
  latency_ms: number
  ttft_ms: number | null
  prompt_tokens: number | null
  completion_tokens: number | null
  total_tokens: number | null
  retrieved_count: number
  top_score: number | null
  avg_score: number | null
  sources: SourceChunk[] | null
  chunking_run_id: string | null
}

export type ChatMessage = {
  id: string
  thread_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  created_at: string
  metrics?: ChatMessageMetrics | null
}

export type StreamHandlers = {
  onUserMessage: (message: ChatMessage) => void
  onSources: (sources: SourceChunk[]) => void
  onToken: (text: string) => void
  onDone: (message: ChatMessage) => void
  onError: (detail: string) => void
}

export function listKnowledgeBases() {
  return request<KnowledgeBase[]>('/knowledge-bases')
}

export function getKnowledgeBase(id: string) {
  return request<KnowledgeBase>(`/knowledge-bases/${id}`)
}

export function createKnowledgeBase(input: { name: string; description: string }) {
  return request<KnowledgeBase>('/knowledge-bases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function deleteKnowledgeBase(id: string) {
  return request<void>(`/knowledge-bases/${id}`, {
    method: 'DELETE',
  })
}

export function listDocuments(knowledgeBaseId: string) {
  return request<DocumentItem[]>(`/knowledge-bases/${knowledgeBaseId}/documents`)
}

export async function uploadDocument(knowledgeBaseId: string, file: File) {
  const form = new FormData()
  form.append('file', file)
  return request<DocumentItem>(`/knowledge-bases/${knowledgeBaseId}/documents`, {
    method: 'POST',
    body: form,
  })
}

export type TrainInput =
  | {
      chunking_method: 'fixed' | 'recursive' | 'semantic'
      chunk_size: number
      chunk_overlap: number
      vector_store: 'qdrant'
      parser: DocumentParser
    }
  | {
      chunking_method: 'hierarchical'
      parent_chunk_tokens: number
      child_chunk_tokens: number
      child_overlap_tokens: number
      vector_store: 'qdrant'
      parser: DocumentParser
    }

export function startTrain(knowledgeBaseId: string, input: TrainInput) {
  return request<TrainingRun>(`/knowledge-bases/${knowledgeBaseId}/retrain`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function getTrainingRun(id: string) {
  return request<TrainingRun>(`/training-runs/${id}`)
}

export async function getLatestTrainingRun(knowledgeBaseId: string) {
  const response = await fetch(
    `${API_BASE}/knowledge-bases/${knowledgeBaseId}/training-runs/latest`,
  )
  if (response.status === 404) return null
  if (!response.ok) {
    let detail = `Request failed (${response.status})`
    try {
      const body = await response.json()
      if (typeof body?.detail === 'string') detail = body.detail
      else if (Array.isArray(body?.detail)) detail = body.detail.map(detailText).join(', ')
    } catch {
      // ignore parse errors
    }
    throw new Error(detail)
  }
  return response.json() as Promise<TrainingRun>
}

export function createChatThread(knowledgeBaseId: string, title = 'New chat') {
  return request<ChatThread>(`/knowledge-bases/${knowledgeBaseId}/chats`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
}

export function listChatThreads(knowledgeBaseId: string) {
  return request<ChatThread[]>(`/knowledge-bases/${knowledgeBaseId}/chats`)
}

export function deleteChatThread(threadId: string) {
  return request<void>(`/chats/${threadId}`, {
    method: 'DELETE',
  })
}

export function listChatMessages(threadId: string) {
  return request<ChatMessage[]>(`/chats/${threadId}/messages`)
}

export function postChatMessage(threadId: string, content: string) {
  return request<ChatMessage[]>(`/chats/${threadId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })
}

export async function streamChatMessage(
  threadId: string,
  content: string,
  handlers: StreamHandlers,
): Promise<void> {
  const response = await fetch(`${API_BASE}/chats/${threadId}/messages/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })

  if (!response.ok || !response.body) {
    let detail = `Request failed (${response.status})`
    try {
      const body = await response.json()
      if (typeof body?.detail === 'string') detail = body.detail
    } catch {
      // ignore
    }
    throw new Error(detail)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''

    for (const part of parts) {
      const lines = part.split('\n')
      let eventName = 'message'
      const dataLines: string[] = []
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim()
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
      }
      if (!dataLines.length) continue
      const data = JSON.parse(dataLines.join('\n')) as Record<string, unknown>

      if (eventName === 'user_message') {
        handlers.onUserMessage(data as unknown as ChatMessage)
      } else if (eventName === 'sources') {
        handlers.onSources((data.sources as SourceChunk[]) ?? [])
      } else if (eventName === 'token') {
        handlers.onToken(String(data.text ?? ''))
      } else if (eventName === 'done') {
        const assistant = (data.assistant_message ?? data) as ChatMessage
        handlers.onDone(assistant)
      } else if (eventName === 'error') {
        handlers.onError(String(data.detail ?? 'Stream failed'))
      }
    }
  }
}

export function formatCreatedAt(iso: string): string {
  const date = new Date(iso)
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

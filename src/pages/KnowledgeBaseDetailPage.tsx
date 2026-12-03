import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileUp, MessageSquare, RefreshCw, X } from 'lucide-react'
import {
  createChatThread,
  formatCreatedAt,
  getKnowledgeBase,
  getTrainingRun,
  listChatThreads,
  listDocuments,
  startRetrain,
  uploadDocument,
  type DocumentItem,
  type KnowledgeBase,
  type TrainingRun,
} from '../lib/api'

export function KnowledgeBaseDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeBase | null>(null)
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const [isStartingChat, setIsStartingChat] = useState(false)

  const [isRetrainOpen, setIsRetrainOpen] = useState(false)
  const [chunkSize, setChunkSize] = useState(1000)
  const [chunkOverlap, setChunkOverlap] = useState(200)
  const [trainingRun, setTrainingRun] = useState<TrainingRun | null>(null)
  const [isRetraining, setIsRetraining] = useState(false)

  useEffect(() => {
    if (!id) return
    let cancelled = false

    async function load() {
      try {
        const [kb, docs] = await Promise.all([getKnowledgeBase(id!), listDocuments(id!)])
        if (!cancelled) {
          setKnowledgeBase(kb)
          setDocuments(docs)
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [id])

  useEffect(() => {
    if (!trainingRun || !['pending', 'running'].includes(trainingRun.status)) return

    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const next = await getTrainingRun(trainingRun.id)
          setTrainingRun(next)
          if (next.status === 'succeeded' || next.status === 'failed') {
            if (id) {
              const docs = await listDocuments(id)
              setDocuments(docs)
            }
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to poll training')
        }
      })()
    }, 1500)

    return () => window.clearInterval(timer)
  }, [trainingRun, id])

  async function handleUpload(files: FileList | null) {
    if (!id || !files?.length) return
    setIsUploading(true)
    setError('')
    try {
      for (const file of Array.from(files)) {
        await uploadDocument(id, file)
      }
      setDocuments(await listDocuments(id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleRetrain() {
    if (!id) return
    if (chunkOverlap >= chunkSize) {
      setError('Chunk overlap must be less than chunk size')
      return
    }
    setIsRetraining(true)
    setError('')
    try {
      const run = await startRetrain(id, {
        chunking_method: 'fixed',
        chunk_size: chunkSize,
        chunk_overlap: chunkOverlap,
        vector_store: 'qdrant',
      })
      setTrainingRun(run)
      setIsRetrainOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start retrain')
    } finally {
      setIsRetraining(false)
    }
  }

  async function handleChat() {
    if (!id) return
    setIsStartingChat(true)
    setError('')
    try {
      const threads = await listChatThreads(id)
      if (threads.length > 0) {
        navigate(`/knowledge-bases/${id}/chats/${threads[0].id}`)
        return
      }
      const thread = await createChatThread(id)
      navigate(`/knowledge-bases/${id}/chats/${thread.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start chat')
      setIsStartingChat(false)
    }
  }

  if (isLoading) {
    return (
      <main className="page">
        <div className="empty-state">
          <h3>Loading folder</h3>
          <p>Fetching knowledge base details</p>
        </div>
      </main>
    )
  }

  if (!knowledgeBase) {
    return (
      <main className="page">
        <Link to="/" className="detail-back">
          <ArrowLeft aria-hidden="true" />
          Knowledge bases
        </Link>
        <div className="empty-state">
          <div className="empty-state-mark" aria-hidden="true" />
          <h3>Folder not found</h3>
          <p>{error || 'This knowledge base is missing or was removed'}</p>
        </div>
      </main>
    )
  }

  return (
    <main className="page">
      <Link to="/" className="detail-back">
        <ArrowLeft aria-hidden="true" />
        Knowledge bases
      </Link>

      <section className="detail-hero">
        <div className="detail-identity">
          <span
            className="detail-tab"
            style={{ background: knowledgeBase.tab_color }}
            aria-hidden="true"
          />
          <div>
            <h1 className="detail-title">{knowledgeBase.name}</h1>
            <p className="detail-meta">
              Created {formatCreatedAt(knowledgeBase.created_at)}
            </p>
            <p className="detail-description">{knowledgeBase.description}</p>
          </div>
        </div>

        <div className="action-strip">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
          >
            <FileUp aria-hidden="true" />
            {isUploading ? 'Uploading…' : 'Upload files'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.txt,.md,.docx,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            hidden
            onChange={(event) => void handleUpload(event.target.files)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-lg"
            onClick={() => setIsRetrainOpen(true)}
          >
            <RefreshCw aria-hidden="true" />
            Retrain
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-lg"
            onClick={() => void handleChat()}
            disabled={isStartingChat}
          >
            <MessageSquare aria-hidden="true" />
            {isStartingChat ? 'Opening…' : 'Chat'}
          </button>
        </div>
      </section>

      {error && <p className="field-error page-error">{error}</p>}

      {trainingRun && (
        <div className="status-banner">
          <span>
            Training {trainingRun.status}
            {trainingRun.status === 'succeeded'
              ? ` · ${trainingRun.chunk_count} chunks from ${trainingRun.doc_count} docs`
              : ''}
          </span>
          {trainingRun.error && <span className="field-error">{trainingRun.error}</span>}
        </div>
      )}

      {isRetrainOpen && (
        <section className="create-panel" aria-labelledby="retrain-title">
          <div className="panel-header-row">
            <h2 id="retrain-title" className="create-panel-title">
              Retrain knowledge base
            </h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setIsRetrainOpen(false)}
            >
              <X aria-hidden="true" />
              Close
            </button>
          </div>
          <p className="create-panel-hint">
            Fixed chunking only. Set size and overlap; vectors always go to Qdrant
          </p>
          <div className="form-grid">
            <div className="locked-fields">
              <div className="locked-field">
                <span className="locked-label">Chunking technique</span>
                <span className="locked-value">fixed</span>
              </div>
              <div className="locked-field">
                <span className="locked-label">Vector store</span>
                <span className="locked-value">qdrant</span>
              </div>
            </div>
            <div className="field">
              <label htmlFor="chunk-size">Chunk size (characters)</label>
              <input
                id="chunk-size"
                type="number"
                min={100}
                max={20000}
                value={chunkSize}
                onChange={(event) => setChunkSize(Number(event.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="chunk-overlap">Chunk overlap (characters)</label>
              <input
                id="chunk-overlap"
                type="number"
                min={0}
                max={5000}
                value={chunkOverlap}
                onChange={(event) => setChunkOverlap(Number(event.target.value))}
              />
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleRetrain()}
                disabled={isRetraining}
              >
                {isRetraining ? 'Starting…' : 'Start training'}
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="workspace-panel" aria-labelledby="documents-title">
        <h2 id="documents-title">Documents</h2>
        <p>Files added here become the source material for retraining and chat</p>
        {documents.length === 0 ? (
          <div className="file-placeholder">
            <FileUp aria-hidden="true" />
            No files in this folder yet
          </div>
        ) : (
          <ul className="document-list">
            {documents.map((doc) => (
              <li key={doc.id} className="document-row">
                <div>
                  <p className="document-name">{doc.filename}</p>
                  <p className="document-meta">
                    {formatCreatedAt(doc.created_at)} · {(doc.size_bytes / 1024).toFixed(1)} KB ·{' '}
                    {doc.status}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}

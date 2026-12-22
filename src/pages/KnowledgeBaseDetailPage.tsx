import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileUp, MessageSquare, RefreshCw, X } from 'lucide-react'
import {
  createChatThread,
  formatCreatedAt,
  getKnowledgeBase,
  getLatestTrainingRun,
  getTrainingRun,
  listChatThreads,
  listDocuments,
  startTrain,
  uploadDocument,
  type ChunkingMethod,
  type DocumentItem,
  type KnowledgeBase,
  type TrainingRun,
} from '../lib/api'

type VectorStoreChoice = 'chroma' | 'fuseki'

const FIXED_DEFAULTS = { chunkSize: 512, chunkOverlap: 50 }
const RECURSIVE_DEFAULTS = { chunkSize: 512, chunkOverlap: 50 }
const SEMANTIC_DEFAULTS = { chunkSize: 350, chunkOverlap: 90 }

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

  const [isTrainOpen, setIsTrainOpen] = useState(false)
  const [chunkingMethod, setChunkingMethod] = useState<ChunkingMethod>('fixed')
  const [vectorStore, setVectorStore] = useState<VectorStoreChoice>('chroma')
  const [chunkSize, setChunkSize] = useState(FIXED_DEFAULTS.chunkSize)
  const [chunkOverlap, setChunkOverlap] = useState(FIXED_DEFAULTS.chunkOverlap)
  const [trainingRun, setTrainingRun] = useState<TrainingRun | null>(null)
  const [isTraining, setIsTraining] = useState(false)

  const hasSucceededTraining = trainingRun?.status === 'succeeded'
  const isTrainingInFlight = trainingRun?.status === 'pending' || trainingRun?.status === 'running'
  const canTrain = !hasSucceededTraining && !isTrainingInFlight
  const sizeUnit = 'tokens'

  useEffect(() => {
    if (!id) return
    let cancelled = false

    async function load() {
      try {
        const [kb, docs, latestRun] = await Promise.all([
          getKnowledgeBase(id!),
          listDocuments(id!),
          getLatestTrainingRun(id!),
        ])
        if (!cancelled) {
          setKnowledgeBase(kb)
          setDocuments(docs)
          setTrainingRun(latestRun)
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

  function handleChunkingMethodChange(method: ChunkingMethod) {
    setChunkingMethod(method)
    const defaults =
      method === 'recursive'
        ? RECURSIVE_DEFAULTS
        : method === 'semantic'
          ? SEMANTIC_DEFAULTS
          : FIXED_DEFAULTS
    setChunkSize(defaults.chunkSize)
    setChunkOverlap(defaults.chunkOverlap)
  }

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

  async function handleTrain() {
    if (!id) return
    if (chunkingMethod !== 'semantic' && chunkOverlap >= chunkSize) {
      setError('Chunk overlap must be less than chunk size')
      return
    }
    if (chunkingMethod === 'semantic' && (chunkOverlap < 0 || chunkOverlap > 100)) {
      setError('Split percentile must be between 0 and 100')
      return
    }
    setIsTraining(true)
    setError('')
    try {
      const run = await startTrain(id, {
        chunking_method: chunkingMethod,
        chunk_size: chunkSize,
        chunk_overlap: chunkOverlap,
        vector_store: vectorStore,
      })
      setTrainingRun(run)
      setIsTrainOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start training')
    } finally {
      setIsTraining(false)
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
            <p className="detail-meta">Created {formatCreatedAt(knowledgeBase.created_at)}</p>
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
            onClick={() => setIsTrainOpen(true)}
            disabled={!canTrain}
            title={
              hasSucceededTraining
                ? 'Training is complete and locked for this knowledge base'
                : isTrainingInFlight
                  ? 'Training is already in progress'
                  : undefined
            }
          >
            <RefreshCw aria-hidden="true" />
            Train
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
              ? ` · ${trainingRun.chunk_count} chunks from ${trainingRun.doc_count} docs · ${trainingRun.chunking_method} (${trainingRun.chunk_size}/${trainingRun.chunk_overlap})`
              : ''}
          </span>
          {trainingRun.error && <span className="field-error">{trainingRun.error}</span>}
        </div>
      )}

      {isTrainOpen && canTrain && (
        <section className="create-panel" aria-labelledby="train-title">
          <div className="panel-header-row">
            <h2 id="train-title" className="create-panel-title">
              Train knowledge base
            </h2>
            <button type="button" className="btn btn-ghost" onClick={() => setIsTrainOpen(false)}>
              <X aria-hidden="true" />
              Close
            </button>
          </div>
          <p className="create-panel-hint">
            {vectorStore === 'fuseki'
              ? 'Builds a knowledge graph in Fuseki. Chat then answers from graph facts and the chunks that mention those entities.'
              : chunkingMethod === 'semantic'
                ? 'Splits where neighboring sentences change topic. Vectors are stored in ChromaDB.'
                : 'Size and overlap are in tokens. After a successful train, settings are locked. Vectors are stored in ChromaDB.'}
          </p>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="chunking-method">Chunking technique</label>
              <select
                id="chunking-method"
                value={chunkingMethod}
                onChange={(event) =>
                  handleChunkingMethodChange(event.target.value as ChunkingMethod)
                }
              >
                <option value="fixed">fixed</option>
                <option value="recursive">recursive</option>
                <option value="semantic">semantic</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="vector-store">Vector store</label>
              <select
                id="vector-store"
                value={vectorStore}
                onChange={(event) => setVectorStore(event.target.value as VectorStoreChoice)}
              >
                <option value="chroma">chroma</option>
                <option value="fuseki">fuseki</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="chunk-size">
                {chunkingMethod === 'semantic' ? 'Max words per chunk' : `Chunk size (${sizeUnit})`}
              </label>
              <input
                id="chunk-size"
                type="number"
                min={50}
                max={chunkingMethod === 'semantic' ? 2000 : 20000}
                value={chunkSize}
                onChange={(event) => setChunkSize(Number(event.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="chunk-overlap">
                {chunkingMethod === 'semantic' ? 'Split percentile' : `Chunk overlap (${sizeUnit})`}
              </label>
              <input
                id="chunk-overlap"
                type="number"
                min={0}
                max={chunkingMethod === 'semantic' ? 100 : 5000}
                value={chunkOverlap}
                onChange={(event) => setChunkOverlap(Number(event.target.value))}
              />
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleTrain()}
                disabled={isTraining}
              >
                {isTraining ? 'Starting…' : 'Start training'}
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="workspace-panel" aria-labelledby="documents-title">
        <h2 id="documents-title">Documents</h2>
        <p>Files added here become the source material for training and chat</p>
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

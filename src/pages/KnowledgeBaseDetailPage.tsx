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
import {
  CHUNKING_METHODS,
  DEFAULT_CHUNKING_FORM,
  PARSERS,
  LIMITS,
  approxChars,
  describeRun,
  isDefaultForm,
  resetForm,
  toTrainInput,
  validateChunkingForm,
  type ChunkingForm,
} from '../lib/chunking'

function NumberField({
  id,
  label,
  value,
  limit,
  hint,
  onChange,
}: {
  id: string
  label: string
  value: number
  limit: { min: number; max: number }
  hint: string
  onChange: (value: number) => void
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        min={limit.min}
        max={limit.max}
        value={Number.isNaN(value) ? '' : value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      <span className="field-hint">{hint}</span>
    </div>
  )
}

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
  const [form, setForm] = useState<ChunkingForm>(DEFAULT_CHUNKING_FORM)
  const [trainingRun, setTrainingRun] = useState<TrainingRun | null>(null)
  const [isTraining, setIsTraining] = useState(false)

  const hasSucceededTraining = trainingRun?.status === 'succeeded'
  const isTrainingInFlight = trainingRun?.status === 'pending' || trainingRun?.status === 'running'
  const canTrain = !hasSucceededTraining && !isTrainingInFlight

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

  function updateForm(patch: Partial<ChunkingForm>) {
    setForm((current) => ({ ...current, ...patch }))
    if (error) setError('')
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
    const invalid = validateChunkingForm(form)
    if (invalid) {
      setError(invalid)
      return
    }
    setIsTraining(true)
    setError('')
    try {
      const run = await startTrain(id, toTrainInput(form))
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
            {trainingRun.status === 'succeeded' ? ` · ${describeRun(trainingRun)}` : ''}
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
            {form.method === 'semantic'
              ? 'Splits where neighboring sentences change topic. After a successful train, settings are locked. Vectors always go to Qdrant.'
              : 'All sizes are in tokens. After a successful train, settings are locked. Vectors always go to Qdrant.'}
          </p>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="document-parser">Parsing</label>
              <select
                id="document-parser"
                value={form.parser}
                onChange={(event) =>
                  updateForm({ parser: event.target.value as ChunkingForm['parser'] })
                }
              >
                {PARSERS.map((parser) => (
                  <option key={parser.value} value={parser.value}>
                    {parser.label}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                {PARSERS.find((parser) => parser.value === form.parser)?.hint}
              </span>
            </div>
            <div className="field">
              <label htmlFor="chunking-method">Chunking technique</label>
              <select
                id="chunking-method"
                value={form.method}
                onChange={(event) => updateForm({ method: event.target.value as ChunkingMethod })}
              >
                {CHUNKING_METHODS.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                {CHUNKING_METHODS.find((method) => method.value === form.method)?.hint}
              </span>
            </div>
            <div className="locked-fields">
              <div className="locked-field">
                <span className="locked-label">Vector store</span>
                <span className="locked-value">qdrant</span>
              </div>
            </div>
            {form.method === 'hierarchical' ? (
              <>
                <NumberField
                  id="parent-tokens"
                  label="Parent chunk size (tokens)"
                  value={form.parentTokens}
                  limit={LIMITS.parentTokens}
                  hint={`${approxChars(form.parentTokens || 0)} · sections are packed up to this size`}
                  onChange={(parentTokens) => updateForm({ parentTokens })}
                />
                <NumberField
                  id="child-tokens"
                  label="Child chunk size (tokens)"
                  value={form.childTokens}
                  limit={LIMITS.childTokens}
                  hint={`${approxChars(form.childTokens || 0)} · what is searched`}
                  onChange={(childTokens) => updateForm({ childTokens })}
                />
                <NumberField
                  id="child-overlap-tokens"
                  label="Child overlap (tokens)"
                  value={form.childOverlapTokens}
                  limit={LIMITS.childOverlapTokens}
                  hint={approxChars(form.childOverlapTokens || 0)}
                  onChange={(childOverlapTokens) => updateForm({ childOverlapTokens })}
                />
              </>
            ) : form.method === 'semantic' ? (
              <>
                <NumberField
                  id="chunk-size"
                  label="Max words per chunk"
                  value={form.maxWords}
                  limit={LIMITS.maxWords}
                  hint="A chunk is closed before it grows past this many words"
                  onChange={(maxWords) => updateForm({ maxWords })}
                />
                <NumberField
                  id="chunk-overlap"
                  label="Split percentile"
                  value={form.percentile}
                  limit={LIMITS.percentile}
                  hint="Higher splits only at the biggest topic changes"
                  onChange={(percentile) => updateForm({ percentile })}
                />
              </>
            ) : (
              <>
                <NumberField
                  id="chunk-size"
                  label="Chunk size (tokens)"
                  value={form.chunkSize}
                  limit={LIMITS.chunkSize}
                  hint={approxChars(form.chunkSize || 0)}
                  onChange={(chunkSize) => updateForm({ chunkSize })}
                />
                <NumberField
                  id="chunk-overlap"
                  label="Chunk overlap (tokens)"
                  value={form.chunkOverlap}
                  limit={LIMITS.chunkOverlap}
                  hint={approxChars(form.chunkOverlap || 0)}
                  onChange={(chunkOverlap) => updateForm({ chunkOverlap })}
                />
              </>
            )}
            {!isDefaultForm(form) && (
              <button
                type="button"
                className="btn btn-ghost btn-reset"
                onClick={() => setForm(resetForm(form))}
              >
                Reset to defaults
              </button>
            )}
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

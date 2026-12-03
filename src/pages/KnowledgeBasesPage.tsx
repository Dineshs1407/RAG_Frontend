import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Trash2, X } from 'lucide-react'
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  formatCreatedAt,
  listKnowledgeBases,
  type KnowledgeBase,
} from '../lib/api'

export function KnowledgeBasesPage() {
  const navigate = useNavigate()
  const [items, setItems] = useState<KnowledgeBase[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isCreating, setIsCreating] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  const countLabel = useMemo(() => {
    const count = items.length
    return `${count} ${count === 1 ? 'folder' : 'folders'}`
  }, [items.length])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const data = await listKnowledgeBases()
        if (!cancelled) setItems(data)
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
  }, [])

  function resetForm() {
    setName('')
    setDescription('')
    setError('')
    setIsCreating(false)
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedName = name.trim()
    const trimmedDescription = description.trim()

    if (!trimmedName) {
      setError('Give the knowledge base a folder name')
      return
    }

    if (!trimmedDescription) {
      setError('Add a short description')
      return
    }

    setIsSubmitting(true)
    setError('')
    try {
      await createKnowledgeBase({
        name: trimmedName,
        description: trimmedDescription,
      })
      const data = await listKnowledgeBases()
      setItems(data)
      resetForm()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create knowledge base')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleDelete(event: MouseEvent, item: KnowledgeBase) {
    event.stopPropagation()
    if (deletingId) return
    const confirmed = window.confirm(
      `Delete “${item.name}”? Documents, training data, and chats will be removed.`,
    )
    if (!confirmed) return

    setDeletingId(item.id)
    setError('')
    try {
      await deleteKnowledgeBase(item.id)
      setItems((prev) => prev.filter((kb) => kb.id !== item.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete knowledge base')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <main className="page">
      <div className="page-header">
        <div className="page-header-copy">
          <p className="page-eyebrow">Filing room</p>
          <h1 className="page-title">Knowledge bases</h1>
          <p className="page-subhead">
            Each folder holds the documents you will later index, train, and chat with
          </p>
        </div>
        {!isCreating && (
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => setIsCreating(true)}
          >
            <Plus aria-hidden="true" />
            Create a knowledge base
          </button>
        )}
      </div>

      {isCreating && (
        <section className="create-panel" aria-labelledby="create-kb-title">
          <h2 id="create-kb-title" className="create-panel-title">
            New knowledge base
          </h2>
          <p className="create-panel-hint">Name the folder and describe what belongs inside it</p>
          <form className="form-grid" onSubmit={handleCreate}>
            <div className="field">
              <label htmlFor="kb-name">Folder name</label>
              <input
                id="kb-name"
                name="name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  if (error) setError('')
                }}
                placeholder="Product docs"
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="kb-description">Description</label>
              <textarea
                id="kb-description"
                name="description"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value)
                  if (error) setError('')
                }}
                placeholder="What this collection covers"
              />
            </div>
            {error && <p className="field-error">{error}</p>}
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                {isSubmitting ? 'Creating…' : 'Create folder'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={resetForm}
                disabled={isSubmitting}
              >
                <X aria-hidden="true" />
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <div className="section-label">
        <h2>All folders</h2>
        <span className="section-count">{countLabel}</span>
      </div>

      <div className="table-wrap">
        {isLoading ? (
          <div className="empty-state">
            <h3>Loading folders</h3>
            <p>Fetching knowledge bases from the API</p>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-mark" aria-hidden="true" />
            <h3>No knowledge bases yet</h3>
            <p>Create a folder to start collecting documents</p>
          </div>
        ) : (
          <table className="kb-table">
            <thead>
              <tr>
                <th scope="col">Knowledge base name</th>
                <th scope="col">Created</th>
                <th scope="col">Description</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  className="kb-row"
                  tabIndex={0}
                  onClick={() => navigate(`/knowledge-bases/${item.id}`)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      navigate(`/knowledge-bases/${item.id}`)
                    }
                  }}
                >
                  <td>
                    <div className="kb-name-cell">
                      <span
                        className="folder-tab"
                        style={{ background: item.tab_color }}
                        aria-hidden="true"
                      />
                      <p className="kb-name">{item.name}</p>
                    </div>
                  </td>
                  <td>
                    <span className="kb-created">{formatCreatedAt(item.created_at)}</span>
                  </td>
                  <td>
                    <p className="kb-description">{item.description}</p>
                  </td>
                  <td className="kb-actions-cell">
                    <button
                      type="button"
                      className="btn btn-ghost kb-delete-btn"
                      aria-label={`Delete ${item.name}`}
                      disabled={deletingId === item.id}
                      onClick={(event) => void handleDelete(event, item)}
                    >
                      <Trash2 aria-hidden="true" />
                      {deletingId === item.id ? 'Deleting…' : 'Delete'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!isCreating && error && <p className="field-error page-error">{error}</p>}
    </main>
  )
}

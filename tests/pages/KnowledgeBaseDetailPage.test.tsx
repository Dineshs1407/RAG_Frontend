import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createChatThread,
  getKnowledgeBase,
  getLatestTrainingRun,
  getTrainingRun,
  listChatThreads,
  listDocuments,
  startTrain,
  uploadDocument,
  type DocumentItem,
  type KnowledgeBase,
  type TrainingRun,
} from '../../src/lib/api'
import { KnowledgeBaseDetailPage } from '../../src/pages/KnowledgeBaseDetailPage'

vi.mock('../../src/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/api')>()),
  getKnowledgeBase: vi.fn(),
  listDocuments: vi.fn(),
  uploadDocument: vi.fn(),
  startTrain: vi.fn(),
  getTrainingRun: vi.fn(),
  getLatestTrainingRun: vi.fn(),
  listChatThreads: vi.fn(),
  createChatThread: vi.fn(),
}))

const kb: KnowledgeBase = {
  id: 'kb-1',
  name: 'Product docs',
  description: 'Specs and guides',
  s3_prefix: 'kb-1/',
  tab_color: '#b45309',
  created_at: '2026-01-15T12:30:00Z',
  updated_at: '2026-01-15T12:30:00Z',
}

const doc: DocumentItem = {
  id: 'd-1',
  knowledge_base_id: 'kb-1',
  filename: 'handbook.pdf',
  version_id: 'v-1',
  content_hash: 'sha256:abc',
  content_type: 'application/pdf',
  size_bytes: 2048,
  s3_key: 'kb-1/d-1/handbook.pdf',
  status: 'indexed',
  created_at: '2026-01-15T12:30:00Z',
}

const untrainedDoc: DocumentItem = {
  ...doc,
  id: 'd-2',
  filename: 'notes.md',
  version_id: 'v-2',
  content_hash: 'sha256:def',
  s3_key: 'kb-1/d-2/notes.md',
  status: 'uploaded',
}

function run(overrides: Partial<TrainingRun> = {}): TrainingRun {
  return {
    id: 'run-1',
    knowledge_base_id: 'kb-1',
    status: 'pending',
    chunking_method: 'fixed',
    chunk_size: 512,
    chunk_overlap: 50,
    vector_store: 'qdrant',
    embedding_model: 'titan',
    qdrant_collection: 'kb_1',
    doc_count: 0,
    chunk_count: 0,
    error: null,
    started_at: null,
    finished_at: null,
    created_at: '2026-01-15T12:30:00Z',
    ...overrides,
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/knowledge-bases/kb-1']}>
      <Routes>
        <Route path="/knowledge-bases/:id" element={<KnowledgeBaseDetailPage />} />
        <Route path="/knowledge-bases/:id/chats/:threadId" element={<p>Chat route</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('KnowledgeBaseDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getKnowledgeBase).mockResolvedValue(kb)
    vi.mocked(listDocuments).mockResolvedValue([untrainedDoc])
    vi.mocked(listChatThreads).mockResolvedValue([])
    vi.mocked(getLatestTrainingRun).mockResolvedValue(null)
  })

  it('renders folder details and the empty document state', async () => {
    vi.mocked(listDocuments).mockResolvedValue([])
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Product docs' })).toBeInTheDocument()
    expect(screen.getByText('Specs and guides')).toBeInTheDocument()
    expect(screen.getByText('No files in this folder yet')).toBeInTheDocument()
  })

  it('lists uploaded documents in trained and untrained groups', async () => {
    vi.mocked(listDocuments).mockResolvedValue([doc, untrainedDoc])
    vi.mocked(getLatestTrainingRun).mockResolvedValue(
      run({
        status: 'succeeded',
        chunking_method: 'recursive',
        chunk_size: 600,
        chunk_overlap: 50,
      }),
    )
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Untrained' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Trained' })).toBeInTheDocument()
    expect(screen.getByText('Chunking')).toBeInTheDocument()
    expect(screen.getByText('recursive (600/50)')).toBeInTheDocument()
    expect(screen.getByText('handbook.pdf')).toBeInTheDocument()
    expect(screen.getByText('notes.md')).toBeInTheDocument()
    expect(screen.getByText(/2\.0 KB · trained/)).toBeInTheDocument()
    expect(screen.getByText(/2\.0 KB · untrained/)).toBeInTheDocument()
  })

  it('shows a not-found state when the API returns a load error', async () => {
    vi.mocked(getKnowledgeBase).mockRejectedValue(new Error('gone for good'))
    renderPage()
    expect(await screen.findByText('Folder not found')).toBeInTheDocument()
    expect(screen.getByText('gone for good')).toBeInTheDocument()
  })

  it('shows the default not-found message when no folder is returned', async () => {
    vi.mocked(getKnowledgeBase).mockResolvedValue(null as unknown as KnowledgeBase)
    renderPage()
    expect(
      await screen.findByText('This knowledge base is missing or was removed'),
    ).toBeInTheDocument()
  })

  it('uploads selected files and refreshes the document list', async () => {
    vi.mocked(uploadDocument).mockResolvedValue(doc)
    vi.mocked(listDocuments).mockResolvedValueOnce([]).mockResolvedValue([doc])
    renderPage()
    await screen.findByText('No files in this folder yet')

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['hello'], 'handbook.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => expect(uploadDocument).toHaveBeenCalledWith('kb-1', file))
    expect(await screen.findByText('handbook.pdf')).toBeInTheDocument()
  })

  it('rejects files outside the allowed formats', async () => {
    vi.mocked(listDocuments).mockResolvedValue([])
    renderPage()
    await screen.findByText('No files in this folder yet')

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'notes.png', { type: 'image/png' })] },
    })

    expect(uploadDocument).not.toHaveBeenCalled()
    expect(
      await screen.findByText('Allowed file types: PDF, DOC, DOCX, TXT, MD'),
    ).toBeInTheDocument()
  })

  it('uploads an allowed Word file and skips a disallowed one', async () => {
    const wordDoc = { ...doc, filename: 'brief.doc', content_type: 'application/msword' }
    vi.mocked(uploadDocument).mockResolvedValue(wordDoc)
    vi.mocked(listDocuments).mockResolvedValueOnce([]).mockResolvedValue([wordDoc])
    renderPage()
    await screen.findByText('No files in this folder yet')

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const allowed = new File(['hello'], 'brief.doc', { type: 'application/msword' })
    fireEvent.change(input, {
      target: {
        files: [allowed, new File(['x'], 'notes.png', { type: 'image/png' })],
      },
    })

    await waitFor(() => expect(uploadDocument).toHaveBeenCalledTimes(1))
    expect(uploadDocument).toHaveBeenCalledWith('kb-1', allowed)
    expect(
      await screen.findByText('Allowed file types: PDF, DOC, DOCX, TXT, MD'),
    ).toBeInTheDocument()
    expect(await screen.findByText('brief.doc')).toBeInTheDocument()
  })

  it('ignores an upload change event with no files', async () => {
    vi.mocked(listDocuments).mockResolvedValue([])
    renderPage()
    await screen.findByText('No files in this folder yet')

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [] } })

    expect(uploadDocument).not.toHaveBeenCalled()
  })

  it('shows upload failures', async () => {
    vi.mocked(listDocuments).mockResolvedValue([])
    vi.mocked(uploadDocument).mockRejectedValue(new Error('File too large'))
    renderPage()
    await screen.findByText('No files in this folder yet')

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'big.pdf', { type: 'application/pdf' })] },
    })

    expect(await screen.findByText('File too large')).toBeInTheDocument()
  })

  it('uses a generic upload message for non-Error failures', async () => {
    vi.mocked(listDocuments).mockResolvedValue([])
    vi.mocked(uploadDocument).mockRejectedValue('bad')
    renderPage()
    await screen.findByText('No files in this folder yet')

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] },
    })

    expect(await screen.findByText('Upload failed')).toBeInTheDocument()
  })

  it('blocks training when overlap is not smaller than chunk size', async () => {
    const user = userEvent.setup()
    vi.mocked(listDocuments).mockResolvedValue([untrainedDoc])
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    const size = screen.getByLabelText(/chunk size/i)
    await user.clear(size)
    await user.type(size, '100')
    await user.clear(screen.getByLabelText(/chunk overlap/i))
    await user.type(screen.getByLabelText(/chunk overlap/i), '150')
    await user.click(screen.getByRole('button', { name: 'Start training' }))

    expect(screen.getByText('Chunk overlap must be less than chunk size')).toBeInTheDocument()
    expect(startTrain).not.toHaveBeenCalled()
  })

  it('starts training, then polls until it succeeds', async () => {
    const user = userEvent.setup()
    vi.mocked(listDocuments).mockResolvedValue([untrainedDoc])
    vi.mocked(startTrain).mockResolvedValue(run())
    vi.mocked(getTrainingRun).mockResolvedValue(
      run({ status: 'succeeded', chunk_count: 3, doc_count: 1 }),
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.click(screen.getByRole('button', { name: 'Start training' }))

    expect(await screen.findByText(/Training pending/)).toBeInTheDocument()
    expect(startTrain).toHaveBeenCalledWith('kb-1', {
      chunking_method: 'fixed',
      chunk_size: 512,
      chunk_overlap: 50,
      vector_store: 'qdrant',
      parser: 'layout_ocr',
    })

    expect(
      await screen.findByText(/Training succeeded · 3 chunks from 1 docs/, undefined, {
        timeout: 4000,
      }),
    ).toBeInTheDocument()
    expect(listDocuments).toHaveBeenCalledTimes(2)
  })

  it('disables Train when every document is already trained', async () => {
    vi.mocked(listDocuments).mockResolvedValue([doc])
    vi.mocked(getLatestTrainingRun).mockResolvedValue(
      run({ status: 'succeeded', chunk_count: 3, doc_count: 1 }),
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    expect(screen.getByRole('button', { name: /^train$/i })).toBeDisabled()
    expect(screen.queryByRole('heading', { name: 'Train knowledge base' })).not.toBeInTheDocument()
  })

  it('hides chunking settings when every document is untrained', async () => {
    vi.mocked(listDocuments).mockResolvedValue([untrainedDoc])
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    expect(screen.queryByText('Chunking')).not.toBeInTheDocument()
    expect(screen.queryByText(/fixed \(512\/50\)/)).not.toBeInTheDocument()
  })

  it('keeps Train enabled for untrained documents after a succeeded run', async () => {
    const user = userEvent.setup()
    vi.mocked(listDocuments).mockResolvedValue([doc, untrainedDoc])
    vi.mocked(getLatestTrainingRun).mockResolvedValue(
      run({ status: 'succeeded', chunk_count: 3, doc_count: 1 }),
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    expect(screen.getByRole('button', { name: /^train$/i })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /^train$/i }))
    expect(screen.getByRole('heading', { name: 'Train knowledge base' })).toBeInTheDocument()
    expect(screen.getByText(/Indexes 1 untrained document/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/chunking technique/i)).not.toBeInTheDocument()
  })

  it('sends recursive chunking when selected', async () => {
    const user = userEvent.setup()
    vi.mocked(startTrain).mockResolvedValue(run({ chunking_method: 'recursive' }))
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.selectOptions(screen.getByLabelText(/chunking technique/i), 'recursive')
    expect(screen.getByLabelText(/chunk size \(tokens\)/i)).toHaveValue(512)
    await user.click(screen.getByRole('button', { name: 'Start training' }))

    expect(startTrain).toHaveBeenCalledWith('kb-1', {
      chunking_method: 'recursive',
      chunk_size: 512,
      chunk_overlap: 50,
      vector_store: 'qdrant',
      parser: 'layout_ocr',
    })
  })

  it('sends hierarchical settings and shows their own fields', async () => {
    const user = userEvent.setup()
    vi.mocked(startTrain).mockResolvedValue(run({ chunking_method: 'hierarchical' }))
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.selectOptions(screen.getByLabelText(/chunking technique/i), 'hierarchical')
    expect(screen.queryByLabelText(/^chunk size/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/parent chunk size/i)).toHaveValue(1500)
    expect(screen.getByLabelText(/child overlap/i)).toHaveValue(60)

    const child = screen.getByLabelText(/child chunk size/i)
    await user.clear(child)
    await user.type(child, '250')
    expect(screen.getByRole('button', { name: 'Reset to defaults' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start training' }))

    expect(startTrain).toHaveBeenCalledWith('kb-1', {
      chunking_method: 'hierarchical',
      parent_chunk_tokens: 1500,
      child_chunk_tokens: 250,
      child_overlap_tokens: 60,
      vector_store: 'qdrant',
      parser: 'layout_ocr',
    })
  })

  it('sends semantic settings as max words and split percentile', async () => {
    const user = userEvent.setup()
    vi.mocked(startTrain).mockResolvedValue(run({ chunking_method: 'semantic' }))
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.selectOptions(screen.getByLabelText(/chunking technique/i), 'semantic')
    expect(screen.getByLabelText(/max words per chunk/i)).toHaveValue(350)
    const percentile = screen.getByLabelText(/split percentile/i)
    expect(percentile).toHaveValue(90)

    await user.clear(percentile)
    await user.type(percentile, '101')
    await user.click(screen.getByRole('button', { name: 'Start training' }))
    expect(screen.getByText('Split percentile must be between 0 and 100')).toBeInTheDocument()
    expect(startTrain).not.toHaveBeenCalled()

    await user.clear(percentile)
    await user.type(percentile, '80')
    await user.click(screen.getByRole('button', { name: 'Start training' }))
    expect(startTrain).toHaveBeenCalledWith('kb-1', {
      chunking_method: 'semantic',
      chunk_size: 350,
      chunk_overlap: 80,
      vector_store: 'qdrant',
      parser: 'layout_ocr',
    })
  })

  it('blocks hierarchical training when the child is not smaller than the parent', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.selectOptions(screen.getByLabelText(/chunking technique/i), 'hierarchical')
    const child = screen.getByLabelText(/child chunk size/i)
    await user.clear(child)
    await user.type(child, '1500')
    await user.click(screen.getByRole('button', { name: 'Start training' }))

    expect(
      screen.getByText('Child chunk size must be less than parent chunk size'),
    ).toBeInTheDocument()
    expect(startTrain).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(screen.getByLabelText(/child chunk size/i)).toHaveValue(300)
  })

  it('shows parent and child counts for a hierarchical run', async () => {
    vi.mocked(getLatestTrainingRun).mockResolvedValue(
      run({
        status: 'succeeded',
        chunking_method: 'hierarchical',
        chunk_size: null,
        chunk_overlap: null,
        parent_count: 2,
        chunk_count: 9,
        doc_count: 1,
        chunking_config: {
          method: 'hierarchical',
          parent_tokens: 1500,
          child_tokens: 300,
          child_overlap_tokens: 60,
        },
      }),
    )
    renderPage()

    expect(
      await screen.findByText(/2 parent and 9 child chunks from 1 docs · hierarchical/),
    ).toBeInTheDocument()
  })

  it('shows polling errors while training is running', async () => {
    const user = userEvent.setup()
    vi.mocked(startTrain).mockResolvedValue(run({ status: 'running' }))
    vi.mocked(getTrainingRun).mockRejectedValue(new Error('poll exploded'))
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.click(screen.getByRole('button', { name: 'Start training' }))

    expect(
      await screen.findByText('poll exploded', undefined, { timeout: 4000 }),
    ).toBeInTheDocument()
  })

  it('shows failed training errors and surfaces train request failures', async () => {
    const user = userEvent.setup()
    vi.mocked(startTrain).mockRejectedValueOnce(new Error('quota exceeded'))
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.click(screen.getByRole('button', { name: 'Start training' }))
    expect(await screen.findByText('quota exceeded')).toBeInTheDocument()

    vi.mocked(startTrain).mockRejectedValueOnce('weird')
    await user.click(screen.getByRole('button', { name: 'Start training' }))
    expect(await screen.findByText('Failed to start training')).toBeInTheDocument()
  })

  it('renders a failed training run with its error', async () => {
    const user = userEvent.setup()
    vi.mocked(startTrain).mockResolvedValue(run({ status: 'failed', error: 'Bedrock timeout' }))
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    await user.click(screen.getByRole('button', { name: 'Start training' }))

    expect(await screen.findByText('Bedrock timeout')).toBeInTheDocument()
  })

  it('closes the train panel', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: /^train$/i }))
    expect(screen.getByRole('heading', { name: 'Train knowledge base' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /close/i }))
    expect(screen.queryByRole('heading', { name: 'Train knowledge base' })).not.toBeInTheDocument()
  })

  it('opens the existing chat thread when one exists', async () => {
    const user = userEvent.setup()
    vi.mocked(listChatThreads).mockResolvedValue([
      {
        id: 't-existing',
        knowledge_base_id: 'kb-1',
        title: 'Earlier',
        created_at: '2026-01-15T12:30:00Z',
        updated_at: '2026-01-15T12:30:00Z',
      },
    ])
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: 'Chat' }))
    expect(await screen.findByText('Chat route')).toBeInTheDocument()
    expect(createChatThread).not.toHaveBeenCalled()
  })

  it('creates a new chat thread when none exist', async () => {
    const user = userEvent.setup()
    vi.mocked(createChatThread).mockResolvedValue({
      id: 't-new',
      knowledge_base_id: 'kb-1',
      title: 'New chat',
      created_at: '2026-01-15T12:30:00Z',
      updated_at: '2026-01-15T12:30:00Z',
    })
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: 'Chat' }))
    expect(await screen.findByText('Chat route')).toBeInTheDocument()
    expect(createChatThread).toHaveBeenCalledWith('kb-1')
  })

  it('shows an error and re-enables Chat when opening fails', async () => {
    const user = userEvent.setup()
    vi.mocked(listChatThreads).mockRejectedValue(new Error('chat service down'))
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: 'Chat' }))
    expect(await screen.findByText('chat service down')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chat' })).toBeEnabled()
  })

  it('uses a generic chat error for non-Error failures', async () => {
    const user = userEvent.setup()
    vi.mocked(listChatThreads).mockRejectedValue('nope')
    renderPage()
    await screen.findByRole('heading', { name: 'Product docs' })

    await user.click(screen.getByRole('button', { name: 'Chat' }))
    expect(await screen.findByText('Failed to start chat')).toBeInTheDocument()
  })
})

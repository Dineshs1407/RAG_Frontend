import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  listKnowledgeBases,
  type KnowledgeBase,
} from '../../src/lib/api'
import { KnowledgeBasesPage } from '../../src/pages/KnowledgeBasesPage'

const navigateMock = vi.fn()

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}))

vi.mock('../../src/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/api')>()),
  listKnowledgeBases: vi.fn(),
  createKnowledgeBase: vi.fn(),
  deleteKnowledgeBase: vi.fn(),
}))

const sampleKb: KnowledgeBase = {
  id: 'kb-1',
  name: 'Product docs',
  description: 'Specs and guides',
  s3_prefix: 'kb-1/',
  tab_color: '#b45309',
  created_at: '2026-01-15T12:30:00Z',
  updated_at: '2026-01-15T12:30:00Z',
}

function renderPage() {
  return render(
    <MemoryRouter>
      <KnowledgeBasesPage />
    </MemoryRouter>,
  )
}

describe('KnowledgeBasesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listKnowledgeBases).mockResolvedValue([])
  })

  it('shows the empty state when there are no knowledge bases', async () => {
    renderPage()
    expect(await screen.findByText('No knowledge bases yet')).toBeInTheDocument()
    expect(screen.getByText('0 folders')).toBeInTheDocument()
  })

  it('lists knowledge bases with singular and plural counts', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([sampleKb])
    renderPage()

    expect(await screen.findByText('Product docs')).toBeInTheDocument()
    expect(screen.getByText('Specs and guides')).toBeInTheDocument()
    expect(screen.getByText('1 folder')).toBeInTheDocument()
  })

  it('uses plural count for several folders', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([sampleKb, { ...sampleKb, id: 'kb-2' }])
    renderPage()
    expect(await screen.findByText('2 folders')).toBeInTheDocument()
  })

  it('navigates to a folder on click and on Enter or Space', async () => {
    const user = userEvent.setup()
    vi.mocked(listKnowledgeBases).mockResolvedValue([sampleKb])
    renderPage()

    const row = (await screen.findByText('Product docs')).closest('tr') as HTMLElement
    await user.click(row)
    expect(navigateMock).toHaveBeenLastCalledWith('/knowledge-bases/kb-1')

    row.focus()
    await user.keyboard('{Enter}')
    expect(navigateMock).toHaveBeenCalledTimes(2)

    await user.keyboard(' ')
    expect(navigateMock).toHaveBeenCalledTimes(3)

    await user.keyboard('a')
    expect(navigateMock).toHaveBeenCalledTimes(3)
  })

  it('shows the load error message', async () => {
    vi.mocked(listKnowledgeBases).mockRejectedValue(new Error('API unreachable'))
    renderPage()
    expect(await screen.findByText('API unreachable')).toBeInTheDocument()
  })

  it('falls back to a generic load error for non-Error rejections', async () => {
    vi.mocked(listKnowledgeBases).mockRejectedValue('boom')
    renderPage()
    expect(await screen.findByText('Failed to load')).toBeInTheDocument()
  })

  it('validates required fields before creating', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('No knowledge bases yet')

    await user.click(screen.getByRole('button', { name: /create a knowledge base/i }))
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    expect(screen.getByText('Give the knowledge base a folder name')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Folder name'), 'Docs')
    expect(screen.queryByText('Give the knowledge base a folder name')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    expect(screen.getByText('Add a short description')).toBeInTheDocument()
  })

  it('creates a knowledge base with trimmed values and closes the panel', async () => {
    const user = userEvent.setup()
    vi.mocked(createKnowledgeBase).mockResolvedValue(sampleKb)
    renderPage()
    await screen.findByText('No knowledge bases yet')

    await user.click(screen.getByRole('button', { name: /create a knowledge base/i }))
    await user.type(screen.getByLabelText('Folder name'), '  Product docs  ')
    await user.type(screen.getByLabelText('Description'), '  Specs  ')
    await user.click(screen.getByRole('button', { name: 'Create folder' }))

    await waitFor(() =>
      expect(createKnowledgeBase).toHaveBeenCalledWith({
        name: 'Product docs',
        description: 'Specs',
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'New knowledge base' })).not.toBeInTheDocument(),
    )
    expect(listKnowledgeBases).toHaveBeenCalledTimes(2)
  })

  it('shows the API error when creation fails and clears it while typing', async () => {
    const user = userEvent.setup()
    vi.mocked(createKnowledgeBase).mockRejectedValue(new Error('S3 is down'))
    renderPage()
    await screen.findByText('No knowledge bases yet')

    await user.click(screen.getByRole('button', { name: /create a knowledge base/i }))
    await user.type(screen.getByLabelText('Folder name'), 'Docs')
    await user.type(screen.getByLabelText('Description'), 'Desc')
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    expect(await screen.findByText('S3 is down')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Folder name'), 'x')
    expect(screen.queryByText('S3 is down')).not.toBeInTheDocument()
  })

  it('uses a generic message when creation fails with a non-Error', async () => {
    const user = userEvent.setup()
    vi.mocked(createKnowledgeBase).mockRejectedValue('nope')
    renderPage()
    await screen.findByText('No knowledge bases yet')

    await user.click(screen.getByRole('button', { name: /create a knowledge base/i }))
    await user.type(screen.getByLabelText('Folder name'), 'Docs')
    await user.type(screen.getByLabelText('Description'), 'Desc')
    await user.click(screen.getByRole('button', { name: 'Create folder' }))

    expect(await screen.findByText('Failed to create knowledge base')).toBeInTheDocument()
  })

  it('cancel resets the form and hides the panel', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('No knowledge bases yet')

    await user.click(screen.getByRole('button', { name: /create a knowledge base/i }))
    await user.type(screen.getByLabelText('Folder name'), 'Temp')
    await user.click(screen.getByRole('button', { name: /cancel/i }))

    expect(screen.queryByLabelText('Folder name')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /create a knowledge base/i }))
    expect(screen.getByLabelText('Folder name')).toHaveValue('')
  })

  it('deletes a knowledge base from the dashboard without navigating', async () => {
    const user = userEvent.setup()
    vi.mocked(listKnowledgeBases).mockResolvedValue([sampleKb])
    vi.mocked(deleteKnowledgeBase).mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()

    await screen.findByText('Product docs')
    await user.click(screen.getByRole('button', { name: 'Delete Product docs' }))

    await waitFor(() => expect(deleteKnowledgeBase).toHaveBeenCalledWith('kb-1'))
    expect(navigateMock).not.toHaveBeenCalled()
    expect(screen.queryByText('Product docs')).not.toBeInTheDocument()
  })
})

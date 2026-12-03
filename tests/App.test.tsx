import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { listKnowledgeBases } from '../src/lib/api'

vi.mock('../src/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/api')>()),
  listKnowledgeBases: vi.fn(),
}))

describe('App routing', () => {
  beforeEach(() => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([])
    window.history.pushState({}, '', '/')
  })

  it('renders the knowledge bases home page inside the app shell', async () => {
    render(<App />)

    expect(screen.getByRole('link', { name: /knowledge chat/i })).toBeInTheDocument()
    expect(await screen.findByText('No knowledge bases yet')).toBeInTheDocument()
  })

  it('redirects unknown paths back to the home page', async () => {
    window.history.pushState({}, '', '/does-not-exist')
    render(<App />)

    await waitFor(() => expect(window.location.pathname).toBe('/'))
    expect(await screen.findByText('No knowledge bases yet')).toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AppShell } from '../../src/components/AppShell'

describe('AppShell', () => {
  it('renders the brand header and the routed page inside the outlet', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<p>Routed page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: /knowledge chat/i })).toHaveAttribute('href', '/')
    expect(screen.getByText('Knowledge bases')).toBeInTheDocument()
    expect(screen.getByText('Routed page')).toBeInTheDocument()
  })
})

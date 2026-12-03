import { Link, Outlet } from 'react-router-dom'

export function AppShell() {
  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/">
          <span className="brand-mark" aria-hidden="true" />
          Knowledge Chat
        </Link>
        <span className="topbar-meta">Knowledge bases</span>
      </header>
      <Outlet />
    </div>
  )
}

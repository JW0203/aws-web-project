import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom'
import ListPage from './pages/ListPage'
import DetailPage from './pages/DetailPage'

export default function App() {
  return (
    <BrowserRouter>
      <div>
        <header className="app-header">
          <h1>PO Tracker</h1>
          <nav>
            <Link to="/">Purchase Orders</Link>
          </nav>
        </header>
        <Routes>
          <Route path="/" element={<ListPage />} />
          <Route path="/po/:id" element={<DetailPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </BrowserRouter>
  )
}

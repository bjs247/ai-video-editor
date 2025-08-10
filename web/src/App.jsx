import React from 'react'
import { Routes, Route, Link, useNavigate } from 'react-router-dom'
import { LoginPage } from './pages/Login.jsx'
import { RegisterPage } from './pages/Register.jsx'
import { DashboardPage } from './pages/Dashboard.jsx'
import { EditorPage } from './pages/Editor.jsx'
import { useAuth } from './auth/useAuth.js'

function TopBar() {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  return (
    <div className="topbar">
      <div className="brand"><Link to="/" style={{textDecoration:'none', color:'inherit'}}>Premiere‑Plus</Link></div>
      <div className="spacer" />
      {user ? (
        <>
          <div className="small">{user.email}</div>
          <button className="ghost" onClick={() => { logout(); nav('/login') }}>Logout</button>
        </>
      ) : (
        <>
          <Link to="/login"><button className="ghost">Login</button></Link>
          <Link to="/register"><button className="ghost">Register</button></Link>
        </>
      )}
    </div>
  )
}

export default function App() {
  return (
    <div className="app">
      <TopBar />
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/project/:id" element={<EditorPage />} />
      </Routes>
    </div>
  )
}

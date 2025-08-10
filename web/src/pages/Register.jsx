import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import { useAuth } from '../auth/useAuth'

export function RegisterPage() {
  const nav = useNavigate()
  const { setAuth } = useAuth()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    try {
      const { data } = await api.post('/api/auth/register', { email, name, password })
      setAuth(data.token, data.user)
      nav('/')
    } catch (e) {
      setError(e.response?.data?.error || 'Registration failed')
    }
  }

  return (
    <div className="container-center">
      <form className="card" onSubmit={onSubmit}>
        <h2>Create account</h2>
        <input placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} />
        <input placeholder="Name (optional)" value={name} onChange={e=>setName(e.target.value)} />
        <input type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} />
        {error && <div className="small" style={{color:'#ff6b6b'}}>{error}</div>}
        <button type="submit">Register</button>
        <div className="small">Already have an account? <Link to="/login">Login</Link></div>
      </form>
    </div>
  )
}

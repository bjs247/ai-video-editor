import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { useAuth } from '../auth/useAuth'

export function DashboardPage() {
  const { token } = useAuth()
  const nav = useNavigate()
  const qc = useQueryClient()
  const [name, setName] = useState('')

  const { data, isLoading, error } = useQuery({
    queryKey: ['projects'],
    queryFn: async () => {
      if (!token) return { projects: [] }
      const { data } = await api.get('/api/projects')
      return data
    }
  })

  const createProject = useMutation({
    mutationFn: async () => {
      const { data } = await api.post('/api/projects', { name: name || 'Untitled Project' })
      return data
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['projects'] })
      nav(`/project/${data.id}`)
    }
  })

  if (!token) {
    return (
      <div className="container-center">
        <div className="card">
          <h2>Welcome to Premiere‑Plus</h2>
          <p className="small">Please log in to manage your projects.</p>
          <div style={{display:'flex', gap:8}}>
            <Link to="/login"><button>Login</button></Link>
            <Link to="/register"><button className="ghost">Register</button></Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{padding:16}}>
      <div style={{display:'flex', gap:8, marginBottom:16}}>
        <input placeholder="New project name" value={name} onChange={e=>setName(e.target.value)} />
        <button onClick={() => createProject.mutate()} disabled={createProject.isLoading}>Create Project</button>
      </div>
      {isLoading && <div className="small">Loading…</div>}
      {error && <div className="small" style={{color:'#ff6b6b'}}>Failed: {String(error.message||error)}</div>}
      <div style={{display:'grid', gap:12, gridTemplateColumns:'repeat(auto-fit, minmax(260px, 1fr))'}}>
        {(data?.projects || []).map(p => (
          <Link key={p.id} to={`/project/${p.id}`} style={{textDecoration:'none'}}>
            <div className="card" style={{gap:6}}>
              <div style={{fontWeight:700}}>{p.name}</div>
              <div className="small">Updated {new Date(p.updatedAt).toLocaleString()}</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}

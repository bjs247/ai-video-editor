const express = require('express')
const { v4: uuidv4 } = require('uuid')
const { db } = require('../lib/db')
const { requireAuth } = require('../lib/auth')

const projectsRouter = express.Router()

const q = {
  list: db.prepare(`SELECT id, userId, name, createdAt, updatedAt FROM projects WHERE userId = ? ORDER BY updatedAt DESC`),
  get: db.prepare(`SELECT * FROM projects WHERE id = ? AND userId = ?`),
  insert: db.prepare(`INSERT INTO projects (id, userId, name, timeline, settings, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)`),
  update: db.prepare(`UPDATE projects SET name=?, timeline=?, settings=?, updatedAt=? WHERE id=? AND userId=?`),
  del: db.prepare(`DELETE FROM projects WHERE id = ? AND userId = ?`),
  createJob: db.prepare(`INSERT INTO jobs (id, userId, projectId, status, progress, payload, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
}

projectsRouter.get('/projects', requireAuth, (req, res) => {
  const rows = q.list.all(req.user.id)
  res.json({ projects: rows })
})

projectsRouter.post('/projects', requireAuth, (req, res) => {
  const { name } = req.body || {}
  const id = uuidv4()
  const now = new Date().toISOString()
  const timeline = JSON.stringify({ version: 1, clips: [] })
  const settings = JSON.stringify({ fps: 30 })
  q.insert.run(id, req.user.id, name || 'Untitled Project', timeline, settings, now, now)
  res.status(201).json({ id, name: name || 'Untitled Project' })
})

projectsRouter.get('/projects/:id', requireAuth, (req, res) => {
  const p = q.get.get(req.params.id, req.user.id)
  if (!p) return res.status(404).json({ error: 'not found' })
  res.json({ project: p })
})

projectsRouter.patch('/projects/:id', requireAuth, (req, res) => {
  const { name, timeline, settings } = req.body || {}
  const existing = q.get.get(req.params.id, req.user.id)
  if (!existing) return res.status(404).json({ error: 'not found' })
  const now = new Date().toISOString()
  const timelineStr = typeof timeline === 'string' ? timeline : (timeline ? JSON.stringify(timeline) : existing.timeline)
  const settingsStr = typeof settings === 'string' ? settings : (settings ? JSON.stringify(settings) : existing.settings)
  q.update.run(name || existing.name, timelineStr, settingsStr, now, req.params.id, req.user.id)
  res.json({ ok: true, updatedAt: now })
})

projectsRouter.delete('/projects/:id', requireAuth, (req, res) => {
  q.del.run(req.params.id, req.user.id)
  res.json({ ok: true })
})

projectsRouter.post('/projects/:id/export', requireAuth, (req, res) => {
  const existing = q.get.get(req.params.id, req.user.id)
  if (!existing) return res.status(404).json({ error: 'not found' })
  const jobId = uuidv4()
  const now = new Date().toISOString()
  const payload = existing.timeline || '{}'
  q.createJob.run(jobId, req.user.id, req.params.id, 'queued', 0, payload, now, now)
  res.status(202).json({ jobId })
})

module.exports = { projectsRouter }

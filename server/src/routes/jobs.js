const path = require('path')
const express = require('express')
const { db } = require('../lib/db')
const { requireAuth } = require('../lib/auth')

const jobsRouter = express.Router()
const UPLOAD_DIR = process.env.UPLOAD_DIR || 'uploads'

const q = {
  getJob: db.prepare(`SELECT * FROM jobs WHERE id = ? AND userId = ?`)
}

jobsRouter.get('/jobs/:id', requireAuth, (req, res) => {
  const j = q.getJob.get(req.params.id, req.user.id)
  if (!j) return res.status(404).json({ error: 'not found' })
  const downloadUrl = (j.status === 'succeeded' && j.resultPath) ? `/uploads/${j.resultPath}` : null
  res.json({ job: { id: j.id, status: j.status, progress: j.progress, error: j.error, downloadUrl } })
})

module.exports = { jobsRouter }

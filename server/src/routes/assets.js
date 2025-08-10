const path = require('path')
const fs = require('fs')
const express = require('express')
const multer = require('multer')
const { v4: uuidv4 } = require('uuid')
const { db } = require('../lib/db')
const { requireAuth } = require('../lib/auth')
const { probe } = require('../lib/ffmpeg')

const assetsRouter = express.Router()
const UPLOAD_DIR = process.env.UPLOAD_DIR || 'uploads'

const q = {
  getProject: db.prepare(`SELECT * FROM projects WHERE id = ? AND userId = ?`),
  listAssets: db.prepare(`SELECT * FROM assets WHERE projectId = ? AND userId = ? ORDER BY createdAt DESC`),
  insertAsset: db.prepare(`INSERT INTO assets (id, userId, projectId, name, type, path, duration, width, height, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  deleteAsset: db.prepare(`DELETE FROM assets WHERE id = ? AND userId = ?`),
  getAsset: db.prepare(`SELECT * FROM assets WHERE id = ? AND userId = ?`),
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }) }

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const projectId = req.params.id || req.body.projectId
    const dest = path.join(__dirname, '..', '..', UPLOAD_DIR, 'assets', req.user.id, projectId)
    ensureDir(dest)
    cb(null, dest)
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname) || '.bin'
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9._-]/g, '_')
    const name = `${Date.now()}_${base}${ext}`
    cb(null, name)
  }
})

const upload = multer({ storage })

assetsRouter.get('/projects/:id/assets', requireAuth, (req, res) => {
  const p = q.getProject.get(req.params.id, req.user.id)
  if (!p) return res.status(404).json({ error: 'project not found' })

  const base = `${req.protocol}://${req.get('host')}`
  const rows = q.listAssets.all(req.params.id, req.user.id).map(a => ({
    ...a,
    url: `${base}/uploads/${a.path.replace(/\\\\/g,'/')}`
  }))
  res.json({ assets: rows })
})

assetsRouter.post('/projects/:id/assets', requireAuth, upload.single('file'), async (req, res) => {
  const p = q.getProject.get(req.params.id, req.user.id)
  if (!p) return res.status(404).json({ error: 'project not found' })
  const id = uuidv4()
  const now = new Date().toISOString()

  const rel = path.join('assets', req.user.id, req.params.id, req.file.filename).replace(/\\\\/g,'/')
  let meta = { duration: null, width: null, height: null }
  try {
    meta = await probe(path.join(req.file.destination, req.file.filename))
  } catch {}

  const ext = (path.extname(req.file.originalname) || '').toLowerCase()
  const type = ('.mp4 .mov .m4v .webm'.split(' ').includes(ext)) ? 'video' :
               ('.mp3 .wav .aac .m4a .ogg'.split(' ').includes(ext)) ? 'audio' : 'unknown'

  q.insertAsset.run(id, req.user.id, req.params.id, req.file.originalname, type, rel, meta.duration, meta.width, meta.height, now)

  const base = `${req.protocol}://${req.get('host')}`
  res.status(201).json({
    id,
    name: req.file.originalname,
    type,
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    path: rel,
    url: `${base}/uploads/${rel}`
  })
})

assetsRouter.delete('/assets/:assetId', requireAuth, (req, res) => {
  const a = q.getAsset.get(req.params.assetId, req.user.id)
  if (!a) return res.status(404).json({ error: 'not found' })
  try { fs.unlinkSync(path.join(__dirname, '..', '..', UPLOAD_DIR, a.path)) } catch {}
  q.deleteAsset.run(req.params.assetId, req.user.id)
  res.json({ ok: true })
})

module.exports = { assetsRouter }

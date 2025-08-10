const path = require('path')
const fs = require('fs')
const express = require('express')
const cors = require('cors')
const dotenv = require('dotenv')
const { db } = require('./lib/db')
const { authRouter } = require('./routes/auth')
const { projectsRouter } = require('./routes/projects')
const { assetsRouter } = require('./routes/assets')
const { jobsRouter } = require('./routes/jobs')
const { initJobWorker } = require('./lib/worker')

dotenv.config()

const app = express()
const PORT = process.env.PORT || 8080
const ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173'
const UPLOAD_DIR = process.env.UPLOAD_DIR || 'uploads'

app.use(cors({ origin: ORIGIN, credentials: true }))
app.use(express.json({ limit: '10mb' }))

// Ensure upload directories exist
fs.mkdirSync(path.join(__dirname, '..', UPLOAD_DIR), { recursive: true })
app.use('/uploads', express.static(path.join(__dirname, '..', UPLOAD_DIR)))

app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() })
})

app.use('/api/auth', authRouter)
app.use('/api', projectsRouter)
app.use('/api', assetsRouter)
app.use('/api', jobsRouter)

// Boot job worker (simple in-process consumer)
initJobWorker()

app.listen(PORT, () => {
  console.log(`Premiere-Plus server listening on http://localhost:${PORT}`)
})

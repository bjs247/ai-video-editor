const path = require('path')
const fs = require('fs')
const { db } = require('./db')
const { exportCutConcat } = require('./ffmpeg')

const UPLOAD_DIR = process.env.UPLOAD_DIR || 'uploads'
const jobsQuery = {
  getNext: db.prepare(`SELECT * FROM jobs WHERE status = 'queued' ORDER BY createdAt ASC LIMIT 1`),
  setStatus: db.prepare(`UPDATE jobs SET status=?, progress=?, updatedAt=?, error=?, resultPath=? WHERE id=?`),
  getProject: db.prepare(`SELECT * FROM projects WHERE id = ?`),
  getAssetsForProject: db.prepare(`SELECT * FROM assets WHERE projectId = ?`),
}

let running = false

async function processJob(job) {
  const now = new Date().toISOString()
  jobsQuery.setStatus.run('running', 0, now, null, null, job.id)

  try {
    const project = jobsQuery.getProject.get(job.projectId)
    const assets = jobsQuery.getAssetsForProject.all(job.projectId) || []
    const timeline = JSON.parse(project.timeline || '{"clips":[]}')

    // Build ordered list of clips (video track only for export)
    const clips = (timeline.clips || []).slice().sort((a,b) => (a.start||0) - (b.start||0))
    const segments = clips.map(c => {
      const asset = assets.find(a => a.id === c.assetId)
      const absPath = path.join(__dirname, '..', '..', UPLOAD_DIR, asset.path)
      return { path: absPath, in: c.in || 0, duration: c.duration || Math.max(0, (asset.duration||0) - (c.in||0)) }
    }).filter(s => s.duration > 0.05)

    if (segments.length === 0) throw new Error('No timeline clips to export')

    const outRel = path.join('exports', `${job.id}.mp4`)
    const outAbs = path.join(__dirname, '..', '..', UPLOAD_DIR, outRel)
    fs.mkdirSync(path.dirname(outAbs), { recursive: true })

    await exportCutConcat(segments, outAbs)

    jobsQuery.setStatus.run('succeeded', 1, new Date().toISOString(), null, outRel, job.id)
  } catch (e) {
    jobsQuery.setStatus.run('failed', 1, new Date().toISOString(), String(e.message || e), null, job.id)
  }
}

function initJobWorker() {
  if (running) return
  running = true
  setInterval(async () => {
    try {
      const job = jobsQuery.getNext.get()
      if (job) await processJob(job)
    } catch (e) {
      // swallow to keep worker alive
    }
  }, 1000)
}

module.exports = { initJobWorker }

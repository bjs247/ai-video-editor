const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')

const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg'
const FFPROBE_BIN = process.env.FFPROBE_BIN || 'ffprobe'

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts })
    let out = ''
    let err = ''
    p.stdout.on('data', d => { out += d.toString() })
    p.stderr.on('data', d => { err += d.toString() })
    p.on('error', reject)
    p.on('close', code => {
      if (code === 0) resolve({ code, out, err })
      else reject(new Error(err || out || `Command failed with code ${code}`))
    })
  })
}

async function probe(filePath) {
  try {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format', '-show_streams',
      filePath
    ]
    const { out } = await run(FFPROBE_BIN, args)
    const data = JSON.parse(out)
    const format = data.format || {}
    const streams = data.streams || []
    const vStream = streams.find(s => s.codec_type === 'video')
    const duration = parseFloat(format.duration || vStream?.duration || '0') || null
    const width = vStream?.width || null
    const height = vStream?.height || null
    return { duration, width, height }
  } catch (e) {
    return { duration: null, width: null, height: null }
  }
}

/**
 * Cut-only export via segment -> concat demuxer. Re-encodes segments to uniform H.264/AAC
 * and then concatenates with stream copy for a fast final merge.
 * 
 * @param {Array<{path:string,in:number,duration:number}>} clips
 * @param {string} outPath
 */
async function exportCutConcat(clips, outPath) {
  const tmpDir = path.join(path.dirname(outPath), 'tmp_' + path.basename(outPath, path.extname(outPath)))
  fs.mkdirSync(tmpDir, { recursive: true })
  const segments = []

  // Generate segments with consistent encoding
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i]
    const seg = path.join(tmpDir, `seg_${String(i).padStart(4,'0')}.mp4`)
    const args = [
      '-ss', String(Math.max(0, c.in || 0)),
      '-t', String(Math.max(0.1, c.duration || 0.1)),
      '-i', c.path,
      '-map', '0:v:0?', '-map', '0:a:0?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
      '-c:a', 'aac', '-b:a', '192k',
      '-movflags', '+faststart',
      '-y', seg
    ]
    await run(FFMPEG_BIN, args)
    segments.push(seg)
  }

  // Create concat list (Windows-safe; normalize slashes and quote paths)
  const fileList = path.join(tmpDir, 'concat.txt')
  const lines = segments.map(s => {
    const p = s.replace(/\\/g, '/')
    return `file ${JSON.stringify(p)}`
  }).join('\n')
  fs.writeFileSync(fileList, lines, 'utf8')

  // Concat with stream copy (since all segs share codec/params)
  const args = [
    '-f', 'concat', '-safe', '0',
    '-i', fileList,
    '-c', 'copy',
    '-movflags', '+faststart',
    '-y', outPath
  ]
  await run(FFMPEG_BIN, args)

  // Cleanup tmp
  segments.forEach(s => { try { fs.unlinkSync(s) } catch {} })
  try { fs.unlinkSync(fileList) } catch {}
  try { fs.rmdirSync(tmpDir) } catch {}

  return outPath
}

module.exports = { probe, exportCutConcat }

import React, { useEffect, useRef, useState } from "react"
import { useParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "../api/client"
import { useAuth } from "../auth/useAuth"

const initialState = {
  assets: [],
  clips: [],
  playhead: 0,
  playing: false,
  pps: 120,
  selectedClipId: null,
  followPlayhead: true,
  snap: true,
}

function sortClips(clips){ return [...clips].sort((a,b)=>a.start-b.start) }
function clamp(n,min,max){ return Math.max(min, Math.min(max,n)) }
function uid(){ return Math.random().toString(36).slice(2) }

function ensureNoOverlap(clips, clipId) {
  const idx = clips.findIndex(c=>c.id===clipId)
  if (idx===-1) return clips
  const me = {...clips[idx]}
  const sameTrack = clips.filter(c=>c.track===me.track && c.id!==me.id).sort((a,b)=>a.start-b.start)
  const prev = sameTrack.filter(c=>c.start <= me.start).slice(-1)[0]
  const next = sameTrack.find(c=>c.start > me.start)
  let minStart = 0
  if (prev) minStart = prev.start + prev.duration
  let maxStart = Infinity
  if (next) maxStart = next.start - me.duration
  me.start = clamp(me.start, minStart, (maxStart===Infinity?me.start:Math.max(minStart,maxStart)))
  const out = [...clips]
  out[idx] = me
  return out
}
function insertNonOverlapping(existing, clip) {
  const clips = [...existing, clip]
  const sorted = sortClips(clips)
  return ensureNoOverlap(sorted, clip.id)
}

function reducer(state, action){
  switch (action.type) {
    case "SET_ASSETS": return { ...state, assets: action.assets }
    case "LOAD_TIMELINE": return { ...state, clips: action.clips || [] }
    case "ADD_CLIP": {
      const id = action.id || uid()
      const clip = { id, assetId: action.assetId, start: action.start, duration: action.duration, in: action.inpoint || 0, track: action.track || 0, kind: action.kind || "video" }
      const clips = insertNonOverlapping(sortClips(state.clips), clip)
      return { ...state, clips, selectedClipId: id }
    }
    case "SET_CLIP_DURATION": {
      const { id, duration } = action
      return { ...state, clips: state.clips.map(c => c.id===id ? { ...c, duration: Math.max(0.1, duration) } : c) }
    }
    case "MOVE_CLIP": {
      const { id, start } = action
      const clips = sortClips(state.clips.map(c=>c.id===id?{...c,start}:c))
      return { ...state, clips: ensureNoOverlap(clips, id) }
    }
    case "TRIM_LEFT": {
      const { id, newStart } = action
      const clips = state.clips.map(c => {
        if (c.id !== id) return c
        const right = c.start + c.duration
        const delta = newStart - c.start
        let newIn = (c.in||0) + delta
        let newDur = right - newStart
        if (newIn < 0) { newDur += newIn; newIn = 0 }
        if (newDur < 0.1) { newDur = 0.1 }
        return { ...c, start: newStart, in: newIn, duration: newDur }
      })
      const sorted = sortClips(clips)
      return { ...state, clips: ensureNoOverlap(sorted, id) }
    }
    case "TRIM_RIGHT": {
      const { id, newEnd } = action
      const clips = state.clips.map(c => c.id===id ? { ...c, duration: Math.max(0.1, newEnd - c.start) } : c )
      const sorted = sortClips(clips)
      return { ...state, clips: ensureNoOverlap(sorted, id) }
    }
    case "SPLIT_AT": {
      const { id, at } = action
      const i = state.clips.findIndex(c=>c.id===id)
      if (i === -1) return state
      const c = state.clips[i]
      const t = clamp(at, c.start + 0.05, c.start + c.duration - 0.05)
      const leftDur = t - c.start
      const rightDur = (c.start + c.duration) - t
      const right = { ...c, id: uid(), start: t, in: (c.in||0) + leftDur, duration: rightDur }
      const left  = { ...c, duration: leftDur }
      const next = [...state.clips]
      next.splice(i, 1, left, right)
      return { ...state, clips: sortClips(next), selectedClipId: right.id }
    }
    case "DELETE_CLIP": return { ...state, clips: state.clips.filter(c=>c.id!==action.id) }
    case "SET_PLAYHEAD": return { ...state, playhead: Math.max(0, action.time), playing: action.autoplay ? true : state.playing }
    case "PLAY": return { ...state, playing: true }
    case "PAUSE": return { ...state, playing: false }
    case "TOGGLE_PLAY": return { ...state, playing: !state.playing }
    case "SET_PPS": return { ...state, pps: clamp(action.pps, 40, 400) }
    case "SELECT_CLIP": return { ...state, selectedClipId: action.id }
    case "FOLLOW_PLAYHEAD": return { ...state, followPlayhead: !!action.value }
    case "SNAP": return { ...state, snap: !!action.value }
    default: return state
  }
}

// API hooks
function useProject(id){
  return useQuery({ queryKey: ["project", id], queryFn: async () => (await api.get(`/api/projects/${id}`)).data.project, refetchOnWindowFocus: false })
}
function useAssets(id){
  return useQuery({ queryKey: ["assets", id], queryFn: async () => (await api.get(`/api/projects/${id}/assets`)).data.assets, refetchOnWindowFocus: false })
}

function absUrl(u) { try { return new URL(u, api.defaults.baseURL).href } catch { return u } }

// Read media duration using a temporary <video>
function getMediaDuration(url) {
  return new Promise((resolve) => {
    try {
      const v = document.createElement("video")
      v.preload = "metadata"
      v.src = url
      const done = (d) => { resolve(Number.isFinite(d) ? d : null); cleanup() }
      const cleanup = () => { v.removeAttribute("src"); v.load() }
      v.onloadedmetadata = () => done(v.duration)
      v.onerror = () => done(null)
      // If metadata never fires (rare), timeout after 8s
      setTimeout(() => done(null), 8000)
    } catch { resolve(null) }
  })
}

function getActiveClipAt(state, t){
  const ordered = sortClips(state.clips.filter(c=>c.kind!=="audio"))
  return ordered.find(c => t >= c.start && t < c.start + c.duration) || null
}
function formatTime(t) {
  const s = Math.max(0, t)
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  const ms = Math.floor((s - Math.floor(s)) * 1000)
  return `${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}.${String(ms).padStart(3,"0")}`
}
function formatSeconds(s) {
  if (!isFinite(s)) return "00:00"
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`
}

export function EditorPage() {
  const { id } = useParams()
  const { token } = useAuth()
  const qc = useQueryClient()
  const [state, dispatch] = React.useReducer(reducer, initialState)
  const scrollRef = useRef(null)
  const videoRef = useRef(null)

  const project = useProject(id)
  const assetsQ = useAssets(id)

  useEffect(() => { if (assetsQ.data) dispatch({ type:"SET_ASSETS", assets: assetsQ.data }) }, [assetsQ.data])
  useEffect(() => {
    if (project.data) {
      try { const t = JSON.parse(project.data.timeline || "{}"); dispatch({ type:"LOAD_TIMELINE", clips: t.clips || [] }) } catch {}
    }
  }, [project.data])

  async function onFiles(files) {
    for (const file of files) {
      const form = new FormData()
      form.append("file", file)
      await api.post(`/api/projects/${id}/assets`, form, { headers: { "Content-Type":"multipart/form-data" } })
    }
    qc.invalidateQueries({ queryKey: ["assets", id] })
  }

  const saveMutation = useMutation({ mutationFn: async () => {
    const timeline = JSON.stringify({ version:1, clips: state.clips })
    await api.patch(`/api/projects/${id}`, { timeline })
  }})
  const exportMutation = useMutation({ mutationFn: async () => (await api.post(`/api/projects/${id}/export`)).data })
  const [jobId, setJobId] = useState(null)
  const [job, setJob] = useState(null)

  useEffect(() => {
    if (!jobId) return
    const iv = setInterval(async () => {
      const { data } = await api.get(`/api/jobs/${jobId}`)
      setJob(data.job)
      if (data.job.status === "succeeded" || data.job.status === "failed") clearInterval(iv)
    }, 1200)
    return () => clearInterval(iv)
  }, [jobId])

  // Keyboard: toggle video + state together
  useEffect(() => {
    function onKey(e){
      if (e.target && ("value" in e.target)) return
      if (e.code === "Space") {
        e.preventDefault()
        const v = videoRef.current
        if (!state.playing) { const p = v?.play?.(); if (p && p.catch) p.catch(()=>{}); dispatch({ type:"PLAY" }) }
        else { v?.pause?.(); dispatch({ type:"PAUSE" }) }
      }
      if (e.code === "Delete") { if (state.selectedClipId) dispatch({ type:"DELETE_CLIP", id: state.selectedClipId }) }
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyS") { e.preventDefault(); saveMutation.mutate() }
      if (e.code === "ArrowRight") { e.preventDefault(); dispatch({ type:"SET_PLAYHEAD", time: state.playhead + 0.033 }) }
      if (e.code === "ArrowLeft") { e.preventDefault(); dispatch({ type:"SET_PLAYHEAD", time: Math.max(0, state.playhead - 0.033) }) }
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyB") { e.preventDefault(); onSplit() }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [state.playing, state.playhead, state.selectedClipId])

  function timelineDuration(s) {
    const max = s.clips.reduce((m,c)=>Math.max(m, c.start + c.duration), 0)
    return Math.max(10, Math.ceil(max + 2))
  }
  const width = Math.max(1000, timelineDuration(state) * state.pps)

  const activeClip = getActiveClipAt(state, state.playhead)
  const activeAsset = activeClip ? state.assets.find(a=>a.id===activeClip.assetId) : null
  const [activeClipId, setActiveClipId] = useState(null)

  // Video-driven playback
  const rafRef = useRef(0)
  useEffect(() => {
    if (!state.playing) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; return }
    function tick(){
      const video = videoRef.current
      const clip = getActiveClipAt(state, state.playhead)
      if (video && clip) {
        const t = clip.start + Math.max(0, (video.currentTime || 0) - (clip.in || 0))
        if (Math.abs(t - state.playhead) > 0.016) dispatch({ type:"SET_PLAYHEAD", time: t })
        if (t > clip.start + clip.duration) { video.pause(); dispatch({ type:"PAUSE" }) }
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [state.playing, state.clips, state.assets])

  // Keep <video> aligned (seek on clip change / scrubs)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const clip = activeClip
    if (!clip) { video.pause(); setActiveClipId(null); return }

    const asset = activeAsset
    const desiredSrc = absUrl(asset?.url || "")
    const vt = (clip.in || 0) + (state.playhead - clip.start)

    if (clip.id !== activeClipId || !video.src || video.src !== desiredSrc) {
      if (video.src !== desiredSrc) video.src = desiredSrc
      const doSeek = () => {
        try { video.currentTime = Math.max(0, vt) } catch {}
        if (state.playing) { const p = video.play(); if (p && p.catch) p.catch(()=>{}) }
      }
      if (isFinite(video.duration)) doSeek()
      else {
        const onMeta = () => { doSeek(); video.removeEventListener("loadedmetadata", onMeta) }
        video.addEventListener("loadedmetadata", onMeta)
      }
      setActiveClipId(clip.id)
      return
    }

    if (!state.playing) {
      const drift = Math.abs((video.currentTime ?? 0) - vt)
      if (drift > 0.05) { try { video.currentTime = Math.max(0, vt) } catch {} }
    }
  }, [state.playhead, state.playing, activeClip?.id, activeAsset?.url])

  // Drop: if asset duration missing, auto-detect and expand clip
  async function dropOnTimeline(e, trackIndex) {
    e.preventDefault()
    const assetId = e.dataTransfer.getData("text/assetId")
    if (!assetId) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left + scrollRef.current.scrollLeft
    let start = Math.max(0, x / state.pps)
    if (state.snap) start = Math.round(start * 10) / 10
    const asset = state.assets.find(a=>a.id===assetId)
    const clipId = uid()
    const placeholder = Math.max(0.1, asset?.duration || 5)
    const kind = (asset?.type==="audio" ? "audio" : "video")
    dispatch({ type:"ADD_CLIP", id: clipId, assetId, start, duration: placeholder, inpoint: 0, track: trackIndex, kind })

    if (!asset?.duration || asset.duration < 0.2) {
      const real = await getMediaDuration(absUrl(asset.url))
      if (real && real > placeholder + 0.01) {
        dispatch({ type:"SET_CLIP_DURATION", id: clipId, duration: real })
      }
    }
  }

  function onSplit() {
    const target = state.selectedClipId
      ? state.clips.find(c=>c.id===state.selectedClipId)
      : getActiveClipAt(state, state.playhead)
    if (!target) return
    if (state.playhead <= target.start + 0.05 || state.playhead >= target.start + target.duration - 0.05) return
    dispatch({ type:"SPLIT_AT", id: target.id, at: state.playhead })
  }
  function trimLeftToPlayhead() {
    const target = state.selectedClipId
      ? state.clips.find(c=>c.id===state.selectedClipId)
      : getActiveClipAt(state, state.playhead)
    if (!target) return
    if (state.playhead <= target.start + 0.05) return
    dispatch({ type:"TRIM_LEFT", id: target.id, newStart: state.playhead })
  }
  function trimRightToPlayhead() {
    const target = state.selectedClipId
      ? state.clips.find(c=>c.id===state.selectedClipId)
      : getActiveClipAt(state, state.playhead)
    if (!target) return
    if (state.playhead >= target.start + target.duration - 0.05) return
    dispatch({ type:"TRIM_RIGHT", id: target.id, newEnd: state.playhead })
  }
  function fitToSource() {
    const target = state.selectedClipId ? state.clips.find(c=>c.id===state.selectedClipId) : null
    if (!target) return
    const video = videoRef.current
    const full = (video && Number.isFinite(video.duration)) ? video.duration : null
    if (full && full > 0) {
      const dur = Math.max(0.1, full - (target.in || 0))
      dispatch({ type:"SET_CLIP_DURATION", id: target.id, duration: dur })
    }
  }

  function rulerClick(e){
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left + scrollRef.current.scrollLeft
    const t = Math.max(0, x / state.pps)
    dispatch({ type:"SET_PLAYHEAD", time: t })
    if (state.playing) {
      const futureClip = getActiveClipAt({ ...state }, t)
      if (futureClip) {
        const asset = state.assets.find(a=>a.id===futureClip.assetId)
        const vt = (futureClip.in || 0) + (t - futureClip.start)
        const video = videoRef.current
        if (video && asset) {
          const src = absUrl(asset.url || "")
          if (video.src !== src) video.src = src
          try { video.currentTime = Math.max(0, vt) } catch {}
          const p = video.play()
          if (p && p.catch) p.catch(()=>{})
        }
      }
    }
  }

  return (
    <div className="main">
      <div className="sidebar" aria-label="Assets sidebar">
        <div className="assets-header">
          <div style={{fontWeight:700}}>Assets</div>
          <div className="small">Drag to timeline</div>
        </div>
        <AssetsPanel assets={state.assets} onFiles={onFiles} />
      </div>

      <div className="content">
        <div className="preview">
          <div className="preview-toolbar">
            <button onClick={() => {
              const v = videoRef.current
              if (!state.playing) { const p = v?.play?.(); if (p && p.catch) p.catch(()=>{}); dispatch({ type:"PLAY" }) }
              else { v?.pause?.(); dispatch({ type:"PAUSE" }) }
            }}>
              {state.playing ? "Pause" : "Play"} <span className="small">(Space)</span>
            </button>
            <button className="ghost" onClick={() => dispatch({ type:"SET_PLAYHEAD", time: 0 })}>⏮ Start</button>

            <div style={{width:12}} />

            <button onClick={onSplit} title="Split at playhead (Ctrl/Cmd+B)">Split ◼︎|◼︎</button>
            <button className="secondary" onClick={trimLeftToPlayhead} title="Trim left to playhead">Trim ⟂◀</button>
            <button className="secondary" onClick={trimRightToPlayhead} title="Trim right to playhead">Trim ▶⟂</button>
            <button className="secondary" onClick={fitToSource} title="Set selected clip to full source length">Fit to source</button>

            <div className="spacer" />
            <button onClick={() => saveMutation.mutate()} disabled={saveMutation.isLoading}>Save</button>
            <button onClick={async () => { await saveMutation.mutateAsync(); const { jobId } = await exportMutation.mutateAsync(); setJobId(jobId); setJob(null) }} disabled={exportMutation.isLoading}>Export MP4</button>
            {job && job.status !== "succeeded" && <div className="small">Export: {job.status}…</div>}
            {job?.status === "succeeded" && (
              <a className="small" href={`http://localhost:8080${job.downloadUrl}`} target="_blank" rel="noreferrer">Download export</a>
            )}
          </div>
          <div className="player">
            {state.assets.length === 0
              ? <div className="placeholder"><div>No media loaded yet</div></div>
              : <video ref={videoRef} playsInline controls />
            }
          </div>
        </div>

        <div className="timeline">
          <div className="tl-toolbar">
            <div className="small">Timeline</div>
            <div className="spacer" />
            <label className="small">Zoom</label>
            <input className="range" type="range" min="40" max="400" value={state.pps} onChange={e=>dispatch({ type:"SET_PPS", pps:Number(e.target.value) })} />
            <label className="small" style={{display:"flex", alignItems:"center", gap:6}}>
              <input type="checkbox" checked={state.snap} onChange={e=>dispatch({ type:"SNAP", value:e.target.checked })} /> Snap
            </label>
            <label className="small" style={{display:"flex", alignItems:"center", gap:6}}>
              <input type="checkbox" checked={state.followPlayhead} onChange={e=>dispatch({ type:"FOLLOW_PLAYHEAD", value:e.target.checked })} /> Follow
            </label>
          </div>
          <div className="tl-scroll" ref={scrollRef}
               onDragOver={e=>e.preventDefault()}>
            <div className="time-ruler" style={{ width }} onClick={rulerClick}>
              <Ruler width={width} pps={state.pps} />
            </div>
            <div className="tl-content" style={{ width }}>
              <div className="tracks">
                <TrackRow title="Video 1" width={width} pps={state.pps} clips={state.clips.filter(c=>c.kind!=="audio")} onDrop={(e)=>dropOnTimeline(e,0)} dispatch={dispatch} />
                <TrackRow title="Audio 1" width={width} pps={state.pps} clips={state.clips.filter(c=>c.kind==="audio")} onDrop={(e)=>dropOnTimeline(e,1)} dispatch={dispatch} isAudio />
                <Playhead x={state.playhead * state.pps} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function AssetsPanel({ assets, onFiles }){
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef(null)
  return (
    <div className="assets">
      <div className={dragOver ? "asset-drop dragover" : "asset-drop"}
           onDragOver={e=>{ e.preventDefault(); setDragOver(true) }}
           onDragLeave={()=>setDragOver(false)}
           onDrop={e=>{ e.preventDefault(); setDragOver(false); const files = Array.from(e.dataTransfer.files || []); onFiles(files) }}
           onClick={()=>inputRef.current?.click()}>
        <div><strong>Add media</strong> (.mp4/.webm/.mp3/.wav). Drop files or click.</div>
        <input ref={inputRef} type="file" accept="video/*,audio/*" multiple hidden onChange={e=>onFiles(e.target.files)} />
      </div>
      <div className="asset-list">
        {assets.length===0 && <div className="small">No assets yet.</div>}
        {assets.map(a => (
          <div key={a.id} className="asset-item" draggable onDragStart={e=>e.dataTransfer.setData("text/assetId", a.id)} title="Drag to timeline">
            <div className="asset-dot" />
            <div style={{flex:1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap"}}>{a.name}</div>
            <div className="small">{formatSeconds(a.duration)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Ruler({ width, pps }){
  const secs = Math.ceil(width / pps)
  const ticks = []
  for (let s=0; s<=secs; s++) {
    const x = s * pps
    ticks.push({ x, major: true })
    for (let i=1;i<4;i++) ticks.push({ x: x + (pps * i / 4), major: false })
  }
  return (
    <div className="ticks" aria-hidden="true">
      {ticks.map((t,i)=> (
        <div key={i} className={t.major ? "tick major" : "tick"} style={{ left: t.x }}>
          {t.major && <div className="tick-label">{formatTime(t.x / pps)}</div>}
        </div>
      ))}
    </div>
  )
}

function TrackRow({ title, width, clips, pps, onDrop, dispatch, isAudio }){
  return (
    <div className="track-row" style={{ width }}
         onDragOver={e=>e.preventDefault()}
         onDrop={onDrop}>
      <div className="track-title">{title}</div>
      {clips.map(clip => (
        <ClipView key={clip.id} clip={clip} pps={pps} dispatch={dispatch} isAudio={isAudio} />
      ))}
    </div>
  )
}

function Playhead({ x }){ return <div className="playhead" style={{ left: x }} aria-hidden="true" /> }

function ClipView({ clip, pps, dispatch, isAudio }){
  const ref = useRef(null)
  const dragging = useRef(null)
  const [localX, setLocalX] = useState(null)
  const [localW, setLocalW] = useState(null)

  const left = (localX != null ? localX : clip.start) * pps
  const width = (localW != null ? localW : clip.duration) * pps

  useEffect(() => {
    function onMove(e) {
      if (!dragging.current || !ref.current) return
      const rect = ref.current.parentElement.getBoundingClientRect()
      const scrollEl = ref.current.closest(".tl-scroll")
      const x = e.clientX - rect.left + scrollEl.scrollLeft
      const time = Math.max(0, x / pps)
      if (dragging.current.kind === "move") {
        const newStart = Math.max(0, time - dragging.current.offset)
        setLocalX(newStart)
      } else if (dragging.current.kind === "left") {
        const rightEdge = clip.start + clip.duration
        const newStart = Math.min(rightEdge - 0.1, time)
        setLocalX(newStart); setLocalW(rightEdge - newStart)
      } else if (dragging.current.kind === "right") {
        const newEnd = Math.max(clip.start + 0.1, time)
        setLocalW(newEnd - clip.start)
      }
    }
    function onUp() {
      if (!dragging.current) return
      const kind = dragging.current.kind
      const x = localX != null ? localX : clip.start
      const dur = localW != null ? localW : clip.duration
      if (kind === "move") {
        dispatch({ type:"MOVE_CLIP", id: clip.id, start: x })
      } else if (kind === "left") {
        dispatch({ type:"TRIM_LEFT", id: clip.id, newStart: x })
      } else if (kind === "right") {
        dispatch({ type:"TRIM_RIGHT", id: clip.id, newEnd: clip.start + dur })
      }
      dragging.current = null
      setLocalX(null); setLocalW(null)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp) }
  }, [clip, localX, localW, pps])

  return (
    <div ref={ref}
         className={"clip" + (isAudio ? " audio" : "")}
         style={{ left, width }}
         onPointerDown={(e)=>{
           if (e.button !== 0) return
           const rect = ref.current.getBoundingClientRect()
           const offset = (e.clientX - rect.left) / pps
           dragging.current = { kind:"move", offset }
           e.preventDefault()
           dispatch({ type:"SELECT_CLIP", id: clip.id })
         }}
         title="Drag to move; trim edges">
      <div className="handle left" onPointerDown={e=>{ e.stopPropagation(); dragging.current = { kind:"left" } }} />
      <div className="handle right" onPointerDown={e=>{ e.stopPropagation(); dragging.current = { kind:"right" } }} />
      <div className="title">{clip.assetId.slice(0,6)}…</div>
      <div className="meta">{formatTime(clip.start)} – {formatTime(clip.start + clip.duration)} (in {formatTime(clip.in||0)})</div>
    </div>
  )
}

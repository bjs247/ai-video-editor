# Premiere‑Plus — Full‑Stack Browser Video Editor

A near‑production skeleton for a web‑based video editor inspired by Adobe Premiere Pro.

- **Frontend**: React + Vite + React Query + Axios. Modern timeline UI with drag, trim, zoom, keyboard shortcuts, project save/load, and export trigger.
- **Backend**: Node.js + Express + SQLite (via better‑sqlite3), file uploads (Multer), JWT auth, projects/assets CRUD, simple job queue, **FFmpeg export** (cut‑only) to MP4.
- **Storage**: Files on disk; DB is a single `app.db` file.
- **Auth**: Email/password with JWT (HTTP Bearer tokens).

> ⚠️ Requires **FFmpeg** and **FFprobe** installed and available on your PATH for server‑side metadata and export.

## Quick start (dev)

### 1) Backend
```bash
cd server
cp .env.example .env   # (OPTIONAL) then edit JWT_SECRET, PORT, etc.
npm install
npm run dev            # starts http://localhost:8080
```
If FFmpeg isn't installed, install it:
- Windows: https://www.gyan.dev/ffmpeg/builds/  (add `bin` to PATH)
- macOS: `brew install ffmpeg`
- Linux: `sudo apt-get install ffmpeg` (or your distro equivalent)

### 2) Frontend
```bash
cd web
npm install
npm run dev            # opens http://localhost:5173
```

Login flow:
1. Click **Register**, create an account.
2. On the dashboard, **Create Project**.
3. Open the project -> **Upload** videos (mp4/webm). Thumbnails will show once metadata has been read.
4. Drag assets to the timeline, trim/move, press **Save**.
5. Click **Export MP4**. A background job will run; the UI polls status and gives you a download link when ready.

## Production notes
- Put the **server** behind a reverse proxy (Nginx/Caddy), set CORS to your domain only, and move uploads to a durable storage location.
- For true production, add persistent job processing (e.g., BullMQ + Redis) and a CDN for `/uploads`.
- Export is **cut‑only** (no transitions rendered). Crossfades/effects can be added via FFmpeg filter graphs later.

## Monorepo layout
```
premiere-plus/
  server/      # Node/Express + SQLite + FFmpeg
  web/         # React/Vite editor UI
```

# MUST Quality Portal

This project contains:

- Frontend: static app at `index.html`
- Backend API/server: `backend/server.js` (serves frontend + API on port `3000`)

## Quick Run (Windows / PowerShell)

From the project root:

```powershell
.\start.ps1
```

What this does:

1. Checks that Node.js is installed.
2. Installs backend dependencies if needed.
3. Starts the backend dev server.
4. Opens `http://localhost:3000`.

## Manual Run

```powershell
cd backend
npm install
npm run dev
```

Then open: `http://localhost:3000`

## Docker Run

Build and run with Docker Compose from the project root:

```bash
docker compose up --build -d
```

Then open: `http://localhost:3000`

Stop:

```bash
docker compose down
```

Notes:

- The app is served from one origin (frontend + API), so existing relative API calls like `/api/auth/me` keep working without localhost conflicts.
- Backend data is persisted via `./backend/data` bind mount.
- For production, set a strong `SESSION_SECRET` in your shell or in a `.env` file used by Docker Compose.

## Requirements

- Node.js LTS (recommended v20+)
- npm (comes with Node.js)

## Notes

- Authentication and report data are currently in-memory unless routes persist data.
- If images do not appear, make sure files exist under `assets/images`.

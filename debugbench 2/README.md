# DebugBench C — deployment-ready setup

This project is a React/Vite frontend plus an Express API that compiles and runs C code. The frontend deploys to **Vercel**. The API must run on a container host with GCC and persistent storage; this repository includes a Render Docker setup.

## Deploy backend (Render)
1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint** and select the repository (or create a Docker web service using `Dockerfile`).
3. Use the included `render.yaml` configuration. The persistent disk is mounted at `/var/data`.
4. Set `HOST_PASSCODE` to a strong passcode. Render generates `SESSION_SECRET` automatically.
5. Wait for deployment and copy the service URL, e.g. `https://debugbench-c-api.onrender.com`.
6. Verify `https://YOUR-SERVICE.onrender.com/api/event` returns JSON.

## Deploy frontend (Vercel)
1. In `vercel.json`, replace `YOUR-BACKEND-SERVICE.onrender.com` with your backend hostname (no trailing slash).
2. Import the GitHub repository into Vercel. Framework preset: Vite. Build command: `npm run build`. Output directory: `dist`.
3. Deploy. Vercel routes `/api/*` through to the backend and serves the React SPA for other routes.

## Local development
- `npm install`
- Copy `.env.example` to `.env` and configure `SESSION_SECRET` and optionally `HOST_PASSCODE`.
- Start API: `npm run dev:api` (Express at port 3000)
- Start frontend: `npm run dev` (Vite at port 5173; API requests are proxied by `vite.config.ts`)

## Important security/operational notes
- This app executes user-supplied C code. Keep it on the isolated backend container, never in the browser or a Vercel function.
- Render persistent disk preserves the JSON store across deploys. This is suitable for a small event. For multi-instance or high-traffic deployments, migrate to a database and add stronger execution isolation (container-per-run, seccomp, cgroups).
- Do not commit `.env` files or secrets. Set `HOST_PASSCODE` and `SESSION_SECRET` in the backend environment.

# Deploying the NPTEL Tracking & Management System

Backend (Node / Express) on **Render**, frontend (React / Vite) on **Vercel**, data in **Supabase** (PostgreSQL), code on **GitHub**:
`https://github.com/EMagesh1408`

Live sites: main portal `https://gnc-nptel-tracking-system.vercel.app/` and student portal
`https://gnc-nptel-student-portal.vercel.app/`. Both are installable PWAs (service worker + manifest in each
`public/` folder) with a first-visit guided tour (main site: `GuidedTour.jsx`/`dashboardTour.js`, replayable from
the profile menu; student portal: `src/Tour.jsx`, replayable from the header **Tour** button). There are no
`controllers/` or `models/` folders: route handlers in `backend/routes/*.js` call `backend/db/*.js`.

```
Browser  ->  Vercel (frontend)  ->  Render (API)  ->  Supabase (PostgreSQL)
                                       certificates are stored in the database too (max 100 KB each)
```

Order matters: **database -> Render -> Vercel -> tell Render the Vercel address**.

## 0. Before you start
- Push this project to the GitHub repository (the folders `backend/` and `frontend/` sit at the top level).
- Never upload a `.env` file. The `.gitignore` already blocks it.

## 1. Supabase (database)
1. Create a free account and a **New project** at https://supabase.com. Choose a **strong database password** (write it down) and the region
   closest to your users (for India: Mumbai or Singapore). Wait until the project is ready.
2. Click **Connect** at the top of the project page -> **Connection string** -> **Session pooler**, and copy the address:
   `postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`
   Replace `[YOUR-PASSWORD]` with your database password (URL-encode special characters: `@` = `%40`, `#` = `%23`).
   Use the **Session pooler**: the "Direct connection" address needs IPv6 and does not work from Render.
3. That is all. **The tables are created automatically** when the backend first starts. (Optional: paste `backend/db/schema.sql` into
   **SQL Editor -> Run** to create them yourself; it is safe to run again.) The tables are locked for Supabase's public API, so keep
   the database password secret and never put it in Vercel.
4. Free plan: a project with no activity for a week is paused. Open the dashboard and click **Restore**.

## 2. Render (backend)
**Option A, Blueprint (easiest).** Render dashboard -> **New -> Blueprint** -> choose the repository. It reads `render.yaml`,
creates the service `nptel-backend` and asks for the values below.

**Option B, manual.** New -> **Web Service** -> the repository, then:

| Setting | Value |
|---|---|
| Root Directory | `backend` |
| Runtime | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

Environment variables (Environment tab):

| Name | Value |
|---|---|
| `DATABASE_URL` | the Supabase **Session pooler** connection string from step 1, with your database password in it |
| `JWT_SECRET` | 32+ random characters (Blueprint generates it). Make one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN` | `8h` |
| `CLIENT_ORIGIN` | your Vercel address(es), e.g. `https://gnc-nptel-tracking-system.vercel.app,https://gnc-nptel-student-portal.vercel.app` (**no trailing slash, never `*`**). Put it in after step 3. |
| `TRUST_PROXY` | `1` |
| `ADMIN_USERNAME` | your own admin login name (not case-sensitive) |
| `ADMIN_PASSWORD` | 10+ characters, letters and numbers. Used when the admin account is first created. |
| `NODE_VERSION` | `20` |

When the deploy finishes open `https://YOUR-SERVICE.onrender.com/api/health`. You should see `{"status":"ok","database":"connected"}`.
Copy the service address; you need it next.

## 3. Vercel (frontend)
1. https://vercel.com -> **Add New -> Project** -> import the repository.
2. **Root Directory:** `frontend`. Framework preset: **Vite** (the build command `npm run build` and output `dist` are already in `frontend/vercel.json`).
3. **Environment Variables:** `VITE_API_URL` = `https://YOUR-SERVICE.onrender.com/api` (with or without `/api` both work).
4. **Deploy**. `vercel.json` makes addresses such as `/hod`, `/staff` or `/admin` work when typed directly or refreshed. A second safety net (`public/404.html`) opens the right page even if Vercel ignores `vercel.json`.

## 3b. Vercel (student portal)
Repeat step 3 with **Root Directory:** `student-portal`, and the same `VITE_API_URL`. The live student portal is
`https://gnc-nptel-student-portal.vercel.app/`.

## 4. Connect them
Go back to Render -> your service -> Environment -> set **`CLIENT_ORIGIN`** to the exact Vercel addresses
(main portal and student portal, comma-separated) -> Save (it redeploys).
If you use a custom domain too, put it in the same comma-separated list.

## Tests
The backend has **50 automated tests** (`cd backend && npm test`): 25 logic + 8 student-portal logic tests run
anywhere, and 17 end-to-end API tests that are skipped unless `TEST_DATABASE_URL` points at a local PostgreSQL
(they erase that database, so localhost only). Without a database: 33 pass, 17 skipped, 0 fail.

## 5. Check that everything works
- [ ] Open the Vercel address -> the login page shows with no red errors.
- [ ] Sign in as the admin -> the welcome screen plays -> the admin dashboard opens.
- [ ] Refresh the page on `/admin` -> it stays on the dashboard (no 404).
- [ ] Admin -> Accounts -> create a Staff account -> sign in as that Staff in a private window.
- [ ] Staff -> add a student, add a course, mark it Qualified, upload a certificate (10-100 KB), view it -> it opens.
- [ ] Redeploy the backend on Render, then open the certificate again -> it still opens (it is stored in the Supabase database).

## 6. Updating later
`git push` to GitHub: Vercel and Render both rebuild automatically. Environment variables stay as they are.

## Free-plan notes
- **Render free services sleep after about 15 minutes without visitors.** The first request afterwards takes up to a minute. The login page wakes the server while you type and shows "Waking the server...". To keep it awake, create a free monitor at https://uptimerobot.com that opens `https://YOUR-SERVICE.onrender.com/api/health` every 5 minutes.
- **Certificates live in the Supabase database**, so redeploys never delete them. The free plan gives 500 MB of database space, about 5,000 certificates at 100 KB each (check Settings -> Usage). Certificates uploaded by an older version were saved on Render's disk and are lost after a redeploy on the free plan; upload those again.
- Keep `JWT_SECRET` private. Changing it signs everyone out.

## Troubleshooting
| Symptom | Cause and fix |
|---|---|
| Browser console: *blocked by CORS policy* | `CLIENT_ORIGIN` on Render is not exactly the Vercel address (check `https://`, no trailing slash, no typo), then redeploy. |
| Login says *Cannot reach the server* | Render is asleep (wait 1 minute and retry) or `VITE_API_URL` is wrong. After changing it on Vercel, **Redeploy**; Vite bakes it in at build time. |
| Render log: `DATABASE_URL is missing` / `Database connection error` | Wrong or missing connection string, wrong password (or unencoded special characters), the Direct connection address was used instead of the Session pooler, or the free project is paused (Restore it in the Supabase dashboard). |
| Render log: `JWT_SECRET must be a random string` | Secret shorter than 32 characters or contains placeholder words. |
| `404: NOT_FOUND` when you type an address such as `/admin` (links inside the site work) | Vercel is not using `vercel.json`: check **Settings -> General -> Root Directory** is `frontend` (or `student-portal`) and **Redeploy** after pushing. Version 3.0+ also ships `404.html` + `spa-fallback.js`, which open the page even then; make sure both files are in the deployed `dist` (they live in `public/`). |
| The page shows a white screen or "Failed to load module script" after you publish a new version | An old tab asked for a script file that no longer exists. Refresh once (the admin site now does this by itself). |
| It works at one Vercel address but not at another (CORS error) | Vercel gives a project several addresses. Every address people type must be listed in Render `CLIENT_ORIGIN`, comma-separated, with no trailing slash. |
| *Too many attempts* on login | 8 wrong passwords lock the username for 10 minutes; wait, or ask the admin to reset the password. |
| Forgot the admin password | On your computer put the Supabase `DATABASE_URL` in `backend/.env` and run `npm run reset-admin` inside `backend` (Render free has no shell). |
| GitHub shows a failed check named only "Vercel" while the named main/student deployments succeed | An extra Vercel project connected to this repo has a wrong Root Directory: it was set to `nptel-tracking-system/frontend`, which does not exist in this repo, so its build fails instantly ("The specified Root Directory ... does not exist"). Set that project's Settings -> General -> Root Directory to `frontend` (fixed for `nptel-tracking-system-vercel.app`), or delete the stray project. Only two projects are needed: `gnc-nptel-tracking-system` (Root Directory `frontend`, https://gnc-nptel-tracking-system.vercel.app/) and `gnc-nptel-student-portal` (Root Directory `student-portal`, https://gnc-nptel-student-portal.vercel.app/). |

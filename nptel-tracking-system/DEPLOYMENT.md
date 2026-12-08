# Deploying the NPTEL Tracking & Management System

Backend (Node / Express) on **Render**, frontend (React / Vite) on **Vercel**, data in **MongoDB Atlas**, code on **GitHub**:
`https://github.com/EMagesh1408/Nptel-Tracking-And-Management-system`

```
Browser  ->  Vercel (frontend)  ->  Render (API)  ->  MongoDB Atlas
                                       certificates are stored in MongoDB too (max 100 KB each)
```

Order matters: **database -> Render -> Vercel -> tell Render the Vercel address**.

## 0. Before you start
- Push this project to the GitHub repository (the folders `backend/` and `frontend/` sit at the top level).
- Never upload a `.env` file. The `.gitignore` already blocks it.

## 1. MongoDB Atlas (database)
1. Create a free cluster at https://cloud.mongodb.com.
2. **Database Access** -> add a database user (username + password, "Read and write to any database").
3. **Network Access** -> *Add IP address* -> **Allow access from anywhere (0.0.0.0/0)**. Render's addresses change, so this is required.
4. **Connect -> Drivers** -> copy the connection string, put your password in it and a database name:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/nptel_tracking?retryWrites=true&w=majority`
   (if the password has special characters such as `@` or `#`, URL-encode them).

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
| `MONGO_URI` | the Atlas connection string from step 1 |
| `JWT_SECRET` | 32+ random characters (Blueprint generates it). Make one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN` | `8h` |
| `CLIENT_ORIGIN` | your Vercel address, e.g. `https://nptel-tracking.vercel.app` (**no trailing slash, never `*`**). Put it in after step 3. |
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
4. **Deploy**. `vercel.json` makes links such as `/hod` or `/staff` work after a refresh.

## 4. Connect them
Go back to Render -> your service -> Environment -> set **`CLIENT_ORIGIN`** to the exact Vercel address -> Save (it redeploys).
If you use a custom domain too, put both addresses separated by a comma.

## 5. Check that everything works
- [ ] Open the Vercel address -> the login page shows with no red errors.
- [ ] Sign in as the admin -> the welcome screen plays -> the admin dashboard opens.
- [ ] Refresh the page on `/admin` -> it stays on the dashboard (no 404).
- [ ] Admin -> Accounts -> create a Staff account -> sign in as that Staff in a private window.
- [ ] Staff -> add a student, add a course, mark it Qualified, upload a certificate (10-100 KB), view it -> it opens.
- [ ] Redeploy the backend on Render, then open the certificate again -> it still opens (it is stored in MongoDB).

## 6. Updating later
`git push` to GitHub: Vercel and Render both rebuild automatically. Environment variables stay as they are.

## Free-plan notes
- **Render free services sleep after about 15 minutes without visitors.** The first request afterwards takes up to a minute. The login page wakes the server while you type and shows "Waking the server...". To keep it awake, create a free monitor at https://uptimerobot.com that opens `https://YOUR-SERVICE.onrender.com/api/health` every 5 minutes.
- **Certificates live in MongoDB**, so redeploys never delete them. Atlas free gives 512 MB, about 5,000 certificates at 100 KB each. Certificates uploaded by an older version were saved on Render's disk and are lost after a redeploy on the free plan; upload those again.
- Keep `JWT_SECRET` private. Changing it signs everyone out.

## Troubleshooting
| Symptom | Cause and fix |
|---|---|
| Browser console: *blocked by CORS policy* | `CLIENT_ORIGIN` on Render is not exactly the Vercel address (check `https://`, no trailing slash, no typo), then redeploy. |
| Login says *Cannot reach the server* | Render is asleep (wait 1 minute and retry) or `VITE_API_URL` is wrong. After changing it on Vercel, **Redeploy**; Vite bakes it in at build time. |
| Render log: `MONGO_URI is missing` / `MongoDB connection error` | Wrong or missing connection string, wrong password, or Atlas Network Access does not allow 0.0.0.0/0. |
| Render log: `JWT_SECRET must be a random string` | Secret shorter than 32 characters or contains placeholder words. |
| Blank page or 404 after refresh on Vercel | Root Directory is not `frontend`, or `vercel.json` was not deployed. |
| *Too many attempts* on login | 8 wrong passwords lock the username for 10 minutes; wait, or ask the admin to reset the password. |
| Forgot the admin password | On your computer put the Atlas `MONGO_URI` in `backend/.env` and run `npm run reset-admin` inside `backend` (Render free has no shell). |

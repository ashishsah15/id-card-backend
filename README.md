# ID Card Manager — Node.js + Firebase Backend

No more CORS errors! All Firebase calls go through this Node.js server.

---

## Folder Structure

```
id-card-backend/
├── server.js              ← Main backend server
├── package.json
├── serviceAccountKey.json ← YOU MUST ADD THIS (see Step 1)
├── README.md
└── public/
    └── id-card-manager.html ← The frontend (open this in browser)
```

---

## Step 1 — Get serviceAccountKey.json from Firebase

1. Go to https://console.firebase.google.com
2. Select your project → ⚙️ Settings → **Service Accounts**
3. Click **"Generate new private key"**
4. Save the downloaded file as **`serviceAccountKey.json`** inside this folder

---

## Step 2 — Install dependencies

```bash
npm install
```

---

## Step 3 — Start the server

```bash
node server.js
```

You should see:
```
✅ ID Card Backend running at http://localhost:3000
   Project: id-card-generator-a7667
   Health:  http://localhost:3000/api/health
```

---

## Step 4 — Open the app

Open your browser at:
```
http://localhost:3000/id-card-manager.html
```

Or open `public/id-card-manager.html` directly. The `API_BASE` is already set to `http://localhost:3000`.

---

## API Endpoints

| Method | Endpoint              | Description                    |
|--------|-----------------------|--------------------------------|
| GET    | /api/health           | Check server is running        |
| GET    | /api/records          | Get all student records        |
| POST   | /api/records          | Save one student record        |
| POST   | /api/batch            | Save multiple students at once |
| PUT    | /api/records/:id      | Update a student record        |
| DELETE | /api/records/:id      | Delete a student record        |
| POST   | /api/upload-photo     | Upload a photo, get URL back   |

---

## Why Node.js fixes the CORS error

```
BEFORE (broken):
Browser → Firebase Storage  ← CORS BLOCKED ❌

AFTER (fixed):
Browser → Node.js Server → Firebase Storage  ← No CORS ✅
```

The browser talks to your Node.js server (same origin or CORS allowed).
Node.js uses Firebase Admin SDK which has no CORS restrictions at all.

---

## Deploying to production (optional)

To run on a server so others can access it:
- Upload this whole folder to any Node.js host (Railway, Render, Heroku)
- Update `API_BASE` in `public/id-card-manager.html` to your server URL

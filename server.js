// ============================================================
//  ID Card Manager — Node.js + Firebase Admin Backend
//  server.js
// ============================================================

const express   = require('express');
const cors      = require('cors');
const multer    = require('multer');
const admin     = require('firebase-admin');
const path      = require('path');
const fs        = require('fs');

// ─── Load service account key (from file or environment) ──────
let serviceAccount;
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  // Parse from environment variable (for cloud deployments)
  serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
} else if (fs.existsSync('./serviceAccountKey.json')) {
  // Load from local file (for development)
  serviceAccount = require('./serviceAccountKey.json');
} else {
  console.error('❌ Firebase service account not found!');
  console.error('   Set environment variable FIREBASE_SERVICE_ACCOUNT with your Firebase service account JSON');
  console.error('   OR place serviceAccountKey.json in this directory');
  process.exit(1);
}

// ─── Init Firebase Admin ──────────────────────────────────────
admin.initializeApp({
  credential:    admin.credential.cert(serviceAccount),
  storageBucket: serviceAccount.project_id + '.firebasestorage.app'
  // If above doesn't work, try:
  // storageBucket: serviceAccount.project_id + '.appspot.com'
});

const db      = admin.firestore();
const bucket  = admin.storage().bucket();

// ─── Express setup ────────────────────────────────────────────
const app = express();
app.use(cors({ origin: '*' }));          // Allow all origins (browser → Node)
app.use(express.json({ limit: '20mb' })); // For base64 photo JSON payloads

// Multer: store uploaded files in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }  // 10 MB max
});

// Serve the HTML file from same folder (optional)
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;

// ─── Helper: upload buffer to Firebase Storage ────────────────
async function uploadPhotoToStorage(buffer, filename, mimetype = 'image/jpeg') {
  const fileRef = bucket.file(`photos/${filename}`);
  await fileRef.save(buffer, {
    metadata: { contentType: mimetype },
    public: true   // makes file publicly readable without signed URL
  });
  // Return permanent public URL (no expiry)
  const publicURL = `https://storage.googleapis.com/${bucket.name}/photos/${filename}`;
  return publicURL;
}

// ─── Helper: compress image using sharp ──────────────────────
async function compressImage(buffer, maxBytes = 600 * 1024) {
  try {
    const sharp = require('sharp');
    let quality = 85;
    let result = buffer;
    // Reduce quality until under maxBytes
    while (result.length > maxBytes && quality > 20) {
      result = await sharp(buffer).jpeg({ quality }).toBuffer();
      quality -= 10;
    }
    return result;
  } catch (e) {
    // sharp not available, return original buffer
    return buffer;
  }
}

// ============================================================
//  ROUTES
// ============================================================

// ── Health check ─────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', project: serviceAccount.project_id, time: new Date().toISOString() });
});

// ── GET /api/records — load all records ──────────────────────
app.get('/api/records', async (req, res) => {
  try {
    const snap = await db.collection('id_cards')
      .orderBy('createdAt', 'desc')
      .get();
    const records = snap.docs.map(d => ({ _id: d.id, ...d.data() }));
    res.json({ success: true, records });
  } catch (e) {
    console.error('GET /api/records error:', e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── POST /api/upload-photo — upload a photo, get back URL ────
//    Accepts: multipart/form-data with field "photo" (file)
//         OR: JSON body { photoB64: "data:image/jpeg;base64,..." }
app.post('/api/upload-photo', upload.single('photo'), async (req, res) => {
  try {
    let buffer;
    let filename = `photo_${Date.now()}.jpg`;

    if (req.file) {
      // Multipart upload
      buffer = req.file.buffer;
      filename = `photo_${Date.now()}_${req.file.originalname.replace(/[^a-z0-9.]/gi, '_')}`;
    } else if (req.body.photoB64) {
      // Base64 JSON upload
      const b64 = req.body.photoB64.replace(/^data:image\/\w+;base64,/, '');
      buffer = Buffer.from(b64, 'base64');
    } else {
      return res.status(400).json({ success: false, error: 'No photo provided' });
    }

    // Compress
    buffer = await compressImage(buffer, 600 * 1024);

    const photoURL = await uploadPhotoToStorage(buffer, filename);
    res.json({ success: true, photoURL });
  } catch (e) {
    console.error('POST /api/upload-photo error:', e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── POST /api/records — save a single student record ─────────
//    Body: { filename, cls, section, address, name, rollNo,
//            dob, mother, father, mobile, photoB64? }
app.post('/api/records', async (req, res) => {
  try {
    const {
      filename, cls, section, address,
      name, rollNo, dob, mother, father, mobile,
      photoB64
    } = req.body;

    if (!name) return res.status(400).json({ success: false, error: 'name is required' });

    let photoURL = null;

    // Upload photo if provided
    if (photoB64) {
      const b64 = photoB64.replace(/^data:image\/\w+;base64,/, '');
      let buffer = Buffer.from(b64, 'base64');
      buffer = await compressImage(buffer, 600 * 1024);
      const fname = `photo_${filename||'batch'}_${rollNo||Date.now()}_${Date.now()}.jpg`;
      photoURL = await uploadPhotoToStorage(buffer, fname);
    }

    const docRef = await db.collection('id_cards').add({
      filename:  (filename  || '').toUpperCase(),
      cls:       cls        || '',
      section:   (section   || '').toUpperCase(),
      address:   (address   || '').toUpperCase(),
      name:      (name      || '').toUpperCase(),
      rollNo:    (rollNo    || '').toUpperCase(),
      dob:       dob        || '',
      mother:    (mother    || '').toUpperCase(),
      father:    (father    || '').toUpperCase(),
      mobile:    mobile     || '',
      photoURL,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    res.json({ success: true, id: docRef.id, photoURL });
  } catch (e) {
    console.error('POST /api/records error:', e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── PUT /api/records/:id — update a record ───────────────────
app.put('/api/records/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      filename, cls, section, address,
      name, rollNo, dob, mother, father, mobile,
      photoB64, existingPhotoURL
    } = req.body;

    let photoURL = existingPhotoURL || null;

    // Upload new photo if a new base64 was sent
    if (photoB64 && photoB64.startsWith('data:')) {
      const b64 = photoB64.replace(/^data:image\/\w+;base64,/, '');
      let buffer = Buffer.from(b64, 'base64');
      buffer = await compressImage(buffer, 600 * 1024);
      const fname = `photo_edit_${id}_${Date.now()}.jpg`;
      photoURL = await uploadPhotoToStorage(buffer, fname);
    }

    const upd = {
      filename:  (filename  || '').toUpperCase(),
      cls:       cls        || '',
      section:   (section   || '').toUpperCase(),
      address:   (address   || '').toUpperCase(),
      name:      (name      || '').toUpperCase(),
      rollNo:    (rollNo    || '').toUpperCase(),
      dob:       dob        || '',
      mother:    (mother    || '').toUpperCase(),
      father:    (father    || '').toUpperCase(),
      mobile:    mobile     || '',
      photoURL,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await db.collection('id_cards').doc(id).update(upd);
    res.json({ success: true, photoURL });
  } catch (e) {
    console.error('PUT /api/records/:id error:', e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── DELETE /api/records/:id — delete a record ────────────────
app.delete('/api/records/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection('id_cards').doc(id).delete();
    res.json({ success: true });
  } catch (e) {
    console.error('DELETE /api/records/:id error:', e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── POST /api/batch — save multiple students in one call ─────
app.post('/api/batch', async (req, res) => {
  try {
    const { students } = req.body;  // array of student objects
    if (!Array.isArray(students) || !students.length) {
      return res.status(400).json({ success: false, error: 'students array required' });
    }

    const results = [];
    for (const s of students) {
      let photoURL = null;
      if (s.photoB64 && s.photoB64.startsWith('data:')) {
        const b64 = s.photoB64.replace(/^data:image\/\w+;base64,/, '');
        let buffer = Buffer.from(b64, 'base64');
        buffer = await compressImage(buffer, 600 * 1024);
        const fname = `photo_${s.filename||'batch'}_${s.rollNo||Date.now()}_${Date.now()}.jpg`;
        photoURL = await uploadPhotoToStorage(buffer, fname);
      }

      const docRef = await db.collection('id_cards').add({
        filename:  (s.filename  || '').toUpperCase(),
        cls:       s.cls        || '',
        section:   (s.section   || '').toUpperCase(),
        address:   (s.address   || '').toUpperCase(),
        name:      (s.name      || '').toUpperCase(),
        rollNo:    (s.rollNo    || '').toUpperCase(),
        dob:       s.dob        || '',
        mother:    (s.mother    || '').toUpperCase(),
        father:    (s.father    || '').toUpperCase(),
        mobile:    s.mobile     || '',
        photoURL,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

      results.push({ id: docRef.id, name: s.name, photoURL });
    }

    res.json({ success: true, saved: results.length, results });
  } catch (e) {
    console.error('POST /api/batch error:', e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ─── Start server ─────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n✅ ID Card Backend running at http://localhost:${PORT}`);
  console.log(`   Project: ${serviceAccount.project_id}`);
  console.log(`   Health:  http://localhost:${PORT}/api/health\n`);
});

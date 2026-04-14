// ── NS SAREE CREATIONS — BACKEND SERVER ──────────────
// Node.js + Express backend with contact form API,
// SQLite database storage, and static file serving.

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Database = require('better-sqlite3');
const nodemailer = require('nodemailer');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// ── DATABASE SETUP ─────────────────────────────────────
const db = new Database('./data/ns_creations.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS enquiries (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT NOT NULL,
    phone     TEXT NOT NULL,
    email     TEXT NOT NULL,
    orderType TEXT,
    message   TEXT,
    status    TEXT DEFAULT 'new',
    createdAt TEXT DEFAULT (datetime('now'))
  );
`);
console.log('✅  Database ready');

// ── MIDDLEWARE ─────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false, // allow fonts/CDN in HTML
}));
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiting — 10 contact submissions per IP per hour
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { error: 'Too many requests. Please try again later.' },
});

// Serve frontend static files
app.use(express.static(path.join(__dirname, '../frontend')));

// ── EMAIL TRANSPORTER (optional, configure in .env) ───
const transporter = process.env.EMAIL_USER
  ? nodemailer.createTransporter({
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS, // use Gmail App Password
      },
    })
  : null;

// ── ROUTES ─────────────────────────────────────────────

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'NS Creations API', timestamp: new Date().toISOString() });
});

// POST /api/contact — receive enquiry form
app.post('/api/contact', contactLimiter, (req, res) => {
  const { name, phone, email, orderType, message } = req.body;

  // Basic validation
  if (!name || !phone || !email) {
    return res.status(400).json({ error: 'Name, phone, and email are required.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  // Save to database
  try {
    const stmt = db.prepare(
      `INSERT INTO enquiries (name, phone, email, orderType, message)
       VALUES (?, ?, ?, ?, ?)`
    );
    const info = stmt.run(name, phone, email, orderType || '', message || '');
    console.log(`📥  New enquiry #${info.lastInsertRowid} from ${name}`);

    // Send notification email (if configured)
    if (transporter) {
      const mailOptions = {
        from: process.env.EMAIL_USER,
        to: process.env.NOTIFY_EMAIL || process.env.EMAIL_USER,
        subject: `New Enquiry — ${orderType || 'General'} — NS Creations`,
        html: `
          <h2>New Enquiry from NS Creations Website</h2>
          <table>
            <tr><td><strong>Name:</strong></td><td>${name}</td></tr>
            <tr><td><strong>Phone:</strong></td><td>${phone}</td></tr>
            <tr><td><strong>Email:</strong></td><td>${email}</td></tr>
            <tr><td><strong>Order Type:</strong></td><td>${orderType || '—'}</td></tr>
            <tr><td><strong>Message:</strong></td><td>${message || '—'}</td></tr>
          </table>
        `,
      };
      transporter.sendMail(mailOptions).catch(err => {
        console.error('Email send error:', err.message);
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Enquiry received! We will contact you within 24 hours.',
      id: info.lastInsertRowid,
    });
  } catch (err) {
    console.error('DB error:', err);
    return res.status(500).json({ error: 'Server error. Please try again or contact via WhatsApp.' });
  }
});

// GET /api/enquiries — admin view (protect with auth in production!)
app.get('/api/enquiries', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const rows = db.prepare('SELECT * FROM enquiries ORDER BY createdAt DESC').all();
  res.json({ count: rows.length, enquiries: rows });
});

// PATCH /api/enquiries/:id — update status
app.patch('/api/enquiries/:id', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { status } = req.body;
  const allowed = ['new', 'contacted', 'in-progress', 'completed'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  db.prepare('UPDATE enquiries SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ success: true });
});

// Catch-all: serve index.html for frontend routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// ── START SERVER ────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🪡  NS Creations server running at http://localhost:${PORT}\n`);
});

module.exports = app;

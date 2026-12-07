import express from 'express';
import { Pool } from 'pg';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync } from 'fs';
import morgan from 'morgan';
import { handleApi, setEmailSender, runReminders } from './src/core.mjs';
import { makeBrevoSender, apiKeyWarning } from './src/email.mjs';
import { createDatabaseAdapter } from './database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// ============ Logging ============
app.use(morgan(NODE_ENV === 'production' ? 'combined' : 'dev'));

// ============ CORS ============
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Lang, X-Lang-System');
  if (req.method === 'OPTIONS') res.sendStatus(200);
  else next();
});

// ============ Middleware ============
app.use(express.json({ limit: '10mb' }));

// Explicit MIME types for Service Worker and manifest
const swContent = readFileSync(path.join(__dirname, 'public', 'sw.js'), 'utf-8');
app.get('/sw.js', (req, res) => {
  res.type('application/javascript; charset=utf-8');
  res.header('Cache-Control', 'public, max-age=0');
  res.header('Service-Worker-Allowed', '/');
  res.send(swContent);
});
app.get('/manifest.json', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, 'public', 'manifest.json'));
});

app.use(express.static(path.join(__dirname, 'public')));

// ============ Database initialization ============
let db = null;
let store = null;

async function initializeDatabase() {
  const dbUrl = process.env.DATABASE_URL;

  if (dbUrl?.startsWith('postgresql')) {
    // PostgreSQL
    db = new Pool({ connectionString: dbUrl });
    console.log('[DB] PostgreSQL pool initialized');
  } else {
    // SQLite (default)
    const dbPath = dbUrl?.replace('sqlite://', '') || './data/dailykids.db';
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    console.log('[DB] SQLite database initialized at', dbPath);
  }
  store = createDatabaseAdapter(db, db instanceof Pool);
}

// ============ Email configuration ============
function setupEmailSender() {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) return console.log('[EMAIL] BREVO_API_KEY absent: e-mails désactivés');
  const warning = apiKeyWarning(apiKey);
  if (warning) console.warn('[EMAIL] ' + warning);
  const from = process.env.EMAIL_FROM;
  if (!from) return console.log('[EMAIL] EMAIL_FROM non défini: e-mails désactivés');
  setEmailSender(makeBrevoSender({ apiKey, from, name: process.env.EMAIL_FROM_NAME || 'DailyKids' }));
  console.log(`[EMAIL] Brevo configuré (expéditeur: ${from})`);
}

// ============ Health check endpoint ============
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// ============ API endpoint ============
// handleApi (_core.mjs) verifies the Bearer token for every non-public action (401 'Non authentifié.')
// and returns a signed token in the body of login/signup — same HMAC scheme as auth.js, secret kept in the store.
async function apiRoute(action, body, req, res) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  const lang = req.get('X-Lang');   // langue de l'interface (erreurs traduites), repli fr
  const system = req.get('X-Lang-System');   // langue du système de l'appareil (profils en auto)
  console.log('[API-REQUEST]', { action, hasToken: !!token, timestamp: new Date().toISOString() });
  try {
    const r = await handleApi({ action, token, body, lang, system }, store);
    console.log('[API-SUCCESS]', { action, status: r.status || 200 });
    res.status(r.status || 200).json(r.body);
  } catch (error) {
    console.error('[API-ERROR]', { action, error: error.message });
    res.status(500).json({ error: I18n.t('api.serverError', { message: error.message }, I18n.match(lang || 'fr') || 'fr'), code: 'api.serverError' });
  }
}
app.post('/api', (req, res) => {
  const { action, ...body } = req.body || {};
  return apiRoute(action, body, req, res);
});
// REST aliases for Web Push (same handlers as actions pushKey / subscribePush / unsubscribePush / notify)
app.get('/api/vapid-key', (req, res) => apiRoute('pushKey', req.body || {}, req, res));
app.post('/api/subscribe', (req, res) => apiRoute('subscribePush', req.body || {}, req, res));
app.post('/api/unsubscribe', (req, res) => apiRoute('unsubscribePush', req.body || {}, req, res));
app.post('/api/notify', (req, res) => apiRoute('notify', req.body || {}, req, res));

// ============ Fallback to SPA ============
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============ Error handler ============
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.message);
  res.status(500).json({ error: err.message });
});

// ============ Server startup ============
async function start() {
  try {
    await initializeDatabase();
    setupEmailSender();
    if (!process.env.VAPID_SUBJECT) console.warn('[PUSH] VAPID_SUBJECT non défini (valeur par défaut factice): Apple peut refuser les notifications iPhone (HTTP 403). Définissez VAPID_SUBJECT=mailto:votre@adresse');
    const server = app.listen(PORT, () => {
      console.log(`[SERVER] DailyKids Quest running on http://localhost:${PORT}`);
      console.log(`[SERVER] Node ${process.version}, ${NODE_ENV} mode`);
    });
    // Rappels planifiés: un passage par minute (désactivé en test sauf REMINDER_TICK_MS défini)
    const reminderTimer = (NODE_ENV !== 'test' || process.env.REMINDER_TICK_MS)
      ? setInterval(() => runReminders(store).catch(e => console.error('[REMINDERS]', e.message)), Number(process.env.REMINDER_TICK_MS) || 60000)
      : null;
    // Arrêt propre (docker stop envoie SIGTERM; sans gestionnaire, un processus PID 1 l'ignore puis est tué après 10 s)
    const shutdown = (signal) => {
      console.log(`[SERVER] ${signal} reçu: arrêt en cours`);
      clearInterval(reminderTimer);
      server.close(() => {
        try { if (db instanceof Pool) db.end(); else db?.close(); } catch (e) { console.error('[SHUTDOWN]', e.message); }
        process.exit(0);
      });
      server.closeIdleConnections?.();
      setTimeout(() => process.exit(0), 3000).unref();   // au plus 3 s d'attente des requêtes en cours
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    console.error('[STARTUP] Fatal error:', error);
    process.exit(1);
  }
}

start();

export { app, db, store };

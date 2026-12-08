# DailyKids Quest IV - Containerized Version

[![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16+-blue)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Supported-blue)](https://www.docker.com/)

A fully containerized family task management system with real-time synchronization, offline support, and complete data ownership.

## Quick Start (Local Development)

### Option 1: Docker (Recommended)

```bash
# Clone and navigate
git clone <repo>
cd dailykids-quest

# Build and start
docker-compose -f docker-compose.dev.yml build
docker-compose -f docker-compose.dev.yml up

# Access at http://localhost:3000
# Database admin: http://localhost:5050 (pgAdmin)
```

Then load data into the fresh database. **Pick one workflow per database volume** — the demo seed and
`migration.sql` both create `parent@demo.fr`, so they must not be combined
(reset with `docker-compose -f docker-compose.dev.yml down -v`).

**Fresh dev (demo data):**

```bash
docker-compose -f docker-compose.dev.yml up -d
npm run dev:seed      # creates parent@demo.fr / demo through the API (idempotent)
```

**Migration load (real data):**

```bash
docker-compose -f docker-compose.dev.yml up -d
npm run migrate       # loads migration.sql into the db container (see "Migration from Firebase")
```

`seed-demo.sql` is no longer auto-loaded by `docker-compose.dev.yml`; the volume line is commented out there.

### Option 2: Local Node.js

```bash
npm install

# Create .env.local
cat > .env.local << EOF
NODE_ENV=development
DATABASE_URL=sqlite://./data/dailykids.db
ADMIN_KEY=dev-secret
EOF

npm run dev
# Opens http://localhost:3000
```

## Login Credentials (Demo)

**Parent:**
- Email: parent@demo.fr
- Password: demo

**Children:**
- Emma: PIN 0000
- Lucas: PIN 1111
- Test: PIN 2222

## Architecture

```
Client (HTML/CSS/JS)
       ↓
Express.js Backend (Port 3000)
       ↓
PostgreSQL/SQLite Database
```

## Development

```bash
npm install          # Install dependencies
npm run dev:docker   # Run with Docker Compose
npm run test         # Run all tests
npm run test:watch   # Watch mode
npm run test:e2e     # E2E UI (Playwright; CHROMIUM_PATH=<chemin> pour utiliser un Chromium déjà installé)
npm run test:e2e:image  # the same scenarios against a running container (see playwright.container.config.js)
```

## Deployment

### Production Docker

```bash
docker build -t dailykids-quest:latest .

docker run -d \
  --name dailykids \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e DATABASE_URL=postgresql://user:pass@db.example.com:5432/dailykids \
  -e ADMIN_KEY=<your-secret> \
  -v /data/backups:/app/data/backups \
  dailykids-quest:latest
```

### Environment Variables

```bash
NODE_ENV              # development|production
PORT                  # Default: 3000
DATABASE_URL          # postgresql://... or sqlite://...
ADMIN_KEY             # Required for /admin.html and admin actions (refused when unset)
VAPID_SUBJECT        # mailto:you@real-address (required by Apple for iPhone push; default is a placeholder)
JWT_SECRET            # Signs login sessions. Use a long random value (openssl rand -hex 32) and keep it private; never commit it.
                      # If unset, a random one is generated and stored in the database (needs a persistent /app/data volume).
                      # The sample value that was once in the Dockerfile is public and is ignored. Changing it logs everyone out.
BREVO_API_KEY         # E-mail provider. Required in production for "mot de passe oublié" (the reset code is only ever sent by e-mail; without it the endpoint answers 503)
EMAIL_FROM            # Required with BREVO_API_KEY: sender address, must be a sender validated in Brevo (otherwise Brevo rejects the mails; errors are logged as "[EMAIL] Brevo <status> ...")
EMAIL_FROM_NAME       # Optional sender name (default DailyKids)
                      # Check the setup: POST /api {"action":"testEmail","adminKey":"<ADMIN_KEY>","to":"you@example.com"} -> {ok,status,detail}
AUTH_MAX_ATTEMPTS     # Failed logins / PIN / reset codes before an identifier is locked (default 8)
AUTH_LOCK_MS          # Lock duration in ms (default 900000 = 15 min)
LOG_LEVEL             # debug|info|warn|error
```

## Features

- ✅ Real-time family task management
- ✅ Multi-child household support
- ✅ Parent approval workflow for tasks/grades
- ✅ XP/gold reward system with levels
- ✅ Grade tracking and statistics
- ✅ Sanctions and reward catalog
- ✅ Admin panel with audit logs
- ✅ Offline-capable (SQLite)
- ✅ Self-hosted (no cloud dependency)
- ✅ JWT authentication

Statistics API (grades, rewards, sanctions): see [docs/API-STATISTICS.md](docs/API-STATISTICS.md).

## Migration from Firebase

To migrate existing Firebase data:

```bash
# Export Firebase
export FIREBASE_DATABASE_URL="https://your-project.firebaseio.com"
export FIREBASE_SERVICE_ACCOUNT_PATH="./firebase-service-account.json"
node migrate-firebase-export.mjs

# Transform to SQL
node migrate-transform.mjs

# Load into PostgreSQL (fresh volume, without the demo seed)
npm run migrate
```

## Testing

```bash
# Unit tests
npm test

# E2E tests (requires running server)
npm run dev &
npm run test:e2e
```

## License

MIT

## Langues

L'application est disponible en français, anglais, espagnol, arabe (droite à gauche), allemand, italien et portugais.
Par défaut, elle suit la langue du système (option « Automatique »); un choix explicite dans « Apparence et langue » l'emporte.
Une langue = un fichier `public/locales/<code>.js` + une entrée dans `I18n.LOCALES` (`public/i18n.js`), avec parité stricte des clés avec `fr.js` (testée).

Les traductions es, ar, de, it et pt ont été rédigées par un modèle d'IA et **doivent être relues par un locuteur de chaque langue**. Les points à vérifier en priorité sont listés dans `.superpowers/sdd/lvl-task-{4,5,6}-report.md` (non versionnés): choix de vocabulaire (quête, sanction, appréciation…), libellés des barèmes par défaut et accords.

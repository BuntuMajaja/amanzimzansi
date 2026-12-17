/**
 * Main entry point. Only wires middleware and mounts routes.
 * All business logic lives in routes/, db/, services/.
 */
const express = require('express');
const path = require('path');
const { buildLandingContext } = require('./lib/landing-context');
const faultsRouter = require('./routes/faults');
const notifyRouter = require('./routes/notify');
const newsRouter = require('./routes/news');
const feedRouter = require('./routes/feed');
const municipalityRouter = require('./routes/municipality');
const wardRouter = require('./routes/ward');
const { ingest } = require('./services/ingest');

const app = express();
const port = process.env.PORT || 3000;

app.set('trust proxy', 1);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

if (!process.env.DATABASE_URL) {
  console.error('ERROR: DATABASE_URL environment variable is required');
  process.exit(1);
}

app.use(express.json());

// Health check (Render requirement — no DB query so Neon can auto-suspend)
app.get('/health', (_req, res) => res.json({ status: 'healthy' }));

// Serve static files from public/ (index: false so / always hits EJS)
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// API routes
app.use('/api/faults', faultsRouter);
app.use('/api/notify', notifyRouter);
app.use('/api/news', newsRouter);
app.use('/api/feed', feedRouter);
app.use('/municipality', municipalityRouter);
app.use('/ward', wardRouter);

// POST /api/ingest — manually trigger data ingestion (dev/cron use)
app.post('/api/ingest', async (_req, res) => {
  try {
    const result = await ingest();
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[ingest] error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Landing page
app.get('/', async (_req, res) => {
  try {
    const ctx = await buildLandingContext();
    res.render('layout', ctx);
  } catch (err) {
    console.error('[/] render error:', err.message);
    res.status(500).send('Failed to load page');
  }
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
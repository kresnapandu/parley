import express from 'express';
import { fileURLToPath } from 'node:url';
import { loadUser } from './auth.js';
import { web } from './web.js';
import { mcp } from './mcp.js';
import { db } from './db.js';
import { layout, html } from './views.js';

const app = express();
app.disable('x-powered-by');
// Behind a hosting proxy (Fly/Railway/Render), set TRUST_PROXY=1 so req.ip and https are read correctly.
app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : 'loopback');

app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'",
  });
  next();
});

app.get('/healthz', (_req, res) => res.type('text/plain').send('ok'));
app.use('/static', express.static(fileURLToPath(new URL('../public', import.meta.url)), { maxAge: '1h' }));
app.use(mcp);
app.use(loadUser, web);

app.use((req, res) => res.status(404).send(layout({ title: 'Not found', user: req.user, body: html`<h1>Page not found</h1>` })));
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).send(layout({ title: 'Error', user: req.user, body: html`<h1>Something went wrong</h1><p class="muted">Please try again shortly.</p>` }));
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => console.log(`Parley running at http://localhost:${port} (MCP: /mcp)`));
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => { db.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}

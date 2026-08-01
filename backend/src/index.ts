import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { errorHandler } from './middleware/error-handler';
import ai from './routes/ai';
import cert from './routes/cert';
import pagespeed from './routes/pagespeed';
import portCheck from './routes/port-check';
import tech from './routes/tech';
import trace from './routes/trace';
import whois from './routes/whois';

// Kontrak endpoint mengikuti PRD §7 — kalau `cloudflare:sockets` suatu saat
// bermasalah, fallback ke Node.js kecil di Railway/Render TANPA mengubah
// kontrak ini (extension tidak perlu berubah).
const app = new Hono();

app.use('*', cors());
app.use('*', errorHandler);

app.get('/', (c) =>
  c.json({
    service: 'hosting-support-toolkit-backend',
    endpoints: ['POST /api/port-check', 'GET /api/cert?host=', 'GET /api/whois?domain=', 'POST /api/ai', 'GET /api/pagespeed?domain='],
  }),
);

app.route('/api/port-check', portCheck);
app.route('/api/cert', cert);
app.route('/api/trace', trace);
app.route('/api/tech', tech);
app.route('/api/whois', whois);
app.route('/api/ai', ai);
app.route('/api/pagespeed', pagespeed);

export default app;

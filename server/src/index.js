import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { config, SERVER_ROOT } from './config.js';
import routes from './routes.js';
import { initWhatsApp } from './whatsapp.js';

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api', routes);
app.get('/api/health', (req, res) => res.json({ ok: true }));

// Serve the built React app in production (client/dist), if present.
const clientDist = path.resolve(SERVER_ROOT, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(config.port, () => {
  console.log(`\n  WA-Auto API listening on http://localhost:${config.port}`);
  if (fs.existsSync(clientDist)) {
    console.log(`  Web app:  http://localhost:${config.port}`);
  } else {
    console.log(`  (Run the client with "npm run dev" for the UI during development.)`);
  }
  console.log('');
  initWhatsApp();
});

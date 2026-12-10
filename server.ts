import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import pipelineHandler from './api/pipeline/[step].js';
import paymentsHandler from './api/payments/[action].js';
import pwaHandler from './api/pwa/[action].js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '24mb' }));

  // Mount the exact same 3 consolidated serverless function handlers used on Vercel
  app.all('/api/health', (req, res) => {
    req.params = { ...req.params, step: 'health' };
    void pipelineHandler(req, res);
  });

  app.all('/api/preview-pet', (req, res) => {
    req.params = { ...req.params, step: 'preview-pet' };
    void pipelineHandler(req, res);
  });

  app.all('/api/coupons/validate', (req, res) => {
    req.params = { ...req.params, action: 'validate-coupon' };
    void paymentsHandler(req, res);
  });

  app.all('/api/pipeline/:step', (req, res) => {
    void pipelineHandler(req, res);
  });

  app.all('/api/payments/:action', (req, res) => {
    void paymentsHandler(req, res);
  });

  app.all('/api/pwa/:action', (req, res) => {
    void pwaHandler(req, res);
  });

  // Never let unknown /api/* routes fall through to SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`PixelPet Studio server running on http://0.0.0.0:${port}`);
  });
}

createApp();

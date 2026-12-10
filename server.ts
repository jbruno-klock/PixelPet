import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import healthHandler from './api/health.js';
import analyzeHandler from './api/pipeline/analyze.js';
import generateSheetHandler from './api/pipeline/generate-sheet.js';
import cropHandler from './api/pipeline/crop.js';
import packageHandler from './api/pipeline/package.js';
import createPaymentHandler from './api/payments/create.js';
import paymentWebhookHandler from './api/payments/webhook.js';
import paymentStatusHandler from './api/payments/status.js';
import cancelPaymentHandler from './api/payments/cancel.js';
import validateCouponHandler from './api/coupons/validate.js';
import previewPetHandler from './api/preview-pet.js';
import pwaPetHandler from './api/pwa/pet.js';
import pwaManifestHandler from './api/pwa/manifest.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '24mb' }));

  // Mount the exact same serverless function handlers used on Vercel
  app.all('/api/health', (req, res) => {
    void healthHandler(req, res);
  });

  app.all('/api/preview-pet', (req, res) => {
    void previewPetHandler(req, res);
  });

  app.all('/api/coupons/validate', (req, res) => {
    void validateCouponHandler(req, res);
  });

  app.all('/api/payments/create', (req, res) => {
    void createPaymentHandler(req, res);
  });

  app.all('/api/payments/webhook', (req, res) => {
    void paymentWebhookHandler(req, res);
  });

  app.all('/api/payments/status', (req, res) => {
    void paymentStatusHandler(req, res);
  });

  app.all('/api/payments/cancel', (req, res) => {
    void cancelPaymentHandler(req, res);
  });

  app.all('/api/pipeline/analyze', (req, res) => {
    void analyzeHandler(req, res);
  });

  app.all('/api/pipeline/generate-sheet', (req, res) => {
    void generateSheetHandler(req, res);
  });

  app.all('/api/pipeline/crop', (req, res) => {
    void cropHandler(req, res);
  });

  app.all('/api/pipeline/package', (req, res) => {
    void packageHandler(req, res);
  });

  app.all('/api/pwa/pet', (req, res) => {
    void pwaPetHandler(req, res);
  });

  app.all('/api/pwa/manifest', (req, res) => {
    void pwaManifestHandler(req, res);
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

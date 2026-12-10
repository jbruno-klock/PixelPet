import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function scanDemoPetsManifest(publicDemoPetsDir: string): Record<string, string[]> {
  const manifest: Record<string, string[]> = {};
  if (!fs.existsSync(publicDemoPetsDir)) return manifest;
  for (const entry of fs.readdirSync(publicDemoPetsDir).sort()) {
    const full = path.join(publicDemoPetsDir, entry);
    if (!fs.statSync(full).isDirectory()) continue;
    manifest[entry] = fs
      .readdirSync(full)
      .filter((f) => f.toLowerCase().endsWith('.png'))
      .sort();
  }
  return manifest;
}

export default defineConfig(() => {
  const publicDemoPetsDir = path.resolve(__dirname, 'public/demo-pets');

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Auto-detects all PNG frames in public/demo-pets/<petId>/ (walk1..8, run1..8, etc.)
      // with zero 404 network probes in dev and production builds.
      {
        name: 'demo-pets-manifest',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url || '').split('?')[0];
            if (urlPath === '/demo-pets/manifest.json') {
              const payload = JSON.stringify(scanDemoPetsManifest(publicDemoPetsDir), null, 2);
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(payload);
              return;
            }
            next();
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDemoDir = path.resolve(__dirname, 'dist/demo-pets');
          if (fs.existsSync(distDemoDir)) {
            const payload = JSON.stringify(scanDemoPetsManifest(publicDemoPetsDir), null, 2) + '\n';
            fs.writeFileSync(path.join(distDemoDir, 'manifest.json'), payload, 'utf-8');
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

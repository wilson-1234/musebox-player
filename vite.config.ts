import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 建置完成後自動掃描 dist/ 內所有 JS、CSS、圖示與 HTML，注入 sw.js 的預快取清單，
 * 確保電腦與手機只要開啟過一次線上版，所有程式碼與音訊解析器皆可 100% 離線運作。
 */
function injectSwPrecachePlugin(): Plugin {
  return {
    name: 'inject-sw-precache',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const relativeFiles: string[] = ['./'];
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (entry.name !== 'sw.js' && !entry.name.endsWith('.map')) {
            const rel = path.relative(distDir, full).split(path.sep).join('/');
            relativeFiles.push(`./${rel}`);
          }
        }
      };

      walk(distDir);

      const swContent = fs.readFileSync(swPath, 'utf-8');
      const buildVersion = `musebox-offline-${Date.now()}`;
      const patched = swContent
        .replace('__BUILD_CACHE_VERSION__', buildVersion)
        .replace('/*__PRECACHE_MANIFEST__*/[]', JSON.stringify(relativeFiles));

      fs.writeFileSync(swPath, patched, 'utf-8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), injectSwPrecachePlugin()],
  build: {
    target: 'esnext',
  },
  server: {
    host: true,
    port: 5173,
  },
});

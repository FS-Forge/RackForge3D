import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Builds a 100% self-contained single-file HTML template (dist-viewer/viewer.html)
 * that is copied into public/viewer-template.html so the app can export standalone
 * offline client HTML presentations without internet access.
 */
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: 'dist-viewer',
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    rollupOptions: {
      input: 'viewer.html',
    },
  },
});

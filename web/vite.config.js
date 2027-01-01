import { defineConfig } from 'vite';
export default defineConfig({ esbuild: { jsx: 'automatic', jsxImportSource: 'preact' }, build: { outDir: '../cmd/nboviewer/ui', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 } });

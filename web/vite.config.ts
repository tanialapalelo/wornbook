import { defineConfig } from 'vite'

export default defineConfig({
  assetsInclude: ['**/*.onnx'],
  // The Content-Security-Policy has no data: sources, so nothing is inlined.
  build: { target: 'es2023', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  worker: { format: 'es' },
  server: { port: 5199, strictPort: true, proxy: { '/api': 'http://localhost:8092' } },
})

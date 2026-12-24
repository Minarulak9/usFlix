import tailwindcss from '@tailwindcss/vite'
export default {
  root: 'lab/client',
  plugins: [tailwindcss()],
  worker: { format: 'es' as const },
  build: { target: 'es2022', outDir: '../../data/lab/site', emptyOutDir: true },
}

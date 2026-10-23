// Packaged embed build — the script-tag viewer (H-M10).
// `vite build --config vite.embed.config.ts` emits dist-embed/ with
// imagine-embed.js plus the chunk/worker siblings it needs — serve
// the whole directory, load it as a module:
//   <script type="module" src="imagine-embed.js"></script>
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist-embed',
    lib: { entry: 'src/embed.ts', formats: ['es'], fileName: () => 'imagine-embed.js' },
  },
});

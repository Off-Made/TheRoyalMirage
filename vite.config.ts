import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Solo per i test della Edge Function report-username (su Supabase e' il modulo vero).
      'npm:nodemailer@6.9.16': fileURLToPath(new URL('./tests/stubs/nodemailer.ts', import.meta.url)),
    },
  },
  server: {
    port: 5273,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      // Il gioco, e la paginetta "Non voglio piu' questi auguri" (4.7) nelle due lingue.
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        auguri: fileURLToPath(new URL('./auguri/index.html', import.meta.url)),
        'auguri-en': fileURLToPath(new URL('./auguri/en/index.html', import.meta.url)),
      },
      output: {
        manualChunks: {
          pixi: ['pixi.js', 'pixi-filters'],
          anim: ['gsap'],
        },
      },
    },
  },
  // I nostri shader sono stringhe TS, ma teniamo il loader per .frag/.vert
  assetsInclude: ['**/*.frag', '**/*.vert'],
});

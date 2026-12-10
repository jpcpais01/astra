import { defineConfig, loadEnv, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/** In `npm run dev`, serve /api/astro from api/astro.ts (on Vercel it is a serverless function). */
function astroApi(): Plugin {
  return {
    name: 'astro-api',
    configureServer(server) {
      server.middlewares.use('/api/astro', async (req, res) => {
        try {
          const mod = await server.ssrLoadModule('/api/astro.ts');
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const ac = new AbortController();
          res.on('close', () => ac.abort());
          const request = new Request('http://localhost/api/astro', { method: req.method, headers: req.headers as Record<string, string>, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined, signal: ac.signal });
          const out: Response = await mod.POST(request);
          res.statusCode = out.status;
          out.headers.forEach((v, k) => res.setHeader(k, v));
          if (!out.body) return res.end();
          const reader = out.body.getReader();
          for (;;) { const { value, done } = await reader.read(); if (done) break; res.write(value); }
          res.end();
        } catch (e) {
          res.statusCode = 500; res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    plugins: [preact(), astroApi()],
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/three')) return 'three';
            if (id.includes('node_modules/astronomy-engine')) return 'astronomy';
          },
        },
      },
    },
    server: { port: 5173 },
  };
});

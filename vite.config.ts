import { defineConfig, type Plugin } from 'vite';

/**
 * Social previews need absolute image URLs. On Vercel the production domain is exposed at build
 * time as VERCEL_PROJECT_PRODUCTION_URL (or SITE_URL can be set explicitly); without either,
 * %SITE_URL% becomes "." and the path stays relative.
 */
function siteUrl(): Plugin {
  const host = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '';
  const base = host ? (host.startsWith('http') ? host : `https://${host}`).replace(/\/$/, '') : '.';
  return {
    name: 'site-url',
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', base),
  };
}

export default defineConfig({
  base: './',
  plugins: [siteUrl()],
  build: {
    target: 'es2020',
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three';
          }
        },
      },
    },
  },
});

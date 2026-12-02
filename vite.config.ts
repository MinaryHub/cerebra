import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';

function readAppMeta(): { version: string; sha: string } {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version?: string;
  };
  const version = pkg.version || '1.0.0';
  let sha = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7);
  if (!sha) {
    try {
      sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    } catch {
      sha = 'dev';
    }
  }
  return { version, sha };
}

/**
 * Social previews need absolute image URLs. On Vercel the production domain is exposed at build
 * time as VERCEL_PROJECT_PRODUCTION_URL (or SITE_URL can be set explicitly); without either,
 * %SITE_URL% becomes "." and the path stays relative.
 * Also injects %APP_VERSION% and %BUILD_SHA% so the displayed version stays synced with package.json.
 */
function htmlMeta(): Plugin {
  const host = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '';
  const base = host ? (host.startsWith('http') ? host : `https://${host}`).replace(/\/$/, '') : '.';
  const { version, sha } = readAppMeta();
  return {
    name: 'html-meta',
    transformIndexHtml: (html) =>
      html
        .replaceAll('%SITE_URL%', base)
        .replaceAll('%APP_VERSION%', version)
        .replaceAll('%BUILD_SHA%', sha),
  };
}

export default defineConfig({
  base: './',
  plugins: [htmlMeta()],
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

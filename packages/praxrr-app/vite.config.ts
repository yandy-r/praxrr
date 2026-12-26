import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import deno from '@deno/vite-plugin';

const packageRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(packageRoot, '..', '..');
const distBuildOutput = join(repoRoot, 'dist', 'build');
const distSvelteKitOutput = join(repoRoot, 'dist', '.svelte-kit');

const packageJson = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf-8'));
const appSrcDir = resolve(process.cwd(), 'src');

export default defineConfig({
  plugins: [
    deno(),
    tailwindcss(),
    // SvelteKit 3 no longer reads svelte.config.js; its options are passed here.
    sveltekit({
      preprocess: vitePreprocess(),
      csrf: {
        // CSRF is enforced at runtime by src/hooks.server.ts (src/lib/server/security/csrf.ts):
        // proxy-aware (TRUSTED_PROXY-gated X-Forwarded-*), PRAXRR_TRUSTED_ORIGINS-aware, and it
        // covers JSON bodies — none of which SvelteKit's build-time check can do (its
        // trustedOrigins is baked into the generated bundle and cannot read runtime env).
        // Kit 3 removed `csrf.checkOrigin`; `trustedOrigins: ['*']` is its documented
        // replacement for `checkOrigin: false` and compiles SvelteKit's own check out, so the
        // app guard above stays the single CSRF gate (unchanged from Kit 2). Do not set
        // `paths.origin`: it is build-time and would override adapter-node's runtime ORIGIN.
        trustedOrigins: ['*'],
      },
      // Built with adapter-node and compiled into a standalone binary with `deno compile`
      // (entry: server-entry.js). `envPrefix` stays empty so the documented PORT/HOST/
      // BODY_SIZE_LIMIT/SHUTDOWN_TIMEOUT variables apply unprefixed.
      adapter: adapter({ out: distBuildOutput }),
      outDir: distSvelteKitOutput,
    }),
  ],
  // lucide-svelte ships extensionless imports that only resolve when Vite inlines it. vite-plugin-svelte
  // does not inline it on its own: it is listed in the repo-root package.json, not in this Vite root's.
  ssr: {
    noExternal: ['lucide-svelte'],
  },
  server: {
    port: 6969,
    host: true,
    allowedHosts: ['localhost', 'ubsrv'],
    watch: {
      usePolling: true,
      interval: 1000,
      ignored: ['**/*.tmp.*', '**/*~', '**/.#*'],
    },
    fs: {
      allow: [appSrcDir],
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
});

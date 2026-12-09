const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO_BASE = '/mohan-traders/';

module.exports = async function createViteConfig() {
  const { defineConfig, minify } = await import('vite');
  const ROOT_DIR = __dirname;

  function mohanaLegacyBundlePlugin() {
    let emittedBundleFileName = '';
    let emittedBundleSource = '';

    return {
      name: 'mohana-legacy-bundle',
      apply: 'build',
      async buildStart() {
        const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
        const scriptTagRegex = /<script\s+src="([^"]+)"><\/script>/gi;
        const matches = Array.from(indexHtml.matchAll(scriptTagRegex))
          .map(m => m[1])
          .filter(src => !/^https?:\/\//i.test(src));

        const combinedSource = matches
          .map(src => fs.readFileSync(path.resolve(ROOT_DIR, src), 'utf8'))
          .join('\n;\n');

        const minified = await minify('assets/app.bundle.js', combinedSource);
        if (minified.errors && minified.errors.length > 0) {
          throw new Error(`JS bundle minification failed: ${minified.errors.map(e => e.text || e).join('; ')}`);
        }
        emittedBundleSource = minified.code || combinedSource;
        const hash = crypto.createHash('sha256').update(emittedBundleSource).digest('hex').slice(0, 8);
        emittedBundleFileName = `assets/app-${hash}.js`;
      },
      generateBundle() {
        if (emittedBundleFileName && emittedBundleSource) {
          this.emitFile({
            type: 'asset',
            fileName: emittedBundleFileName,
            source: emittedBundleSource
          });
        }
      },
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          if (!emittedBundleFileName) return html;
          const scriptTagRegex = /<script\s+src="([^"]+)"><\/script>/gi;
          const matches = Array.from(html.matchAll(scriptTagRegex))
            .map(m => ({ full: m[0], src: m[1] }))
            .filter(m => !/^https?:\/\//i.test(m.src));
          if (matches.length === 0) return html;

          let updatedHtml = html;
          matches.forEach((m, idx) => {
            if (idx === matches.length - 1) {
              updatedHtml = updatedHtml.replace(m.full, `<script defer src="${REPO_BASE}${emittedBundleFileName}"></script>`);
            } else {
              updatedHtml = updatedHtml.replace(m.full, '');
            }
          });
          return updatedHtml.replace(/\n(?:[ \t]*\r?\n){2,}/g, '\n');
        }
      }
    };
  }

  return defineConfig({
    base: REPO_BASE,
    publicDir: false,
    plugins: [mohanaLegacyBundlePlugin()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      cssMinify: true
    }
  });
};

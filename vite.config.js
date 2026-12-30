import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const LICENSE_FILE = 'third-party-licenses.md'

// Vite's license file only lists bundled JS packages, so add the notice for
// Tailwind, whose CSS is shipped too.
function appendTailwindLicense() {
  return {
    name: 'append-tailwind-license',
    apply: 'build',
    writeBundle({ dir }) {
      const read = (file) => readFileSync(new URL(`./node_modules/tailwindcss/${file}`, import.meta.url), 'utf8')
      const { version } = JSON.parse(read('package.json'))
      appendFileSync(join(dir, LICENSE_FILE), `\n## tailwindcss - ${version} (MIT)\n\n${read('LICENSE')}`)
    },
  }
}

// The dev server's /__open-in-editor endpoint starts an editor process for any
// GET request, but only the error overlay on the dev server's own page uses it.
// Browsers label requests from other sites with Sec-Fetch-Site: refuse those.
function refuseCrossSiteEditorRequests() {
  return {
    name: 'refuse-cross-site-editor-requests',
    apply: 'serve',
    configureServer({ middlewares }) {
      middlewares.use((req, res, next) => {
        const site = req.headers['sec-fetch-site']
        const path = req.url.split('?', 1)[0].toLowerCase()
        if ((site === 'cross-site' || site === 'same-site') && path.includes('/__open-in-editor')) {
          res.statusCode = 403
          res.end()
          return
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), appendTailwindLicense(), refuseCrossSiteEditorRequests()],
  // Base path for GitHub Pages deployment
  base: '/annual-leave-calculator/',
  build: {
    license: { fileName: LICENSE_FILE },
  },
})

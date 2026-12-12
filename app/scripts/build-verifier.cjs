const { buildSync } = require('esbuild')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

module.exports = function buildVerifier() {
  const app = path.resolve(__dirname, '..')
  const result = buildSync({
    absWorkingDir: app,
    entryPoints: ['lib/ai/verify-enclave.browser.ts'],
    bundle: true,
    minify: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome110',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const hash = createHash('sha256').update(script).digest('base64')
  const policy = `default-src 'none'; script-src 'sha256-${hash}'; connect-src https://cloud-api.near.ai https://cloud.near.ai https://nras.attestation.nvidia.com/.well-known/jwks.json`
  const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${script}</script>`
  const dir = path.join(app, '.generated')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'near-verifier.html')
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== html) fs.writeFileSync(file, html)
}

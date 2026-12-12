// Bundled into a local WebView asset by Metro. No wallet, session token or chat data enters this context.
// Verification protocol adapted from yield-ai-agent/src/lib/advisor/nearProxy.ts (MIT).
import { AttestationClient, verifyModelAttestation } from '@nearai/inference-sdk'

async function verify() {
  const model = decodeURIComponent(location.hash.slice(1))
  const client = new AttestationClient({ baseUrl: 'https://cloud-api.near.ai/v1' })
  const { attestations, clientBinding } = await client.fetchModelAttestations({ model, signingAlgo: 'ed25519' })
  if (!attestations.length) throw new Error('NEAR returned no model attestation.')
  const reports = await Promise.all(
    attestations.map((attestation) => verifyModelAttestation({ attestation, clientBinding })),
  )
  const key = reports[0].signingPublicKey
  if (!key || !/^[0-9a-f]{64}$/i.test(key) || reports.some((report) => report.signingPublicKey !== key)) {
    throw new Error('NEAR reports do not agree on a verified model key.')
  }
  return { key, model }
}

const bridge = (window as unknown as { ReactNativeWebView: { postMessage(message: string): void } }).ReactNativeWebView
verify()
  .then((value) => bridge.postMessage(JSON.stringify(value)))
  .catch((error) => {
    bridge.postMessage(JSON.stringify({ error: error instanceof Error ? error.message : 'Model verification failed.' }))
  })

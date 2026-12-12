import { useEffect, useState } from 'react'
import { Asset } from 'expo-asset'
import { DomWebView } from '@expo/dom-webview'

export function NearVerifier({
  model,
  onKey,
  onError,
}: {
  model: string
  onKey: (key: string) => void
  onError: (error: Error) => void
}) {
  const [uri, setUri] = useState('')
  useEffect(() => {
    let active = true
    const timeout = setTimeout(() => onError(new Error('Model verification timed out.')), 90_000)
    Asset.fromModule(require('../.generated/near-verifier.html'))
      .downloadAsync()
      .then((asset) => {
        if (!asset.localUri?.startsWith('file://')) throw new Error('Local verifier is unavailable.')
        if (active) setUri(asset.localUri + '#' + encodeURIComponent(model))
      })
      .catch((e) => {
        if (active) onError(e)
      })
    return () => {
      active = false
      clearTimeout(timeout)
    }
  }, [model, onError])
  if (!uri) return null
  return (
    <DomWebView
      source={{ uri }}
      style={{ height: 1, flex: 0 }}
      containerStyle={{ height: 1, flex: 0 }}
      onRenderProcessGone={() => onError(new Error('The model verifier stopped.'))}
      onMessage={({ nativeEvent }) => {
        try {
          if (nativeEvent.url !== uri) throw new Error('Unexpected verifier origin.')
          const value = JSON.parse(nativeEvent.data)
          if (value.model !== model || typeof value.key !== 'string' || !/^[0-9a-f]{64}$/i.test(value.key)) {
            throw new Error(String(value.error ?? 'Invalid model verification result.'))
          }
          onKey(value.key)
        } catch (e) {
          onError(e instanceof Error ? e : new Error('Model verification failed.'))
        }
      }}
    />
  )
}

import { Fragment, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { colors, F, s } from '@/constants/theme'

function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g
  let last = 0
  let match: RegExpExecArray | null
  let idx = 0
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > last) nodes.push(line.slice(last, match.index))
    const token = match[0]
    const key = `${keyPrefix}-${idx++}`
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <Text key={key} style={{ fontFamily: F[700], color: colors.text }}>
          {token.slice(2, -2)}
        </Text>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <Text
          key={key}
          style={{
            fontFamily: 'monospace',
            fontSize: 14,
            color: colors.navy,
            backgroundColor: colors.cardAlt,
          }}
        >
          {token.slice(1, -1)}
        </Text>,
      )
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <Text key={key} style={{ fontStyle: 'italic' }}>
          {token.slice(1, -1)}
        </Text>,
      )
    }
    last = pattern.lastIndex
  }
  if (last < line.length) nodes.push(line.slice(last))
  return nodes
}

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'ordered'; prefix: string; text: string }
  | { kind: 'paragraph'; text: string }

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []

  const flushPara = () => {
    if (!para.length) return
    blocks.push({ kind: 'paragraph', text: para.join(' ') })
    para = []
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushPara()
      continue
    }
    const h = /^(#{1,3})\s+(.+)$/.exec(line)
    if (h) {
      flushPara()
      blocks.push({ kind: 'heading', level: h[1]!.length, text: h[2]! })
      continue
    }
    const b = /^[-*•]\s+(.+)$/.exec(line)
    if (b) {
      flushPara()
      blocks.push({ kind: 'bullet', text: b[1]! })
      continue
    }
    const o = /^(\d+\.)\s+(.+)$/.exec(line)
    if (o) {
      flushPara()
      blocks.push({ kind: 'ordered', prefix: o[1]!, text: o[2]! })
      continue
    }
    // Keep standalone bold lines (e.g. **How the numbers work**) as their own block
    if (/^\*\*[^*\n]+\*\*$/.test(line)) {
      flushPara()
      blocks.push({ kind: 'heading', level: 3, text: line.slice(2, -2) })
      continue
    }
    para.push(line)
  }
  flushPara()
  return blocks
}

export function MarkdownText({ text }: { text: string }) {
  const blocks = parseBlocks(text)
  const baseText = [s.text, { color: colors.text, lineHeight: 24 }]
  return (
    <View style={{ gap: 8 }}>
      {blocks.map((block, i) => {
        if (block.kind === 'heading') {
          return (
            <Text
              key={i}
              selectable
              style={{
                fontFamily: F[700],
                fontSize: block.level <= 2 ? 17 : 16,
                lineHeight: 23,
                color: colors.navy,
                marginTop: i > 0 ? 4 : 0,
              }}
            >
              {renderInline(block.text, `h-${i}`)}
            </Text>
          )
        }
        if (block.kind === 'bullet') {
          return (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
              <Text style={{ color: colors.accent, fontFamily: F[700], fontSize: 16, lineHeight: 24, width: 12 }}>
                •
              </Text>
              <Text selectable style={[...baseText, { flex: 1 }]}>
                {renderInline(block.text, `b-${i}`)}
              </Text>
            </View>
          )
        }
        if (block.kind === 'ordered') {
          return (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
              <Text style={{ color: colors.navy, fontFamily: F[600], fontSize: 15, lineHeight: 24, minWidth: 20 }}>
                {block.prefix}
              </Text>
              <Text selectable style={[...baseText, { flex: 1 }]}>
                {renderInline(block.text, `o-${i}`)}
              </Text>
            </View>
          )
        }
        return (
          <Fragment key={i}>
            <Text selectable style={baseText}>
              {renderInline(block.text, `p-${i}`)}
            </Text>
          </Fragment>
        )
      })}
    </View>
  )
}

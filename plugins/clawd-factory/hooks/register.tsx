import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Call, Cat, FieldProps } from '../types'
import { fieldAlt, fieldSvg } from './svg'
import type { SvgField } from './svg'

const PANE = 'clawd-factory'
const TITLE = 'Clawd Factory'

const calls = atom({ plugin: 'clawd-factory', key: 'calls' } as const, [])
const totals = atom({ plugin: 'clawd-factory', key: 'totals' } as const, {})
const turn = atom({ plugin: 'clawd-factory', key: 'turn' } as const, { n: 0, isActive: false })
const clock = atom({ plugin: 'clawd-factory', key: 'now' } as const, 0)

const CATS: Record<Cat, { name: string; color: string }> = {
  look: { name: '調べもの', color: '#7AA2C8' },
  edit: { name: '編集', color: '#E0A458' },
  run: { name: 'コマンド実行', color: '#D9757A' },
  agent: { name: 'サブエージェントへの依頼', color: '#B39DDB' },
  other: { name: 'その他の作業', color: '#8FA39A' },
}
const ORDER: Cat[] = ['look', 'edit', 'run', 'agent', 'other']

const BY_TOOL: Record<string, Cat> = {
  Read: 'look', Grep: 'look', Glob: 'look', LSP: 'look', WebFetch: 'look', WebSearch: 'look',
  Edit: 'edit', Write: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit',
  Bash: 'run', BashOutput: 'run', Monitor: 'run', PowerShell: 'run',
  Agent: 'agent', Task: 'agent', SendMessage: 'agent',
}
const catOf = (tool: string): Cat => BY_TOOL[tool] ?? 'other'

// フィールドに出すClawdの上限。多すぎると重なって見えなくなる
const MAX_CLAWDS = 14

// Haikuへの問い合わせは最大でこの間隔に1回。対象は直近の呼び出しだけ
const ASK_GAP_MS = 6000
const ASK_WINDOW_MS = 10_000
const SAY_SYSTEM =
  'あなたはClaude Codeのマスコット「Clawd」。いまやっている作業についての独り言を1つだけ返す。' +
  '日本語で12文字以内。絵文字・かぎかっこ・説明は付けない。'

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

function labelOf(input: object): string {
  const f = input as Record<string, unknown>
  const path = str(f.file_path) ?? str(f.notebook_path)
  if (path) return path.split('/').slice(-2).join('/')
  const text =
    str(f.command) ?? str(f.description) ?? str(f.pattern) ?? str(f.url) ?? str(f.query) ?? str(f.skill) ?? ''
  return text.split('\n')[0].trim()
}

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
}

function cleanLine(text: string): string {
  return [...text.split('\n')[0].replace(/[「」『』"'`\s]/g, '')].slice(0, 14).join('')
}

// ターン中だけ1秒ごとに時刻を進め、経過時間の表示を更新する
async function tick($: EngineInterface): Promise<void> {
  const t = await read($, turn)
  if (!t.isActive) return
  const now = await $.clock.now()
  await update($, clock, () => now)
}

// 再読み込みで初期化されてよい値なので、$.stateではなくモジュール変数に置く
let isAsking = false
let lastAskAt = Number.NEGATIVE_INFINITY

// まだセリフのない直近の呼び出しを1つ選び、Haikuに独り言を作らせる
async function speak($: EngineInterface): Promise<void> {
  if (isAsking) return
  const now = await $.clock.now()
  if (now - lastAskAt < ASK_GAP_MS) return
  const t = await read($, turn)
  if (!t.isActive) return
  const list = await read($, calls)
  const target = [...list].reverse().find(c => c.say === undefined && !c.isSub && now - c.startedAt < ASK_WINDOW_MS)
  if (target === undefined) return

  isAsking = true
  lastAskAt = now
  try {
    const r = await $.model.complete({
      model: 'haiku',
      system: SAY_SYSTEM,
      prompt: `作業: ${CATS[target.cat].name}\nツール: ${target.tool}\n対象: ${target.label || 'なし'}`,
      maxTokens: 40,
      effort: 'low',
      timeoutMs: 8000,
    })
    const line = r.isAnswered ? cleanLine(r.text) : ''
    await update($, calls, l => l.map(c => (c.id === target.id ? { ...c, say: line } : c)))
  } finally {
    isAsking = false
  }
}

async function finish($: EngineInterface, call: Call, hasFailed: boolean): Promise<void> {
  const endedAt = await $.clock.now()
  await update($, calls, list =>
    list.map(one => (one.id === call.id ? { ...one, endedAt, hasFailed } : one)),
  )
  await update($, totals, tally => {
    const cur = tally[call.cat] ?? { n: 0, failed: 0 }
    return { ...tally, [call.cat]: { n: cur.n + 1, failed: cur.failed + (hasFailed ? 1 : 0) } }
  })
  await update($, clock, () => endedAt)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'clawd-factory', description: 'Clawd Factory(作業状況)のペインを開く' })
    void $.ui.open({ id: PANE, title: TITLE })
    void $.clock.every(1000, () => void tick($))
    void $.clock.every(2000, () => void speak($).catch(() => undefined))
    // 再読み込み(ホットリロード)のたびにsession.startが走るので、読み込まれたことを知らせる
    void $.ui.toast('Clawd Factoryを読み込みました')

    return next(e)
  })

  on('command.run', { command: 'clawd-factory' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'Clawd Factoryのペインを開きました。' }
  })

  on('turn.start', async ($, e, next) => {
    const now = await $.clock.now()
    // サブエージェントのターンで回数が増えないよう、進行中なら数えない
    await update($, turn, t => (t.isActive ? t : { ...t, n: t.n + 1, isActive: true, startedAt: now }))
    await update($, clock, () => now)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const now = await $.clock.now()
      await update($, turn, t => ({
        ...t,
        isActive: false,
        lastMs: t.startedAt === undefined ? undefined : now - t.startedAt,
      }))
      await update($, clock, () => now)
    }

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const startedAt = await $.clock.now()
    const call: Call = {
      id: e.tool_use_id,
      tool: e.tool,
      cat: catOf(e.tool),
      label: labelOf(e),
      startedAt,
      isSub: e.agentId !== undefined,
    }
    await update($, calls, list => {
      const seq = (list[list.length - 1]?.seq ?? list.length) + 1
      return [...list, { ...call, seq }].slice(-300)
    })
    await update($, clock, () => startedAt)

    let hasFailed = true
    try {
      const ran = await next(e)
      hasFailed = ran.deny !== undefined || ran.isError === true

      return ran
    } finally {
      // 表示の更新に失敗しても、ツールの結果は必ずそのまま返す
      await finish($, call, hasFailed).catch(() => undefined)
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const list = await read($, calls)
    const tally = await read($, totals)
    const t = await read($, turn)
    const rows = e.viewport?.rows ?? 30
    // SVG版は経過秒を出さない。毎秒の時計を読むと毎秒描き直され、SVGのアニメーションが頭から再生し直されるため
    const isSvg = e.surface === 'desktop' || e.surface === 'mobile'
    const now = isSvg ? undefined : await read($, clock)
    const since = (from: number): string => (now === undefined ? '' : ` ${fmt(now - from)}`)

    // 1行目: いま何をしているか
    const running = list.filter(c => c.endedAt === undefined && !c.isSub)
    const head = running[running.length - 1]
    const status = head
      ? `● ${head.tool}${since(head.startedAt)}${head.label ? `  ${head.label}` : ''}`
      : t.isActive
        ? `● 考え中${now === undefined ? '' : `  経過${fmt(now - (t.startedAt ?? now))}`}`
        : `○ 待機中${t.lastMs === undefined ? '' : `  前回のターン${fmt(t.lastMs)}`}`
    const statusColor = head ? CATS[head.cat].color : undefined

    const total = ORDER.reduce((n, c) => n + (tally[c]?.n ?? 0), 0)
    const failed = ORDER.reduce((n, c) => n + (tally[c]?.failed ?? 0), 0)
    const footer = `ターン${t.n} · 呼び出し${total}回${failed > 0 ? ` · 失敗${failed}` : ''}`

    const recent = list.slice(-MAX_CLAWDS)

    if (e.surface === 'desktop' || e.surface === 'mobile') {
      const { Box, Text, Svg } = $.ui.resolve(e)
      // 歩く・✓を出す演出は、直近のイベントの直後のClawdだけに付ける(時計ではなくイベント時刻で決め、描き直しで変わらないようにする)
      const lastEventAt = Math.max(0, ...recent.map(c => c.endedAt ?? c.startedAt))
      const field: SvgField = {
        width: Math.max(240, Math.min(1400, Math.round(e.props.bodyColumns * 10.5))),
        isActive: t.isActive,
        workers: recent.map(c => ({
          id: c.id,
          cat: c.cat,
          state: c.endedAt === undefined ? 'run' : c.hasFailed ? 'fail' : 'ok',
          isSub: c.isSub === true,
          say: c.say ?? '',
          seq: c.seq ?? 0,
          isFreshStart: c.endedAt === undefined && c.startedAt >= lastEventAt - 1200,
          isFreshEnd: c.endedAt !== undefined && c.endedAt >= lastEventAt - 2500,
        })),
      }
      if (field.workers.length === 0) {
        field.workers.push({
          id: 'clawd', cat: 'other', state: t.isActive ? 'run' : 'ok', isSub: false, say: '', seq: 0,
          isFreshStart: false, isFreshEnd: false,
        })
      }

      return (
        <Box flexDirection="column">
          <Text color={statusColor} dimColor={!head && !t.isActive} wrap="truncate-end">
            {status}
          </Text>
          <Svg source={fieldSvg(field)} alt={fieldAlt(field)} isInteractive />
          <Text dimColor>{footer}</Text>
        </Box>
      )
    }

    if (e.surface === 'terminal') {
      const { Box, Text, Client } = $.ui.resolve(e)
      // 幅を'100%'にすると親の幅が中身で決まり大きさがループするので数値で渡す
      const cols = Math.max(12, e.props.bodyColumns - 1)
      const fieldRows = Math.min(16, Math.max(7, rows - 4))
      const field: FieldProps = {
        cols,
        rows: fieldRows,
        isActive: t.isActive,
        workers: recent.map(c => ({
          id: c.id,
          cat: c.cat,
          state: c.endedAt === undefined ? 'run' : c.hasFailed ? 'fail' : 'ok',
          isSub: c.isSub === true,
          say: c.say ?? '',
          seq: c.seq ?? 0,
        })),
      }

      return (
        <Box flexDirection="column">
          <Text color={statusColor} dimColor={!head && !t.isActive} wrap="truncate-end">
            {status}
          </Text>
          <Client key="field" module="./field.tsx" props={field} width={cols} height={fieldRows} />
          <Text dimColor>{footer}</Text>
        </Box>
      )
    }

    // ClientもSvgもない画面(VS Code)では文字だけで出す
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Text wrap="truncate-end">{status}</Text>
        <Text dimColor>{footer}</Text>
      </Box>
    )
  })
}

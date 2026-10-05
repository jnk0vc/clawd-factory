import type { ClientModule } from 'claude-code'

import type { Cat, FieldProps, Worker } from '../types'

// Clawd Factory(ターミナル用): ツール呼び出し1回につきClawdが1匹。描画はこのモジュールの中だけで回し、エンジンは経由しない

type Mote = {
  x: number
  tx: number
  lane: number
  cat: Cat
  state: Worker['state']
  since: number
  isSub: boolean
  say: string
  isMoving: boolean
}

type S = { t: number; seed: number; motes: Record<string, Mote> }

type Cell = { ch: string; color?: string; dim: boolean }

const TICK_MS = 150
const SPRITE_W = 5
const LANE_H = 3
const FRESH_TICKS = 16 // ✓/✗を出しておく長さ(約2.4秒)
const SAY_TICKS = 30 // 終わったあともセリフを残す長さ(約4.5秒)

const CLAY = '#D97757'
const GRAY = '#9A948C'
const OK = '#7FB77E'
const FAIL = '#E5484D'
const TINT: Record<Cat, string> = {
  look: '#7AA2C8',
  edit: '#E0A458',
  run: '#D9757A',
  agent: '#B39DDB',
  other: '#8FA39A',
}
const PARTICLE: Record<Cat, [string, string]> = {
  look: ['?', '…'],
  edit: ['✦', '✧'],
  run: ['>_', '> '],
  agent: ['!', '¡'],
  other: ['•', '·'],
}
const STATIONS: { cat: Cat; name: string; at: number }[] = [
  { cat: 'look', name: 'Library', at: 0.12 },
  { cat: 'edit', name: 'Workshop', at: 0.45 },
  { cat: 'run', name: 'Terminal', at: 0.78 },
]

// 再読み込みや描画のたびに最新のpropsを置き、タイマーから読む
let latest: FieldProps = { workers: [], isActive: false, cols: 40, rows: 10 }

function hash(text: string): number {
  let ht = 2166136261
  for (let i = 0; i < text.length; i++) ht = Math.imul(ht ^ text.charCodeAt(i), 16777619)
  return ht >>> 0
}

const isWide = (ch: string): boolean => ch.charCodeAt(0) >= 0x2e80

function stationX(cat: Cat, w: number): number | undefined {
  const st = STATIONS.find(s => s.cat === cat)
  return st === undefined ? undefined : Math.round(st.at * (w - SPRITE_W))
}

// 仕事がないときも1匹は置いておく(ターン中は考え中、外では昼寝)
function cast(): Worker[] {
  if (latest.workers.length > 0) return latest.workers
  return [{ id: 'clawd', cat: 'other', state: latest.isActive ? 'run' : 'ok', isSub: false, say: '', seq: 0 }]
}

function step(s: S, w: number, ht: number): S {
  let seed = s.seed
  const rand = (): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const lanes = Math.max(1, Math.floor((ht - 1) / LANE_H))
  const maxX = Math.max(0, w - SPRITE_W)
  const motes: Record<string, Mote> = {}

  for (const wk of cast()) {
    const prev = s.motes[wk.id]
    const hs = hash(wk.id)
    const m: Mote = prev
      ? { ...prev }
      : { x: 0, tx: 0, lane: hs % lanes, cat: wk.cat, state: wk.state, since: s.t, isSub: wk.isSub, say: wk.say, isMoving: false }
    if (m.state !== wk.state) {
      m.state = wk.state
      m.since = s.t
    }
    m.lane = Math.min(m.lane, lanes - 1)
    m.cat = wk.cat
    m.isSub = wk.isSub
    m.say = wk.say

    const home = stationX(wk.cat, w)
    if (m.state === 'run' && home !== undefined) {
      m.tx = Math.min(maxX, Math.max(0, home + (hs % 5) - 2))
    } else if (m.x === m.tx && rand() < 0.04) {
      m.tx = Math.floor(rand() * (maxX + 1))
    }

    // 仕事中は毎tick、うろつきは2tickに1歩。ターン外は寝ているので動かない
    const isAwake = latest.isActive || m.state === 'run'
    const pace = m.state === 'run' ? 1 : 2
    m.isMoving = isAwake && m.x !== m.tx
    if (m.isMoving && s.t % pace === 0) m.x += Math.sign(m.tx - m.x)
    m.x = Math.min(maxX, Math.max(0, m.x))
    motes[wk.id] = m
  }

  return { t: s.t + 1, seed, motes }
}

function draw(s: S, w: number, ht: number): Cell[][] {
  const grid: Cell[][] = Array.from({ length: ht }, () =>
    Array.from({ length: w }, (): Cell => ({ ch: ' ', dim: false })),
  )
  const put = (x: number, y: number, text: string, color?: string, dim = false): void => {
    if (y < 0 || y >= ht) return
    let cx = x
    for (const ch of text) {
      const span = isWide(ch) ? 2 : 1
      if (cx >= 0 && cx + span <= w) {
        grid[y][cx] = { ch, color, dim }
        if (span === 2) grid[y][cx + 1] = { ch: '', color, dim }
      }
      cx += span
    }
  }

  // 地面と持ち場
  put(0, ht - 1, '─'.repeat(w), undefined, true)
  for (const st of STATIONS) {
    const x = stationX(st.cat, w)
    if (x !== undefined) put(x + 1, ht - 1, st.name, TINT[st.cat])
  }

  const t = s.t
  const order = cast().map(wk => wk.id)
  const motes = order.map(id => s.motes[id]).filter((m): m is Mote => m !== undefined)
  const sayers = motes.filter(m => m.say !== '' && (m.state === 'run' || t - m.since < SAY_TICKS)).slice(-2)

  for (const [i, m] of motes.entries()) {
    const y = m.lane * LANE_H
    const isAsleep = !latest.isActive && m.state !== 'run'
    const isFresh = m.state !== 'run' && t - m.since < FRESH_TICKS
    // 体の色は作業の種類で分け、サブエージェントは薄く出す
    const body = m.cat === 'other' ? CLAY : TINT[m.cat]
    const isDim = m.isSub

    if (isAsleep) {
      put(m.x, y + 1, ' ▄▄▄ ', body, isDim)
      put(m.x, y + 2, '▐███▌', body, isDim)
      const drift = Math.floor((t + i * 5) / 8) % 3
      put(m.x + 3 + drift, y, drift === 2 ? 'Z' : 'z', GRAY)
      continue
    }

    const hasFailed = isFresh && m.state === 'fail'
    const face = hasFailed ? '▐×█×▌' : m.state === 'run' && Math.floor((t + i) / 3) % 2 === 1 ? '▐▙█▟▌' : '▐▛█▜▌'
    const legs = m.isMoving && t % 2 === 1 ? '▘▝ ▘▝' : '▝▘ ▝▘'
    put(m.x, y + 1, face, hasFailed ? GRAY : body, isDim)
    put(m.x, y + 2, legs, hasFailed ? GRAY : body, isDim)

    if (m.state === 'run') {
      const pair = m.cat === 'other' && order.length === 1 ? (['…', '‥'] as [string, string]) : PARTICLE[m.cat]
      put(m.x + 2, y, pair[Math.floor((t + i) / 3) % 2], TINT[m.cat])
    } else if (isFresh) {
      put(m.x + 2, y, m.state === 'fail' ? '✗' : '✓', m.state === 'fail' ? FAIL : OK)
    }
  }

  // セリフは最新の2匹まで。はみ出すときは左へずらす
  for (const m of sayers) {
    const text = `「${m.say}」`
    const width = [...text].reduce((n, ch) => n + (isWide(ch) ? 2 : 1), 0)
    put(Math.max(0, Math.min(m.x + 4, w - width)), m.lane * LANE_H, text)
  }

  return grid
}

const Field: ClientModule<FieldProps, S> = (props, surface) => {
  latest = props
  const { Box, Text } = surface.elements
  // 測られた大きさ(surface.columns/rows)で描くと、描いた大きさで枠が測り直されてループするため、
  // 大きさはフックから受け取った値で固定する
  const w = Math.max(SPRITE_W + 2, props.cols)
  const ht = Math.max(LANE_H + 1, props.rows)

  if (surface.state === undefined) {
    surface.every(TICK_MS, () => {
      const cur = surface.state
      if (cur !== undefined) {
        surface.setState(step(cur, Math.max(SPRITE_W + 2, latest.cols), Math.max(LANE_H + 1, latest.rows)))
      }
    })
    surface.setState({ t: 0, seed: 7, motes: {} })
  }

  const s = surface.state ?? { t: 0, seed: 7, motes: {} }
  const grid = draw(s, w, ht)

  // 同じ色が続く部分を1つのTextにまとめ、要素数を抑える
  return (
    <Box flexDirection="column" width={w} height={ht} overflow="hidden">
      {grid.map(row => {
        const runs: Cell[] = []
        for (const c of row) {
          const last = runs[runs.length - 1]
          if (last && last.color === c.color && last.dim === c.dim) last.ch += c.ch
          else runs.push({ ...c })
        }
        return (
          <Box flexDirection="row" width={w} height={1} overflow="hidden">
            {runs.map(r => (
              <Text color={r.color} dimColor={r.dim}>
                {r.ch}
              </Text>
            ))}
          </Box>
        )
      })}
    </Box>
  )
}

export default Field

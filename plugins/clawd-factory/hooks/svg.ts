import type { Cat, FieldProps, Worker } from '../types'

// Clawd FactoryのSVG版(デスクトップ・モバイル用)。動きはSMILでブラウザに任せ、
// フックが描き直すのは状態が変わったときだけにする

export type SvgWorker = Worker & {
  // 直近のイベントの直後なら歩く演出を入れる(始まったばかり=持ち場へ、終わったばかり=戻る)
  isFreshStart: boolean
  isFreshEnd: boolean
}

export type SvgField = Omit<FieldProps, 'workers' | 'cols' | 'rows'> & { workers: SvgWorker[]; width: number }

export const SVG_HEIGHT = 252

const CLAY = '#D97757'
const GRAY = '#9A948C'
const OK = '#5FA35E'
const FAIL = '#E5484D'
const TINT: Record<Cat, string> = {
  look: '#5B8DBF',
  edit: '#D6923A',
  run: '#D0606A',
  agent: '#9A7FD0',
  other: '#7E958B',
}
const PARTICLE: Record<Cat, string> = { look: '?', edit: '✦', run: '&gt;_', agent: '!', other: '•' }
const STATIONS: { cat: Cat; name: string; at: number }[] = [
  { cat: 'look', name: 'Library', at: 0.1 },
  { cat: 'edit', name: 'Workshop', at: 0.45 },
  { cat: 'run', name: 'Terminal', at: 0.8 },
]

// Claude CodeのロゴのClawdを16×5のピクセルに起こしたもの(目は抜き)
const SX = 4
// ターミナルの文字マス(縦長)と同じ比率にするため、縦は横の2倍
const SY = 8
const SPRITE_W = 16 * SX
const LANES = [26, 72, 118, 164]
const GROUND = 230

function hash(text: string): number {
  let v = 2166136261
  for (let i = 0; i < text.length; i++) v = Math.imul(v ^ text.charCodeAt(i), 16777619)
  return v >>> 0
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const DEFS = `<defs>
<path id="clawd-body" d="M2 0h12v1H2zM2 1h2v1H2zM5 1h6v1H5zM12 1h2v1h-2zM0 2h16v1H0zM2 3h12v1H2z"/>
<path id="clawd-legA" d="M3 4h1v1H3zM5 4h1v1H5zM10 4h1v1h-1zM12 4h1v1h-1z"/>
<path id="clawd-legB" d="M4 4h1v1H4zM6 4h1v1H6zM9 4h1v1H9zM11 4h1v1h-1z"/>
<path id="clawd-nap" d="M2 0h12v1H2zM2 1h12v1H2zM0 2h16v1H0zM2 3h12v1H2z"/>
</defs>
<style>
text{font-family:system-ui,-apple-system,"Hiragino Sans",sans-serif}
.ground{stroke:#8A857E;stroke-width:1}
.label{font-size:11px;font-weight:600}
.bubble rect{fill:#FFFFFF;stroke:#CFC9C0}
.bubble text{fill:#2A2622;font-size:11px}
.lid{fill:#3A2A25}
@media (prefers-color-scheme: dark){
.bubble rect{fill:#2B2926;stroke:#55504A}
.bubble text{fill:#EDE8E1}
}
</style>`

// 立ち位置: 通し番号があれば段は番号順、同じ段の中では黄金比で散らして重なりにくくする
function place(wk: SvgWorker, width: number): { y: number; home: number } {
  const range = Math.max(1, width - SPRITE_W - 12)
  if (wk.seq > 0) {
    const lane = wk.seq % LANES.length
    const slot = Math.floor(wk.seq / LANES.length)
    const f = (slot * 0.6180339887 + lane * 0.25) % 1
    return { y: LANES[wk.seq % LANES.length], home: 6 + Math.round(f * range) }
  }
  const hs = hash(wk.id)
  return { y: LANES[(hs >>> 8) % LANES.length], home: 6 + (hs % range) }
}

function stationX(cat: Cat, width: number): number | undefined {
  const st = STATIONS.find(s => s.cat === cat)
  return st === undefined ? undefined : Math.round(st.at * (width - SPRITE_W))
}

function clawd(wk: SvgWorker, i: number, field: SvgField): string {
  const { width, isActive } = field
  const hs = hash(wk.id)
  const { y, home } = place(wk, width)
  const desk = stationX(wk.cat, width)
  const atDesk = desk === undefined ? undefined : Math.max(0, Math.min(width - SPRITE_W, desk + (((wk.seq > 0 ? wk.seq * 7 : hs >>> 4) % 49) - 24)))
  const isRunning = wk.state === 'run'
  const isAsleep = !isActive && !isRunning
  // 体の色は作業の種類で分ける。その他の作業は元のClawdの色
  const color = wk.cat === 'other' ? CLAY : TINT[wk.cat]
  const delay = ((hs >>> 12) % 10) / 10

  // 外側: 歩き(持ち場へ行く・戻る)。終点で止める
  let x = home
  let walk = ''
  if (isRunning && atDesk !== undefined) {
    x = atDesk
    if (wk.isFreshStart) {
      walk = `<animateTransform attributeName="transform" type="translate" from="${home} ${y}" to="${atDesk} ${y}" dur="0.9s" fill="freeze"/>`
    }
  } else if (!isRunning && wk.isFreshEnd && atDesk !== undefined) {
    walk = `<animateTransform attributeName="transform" type="translate" from="${atDesk} ${y}" to="${home} ${y}" begin="1s" dur="1.4s" fill="freeze"/>`
    x = atDesk
  }

  // 内側: その場の動き(作業中は上下に揺れる、起きている間はうろうろ、寝ていれば止まる)
  let idle = ''
  if (isRunning) {
    const amp = atDesk === undefined ? 24 : 0
    idle =
      amp > 0
        ? `<animateTransform attributeName="transform" type="translate" values="0 0;${amp} 0;0 0;${-amp} 0;0 0" dur="2.4s" repeatCount="indefinite"/>`
        : `<animateTransform attributeName="transform" type="translate" values="0 0;0 -2;0 0" dur="0.5s" begin="${delay}s" repeatCount="indefinite"/>`
  } else if (!isAsleep) {
    const amp = 10 + (hs % 22)
    const dur = 5 + (hs % 6)
    idle = `<animateTransform attributeName="transform" type="translate" values="0 0;${amp} 0;${amp} 0;0 0;0 0" keyTimes="0;0.35;0.5;0.85;1" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/>`
  }

  const isMoving = !isAsleep && (isRunning ? atDesk === undefined || wk.isFreshStart : true)
  const legs = isAsleep
    ? ''
    : isMoving
      ? `<use href="#clawd-legA"><animate attributeName="opacity" values="1;0" calcMode="discrete" dur="0.36s" repeatCount="indefinite"/></use>` +
        `<use href="#clawd-legB" opacity="0"><animate attributeName="opacity" values="0;1" calcMode="discrete" dur="0.36s" repeatCount="indefinite"/></use>`
      : `<use href="#clawd-legA"/>`
  const hasFailed = wk.state === 'fail' && wk.isFreshEnd
  const fill = hasFailed ? GRAY : color
  // サブエージェントのClawdは同じ色を半透明にして見分ける
  const look = `fill="${fill}"${wk.isSub ? ' opacity="0.55"' : ''}`
  const sprite = isAsleep
    ? `<g transform="translate(0 ${SY}) scale(${SX} ${SY})" ${look}><use href="#clawd-nap"/><rect class="lid" x="3.8" y="1.4" width="1.4" height="0.25"/><rect class="lid" x="10.8" y="1.4" width="1.4" height="0.25"/><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0;0 0.12;0 0" dur="3s" repeatCount="indefinite"/></g>`
    : `<g transform="scale(${SX} ${SY})" ${look}><use href="#clawd-body"/>${legs}</g>`

  let mark = ''
  if (isRunning) {
    mark = `<text x="${SPRITE_W / 2 - 4}" y="-6" font-size="13" font-weight="700" fill="${TINT[wk.cat]}">${PARTICLE[wk.cat]}<animate attributeName="opacity" values="1;0.35;1" dur="0.8s" repeatCount="indefinite"/></text>`
  } else if (wk.isFreshEnd) {
    mark = `<text x="${SPRITE_W / 2 - 4}" y="-6" font-size="13" font-weight="700" fill="${hasFailed ? FAIL : OK}">${hasFailed ? '✗' : '✓'}<animate attributeName="opacity" from="1" to="0" begin="2s" dur="0.8s" fill="freeze"/></text>`
  } else if (isAsleep) {
    mark =
      `<text x="${SPRITE_W - 6}" y="2" font-size="11" fill="${GRAY}">z` +
      `<animateTransform attributeName="transform" type="translate" values="0 0;7 -16" dur="2.6s" begin="${delay + i * 0.17}s" repeatCount="indefinite"/>` +
      `<animate attributeName="opacity" values="0;1;0" dur="2.6s" begin="${delay + i * 0.17}s" repeatCount="indefinite"/></text>`
  }

  return `<g transform="translate(${x} ${y})">${walk}<g>${idle}${mark}${sprite}</g></g>`
}

function bubble(wk: SvgWorker, field: SvgField): string {
  const { y, home } = place(wk, field.width)
  const desk = stationX(wk.cat, field.width)
  const x0 = wk.state === 'run' && desk !== undefined ? desk : home
  const w = [...wk.say].length * 11 + 16
  const bx = Math.max(2, Math.min(x0 + SPRITE_W - 6, field.width - w - 2))
  return (
    `<g class="bubble" transform="translate(${bx} ${y - 30})">` +
    `<rect width="${w}" height="19" rx="7"/><text x="8" y="13.5">${esc(wk.say)}</text>` +
    `<animate attributeName="opacity" from="1" to="0" begin="4.5s" dur="0.6s" fill="freeze"/></g>`
  )
}

export function fieldSvg(field: SvgField): string {
  const { width } = field
  const ground =
    `<line class="ground" x1="0" y1="${GROUND}" x2="${width}" y2="${GROUND}"/>` +
    STATIONS.map(st => {
      const x = (stationX(st.cat, width) ?? 0) + SPRITE_W / 2
      return (
        `<rect x="${x - 26}" y="${GROUND - 3}" width="52" height="3" rx="1.5" fill="${TINT[st.cat]}" opacity="0.55"/>` +
        `<text class="label" x="${x}" y="${GROUND + 15}" text-anchor="middle" fill="${TINT[st.cat]}">${st.name}</text>`
      )
    }).join('')

  // 作業中のClawdを手前(後ろに描く)にする
  const order = [...field.workers].sort((a, b) => Number(a.state === 'run') - Number(b.state === 'run'))
  const clawds = order.map((wk, i) => clawd(wk, i, field)).join('')
  const bubbles = field.workers
    .filter(wk => wk.say !== '' && (wk.state === 'run' || wk.isFreshEnd))
    .slice(-2)
    .map(wk => bubble(wk, field))
    .join('')

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${SVG_HEIGHT}" viewBox="0 0 ${width} ${SVG_HEIGHT}">` +
    `${DEFS}${ground}${clawds}${bubbles}</svg>`
  )
}

export function fieldAlt(field: SvgField): string {
  const running = field.workers.filter(wk => wk.state === 'run').length
  if (!field.isActive && running === 0) return `Clawd${field.workers.length}匹がお昼寝中`
  return `Clawd${field.workers.length}匹のうち${running}匹が作業中`
}

export type Cat = 'look' | 'edit' | 'run' | 'agent' | 'other'

export type Call = {
  id: string
  tool: string
  cat: Cat
  label: string
  startedAt: number
  endedAt?: number
  hasFailed?: boolean
  isSub?: boolean
  // Haikuが作ったセリフ。''は「聞いたが使えなかった」、未設定は「まだ聞いていない」
  say?: string
  // セッション内の通し番号。Clawdの立ち位置を散らすのに使う
  seq?: number
}

export type Tally = Partial<Record<Cat, { n: number; failed: number }>>

export type Turn = {
  n: number
  isActive: boolean
  startedAt?: number
  lastMs?: number
}

// フィールド(Clientモジュール)に渡す1匹分のデータ
export type Worker = {
  id: string
  cat: Cat
  state: 'run' | 'ok' | 'fail'
  isSub: boolean
  say: string
  seq: number
}

export type FieldProps = {
  workers: Worker[]
  isActive: boolean
  // フィールドの大きさ(セル数)。フィールドはこの大きさで描く
  cols: number
  rows: number
}

declare module 'claude-code' {
  interface PluginState {
    'clawd-factory': {
      calls: Call[]
      totals: Tally
      turn: Turn
      now: number
    }
  }
}

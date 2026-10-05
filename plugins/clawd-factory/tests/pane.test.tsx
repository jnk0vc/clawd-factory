import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  component: 'Pane',
  requestId: 'clawd-factory',
  props: { title: 'Clawd Factory', isFocused: false, bodyColumns: 40 },
  viewport: { columns: 120, rows: 30 },
} as const

// デスクトップ・モバイルのSVGの中身を文字列で取り出す
async function svgSource(ui: { drawn: () => Promise<unknown> }): Promise<string> {
  const tree = JSON.stringify(await ui.drawn())
  const m = /"source":"((?:[^"\\]|\\.)*)"/.exec(tree)
  return m ? (JSON.parse(`"${m[1]}"`) as string) : ''
}

test('空の状態でも全サーフェスで描画でき、フィールドに持ち場と寝ているClawdが出る', async $ => {
  const term = await $.ui.mount({ plugin: 'clawd-factory', surface: 'terminal', ...PANE })
  await term.advance(600)
  expect(await term.find({ type: 'Text', text: /待機中/ })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /Library/, in: 'field' })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /z|Z/, in: 'field' })).toBeDefined()
  await term.unmount()

  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'clawd-factory', surface, ...PANE })
    expect(await ui.find({ type: 'Text', text: /待機中/ })).toBeDefined()
    expect(await ui.find({ type: 'Svg' })).toBeDefined()
    const svg = await svgSource(ui)
    expect(svg).toContain('Library')
    expect(svg).toContain('#clawd-nap')
    // 無害化処理は document のプロパティ名(body など)と同じ id を消すので、id は必ず clawd- で始める
    expect(svg.match(/\sid="(?!clawd-)/g)).toBeNull()
    await ui.unmount()
  }

  const vs = await $.ui.mount({ plugin: 'clawd-factory', surface: 'vscode', ...PANE })
  expect(await vs.find({ type: 'Text', text: /待機中/ })).toBeDefined()
  await vs.unmount()
})

test('ターン中の呼び出しがClawdとして動き、失敗は✗で出る', async ($, on) => {
  mock.clock(on, { now: 1_000 })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('tool.call', (_, e) => (e.tool === 'Bash' ? { isError: true, result: 'exit 1' } : { result: 'ok' }))

  await $.turn.start({ text: 'テストを直して', turnId: 't1' })
  await $.tool.call({ tool: 'Read', tool_use_id: 'a', file_path: '/repo/src/app.ts' } as never)
  await $.tool.call({ tool: 'Bash', tool_use_id: 'b', command: 'npm test' } as never)

  const term = await $.ui.mount({ plugin: 'clawd-factory', surface: 'terminal', ...PANE })
  await term.advance(450)
  expect(await term.find({ type: 'Text', text: /考え中/ })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /ターン1 · 呼び出し2回 · 失敗1/ })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /✗/, in: 'field' })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /▐/, in: 'field' })).toBeDefined()
  // ✓/✗は数秒で消え、Clawdはうろつき続ける
  await term.advance(5_000)
  expect(await term.find({ type: 'Text', text: /✗/, in: 'field' })).toBeUndefined()
  expect(await term.find({ type: 'Text', text: /▐/, in: 'field' })).toBeDefined()
  await term.unmount()

  const desk = await $.ui.mount({ plugin: 'clawd-factory', surface: 'desktop', ...PANE })
  expect(await desk.find({ type: 'Text', text: /ターン1 · 呼び出し2回 · 失敗1/ })).toBeDefined()
  const svg = await svgSource(desk)
  expect(svg).toContain('✗')
  expect(svg).toContain('animateTransform')
  expect(svg.match(/href="#clawd-body"/g)).toHaveLength(2)
  await desk.unmount()
})

test('Haikuのセリフが吹き出しに出て、問い合わせは間隔をあける', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 })
  const asked: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('tool.call', () => ({ result: 'ok' }))
  on('model.complete', (_, e) => {
    asked.push(e.prompt)
    return { value: { isAnswered: true, text: '「app.ts読むぞ」\n余計な行', usage: {} } } as never
  })

  await $.session.start({ cwd: '/repo', surface: 'desktop' } as never)
  await $.turn.start({ text: '直して', turnId: 't1' })
  await $.tool.call({ tool: 'Read', tool_use_id: 'a', file_path: '/repo/src/app.ts' } as never)
  await $.tool.call({ tool: 'Read', tool_use_id: 'b', file_path: '/repo/src/b.ts' } as never)
  await clock.advance(2_000)
  await clock.advance(2_000)
  expect(asked).toHaveLength(1)

  const term = await $.ui.mount({ plugin: 'clawd-factory', surface: 'terminal', ...PANE })
  await term.advance(300)
  expect(await term.find({ type: 'Text', text: /「app\.ts読むぞ」/, in: 'field' })).toBeDefined()
  await term.unmount()

  const desk = await $.ui.mount({ plugin: 'clawd-factory', surface: 'desktop', ...PANE })
  expect(await svgSource(desk)).toContain('app.ts読むぞ</text>')
  await desk.unmount()
})

test('測られた枠の大きさが変わっても、ターミナルのフィールドは止まらずに描き続ける', async $ => {
  const ui = await $.ui.mount({ plugin: 'clawd-factory', surface: 'terminal', ...PANE })
  for (const columns of [0, 7, 80, 39, 120]) {
    await ui.resize({ columns, rows: 30, in: 'field' })
    await ui.advance(450)
  }
  // フィールドが止められていれば drawn は理由付きで reject する
  await ui.drawn({ in: 'field' })
  expect(await ui.find({ type: 'Text', text: /Library/, in: 'field' })).toBeDefined()
  await ui.unmount()
})

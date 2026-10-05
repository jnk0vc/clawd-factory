# Clawd Factory

Claude Codeの作業状況を、働くClawdたちで見せるmodです。ツールを1回呼ぶたびにClawdが1匹増え、作業の種類ごとの持ち場へ歩いていって働きます。

*A Claude Code mod that turns each tool call into a little Clawd walking to its station and working. Desktop shows pixel-art SVG; the terminal shows a text version.*

## インストール

Claude Codeのプロンプトで次の2つを実行します。

```
/plugin marketplace add jnk0vc/clawd-factory
/plugin install clawd-factory@clawd-factory
```

シェルから入れる場合は次のとおりです。

```bash
claude plugin marketplace add jnk0vc/clawd-factory
claude plugin install clawd-factory@clawd-factory
```

新しいセッションを始めると、Clawd Factoryのペインが開きます。閉じたあとは`/clawd-factory`で開き直せます。

## ペインに出るもの

- **1行目**：いま実行中のツールと対象(ファイル名やコマンド)。ツールを使っていないターン中は「考え中」、ターン外は「待機中」と前回のターンの所要時間
- **フィールド**：直近14回のツール呼び出しが、1回につき1匹のClawdとして動く
- **最終行**：ターン数・ツール呼び出し回数・失敗数

Clawdの色と持ち場は、ツールの種類で決まります。

| 色 | 作業 | 持ち場 | 主なツール |
| --- | --- | --- | --- |
| 青 | 調べもの | Library | Read, Grep, Glob, WebFetch, WebSearch |
| オレンジ | 編集 | Workshop | Edit, Write, NotebookEdit |
| 赤 | コマンド実行 | Terminal | Bash, Monitor |
| 紫 | サブエージェントへの依頼 | なし(広場を歩き回る) | Agent, SendMessage |
| Clawdの色 | その他 | なし(広場を歩き回る) | Skill、MCPツールなど |

- 作業中のClawdは持ち場で揺れながら、頭の上に作業の印(`?`・`✦`・`>_`)を出す
- 終わったClawdは`✓`を出し、失敗したClawdは灰色になって`✗`を出す。そのあとは広場を歩き回る
- サブエージェントが呼んだツールのClawdは、同じ色の半透明で出る
- ターンが終わると、全員その場で目を閉じて眠る

画面ごとの描き方は次のとおりです。

- **デスクトップ・モバイル**：SVGのピクセルアート。動きはSVGのアニメーション(SMIL)で、描き直すのは呼び出しの開始・終了とセリフが届いたときだけ
- **ターミナル**：ブロック文字のClawd
- **VS Code**：1行目と最終行の文字表示だけ

## Haikuのセリフと費用

作業中のClawdの吹き出しには、Claude Haikuが作った12文字以内の独り言が出ます。Haikuの利用は、使う人自身のClaude Codeのセッションの利用分として扱われます。

呼び出し回数は次の条件で絞っています。

- ターン中だけ、最大6秒に1回
- 対象はメインエージェントの直近10秒以内のツール呼び出しで、1回の呼び出しにつき1度だけ
- 出力は最大40トークン、effortは`low`、8秒で打ち切り

Haikuには、作業の種類・ツール名・対象(ファイルパスの末尾2階層、またはコマンドや検索語の1行目)を送ります。ファイルの中身やツールの実行結果は送りません。

アニメーションの描画はモデルを使わないので、トークンはかかりません。

## 動作環境

- function hooks(mod)に対応したClaude Code。Claude Code 2.1.286で動作を確認しています
- function hooksのAPIはEARLY ACCESSで、リリースによって予告なく変わることがあります。Claude Codeの更新後にペインが出なくなった場合は、Issueで知らせてください

## 開発

プラグイン本体は`plugins/clawd-factory/`にあります。

| ファイル | 役割 |
| --- | --- |
| `hooks/register.tsx` | ツール呼び出しとターンの記録、Haikuへの問い合わせ、ペインの描画 |
| `hooks/svg.ts` | デスクトップ・モバイル用のSVGの組み立て |
| `hooks/field.tsx` | ターミナル用の文字フィールド(`Client`モジュール) |
| `types/index.d.ts` | `$.state`に置く値の型 |
| `tests/pane.test.tsx` | 描画とHaiku呼び出しのテスト |

手元で読み込んで試すときは、プラグインのフォルダを指定してClaude Codeを起動します。

```bash
claude --plugin-dir plugins/clawd-factory
```

検証とテストは次のコマンドで実行します。

```bash
claude plugin validate --strict plugins/clawd-factory
```

```bash
claude plugin test plugins/clawd-factory
```

## ライセンス

[MIT](LICENSE)

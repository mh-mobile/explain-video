# explain-video

[English](README.md) | 日本語

理解したいこと（PR、issue、ツールなど）を [Remotion](https://www.remotion.dev) の解説動画にし、スライドのように一歩ずつ送りながら読む、Claude Code のスキルです。好きな所で止めて、画面に映っていることを質問できます。質問には、そのコマと、その場面を描いた TSX が添えられます。

エージェントに `/explain-video <理解したいこと>` と頼むと、次の順に進みます。

1. 何を判断するために見るのかを尋ねる。
2. 題材を調べる。動かして確かめられることは動かし、確かめた内容を記録に残す。
3. Remotion で場面を書く。
4. 場面ごとの静止画を見て直す。
5. 描画して、会話の横に開く。

読み終えたら、エージェントが問答を読んで、分かったことを元の作業に返します。

スキルとビューアーは日本語です。HTML の解説ページを作る [explain-html](https://github.com/mh-mobile/explain-html) もあります。

![ブラウザ版のビューアーで、解説動画の 32 歩のうち 12 歩目に止めたところ](docs/screenshot.png)

## できること

- **一歩ずつ送る。** `→` かクリックで次の一歩（字幕 1 行）、`←` で前、`r` でもう一度、`a` で自動再生、`<` `>` で速さ（0.5〜2 倍）。`→` では読むための静止の残りを飛ばし、次の行がすぐ動き出す（`a` では静止も流す）。
- **その場で質問する。** `?` を押すと、今の一歩について質問できます。答えるのは `claude -p` です。止まっている画面、場面の TSX、題材の記録（`reader.md`、`checks.json`）を読んで答えます。問答は動画の横に残り、開き直しても出ます。ブラウザ版では「消す」で 1 つずつ消せます。ターミナル版では答えている間に esc で止められ、5 分たっても終わらない答えは止まります（止まった答えは残りません）。
- **ずんだもんの声を付ける（任意）。** 頼むと、エージェントが [VOICEVOX](https://voicevox.hiroshiba.jp) のエンジンで字幕を 1 行ずつずんだもんに読ませます（`voice.mjs`）。一歩ごとに 1 行の声が流れます。ブラウザ版は最初のキーかクリックで音が出て（それより前には出せません）、1 歩目に声があれば、そのあとの最初の `→` で声付きで流し直します（`m` か 🔇 で消音）。ターミナル版は音が出ません。動画には、[規約](https://zunko.jp/con_ongen_kiyaku.html)が求めるクレジット「VOICEVOX:ずんだもん」が出ます。規約は、政治や宗教、人や団体を非難・批判・応援する目的にも使えないとしているので、そういう題材には声を付けません。
- **ArtiTail に送る（任意）。** [ArtiTail](https://github.com/mh-mobile/artitail) は、自分の Tailscale のネットワークに立てる成果物のビューアーです。URL を設定してあれば、ターミナル版の `P` を 2 回か、ブラウザ版の「ArtiTail へ」で、動画、TSX、記録、問答を送ります。2 回目からは同じ成果物の新しい版になります。
- **終えて、元の作業に返す。** ブラウザ版の「終える」で、元の作業に伝えることを書くと、ビューアーが止まり、エージェントがそこから続けます。ターミナル版は `q` で終わり、エージェントに一言伝えます。
- **ターミナルでもブラウザーでも読める。** ターミナル版は kitty の画像（Ghostty・Rex・WezTerm・kitty）か timg で描きます。ブラウザ版は 127.0.0.1 の小さなサーバーで、[T3 Code](https://github.com/pingdotgg/t3code) ではエージェントがプレビュー欄に開きます。URL には起動ごとに変わる鍵（`?k=…`）が付き、その URL で開いたブラウザーだけがページと動画を見られます。

作ったものは、手元の `~/.explain-video/<日付>-<題材>/` に残ります。中身は Remotion のソース、mp4、描画したときのソースの写し、問答です。要らなくなったら、フォルダーごと消してください。Remotion は `~/.explain-video/` に一度だけ、`base/package-lock.json` の版で `npm ci` で入れます（約 750 MB。ほとんどは描画に使うヘッドレスのブラウザーです）。

人から受け取った動画は、横のファイル（`.steps.json`、`.src`、`.qa.jsonl`、`.artitail.json`、`.return.md`）にシンボリックリンクがあるか、ファイルのはずのものがふつうのファイルでないと開きません。ビューアーは動画の横を読み書きするためです。

### 外に出るもの

- `?` は `claude -p` を動かします。質問、止まっている画面、題材のフォルダーで読んだもの（場面の TSX、声付きなら字幕と読み、`reader.md`、`checks.json`、`repos/` に clone したコード）が、ふつうの Claude Code と同じく Anthropic に送られます。答える側は読むことしかできません（`--restricted`、Read・Grep・Glob、題材のフォルダーだけ）。
- `P` は、mp4、TSX（声付きなら、字幕と読みの `lines.json` と `voice.json` も）、`reader.md`、`checks.json`、問答を、設定した ArtiTail の URL に送ります。URL がなければ何も送りません。これらのファイルに秘密を書かないでください。答えが `repos/` のコードを引いていることもあるので、送る前に問答を見てください。

## 要るもの

- macOS。Linux は試していません（字幕に CJK の字体が要り、`open` の代わりに `xdg-open` を使います）。
- [Claude Code](https://claude.com/claude-code)（2.1 で試しました）と、Remotion の公式スキル（`npx skills@1.10.1 add remotion-dev/skills -g -a claude-code`）
- Node.js 18.17 以上（22 で試しました）、ffmpeg 5 以上（`brew install node ffmpeg`）
- kitty の画像に対応していない端末では [timg](https://github.com/hzeller/timg)
- 会話の横に開くには tmux、Rex、Ghostty のどれか（Ghostty は初回に、macOS が操作の許可を求めます）。ほかの端末では、エージェントが打つ 1 行を示します。
- 声を付けるには（任意）、VOICEVOX のアプリを開いておくか、そのエンジン。エンジンは Apple Silicon の Mac なら、エージェントが `~/.explain-video/voicevox/` に入れます（2 GB のダウンロード。展開の間は約 4 GB の空き。unzip と shasum）。
- ArtiTail に送るには、その URL（`ARTITAIL_URL` か `~/.diagwalk/artitail-url`。diagwalk と同じ。空の `ARTITAIL_URL` は URL なし）と curl

質問には Claude の利用枠を使います。

## 入れ方

```sh
git clone https://github.com/mh-mobile/explain-video.git ~/explain-video
mkdir -p ~/.claude/skills && ln -s ~/explain-video ~/.claude/skills/explain-video
```

新しい Claude Code のセッションで、`/explain-video` に続けて題材を打ちます。初回は `~/.explain-video/` に Remotion を一度だけ入れます。

消すときは、リンク、`~/explain-video`、`~/.explain-video/`（作った動画も入っています）、`~/.cache/steps/` を消します。声のエンジンを使い、VOICEVOX のアプリは使っていないなら、`~/Library/Application Support/voicevox-engine/` も消します（アプリも同じ所に辞書を置きます）。

Codex でも使えるはずです（codex-cli 0.167 で、スキルを見つけて読めることは確かめました。最後まで通しては試していません）。`~/.agents/skills` にリンクし（Remotion のスキルも `-a codex` で入れる）、`$explain-video` で呼びます。作業の場所の外への書き込みやネットへの接続では、Codex が許可を求めます。

## ファイル

- `SKILL.md`：エージェントが従う手順
- `render.mjs`：動画を描画し、mp4 の横に場面の区切りと `src/` の写しを書き出す
- `steps.mjs`：ターミナル版（`--term`）、ブラウザ版（`--serve`）、ArtiTail への送信（`--send`）。`node steps.mjs --self-test` で自己テストを流せます。
- `voice.mjs`、`voice/voice.tsx`：声を付ける（任意。字幕を VOICEVOX で WAV にし、その部品で流す）。`node voice.mjs --self-test` で自己テストを流せます。
- `artitail.mjs`：ArtiTail に送る（explain-html と同じファイル）
- `viewer.html`：ブラウザ版のビューアー
- `beside`：会話の横にビューアーを開く
- `base/`：Remotion の土台（package-lock.json つき）
- `template/`：題材ごとのフォルダーの雛形

## 謝辞

- 動画は [Remotion](https://www.remotion.dev) で描画します。Remotion には独自のライセンスがあり、個人や小さな会社は無料で使えます。それ以外の会社は、会社向けのライセンスが要ります。
- 場所に結び付けて質問し、本筋に戻るという考え方は、[understand-mode](https://github.com/fkubota/understand-mode) と [diagwalk](https://github.com/mh-mobile/diagwalk) から借りました。コードは写していません。

## ライセンス

MIT または Apache-2.0 のどちらかを選べます。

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

![ブラウザ版のビューアーで、解説動画の 32 歩のうち 12 歩目に止めたところ](docs/screenshot.png)

## できること

- **一歩ずつ送る。** `→` かクリックで次の一歩（字幕 1 行）、`←` で前、`r` でもう一度、`a` で自動再生、`<` `>` で速さ（0.5〜2 倍）、`q` で終わる。
- **その場で質問する。** ターミナル版で `?` を押すと、今の一歩について質問できます。答えるのは `claude -p` です。止まっている画面、場面の TSX、題材の記録（`reader.md`、`checks.json`）を読んで答えます。問答は動画の横に残ります。
- **ArtiTail に送る。** `P` を押すと、動画、TSX、記録、問答を [ArtiTail](https://github.com/mh-mobile/artitail) に送ります。2 回目からは同じ成果物の新しい版になります。
- **ターミナルでもブラウザーでも読める。** ターミナル版は kitty の画像（Ghostty・Rex・WezTerm・kitty）か timg で描きます。T3 Code では、エージェントがブラウザ版をプレビュー欄に開きます。

作ったものは、手元の `~/.explain-video/<日付>-<題材>/` に残ります。中身は Remotion のソース、mp4、描画したときのソースの写し、問答です。要らなくなったら、フォルダーごと消してください。

### 外に出るもの

- `?` は `claude -p` を動かします。質問、止まっている画面、題材のフォルダーで読んだもの（場面の TSX、`reader.md`、`checks.json`、`repos/` に clone したコード）が、ふつうの Claude Code と同じく Anthropic に送られます。答える側は読むことしかできません（`--restricted`、Read・Grep・Glob、題材のフォルダーだけ）。
- `P` は、mp4、TSX、`reader.md`、`checks.json`、問答を、設定した ArtiTail の URL に送ります。URL がなければ何も送りません。これらのファイルに秘密を書かないでください。

## 要るもの

- macOS（Linux でも動くかもしれませんが、試していません）
- [Claude Code](https://claude.com/claude-code) と、Remotion の公式スキル（`npx skills add remotion-dev/skills -g -a claude-code`）
- Node.js 18.17 以上、ffmpeg
- kitty の画像に対応していない端末では [timg](https://github.com/hzeller/timg)
- 会話の横に開くには tmux、Rex、Ghostty のどれか。ほかの端末では、エージェントが打つ 1 行を示します。
- `P` で送るには、ArtiTail の URL（`ARTITAIL_URL` か `~/.diagwalk/artitail-url`）と curl

質問には Claude の利用枠を使います。

## 入れ方

```sh
git clone https://github.com/mh-mobile/explain-video.git ~/explain-video
mkdir -p ~/.claude/skills && ln -s ~/explain-video ~/.claude/skills/explain-video
```

新しい Claude Code のセッションで、`/explain-video` に続けて題材を打ちます。初回は `~/.explain-video/` に Remotion を一度だけ入れます。

Codex でも使えるはずです（試していません）。`~/.agents/skills` にリンクし（Remotion のスキルも `-a codex` で入れる）、`$explain-video` で呼びます。作業の場所の外への書き込みやネットへの接続では、Codex が許可を求めます。

## ファイル

- `SKILL.md`：エージェントが従う手順
- `render.mjs`：動画を描画し、mp4 の横に場面の区切りと `src/` の写しを書き出す
- `steps.mjs`：ターミナル版（`--term`）、ブラウザ版、ArtiTail への送信（`--send`）。`node steps.mjs --self-test` で自己テストを流せます。
- `viewer.html`：ブラウザ版のビューアー
- `beside`：会話の横にビューアーを開く
- `base/`：Remotion の土台
- `template/`：題材ごとのフォルダーの雛形

## 謝辞

- 動画は [Remotion](https://www.remotion.dev) で描画します。Remotion には独自のライセンスがあり、個人や小さな会社は無料で使えます。それ以外の会社は、会社向けのライセンスが要ります。
- 場所に結び付けて質問し、本筋に戻るという考え方は、[understand-mode](https://github.com/fkubota/understand-mode) と [diagwalk](https://github.com/mh-mobile/diagwalk) から借りました。コードは写していません。

## ライセンス

MIT または Apache-2.0 のどちらかを選べます。

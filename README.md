# explain-video

English | [日本語](README.ja.md)

A Claude Code skill that turns something you want to understand (a PR, an issue, a tool) into a
[Remotion](https://www.remotion.dev) explainer video, and lets you read it one step at a time, like
slides. Stop anywhere and ask about what is on screen: the question goes with that frame and the TSX
that drew the scene.

Ask the agent `/explain-video <what you want to understand>`. It asks what you want to decide,
researches the topic (running what it can and recording the checks), writes the scenes in Remotion,
reviews stills of every scene, renders, and opens the video beside your conversation. When you are
done, it reads your questions and answers and tells the original work what you learned.

![The browser viewer stopped at step 12 of 32 of an explainer video](docs/screenshot.png)

> The skill and the viewer are written in Japanese. Its sibling [explain-html](https://github.com/mh-mobile/explain-html)
> makes an interactive HTML page instead.

## What you can do

- **Step through the video.** `→` or a click goes to the next step (one caption line), `←` back,
  `r` replays the step, `a` plays on its own, `<` `>` change the speed (0.5–2×). `→` skips the rest
  of the reading pause, so the next line starts moving at once; `a` keeps the pauses.
- **Ask where you are.** `?` asks about the current step. `claude -p` answers, reading the frame, the
  scene's TSX and the topic's records (`reader.md`, `checks.json`). Questions and answers are saved
  next to the video and come back when you open it again; `消す` in the browser deletes one (press it twice). `esc` stops
  an answer in the terminal, and an answer still running after 5 minutes is stopped (neither is saved).
- **Voice it with ずんだもん (optional).** Asked for it, the agent has the
  [VOICEVOX](https://voicevox.hiroshiba.jp) engine read the captions line by line as a dialogue between ずんだもん and 四国めたん (`voice.mjs`; or ずんだもん alone).
  Each step then plays one spoken line. The browser viewer turns the sound on at the first key or click
  (it can't before), and if the first step has a voice, the first `→` after that plays it again, heard (`m` or 🔇 mutes);
  the terminal viewer plays it with `ffplay`, which comes with ffmpeg (`m` mutes). The video shows the
  credit (`VOICEVOX:四国めたん、VOICEVOX:ずんだもん`) that the [terms](https://zunko.jp/con_ongen_kiyaku.html) ask for; they also rule
  out politics, religion, and attacking or backing a person or group, so the agent leaves such topics silent.
- **Send to ArtiTail (optional).** [ArtiTail](https://github.com/mh-mobile/artitail) is a viewer for
  artifacts that you host yourself on your Tailscale network. With its URL set, `P` twice (terminal) or
  `ArtiTail へ` (browser, pressed twice) sends the video, its TSX, the records and your Q&A. Sending again adds a version.
- **Finish and hand back.** In the browser, `終える` lets you write what to tell the original work and
  stops the viewer; the agent picks it up from there. In the terminal, `q` quits and you tell the agent.
- **Read it in the terminal or the browser.** The terminal viewer draws with kitty graphics
  (Ghostty, Rex, WezTerm, kitty) or timg. The browser version is a small server on 127.0.0.1; in
  [T3 Code](https://github.com/pingdotgg/t3code), the agent opens it in the preview pane. Its URL carries
  a key (`?k=…`), new each time it starts: only the browser that opened that URL sees the page and the video.

What it makes stays in `~/.explain-video/<date>-<topic>/`: the Remotion source, the mp4, a copy of
the source it was rendered from, and the Q&A. Delete a folder when you no longer need it. Remotion
itself is installed once in `~/.explain-video/` with `npm ci`, at the versions in `base/package-lock.json`
(about 750 MB, most of it the headless browser it renders with).

A video someone sent you opens only if nothing next to it (`.steps.json`, `.src`, `.qa.jsonl`,
`.artitail.json`, `.return.md`) is a symlink, and the files among them are plain files: the viewers read and write
next to the video.

### What leaves your machine

- `?` runs `claude -p`, which sends your question, the frame, and what it reads in the topic folder
  (the scene's TSX or, voiced, its captions and readings, `reader.md`, `checks.json`, cloned code in `repos/`) to Anthropic, as any Claude Code
  session does. It can only read (`--restricted`, Read/Grep/Glob, the topic folder).
- `P` uploads the mp4, its TSX (and for a voiced video `lines.json` and `voice.json`, the captions and their
  readings), `reader.md`, `checks.json` and the Q&A to the ArtiTail URL you set. Nothing
  is sent without it. Don't put secrets in those files, and look at the Q&A first: an answer may quote
  code from `repos/`.

## Requirements

- macOS. Linux is untested: you would need a CJK font for the captions and `xdg-open` instead of `open`.
- [Claude Code](https://claude.com/claude-code) (tested with 2.1), and the official Remotion skills:
  `npx skills@1.10.1 add remotion-dev/skills -g -a claude-code`.
- Node.js 18.17+ (tested with 22) and ffmpeg 5+ (`brew install node ffmpeg`).
  [timg](https://github.com/hzeller/timg) for terminals without kitty graphics.
- To open beside the conversation: tmux, Rex or Ghostty (macOS asks once to let it control Ghostty).
  Elsewhere the agent gives you one line to paste.
- For the voice (optional): the VOICEVOX app open, or its engine, which the agent installs on Apple Silicon
  Macs into `~/.explain-video/voicevox/` (a 2 GB download; about 4 GB free while unpacking; unzip, shasum).
- For ArtiTail: its URL in `ARTITAIL_URL` or `~/.diagwalk/artitail-url` (shared with diagwalk; an empty `ARTITAIL_URL` means none), and curl.

Questions use your Claude usage.

## Install

```sh
git clone https://github.com/mh-mobile/explain-video.git ~/explain-video
mkdir -p ~/.claude/skills && ln -s ~/explain-video ~/.claude/skills/explain-video
```

Then type `/explain-video` with a topic in a new Claude Code session. The first run installs Remotion
once into `~/.explain-video/`.

To uninstall, remove the link, `~/explain-video`, `~/.explain-video/` (your videos too) and `~/.cache/steps/`,
and, if you used the voice engine but not the VOICEVOX app (which keeps its dictionary there too),
`~/Library/Application Support/voicevox-engine/`.

Codex should work too (it finds and reads the skill with codex-cli 0.167; a whole run is untested): link it into `~/.agents/skills` instead (and add the Remotion skills with `-a codex`), and mention it as `$explain-video`. Codex asks before writing outside the workspace or using the network.

## Adding the zundamon voice (optional)

The voice is added only when you ask for it; otherwise videos stay silent as before.
It is a dialogue: 四国めたん explains and ずんだもん asks back, each line led by the speaker's name in their color.
For one voice, ask for "ずんだもん only".

### Setup

Either of these works:

- **The VOICEVOX app** ([voicevox.hiroshiba.jp](https://voicevox.hiroshiba.jp)), left open while the voice is made.
- **The VOICEVOX engine alone** (Apple Silicon Macs). With neither, the agent asks before installing it into
  `~/.explain-video/voicevox/` (version 0.26.2, a 2 GB download, about 4 GB free while unpacking, checksum
  verified). To install it yourself:

  ```sh
  mkdir -p ~/.explain-video/voicevox && (
    cd ~/.explain-video/voicevox && V=voicevox_engine-macos-arm64-0.26.2.vvpp
    curl -fLO "https://github.com/VOICEVOX/voicevox_engine/releases/download/0.26.2/$V" \
      && echo "7202ccc495ac908b7efc9c6fe324110550c1f5e34119e1b1cf7be9393218600b  $V" | shasum -a 256 -c - \
      && rm -rf engine.part && unzip -q "$V" -d engine.part && rm -rf engine && mv engine.part engine
    rc=$?; rm -rf "$V" engine.part; exit $rc
  )
  ```

`voice.mjs` starts the engine when it makes the voice and stops it afterwards; nothing stays running. To use
an engine on another machine, point `VOICEVOX_URL` at it.

### Asking for it

Mention the voice with the topic:

```
/explain-video diagwalk PR #5, voiced by zundamon
```

To voice a video you made earlier without one, ask for that ("add the zundamon voice to the earlier … video").
It is made in a new folder, so the old video and its Q&A stay.

If the topic looks like a use the terms forbid (politics, religion, attacking or backing a person or group),
the agent says so and makes it silent.

### Watching

A voiced video opens in the browser version. Ask for the terminal one (beside the conversation) and it speaks
there too, through `ffplay` (it comes with ffmpeg); `m` turns the sound off and on.

- It opens playing step 1 muted: browsers allow no sound before a key or a click.
- The first `→` or click turns the sound on and plays step 1 again, heard.
- `m` or the 🔇 button mutes and unmutes.
- The other keys (`←`, `r`, `a`, `<` `>`, `?`) work as in a silent video.

### Fixing a reading

The captions and their readings are in the topic folder's `src/lines.json`. For Latin letters and code names,
write the reading in `yomi` (`text` is what the screen shows). `who` is the speaker (ずんだもん when left out).

```json
{ "Intro": [
  { "text": "steps.mjs は、画面が止まった所で区切るの。", "yomi": "ステップスエムジェーエスは、画面が止まった所で区切るの。", "who": "四国めたん" },
  "どうして止まった所なのだ？"
] }
```

Ask the agent to fix a reading and it remakes the voice and renders again. If you edit the file yourself, run
`node <this repository>/voice.mjs <topic folder>` before rendering (only changed lines are remade).

### Removing it

Delete `~/.explain-video/voicevox/` to remove the engine; voiced videos keep their sound, which is in the mp4.
If you don't use the VOICEVOX app, delete `~/Library/Application Support/voicevox-engine/` too.

## Files

- `SKILL.md`: the procedure the agent follows.
- `docs/developing.md`: notes for changing the tool (in Japanese): how to test it, what it guards, and why past bugs happened.
- `render.mjs`: renders a composition and writes the scene boundaries and a copy of `src/` beside the mp4.
- `steps.mjs`: the terminal viewer (`--term`), the browser version (`--serve`), and `--send` to ArtiTail.
  `node steps.mjs --self-test` runs its checks.
- `voice.mjs`, `voice/voice.tsx`: the optional voice (lines to WAV with VOICEVOX, and the parts that play
  them). `node voice.mjs --self-test` runs its checks.
- `artitail.mjs`: sends files to ArtiTail (the same file as explain-html's).
- `viewer.html`: the browser viewer. `beside`: opens the viewer next to the conversation.
- `base/`, `template/`: the Remotion base (with its lockfile) and the starting files of each topic.

## Credits

- [Remotion](https://www.remotion.dev) renders the videos. It has its own license: free for
  individuals and small companies, a company license otherwise.
- Asking questions attached to a place and returning to the main thread comes from
  [understand-mode](https://github.com/fkubota/understand-mode) and
  [diagwalk](https://github.com/mh-mobile/diagwalk). No code is copied.

## License

MIT OR Apache-2.0, at your option.

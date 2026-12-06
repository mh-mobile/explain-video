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

> The skill and the viewer are written in Japanese.

## What you can do

- **Step through the video.** `→` or a click goes to the next step (one caption line), `←` back,
  `r` replays the step, `a` plays on its own, `<` `>` change the speed (0.5–2×), `q` quits.
- **Ask where you are.** In the terminal viewer, `?` asks about the current step. `claude -p` answers,
  reading the frame, the scene's TSX and the topic's records (`reader.md`, `checks.json`).
  Questions and answers are saved next to the video.
- **Send to ArtiTail.** `P` sends the video, its TSX, the records and your Q&A to
  [ArtiTail](https://github.com/mh-mobile/artitail). Sending again adds a version.
- **Read it in the terminal or the browser.** The terminal viewer draws with kitty graphics
  (Ghostty, Rex, WezTerm, kitty) or timg. In T3 Code, the agent opens the browser version in the
  preview pane.

What it makes stays in `~/.explain-video/<date>-<topic>/`: the Remotion source, the mp4, a copy of
the source it was rendered from, and the Q&A. Delete a folder when you no longer need it.

### What leaves your machine

- `?` runs `claude -p`, which sends your question, the frame, and what it reads in the topic folder
  (the scene's TSX, `reader.md`, `checks.json`, cloned code in `repos/`) to Anthropic, as any Claude Code
  session does. It can only read (`--restricted`, Read/Grep/Glob, the topic folder).
- `P` uploads the mp4, its TSX, `reader.md`, `checks.json` and the Q&A to the ArtiTail URL you set. Nothing
  is sent without it. Don't put secrets in those files.

## Requirements

- macOS (Linux may work but is untested).
- [Claude Code](https://claude.com/claude-code), and the official Remotion skills:
  `npx skills add remotion-dev/skills -g -a claude-code`.
- Node.js 18.17+ and ffmpeg. [timg](https://github.com/hzeller/timg) for terminals without kitty graphics.
- To open beside the conversation: tmux, Rex or Ghostty. Elsewhere the agent gives you one line to paste.
- For `P`: an ArtiTail URL in `ARTITAIL_URL` or `~/.diagwalk/artitail-url`, and curl.

Questions use your Claude usage.

## Install

```sh
git clone https://github.com/mh-mobile/explain-video.git ~/explain-video
mkdir -p ~/.claude/skills && ln -s ~/explain-video ~/.claude/skills/explain-video
```

Then type `/explain-video` with a topic in a new Claude Code session. The first run installs Remotion
once into `~/.explain-video/`.

Codex should work too (untested): link it into `~/.agents/skills` instead (and add the Remotion skills with `-a codex`), and mention it as `$explain-video`. Codex asks before writing outside the workspace or using the network.

## Files

- `SKILL.md`: the procedure the agent follows.
- `render.mjs`: renders a composition and writes the scene boundaries and a copy of `src/` beside the mp4.
- `steps.mjs`: the terminal viewer (`--term`), the browser version, and `--send` to ArtiTail.
  `node steps.mjs --self-test` runs its checks.
- `viewer.html`: the browser viewer. `beside`: opens the viewer next to the conversation.
- `base/`, `template/`: the Remotion base and the starting files of each topic.

## Credits

- [Remotion](https://www.remotion.dev) renders the videos. It has its own license: free for
  individuals and small companies, a company license otherwise.
- Asking questions attached to a place and returning to the main thread comes from
  [understand-mode](https://github.com/fkubota/understand-mode) and
  [diagwalk](https://github.com/mh-mobile/diagwalk). No code is copied.

## License

MIT OR Apache-2.0, at your option.

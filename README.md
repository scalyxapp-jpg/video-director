# Video Director

A hosted Pollinations code agent that turns a prompt into a finished 16:9 MP4: it plans shots, draws each still and speaks each narration with quest-credit models, assembles the film with generated FFmpeg code, probes its duration, looks at a frame and fixes what it finds.

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

Built for [quest #22497](https://github.com/pollinations/pollinations/issues/22497). Problems hit on the hosted platform are listed in [issue #23057](https://github.com/pollinations/pollinations/issues/23057).

## Use the hosted agent

The private agent's callable model ID is `scalyxapp-jpg/video-director`. Call it like any other text model:

```bash
curl https://gen.pollinations.ai/v1/chat/completions \
  -H "Authorization: Bearer $POLLINATIONS_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"model":"scalyxapp-jpg/video-director","messages":[{"role":"user","content":"a lighthouse keeping watch through a storm"}]}'
```

The JSON reply carries the MP4 URL, the shot prompts, the generated FFmpeg arguments, both checks and any problem the agent found and fixed. The agent is private because publisher access is granted only when a quest entry is approved.

## Install the skill bundle

```bash
npx skills add scalyxapp-jpg/video-director
```

`SKILL.md` describes the director. `skills/polli/` and `skills/ffmpeg-skill/` are **unchanged** upstream skills with their MIT licences:

- polli — https://gen.pollinations.ai/.well-known/agent-skills/polli/SKILL.md
- ffmpeg-skill — https://github.com/kajisho5/ffmpeg-skill (MIT)

The hosted agent calls the hosted `pollinations`, `ffmpeg` and `visuals` MCP servers; it does not need local FFmpeg. The local skill bundle needs FFmpeg 6.1+ and `polli`.

## How the code works

`agent.ts` is a Pollinations code agent: plain ES module, no npm dependencies installed by the platform. It uses `pollinations("/v1/chat/completions", ...)` for the plan and the visual check, and `mcp(...)` for image, audio and FFmpeg tools. The first render deliberately uses `-shortest`; a `probeMedia` duration check catches the early cut and re-renders with `apad` plus `-t`. A 2-second frame is then checked by `openai/gpt-5.4-nano`.

Default models: `z-ai/glm-5.3-flash` (plan), `tongyi-mai/z-image-turbo` (images), `microsoft/mai-voice-2.1` (narration), `openai/gpt-5.4-nano` (visual check). All are listed as non-paid. Generated video clips and music are optional, paid-only extras and are not used by default.

## Two finished runs

| Prompt                                       | MP4                                                                | Checks                                                                |
| -------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `a lighthouse keeping watch through a storm` | https://media.pollinations.ai/30521161-9f73-4e98-a4e7-7d521118d8b0 | 15.0 s, `CHECK_OK`; first render 12.1 s → fixed with `apad` + `-t 15` |
| `a tiny bakery waking up before the town`    | https://media.pollinations.ai/1bba3377-8049-43b0-8caf-4f9c2121b6bf | 15.0 s, `CHECK_OK`; first render 11.3 s → fixed with `apad` + `-t 15` |

Both runs had three shots, generated stills and narration, and code-based FFmpeg edits. Together they cost about 0.038 Pollen of quest credit (67.173 → 67.136); no paid generation was used. `preview.html` shows both result frames; `screenshot.png` is its 1280x720 capture.

## Tests

```bash
node --test
```

Checks the generated FFmpeg program, prompt extraction and duration parsing.

## License

MIT. Upstream skills keep their own licences in `skills/*/LICENSE`.

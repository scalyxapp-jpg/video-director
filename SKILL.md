---
name: video-director
description: Turn a prompt into a finished MP4 by planning shots, generating quest-credit images and narration with Pollinations, and assembling them with generated FFmpeg code plus a duration and visual check. Use when asked to make a short programmatic video with Pollinations.
allowed-tools: Bash(polli *), Bash(node *)
---

# video-director

A small director that turns one prompt into a finished 16:9 MP4.

## Install

```bash
npx skills add scalyxapp-jpg/video-director
```

## Upstream skills (used unchanged)

- `skills/polli/SKILL.md` — polli CLI and Pollinations API, MIT, source: https://gen.pollinations.ai/.well-known/agent-skills/polli/SKILL.md
- `skills/ffmpeg-skill/SKILL.md` — FFmpeg editing workflow by kajisho5, MIT, source: https://github.com/kajisho5/ffmpeg-skill

Neither file is modified here. Both carry their upstream LICENSE beside them.

## Workflow

1. Plan three shots as JSON: an image prompt and one short narration per shot. Use `z-ai/glm-5.3-flash` for the plan.
2. Generate each still with `tongyi-mai/z-image-turbo` and each narration with `microsoft/mai-voice-2.1` through the Pollinations MCP tools. These models run on quest credit.
3. Write the FFmpeg program: Ken Burns zoom on each still, concat the shots, concat and pad the narration, encode H.264/AAC at 1280x720.
4. Render once, then `probeMedia` the result. If `-shortest` cut the video below `shots x 5s`, replace it with `apad` plus `-t` and render again. Record what was found and fixed.
5. Extract a frame at 2 s and ask `openai/gpt-5.4-nano` to inspect it. If it reports CHECK_FAIL, re-render with a gentler zoom.
6. Return the video URL, the shot prompts, the generated FFmpeg arguments, both checks and any problems found.

`agent.ts` is the same director packaged as a hosted Pollinations code agent. Generated video clips and music are optional paid extras; the default path needs no paid credit.

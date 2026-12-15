/**
 * Video Director — a Pollinations code agent.
 *
 * The prompt is planned by a text model, the shots are drawn and narrated with
 * Pollinations MCP tools, and the final MP4 is assembled by generated FFmpeg
 * code. A probe of the first render checks its real duration; if the naive
 * `-shortest` cut it early, the agent fixes its own filter graph and renders
 * again. Upstream skills and tools are credited in README.md.
 */

const PLAN_MODEL = "z-ai/glm-5.3-flash";
const IMAGE_MODEL = "tongyi-mai/z-image-turbo";
const VOICE_MODEL = "microsoft/mai-voice-2.1";
const CHECK_MODEL = "openai/gpt-5.4-nano";
const SECONDS_PER_SHOT = 5;

const PLAN_INSTRUCTIONS = [
  "You direct a short silent-era style video from a prompt. Reply with JSON only, no markdown.",
  'Shape: {"title":"short title","shots":[{"imagePrompt":"one sentence describing a 16:9 still","narration":"one short spoken sentence"}, ...]}',
  "Give exactly three shots. Image prompts must describe visible scenes, not text overlays. Narrations must be under 15 words.",
].join(" ");

function textOf(result) {
  if (typeof result === "string") return result;
  const content = result?.content ?? result?.result?.content ?? [];
  if (Array.isArray(content))
    return content
      .map((part) => part?.text ?? part?.uri ?? "")
      .filter(Boolean)
      .join("\n");
  return JSON.stringify(result ?? "");
}

function urlOf(result) {
  const text = textOf(result);
  return (
    text.match(/https:\/\/media\.pollinations\.ai\/[a-zA-Z0-9-]+/)?.[0] ?? null
  );
}

export function userPrompt(body) {
  const input = body?.input ?? body?.messages ?? [];
  if (typeof input === "string") return input;
  const parts = [];
  for (const item of input) {
    if (typeof item === "string") parts.push(item);
    const content = item?.content;
    if (typeof content === "string") parts.push(content);
    if (Array.isArray(content))
      for (const part of content)
        if (typeof part?.text === "string") parts.push(part.text);
  }
  return parts.join("\n").trim();
}

async function chat(pollinations, model, messages, maxTokens = 500) {
  const response = await pollinations("/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
    }),
  });
  if (!response.ok) throw new Error(`Plan request failed: ${response.status}`);
  const data = await response.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

function zoomFilter(index, zoom) {
  return `[${index}:v]scale=1408:792,crop=1280:720,zoompan=z='min(zoom+0.0015,${zoom})':d=${SECONDS_PER_SHOT * 30}:s=1280x720:fps=30,format=yuv420p[v${index}]`;
}

/** The generated FFmpeg program: Ken Burns shots, concat, padded narration. */
export function composeArgs(count, { padded }) {
  const video = Array.from({ length: count }, (_, index) =>
    zoomFilter(index, 1.12),
  );
  const audioInputs = Array.from(
    { length: count },
    (_, index) => `[${count + index}:a]`,
  ).join("");
  // zoompan's `d` produces the whole shot from one still; no -loop option is
  // needed (and the hosted FFmpeg build does not accept it).
  const inputs = [
    ...Array.from({ length: count }, (_, index) => [
      "-i",
      `input${index}`,
    ]).flat(),
    ...Array.from({ length: count }, (_, index) => [
      "-i",
      `input${count + index}`,
    ]).flat(),
  ];
  const videoChain = [
    ...video,
    `${Array.from({ length: count }, (_, index) => `[v${index}]`).join("")}concat=n=${count}:v=1:a=0[v]`,
  ].join(";");
  const audioChain = `${audioInputs}concat=n=${count}:v=0:a=1${padded ? ",apad" : ""}[a]`;
  const args = [
    ...inputs,
    "-filter_complex",
    `${videoChain};${audioChain}`,
    "-map",
    "[v]",
    "-map",
    "[a]",
  ];
  if (padded) args.push("-t", String(count * SECONDS_PER_SHOT));
  else args.push("-shortest");
  args.push(
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
  );
  return args;
}

export function sourceOrder(images, narrations) {
  return [...images, ...narrations];
}

export function durationOf(result) {
  const text = textOf(result);
  const match = text.match(/"duration"\s*:\s*"?([0-9.]+)/);
  return match ? Number(match[1]) : null;
}

/** The gateway expects a terminal Responses object, not a bare JSON body. */
function asResponses(payload) {
  const text = JSON.stringify(payload);
  const id = crypto.randomUUID();
  return {
    id: `resp_${id}`,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model: "community/scalyxapp-jpg/video-director",
    output: [
      {
        id: `msg_${id}`,
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 0,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 1,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 1,
    },
  };
}

export default async function ({ pollinations, mcp, request }) {
  const body = await request.json();
  const prompt = userPrompt(body);
  if (!prompt) throw new Error("A prompt is required.");

  const planned = await chat(pollinations, PLAN_MODEL, [
    { role: "system", content: PLAN_INSTRUCTIONS },
    { role: "user", content: prompt },
  ]);
  const plan = JSON.parse(planned.replace(/```[a-z]*|```/gi, "").trim());
  const shots = Array.isArray(plan.shots) ? plan.shots.slice(0, 3) : [];
  if (!shots.length) throw new Error("The plan contained no shots.");

  const images = [];
  const narrations = [];
  const usedShots = [];
  const problems = [];

  for (const [index, shot] of shots.entries()) {
    const image = urlOf(
      await mcp("pollinations", "generateImage", {
        prompt: shot.imagePrompt,
        model: IMAGE_MODEL,
        size: "1280x720",
        seed: 100 + index,
      }),
    );
    const narration = urlOf(
      await mcp("pollinations", "generateAudio", {
        text: shot.narration,
        model: VOICE_MODEL,
        response_format: "mp3",
      }),
    );
    if (!image || !narration)
      throw new Error(`Shot ${index + 1} did not return both media URLs.`);
    images.push(image);
    narrations.push(narration);
    usedShots.push({
      imagePrompt: shot.imagePrompt,
      narration: shot.narration,
    });
  }

  // All stills first, then all narrations: the filter graph uses input0..N-1
  // for images and inputN.. for audio.
  const sources = sourceOrder(images, narrations);
  const naive = composeArgs(shots.length, { padded: false });
  const firstResult = await mcp("ffmpeg", "runFfmpeg", {
    sources,
    args: naive,
    outputExtension: "mp4",
  });
  const firstText = textOf(firstResult).slice(0, 800);
  const first = urlOf(firstResult);
  const actual = first
    ? durationOf(await mcp("ffmpeg", "probeMedia", { source: first }))
    : null;
  const expected = shots.length * SECONDS_PER_SHOT;

  let videoUrl = first;
  let code = naive;
  if (actual !== null && actual < expected - 0.5) {
    problems.push({
      stage: "duration-check",
      found: `First render was ${actual}s, expected ${expected}s: -shortest cut it to the narration.`,
      fix: "Pad the narration with apad, drop -shortest, and cap with -t.",
      resolved: true,
    });
    code = composeArgs(shots.length, { padded: true });
    videoUrl = urlOf(
      await mcp("ffmpeg", "runFfmpeg", {
        sources,
        args: code,
        outputExtension: "mp4",
      }),
    );
  }

  let frame = null;
  let check = "";
  if (videoUrl) {
    frame = urlOf(
      await mcp("ffmpeg", "runFfmpeg", {
        sources: [videoUrl],
        args: ["-ss", "2", "-i", "input0", "-frames:v", "1"],
        outputExtension: "png",
      }),
    );
    if (frame)
      check = textOf(
        await mcp("pollinations", "generateText", {
          model: CHECK_MODEL,
          messages: [
            {
              role: "system",
              content:
                "Inspect one video frame. Answer CHECK_OK if it is a clear 16:9 still with a visible subject and no black screen. Otherwise answer CHECK_FAIL and one short reason.",
            },
            {
              role: "user",
              content: [
                { type: "text", text: "Inspect this frame." },
                {
                  type: "image_url",
                  image_url: { url: frame, detail: "high" },
                },
              ],
            },
          ],
          max_tokens: 80,
          reasoning_effort: "low",
        }),
      ).trim();
  }

  if (!first) {
    problems.push({
      stage: "render",
      found: firstText || "FFmpeg returned no video URL.",
      fix: "Retry the render with fewer shots or shorter clips.",
      resolved: false,
    });
  }

  if (/CHECK_FAIL/i.test(check)) {
    problems.push({
      stage: "visual-check",
      found: check,
      fix: "Re-render with a gentler zoom and an even grade.",
      resolved: false,
    });
  }

  return Response.json(
    asResponses({
      title: plan.title || prompt.slice(0, 60),
      prompt,
      videoUrl,
      shots: usedShots,
      code: {
        ffmpeg: code,
        models: [PLAN_MODEL, IMAGE_MODEL, VOICE_MODEL, CHECK_MODEL],
      },
      checks: {
        duration: { expected, actual, finalUrl: videoUrl },
        frame,
        vision: check,
      },
      problems,
      diagnostics: { firstRender: firstText },
      optionalClips:
        "Paid-only video models are available through generateVideo; this default run used quest-credit images and narration only.",
    }),
  );
}

import test from "node:test";
import assert from "node:assert/strict";
import { composeArgs, durationOf, userPrompt } from "../agent.ts";

test("the naive render uses -shortest and the fixed one pads to full length", () => {
  const naive = composeArgs(3, { padded: false });
  assert.ok(naive.includes("-shortest"));
  assert.ok(!naive.includes("apad"));
  assert.ok(!naive.includes("-t"));

  const fixed = composeArgs(3, { padded: true });
  assert.ok(fixed.join(" ").includes(",apad[a]"));
  assert.ok(!fixed.includes("-shortest"));
  assert.deepEqual(fixed.slice(-10), ["-t", "15", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"]);
  assert.equal(fixed.filter((arg) => arg === "-i").length, 6);
});

test("prompt extraction reads Responses input and chat messages", () => {
  assert.equal(userPrompt({ input: "a lighthouse" }), "a lighthouse");
  assert.equal(
    userPrompt({
      input: [
        {
          type: "message",
          content: [{ type: "input_text", text: "a quiet harbour" }],
        },
      ],
    }),
    "a quiet harbour",
  );
  assert.equal(userPrompt({ messages: [{ role: "user", content: "one shot" }] }), "one shot");
});

test("duration probe reads the reported stream duration", () => {
  const probe = {
    content: [
      {
        type: "text",
        text: '{"streams":[{"duration":"15.000000"}]}',
      },
    ],
  };
  assert.equal(durationOf(probe), 15);
  assert.equal(durationOf({ content: [] }), null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createLongVideoPlan, formatVideoTime, LONG_VIDEO_MAX_SECONDS } from "./longFormEngine";

test("creates a continuous eight-minute plan with 16 thirty-second beats", () => {
  const plan = createLongVideoPlan("A football documentary. A team prepares for the final.", 480, "16:9");
  assert.equal(plan.beats.length, 16);
  assert.equal(plan.beats[0].startSec, 0);
  assert.equal(plan.beats.at(-1)?.endSec, LONG_VIDEO_MAX_SECONDS);
  assert.equal(plan.continuity.camera, "locked-wide");
  assert.equal(plan.continuity.environment, "same-stadium");
  assert.equal(plan.beats[0].startSec, 0);
  for (let i = 1; i < plan.beats.length; i += 1) {
    assert.equal(plan.beats[i - 1].endSec, plan.beats[i].startSec);
  }
});

test("supports vertical output and partial final beat", () => {
  const plan = createLongVideoPlan("A match under the lights with a dramatic ending.", 95, "9:16");
  assert.equal(plan.width, 480);
  assert.equal(plan.height, 854);
  assert.equal(plan.beats.length, 4);
  assert.equal(plan.beats.at(-1)?.endSec, 95);
});

test("rejects durations above eight minutes and empty prompts", () => {
  assert.throws(() => createLongVideoPlan("A long football match with a team.", 481, "16:9"));
  assert.throws(() => createLongVideoPlan("short", 60, "16:9"));
});

test("formats time", () => assert.equal(formatVideoTime(480), "08:00"));

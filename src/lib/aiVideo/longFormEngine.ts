export const LONG_VIDEO_MAX_SECONDS = 8 * 60;
export const LONG_VIDEO_MIN_SECONDS = 30;
export const LONG_VIDEO_BEAT_SECONDS = 30;
export const LONG_VIDEO_FPS = 18;

export type VideoAspect = "9:16" | "16:9";

export interface LongVideoBeat {
  id: string;
  index: number;
  startSec: number;
  endSec: number;
  title: string;
  description: string;
  visualPhase: "establish" | "build" | "pressure" | "climax" | "resolve";
}

export interface LongVideoPlan {
  prompt: string;
  durationSec: number;
  aspectRatio: VideoAspect;
  width: number;
  height: number;
  fps: number;
  beats: LongVideoBeat[];
  continuity: {
    camera: "locked-wide";
    environment: "same-stadium";
    visualStyle: "touchline-graphic";
    transitionSeconds: number;
  };
}

const phases: LongVideoBeat["visualPhase"][] = ["establish", "build", "pressure", "climax", "resolve"];
const titles = ["THE SETTING", "THE BUILD-UP", "THE PRESSURE", "THE DECISIVE MOMENT", "THE AFTERMATH"];

function sentenceParts(prompt: string): string[] {
  return prompt.split(/[.!?;]+/).map((part) => part.trim()).filter((part) => part.length > 12);
}

export function createLongVideoPlan(
  prompt: string,
  durationSec: number,
  aspectRatio: VideoAspect
): LongVideoPlan {
  const cleanPrompt = prompt.trim();
  if (cleanPrompt.length < 20) throw new Error("Beschrijf het verhaal uitgebreider (minimaal 20 tekens).");
  if (!Number.isInteger(durationSec) || durationSec < LONG_VIDEO_MIN_SECONDS || durationSec > LONG_VIDEO_MAX_SECONDS) {
    throw new Error("Kies een videolengte tussen 00:30 en 08:00 minuten.");
  }
  const beatCount = Math.ceil(durationSec / LONG_VIDEO_BEAT_SECONDS);
  const parts = sentenceParts(cleanPrompt);
  const beats: LongVideoBeat[] = [];
  for (let index = 0; index < beatCount; index += 1) {
    const startSec = index * LONG_VIDEO_BEAT_SECONDS;
    const endSec = Math.min(durationSec, startSec + LONG_VIDEO_BEAT_SECONDS);
    const phase = phases[Math.min(phases.length - 1, Math.floor(index / Math.max(1, beatCount - 1) * (phases.length - 1)))];
    const userDetail = parts[index % Math.max(1, parts.length)] ?? cleanPrompt;
    beats.push({
      id: `beat-${index + 1}`,
      index,
      startSec,
      endSec,
      title: titles[Math.min(titles.length - 1, phases.indexOf(phase))],
      description: userDetail,
      visualPhase: phase,
    });
  }
  return {
    prompt: cleanPrompt,
    durationSec,
    aspectRatio,
    width: aspectRatio === "9:16" ? 480 : 854,
    height: aspectRatio === "9:16" ? 854 : 480,
    fps: LONG_VIDEO_FPS,
    beats,
    continuity: {
      camera: "locked-wide",
      environment: "same-stadium",
      visualStyle: "touchline-graphic",
      transitionSeconds: 1.4,
    },
  };
}

export function formatVideoTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

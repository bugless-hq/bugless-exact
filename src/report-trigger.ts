/** Selects the single automatic report signal for this app. */
export const ReportTrigger = {
  /** Opens after a shake detected from Exact motion samples. */
  Shake: "shake",
  /** Opens after a host screenshot notification. */
  Screenshot: "screenshot",
  /** Opens only through the host's programmatic report action. */
  Manual: "manual",
} as const;

/** The host-selected report trigger mode. */
export type ReportTrigger = (typeof ReportTrigger)[keyof typeof ReportTrigger];

/** The app-private file grants required by the trigger preferences. */
export const reportTriggerStorageGrants = [
  "fs.read app:/data/zerobugs-shake",
  "fs.write app:/data/zerobugs-shake",
  "fs.read app:/data/zerobugs-screenshot",
  "fs.write app:/data/zerobugs-screenshot",
].join("\n");

/** The Exact app-private file operations used by trigger preferences. */
export interface ReportTriggerFiles {
  /** Reads the app-private preference file. */
  readFile(path: string): Promise<ArrayBuffer>;
  /** Replaces the app-private preference file atomically. */
  atomicWriteFile(path: string, bytes: Uint8Array): Promise<unknown>;
}

function preferencePath(mode: string): string | undefined {
  switch (mode) {
    case ReportTrigger.Shake:
    case ReportTrigger.Screenshot:
      return `app:/data/zerobugs-${mode}`;
    default:
      return undefined;
  }
}

/** Loads a trigger's preference, defaulting to enabled on first use. */
export async function loadReportTriggerPreference(files: ReportTriggerFiles, mode: string): Promise<boolean> {
  const path = preferencePath(mode);
  if (!path) return false;
  try {
    const contents = new Uint8Array(await files.readFile(path));
    return contents[0] !== 0;
  } catch (error) {
    if ((error as { code?: string })?.code === "ENOENT") return true;
    throw error;
  }
}

/** Saves one trigger's preference without modifying the other trigger. */
export async function saveReportTriggerPreference(files: ReportTriggerFiles, mode: string, enabled: boolean): Promise<boolean> {
  const path = preferencePath(mode);
  if (!path) return false;
  await files.atomicWriteFile(path, Uint8Array.of(enabled ? 1 : 0));
  return enabled;
}

/** One timestamped Exact accelerometer reading in meters per second squared and milliseconds. */
export interface ReportMotionSample {
  /** Device X acceleration. */
  x: number;
  /** Device Y acceleration. */
  y: number;
  /** Device Z acceleration. */
  z: number;
  /** Monotonic sensor time in milliseconds. */
  timestamp: number;
}

const peakAcceleration = 18;
const shakeWindow = 650;
const minimumCooldown = 1_200;

/** Builds a shake detector that holds only one peak and one cooldown time in memory. */
export function createReportShakeDetector() {
  let lastReading = -Infinity;
  let lastShake = -Infinity;
  let previousPeak: ReportMotionSample | undefined;
  let currentActivation = -1;

  return (activation: number, samples: readonly ReportMotionSample[], interrupted: boolean, now: number): boolean => {
    if (activation < currentActivation) return false;
    if (activation !== currentActivation || interrupted) {
      currentActivation = activation;
      previousPeak = undefined;
      lastReading = -Infinity;
      return false;
    }

    for (const sample of samples) {
      const { x, y, z, timestamp } = sample;
      if (![x, y, z, timestamp].every(Number.isFinite) || timestamp <= lastReading) continue;
      lastReading = timestamp;
      if (previousPeak && timestamp - previousPeak.timestamp > shakeWindow) previousPeak = undefined;
      if (Math.hypot(x, y, z) < peakAcceleration || now - lastShake < minimumCooldown) continue;
      if (previousPeak && x * previousPeak.x + y * previousPeak.y + z * previousPeak.z < 0) {
        lastShake = now;
        previousPeak = undefined;
        return true;
      }
      previousPeak = sample;
    }
    return false;
  };
}

/** An Exact native app module implementing the documented screenshot event bridge. */
export interface ReportScreenshotBridge {
  /** Indicates that the app has a native module. */
  readonly available: boolean;
  /** Dispatches an app-module request. */
  call(request: { zeroBugsScreenshot: "status" | "start" | "read" | "stop"; activation: number }): unknown;
}

/** Reads or controls the host's event-only screenshot listener. */
export function readReportScreenshotEvent(
  bridge: ReportScreenshotBridge | null | undefined,
  request: "status" | "start" | "read" | "stop",
  activation: number,
): { available: boolean; captured: boolean } {
  if (!bridge?.available) return { available: false, captured: false };
  const result = bridge.call({ zeroBugsScreenshot: request, activation }) as
    { available?: unknown; captured?: unknown } | undefined;
  return {
    available: result?.available === true,
    captured: request === "read" && result?.captured === true,
  };
}

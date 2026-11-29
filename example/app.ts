import type { Answer, Sources } from "./app.contract.d.ts";
import {
  createReportAnswer, createReportShakeDetector, isReportEmailValid,
  loadReportTriggerPreference, readReportScreenshotEvent,
  ReportTrigger, saveReportTriggerPreference,
} from "./zerobugs/index.ts";
import { reporter, platform, screenshot, screenshotPreview, trigger } from "./reporting.ts";

export const grants = [
  "net.fetch https://zerobugs-api-production.up.railway.app",
  "device.motion purpose.motion",
  "fs.read app:/data/zerobugs-shake",
  "fs.write app:/data/zerobugs-shake",
  "fs.read app:/data/zerobugs-screenshot",
  "fs.write app:/data/zerobugs-screenshot",
].join("\n");

const detectShake = createReportShakeDetector();

const sources: Sources = {
  sendFeedback: createReportAnswer(reporter, platform, screenshot),
  validateReportEmail: ([email]) => ({ valid: isReportEmailValid(email) }),
  loadReportPreview: () => screenshotPreview,
  loadReportPlatform: () => ({ android: platform === "android" }),
  loadTriggerPreference: async (_, _store, storage, native) => {
    const available = trigger === ReportTrigger.Shake ||
      (trigger === ReportTrigger.Screenshot && (platform === "android" || readReportScreenshotEvent(native, "status", 0).available));
    const enabled = available && await loadReportTriggerPreference(storage.fs, trigger);
    return { mode: trigger, available, enabled };
  },
  saveTriggerPreference: ([mode, enabled], _store, storage) =>
    saveReportTriggerPreference(storage.fs, mode, enabled),
  detectReportShake: ([activation, samples, interrupted, now]) =>
    ({ activation, detected: detectShake(activation, samples, interrupted, now) }),
  controlScreenshot: ([start, activation], _store, _storage, native) =>
    readReportScreenshotEvent(native, start ? "start" : "stop", activation).available,
  detectReportScreenshot: ([activation], _store, _storage, native) =>
    ({ activation, detected: readReportScreenshotEvent(native, "read", activation).captured }),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

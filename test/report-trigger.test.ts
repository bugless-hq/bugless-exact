import assert from "node:assert/strict";
import test from "node:test";
import {
  createReportShakeDetector,
  loadReportTriggerPreference,
  readReportScreenshotEvent,
  ReportTrigger,
  saveReportTriggerPreference,
  type ReportTriggerFiles,
} from "../src/index.ts";

test("automatic preferences default on and are persisted independently", async () => {
  const files = new Map<string, ArrayBuffer>();
  const storage: ReportTriggerFiles = {
    async readFile(path) {
      const contents = files.get(path);
      if (!contents) throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return contents;
    },
    async atomicWriteFile(path, bytes) {
      files.set(path, Uint8Array.from(bytes).buffer);
    },
  };
  assert.equal(await loadReportTriggerPreference(storage, ReportTrigger.Manual), false);
  assert.equal(await loadReportTriggerPreference(storage, ReportTrigger.Shake), true);
  assert.equal(await saveReportTriggerPreference(storage, ReportTrigger.Shake, false), false);
  assert.equal(await loadReportTriggerPreference(storage, ReportTrigger.Screenshot), true);
  assert.equal(await saveReportTriggerPreference(storage, ReportTrigger.Screenshot, false), false);
  assert.equal(await saveReportTriggerPreference(storage, ReportTrigger.Shake, true), true);
  assert.equal(await loadReportTriggerPreference(storage, ReportTrigger.Shake), true);
  assert.equal(await loadReportTriggerPreference(storage, ReportTrigger.Screenshot), false);
  assert.equal(await saveReportTriggerPreference(storage, ReportTrigger.Manual, false), false);
  assert.equal(files.size, 2);
});

test("shake detection requires opposite peaks and honors cooldown and activation", () => {
  const detect = createReportShakeDetector();
  const sample = (x: number, timestamp: number) => ({ x, y: 0, z: 9.8, timestamp });
  assert.equal(detect(1, [sample(-24, 0)], false, 0), false);
  assert.equal(detect(1, [sample(0, 20), sample(24, 100)], false, 100), false);
  assert.equal(detect(1, [sample(-24, 200)], false, 200), true);
  assert.equal(detect(1, [sample(24, 400), sample(-24, 500)], false, 500), false);
  assert.equal(detect(2, [sample(24, 1500)], false, 1500), false);
  assert.equal(detect(1, [sample(-24, 1550)], false, 1550), false);
  assert.equal(detect(2, [sample(-24, 1600)], false, 1600), false);
  assert.equal(detect(2, [sample(24, 1650)], true, 1650), false);
  assert.equal(detect(2, [sample(24, 1800), sample(-24, 2700)], false, 2700), false);
});

test("screenshot bridge forwards lifecycle and exposes only a boolean event", () => {
  assert.deepEqual(readReportScreenshotEvent(undefined, "read", 1), { available: false, captured: false });
  const observed: unknown[] = [];
  const bridge = {
    available: true,
    call(request: unknown) {
      observed.push(request);
      return { available: true, captured: true, ignoredPayload: "fixture" };
    },
  };
  assert.deepEqual(readReportScreenshotEvent(bridge, "start", 7), { available: true, captured: false });
  assert.deepEqual(readReportScreenshotEvent(bridge, "read", 7), { available: true, captured: true });
  assert.deepEqual(readReportScreenshotEvent(bridge, "stop", 7), { available: true, captured: false });
  assert.deepEqual(observed, [
    { zeroBugsScreenshot: "start", activation: 7 },
    { zeroBugsScreenshot: "read", activation: 7 },
    { zeroBugsScreenshot: "stop", activation: 7 },
  ]);
});

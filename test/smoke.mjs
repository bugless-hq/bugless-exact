import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [host] = process.argv.slice(2);
if (!["ios", "android", "web"].includes(host) || !process.env.EXACT2) {
  throw new Error("Set EXACT2 and run bun test/smoke.mjs ios|android|web.");
}

const sdk = resolve(process.env.EXACT2);
const root = resolve(import.meta.dir, "..");
const token = crypto.randomUUID();
const platform = host === "android" ? "android" : "ios";
const sandbox = mkdtempSync(join(tmpdir(), "zerobugs-exact-"));
const app = join(sandbox, "example");
const { encodePng } = await import(join(sdk, "scripts/png.mjs"));
const width = 200;
const height = 434;
const pixels = new Uint8Array(width * height * 4);
for (let y = 0; y < height; y += 1) {
  for (let x = 0; x < width; x += 1) {
    const inHeader = y < 48;
    const inCard = x >= 14 && x < 186 && y > 76 && y < 340;
    pixels.set(inHeader ? [20, 43, 83, 255] : inCard ? [255, 255, 255, 255] : [226, 234, 246, 255],
      (y * width + x) * 4);
  }
}
const screenshot = Buffer.from(encodePng({ width, height, data: pixels }));
const expected = [
  { description: "Could you add offline mode?", category: "suggestion", email: null, status: 201 },
  { description: "Where can I change the theme?", category: "question", email: "qa@example.test", status: 403 },
  { description: "Where can I change the theme?", category: "question", email: "qa@example.test", status: 201 },
];
const received = [];
const keys = [];
let invalidRequest = false;
let removeReverse = null;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "content-type,x-zerobugs-project-key,idempotency-key",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      const path = new URL(request.url).pathname;
      if (request.method !== "POST" || path !== "/api/reports"
        || request.headers.get("x-zerobugs-project-key") !== token
        || request.headers.has("cookie") || request.headers.has("authorization")) {
        throw new Error("Unexpected ingestion request.");
      }
      const form = await request.formData();
      const next = expected[received.length];
      assert.ok(next);
      assert.deepEqual([...form.keys()].sort(), next.email
        ? ["description", "platform", "report_type", "screenshots", "user_email"]
        : ["description", "platform", "report_type", "screenshots"]);
      assert.equal(form.get("platform"), platform);
      assert.equal(form.get("report_type"), next.category);
      assert.equal(form.get("description"), next.description);
      assert.equal(form.get("user_email"), next.email);
      const image = form.get("screenshots");
      assert.ok(image instanceof File);
      assert.equal(image.type, "image/png");
      assert.equal(Buffer.from(await image.arrayBuffer()).equals(screenshot), true);
      const key = request.headers.get("Idempotency-Key");
      assert.match(key, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
      if (keys.length === 1) assert.notEqual(key, keys[0]);
      if (keys.length === 2) assert.equal(key, keys[1]);
      keys.push(key);
      received.push(next.status);
      if (next.status === 403) {
        return Response.json({ code: "project_key_invalid" }, { status: 403, headers: cors });
      }
      return Response.json({ reportId: "1" }, { status: 201, headers: cors });
    } catch (error) {
      console.error('Receipt check failed', received.length, error.stack?.match(/smoke.mjs:\d+/)?.[0]);
      invalidRequest = true;
      return new Response(null, { status: 400, headers: cors });
    }
  },
});

try {
  const revision = spawnSync("git", ["-C", sdk, "rev-parse", "HEAD"], { encoding: "utf8" });
  assert.equal(revision.stdout.trim(), "8cfaf6775c3bd7da14a96fa9a1d4942c5609cd85");

  cpSync(join(root, "src"), join(sandbox, "src"), { recursive: true });
  cpSync(join(root, "ui"), join(sandbox, "ui"), { recursive: true });
  cpSync(join(root, "screenshot"), join(sandbox, "screenshot"), { recursive: true });
  cpSync(join(root, "example", "strings"), join(app, "strings"), { recursive: true });
  for (const file of ["app.contract", "app.json", "app.ts", "exact.mjs", "package.json", "bun.lock"]) {
    cpSync(join(root, "example", file), join(app, file));
  }

  const origin = `http://127.0.0.1:${server.port}`;
  const modulePath = join(app, "app.ts");
  const original = readFileSync(modulePath, "utf8");
  const local = original.replace('"net.fetch https://zerobugs-api-production.up.railway.app"', `"net.fetch ${origin}"`);
  assert.notEqual(local, original);
  writeFileSync(modulePath, local);
  mkdirSync(join(app, "assets"));
  writeFileSync(join(app, "assets", "report-preview.png"), screenshot);
  writeFileSync(join(app, "reporting.ts"), `import { createReporter, type MobilePlatform, type ReportScreenshot } from "./bugless/reporter.ts";
import { ReportTrigger } from "./bugless/index.ts";
export const platform: MobilePlatform = ${JSON.stringify(platform)};
export const trigger: ReportTrigger = ReportTrigger.Manual;
export const reporter = createReporter(${JSON.stringify(token)}, ${JSON.stringify(origin + "/api/reports")});
export const screenshot: ReportScreenshot = {
  bytes: Uint8Array.from(atob(${JSON.stringify(screenshot.toString("base64"))}), value => value.charCodeAt(0)),
  mimeType: "image/png",
};
export const screenshotPreview = { url: "assets/report-preview.png", aspect: ${width / height} };
`);
  cpSync(join(root, "test", "smoke.test.contract"), join(app, "app.test.contract"));

  const run = (args) => Bun.spawn([process.execPath, ...args], {
    cwd: app,
    env: { ...process.env, EXACT2: sdk },
    stdout: "inherit",
    stderr: "inherit",
  }).exited;

  assert.equal(await run(["install", "--frozen-lockfile"]), 0, "Install the local Contract UI");
  assert.equal(await run(["add", `@exact/motion@file:${join(sdk, "packages", "motion")}`]), 0, "Install pinned Exact motion");
  if (host === "android") {
    assert.equal(await run(["exact.mjs", "android"]), 0, "Exact Android build and install");
    const { androidDevice, androidSdk } = await import(join(sdk, "scripts/agent-android.mjs"));
    const adb = join(androidSdk(process.env), "platform-tools", "adb");
    const serial = androidDevice(process.env);
    const port = `tcp:${server.port}`;
    const reverse = spawnSync(adb, ["-s", serial, "reverse", "--no-rebind", port, port], { stdio: "inherit" });
    assert.equal(reverse.status, 0, "Android loopback forwarding");
    removeReverse = () => spawnSync(adb, ["-s", serial, "reverse", "--remove", port], { stdio: "inherit" });
  }
  assert.equal(await run(["exact.mjs", "test", host]), 0, `Exact ${host} smoke`);
  assert.equal(invalidRequest, false, "Receiver rejected an unexpected request");
  assert.deepEqual(received, [201, 403, 201]);
  console.log(`Exact ${host}: the local receiver verified report categories, optional email and exact screenshot bytes through successful, rejected and retried submissions.`);
} finally {
  removeReverse?.();
  server.stop(true);
  rmSync(sandbox, { recursive: true, force: true });
}

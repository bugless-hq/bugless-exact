import assert from "node:assert/strict";
import { test } from "node:test";
import { createReportAnswer, createZeroBugsReporter, isReportEmailValid, type ReportErrorCode } from "../src/index.ts";

const token = crypto.randomUUID();
const feedback = { description: "Can't open the café menu", platform: "android" } as const;

test("sends anonymous multipart feedback to the fixed ingestion endpoint", async ({ mock }) => {
  const fetch = mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://zerobugs-api-production.up.railway.app/api/reports");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.ok(init.signal);
    const request = new Request(url, init);
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("X-ZeroBugs-Project-Key") === token, true);
    assert.equal(request.headers.has("Authorization"), false);
    assert.equal(request.headers.has("Cookie"), false);
    assert.deepEqual(Object.fromEntries(await request.formData()), {
      description: feedback.description,
      platform: "android",
      report_type: "bug",
    });
    return Response.json({ reportId: "42" }, { status: 201 });
  });
  const reporter = createZeroBugsReporter(` ${token} `);
  const result = await reporter.submit({ ...feedback, description: `  ${feedback.description} \n` });
  assert.deepEqual(result, { ok: true, reportId: "42" });
  assert.equal(fetch.mock.callCount(), 1);
});

test("validates configuration and text before contacting the network", async ({ mock }) => {
  const fetch = mock.method(globalThis, "fetch", () => { throw new Error("Unexpected call"); });
  const wrongConfiguration = await createZeroBugsReporter("   ").submit(feedback);
  assert.equal(!wrongConfiguration.ok && wrongConfiguration.code, "invalid_configuration");
  const unsafeConfiguration = await createZeroBugsReporter("one\ntwo").submit(feedback);
  assert.equal(!unsafeConfiguration.ok && unsafeConfiguration.code, "invalid_configuration");

  const reporter = createZeroBugsReporter(token);
  for (const description of ["  ", "x".repeat(2501)]) {
    const result = await reporter.submit({ ...feedback, description });
    assert.equal(!result.ok && result.code, "invalid_feedback");
  }
  assert.equal(isReportEmailValid(" "), true);
  assert.equal(isReportEmailValid(" qa@example.test "), true);
  assert.equal(isReportEmailValid("missing-domain"), false);
  const invalidEmail = await reporter.submit({ ...feedback, email: "missing-domain" });
  assert.equal(!invalidEmail.ok && invalidEmail.code, "invalid_feedback");
  const invalidImage = await reporter.submit({
    ...feedback,
    screenshot: { bytes: new Uint8Array([0, 1, 2]), mimeType: "image/png" },
  });
  assert.equal(!invalidImage.ok && invalidImage.code, "invalid_feedback");
  assert.equal(fetch.mock.callCount(), 0);
});

test("reuses the screenshot snapshot and sends the selected category and trimmed email", async ({ mock }) => {
  const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
  const expected = bytes.slice();
  const fetch = mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const form = await new Request(url, init).formData();
    assert.equal(form.get("description"), "Can I change the layout?");
    assert.equal(form.get("report_type"), "question");
    assert.equal(form.get("user_email"), "qa@example.test");
    const file = form.get("screenshots");
    assert.ok(file instanceof File);
    assert.equal(file.type, "image/png");
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), expected);
    return Response.json({ reportId: "42" }, { status: 201 });
  });
  const submit = createReportAnswer(createZeroBugsReporter(token), "ios", { bytes, mimeType: "image/png" });
  bytes.fill(0);
  for (const attempt of [1, 2]) {
    assert.deepEqual(await submit(["question", "Can I change the layout?", " qa@example.test "]), { ok: true, message: "" });
    assert.equal(fetch.mock.callCount(), attempt);
  }
});

test("returns actionable failures without server response text or credentials", async ({ mock }) => {
  const examples: [number, unknown, ReportErrorCode][] = [
    [401, {}, "invalid_token"],
    [403, { code: "project_key_invalid" }, "invalid_token"],
    [403, { code: "tenant_suspended" }, "tenant_suspended"],
    [429, {}, "rate_limited"],
    [429, { code: "report_quota_exceeded" }, "report_quota_exceeded"],
    [429, { code: "storage_quota_exceeded" }, "storage_quota_exceeded"],
    [400, {}, "rejected"],
    [503, {}, "rejected"],
    [201, {}, "invalid_response"],
    [201, { reportId: " " }, "invalid_response"],
  ];

  let response: Response;
  mock.method(globalThis, "fetch", async () => response);
  const reporter = createZeroBugsReporter(token);
  for (const [status, body, code] of examples) {
    const internalMessage = "internal response details";
    response = Response.json({ ...(body as object), error: internalMessage }, { status });
    const result = await reporter.submit(feedback);
    assert.equal(!result.ok && result.code, code);
    assert.equal(JSON.stringify(result).includes(internalMessage), false);
    assert.equal(JSON.stringify(result).includes(token), false);
  }
});

test("reports transport failure without automatic retries or raw errors", async ({ mock }) => {
  const fetch = mock.method(globalThis, "fetch", async () => { throw new Error(token); });
  const result = await createZeroBugsReporter(token).submit(feedback);
  assert.equal(!result.ok && result.code, "transport");
  assert.equal(JSON.stringify(result).includes(token), false);
  assert.equal(fetch.mock.callCount(), 1);
});

test("only confirms a canonical signed 64-bit positive project number", async ({ mock }) => {
  const reporter = createZeroBugsReporter(token);
  let reportId: unknown;
  mock.method(globalThis, "fetch", async () => Response.json({ reportId }, { status: 201 }));
  for (reportId of [0, "0", "01", "-1", "1.2", "42 ", "12a", "9223372036854775808"]) {
    const result = await reporter.submit(feedback);
    assert.equal(!result.ok && result.code, "invalid_response");
  }
  reportId = "9223372036854775807";
  assert.deepEqual(await reporter.submit(feedback), { ok: true, reportId });
});

test("a lost receipt preserves the request until confirmation, editing or reopening", async ({ mock }) => {
  const keys: (string | null)[] = [];
  const bodies: string[] = [];
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const request = new Request(url, init);
    keys.push(request.headers.get("Idempotency-Key"));
    bodies.push(await request.text());
    return Response.json(keys.length === 2 ? { reportId: "52" } : {}, { status: 201 });
  });
  const submit = createReportAnswer(createZeroBugsReporter(token), "ios");
  for (const [revision, description] of [[1, "Draft"], [1, "Draft"], [1, "Draft"], [1, "Edited"], [2, "Edited"]] as const) {
    const result = await submit(["question", description, "", revision]);
    assert.equal(result.ok, keys.length === 2);
  }
  assert.match(keys[0]!, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(keys[1], keys[0]);
  assert.equal(bodies[1], bodies[0]);
  assert.equal(new Set(keys).size, 4);
});

test("an expired attempt requires an explicit new submission", async ({ mock }) => {
  const send = mock.method(globalThis, "fetch", async () => Response.json({}, { status: 201 }));
  const submit = createReportAnswer(createZeroBugsReporter(token), "ios");
  await submit(["bug", "A", "", 1, 10]);
  const expired = await submit(["bug", "A", "", 1, 10 + 7 * 86400000]);
  assert.equal(expired.ok, false);
  assert.equal(send.mock.callCount(), 1);
});

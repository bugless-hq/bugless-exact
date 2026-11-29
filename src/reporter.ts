/** Native Exact hosts supported by the reporter. */
export type MobilePlatform = "ios" | "android";

/** The category recorded by ZeroBugs. */
export type ReportCategory = "bug" | "suggestion" | "question";

/** An image captured by the host before presenting the reporting flow. */
export interface ReportScreenshot {
  /** Encoded image bytes, up to 3 MiB on the pinned Exact runtime. */
  bytes: Uint8Array;
  /** Encoding used by the image bytes. */
  mimeType: "image/png" | "image/jpeg";
}

/** Feedback submitted through the project's ZeroBugs inbox. */
export interface Feedback {
  /** User-entered description, from 1 to 2,500 UTF-16 code units after trimming. */
  description: string;
  /** The mobile platform running the app. */
  platform: MobilePlatform;
  /** Report category. Existing callers default to a bug report. */
  category?: ReportCategory;
  /** Optional reply address. Whitespace-only values are omitted. */
  email?: string;
  /** Optional user-visible screenshot supplied by the host. */
  screenshot?: ReportScreenshot;
}

/** Actionable failure categories. */
export type ReportErrorCode =
  /** The app did not provide a usable project SDK token. */
  | "invalid_configuration"
  /** The report description or platform is invalid. */
  | "invalid_feedback"
  /** ZeroBugs refused the project SDK token. */
  | "invalid_token"
  /** The project belongs to a suspended organization. */
  | "tenant_suspended"
  /** ZeroBugs asked the client to slow down. */
  | "rate_limited"
  /** The organization has exhausted its report quota. */
  | "report_quota_exceeded"
  /** The organization has exhausted its report storage quota. */
  | "storage_quota_exceeded"
  /** ZeroBugs returned another unsuccessful status. */
  | "rejected"
  /** Exact could not complete the network request. */
  | "transport"
  /** ZeroBugs returned success without a usable report ID. */
  | "invalid_response";

/** A confirmed report ID or a failure safe to display in the app. */
export type ReportResult =
  | {
      /** Indicates confirmed ingestion. */
      ok: true;
      /** ID returned by ZeroBugs. */
      reportId: string;
    }
  | {
      /** Indicates a failed or unconfirmed submission. */
      ok: false;
      /** Failure category. */
      code: ReportErrorCode;
      /** User-facing guidance. */
      message: string;
    };

/** A reporter bound to one ZeroBugs project. */
export interface Reporter {
  /** Sends a single report from an Exact data answer and returns its result. */
  submit(feedback: Feedback): Promise<ReportResult>;
}

async function failure(response: Response): Promise<ReportResult> {
  const body: unknown = response.status === 403 || response.status === 429
    ? await response.json().catch(() => null)
    : null;
  const code = body && typeof body === "object" && "code" in body ? body.code : null;
  switch (response.status) {
    case 401:
    case 403:
      return code === "tenant_suspended"
        ? { ok: false, code: "tenant_suspended", message: "This ZeroBugs organization is suspended. Contact your project administrator." }
        : { ok: false, code: "invalid_token", message: "The ZeroBugs SDK token was rejected. Contact your project administrator." };
    case 429:
      if (code === "report_quota_exceeded" || code === "storage_quota_exceeded") {
        const quota = code === "report_quota_exceeded" ? "report" : "storage";
        return { ok: false, code, message: `Your organization reached its ${quota} quota. Contact your project administrator.` };
      }
      return { ok: false, code: "rate_limited", message: "Too many reports have been sent. Wait a moment and try again." };
    default:
      return {
        ok: false,
        code: "rejected",
        message: response.status >= 500
          ? "ZeroBugs is temporarily unavailable. Try again later."
          : "ZeroBugs rejected this report. Contact your project administrator.",
      };
  }
}

/** Checks the optional reply address against ZeroBugs ingestion rules. */
export function isReportEmailValid(email: string): boolean {
  const value = email.trim();
  return value === "" || (value.length <= 191 && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value));
}

function validScreenshot(image: ReportScreenshot): boolean {
  const { bytes, mimeType } = image;
  if (bytes.length < 8 || bytes.length > 3 * 1024 * 1024) return false;
  if (mimeType === "image/png") {
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, i) => bytes[i] === value);
  }
  return mimeType === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8
    && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}

// The pinned Exact runtime accepts strings and byte arrays as fetch bodies.
function multipartBody(fields: [string, string][], boundary: string, image?: ReportScreenshot) {
  const text = fields.map(([key, value]) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`).join("");
  const end = `--${boundary}--\r\n`;
  if (!image) return text + end;
  const encode = new TextEncoder();
  const extension = image.mimeType === "image/png" ? "png" : "jpg";
  const head = encode.encode(text + `--${boundary}\r\nContent-Disposition: form-data; name="screenshots"; filename="screenshot.${extension}"\r\nContent-Type: ${image.mimeType}\r\n\r\n`);
  const tail = encode.encode("\r\n" + end);
  const body = new Uint8Array(head.length + image.bytes.length + tail.length);
  body.set(head);
  body.set(image.bytes, head.length);
  body.set(tail, head.length + image.bytes.length);
  return body;
}

export function createReporter(sdkToken: string, endpoint: string): Reporter {
  const token = sdkToken.trim();

  return {
    async submit({ description, platform, category = "bug", email = "", screenshot }) {
      if (!/^[\x21-\x7e]+$/.test(token)) {
        return { ok: false, code: "invalid_configuration", message: "Set a valid ZeroBugs project SDK token before sending feedback." };
      }

      const text = description.trim();
      if (!text || text.length > 2500 || (platform !== "ios" && platform !== "android")) {
        return {
          ok: false,
          code: "invalid_feedback",
          message: platform !== "ios" && platform !== "android"
            ? "Set the ZeroBugs report platform to iOS or Android."
            : "Enter a description of 1 to 2,500 characters.",
        };
      }

      if (category !== "bug" && category !== "suggestion" && category !== "question") {
        return { ok: false, code: "invalid_feedback", message: "Choose a report category." };
      }
      if (!isReportEmailValid(email)) {
        return { ok: false, code: "invalid_feedback", message: "Enter a valid email address or leave it blank." };
      }
      if (screenshot && !validScreenshot(screenshot)) {
        return { ok: false, code: "invalid_feedback", message: "The screenshot must be a PNG or JPEG under 3 MiB." };
      }

      const fields: [string, string][] = [
        ["description", text], ["platform", platform], ["report_type", category],
      ];
      if (email.trim()) fields.push(["user_email", email.trim()]);

      let response: Response;
      try {
        let boundary: string;
        do {
          boundary = `ZeroBugs-${crypto.randomUUID()}`;
        } while (fields.some(([, value]) => value.includes(boundary)));

        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": `multipart/form-data; boundary=${boundary}`,
            "X-ZeroBugs-Project-Key": token,
          },
          redirect: "error",
          credentials: "omit",
          signal: AbortSignal.timeout(30_000),
          body: multipartBody(fields, boundary, screenshot),
        });
      } catch {
        return { ok: false, code: "transport", message: "Could not reach ZeroBugs. Check your connection and try again." };
      }

      if (!response.ok) return failure(response);

      const body: unknown = await response.json().catch(() => null);
      if (body && typeof body === "object" && "reportId" in body && typeof body.reportId === "string" && body.reportId.trim()) {
        return { ok: true, reportId: body.reportId };
      }
      return { ok: false, code: "invalid_response", message: "ZeroBugs did not confirm the report. Try again later." };
    },
  };
}

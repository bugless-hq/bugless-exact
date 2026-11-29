import type { MobilePlatform, ReportCategory, Reporter, ReportScreenshot } from "./reporter.ts";

/** Public arguments to the report mutation, in Contract source order. */
export type ReportAnswerArguments = [category: string, description: string, email: string];

/** Shape returned to the Contract report mutation. */
export interface ReportAnswer {
  /** Whether the backend confirmed the submission. */
  ok: boolean;
  /** Safe failure guidance, or an empty string on success. */
  message: string;
}

/** Adapts the reporter for a Contract mutation and snapshots the host-provided screenshot for retries. */
export function createReportAnswer(reporter: Reporter, platform: MobilePlatform, screenshot?: ReportScreenshot) {
  const snapshot = screenshot ? { ...screenshot, bytes: screenshot.bytes.slice() } : undefined;
  return async ([category, description, email]: ReportAnswerArguments): Promise<ReportAnswer> => {
    const result = await reporter.submit({ category: category as ReportCategory, description, email, platform, screenshot: snapshot });
    return result.ok ? { ok: true, message: "" } : { ok: false, message: result.message };
  };
}

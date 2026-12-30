import type { MobilePlatform, ReportCategory, Reporter, ReportScreenshot } from "./reporter.ts";

/** Contract mutation inputs. Change the revision when opening a new form and pass elapsed milliseconds from performanceNow(). */
export type ReportAnswerArguments = [category: string, description: string, email: string, revision?: number, nowMs?: number];

/** Shape returned to the Contract report mutation. */
export interface ReportAnswer {
  /** Whether the backend confirmed the submission. */
  ok: boolean;
  /** Safe failure guidance, or an empty string on success. */
  message: string;
}

/** Snapshots the screenshot for manual retries. Use a new adapter or revision for each sheet. */
export function createReportAnswer(reporter: Reporter, platform: MobilePlatform, screenshot?: ReportScreenshot) {
  const snapshot = screenshot ? { ...screenshot, bytes: screenshot.bytes.slice() } : undefined;
  let pending: { category: string; description: string; email: string; revision?: number; key: string; started?: number } | undefined;
  return async ([category, description, email, revision, nowMs]: ReportAnswerArguments): Promise<ReportAnswer> => {
    if (!pending || pending.revision !== revision || pending.category !== category
      || pending.description !== description || pending.email !== email) {
      pending = { category, description, email, revision, key: crypto.randomUUID(), started: nowMs };
    }
    const attempt = pending;
    if (nowMs !== undefined && attempt.started !== undefined && nowMs - attempt.started >= 7 * 24 * 60 * 60 * 1000) {
      return { ok: false, message: "The retry window closed. Check for the original report before sending another." };
    }
    const result = await reporter.submit({
      category: category as ReportCategory, description, email, platform, screenshot: snapshot,
    }, attempt.key);
    if (result.ok && pending === attempt) pending = undefined;
    return result.ok ? { ok: true, message: "" } : { ok: false, message: result.message };
  };
}

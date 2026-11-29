import { createReporter, type Reporter } from "./reporter.ts";

export type { Feedback, MobilePlatform, ReportCategory, ReportErrorCode, ReportResult, Reporter, ReportScreenshot } from "./reporter.ts";
export { isReportEmailValid } from "./reporter.ts";

const ingestionEndpoint = "https://zerobugs-api-production.up.railway.app/api/reports";

/** Creates a reporter from the project SDK token. Call submit inside an Exact data answer. */
export function createZeroBugsReporter(sdkToken: string): Reporter {
  return createReporter(sdkToken, ingestionEndpoint);
}

export { createReportAnswer, type ReportAnswer, type ReportAnswerArguments } from "./report-answer.ts";
export {
  ReportTrigger,
  createReportShakeDetector,
  loadReportTriggerPreference,
  readReportScreenshotEvent,
  reportTriggerStorageGrants,
  saveReportTriggerPreference,
  type ReportMotionSample,
  type ReportScreenshotBridge,
  type ReportTriggerFiles,
} from "./report-trigger.ts";

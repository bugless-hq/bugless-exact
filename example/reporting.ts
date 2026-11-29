import { createZeroBugsReporter, ReportTrigger, type MobilePlatform, type ReportScreenshot } from "./zerobugs/index.ts";

// Supply the project SDK token from your app's configuration.
const sdkToken = "";

export const platform: MobilePlatform = "ios";
export const trigger: ReportTrigger = ReportTrigger.Manual;
export const reporter = createZeroBugsReporter(sdkToken);
export const screenshot: ReportScreenshot | undefined = undefined;
export const screenshotPreview = { url: "", aspect: 1 };

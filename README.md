<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/bugless-lockup-white.svg">
    <img src=".github/assets/bugless-lockup-black.svg" alt="Bugless" width="240">
  </picture>
</p>

# Bugless for Exact

The package provides a reusable Exact Contract report sheet and a TypeScript
client for Expo's Exact framework. The sheet has a category selector, an
expanded form, an error alert with retry, and a compact success confirmation.
Its English labels and form hierarchy follow the iOS SDK 0.3.2.

The integration targets Exact revision
`8cfaf6775c3bd7da14a96fa9a1d4942c5609cd85`, with Bun 1.4.2 and Rust 1.97.0.
Use this checkout when reproducing the example. [Pinned Exact source and setup](https://github.com/expo/exact/tree/8cfaf6775c3bd7da14a96fa9a1d4942c5609cd85)

> The stricter receipt checks and retry keys described here are in the
> development branch. The installation instructions still pin v0.2.0, which
> predates these changes.

## Install v0.2.0

The tagged release supplies the UI, TypeScript adapter, Android screenshot
extension, iOS bridge, localization catalogs, and example as source.
Install from the public GitHub tag using Node.js 24, Bun 1.4.2, Rust via
`rustup`, and Chrome for the web smoke test. For native development, follow
the pinned Exact checkout's platform setup.

Run these commands from a directory where you want both checkouts.

```sh
git clone --depth 1 --branch v0.2.0 https://github.com/bugless-hq/bugless-exact.git
git init exact-runtime
git -C exact-runtime fetch --depth 1 https://github.com/expo/exact.git 8cfaf6775c3bd7da14a96fa9a1d4942c5609cd85
git -C exact-runtime checkout --detach FETCH_HEAD
export EXACT2="$(cd exact-runtime && pwd)"
(cd "$EXACT2" && bun scripts/exact.mjs setup)

cd bugless-exact
node --test test/*.test.ts
bun test/smoke.mjs web
```

Install the example's local packages and its motion dependency from the
public Exact checkout, then build the example for the web.

```sh
cd example
bun install --frozen-lockfile
bun add "@exact/motion@file:$EXACT2/packages/motion"
bun exact.mjs web-build --render none
```

The smoke test uses generated reports and a loopback receiver. The example
leaves its SDK token blank. Set the host configuration in
[`example/reporting.ts`](example/reporting.ts) when integrating with your project.

## Upgrade from v0.1.0

Fetch this release from `bugless-hq/bugless-exact`. In your host's
`package.json` and Contract imports, replace `@zerobugs/exact-ui` and
`@zerobugs/exact-screenshot` with `@bugless/exact-ui` and
`@bugless/exact-screenshot`, then run `bun install` to refresh the lockfile.
Change the `typescript.sources` key in `app.json` from `zerobugs` to
`bugless` and update its TypeScript imports to `./bugless/…`. Keep the
existing app ID and project SDK token to retain the current installation
and its saved trigger preferences.

## Add it to an Exact app

1. Add the Contract package to your host's `package.json`, then run
   `bun install`. The examples below assume the host and SDK checkouts
   are sibling directories.

   ```json
   { "dependencies": { "@bugless/exact-ui": "file:../bugless-exact/ui" } }
   ```

2. Mount the TypeScript adapter through `typescript.sources` in the host's
   `app.json`.

   ```json
   { "typescript": { "sources": { "bugless": "../bugless-exact/src" } } }
   ```

3. Import `createZeroBugsReporter` from `./bugless/index.ts` in the app's data
   module. Pass the project SDK token from the app's configuration. Add the
   following line to the data module's Exact `grants`.

   ```text
   net.fetch https://zerobugs-api-production.up.railway.app
   ```

4. Import `ZeroBugsPlatformReportSheet` from `@bugless/exact-ui` and render
   it as the direct child for the report route. Pass `android=true` on
   Android and `false` on other hosts. Wire the remaining props to the
   route, draft, and mutation. The [example's Contract wiring](example/app.contract)
   reads the platform from the same host configuration as the transport.
5. Bind `createReportAnswer(reporter, platform, screenshot?)` to the
   Contract mutation. Use `[category, description, email, reportRevision, performanceNow()]`
   and increment the revision each time a new sheet opens. Hosts using the
   original three arguments should create a fresh adapter per sheet.
   An unchanged retry in that sheet reuses its submission key for up to
   seven days with the supplied elapsed time. Hosts that omit the clock
   must limit retries to that window themselves. Check for the original report before starting a new one if
   delivery remains uncertain. A confirmed submission clears the pending key.
   The adapter snapshots the optional image bytes when created, so it sends
   the same image again if the user retries. [Example data wiring](example/app.ts)

### Report sheet props

- `android` selects the Android bottom sheets, centered form title, and
  Android category symbols. Existing `ZeroBugsReportSheet` callers can
  continue using the original props with the default presentation.
- `routeKey` identifies the report route. Keep it stable while the sheet
  transitions between `"selector"`, `"form"`, and `"success"` in `stage`.
- `hostName` supplies the name in the selector heading.
- `category` is `"bug"`, `"suggestion"`, or `"question"`. The sheet invokes
  `chooseCategory` with one of those values.
- `email` and `description` are the current draft fields. The sheet sends
  updates through `editEmail` and `editDescription`.
- `screenshotURL` is the host-resolvable preview image and
  `screenshotAspect` is its width divided by its height. Use an empty URL
  and aspect `1` when the host has no screenshot.
- `canSend` enables Send. Set it for a valid, nonempty draft and a valid
  optional email when the report mutation is idle. `sending` reflects the
  pending mutation. `submitReport` runs the mutation.
- `errorMessage` supplies the alert detail. Set it when the mutation fails
  and call `showModal("zerobugs-report-error")`. The alert's OK button closes
  the alert, preserving the form.
- `closeReport` dismisses the route from Close or Understood. Initialize
  the form state the next time the host opens the report route.

### Host capabilities

Pass one user-visible PNG or JPEG as a `ReportScreenshot` with
`bytes: Uint8Array` and `mimeType`. Its preview and upload should refer to
the same snapshot. Capture and retain it in the host before presenting the
report flow. The pinned native fetch runtime limits the complete in-memory
request to 4 MiB, so the adapter accepts images up to 3 MiB.

The pinned Exact host provides asset rendering and binary network requests.
The host supplies any screenshot attachment. The selector shows a shake or
screenshot preference when the host opts into a supported automatic mode.
On iOS, the sheet and error alert use Exact's native navigation and alert presentation.
On Android, the Contract layout presents the selector and confirmation as
bottom sheets within the report route. Exact presents the Android error as
a Material alert and draws the category symbols from its Material set.

Existing callers can continue using
`reporter.submit({ description, platform })` for an anonymous bug report.
The optional `category`, `email`, and `screenshot` fields extend that API.
`isReportEmailValid(email)` validates an optional reply address with the
ingestion rules. `ReportResult` supplies either the server report ID or a
display-safe error.

## Run and verify locally

Set `EXACT2` to the pinned checkout and prepare its toolchain. Run the SDK
checks from this directory with Node.js 24 and Bun 1.4.2.

```sh
node --test test/*.test.ts
bun test/smoke.mjs web
EXACT_SIM='<simulator UDID or name>' bun test/smoke.mjs ios
ANDROID_SERIAL='<adb serial>' bun test/smoke.mjs android
```

## Automatic report triggers

Set the host configuration in [reporting.ts](example/reporting.ts) to
`ReportTrigger.Shake`, `ReportTrigger.Screenshot`, or `ReportTrigger.Manual`.
Manual is the default. The programmatic report action is available in all
three modes. Trigger mode and preferences stay on the device.

The example uses the maintained motion package from the pinned Exact
checkout. From `example/`, run:

```sh
bun install --frozen-lockfile
bun add "@exact/motion@file:$EXACT2/packages/motion"
```

Use the [example Contract root](example/app.contract) as the integration
template. Exact owns resources and tasks at the application root. Its
foreground, preference, and navigation gates enable the selected source.
The SDK's `ZeroBugsTriggerPreference` fits in the selector's optional slot.
Copy the [locale catalogs](example/strings) into your host catalogs to
preserve translations and English fallback.

The example's data sources use the SDK preference methods with Exact's
`storage.fs`. Grant read and write to `app:/data/zerobugs-shake` and
`app:/data/zerobugs-screenshot`. Each trigger defaults enabled when its file
is absent. Settings use separate files and atomic writes. Shake uses the
host's `device.motion purpose.motion` grant and processes short
accelerometer batches in memory. Unsupported hardware leaves the
programmatic entry available.

On iOS, include [ZeroBugsScreenshot.swift](example/modules/apple/ZeroBugsScreenshot.swift)
in `modules/apple`. If the host already exports an `exactModule`, route
the `zeroBugsScreenshot` messages through that module. The listener consumes
UIKit notifications for the active app session and removes its observer
when stopped or destroyed. [UIKit screenshot notification](https://developer.apple.com/documentation/uikit/uiapplication/userdidtakescreenshotnotification)

On Android, add `"@bugless/exact-screenshot": "file:../bugless-exact/screenshot"`
to your host's dependencies. [Exact screenshot extension](screenshot/)
The host's merged manifest needs
`<uses-permission android:name="android.permission.DETECT_SCREEN_CAPTURE" />`.
The pinned Exact package-manifest permission allow-list does not include
this permission. In the stock shell, set
`ORG_GRADLE_PROJECT_permissions=android.permission.DETECT_SCREEN_CAPTURE`
for a fixture with no other generated permissions. In a host with generated
permissions, include it in the host manifest or append it to the existing
Gradle permissions list. Check the merged manifest. The callback requires
API 34 or later. On earlier versions or when the permission is absent, the
example hides the screenshot toggle. [Android screenshot detection](https://developer.android.com/about/versions/14/features/screenshot-detection)

Both screenshot integrations deliver an event without an image. An
attachment continues to require a separate host-provided snapshot.

The smoke harness uses a temporary build, a generated image, and a loopback
receiver. It checks the category, optional email and exact screenshot bytes
for HTTP 201, HTTP 403, and retry. The browser check uses Exact's web driver
and Chrome. Android forwards the loopback port over ADB for the check.

After installing the example dependencies, run `bun exact.mjs ios --run`
or `bun exact.mjs android --run` from `example/`. Set the SDK token and
mobile platform in the example configuration for use with your own project.

## License

[MIT](LICENSE)

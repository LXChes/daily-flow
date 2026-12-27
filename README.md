# Daily Flow

A native SwiftUI iOS 17+ productivity app for day-to-day tasks, upcoming events, Lock Screen
notifications and Home / Lock Screen widgets. It is built entirely in the cloud, with no Mac required.

## Build

The Xcode project is generated from `project.yml` with XcodeGen and archived unsigned by the
**Build IPA** GitHub Actions workflow (`.github/workflows/build-ipa.yml`) on every push.

## Download the IPA

- Latest build from `main`: **Releases -> latest** (`DailyFlow.ipa`).
- Any branch: open the run under **Actions -> Build IPA** and download the `DailyFlow-ipa-<run number>` artifact.

The IPA is unsigned and is intended for sideloading.

## Status

- M1 (pipeline proof): done.
- M2 (core engine): `Core/` is the `DailyFlowCore` framework (SwiftData models, day rollover and
  leftovers triage, computed notice days, settings, widget snapshot). `CoreTests/` holds its unit tests,
  which CI runs on an iOS simulator after packaging the IPA.
- M3 (main app UI): `App/` holds the SwiftUI app: the Conveyor "Play the day" belt, list view, leftovers
  triage, notice banner, four progress styles, add sheet, view switcher, settings, dark and light themes.
  CI also launches a demo build in the simulator and uploads screenshots of each screen.
- M4 (notifications and widgets): morning brief, urgent reminders with Lock Screen actions, Home and Lock Screen
  widgets with ticking, and a shared-folder plan with a basic-mode fallback (`docs/widgets-shared-folder.md`).
- M5 (watch view): a 3D skeleton watch rendered with Metal (2D fallback), and watch faces on the dial widgets
  (`docs/m5-watch-handoff.md`).
- Next: Phase 3, installing on the phone (`docs/phase3-install-prompt.md`).

## Web app (installable on iPhone)

`web/` is a separate web version with the same design and rules: https://lxches.github.io/daily-flow/. In Safari, Share, then Add to
Home Screen. Tasks stay on the device. Optional closed-app reminders use `reminder-server/`. The native app above is on hold, not replaced.

Test: `TOOLS=<folder with http_ece installed> node --test web-tests/core.test.mjs`. Build: `node scripts/build-web.mjs <out-dir>`; the result is the `gh-pages` branch.

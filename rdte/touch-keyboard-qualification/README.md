# Touch and browser qualification

These workflows exercise the actual compiled game in a source-built, non-deployed
stage. They overlay the current host source, regenerate the offline inventory and
verify the original stage before testing. They never deploy or modify user saves.

## Run

After merging, use the Actions manual dispatch for the browser matrix, Android
Chrome emulator, or iOS Safari simulator. Supply the public
source-built-preview-stage-NOT-DEPLOYED artifact ID and its SHA-256 digest from
the source-build workflow. Artifacts expire. Rebuild the stage when necessary
and select one compatible with this host and engine contract.

The desktop and emulated touch jobs use Playwright. The iOS job uses a disposable
CoreSimulator iPhone with Appium XCUITest and Safari. The Android job boots a
disposable hosted-runner AVD and connects to Chrome over CDP. Phone and tablet
profiles in Playwright are emulations. They do not establish physical-device
qualification. macOS Playwright WebKit is a separate engine test from iOS Safari.

## Evidence

Each job uploads a bounded public-safe receipt and, when available, screenshots.
The harness checks loading transitions, starts the actual game, enters a synthetic
base name through the visible touch text form, and verifies that name in a native
save. F5 is used only as a test save trigger. The harness samples engine messages
during execution and records browser errors and warnings. Review failed receipts
before claiming support for a browser.

The browser host reports observable capability IDs and leaves the physical
keyboard state unknown. The Cedar options adapter requires an independently
supplied release and admitted profiles. Observations alone cannot admit a profile.

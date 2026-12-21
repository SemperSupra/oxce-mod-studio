# Browser input accessibility

Cedar owns the browser input panel, touch controls and optional standard
gamepad navigation. The OXCE adapter supplies observations through a
small host event contract. The engine continues to validate text and own
all game state.

## Available approaches

| Location | Benefit | Cost |
| --- | --- | --- |
| Application host | Quick to ship and independent of engine source | Each app repeats integration and focus detection |
| Cedar host with adapters | Shared accessible controls and consistent lifecycle across apps | Each runtime needs a reliable adapter |
| SDL platform adapter | Works with unchanged stock OXCE sources | Key-repeat is an ambiguous hint and provides no field value or identity |
| ModLab browser widget observer | Exact widget focus and initial value | Requires a browser-only source patch and separate build qualification |
| Stock engine fork | Can expose a full native contract | Creates ongoing upstream merge and compatibility work |

Use the Cedar host contract for controls. Retain the SDL hint for stock
and prefer the precise observer in the ModLab browser build. ModLab's
existing six-file observer covers native mod loading, not text focus.
The new browser-only patch is applied to a build copy. Native ModLab
and stock source pins remain unchanged. No mod or save format changes
are required by this design. Cross-engine save compatibility still
requires actual replay evidence.

The portable part is the host contract and controls. Runtime adapters
remain platform specific. Other applications can supply an equivalent
focus event and accept keyboard input through their own supported
interfaces. The current bridge is an implementation in the Studio host,
not a new shared Cedar service or published package.

## Stock behavior and limits

The browser SDL compatibility adapter reports key-repeat changes.
Stock TextEdit enables repeat on focus and disables it on blur. Other
repeat changes, including widget destruction, can produce misleading
hints. SDL provides no widget identity or current value. The manual
Text button remains available.

On touch-preferred devices the host offers a native text field. If the
browser blocks automatic keyboard display, tap the field. OS dictation
may be available through the device keyboard. The page does not
request microphone access.

Replace and Enter explicitly replaces the focused field using ordinary
keyboard events. For stock the bridge sends End and up to 256 Backspace
events before typing printable US keyboard characters. Values longer
than the clearing bound cannot be guaranteed to be fully replaced.
Unsupported input is rejected before sending. Focus loss aborts the
remaining events and may leave a partially edited field. Check the
field before retrying. The native input starts empty for stock.

## ModLab behavior

The ModLab browser build reports TextEdit focus and its initial value
and length. The host prefills the input and clears only the measured
length, bounded at 256 characters. The observer is restricted to the
browser build copy. It does not expose a general engine scripting API.
Keyboard input must be enabled in the game settings for both variants.

## Gamepad

An explicitly enabled standard-mapped gamepad provides a movable
pointer with the left stick, pointer click with button 0, Escape and
Enter with buttons 1 and 2, the text panel with button 3, Tab/Shift+Tab
with the shoulder buttons, and arrow keys with the directional pad.
Nonstandard mappings are not enabled. Physical controller and native
mobile keyboard/dictation behavior require device qualification.

## Qualification

The browser replay exercises both compiled variants under Chromium
mobile emulation and checks the resulting saved name. It does not
establish iOS Safari, Android device, voice recognition or physical
gamepad acceptance. Navigation unit tests use synthetic gamepad states.

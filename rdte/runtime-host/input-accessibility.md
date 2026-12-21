# Browser input accessibility

The browser SDL compatibility adapter reports key-repeat changes to a
Cedar host bridge. Stock OXCE's shared TextEdit widget enables repeat on
focus and disables it on blur. The bridge uses this as a text-entry hint
without changing the stock widget. It cannot identify the widget or read
its current value. Other repeat changes, including widget destruction,
can produce misleading hints. The manual Text button remains available.

On touch-preferred devices the host offers a native text field. If the
browser blocks automatic keyboard display, tap the field. OS dictation
may be available through the device keyboard. The page does not request
microphone access.

Replace and Enter explicitly replaces the focused field using ordinary
keyboard events. The bridge sends End and up to 256 Backspace events
before typing the supplied printable US keyboard characters. The engine
still applies its field constraints. Values longer than the clearing
bound cannot be guaranteed to be fully replaced. Unsupported characters
are rejected before sending. Focus loss aborts the remaining events,
which may leave a partially edited field. Check the field before retrying.
The native input starts empty because SDL exposes no field value.

The pinned stock TextEdit has separate keyboard-on and keyboard-off
paths. Keyboard input must be enabled in the game settings. The stock
widget is also used in base, personnel and save-name screens. The ModLab
overlay does not replace TextEdit.cpp. This review covers the shared
widget and does not establish support for every mod or custom field.

## Gamepad

An explicitly enabled standard-mapped gamepad provides a movable
pointer with the left stick, pointer click with button 0, Escape and
Enter with buttons 1 and 2, the text panel with button 3, Tab/Shift+Tab
with the shoulder buttons, and arrow keys with the directional pad.
Nonstandard mappings are not enabled. Physical controller and native
mobile keyboard/dictation behavior require device qualification.

## Qualification

The browser replay includes a touch-emulated Chromium journey through
the compiled engine and checks the resulting saved name. It does not
establish iOS Safari, Android device, voice recognition or physical
gamepad acceptance. Navigation unit tests use synthetic gamepad states.

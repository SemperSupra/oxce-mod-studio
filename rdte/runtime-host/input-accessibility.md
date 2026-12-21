# Browser input accessibility

The browser-only engine adapter reports focus changes from the shared
`TextEdit` widget. Stock and ModLab use the same widget in the pinned source.
The host opens a native text field on touch-preferred devices. If the browser
does not permit automatic keyboard display, tap that field. Device dictation
is available through the operating system keyboard where supported. The page
does not request microphone access.

The field starts with the game's current value. Sending replaces it through
ordinary game key events, so the engine still enforces its own field constraints
and width. The current bridge accepts printable US keyboard characters.
Unsupported text is retained in the field with an error. On-screen letters
and a separate navigation-key overlay are available as alternatives.

## Source review

The pinned stock `src/Interface/TextEdit.cpp` uses separate keyboard-on and
keyboard-off paths. Browser builds select the keyboard-on path. The focus hook
also covers fields focused programmatically. Examples in the pinned source
include `src/Geoscape/BaseNameState.cpp`, `src/Basescape/BaseInfoState.cpp`,
`src/Basescape/SoldierInfoState.cpp`, and `src/Menu/ListSaveState.cpp`.
The ModLab overlay does not replace `TextEdit.cpp`. This is a shared-widget
review, not an exhaustive audit of every configurable shortcut or mod.

## Gamepad

An explicitly enabled standard-mapped gamepad provides a movable pointer with
the left stick, pointer click with button 0, Escape and Enter with buttons 1
and 2, the text panel with button 3, Tab/Shift+Tab with the shoulder buttons,
and arrow keys with the directional pad. In the text panel, buttons 1 and 2
close or submit. Nonstandard mappings are not enabled. Physical controller
and native mobile keyboard/dictation behavior require device qualification.

## Qualification

The browser replay includes a touch-emulated Chromium journey through the
compiled engine and checks the resulting saved name. It does not establish
iOS Safari, Android device, voice recognition or physical gamepad acceptance.
The navigation unit tests use synthetic gamepad states.

# Signal Frontier strategic profiles (prototype)

Status: isolated prototype work. The current game release does not yet have
these profiles. Public GHA source run `52563442481` on exact head
`3d3822a9deca0ee6a1b0e6501efc6e29855f8e83` passed the source-built OXCE
start, save, cold-reload and normal-exit matrix for all five non-default
profiles. The profiles are still not release-qualified: follow-on event
delivery, native desktop use and independent review remain open.

## Product decision

The owner asked for five strategic postures, with each posture changing both
the campaign start and later progression:

| Profile | Opening emphasis | Follow-on campaign path |
| --- | --- | --- |
| Aggressive / above-ground | Fast field response from an exposed surface operation | Direct response and higher-tempo contact opportunities, with greater operating cost and exposure |
| Research / subsurface | More analysis capacity and less immediate field capacity | Earlier or broader research options, with slower field response |
| Seabased | Mobile surface operations and wider maritime supply | Ocean survey and resupply opportunities, with transport and supply pressure |
| Undersea | Quiet, protected listening and sample work | Deeper signal and stealth observation opportunities, with slower recovery and resupply |
| Orbital | Wide-area sensing and remote analysis | Remote signal survey opportunities, with high upkeep and limited direct field capacity |

These are design directions, not adopted numerical balance or content canon.
Exact facilities, crew, funds, research prerequisites, mission definitions,
costs, maps, and art must be validated against OXCE 8.6.5 before the profile
variants are called playable.

## Current implementation seam

The release still has one fixed `startingBase`. Progression is authored with
events and research hooks in `Ruleset/30-strategy.rul`. The local prototype now
adds a Studio runtime selector; this is not yet a shipped game or launcher
feature.

Keep the current default `startingBase` intact. The open draft PR #76 verifies
second-base and inter-base logistics against that baseline. Profile variants
should be opt-in overlays and must not silently change existing saves or the
default campaign.

## Prototype implementation

1. Define versioned profile records with a stable ID, display name,
   concise opening summary, explicit start delta, progression hooks, and
   explicit trade-offs.
2. Package each profile as one OXCE overlay mod that requires the Signal
   Frontier master. The runtime must activate exactly one profile overlay.
3. Add a pre-campaign selector to Studio. The prototype shows a profile name
   and short summary; expanding its details reveals starting assets, later
   effects, and trade-offs before the player chooses.
4. Bind the profile ID and overlay digest to the runtime receipt, campaign
   identity, and save namespace. The prototype locks a campaign to its first
   profile once a native save exists in that profile's namespace.
5. Verify all five overlay merges and native starting saves, then exercise each
   profile's actual follow-on campaign event and cold reload before release
   qualification.

## Current vertical slice

The isolated branch now contains five opt-in overlays. They keep the existing
Aster site and facilities and change the opening crew and supplies. After relay
research, each overlay adds a one-time event with its assigned operating cost,
staffing effect, resupply grant, or follow-on survey lead. The standard profile
retains the existing `startingBase` and existing campaign rules.

The source packager and browser staging include all five declared overlays.
The runtime host activates one configured overlay and records the profile ID,
overlay file-tree digest, and profile-specific save namespace. The workshop
exposes the profile choice with collapsed details for starting assets, later
effects, and trade-offs. A campaign locks to its first profile after a native
save exists; other profile choices use separate campaign namespaces and native
game settings.

Exact-head run `52563442481` built and replayed the actual compiled OXCE engine.
For all five non-default profiles it verified the loaded overlay, declared
starting crew, engineers, shells, facilities and craft, overlay in the native
save header, profile hash and isolated save namespace in the runtime receipt,
normal engine exit, and profile lock after saving. It then cold-reloaded each
native save in a fresh host page, verified the profile-specific picker
discovered the stored campaign, resumed the exact source save into a separate
continuation campaign, checked the exact starting state and overlay, exited
normally, and confirmed the original save remained byte-for-byte unchanged.
The same run verified that the baseline and five profile summaries, starting
assets, follow-on effects and trade-offs stay aligned as the user changes
posture. Portable Chromium, Firefox and WebKit checks passed in run
`52563442444`.

This is not yet a complete-campaign or release-qualified claim. The actual
one-time follow-on events have not been delivered in a campaign; their rule
definitions and trigger shape were inspected only. Selector accessibility and
interaction in native desktop/VSIX hosts, balance, and independent review
remain open. Keep this branch as a prototype and separate from the frozen
operational content candidate.

## Acceptance checks

- The default campaign remains byte-identical and starts with its current
  assets when no profile is selected.
- **PASS, implementation commit `b87dbae`:** each selected profile loads exactly one
  overlay and starts with the declared facilities, crew, craft and survey
  supplies. The exact native save and profile receipt record the overlay and
  isolated namespace; each session exits normally and remains locked to its
  profile after saving.
- Each profile has a reachable, testable later research or mission consequence
  and an observable trade-off; no profile is only a cosmetic label.
- **PASS, exact-head source run `52563442481`:** all five profile saves were
  discovered after a fresh host-page reload, continued from the exact selected
  native save in a distinct campaign namespace, retained the expected profile
  overlay and opening state, exited normally, and left each original save
  byte-for-byte unchanged. Follow-on campaign consequence delivery remains
  NOT_RUN.
- The UI explains each profile progressively and exposes all material effects
  before selection, at desktop and phone widths, with keyboard access.
- All five variants pass source build, browser replay, native campaign replay,
  and independent review before any release integration.

## Release boundary

This branch is based on main for isolated prototyping. It must remain separate
from PR #201 and must not be merged or promoted while the controlling DLE keeps
the operational content candidate frozen. The DLE's demo-hire-cost and
test-terrain dispositions remain independent release inputs. The exact-run
status and remaining profile gates are recorded in [DLE #27 comment
8193339097](https://github.com/SemperSupra/oxce-mods-private/issues/27#issuecomment-8193339097).

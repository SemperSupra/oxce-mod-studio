# Signal Frontier strategic profiles (prototype)

Status: isolated design and implementation work. The current game does not yet
have these profiles, and this document does not claim that they are playable.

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

`signal-frontier/user/mods/signal-frontier/Ruleset/10-core.rul` has one fixed
`startingBase`. Progression is authored with events and research hooks in
`Ruleset/30-strategy.rul`. There is no profile selector in the game or Studio
launcher. `modstudio.project.json`, the source packager, browser staging, and
the runtime session currently include and activate only the base master.

Keep the current default `startingBase` intact. The open draft PR #76 verifies
second-base and inter-base logistics against that baseline. Profile variants
should be opt-in overlays and must not silently change existing saves or the
default campaign.

## Proposed implementation

1. Define five versioned profile records with a stable ID, display name,
   concise opening summary, explicit start delta, progression hooks, and
   explicit trade-offs.
2. Package each profile as one OXCE overlay mod that requires the Signal
   Frontier master. The runtime must activate exactly one profile overlay.
3. Add a pre-campaign selector to Studio. Each collapsed card shows its name
   and short role; expanding it reveals starting assets, later unlocks, and
   trade-offs before the player chooses.
4. Bind the profile ID and overlay digest to the runtime receipt, campaign
   identity, and save namespace. Lock the choice after the first native save.
5. First verify one overlay's merge semantics and exact native-save contents.
   Then implement and qualify the other four variants against the same
   acceptance checks.

## Acceptance checks

- The default campaign remains byte-identical and starts with its current
  assets when no profile is selected.
- Each selected profile loads exactly one overlay and starts with the declared
  facilities, crew, craft, inventory, and funds.
- Each profile has a reachable, testable later research or mission consequence
  and an observable trade-off; no profile is only a cosmetic label.
- Native save and cold reload retain the selected profile and its campaign
  consequences. Switching profiles cannot reuse or overwrite another profile's
  save.
- The UI explains each profile progressively and exposes all material effects
  before selection, at desktop and phone widths, with keyboard access.
- All five variants pass source build, browser replay, native campaign replay,
  and independent review before any release integration.

## Release boundary

This branch is based on main for isolated prototyping. It must remain separate
from PR #201 and must not be merged or promoted while the controlling DLE keeps
the operational content candidate frozen. The DLE's demo-hire-cost and
test-terrain dispositions remain independent release inputs.

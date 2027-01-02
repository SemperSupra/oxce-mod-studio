# Signal Frontier strategic profiles (alpha prototype)

Status: included in the next alpha candidate. The five profile overlays are
qualified for opening configuration, native save, cold reload, and normal
exit in source-built OXCE. A normal subsurface campaign reached the relay event and received
one additional scientist. The other four follow-on effects await campaign readback.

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

These are prototype design directions. They do not represent validated
balance, a complete campaign path, or final content canon.

## Current implementation

The standard campaign keeps the existing `startingBase` and existing campaign
rules. Five opt-in overlay mods require the Signal Frontier master. The runtime
activates one configured profile, records its ID and overlay digest, and uses a
profile-specific save namespace. A profile locks after a native save exists in
that namespace; other profile choices use separate namespaces.

The workshop reveals profile information progressively: a short summary is
visible in the selector, and expanded details show starting assets, later
effects, and trade-offs before selection. Profile overlays retain the Aster
site and facilities while changing opening crew and supplies. Authored relay
research hooks lead to one-time events with their assigned operating cost,
staffing effect, resupply grant, or follow-on survey lead. The subsurface staffing change was observed during play.

## Qualification evidence

Exact-head source-built browser replay verified all five profile starts in the
compiled OXCE engine: overlay selection, declared crew, engineers, shells,
facilities and craft; native save header; profile hash and isolated save
namespace; normal exit; and lock after saving. Fresh-page cold reloads found
each profile's saved campaign, resumed the exact source save into a distinct
continuation namespace, checked its profile overlay and opening state, exited
normally, and confirmed the original save remained byte-for-byte unchanged.
The baseline and all five profile summaries, starting assets, follow-on
summaries, and trade-offs also remained aligned while switching choices.

These checks qualify profile starts and persistence in the browser-hosted
engine. Desktop interaction, assistive technology, balance and whole-campaign completion still need acceptance. Public GHA exact-head
replay evidence is linked from [PR #214](https://github.com/SemperSupra/oxce-mod-studio/pull/214)
and the [product DLE #27](https://github.com/SemperSupra/oxce-mods-private/issues/27).

## Subsurface research playthrough

On the December 30 candidate at `f7982a0`, a fresh campaign began with six scientists.
From Bases → Research, the player assigned all six to Reference survey shell, then Passive
signal survey and Signal investigation. At the February 1 report, the native autosave
recorded `STR_SF_SUBSURFACE_REVIEW` in the event queue. Its dialog opened at 00:30.
One scientist arrived at the base. The February 2 quicksave contained seven scientists
and the native event history. This route used normal game controls from New Game.

The event dialog displayed its internal key as the title. All five overlays lacked the
English title for their follow-on event. The corrected snapshot supplies those titles
and tells the player what each event changes. The staged browser test reads both
the title and description from the selected project.

## Next acceptance steps

1. Play through relay research for the remaining four profiles and observe the authored event,
   its trade-off, and the intended later campaign effect.
2. Verify balance and event reachability across representative campaign states.
3. Test the progressive selector in supported desktop and VSIX hosts, including
   keyboard and assistive-technology paths.
4. Review the exact release candidate independently and keep claims limited to
   the evidence above until the follow-on and audience checks pass.

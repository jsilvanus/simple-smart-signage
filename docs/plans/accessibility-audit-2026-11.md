# Accessibility audit and plan: Sissi (November 2026)

Status: audit done; fixes in PR #21 and PR #22 (merged), then the contrast scrim, the flashing confirmation and admin messages in a follow-up PR. Open: WebVTT captions, automatic flash analysis, and the two screen-reader and keyboard passes. Target: WCAG 2.2 AA (the Finnish digital services act, 306/2019, applies WCAG-based requirements to public-sector websites and apps; EN 301 549 is the referenced standard). Scope: public web views (`/v/:id/frame`, `embed.js`), the TV player (`public/player`), the admin UI (`public/admin`), and the planned SiPSi print hook.

Verified by reading the code at commit f8f027e and by the browser tests in `test/views/a11y.test.mjs`. Not verified: a real screen reader (NVDA, VoiceOver, TalkBack), real contrast on real photos, and the Finnish-language wording of the labels by a native speaker. Those need a human pass before the claim "accessible" is made publicly.

## Findings and status

| # | Priority | Where | Finding | WCAG | Status |
|---|---|---|---|---|---|
| 1 | P1 | views, carousel | Auto-advancing slides had no pause control. Only hover and focus paused them, which touch and screen-reader users never trigger. | 2.2.2 | Fixed: visible pause/resume button, labelled, shown whenever autoplay runs |
| 2 | P1 | views, links | An image link with no alt text, headline or caption had no accessible name, and opening a new tab was not announced. | 2.4.4, 4.1.2 | Fixed: link named from its text, and "(opens in a new tab)" added |
| 3 | P1 | views, controls | Arrow, dot and pause labels were Finnish only, and the page language was not set for embeds. | 3.1.1, 3.1.2, 4.1.2 | Fixed: fi/sv/en labels, following the nearest `lang` on the host page; frame accepts `?lang=` |
| 4 | P1 | views, carousel | The carousel had `aria-roledescription` on a plain div (no role), no region name, and slides were unnamed. | 1.3.1, 4.1.2 | Fixed: region named "carousel", slides "n / N" |
| 5 | P1 | views, alt text | Alt text is per entry and optional. An empty alt makes the image silent. Admin did not warn. Screen (TV) entries have no alt field at all. | 1.1.1 | Fixed: admin warns while a view entry has no alt text (advisory, saving not blocked). Canva push default alt = page title (in the Canva plan); TV players stay decorative by design |
| 6 | P1 | views, headlines | Headlines were plain divs, so they were not headings. | 1.3.1 | Fixed: role heading, level 3 (the level is fixed for now; PLANNED: make it configurable per view) |
| 7 | P2 | views, dots | Dots were about 10 px hit areas. | 2.5.8 (24 px) | Fixed: 24 px hit area, visible dot unchanged |
| 8 | P2 | views, arrows | Arrows were invisible until hover on desktop, so keyboard, low-vision and touch users could not see them. | 1.4.11 | Fixed: always visible (opacity 0.9) |
| 9 | P2 | views, gallery | Gallery was a plain grid with no list semantics. | 1.3.1 | Fixed: list and listitem roles, named list |
| 10 | P2 | admin, upload | The hidden file input for uploads could not be reached by keyboard. | 2.1.1, 2.4.7 | Fixed: input visually hidden (focusable), focus ring on the label |
| 11 | P2 | admin, thumbnail | "Currently showing" label on a div without a role was not announced. | 4.1.2 | Fixed: role img |
| 12 | P2 | views, overlay text | White text on a gradient over photos may not reach 4.5:1 on bright images. | 1.4.3 | Fixed: the overlay is now a solid scrim (black at 70%), so white text reaches at least 4.5:1 even over a white picture. Checked by `test/views/contrast.test.mjs` |
| 13 | P2 | views, video | Informative video has no text alternative, captions or audio description. Muted loops are fine if decorative. | 1.2.1, 1.2.3 | Partly fixed: WebVTT caption track per video entry (`PUT/DELETE .../entries/:entryId/captions?lang=`, checked as WEBVTT, max 256 KB), shown as a `<track kind="captions">` by default and exposed as `captionsUrl` to views. Audio description (decided by Juha, 2026-12-06, options 1 and 2): a WebVTT descriptions track per video entry (`PUT/DELETE .../entries/:entryId/descriptions?lang=`, same checks as captions), exposed as `descriptionsUrl` and shown as `<track kind="descriptions">`; and a text description per video (`description`, up to 2000 characters, PATCH on the entry), shown on the page and linked to the video with `aria-describedby`. NOT BUILT: drafting descriptions with a local AI model (planned; it must run locally, opt-in per video, never on frames that show the congregation, and every draft needs human review before publication; fffleet work is on hold). OPEN: the editor does not yet warn when an informative video has neither alt nor captions nor a description; browsers do not read a descriptions track aloud, so a player or assistive tool must use it. |
| 14 | P2 | views, flashing | Video that flashes more than three times a second is not checked on upload. | 2.3.1 | Fixed as a warning, never a refusal (Juha, 2026-11-30). Uploads (admin) and pushes (Canva) are checked with ffmpeg (`src/media/flash.mjs`, an approximation: whole-screen brightness on a 64x36 grey copy). A flashing video goes up with a warning on the upload, in the push status and as a note on the entry. Without ffmpeg it goes up marked unchecked. NEXT: run the check on the fffleet fleet when it is configured, which needs a decision on how the video reaches the worker (see the fffleet note in the plan) |
| 15 | P3 | admin, language | Admin was English only (`lang="en"`). | 3.1.1 | Fixed: language switch (fi default, sv, en); static text and the messages the script builds are translated (`public/admin/i18n.js`, tested for key parity). Server error texts stay as the API sends them |
| 16 | P3 | player (TV) | The TV player hides its stage from assistive tech (`aria-hidden`) and has no text. | 1.1.1 (by design) | Accepted by Juha (2026-11-30): the TV is not readable by assistive tech. Blind visitors use the web views, which are accessible. No TV change planned |
| 17 | P3 | player | Page language was `en` with Finnish content and an empty title. | 3.1.1, 2.4.2 | Fixed: `lang="fi"`, title "SiSSi" |

Checked and fine: keyboard focus ring (3 px outline on `focus-visible`), reduced motion (autoplay and transitions stop), swipe is also available as the arrow buttons (2.5.1), the carousel pauses while focus is inside it, the admin login and dialogs have labels and focus on open, and the copy buttons announce their result.

## Planned: SiPSi print hook (not built)

The brief (`simple-print-service-build-brief.md`) plans a sissi-view hook: tapping a slide opens a print dialog. It must follow these rules when it is built (the change lives in simple-smart-signage, which needs Juha's approval first):

- The print action is a real `<button>` with a name ("Tulosta" / "Print" / "Skriv ut"), not a click on the slide. Slides that are also links need a separate button.
- The dialog has `role="dialog"` and a name, takes focus when it opens, keeps focus inside, closes on Escape, and returns focus to the button that opened it.
- The carousel pauses while the dialog is open, and the slide does not change under the user.
- The print result (sent, queued, failed) goes to a `role="status"` live region. Errors are text, not colour alone.
- No action on hover only. Nothing opens on a single pointerup if the user was swiping.
- Targets are at least 24 px.

## Language and labels

Labels follow the nearest `lang` attribute, then the document language, then Finnish. Only fi, sv and en have labels; anything else falls back to Finnish. A view's own content (headlines, alt, captions) is written by the editor, so its language is the editor's responsibility; the page language is not guessed from it.

## Tests

- `test/views/a11y.test.mjs`: names and roles of the carousel, slides, arrows, dots, pause button, links, gallery and headings; dot hit area; language fallback. Runs in Chromium (set `SISSI_CHROMIUM`; skipped without one).
- Manual, still to do: NVDA on Windows with Chrome, VoiceOver on iOS Safari (the embed), TalkBack on Android Chrome, keyboard-only pass of the admin.

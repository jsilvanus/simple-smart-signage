# Tap-to-print (SiPSi)

Parish leaflets can be printed from a view, but only on the premises. A slide that names a leaflet shows a **Tulosta** ("Skriv ut" / "Print") button. Tapping it opens a dialog that tells the visitor to scan the printing sticker's QR code with their phone and pick the leaflet there. The printing itself happens in SiPSi, on the phone page that the sticker's QR code leads to.

Sissi does not link to SiPSi, does not hold the SiPSi sticker URL, and does not expose it anywhere. The sticker URL is a rotating secret: publishing it in a public playlist would defeat the sticker.

## Why no URL

Printing must happen on the premises. The sticker is a static QR code next to the printer and the leaflets, so only someone standing there can reach the SiPSi page. Sissi therefore sends no print address to the browser. The dialog makes no request and no printer choice. SiPSi handles quotas and the printer.

## Pieces

| What | Where | Meaning |
|---|---|---|
| `printId` | playlist entry (push page, text edit, admin editor) | SiPSi leaflet id of the slide. 1 to 64 characters: letters, digits, `-` and `_` (a UUID is one such string). `null` or absent = no button. |
| `print` | view or aggregate settings | `true` shows the button on slides that have a `printId`. Default `false`. Screens have no print setting. |

The entry's headline is the leaflet's name in the dialog ("Esite: ..." / "Broschyr: ..." / "Leaflet: ...").

`SISSI_SIPSI_URL` is no longer used. If it is still set, Sissi ignores it and logs one line at start-up saying so; the value is never printed.

## printId

- **Push:** `pages[].printId` (per page). For a single-page push, `printId` may also be given at body level, like `designId`.
- **Edit:** `PATCH /api/v1/admin/screens/:screenId/entries/:entryId` accepts `printId`; `null` clears it. The admin entry editor has a field "Tulostettava esite (SiPSi-id)" next to the link field.
- An invalid value is refused with `422 INVALID_PRINT_ID`, on push and on edit.

## The view flag

`print` is a view or aggregate setting. Screens have no print setting (`print` on a screen is refused). Set it through the admin API (`PATCH /api/v1/admin/screens/:screenId` with `{ "print": true }`).

`GET /v/:viewId/playlist.json` carries `"print": true` or `"print": false` (a boolean, never a URL). Entries carry `printId` in the public playlist; a stored value that does not match the pattern is dropped there.

The button and the dialog appear only when both hold:

1. the view has `print: true`, and
2. the slide has a `printId`.

## The dialog

Tapping **Tulosta** opens a modal dialog (a `<dialog>`):

- Title: "Tulosta esite" (sv "Skriv ut broschyr", en "Print a leaflet").
- Name: "Esite: <slide headline>" (sv "Broschyr: ...", en "Leaflet: ..."). Left out when the slide has no headline.
- Step 1: scan the QR code on the printing sticker with your phone (the sticker sits next to the leaflets).
- Step 2: choose the leaflet `<headline>` and press Tulosta (sv "Skriv ut", en "Print") on the phone page.
- A "Sulje" ("Stäng" / "Close") button.

Behaviour:

- Focus moves into the dialog when it opens. Esc and the close button close it, and focus returns to the Tulosta button.
- The carousel stops advancing while the dialog is open and resumes when it closes.
- Text is set with `textContent` only. The headline is never parsed as HTML.
- The language follows the page, as for the other view controls: Finnish by default, Swedish and English when the page says so.
- The Tulosta button is a `<button>` with a 44 px target, a visible focus ring and an `aria-label` that includes the headline. It is not a link.

## Security notes

- Sissi never sends a SiPSi address to the browser. No `href` points at SiPSi, and `playlist.json` has no URL field for printing.
- Sissi holds no SiPSi credentials and makes no network call for printing.
- The sticker URL lives only where the sticker is printed. Nothing in Sissi's payloads, logs or start-up output shows it.

# Tap-to-print (SiPSi)

Parish leaflets can be printed from a view. A slide that names a leaflet shows a **Tulosta** ("Skriv ut" / "Print") button; the visitor taps it and lands on the SiPSi phone page for that leaflet, which prints it.

Sissi only sends the visitor to a link. It never holds SiPSi credentials: the SiPSi page sets its own session.

## Pieces

| What | Where | Meaning |
|---|---|---|
| `printId` | playlist entry (push page, text edit) | SiPSi leaflet id of the slide. 1 to 64 characters: letters, digits, `-` and `_` (a UUID is one such string). `null` or absent = no button. |
| `SISSI_SIPSI_URL` | environment | The SiPSi sticker URL, for example `https://host/sipsi/p/<token>`. `http` or `https` only. Unset = feature off. |
| `print` | view or aggregate settings | `true` shows the button on slides that have a `printId`. Default `false`. |

Start-up fails with a message naming `SISSI_SIPSI_URL` if the value is not an absolute http(s) URL. The value itself is never printed.

## printId

- **Push:** `pages[].printId` (per page). For a single-page push, `printId` may also be given at body level, like `designId`.
- **Edit:** `PATCH /api/v1/admin/screens/:screenId/entries/:entryId` accepts `printId`; `null` clears it. The admin entry editor has a field "Tulostettava esite (SiPSi-id)" next to the link field.
- An invalid value is refused with `422 INVALID_PRINT_ID`, on push and on edit.

## The view flag

`print` is a view or aggregate setting. Screens have no print setting (`print` on a screen is refused). Set it through the admin API (`PATCH /api/v1/admin/screens/:screenId` with `{ "print": true }`).

The print URL reaches the browser only when both hold:

1. the view has `print: true`, and
2. `SISSI_SIPSI_URL` is set.

Then `GET /v/:viewId/playlist.json` includes `printUrl`. In every other case `printUrl` is `null` and no print URL is sent. Entries carry `printId` in the public playlist; a stored value that does not match the pattern is dropped there.

## The link

For a slide with a `printId` on a view that has a `printUrl`, the button is a link to:

```text
<SISSI_SIPSI_URL>[?|&]leaflet=<printId>&kiosk=1&return=<this page's URL>
```

- `?` or `&` is chosen by whether `SISSI_SIPSI_URL` already has a query string.
- `leaflet` and `return` are URL-encoded.
- `kiosk=1` asks the SiPSi page for its full-screen phone layout.
- `return` is the address of the view (or the host page, for an embed). SiPSi can send the visitor back there after printing.
- The link opens in the same tab. It is a link, not a form: Sissi does not post anything.

The button is an accessible link with a 44 px target, a visible focus ring, and a label that includes the slide headline. The carousel pauses while the button has focus, like its other controls.

## Security notes

- Sissi never stores or forwards SiPSi credentials. The SiPSi page authenticates the visitor and sets its own session.
- `printUrl` appears only in view and embed payloads. Admin logs do not contain it.
- The `return` value is the view's own address, so the SiPSi page can return the visitor to where they came from.

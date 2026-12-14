# Tunnus service discovery

Off by default. With `SISSI_DISCOVERY=1`, Sissi registers itself in the Tunnus service catalogue so that other apps (for example a companion app that pushes slides) can find its screens and web views without static configuration. Discovery needs Tunnus sign-in: `SISSI_DISCOVERY=1` is refused unless `SISSI_AUTH_MODE` is `both` or `tunnus`, because the advertised auth is Tunnus OIDC. Sign-in for the admin page and API is described in [tunnus-sign-in.md](tunnus-sign-in.md).

## What is registered

One Sissi instance registers two services, both under the Tunnus discovery API (`<issuer>/api/v1/discovery/services/{id}`):

| Service id | type | capabilities | auth | Contents |
|---|---|---|---|---|
| `<prefix>-signage` | `signage` | `screen_push`, `playlist_management`, `export_target` | `oidc` (`client_id`, `audience`) | Name `Sissi (<organization>)`. One instance-wide export target, `Sissi - Infonäytöt (<organization>)` (kind `screen`, id `infonaytot`). `metadata.screens` lists the screen ids for information only. |
| `<prefix>-views` | `webview` | `embed`, `export_target` | `none` | Name `Sissi (<organization>)`. One instance-wide export target, `Sissi - Verkkonäkymät (<organization>)` (kind `view`, id `verkkonakymat`), carrying its own `ingest.auth` (the same `oidc` spec as the signage service), because the service itself has no auth. `metadata.views` (kinds `view` and `aggregate`, with frame, embed and playlist URLs) is for information only. |

`auth.client_id` is the id of Sissi's own client, which the publisher presents to Tunnus. It is `SISSI_DISCOVERY_PUBLISHER_CLIENT_ID` when set, else `SISSI_OIDC_CLIENT_ID`. The Basic auth used for the discovery API itself always uses `SISSI_OIDC_CLIENT_ID` and `SISSI_OIDC_CLIENT_SECRET`.

`<prefix>` is `SISSI_DISCOVERY_SERVICE_ID_PREFIX` (default `sissi`). Lists are capped at 200 entries per service, and the metadata is kept under about 80 KB (Tunnus stores up to 100 KB). Names are cut to 100 characters.

Export targets are per instance, not per screen or playlist: a single screen or playlist is not an export target. The pushing client picks the destination screen when it pushes, so the target carries no `body_defaults`. Choosing single screens and playlists as targets belongs to a later collection step. `SISSI_DISCOVERY_ORGANIZATION` (default `Riihimäen seurakunta`) sets the organization in the names.

Every service carries `endpoint_url` = the public base URL (`SISSI_BASE_URL` plus `SISSI_PUBLIC_PATH`). Each export target's `ingest.url` is absolute and includes the public path (`<public base>/api/v1/push`). Clients should use `ingest.url` as given: a bare path such as `/api/v1/push` would be resolved against the origin and lose `/signage`.

## Lifecycle

- Registration starts in the background when the server starts. A Tunnus outage never delays or blocks Sissi. Failures are logged and retried with backoff from 10 s up to 60 s.
- A `401` or `403` from Tunnus stops all requests and is logged as an error. Fix the client id, secret or the client's permissions, then restart.
- The payload is checked every heartbeat interval, and after each screen create, update or delete. When a service's payload changed, its client is replaced: the old client's in-flight requests are aborted and awaited, then the new one PUTs the service (PUT overwrites it). Otherwise a heartbeat is sent.
- On `SIGTERM` or `SIGINT`, in-flight registration requests are aborted and both services are deregistered (DELETE) before the server closes. The whole shutdown step is bounded to 3 s.
- Limit: an aborted PUT may already have reached Tunnus. The abort only guarantees that Sissi does not wait for it or send anything further from that client.

Tunnus needs to allow self-registration for the client: the client's metadata must not contain `allow_discovery_registration: false`, and the client must not be disabled. Otherwise every PUT is refused with `403`.

## Environment variables

| Variable | Default | Notes |
|---|---|---|
| `SISSI_DISCOVERY` | off | `1` enables registration. Refused when `SISSI_AUTH_MODE=legacy`. |
| `SISSI_TUNNUS_ISSUER` | — | Required. The Tunnus issuer URL. The discovery API is under it, so a path such as `/identity` is kept. |
| `SISSI_TUNNUS_AUDIENCE` | — | Required. Used as `auth.audience` on the signage service. |
| `SISSI_OIDC_CLIENT_ID` | `sissi` | Shared with the admin sign-in. |
| `SISSI_OIDC_CLIENT_SECRET` | — | Required. Basic auth for the discovery API. **Shared with the admin OIDC sign-in**: the same `sissi` confidential client serves both, so rotating the secret affects both. |
| `SISSI_DISCOVERY_PUBLISHER_CLIENT_ID` | `SISSI_OIDC_CLIENT_ID` | Optional. The client id advertised as `auth.client_id` (and in view ingest auth) for publishing to Sissi. |
| `SISSI_DISCOVERY_VENUE` | `parish-wide` | Must match `^[a-z0-9_-]{1,32}$`. |
| `SISSI_DISCOVERY_ORGANIZATION` | `Riihimäen seurakunta` | Shown in names as `Sissi (<organization>)`. |
| `SISSI_DISCOVERY_SERVICE_ID_PREFIX` | `sissi` | Lowercase id prefix, at most 41 characters. |
| `SISSI_DISCOVERY_HEARTBEAT_SECONDS` | `60` | 5 to 3600. |

Problems with these are reported at startup. They are only checked when `SISSI_DISCOVERY=1`. With `NODE_ENV=production`, `SISSI_BASE_URL` must be set explicitly to an `https://` URL (the localhost default is refused), because it is published to other apps.

## Payload example

`PUT https://tunnus.example.org/identity/api/v1/discovery/services/sissi-signage` with `Authorization: Basic <base64 client_id:secret>`. The body has no `id`; it comes from the path.

```json
{
  "name": "Sissi signage screens",
  "type": "signage",
  "venue": "parish-wide",
  "endpoint_url": "https://signage.example.org/signage",
  "auth": { "type": "oidc", "client_id": "sissi", "audience": "https://signage.example.org" },
  "capabilities": ["screen_push", "playlist_management", "export_target"],
  "metadata": {
    "screens": ["hall"],
    "export_targets": [
      {
        "id": "hall",
        "name": "Hall",
        "category": "signage",
        "aspect_ratio": "16:9",
        "resolution": { "width": 1920, "height": 1080 },
        "formats": ["png", "jpeg", "mp4"],
        "multi_page": true,
        "ingest": { "url": "https://signage.example.org/signage/api/v1/push", "method": "POST", "content_type": "application/json" },
        "body_defaults": { "screenId": "hall" }
      }
    ]
  },
  "disabled": false
}
```

`body_defaults` is a Sissi hint, not part of the Tunnus contract: a client that pushes to `ingest` should merge it into the request body, so the push goes to the right screen.

The views service:

```json
{
  "name": "Sissi web views",
  "type": "webview",
  "venue": "parish-wide",
  "endpoint_url": "https://signage.example.org/signage",
  "auth": { "type": "none" },
  "capabilities": ["embed", "export_target"],
  "metadata": {
    "views": [
      {
        "id": "news",
        "kind": "view",
        "name": "News",
        "frame_url": "https://signage.example.org/signage/v/news/frame",
        "embed_script_url": "https://signage.example.org/signage/v/news/embed.js",
        "playlist_url": "https://signage.example.org/signage/v/news/playlist.json"
      }
    ],
    "export_targets": [
      { "id": "news", "name": "News", "category": "signage", "aspect_ratio": "16:9",
        "resolution": { "width": 1920, "height": 1080 }, "formats": ["png", "jpeg", "mp4"],
        "multi_page": true,
        "ingest": {
          "url": "https://signage.example.org/signage/api/v1/push",
          "method": "POST",
          "content_type": "application/json",
          "auth": { "type": "oidc", "client_id": "sissi", "audience": "https://signage.example.org" }
        },
        "body_defaults": { "screenId": "news" } }
    ]
  },
  "disabled": false
}
```

## Implementation

- `src/discovery/index.mjs` builds the payloads (pure) and runs the lifecycle. HTTP, retries and heartbeats come from the published client `@tunnus/discovery` (dependency in `package.json`, 0.1.0 at the time of writing). Each service has its own client; a changed payload replaces that client.
- `src/config.mjs` (`loadConfig`) gives `config.discovery`, or `null` when off.
- `src/start.mjs` starts the controller after `listen` and deregisters on shutdown, before `server.close`. `src/api/admin.mjs` calls `refresh()` after screen create, update and delete.

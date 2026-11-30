# Plan: Sissi calls the fffleet fleet with Tunnus service tokens

Status: PLAN, nothing built. Written 2026-11-30 for Juha. Docs only; no VPS or Pi change is made from this plan (VPS deploys belong to the project "Seurakunnan appit").

Legend: **[V]** verified in code on 2026-11-30, **[U]** unverified (needs a test on real machines), **[D]** decision proposed here.

Private details (addresses, ports, tunnel user, key names) stay in the private deployment repository (`jsilvanus/keskuskirkko`) and in sops. This document uses placeholders.

## 1. Problem

The flash check on the fleet (PR #28, `src/media/fleet-flash.mjs`) is configured with `FFFLEET_URL` and one static `FFFLEET_TOKEN`. That has three weaknesses:

1. **Reach.** The orchestrator runs on the church Pi (LAN). Sissi runs on the VPS. Nothing connects them today, so `FFFLEET_URL` can only point at something published or at a hand-made tunnel.
2. **Power.** An fffleet token with scope `jobs` is "ffmpeg with arbitrary arguments as the worker's OS user" (fffleet `docs/security.md`) [V]. Sissi needs one job type (`flash-analysis`), not that.
3. **Revocation.** One shared static token for a service that is outside the LAN; rotating it means redeploying every holder.

## 2. What exists [V]

- Sissi: `analyseFlashesOnFleet` submits `type: flash-analysis` with an https input URL, polls `/v1/jobs/{id}`, reads `outputs[name=report].data` (inline, fffleet 2.9.0), maps it to a verdict. Content-derived id `flash-<sha256[0:40]>`. Any fleet problem returns `unavailable` and the caller uses the local ffmpeg check. Video is never refused.
- fffleet orchestrator: own logins (client id and secret, scopes `jobs|metrics|admin`, Ed25519 JWT, one hour) or a static token. Apps see only their own jobs; job ids are one namespace across apps (409 reveals existence). Autoscaled (Hetzner) workers fetch inputs themselves and need no VPS access.
- Tunnus (0.13.0, PR #40): `client_credentials` grant for service clients only (`grant_types` exactly `["client_credentials"]`), per-client `scope` and `allowed_resources`, RS256 JWT with `aud`, `scope`, `client_id`, no user claims, 10 minute lifetime, no refresh. Service scopes are a fixed list in `src/oidc/serviceScopes.js`: today only `stt:use|read|admin`. Helpers `createServiceTokenSource` and `createTokenVerifier`. Discovery `SERVICE_TYPES` has `STT`; `?fresh=<seconds>` hides stale services.
- web-radio-relay (PR #14): the "tunnel guardian". It already fronts reverse SSH tunnels from the Pi (Canva, PiControl, PiControl MCP) and the `stt` capability (`/api/v1/stt/*`): verifies Tunnus tokens (`STT_RESOURCE_URI`, scope check, owner = `client:<client_id>`), allow-lists routes and source hosts, limits jobs, registers a catalog entry and heartbeats.

## 3. Proposal in one picture [D]

The `stt` pattern again, for a second capability: **`fleet`**, narrowed to the one thing consumers need.

```
Sissi (VPS) ──token (client_credentials, scope media:flash, aud = relay fleet resource)──► Tunnus
Sissi ── POST /api/v1/fleet/jobs  (fffleet job spec, Bearer) ──► relay (VPS)
              relay: verify JWT, allow only type flash-analysis, https input from allowed hosts,
                     inline output only, namespace the job id, limits
              relay ──► reverse SSH forward (started from the Pi) ──► fffleet orchestrator (Pi)
                                                                        └─► worker (Pi, operator PC or Hetzner burst)
                                                                              GETs the video from Sissi's public media URL
```

Why the relay and not fffleet checking Tunnus tokens itself (option C, section 8): the relay can restrict by **job type and input host**, which fffleet's scopes cannot. The relay turns "may submit any ffmpeg job" into "may submit a flash analysis". It also needs no change in fffleet, which stays generic.

## 4. Scopes and resource [D]

Naming (coordinator decision 2026-11-30): the relay facade scopes are `media:*`, not `fleet:*`, to avoid confusion with fffleet's own `fleet:submit` and `fleet:work` scopes.

Resource URI (`aud`): the relay's fleet base URL, `https://<relay host>/api/v1/fleet`, registered once; Sissi and the relay must use the identical string (same rule as `STT_RESOURCE_URI`).

| Scope | Allows | Granted to |
|---|---|---|
| `media:flash` | submit, read, cancel own `flash-analysis` jobs | `sissi` |
| `media:read` | `GET /status` (fleet size, accepting) | `sissi` (optional) |
| `media:probe`, `media:jobs` | **not defined now.** Later, per job type, when a consumer needs them (for example `ffprobe`). `media:jobs` (any job type) is never given to an app. | nobody |
| `media:admin` | relay management, all owners | operators only, break-glass |

Rules:
- One Tunnus client per consumer: `sissi-flash` is **separate from the admin sign-in client `sissi`** (that client's secret is shared with the admin OIDC sign-in and discovery registration, so reusing it would tie rotation together). Grant `client_credentials`, scope `media:flash media:read`, `allowed_resources` = the fleet resource.
- Never in a person's token (existing Tunnus rule for service scopes).
- Tunnus change: extend `SERVICE_SCOPES` with the `media:*` scopes, add `SERVICE_TYPES.FLEET = 'fleet'` (both copies) and the `auth` shape `{ type: "oidc", resource, scope: "media:flash", grant: "client_credentials" }` in the discovery docs and OpenAPI. Small, same shape as the stt work.

## 5. Relay API [D]

All under `/api/v1/fleet`, Bearer = Tunnus access token. The body is the **unchanged fffleet job spec (contract v1)**, so Sissi's job builder stays as it is and only the URL prefix and token source change.

| Route | Scope | Notes |
|---|---|---|
| `POST /jobs` | `media:flash` | Accepts only `kind: batch`, `type: flash-analysis`, exactly one input with an `https:` URI whose host is in `FLEET_SOURCE_URL_HOSTS`, one output `inline:` with `maxBytes` at or under the cap. Everything else is 400 `FLEET_SPEC_REFUSED`. No `ffmpeg.args`, no `file:`, no `s3://`, no `redact` surprises (relay adds the input URL to `redact`). Returns the orchestrator's answer |
| `GET /jobs/{id}` | `media:flash`, owner | 404 for other owners |
| `DELETE /jobs/{id}` | `media:flash`, owner | cancel |
| `GET /status` | `media:read` | `{ accepting, workers?, queue? }`, cached a few seconds; reason when not accepting |
| `GET /capabilities` | none | job types offered, input hosts, `maxBytes`; also in the catalog entry |

Relay rules:
1. **Owner = `client:<client_id>`.** The relay logs in to the orchestrator as one client (`relay`, scope `jobs`, never the static token, never admin) and namespaces job ids as `<client_id>.<id>` on the way in, strips the prefix on the way out. This keeps per-consumer isolation although fffleet sees only the relay, and avoids the shared-namespace 409 leak. Content-derived ids keep working (the same video from the same client maps to the same job).
2. **Limits.** `FLEET_MAX_ACTIVE_JOBS` per client (default 2) and in total; more answers `429` + `Retry-After`. Body cap 32 kB.
3. **Honest errors.** Tunnel or orchestrator down: `503 { code: "FLEET_NO_PROVIDER" }` + `Retry-After`, connect timeout 3 s, never a hang.
4. **No secrets in logs.** Input URLs (they may carry a token) go through `redact()`. The orchestrator login secret never leaves the relay.
5. Anything else under `/api/v1/fleet` is 404. The orchestrator's `/v1/workers/*`, `/v1/auth/*`, `/metrics`, `/v1/jobs` list and stdout/stdin routes are never reachable.

## 6. How the fleet is reached from the VPS [D]

The same family as the existing tunnels: **reverse SSH started from the Pi**, one key-restricted forward to the orchestrator's job API port, read by the relay through the Docker bridge. In the relay it is a new `FLEET_TUNNEL_URL` (a "provider" of the fleet capability, like `STT_TUNNEL_URL`).

- Pi side (private repo): a user systemd unit or sidecar, `ssh -N -R <bridge>:<port>:localhost:<orchestrator port>`, `ExitOnForwardFailure`, `ServerAliveInterval 15`, dedicated key.
- VPS side (handoff to "Seurakunnan appit", never done from here): a tunnel user without shell, `authorized_keys` with `restrict,port-forwarding,permitlisten="<bridge>:<port>",command="/bin/false"`. [U] `permitlisten` with a bridge address on the installed OpenSSH; fallback as in the relay's `deploy/stt-tunnel-vps.md`.
- Orchestrator: bind to loopback or the Pi's private interface (not `0.0.0.0`), login enabled (`FFFLEET_CLIENTS_FILE`), `FFFLEET_WORKER_TOKEN` set. `add-client relay --scope jobs` on the Pi; the secret goes into the relay's environment through sops.
- The tunnel only carries job specs (tiny) and results (inline, at most 1 MiB). **Video never crosses it**: the worker downloads from Sissi's public media URL.
- Because the tunnel is only a provider URL, the orchestrator can later move (VPS, Hetzner) with no consumer change.

Where the worker is: orchestrator picks any capable worker (Pi, operator PC, Hetzner burst). The Hetzner burst fleet is not a separate path: workers join the orchestrator, fetch the input by https and return the report to the orchestrator. Nothing in Sissi knows which one ran it.

## 7. Sissi changes [D]

1. New settings, all optional, off by default: `SISSI_FLEET_MODE=tunnus` (else the current `FFFLEET_URL`/`FFFLEET_TOKEN`), `SISSI_TUNNUS_ISSUER` (already exists for discovery), `SISSI_FLEET_CLIENT_ID` (default `sissi-flash`), `SISSI_FLEET_CLIENT_SECRET`, optional `SISSI_FLEET_URL` (override of discovery).
2. Discovery: `fetchDiscoveryCatalog({ type: 'fleet', freshSeconds })` once, cached (about 5 min), take `endpoint_url` and `auth`; nothing configured by hand except the secret.
3. `createServiceTokenSource` from Tunnus' client helper (zero dependencies; Sissi vendors it or imports `@tunnus/discovery`, whichever Sissi uses for discovery today), `getToken(entry)`, cached until a minute before expiry, `clear()` after a 401 then one retry.
4. `analyseFlashesOnFleet` gets a `getToken` function and a base path (`/jobs` against the relay instead of `/v1/jobs`); the job spec and `verdictFromReport` stay unchanged.
5. The `inputUrl` stays the public https media URL [V]. The relay's `FLEET_SOURCE_URL_HOSTS` must contain Sissi's public host; the URL host is the only SSRF guard on the worker side, so keep it a single exact host.
6. Tests: fake Tunnus token endpoint, fake relay; token refresh, 401 retry once, discovery cache, mode switch, secret never in logs.
7. Docs: `docs/operations.md` table row, this plan marked built.

## 8. Fallback [D]

Order, and nothing ever refuses a video (Juha 2026-11-30: flashing video is warned, never refused):

1. Tunnus down, token refused, catalog empty or `fresh` cut-off: `unavailable` (token request has a 3 s timeout, the cached token is still used while valid).
2. Relay says `FLEET_NO_PROVIDER` (Pi off, tunnel down) or `429`/`503`: `unavailable`. One retry after `Retry-After` only if it is below 5 s.
3. `unavailable` falls back to the local ffmpeg check, as today; without ffmpeg the video is marked unchecked, as today.
4. The old static `FFFLEET_URL`/`FFFLEET_TOKEN` path remains for development and LAN installs; with `SISSI_FLEET_MODE=tunnus` it is ignored (no mixed mode).

Job timeouts stay as now (10 minutes); a job the relay lost track of is simply recomputed (content-derived ids make it idempotent).

## 9. Option C: fffleet verifies Tunnus tokens itself (not now)

fffleet could accept RS256 tokens from a configured OIDC issuer (generic: `issuer`, `audience`, `jwksUri`, scope map such as `media:flash` to a new `jobs:flash-analysis` restriction). Then the relay is not needed for auth, only for reach, and job isolation maps to `client_id` natively. Cost: fffleet needs per-job-type scopes (new contract surface, minor version), JWKS handling next to its own Ed25519 login, and the orchestrator would have to be reachable from the VPS directly. Revisit when a second consumer needs the fleet or when the orchestrator moves off the Pi. The relay facade can then shrink to a thin proxy.

## 10. Security summary

1. The orchestrator is never public: only a key-restricted forward leads to it, and the relay is the only holder of its login (scope `jobs`, one client, revocable by deleting it from the clients file).
2. Tokens: audience and scope per capability, 10 minute lifetime, owner per `client_id`, no user claims. Revocation = short lifetime plus disabling or rotating the Tunnus client. Rotate by replacing the secret in the client record.
3. A stolen `sissi-flash` secret can submit flash analyses of https videos from one host. It cannot run arbitrary ffmpeg, read other apps' jobs, reach the Pi LAN or the orchestrator admin routes.
4. The workers still fetch a URL on Sissi's behalf: only the allow-listed host is accepted, and uploads are public media URLs already.
5. Video content stays between Sissi and church-controlled workers (or the Hetzner burst machines the church runs). Reports contain counts and intervals only.

## 11. Order of work [D]

| # | Where | Task | Size |
|---|---|---|---|
| F1 | tunnus | `media:*` service scopes, `SERVICE_TYPES.FLEET`, docs, OpenAPI, tests | small |
| F2 | web-radio-relay | `/api/v1/fleet` router, spec validator (pure), id namespacing, limits, status probe, catalog entry `fleet-batch`, `FLEET_TUNNEL_URL`, tests with a fake orchestrator | medium |
| F3 | simple-smart-signage | section 7 | small |
| F4 | human (Pi, later VPS project) | orchestrator login `relay`, reverse SSH unit, tunnel user, sops secrets, Tunnus client `sissi-flash` | handoff |
| F5 | human | first real flash job from Sissi, then with the Pi off (expect `unavailable`, local fallback), then with a burst worker | test |

F1 to F3 need no deploy. F2 is where the main risk sits: the spec validator must be a strict allow-list, not a deny-list.

## 12. Open questions for Juha

1. Is the relay facade (section 3) acceptable as the first version, with fffleet-side token checking (section 9) deferred?
2. `sissi-flash` as a separate Tunnus client from the admin `sissi` client: yes? (Recommended, it keeps secrets independent.)
3. Only `flash-analysis` for now. Should Sissi also get `ffprobe` (video duration and codec checks on upload) later, as `media:probe`?
4. Is an internal Docker address enough for the VPS consumers, or should the relay's fleet path also be public (the catalog URL would then be the public one)? Public means the relay is the only public door to the fleet; it is still token-gated.
5. Per-client limits: 2 active flash jobs per client, enough?
6. The Pi tunnel and the Tunnus client records are handoff work for "Seurakunnan appit" plus the Pi thread. Shall a paste-ready handoff be written once F1 and F2 are merged?

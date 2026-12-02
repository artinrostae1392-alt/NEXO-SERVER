# NEXO-SERVER

Authoritative online room service for the NEXO Android game.

## Responsibilities
- Create, list, inspect and join multiplayer rooms
- Authenticate room hosts with private host tokens
- Relay player movement to other room members
- Keep public room data separate from private credentials
- Provide a health endpoint for deployment monitoring
- Create and manage online rooms through an authenticated admin API
- Create manager accounts and restrict managers to assigned rooms

## Requirements
- Node.js 20+
- Persistent writable storage for room data

## Run locally
```bash
npm install
npm start
```

The service listens on `0.0.0.0:8080` by default. Configure `PORT` and `DATA_DIR` with environment variables.

## HTTP API
- `GET /health`
- `GET /rooms`
- `POST /rooms` — create a room; response includes a private `hostToken`
- `GET /rooms/:roomId`
- `POST /rooms/:roomId/settings` — host-token protected room settings

## Server manager API

Set `ADMIN_TOKEN` in the hosting environment. The separate Android manager source is in `android-manager/`. Admin routes create rooms, assign manager accounts and start/stop rooms. Managers sign in with username/password and receive a 12-hour in-memory session token; they can only list and control rooms assigned to them. See `docs/ONLINE_SERVER_MANAGER.md` for details.

## WebSocket
Connect to `ws://HOST:8080` (use WSS behind a TLS reverse proxy in deployment).
Send a join message:
```json
{"type":"join","roomId":"ROOMCODE","name":"Player","clientId":"stable-client-id"}
```
After joining, clients may send position updates:
```json
{"type":"position","position":{"x":0,"y":0,"z":0}}
```

## Important security boundary
This is an early development backend, not a production-ready public service. It does not yet provide player accounts, durable database transactions, moderation, comprehensive rate limiting, anti-cheat, or automatic backups. Do not expose it to the public internet without HTTPS/WSS, authentication, abuse protection, monitoring and backups. Never trust a client to decide currency, inventory, vehicle ownership or rewards; those systems must be implemented and validated server-side before online release.

## Current status
The backend and manager API are development-stage source. JavaScript syntax has been checked, but the service has not been deployed or load-tested, the Android manager APK has not been confirmed built/device-tested, and no NEXO game client connection has been verified. Managed servers are logical rooms inside one Node.js process, not isolated server processes.

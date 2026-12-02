# NEXO-SERVER

Authoritative online room service for the NEXO Android game.

## Responsibilities
- Create, list, inspect and join multiplayer rooms
- Authenticate room hosts with private host tokens
- Relay player movement to other room members
- Keep public room data separate from private credentials
- Provide a health endpoint for deployment monitoring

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
Initial backend foundation only. It has not been deployed or load-tested, and no Android client connection has been verified yet.

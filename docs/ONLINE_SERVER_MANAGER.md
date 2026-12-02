# Online Server Manager

The Android app under `android-manager/` controls online NEXO game servers only. It has no feature for offline play or local-network hosting.

## Admin setup
Set `ADMIN_TOKEN` to a long random secret in the hosting provider's environment settings. Do not commit the real token. Put the API behind HTTPS and WSS before using the Android app.

## Endpoints
All `/admin/*` routes require `Authorization: Bearer <ADMIN_TOKEN>`.

- `GET /admin/servers`: all managed online servers, status and current connected player count.
- `POST /admin/servers`: create a server. JSON: `{"name":"City 01","password":"optional","managerId":"optional-manager-id"}`.
- `POST /admin/servers/:id/action`: JSON `{"action":"start"}` or `{"action":"stop"}`.
- `GET /admin/managers`: list manager display-name assignments.
- `POST /admin/managers`: JSON `{"name":"Manager name"}`.

Passwords are stored as salted scrypt hashes. A stop action marks the server offline, rejects new joins, and disconnects current players. Start makes it available for joins again.

## Important implementation boundary
In this initial implementation, each managed server is a logical online game room hosted by the same Node.js service process; start/stop changes that room's availability. It does not launch a separate operating-system process or provision a separate machine/container per game server.

Manager selection is currently a display-name assignment controlled by the admin. Individual manager accounts, sign-in and per-manager permissions are a required follow-up before assigning real staff.

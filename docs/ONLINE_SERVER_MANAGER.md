# Online Server Manager

The Android app under `android-manager/` controls online NEXO game servers only. It does not control offline play or local-network hosting.

## Admin setup

Set `ADMIN_TOKEN` to a long random secret in the hosting provider's environment settings. Never commit the real token. Put the API behind HTTPS and WSS before using the Android app.

## Admin endpoints

All `/admin/*` routes require `Authorization: Bearer <ADMIN_TOKEN>`.

- `GET /admin/servers`: list managed online rooms, status and connected player count.
- `POST /admin/servers`: create a room. JSON: `{"name":"City 01","password":"optional","managerId":"optional-manager-id"}`.
- `POST /admin/servers/:id/action`: start or stop a room with `{"action":"start"}` or `{"action":"stop"}`.
- `GET /admin/managers`: list manager account IDs, display names and usernames (never password hashes).
- `POST /admin/managers`: create a manager account with `{"name":"Manager name","username":"unique_login","password":"at-least-8-chars"}`.

Manager passwords are stored as salted scrypt hashes. A stop action marks the room offline, rejects new joins, and disconnects current players. Start makes it available for joins again.

## Manager endpoints

- `POST /manager/login`: accepts username/password and returns a random bearer session token valid for 12 hours.
- `GET /manager/servers`: lists only rooms assigned to the signed-in manager.
- `POST /manager/servers/:id/action`: starts/stops only a room assigned to that manager.

Manager sessions are stored in memory and are invalidated when the Node.js service restarts. Managers must sign in again after a restart.

## Important implementation boundary

Each managed server is currently a logical online game room hosted by the same Node.js service process; start/stop changes that room's availability. It does **not** launch a separate operating-system process or provision a separate machine/container per game server.

The Android app refreshes the dashboard every 10 seconds. The Android app source has not yet been confirmed as a successful APK build or device-tested. The backend source has passed a JavaScript syntax parse, but the service has not been deployed or tested against a production host.

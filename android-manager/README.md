# NEXO Server Manager (Android)

Standalone Android control app for NEXO's online game servers only. It is not part of the game client and does not control offline or local-network play.

Features: configure the HTTPS API URL and admin token, create online servers with optional passwords, create manager accounts, assign managers when creating servers, sign in as a manager, restrict managers to assigned servers, view player counts, and start/stop permitted servers. The Android app refreshes the dashboard every 10 seconds.

## Build
Open this folder in Android Studio with JDK 17 and Android SDK 35, sync Gradle, then build the debug APK.

## Backend
Set a long random `ADMIN_TOKEN` environment variable on NEXO-SERVER and deploy behind HTTPS/WSS. Enter the HTTPS base URL in the app.

Manager accounts use unique usernames and scrypt password hashes. Manager login returns a 12-hour in-memory session token. Sessions are cleared when the backend restarts, so managers must sign in again. The manager dashboard can only list and control servers assigned to that manager. This still controls logical rooms inside one Node.js process; it does not provision separate machines or isolated server processes.

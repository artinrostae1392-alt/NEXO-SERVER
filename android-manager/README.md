# NEXO Server Manager (Android)

Standalone Android control app for NEXO's online game servers only. It is not part of the game client and does not control offline or local-network play.

Features: configure HTTPS API URL and admin token, list servers, see player counts, create named servers with optional password, assign a manager display name, and start/stop servers.

## Build
Open this folder in Android Studio with JDK 17 and Android SDK 35, sync Gradle, then build the debug APK.

## Backend
Set a long random `ADMIN_TOKEN` environment variable on NEXO-SERVER and deploy behind HTTPS/WSS. Enter the HTTPS base URL in the app.

Important: manager assignment in this first version is a display-name assignment only. Individual manager sign-in and per-manager permission enforcement are not implemented yet.

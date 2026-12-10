# DOJ:RP Florida State Roleplay — Full-stack website

## Included
- Responsive DOJ:RP community website.
- Discord OAuth2 sign-in (identify scope).
- SQLite persistence for applications, staff, announcements, and sessions.
- Admin-only dashboard: review/approve/deny applications, add/update/remove staff, publish/delete announcements.
- Public staff directory API and public announcements API.
- Server-side authorization checks, session cookies, basic security headers, and API rate limiting.

## Requirements
- Node.js 20 or newer.
- A Discord application created at https://discord.com/developers/applications.
- Hosting with HTTPS for production.

## Local setup
1. Extract this ZIP.
2. Open a terminal in this folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. In Discord Developer Portal, open your application > OAuth2 and add this exact redirect URI:
   `http://localhost:3000/auth/discord/callback`
6. Put the Discord Application ID in `DISCORD_CLIENT_ID` and the OAuth2 Client Secret in `DISCORD_CLIENT_SECRET`.
7. Set `ADMIN_DISCORD_IDS` to your Discord numeric user ID (not your username). You can list multiple IDs separated by commas.
8. Set `SESSION_SECRET` to a private random string of 32+ characters.
9. Run `npm start` and visit `http://localhost:3000`.

## Admin dashboard
Sign in with a Discord account whose numeric user ID is listed in `ADMIN_DISCORD_IDS`.
The admin dashboard appears after sign-in. Admins can:
- Review applications and mark them Pending, Approved, or Denied.
- Add or update staff by Discord numeric ID.
- Remove staff members.
- Publish and delete announcements.

## Deployment
Deploy to a Node.js host that supports persistent disk storage. Set the environment variables from `.env.example`.
Set `NODE_ENV=production`, `BASE_URL` to your HTTPS domain, and `DISCORD_REDIRECT_URI` to:
`https://YOUR_DOMAIN/auth/discord/callback`
Add that same HTTPS callback URL in Discord Developer Portal.
Keep `.env`, Discord Client Secret, and SESSION_SECRET private. Never commit them to GitHub.
The `data/` directory must be on persistent storage or the SQLite database and sessions may be lost during redeploys.

## Important security / product notes
- Discord login verifies the member's Discord identity; it does not automatically verify membership in a specific Discord server or synchronize Discord server roles. This version uses an explicit server-side admin ID allowlist. A Discord bot/guild-role integration can be added separately if needed.
- The admin dashboard is protected on the server. Hiding the dashboard in the browser is not the security boundary.
- Applications are stored in the local SQLite database. Only admins can read and update them through the API.
- Staff directory entries are public. Only admins can create or delete staff entries.
- The application form collects Discord usernames as typed by applicants; it does not verify that submitted username.
- Before public launch, configure HTTPS, use a persistent database volume, add backups, and test OAuth callback and admin permissions.
- This is a fictional roleplay website and is not affiliated with the real U.S. Department of Justice or any government agency.

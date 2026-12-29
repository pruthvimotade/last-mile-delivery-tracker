# Deploy the delivery tracker

The Vite frontend runs on Vercel. The Express API needs PostgreSQL and a persistent Node process for the assignment and reschedule timers. A sleeping service delays both jobs. Use one always-on API instance for predictable timing.

## Frontend

Import the repository root or set the root to `frontend`. Keep the checked-in install, build and output settings. Use Node 22.19 or newer in the Node 22 series. For each Vercel environment set the following before building.

| Variable | Value |
| --- | --- |
| VITE_API_URL | The HTTPS API base including the prefix, for example `https://api.example.com/api/v1`. An empty value would send API traffic to the SPA fallback. |
| VITE_GOOGLE_MAPS_API_KEY | Browser key restricted to your site, with Maps JavaScript and the Places autocomplete service used by this app. Without it address selection is disabled. |

Use Firebase client settings from `frontend/src/config/firebase.ts` only if enabling phone verification. Vite embeds public variables in the bundle. Keep server credentials on the API. Redeploy after changing build variables.

## Backend

Use the repository's `backend/render.yaml` blueprint or run from `backend`. Set DATABASE_URL, JWT_SECRET, NODE_ENV=production, FRONTEND_URL (the canonical web origin without a trailing slash), and CORS_ORIGIN (comma-separated exact allowed web origins, including any specific preview origins). The server assumes one trusted reverse proxy in production.

Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM for real verification and reset emails. Confirm outbound mail works from your host. GOOGLE_MAPS_API_KEY on the server enables road-distance pricing. If unavailable the pricing engine estimates straight-line distance. Provision a verified admin and agents before dispatch. Automatic assignment uses an admin record as assigner. Keep privileged self-registration off.

1. Run `npm ci --include=dev && npm run prisma:generate && npm run build`.
2. For an empty PostgreSQL database run `npx prisma migrate deploy` once before serving traffic. For an existing database review `npx prisma migrate status`, back up and check the rate-card and order-type conversions before applying pending migrations. Avoid running demo seeds in production.
3. Run `npm start`. Check `/api/v1/health/live` and `/api/v1/health/ready`. Readiness checks database connectivity only.
4. Verify email registration and login, reload a direct tracking URL, quote and create an order, then accept, pick up and deliver it. Confirm capacity returns to its previous value.

For local development run the API on port 4000 and `npm run dev` from frontend. Vite proxies /api when VITE_API_URL is unset. Standalone browser tests need a browser installed separately.

# EduCMS
Needs Node.js 24 and Docker.

1. `docker compose up -d`
2. `cd server && cp .env.example .env` (edit the secret and admin password), then `npm install && npm run admin && npm start`
3. In a second terminal: `cd web && npm install && npm run dev`, then open http://localhost:5173

Roles: register users in the app; the admin promotes them with `PUT /api/users/:id/role` (`{"role":"author"}`).

Included: JWT auth, 4 roles, draft/review/publish workflow, version history and restore, conflict detection,
full-text search, tags, moderated comments, tag-based recommendations, basic stats API.

Not included yet: media upload, live co-editing (Yjs), Redis, multi-language, admin screens for users,
categories and stats, automated tests, production deployment, benchmarks, thesis text.

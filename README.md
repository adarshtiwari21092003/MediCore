# MediCore
Educational hospital operations platform using synthetic data only.

## Stack
- Web: Next.js App Router, React, TypeScript, Tailwind CSS
- Core API: Node.js, Express, TypeScript, PostgreSQL, JWT/RBAC
- Analytics: Python, FastAPI, Pydantic
- Jobs/cache: Redis (reserved for retry-safe background work)
- Delivery: Docker Compose, GitHub Actions, OpenAPI

## Quick start
1. Copy `.env.example` to `.env` and replace the development secrets.
2. Run `docker compose up --build`.
3. Open http://localhost:3000 (web), http://localhost:4000/health (API),
   http://localhost:8001/docs (analytics).
4. The API seeds demo users on startup. Login with `admin@medicore.test` / `DemoPass123!`.
   Other demo accounts: `doctor@medicore.test`, `reception@medicore.test`,
   `patient@medicore.test` with the same password.
5. Never use real patient information or real credentials.

## Local development
- API: `cd apps/api && npm install && npm run dev`
- Web: `cd apps/web && npm install && npm run dev`
- Analytics: `cd services/analytics && python -m venv .venv`, activate it,
  `pip install -r requirements.txt`, then `uvicorn app.main:app --reload --port 8000`
- Database schema is in `infra/db/init/001_schema.sql`.

## Implemented demo workflows
- Login and role-based navigation.
- Patient registration/listing, provider listing, appointment booking/listing,
  encounter creation, prescription and lab order records, billing invoices,
  consent records and audit trail.
- Backend role checks and patient/clinician resource boundaries.
- Analytics endpoints for utilization, wait-time and lab turnaround over supplied
  synthetic records.
- FHIR-shaped export/import adapter examples. External FHIR server and email/SMS
  delivery remain sandbox adapters until credentials and endpoint are configured.

## API
Base path: `/api/v1`. OpenAPI source: `docs/openapi.yaml`.
All list endpoints use `limit` and `offset`. Errors use `{ "error": { "code", "message", "requestId" } }`.
The API creates a request ID for each request and writes audit events for key actions.

## Tests and verification
- API automated tests: `cd apps/api && npm test`
- Analytics tests: `cd services/analytics && pytest`
- Web production build: `cd apps/web && npm run build`
- Web automated tests: Not yet implemented. Running `npm test` currently reports no test files.
## Security and limitations
This is a learning implementation, not a medical device or production hospital system.
It uses synthetic data. Before any real deployment, add a formal threat model, external
security review, legal/privacy review, key rotation, managed secrets, verified backups,
monitoring/alerting, and organization-specific access policies. Demo JWT signing secret
must be replaced. Notifications and FHIR exchange are adapters/stubs unless explicitly
configured. No medical diagnosis or treatment recommendations are generated.



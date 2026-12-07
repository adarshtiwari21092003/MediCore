# Architecture and service boundaries

```mermaid
flowchart LR
  Browser[Next.js UI] -->|JWT REST| API[Express API]
  API --> DB[(PostgreSQL system of record)]
  API --> Redis[(Redis jobs/cache)]
  API --> Analytics[FastAPI analytics]
  API --> FHIR[FHIR sandbox adapter]
  API --> Notify[Email/SMS sandbox adapter]
```

- Express owns authoritative clinical and operational writes.
- PostgreSQL is the system of record for users, patients, providers, appointments,
  encounters, diagnoses, prescriptions, labs, invoices, consents and audit events.
- FastAPI accepts bounded synthetic operational datasets and returns aggregate metrics;
  it does not write clinical records and does not produce diagnoses.
- Redis is provisioned for future retry-safe jobs; no production notification queue is
  claimed as complete in this starter.
- The frontend is a presentation client. Authorization is enforced in Express.

## Key design choices
- UUID primary keys and foreign keys maintain referential integrity.
- Appointment overlap is checked in a transaction while holding a provider-scoped
  advisory transaction lock. A production implementation should also add a PostgreSQL
  exclusion constraint using a range type.
- Audit records are append-only from application routes. Production requires restricted
  database permissions and retention controls.
- JWT demo tokens expire; production should use refresh-token rotation/revocation and
  secure, httpOnly cookies or an equivalent reviewed session design.

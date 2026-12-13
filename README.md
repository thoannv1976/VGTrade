# VGTrade – Vietnam Global Trade Marketplace

**Vietnamese Products – Global Markets.** A multi-tenant cross-border marketplace (B2B wholesale, RFQ,
B2C retail) combined with an education platform where every student team runs one export company.

> Status: **MVP (phases 0–10) deployed as a training environment:** <https://vgtrade-web-799313675725.asia-southeast1.run.app>. Live commerce is disabled.
> Everything shown in the training environment (companies, products, prices, orders) is simulated.

## Stack

Next.js · NestJS · TypeScript · Firebase Auth · Cloud Firestore · Cloud Storage · Google Cloud Run ·
Turborepo · Vitest · GitHub Actions.

## Repository layout

```
apps/web          Next.js web app (marketplace, buyer, seller, education, admin)
apps/api          NestJS REST API (/api/v1, OpenAPI at /api/docs)
packages/         types · permissions (RBAC) · validation (Zod) · shared-utils (money, slug)
firebase/         Firestore & Storage security rules, indexes, seed
tests/security    Security-rules tests (Firebase Emulator)
docs/             PRD, architecture, database, RBAC, API, security, deployment, tasks
```

## Quick start (local, no cloud account needed)

Requirements: Node ≥ 24, pnpm 10, Java 21, firebase-tools.

```bash
pnpm install
pnpm build
pnpm test          # unit + API e2e
pnpm test:rules    # Firestore/Storage rules on the emulator
pnpm emulators     # Auth, Firestore, Storage emulators + UI on :4001
pnpm --filter @vgtrade/api dev   # http://localhost:8081/api/v1/health
pnpm --filter @vgtrade/web dev   # http://localhost:3000
```

## Documentation

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database](docs/DATABASE.md)
- [Roles & permissions](docs/RBAC.md)
- [API](docs/API.md)
- [Security](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md)
- [User guides (Vietnamese)](docs/guides/README.md)
- [Tasks & progress](docs/TASKS.md)

## Security

No secrets are stored in this repository. Report security issues privately to the repository owner.

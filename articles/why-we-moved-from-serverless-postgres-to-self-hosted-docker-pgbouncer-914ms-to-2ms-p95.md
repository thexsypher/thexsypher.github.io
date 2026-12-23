---
title: "Why We Moved from Serverless Postgres to Self-Hosted Docker + PgBouncer (914ms to 2ms p95)"
description: "Where the 914ms actually went, what same-region configuration already fixes, and the exact Docker Compose, PostgreSQL 18, PgBouncer 1.26, and ORM configs we ship."
canonical_url: "https://xsypher.com/article/why-we-moved-from-serverless-postgres-to-self-hosted-docker-pgbouncer-914ms-to-2ms-p95"
published_at: "2026-10-25T04:58:02.892Z"
author: "Tariq Jameel"
category: "Cloud & Infra"
category_slug: "cloud-infra"
tags:
  - "postgresql"
  - "drizzle orm"
  - "database optimization"
  - "backend architecture"
cover_image: "https://pub-cb79a088effc4ad3a3636de153e20b63.r2.dev/xsypher/articles/2026/10/b2074f8e-26d4-4b91-be20-3e7d06651ddc.webp"
---

# Why We Moved from Serverless Postgres to Self-Hosted Docker + PgBouncer (914ms to 2ms p95)

> **Original Publication:** This research was originally published on **[xSypher](https://xsypher.com/article/why-we-moved-from-serverless-postgres-to-self-hosted-docker-pgbouncer-914ms-to-2ms-p95)** on 2026-10-25.

## Executive Summary

Where the 914ms actually went, what same-region configuration already fixes, and the exact Docker Compose, PostgreSQL 18, PgBouncer 1.26, and ORM configs we ship.

---

### Primary Research & Full Investigation
Read the full analysis, verified benchmarks, and interactive system models on **[xSypher: Why We Moved from Serverless Postgres to Self-Hosted Docker + PgBouncer (914ms to 2ms p95)](https://xsypher.com/article/why-we-moved-from-serverless-postgres-to-self-hosted-docker-pgbouncer-914ms-to-2ms-p95)**.

- **Canonical Reference:** [https://xsypher.com/article/why-we-moved-from-serverless-postgres-to-self-hosted-docker-pgbouncer-914ms-to-2ms-p95](https://xsypher.com/article/why-we-moved-from-serverless-postgres-to-self-hosted-docker-pgbouncer-914ms-to-2ms-p95)
- **Editorial Vertical:** [Cloud & Infra](https://xsypher.com/category/cloud-infra)
- **Publisher:** [xSypher Media](https://xsypher.com)

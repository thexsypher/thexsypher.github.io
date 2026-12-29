# xSypher — Open-Source Engineering Portal

Official GitHub Pages companion portal for **[xSypher](https://xsypher.com)** — an independent technical publication and zero-log engineering tools platform covering **AI Systems**, **Cybersecurity**, **Cloud & Infra**, and **Systems**.

- **Portal:** [https://thexsypher.github.io/](https://thexsypher.github.io/)
- **Publication:** [https://xsypher.com](https://xsypher.com)
- **Tools Hub:** [https://xsypher.com/tools](https://xsypher.com/tools)
- **Clearance & Proof:** [https://xsypher.com/clearance](https://xsypher.com/clearance)
- **RSS Feed:** [https://xsypher.com/feed.xml](https://xsypher.com/feed.xml)

## 4 Core Engineering Pillars

- **[AI Systems](https://xsypher.com/category/ai)** — LLM inference architectures, agentic security, evaluation harnesses, and model-serving economics.
- **[Cybersecurity](https://xsypher.com/category/cybersecurity)** — Zero-trust identity, kernel-level defense, cryptographic protocols, and vulnerability research.
- **[Cloud & Infra](https://xsypher.com/category/cloud-infra)** — Distributed data layers, networking edge topology, container orchestration, and resilience engineering.
- **[Systems](https://xsypher.com/category/systems)** — Operating system internals, database engines, transport protocols, and low-latency performance.

## Open-Source Repositories

- **[xSypher-Stream-Zero-Trust-Kernel-log-Telemetry](https://github.com/anwariqbaldawar/xSypher-Stream-Zero-Trust-Kernel-log-Telemetry)** — Kernel-verified runtime defense for AI agent and MCP hosts using eBPF CO-RE telemetry and inline BPF LSM enforcement.
- **[mcp-production-hardening-kit](https://github.com/thexsypher/mcp-production-hardening-kit)** — Production security controls for Model Context Protocol servers: OAuth audience checks, manifest pinning, sandboxing, and default-deny egress.

## Automated Content Sync

`scripts/sync-xsypher-content.mjs` runs via `.github/workflows/sync-xsypher.yml` every 6 hours to fetch verified (`HTTP 200`, non-`noindex`) Tools, Deep Dives, and Breakdowns from `xsypher.com`, update `data/xsypher-index.json`, and rebuild static pre-rendered `index.html`, `sitemap.xml`, `llms.txt`, and `robots.txt`.

```bash
# Sync live content and rebuild static portal
node scripts/sync-xsypher-content.mjs

# Rebuild HTML from cached data/xsypher-index.json (offline)
node scripts/sync-xsypher-content.mjs --build-only
```

## Editorial Governance

- [Newsroom Masthead](https://xsypher.com/authors)
- [Editorial Standards](https://xsypher.com/page/editorial-standards)
- [Corrections Policy](https://xsypher.com/page/corrections)
- [About xSypher](https://xsypher.com/page/about)
- [Contact Desk](https://xsypher.com/page/contact)

© 2026 xSypher Media. Primary canonical origin: [https://xsypher.com](https://xsypher.com).

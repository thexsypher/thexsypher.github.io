#!/usr/bin/env node
/**
 * xSypher GitHub Pages Portal — Automated Sync & Static Broadsheet Builder
 *
 * Zero-dependency Node.js 22 pipeline for https://thexsypher.github.io/
 *
 * 1. Fetches live RSS (/feed.xml) and XML sitemaps (/sitemap/pages.xml,
 *    /sitemap/articles.xml, /sitemap/pulse.xml) from https://xsypher.com.
 * 2. Validates every candidate Tool, Deep Dive, and Breakdown URL:
 *    - HTTP 200 OK
 *    - Neither X-Robots-Tag nor <meta name="robots|googlebot"> contains noindex
 *    - Canonical stays strictly on https://xsypher.com/(tools|article|breakdown)/*
 *    - Rejects private/admin/test/error paths
 * 3. Extracts sanitized metadata, clamps editorial teasers strictly to <= 145 chars,
 *    scrubs exact internal version strings from teasers, deduplicates by canonical URL,
 *    keeps ALL live tools + latest 12 indexed Deep Dives & Breakdowns, and saves
 *    data/xsypher-index.json (preserving last-good snapshot on transient outages).
 * 4. Renders 100% pre-rendered static HTML (index.html), sitemap.xml, llms.txt,
 *    and robots.txt with 1:1 xSypher matte 0px broadsheet design & valid JSON-LD.
 *
 * Flags:
 *   --build-only   Skip network sync; rebuild static outputs from data/xsypher-index.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SITE_URL = (process.env.SITE_URL || "https://xsypher.com").replace(/\/+$/, "");
const PORTAL_URL = "https://thexsypher.github.io";
const MAX_PUBLICATIONS = Math.max(1, Math.min(24, Number(process.env.MAX_PUBLICATIONS) || 12));
const MAX_TEASER_LEN = 145;
const CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.SYNC_CONCURRENCY) || 4));
const TIMEOUT_MS = Math.max(4000, Number(process.env.SYNC_TIMEOUT_MS) || 15000);
const BUILD_ONLY = process.argv.includes("--build-only");

const DATA_DIR = path.join(ROOT, "data");
const INDEX_JSON_PATH = path.join(DATA_DIR, "xsypher-index.json");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const SITEMAP_PATH = path.join(ROOT, "sitemap.xml");
const LLMS_PATH = path.join(ROOT, "llms.txt");
const ROBOTS_PATH = path.join(ROOT, "robots.txt");

// ── Static Institutional Metadata (OPSEC-safe public facts only) ─────────────
const PILLARS = [
  {
    slug: "ai",
    name: "AI Systems",
    href: `${SITE_URL}/category/ai`,
    scope: "LLM inference architectures, agentic security, evaluation harnesses, and model-serving economics.",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" aria-hidden="true"><rect x="7" y="7" width="10" height="10"/><path d="M9 1v3m6-3v3M9 20v3m6-3v3M1 9h3m-3 6h3M20 9h3m-3 6h3"/></svg>`,
  },
  {
    slug: "cybersecurity",
    name: "Cybersecurity",
    href: `${SITE_URL}/category/cybersecurity`,
    scope: "Zero-trust identity, kernel-level defense, cryptographic protocols, and vulnerability research.",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
  },
  {
    slug: "cloud-infra",
    name: "Cloud & Infra",
    href: `${SITE_URL}/category/cloud-infra`,
    scope: "Distributed data layers, networking edge topology, container orchestration, and resilience engineering.",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" aria-hidden="true"><rect x="2" y="3" width="20" height="7"/><rect x="2" y="14" width="20" height="7"/><path d="M6 6.5h.01M6 17.5h.01M10 6.5h8M10 17.5h8"/></svg>`,
  },
  {
    slug: "systems",
    name: "Systems",
    href: `${SITE_URL}/category/systems`,
    scope: "Operating system internals, database engines, transport protocols, and low-latency performance.",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`,
  },
];

const OSS_REPOS = [
  {
    name: "xSypher-Stream-Zero-Trust-Kernel-log-Telemetry",
    label: "Kernel Telemetry & Defense",
    language: "Python · eBPF",
    url: "https://github.com/anwariqbaldawar/xSypher-Stream-Zero-Trust-Kernel-log-Telemetry",
    description: "Kernel-verified runtime defense for AI agent and MCP hosts using eBPF CO-RE telemetry and inline BPF LSM enforcement.",
    articleUrl: `${SITE_URL}/article/xsypher-stream-ebpf-bpf-lsm-kernel-defense-for-ai-agents`,
  },
  {
    name: "mcp-production-hardening-kit",
    label: "MCP Security Controls",
    language: "Security · Policy",
    url: "https://github.com/thexsypher/mcp-production-hardening-kit",
    description: "Production security controls for Model Context Protocol servers: OAuth audience checks, manifest pinning, sandboxing, and default-deny egress.",
    articleUrl: `${SITE_URL}/article/how-to-secure-mcp-servers-and-ai-agents-in-production`,
  },
];

// Official simplified monochrome vector marks (inline paths, zero external hotlinks)
const PUBLIC_STACK = [
  {
    name: "TypeScript",
    role: "Type-Safe Application Layer",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M1.125 0C.502 0 0 .502 0 1.125v21.75C0 23.498.502 24 1.125 24h21.75c.623 0 1.125-.502 1.125-1.125V1.125C24 .502 23.498 0 22.875 0zm17.363 9.75c.612 0 1.154.037 1.627.111a6.38 6.38 0 0 1 1.306.34v2.458a3.95 3.95 0 0 0-.643-.361 5.093 5.093 0 0 0-.717-.26 5.453 5.453 0 0 0-1.426-.2c-.3 0-.573.028-.819.086a2.1 2.1 0 0 0-.623.242c-.17.104-.3.229-.393.374a.888.888 0 0 0-.14.49c0 .196.053.373.156.529.104.156.252.304.443.444s.423.276.696.41c.273.135.582.274.926.416.47.197.892.407 1.266.628.374.222.695.473.963.753.268.279.472.598.614.957.142.359.214.776.214 1.253 0 .657-.125 1.21-.373 1.656a3.033 3.033 0 0 1-1.012 1.085 4.38 4.38 0 0 1-1.487.596c-.566.12-1.163.18-1.79.18a9.916 9.916 0 0 1-1.84-.164 5.544 5.544 0 0 1-1.512-.493v-2.63a5.033 5.033 0 0 0 3.237 1.2c.333 0 .624-.03.872-.09.249-.06.456-.144.623-.25.166-.108.29-.234.373-.38a1.023 1.023 0 0 0-.074-1.089 2.12 2.12 0 0 0-.537-.5 5.597 5.597 0 0 0-.807-.444 27.72 27.72 0 0 0-1.007-.436c-.918-.383-1.602-.852-2.053-1.405-.45-.553-.676-1.222-.676-2.005 0-.614.123-1.141.369-1.582.246-.441.58-.804 1.004-1.089a4.494 4.494 0 0 1 1.47-.629 7.536 7.536 0 0 1 1.77-.201zm-15.113.188h9.563v2.166H9.506v9.646H6.789v-9.646H3.375z"/></svg>`,
  },
  {
    name: "Next.js",
    role: "Hybrid Web Platform",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.665 21.978C16.758 23.255 14.465 24 12 24 5.377 24 0 18.623 0 12S5.377 0 12 0s12 5.377 12 12c0 3.583-1.574 6.801-4.067 9.001L9.219 7.2H7.2v9.596h1.615V9.251l9.85 12.727Zm-3.332-8.533 1.6 2.061V7.2h-1.6v6.245Z"/></svg>`,
  },
  {
    name: "React",
    role: "Interactive UI Runtime",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14.23 12.004a2.236 2.236 0 0 1-2.235 2.236 2.236 2.236 0 0 1-2.236-2.236 2.236 2.236 0 0 1 2.235-2.236 2.236 2.236 0 0 1 2.236 2.236zm2.648-10.69c-1.346 0-3.107.96-4.888 2.622-1.78-1.653-3.542-2.602-4.887-2.602-.41 0-.783.093-1.106.278-1.375.793-1.683 3.264-.973 6.365C1.98 8.917 0 10.42 0 12.004c0 1.59 1.99 3.097 5.043 4.03-.704 3.113-.39 5.588.988 6.38.32.187.69.275 1.102.275 1.345 0 3.107-.96 4.888-2.624 1.78 1.654 3.542 2.603 4.887 2.603.41 0 .783-.09 1.106-.275 1.374-.792 1.683-3.263.973-6.365C22.02 15.096 24 13.59 24 12.004c0-1.59-1.99-3.097-5.043-4.032.704-3.11.39-5.587-.988-6.38-.318-.184-.688-.277-1.092-.278zm-.005 1.09v.006c.225 0 .406.044.558.127.666.382.955 1.835.73 3.704-.054.46-.142.945-.25 1.44-.96-.236-2.006-.417-3.107-.534-.66-.905-1.345-1.727-2.035-2.447 1.592-1.48 3.087-2.292 4.105-2.295zm-9.77.02c1.012 0 2.514.808 4.11 2.28-.686.72-1.37 1.537-2.02 2.442-1.107.117-2.154.298-3.113.538-.112-.49-.195-.964-.254-1.42-.23-1.868.054-3.32.714-3.707.19-.09.4-.127.563-.132zm4.882 3.05c.455.468.91.992 1.36 1.564-.44-.02-.89-.034-1.345-.034-.46 0-.915.01-1.36.034.44-.572.895-1.096 1.345-1.565zM12 8.1c.74 0 1.477.034 2.202.093.406.582.802 1.203 1.183 1.86.372.64.71 1.29 1.018 1.946-.308.655-.646 1.31-1.013 1.95-.38.66-.773 1.288-1.18 1.87-.728.063-1.466.098-2.21.098-.74 0-1.477-.035-2.202-.093-.406-.582-.802-1.204-1.183-1.86-.372-.64-.71-1.29-1.018-1.946.303-.657.646-1.313 1.013-1.954.38-.66.773-1.286 1.18-1.868.728-.064 1.466-.098 2.21-.098zm-3.635.254c-.24.377-.48.763-.704 1.16-.225.39-.435.782-.635 1.174-.265-.656-.49-1.31-.676-1.947.64-.15 1.315-.283 2.015-.386zm7.26 0c.695.103 1.365.23 2.006.387-.18.632-.405 1.282-.66 1.933-.2-.39-.41-.783-.64-1.174-.225-.392-.465-.774-.705-1.146zm3.063.675c.484.15.944.317 1.375.498 1.732.74 2.852 1.708 2.852 2.476-.005.768-1.125 1.74-2.857 2.475-.42.18-.88.342-1.355.493-.28-.958-.646-1.956-1.1-2.98.45-1.017.81-2.01 1.085-2.964zm-13.395.004c.278.96.645 1.957 1.1 2.98-.45 1.017-.812 2.01-1.086 2.964-.484-.15-.944-.318-1.37-.5-1.732-.737-2.852-1.706-2.852-2.474 0-.768 1.12-1.742 2.852-2.476.42-.18.88-.342 1.356-.494zm11.678 4.28c.265.657.49 1.312.676 1.948-.64.157-1.316.29-2.016.39.24-.375.48-.762.705-1.158.225-.39.435-.788.636-1.18zm-9.945.02c.2.392.41.783.64 1.175.23.39.465.772.705 1.143-.695-.102-1.365-.23-2.006-.386.18-.63.406-1.282.66-1.933zM17.92 16.32c.112.493.2.968.254 1.423.23 1.868-.054 3.32-.714 3.708-.147.09-.338.128-.563.128-1.012 0-2.514-.807-4.11-2.28.686-.72 1.37-1.536 2.02-2.44 1.107-.118 2.154-.3 3.113-.54zm-11.83.01c.96.234 2.006.415 3.107.532.66.905 1.345 1.727 2.035 2.446-1.595 1.483-3.092 2.295-4.11 2.295-.22-.005-.406-.05-.553-.132-.666-.38-.955-1.834-.73-3.703.054-.46.142-.944.25-1.438zm4.56.64c.44.02.89.034 1.345.034.46 0 .915-.01 1.36-.034-.44.572-.895 1.095-1.345 1.565-.455-.47-.91-.993-1.36-1.565z"/></svg>`,
  },
  {
    name: "Tailwind CSS",
    role: "Design System Styling",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.001 4.8c-3.2 0-5.2 1.6-6 4.8 1.2-1.6 2.6-2.2 4.2-1.8.913.228 1.565.89 2.288 1.624C13.666 10.618 15.027 12 18.001 12c3.2 0 5.2-1.6 6-4.8-1.2 1.6-2.6 2.2-4.2 1.8-.913-.228-1.565-.89-2.288-1.624C16.337 6.182 14.976 4.8 12.001 4.8zm-6 7.2c-3.2 0-5.2 1.6-6 4.8 1.2-1.6 2.6-2.2 4.2-1.8.913.228 1.565.89 2.288 1.624 1.177 1.194 2.538 2.576 5.512 2.576 3.2 0 5.2-1.6 6-4.8-1.2 1.6-2.6 2.2-4.2 1.8-.913-.228-1.565-.89-2.288-1.624C10.337 13.382 8.976 12 6.001 12z"/></svg>`,
  },
  {
    name: "PostgreSQL",
    role: "Relational Data Store",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.128 0a10.134 10.134 0 0 0-2.755.402l-.091.028a8.952 8.952 0 0 0-3.237-.41C6.235.331 3.748 3.19 3.748 7.515c0 1.49.307 3.046.842 4.442l.014.037c-.01.28-.02.56-.02.838 0 2.553.78 4.94 2.133 6.53.95 1.116 2.255 1.72 3.553 1.72.81 0 1.585-.246 2.248-.687l.076-.053v1.69c0 1.077.887 1.968 1.976 1.968h.05c1.106 0 1.99-.895 1.99-1.994v-1.213l.237-.016c1.563-.107 2.912-.97 3.635-2.313.485-.903.758-1.984.778-3.095.676-.286 1.24-.787 1.554-1.454.517-1.1.335-2.43-.472-3.368.18-.927.27-1.883.27-2.833C22.613 3.005 20.175 0 17.128 0zm-5.94 1.522a7.508 7.508 0 0 1 2.184.294 6.953 6.953 0 0 0-2.094 4.18l-.14.956c-.45-.37-.972-.637-1.566-.776-.59-.138-1.24-.14-1.87-.008-1.19.25-2.165 1.028-2.613 2.043-.363-.84-.542-1.76-.542-2.695 0-3.48 1.93-5.864 6.641-3.994zm5.94-.022c2.15 0 3.985 2.226 3.985 5.214 0 .87-.084 1.74-.247 2.576l-.072.37.276.256c.507.47.624 1.224.286 1.94-.226.48-.65.812-1.186.935l-.553.128-.018.567c-.02.67-.19 1.448-.563 2.14-.503.937-1.42 1.503-2.502 1.577l-.727.05v2.752c0 .27-.218.494-.49.494h-.05c-.266 0-.476-.214-.476-.468v-4.297l-1.132.78c-.553.382-1.22.587-1.894.587-.83 0-1.662-.384-2.408-1.26-1.087-1.277-1.773-3.368-1.773-5.557 0-.29.012-.58.03-.87l.02-.323-.12-.303a7.99 7.99 0 0 1-.468-1.742c.134-.65.565-1.185 1.21-1.442a2.92 2.92 0 0 1 1.797-.08c.675.158 1.26.57 1.65 1.158l.176.265c-.075.595-.083 1.202-.01 1.79.137 1.106.564 2.096 1.225 2.756l1.06-1.062c-.43-.43-.723-1.112-.813-1.87-.096-.762-.01-1.565.245-2.228l.43-1.124a5.495 5.495 0 0 1 2.948-3.09c.61-.242 1.258-.366 1.92-.366z"/></svg>`,
  },
  {
    name: "Redis",
    role: "Low-Latency Caching & Queues",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.01 1.5 1.2 6.13l10.8 4.62 10.8-4.62zm0 8.59L3.63 6.5l-2.43 1.04 10.8 4.63 10.8-4.63-2.43-1.04zm0 4.46L3.63 10.96l-2.43 1.04 10.8 4.63 10.8-4.63-2.43-1.04zm0 4.45L3.63 15.42l-2.43 1.04L12 21.09l10.8-4.63-2.43-1.04z"/></svg>`,
  },
  {
    name: "Cloudflare",
    role: "Global Edge & Security",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.5088 16.8447c.1475-.5068.0908-.9707-.1553-1.3154-.2246-.3164-.6045-.499-1.0615-.5205l-8.6592-.1123a.1559.1559 0 0 1-.1333-.0713c-.0283-.042-.0351-.0986-.021-.1553.0278-.084.1123-.1484.2036-.1562l8.7359-.1123c1.0351-.0489 2.1601-.8868 2.5537-1.9136l.499-1.3013c.0215-.0561.0293-.1128.0147-.168-.5625-2.5463-2.835-4.4453-5.5499-4.4453-2.5039 0-4.6284 1.6177-5.3876 3.8614-.4927-.3658-1.1187-.5625-1.794-.499-1.2026.119-2.1665 1.083-2.2861 2.2856-.0283.31-.0069.6128.0635.894C1.5684 13.171 0 14.7754 0 16.752c0 .1748.0142.3515.0352.5273.0141.083.0844.1475.1689.1475h15.9814c.0909 0 .1758-.0645.2032-.1553l.12-.4268zm2.7568-5.5634c-.0771 0-.1611 0-.2383.0112-.0566 0-.1054.0415-.127.0976l-.3378 1.1744c-.1475.5068-.0918.9707.1543 1.3164.2256.3164.6055.498 1.0625.5195l1.8437.1133c.0557 0 .1055.0263.1329.0703.0283.043.0351.1074.0214.1562-.0283.084-.1132.1485-.204.1553l-1.921.1123c-1.041.0488-2.1582.8867-2.5527 1.914l-.1406.3585c-.0283.0713.0215.1416.0986.1416h6.5977c.0771 0 .1474-.0489.169-.126.1122-.4082.1757-.837.1757-1.2803 0-2.6025-2.125-4.727-4.7344-4.727"/></svg>`,
  },
  {
    name: "Docker",
    role: "Containerized Delivery",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.983 11.078h2.119a.186.186 0 0 0 .186-.185V9.006a.186.186 0 0 0-.186-.186h-2.119a.185.185 0 0 0-.185.185v1.888c0 .102.083.185.185.185m-2.954-5.43h2.118a.186.186 0 0 0 .186-.186V3.574a.186.186 0 0 0-.186-.185h-2.118a.185.185 0 0 0-.185.185v1.888c0 .102.082.185.185.186m0 2.716h2.118a.187.187 0 0 0 .186-.186V6.29a.186.186 0 0 0-.186-.185h-2.118a.185.185 0 0 0-.185.185v1.887c0 .102.082.185.185.186m-2.93 0h2.12a.186.186 0 0 0 .184-.186V6.29a.185.185 0 0 0-.185-.185H8.1a.185.185 0 0 0-.185.185v1.887c0 .102.083.185.185.186m-2.964 0h2.119a.186.186 0 0 0 .185-.186V6.29a.185.185 0 0 0-.185-.185H5.136a.186.186 0 0 0-.186.185v1.887c0 .102.084.185.186.186m5.893 2.715h2.118a.186.186 0 0 0 .186-.185V9.006a.186.186 0 0 0-.186-.186h-2.118a.185.185 0 0 0-.185.185v1.888c0 .102.082.185.185.185m-2.93 0h2.12a.185.185 0 0 0 .184-.185V9.006a.185.185 0 0 0-.184-.186h-2.12a.185.185 0 0 0-.184.185v1.888c0 .102.083.185.185.185m-2.964 0h2.119a.185.185 0 0 0 .185-.185V9.006a.185.185 0 0 0-.184-.186h-2.12a.186.186 0 0 0-.186.186v1.887c0 .102.084.185.186.185m-2.92 0h2.12a.185.185 0 0 0 .184-.185V9.006a.185.185 0 0 0-.184-.186h-2.12a.185.185 0 0 0-.184.185v1.888c0 .102.082.185.185.185M23.763 9.89c-.065-.051-.672-.51-1.954-.51-.338.001-.676.03-1.01.087-.248-1.7-1.653-2.53-1.716-2.566l-.344-.199-.226.327c-.284.438-.49.922-.612 1.43-.23.97-.09 1.882.403 2.661-.595.332-1.55.413-1.744.42H.751a.751.751 0 0 0-.75.748 11.376 11.376 0 0 0 .692 4.062c.545 1.428 1.355 2.48 2.41 3.124 1.18.723 3.1 1.137 5.275 1.137.983.003 1.963-.086 2.93-.266a12.248 12.248 0 0 0 3.823-1.389c.98-.567 1.86-1.288 2.61-2.136 1.252-1.418 1.998-2.997 2.553-4.4h.221c1.372 0 2.215-.549 2.68-1.009.309-.293.55-.65.707-1.046l.098-.288Z"/></svg>`,
  },
  {
    name: "Linux",
    role: "Systems & Kernel Platform",
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.504 0c-.155 0-.315.008-.48.021-4.226.333-3.105 4.807-3.17 6.298-.076 1.092-.3 1.953-1.05 3.02-.885 1.051-2.127 2.75-2.716 4.521-.278.832-.41 1.684-.287 2.489a.424.424 0 0 0-.11.135c-.26.268-.45.6-.663.839-.199.199-.485.267-.797.4-.313.136-.658.269-.864.68-.09.189-.136.394-.132.602 0 .199.027.4.055.536.058.399.116.728.04.97-.249.68-.28 1.145-.106 1.484.174.334.535.47.94.601.81.2 1.91.135 2.774.6.926.466 1.866.67 2.616.47.526-.116.97-.464 1.208-.946.587-.003 1.23-.269 2.26-.334.699-.058 1.574.267 2.577.2.025.134.063.198.114.333l.003.003c.391.778 1.113 1.132 1.884 1.071.771-.06 1.592-.536 2.257-1.306.631-.765 1.683-1.084 2.378-1.503.348-.199.629-.469.649-.853.023-.4-.2-.811-.714-1.376v-.097l-.003-.003c-.17-.2-.25-.535-.338-.926-.085-.401-.182-.786-.492-1.046h-.003c-.059-.054-.123-.067-.188-.135a.357.357 0 0 0-.19-.064c.431-1.278.264-2.55-.173-3.694-.533-1.41-1.465-2.638-2.175-3.483-.796-1.005-1.576-1.957-1.56-3.368.026-2.152.236-6.133-3.544-6.139z"/></svg>`,
  },
  {
    name: "Web Crypto API",
    role: "Browser-Native Cryptography",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true"><rect x="4" y="11" width="16" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1.2" fill="currentColor" stroke="none"/></svg>`,
  },
];

// Official xSypher 4-pixel geometric logo mark (from components/common/Logo.tsx)
const XSYPHER_MARK_SVG = `<svg viewBox="0.85 0.85 24.78 24.78" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="24" height="24">
  <rect x="1" y="1" width="10" height="10" fill="currentColor"/>
  <rect x="15" y="1" width="10" height="10" fill="currentColor" opacity="0.35"/>
  <rect x="1" y="15" width="10" height="10" fill="currentColor" opacity="0.35"/>
  <path d="M15.5 15.5 24.5 24.5M24.5 15.5l-9 9" stroke="#DC2626" stroke-width="3.2" stroke-linecap="square"/>
</svg>`;

// ── Utilities ────────────────────────────────────────────────────────────────
function log(msg) {
  console.log(`[sync-xsypher] ${msg}`);
}
function warn(msg) {
  console.warn(`[sync-xsypher:warn] ${msg}`);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeEntities(value) {
  return String(value ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function stripTags(value) {
  return decodeEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * OPSEC scrubber + clean <= 145 char word-boundary editorial teaser.
 * Removes exact internal version tokens from portal snippets while keeping
 * canonical titles/links pointing directly to xsypher.com.
 */
function sanitizeTeaser(raw) {
  const scrubbed = stripTags(raw)
    .replace(/\bPostgreSQL\s+\d+(?:\.\d+)?\b/gi, "PostgreSQL")
    .replace(/\bPgBouncer\s+\d+(?:\.\d+)?\b/gi, "PgBouncer")
    .replace(/\bNext\.js\s+\d+(?:\.\d+)?\b/gi, "Next.js")
    .replace(/\bDrizzle(?:\s+ORM)?\s+\d+(?:\.\d+)?\b/gi, "Drizzle ORM")
    .replace(/\bTipTap\s+\d+(?:\.\d+)?\b/gi, "TipTap")
    .replace(/\bBullMQ\s+\d+(?:\.\d+)?\b/gi, "BullMQ")
    .replace(/\bRedis\s+\d+(?:\.\d+)?\b/gi, "Redis")
    .replace(/\bdocker-compose\.prod\.yml\b/gi, "container configuration")
    .replace(/\bpackage\.json\b/gi, "manifest")
    .replace(/\blib\/[a-z0-9_/-]+\.ts\b/gi, "internal module")
    .replace(/\bBenchmarkLeaderboard\b/g, "benchmark leaderboard")
    .replace(/\bunstable_cache\b/g, "tagged caching")
    .replace(/\s+/g, " ")
    .trim();

  if (scrubbed.length <= MAX_TEASER_LEN) return scrubbed;
  const sliced = scrubbed.slice(0, MAX_TEASER_LEN - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > 90 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,;:.\-–—\s]+$/, "")}…`;
}

function cleanTitle(raw) {
  return stripTags(raw)
    .replace(/\s*[|–—-]\s*xSypher(?:\s+Media)?$/i, "")
    .replace(/\s*\(Zero-Log,\s*Client-Side\)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function mapPillar(raw, urlPath = "") {
  const s = `${raw || ""} ${urlPath}`.toLowerCase();
  if (/cyber|security|zero-trust|mcp|tls|ebpf|bpf|cra|edr|mdr|auth|jwt|crypto|cve|exploit/.test(s)) {
    return { name: "Cybersecurity", slug: "cybersecurity" };
  }
  if (/\bai\b|llm|agent|model|inference|neural|hallucinat|chatbot|prompt|claude|openai|gemini/.test(s)) {
    return { name: "AI Systems", slug: "ai" };
  }
  if (/cloud|infra|docker|kubernetes|k8s|edge|serverless|cdn|pgbouncer|postgres|migration|saas|api/.test(s)) {
    return { name: "Cloud & Infra", slug: "cloud-infra" };
  }
  return { name: "Systems", slug: "systems" };
}

function isDisallowedPath(pathname) {
  return /^\/(admin|api|account|login|search|unsubscribe|draft|preview|_next)(\/|$)/i.test(pathname);
}

function isValidImageUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(decodeEntities(raw).trim(), SITE_URL);
    if (!["https:", "http:"].includes(u.protocol)) return null;
    const lower = u.href.toLowerCase();
    if (/homenest|movers|placeholder-cover|dummy-image|sample-image|lorem-ipsum|\.svgz?(\?|$)/.test(lower)) {
      return null;
    }
    return u.href;
  } catch {
    return null;
  }
}

function extractMeta(html, attr, value) {
  const esc = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+${attr}=["']${esc}["'][^>]+content=["']([^"']+)["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attr}=["']${esc}["'][^>]*>`, "i"),
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m?.[1]) return decodeEntities(m[1]).trim();
  }
  return null;
}

function extractJsonLdNodes(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (Array.isArray(parsed)) out.push(...parsed);
      else if (Array.isArray(parsed?.["@graph"])) out.push(...parsed["@graph"]);
      else if (parsed && typeof parsed === "object") out.push(parsed);
    } catch {
      // ignore malformed JSON-LD block
    }
  }
  return out;
}

async function fetchWithTimeout(url, accept = "*/*") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "xSypher-GitHubPages-Sync/3.0 (+https://thexsypher.github.io/)",
        Accept: accept,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeCandidateUrl(rawUrl) {
  try {
    const u = new URL(rawUrl.trim(), SITE_URL);
    if (u.origin !== SITE_URL) return null;
    if (isDisallowedPath(u.pathname)) return null;
    const cleanPath = u.pathname.replace(/\/+$/, "");
    if (/^\/tools\/[a-z0-9-]+$/i.test(cleanPath)) {
      return { url: `${SITE_URL}${cleanPath}`, type: "tool" };
    }
    if (/^\/article\/[a-z0-9-]+$/i.test(cleanPath)) {
      return { url: `${SITE_URL}${cleanPath}`, type: "deep-dive" };
    }
    if (/^\/breakdown\/[a-z0-9-]+$/i.test(cleanPath)) {
      return { url: `${SITE_URL}${cleanPath}`, type: "breakdown" };
    }
    return null;
  } catch {
    return null;
  }
}

// ── Discovery: RSS + Sitemaps ────────────────────────────────────────────────
async function discoverCandidates() {
  const map = new Map(); // canonicalUrl -> seed metadata
  const add = (seed) => {
    const norm = normalizeCandidateUrl(seed.url);
    if (!norm) return;
    const prev = map.get(norm.url);
    map.set(norm.url, {
      url: norm.url,
      type: norm.type,
      title: prev?.title || seed.title || "",
      summary: prev?.summary || seed.summary || "",
      pubDate: prev?.pubDate || seed.pubDate || null,
      pillarHint: prev?.pillarHint || seed.pillarHint || "",
      image: prev?.image || seed.image || null,
    });
  };

  // 1. RSS feed (/feed.xml)
  try {
    const res = await fetchWithTimeout(`${SITE_URL}/feed.xml`, "application/rss+xml, application/xml, text/xml");
    if (res.ok) {
      const xml = await res.text();
      const itemRe = /<item>([\s\S]*?)<\/item>/gi;
      let m;
      while ((m = itemRe.exec(xml)) !== null) {
        const block = m[1];
        const tag = (t) => {
          const r = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${t}>`, "i").exec(block);
          return r ? decodeEntities(r[1]).trim() : "";
        };
        const media = /<media:(?:content|thumbnail)[^>]+url=["']([^"']+)["']/i.exec(block)?.[1] || "";
        const link = tag("link") || tag("guid");
        const pub = tag("pubDate");
        add({
          url: link,
          title: stripTags(tag("title")),
          summary: stripTags(tag("description")),
          pubDate: pub ? new Date(pub) : null,
          pillarHint: stripTags(tag("category")),
          image: isValidImageUrl(media),
        });
      }
      log(`RSS discovered ${map.size} candidates.`);
    } else {
      warn(`RSS feed returned HTTP ${res.status}`);
    }
  } catch (err) {
    warn(`RSS fetch failed: ${err.message}`);
  }

  // 2. Sitemaps (/sitemap/pages.xml, /sitemap/articles.xml, /sitemap/pulse.xml)
  const sitemaps = [
    `${SITE_URL}/sitemap/pages.xml`,
    `${SITE_URL}/sitemap/articles.xml`,
    `${SITE_URL}/sitemap/pulse.xml`,
  ];
  for (const sm of sitemaps) {
    try {
      const res = await fetchWithTimeout(sm, "application/xml, text/xml");
      if (!res.ok) {
        warn(`Sitemap ${sm} returned HTTP ${res.status}`);
        continue;
      }
      const xml = await res.text();
      const urlRe = /<url>([\s\S]*?)<\/url>/gi;
      let m;
      while ((m = urlRe.exec(xml)) !== null) {
        const block = m[1];
        const loc = /<loc>([\s\S]*?)<\/loc>/i.exec(block)?.[1];
        if (!loc) continue;
        const lastmod = /<lastmod>([\s\S]*?)<\/lastmod>/i.exec(block)?.[1];
        const newsDate = /<news:publication_date>([\s\S]*?)<\/news:publication_date>/i.exec(block)?.[1];
        const imgLoc = /<image:loc>([\s\S]*?)<\/image:loc>/i.exec(block)?.[1];
        const newsTitle = /<news:title>([\s\S]*?)<\/news:title>/i.exec(block)?.[1];
        add({
          url: decodeEntities(loc),
          title: newsTitle ? stripTags(newsTitle) : "",
          pubDate: newsDate || lastmod ? new Date(decodeEntities(newsDate || lastmod).trim()) : null,
          image: isValidImageUrl(imgLoc),
        });
      }
    } catch (err) {
      warn(`Sitemap fetch failed (${sm}): ${err.message}`);
    }
  }

  log(`Total unique candidates (RSS + sitemaps): ${map.size}`);
  return [...map.values()];
}

async function verifyAndEnrich(seed) {
  try {
    const res = await fetchWithTimeout(seed.url, "text/html,application/xhtml+xml");
    if (res.status !== 200) {
      warn(`DROP (${res.status}): ${seed.url}`);
      return null;
    }

    const xRobots = (res.headers.get("x-robots-tag") || "").toLowerCase();
    if (xRobots.includes("noindex")) {
      warn(`DROP (X-Robots-Tag noindex): ${seed.url}`);
      return null;
    }

    const finalNorm = normalizeCandidateUrl(res.url || seed.url);
    if (!finalNorm) {
      warn(`DROP (non-canonical redirect ${res.url}): ${seed.url}`);
      return null;
    }

    const html = await res.text();
    const robots = (extractMeta(html, "name", "robots") || "").toLowerCase();
    const googlebot = (extractMeta(html, "name", "googlebot") || "").toLowerCase();
    if (robots.includes("noindex") || googlebot.includes("noindex")) {
      warn(`DROP (meta noindex): ${finalNorm.url}`);
      return null;
    }

    // Confirm self-canonical stays inside allowed public routes
    const canonHref = /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["'][^>]*>/i.exec(html)?.[1];
    const canonicalUrl = canonHref
      ? normalizeCandidateUrl(decodeEntities(canonHref))?.url || finalNorm.url
      : finalNorm.url;

    const nodes = extractJsonLdNodes(html);
    const articleNode = nodes.find((n) => {
      const t = Array.isArray(n?.["@type"]) ? n["@type"] : [n?.["@type"]];
      return t.some((x) => ["NewsArticle", "BlogPosting", "TechArticle", "Article", "SoftwareApplication"].includes(x));
    });

    const htmlTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "";
    const rawTitle =
      (typeof articleNode?.headline === "string" ? articleNode.headline : "") ||
      (typeof articleNode?.name === "string" ? articleNode.name : "") ||
      seed.title ||
      extractMeta(html, "property", "og:title") ||
      htmlTitle;
    const title = cleanTitle(rawTitle);
    if (!title) return null;

    const rawDesc =
      seed.summary ||
      (typeof articleNode?.description === "string" ? articleNode.description : "") ||
      extractMeta(html, "name", "description") ||
      extractMeta(html, "property", "og:description") ||
      "";
    const summary = sanitizeTeaser(rawDesc);

    let ldImg = null;
    if (articleNode?.image) {
      const node = Array.isArray(articleNode.image) ? articleNode.image[0] : articleNode.image;
      ldImg = typeof node === "string" ? node : node?.url;
    }
    const ogImg =
      extractMeta(html, "property", "og:image") ||
      extractMeta(html, "name", "twitter:image");
    const image =
      isValidImageUrl(seed.image) ||
      isValidImageUrl(ldImg) ||
      isValidImageUrl(ogImg) ||
      null;

    const dateRaw =
      extractMeta(html, "property", "article:published_time") ||
      articleNode?.datePublished ||
      articleNode?.dateModified ||
      (seed.pubDate && !Number.isNaN(seed.pubDate.getTime()) ? seed.pubDate.toISOString() : null);
    const parsedDate = dateRaw ? new Date(dateRaw) : null;
    const publishedAt = parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toISOString()
      : new Date().toISOString();

    const sectionRaw =
      seed.pillarHint ||
      extractMeta(html, "property", "article:section") ||
      (typeof articleNode?.articleSection === "string" ? articleNode.articleSection : "") ||
      "";
    const pillar = mapPillar(`${sectionRaw} ${title}`, canonicalUrl);

    if (finalNorm.type === "tool") {
      const features = Array.isArray(articleNode?.featureList)
        ? articleNode.featureList.map((f) => sanitizeTeaser(f).slice(0, 32)).filter(Boolean).slice(0, 4)
        : ["Web Crypto API", "Zero Network Calls", "Client-Side RAM", "Offline Ready"];
      return {
        type: "tool",
        title: title.replace(/^xSypher\s+/i, ""),
        canonicalUrl,
        category: sectionRaw && sectionRaw.length < 28 ? sectionRaw : "Security & Auth",
        badge: "ZERO-LOG",
        summary: summary || "Client-side engineering utility executing strictly inside local browser memory.",
        capabilities: features,
        image,
        publishedAt,
      };
    }

    return {
      type: finalNorm.type,
      title,
      canonicalUrl,
      pillar: pillar.name,
      pillarSlug: pillar.slug,
      summary: summary || "Read the full technical analysis directly on xSypher.",
      image,
      publishedAt,
    };
  } catch (err) {
    warn(`DROP (fetch error): ${seed.url} — ${err.message}`);
    return null;
  }
}

async function runPool(items, fn) {
  const results = new Array(items.length).fill(null);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  return results.filter(Boolean);
}

function readExistingSnapshot() {
  if (!fs.existsSync(INDEX_JSON_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(INDEX_JSON_PATH, "utf8"));
  } catch {
    return null;
  }
}

// ── Static Renderers ─────────────────────────────────────────────────────────
function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function renderToolsSection(tools) {
  if (!tools.length) {
    return `      <div class="card card-padded">
        <p class="muted">Live engineering tools are published at <a href="${SITE_URL}/tools" class="text-link">xsypher.com/tools →</a></p>
      </div>`;
  }

  if (tools.length === 1) {
    const t = tools[0];
    const url = escapeHtml(t.canonicalUrl);
    const name = escapeHtml(t.title);
    const summary = escapeHtml(t.summary);
    const cat = escapeHtml(t.category || "Security & Auth");
    const caps = (t.capabilities || []).slice(0, 4);
    return `      <article class="tool-flagship">
        <a href="${url}" class="tool-banner" aria-label="Launch ${name} on xSypher.com">
          <div class="tool-banner-top">
            <span class="mono-kicker">${cat}</span>
            <span class="status-pill"><i class="dot-ok" aria-hidden="true"></i>ZERO-LOG</span>
          </div>
          <div class="tool-terminal" aria-hidden="true">
            <div class="term-row"><span class="term-key">RUNTIME</span><span>Web Crypto API · Browser RAM</span></div>
            <div class="term-row"><span class="term-key">EGRESS</span><span class="term-ok">0 BYTES SENT · OFFLINE SAFE</span></div>
            <div class="term-row"><span class="term-key">STORAGE</span><span>Zero Cookies · Zero LocalStorage</span></div>
            <div class="term-row"><span class="term-key">ORIGIN</span><span>${escapeHtml(new URL(t.canonicalUrl).pathname)}</span></div>
          </div>
        </a>
        <div class="tool-info">
          <div>
            <div class="meta-row">
              <span class="mono-kicker">${cat}</span>
              <span class="meta-muted">CLIENT-SIDE UTILITY</span>
            </div>
            <h3 class="card-title-lg"><a href="${url}">${name}</a></h3>
            <p class="card-copy">${summary}</p>
            ${caps.length ? `<ul class="chip-list" aria-label="Tool capabilities">${caps.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}</ul>` : ""}
          </div>
          <div class="tool-actions">
            <a href="${url}" class="btn-primary">Launch on xSypher.com <span aria-hidden="true">→</span></a>
            <span class="meta-muted">0 B OUTBOUND</span>
          </div>
        </div>
      </article>`;
  }

  return `      <div class="grid-tools">
        ${tools
          .map((t) => {
            const url = escapeHtml(t.canonicalUrl);
            const name = escapeHtml(t.title);
            return `<article class="tool-card">
          <a href="${url}" class="tool-card-top">
            <span class="mono-kicker">${escapeHtml(t.category || "Engineering Tool")}</span>
            <span class="status-pill"><i class="dot-ok" aria-hidden="true"></i>ZERO-LOG</span>
          </a>
          <div class="tool-card-body">
            <h3 class="card-title"><a href="${url}">${name}</a></h3>
            <p class="card-copy-sm">${escapeHtml(t.summary)}</p>
          </div>
          <div class="card-foot">
            <a href="${url}" class="card-link">Launch on xSypher.com <span aria-hidden="true">→</span></a>
            <span class="meta-muted">RAM ONLY</span>
          </div>
        </article>`;
          })
          .join("\n        ")}
      </div>`;
}

function renderPublicationsGrid(publications) {
  return publications
    .map((p) => {
      const url = escapeHtml(p.canonicalUrl);
      const title = escapeHtml(p.title);
      const summary = escapeHtml(p.summary);
      const pillar = escapeHtml(p.pillar || "Systems");
      const kindLabel = p.type === "breakdown" ? "BREAKDOWN" : "DEEP DIVE";
      const dateStr = escapeHtml(formatDate(p.publishedAt));
      const dateIso = escapeHtml(p.publishedAt);
      const media = p.image
        ? `<img src="${escapeHtml(p.image)}" alt="${title}" loading="lazy" decoding="async" width="640" height="360">`
        : `<div class="cover-fallback" aria-hidden="true"><span class="mono-kicker">${kindLabel}</span><span class="cover-fallback-pillar">${pillar}</span></div>`;

      return `        <article class="pub-card" data-kind="${escapeHtml(p.type)}">
          <a href="${url}" class="pub-media" aria-label="${title}">
            ${media}
            <span class="pub-badge">${kindLabel}</span>
          </a>
          <div class="pub-body">
            <div class="meta-row">
              <a href="${SITE_URL}/category/${escapeHtml(p.pillarSlug || "systems")}" class="mono-kicker">${pillar}</a>
              <time class="meta-muted" datetime="${dateIso}">${dateStr}</time>
            </div>
            <h3 class="card-title"><a href="${url}">${title}</a></h3>
            <p class="card-copy-sm">${summary}</p>
            <div class="card-foot">
              <a href="${url}" class="card-link">Read on xSypher.com <span aria-hidden="true">→</span></a>
              <span class="meta-muted">xsypher.com</span>
            </div>
          </div>
        </article>`;
    })
    .join("\n");
}

function buildJsonLd(snapshot) {
  const org = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: "xSypher",
    url: SITE_URL,
    logo: `${SITE_URL}/xsypher-logo-full.png`,
    description:
      "Independent technical publication and zero-log engineering tools platform covering AI Systems, Cybersecurity, Cloud & Infrastructure, and Systems Engineering.",
    knowsAbout: [
      "AI Systems",
      "Cybersecurity",
      "Cloud & Infrastructure",
      "Systems Engineering",
      "Zero-Log Client-Side Engineering Tools",
      "Web Crypto API Security Utilities",
    ],
    founder: {
      "@type": "Person",
      name: "Anwar Iqbal Dawar",
      url: `${SITE_URL}/author/anwar-iqbal-dawar`,
    },
    publishingPrinciples: `${SITE_URL}/page/editorial-standards`,
    correctionsPolicy: `${SITE_URL}/page/corrections`,
    sameAs: [
      `${PORTAL_URL}/`,
      "https://github.com/thexsypher",
      "https://x.com/ThexSypher",
      "https://www.linkedin.com/company/xsypher/",
      "https://mastodon.social/@thexsypher",
      "https://bsky.app/profile/thexsypher.bsky.social",
    ],
  };

  const items = [...snapshot.tools, ...snapshot.publications];
  const collection = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${PORTAL_URL}/#collection`,
    name: "xSypher — Open-Source Portal, Engineering Tools & Research Index",
    url: `${PORTAL_URL}/`,
    dateModified: snapshot.generatedAt,
    isPartOf: { "@id": `${SITE_URL}/#website` },
    publisher: { "@id": `${SITE_URL}/#organization` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((item, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: item.title,
        url: item.canonicalUrl,
        description: item.summary,
      })),
    },
  };

  return { org, collection };
}

function renderHtml(snapshot) {
  const { org, collection } = buildJsonLd(snapshot);
  const syncedDate = formatDate(snapshot.generatedAt) || "Updated automatically";
  const safeJson = (obj) => JSON.stringify(obj, null, 2).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0A0A0A">
<title>xSypher — Open-Source Portal, Zero-Log Tools &amp; Engineering Research</title>
<meta name="description" content="Official GitHub engineering portal for xSypher (xsypher.com): auto-synced zero-log Web Crypto tools, systems research, breakdowns, and open-source defense repositories.">
<link rel="canonical" href="${PORTAL_URL}/">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<meta name="googlebot" content="index, follow, max-image-preview:large, max-snippet:-1">
<meta name="author" content="xSypher Media">
<meta property="og:type" content="website">
<meta property="og:site_name" content="xSypher">
<meta property="og:title" content="xSypher — Open-Source Portal, Zero-Log Tools &amp; Engineering Research">
<meta property="og:description" content="Auto-synced index of xSypher's zero-log engineering tools, primary-source Deep Dives, Breakdowns, and open-source defense repositories.">
<meta property="og:url" content="${PORTAL_URL}/">
<meta property="og:image" content="${SITE_URL}/og-fallback.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@ThexSypher">
<meta name="twitter:title" content="xSypher — Open-Source Portal, Zero-Log Tools &amp; Engineering Research">
<meta name="twitter:description" content="Official xSypher GitHub portal featuring auto-synced engineering tools, Deep Dives, Breakdowns, and open-source repositories.">
<meta name="twitter:image" content="${SITE_URL}/og-fallback.png">
<link rel="alternate" type="application/rss+xml" title="xSypher RSS Feed" href="${SITE_URL}/feed.xml">
<link rel="icon" href="${SITE_URL}/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script>
(function(){try{var t=localStorage.getItem("xsypher-portal-theme");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);}else if(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches){document.documentElement.setAttribute("data-theme","light");}}catch(e){}})();
</script>
<script type="application/ld+json">
${safeJson(org)}
</script>
<script type="application/ld+json">
${safeJson(collection)}
</script>
<style>
:root{
  --bg:#FFFFFF;--surface:#F6F6F7;--surface-hover:#EFEFF1;--border:#E4E4E7;--border-strong:#D4D4D8;
  --ink:#0A0A0A;--muted:#52525B;--accent:#DC2626;--accent-text:#B91C1C;--accent-hover:#B91C1C;
  --ok:#047857;--ok-bg:#F6F6F7;--font-sans:"Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  --font-mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1280px;
}
html[data-theme="dark"]{
  --bg:#0A0A0A;--surface:#111113;--surface-hover:#161619;--border:#202024;--border-strong:#2F2F35;
  --ink:#FAFAFA;--muted:#A1A1AA;--accent:#DC2626;--accent-text:#EF4444;--accent-hover:#B91C1C;
  --ok:#34D399;--ok-bg:#141417;
}
*,*::before,*::after{box-sizing:border-box;border-radius:0}
html{scroll-behavior:smooth;background:var(--bg);color:var(--ink)}
body{margin:0;font-family:var(--font-sans);background:var(--bg);color:var(--ink);line-height:1.55;-webkit-font-smoothing:antialiased;overflow-x:hidden}
a{color:inherit;text-decoration:none}
img{display:block;max-width:100%}
.skip{position:absolute;left:-9999px;top:0;background:var(--accent);color:#fff;padding:10px 14px;font-family:var(--font-mono);font-size:12px;font-weight:700;z-index:100}
.skip:focus{left:12px;top:12px}
.wrap{max-width:var(--wrap);margin:0 auto;padding:0 16px}
@media(min-width:640px){.wrap{padding:0 24px}}

/* Header */
.site-head{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid var(--border)}
.head-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:60px}
.brand{display:inline-flex;align-items:center;gap:10px;min-width:0}
.brand-text{display:flex;flex-direction:column;min-width:0}
.brand-word{font-size:18px;font-weight:800;letter-spacing:-.04em;line-height:1}
.brand-word .bx{color:var(--accent)}
.brand-sub{font-family:var(--font-mono);font-size:9px;font-weight:600;letter-spacing:.12em;color:var(--muted);text-transform:uppercase;margin-top:3px;white-space:nowrap}
.head-nav{display:none;align-items:center;gap:22px}
@media(min-width:960px){.head-nav{display:flex}}
.head-nav a{font-family:var(--font-mono);font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);transition:color 140ms}
.head-nav a:hover{color:var(--ink)}
.head-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
.btn-theme{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 10px;border:1px solid var(--border);background:var(--surface);color:var(--ink);font-family:var(--font-mono);font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;transition:border-color 140ms}
.btn-theme:hover{border-color:var(--ink)}
.btn-primary{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 14px;background:var(--accent);color:#FFFFFF;font-family:var(--font-mono);font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;white-space:nowrap;border:1px solid var(--accent);transition:background 140ms}
.btn-primary:hover{background:var(--accent-hover);border-color:var(--accent-hover)}
.btn-menu{display:inline-flex;align-items:center;justify-content:center;height:36px;width:36px;border:1px solid var(--border);background:var(--surface);color:var(--ink);cursor:pointer}
@media(min-width:960px){.btn-menu{display:none}}
.head-cta-desk{display:none}
@media(min-width:640px){.head-cta-desk{display:inline-flex}}
.mobile-nav{display:none;border-top:1px solid var(--border);background:var(--surface);padding:12px 16px}
.mobile-nav.open{display:flex;flex-direction:column;gap:8px}
.mobile-nav a{font-family:var(--font-mono);font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;padding:8px 0;border-bottom:1px solid var(--border)}
.mobile-nav a:last-child{border-bottom:0}

/* Shared typography & section headers */
.mono-kicker{font-family:var(--font-mono);font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--accent-text)}
.meta-muted{font-family:var(--font-mono);font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.meta-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.text-link{color:var(--accent-text);border-bottom:1px solid currentColor}
.section{padding:44px 0;border-bottom:1px solid var(--border)}
.sec-head{display:flex;flex-direction:column;gap:12px;padding-bottom:16px;border-bottom:1px solid var(--border);margin-bottom:20px}
@media(min-width:640px){.sec-head{flex-direction:row;align-items:flex-end;justify-content:space-between}}
.sec-title{margin:6px 0 0;font-size:24px;font-weight:700;letter-spacing:-.025em;line-height:1.15}
.sec-link{font-family:var(--font-mono);font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--ink);white-space:nowrap}
.sec-link:hover{color:var(--accent-text)}

/* Hero */
.hero{padding:44px 0 36px;border-bottom:1px solid var(--border)}
@media(min-width:768px){.hero{padding:64px 0 48px}}
.hero h1{margin:12px 0 16px;max-width:22ch;font-size:clamp(30px,4.8vw,52px);font-weight:800;line-height:1.06;letter-spacing:-.035em}
.hero-lead{margin:0;max-width:68ch;font-size:15.5px;line-height:1.65;color:var(--muted)}
.hero-lead a{color:var(--ink);font-weight:600;border-bottom:1px solid var(--border-strong);transition:border-color 140ms,color 140ms}
.hero-lead a:hover{color:var(--accent-text);border-color:var(--accent-text)}
.hero-cta-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}
.btn-secondary{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 14px;border:1px solid var(--border-strong);background:transparent;color:var(--ink);font-family:var(--font-mono);font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;transition:border-color 140ms}
.btn-secondary:hover{border-color:var(--ink)}
.telemetry{margin-top:32px;display:grid;grid-template-columns:repeat(2,1fr);border:1px solid var(--border);background:var(--surface)}
@media(min-width:768px){.telemetry{grid-template-columns:repeat(4,1fr)}}
.telemetry-cell{padding:14px 16px;border-right:1px solid var(--border);border-bottom:1px solid var(--border)}
@media(max-width:767px){.telemetry-cell:nth-child(2n){border-right:0}.telemetry-cell:nth-last-child(-n+2){border-bottom:0}}
@media(min-width:768px){.telemetry-cell{border-bottom:0}.telemetry-cell:last-child{border-right:0}}
.telemetry-cell dt{font-family:var(--font-mono);font-size:9.5px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.telemetry-cell dd{margin:4px 0 0;font-family:var(--font-mono);font-size:12px;font-weight:700;letter-spacing:.04em;color:var(--ink)}

/* Tools */
.status-pill{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border-strong);background:var(--ok-bg);color:var(--ok);padding:2px 7px;font-family:var(--font-mono);font-size:9.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.dot-ok{display:inline-block;width:6px;height:6px;background:var(--ok)}
.tool-flagship{display:grid;grid-template-columns:1fr;border:1px solid var(--border);background:var(--surface)}
@media(min-width:960px){.tool-flagship{grid-template-columns:7fr 5fr}}
.tool-banner{display:flex;flex-direction:column;justify-content:space-between;gap:20px;padding:24px;background:var(--bg);border-bottom:1px solid var(--border);transition:background 140ms}
@media(min-width:960px){.tool-banner{border-bottom:0;border-right:1px solid var(--border)}}
.tool-banner:hover{background:var(--surface-hover)}
.tool-banner-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.tool-terminal{border:1px solid var(--border);background:var(--surface);padding:14px 16px;font-family:var(--font-mono);font-size:11.5px;display:flex;flex-direction:column;gap:8px}
.term-row{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;border-bottom:1px solid var(--border);padding-bottom:7px}
.term-row:last-child{border-bottom:0;padding-bottom:0}
.term-key{color:var(--muted);font-weight:600;letter-spacing:.08em}
.term-ok{color:var(--ok);font-weight:700}
.tool-info{display:flex;flex-direction:column;justify-content:space-between;gap:20px;padding:24px}
.card-title-lg{margin:10px 0 8px;font-size:24px;font-weight:700;letter-spacing:-.025em;line-height:1.2}
.card-title-lg a:hover,.card-title a:hover{color:var(--accent-text)}
.card-title{margin:8px 0 8px;font-size:16.5px;font-weight:700;letter-spacing:-.015em;line-height:1.3}
.card-copy{margin:0;font-size:14px;color:var(--muted);line-height:1.6}
.card-copy-sm{margin:0;font-size:13px;color:var(--muted);line-height:1.55;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.chip-list{list-style:none;margin:16px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.chip-list li{border:1px solid var(--border);background:var(--bg);padding:4px 8px;font-family:var(--font-mono);font-size:10px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}
.tool-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:16px;border-top:1px solid var(--border)}
.grid-tools{display:grid;grid-template-columns:1fr;gap:16px}
@media(min-width:768px){.grid-tools{grid-template-columns:repeat(2,1fr)}}
@media(min-width:1024px){.grid-tools{grid-template-columns:repeat(3,1fr)}}
.tool-card{display:flex;flex-direction:column;justify-content:space-between;border:1px solid var(--border);background:var(--surface);transition:border-color 140ms}
.tool-card:hover{border-color:var(--ink)}
.tool-card-top{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--border);background:var(--bg)}
.tool-card-body{padding:16px;flex:1}

/* Publications filter tabs & grid */
.filter-bar{display:flex;align-items:center;gap:18px;border-bottom:1px solid var(--border);margin-bottom:20px;overflow-x:auto}
.filter-tab{background:transparent;border:0;border-bottom:2px solid transparent;padding:8px 0;margin-bottom:-1px;font-family:var(--font-mono);font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);cursor:pointer;white-space:nowrap}
.filter-tab[aria-selected="true"]{color:var(--ink);border-bottom-color:var(--accent)}
.filter-tab:hover{color:var(--ink)}
.pub-grid{display:grid;grid-template-columns:1fr;gap:16px}
@media(min-width:768px){.pub-grid{grid-template-columns:repeat(2,1fr)}}
@media(min-width:1024px){.pub-grid{grid-template-columns:repeat(3,1fr)}}
.pub-card{display:flex;flex-direction:column;border:1px solid var(--border);background:var(--bg);transition:border-color 140ms}
.pub-card:hover{border-color:var(--ink)}
.pub-card[hidden]{display:none}
.pub-media{position:relative;display:block;aspect-ratio:16/9;overflow:hidden;border-bottom:1px solid var(--border);background:var(--surface)}
.pub-media img{width:100%;height:100%;object-fit:cover;transition:transform 260ms ease}
.pub-card:hover .pub-media img{transform:scale(1.03)}
.cover-fallback{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:100%;height:100%;background:var(--surface);padding:16px;text-align:center}
.cover-fallback-pillar{font-size:18px;font-weight:700;letter-spacing:-.02em;color:var(--ink)}
.pub-badge{position:absolute;top:10px;left:10px;background:#0A0A0A;color:#FAFAFA;border:1px solid #2F2F35;padding:3px 7px;font-family:var(--font-mono);font-size:9.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
.pub-body{display:flex;flex-direction:column;flex:1;padding:16px;gap:4px}
.card-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:auto;padding:12px 16px;border-top:1px solid var(--border)}
.pub-body .card-foot{padding:12px 0 0;margin-top:14px}
.card-link{font-family:var(--font-mono);font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent-text)}
.card-link:hover{color:var(--ink)}

/* 4 Core Pillars */
.pillar-grid{display:grid;grid-template-columns:1fr;border:1px solid var(--border)}
@media(min-width:640px){.pillar-grid{grid-template-columns:repeat(2,1fr)}}
@media(min-width:1024px){.pillar-grid{grid-template-columns:repeat(4,1fr)}}
.pillar-card{display:flex;flex-direction:column;gap:10px;padding:22px;border-right:1px solid var(--border);border-bottom:1px solid var(--border);background:var(--bg);transition:background 140ms}
.pillar-card:hover{background:var(--surface)}
@media(min-width:1024px){.pillar-card{border-bottom:0}.pillar-card:last-child{border-right:0}}
.pillar-icon{width:22px;height:22px;color:var(--accent-text)}
.pillar-card h3{margin:0;font-size:17px;font-weight:700;letter-spacing:-.02em}
.pillar-card p{margin:0;font-size:13px;color:var(--muted);line-height:1.55;flex:1}

/* OSS Repos & Public Stack */
.oss-grid{display:grid;grid-template-columns:1fr;gap:16px}
@media(min-width:768px){.oss-grid{grid-template-columns:repeat(2,1fr)}}
.oss-card{display:flex;flex-direction:column;gap:10px;border:1px solid var(--border);background:var(--surface);padding:20px}
.oss-card h3{margin:0;font-family:var(--font-mono);font-size:13.5px;font-weight:700;word-break:break-word}
.oss-card p{margin:0;font-size:13.5px;color:var(--muted);line-height:1.6;flex:1}
.oss-links{display:flex;flex-wrap:wrap;gap:16px;padding-top:12px;border-top:1px solid var(--border)}
.stack-grid{margin-top:24px;display:grid;grid-template-columns:repeat(2,1fr);border:1px solid var(--border)}
@media(min-width:640px){.stack-grid{grid-template-columns:repeat(5,1fr)}}
.stack-cell{display:flex;flex-direction:column;gap:8px;padding:16px;border-right:1px solid var(--border);border-bottom:1px solid var(--border);background:var(--bg)}
.stack-logo{width:22px;height:22px;color:var(--ink)}
.stack-name{font-size:13px;font-weight:700}
.stack-role{font-family:var(--font-mono);font-size:9.5px;color:var(--muted);letter-spacing:.04em}

/* Standards strip */
.std-grid{display:grid;grid-template-columns:1fr;border:1px solid var(--border);background:var(--surface)}
@media(min-width:768px){.std-grid{grid-template-columns:repeat(3,1fr)}}
.std-cell{padding:22px;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:8px}
@media(min-width:768px){.std-cell{border-bottom:0;border-right:1px solid var(--border)}.std-cell:last-child{border-right:0}}
.std-cell h3{margin:0;font-size:16px;font-weight:700}
.std-cell p{margin:0;font-size:13px;color:var(--muted);line-height:1.55;flex:1}

/* Institutional Masthead & Footer */
.masthead-note{margin-top:20px;display:flex;flex-direction:column;gap:10px;border:1px solid var(--border);background:var(--bg);padding:18px 20px}
@media(min-width:768px){.masthead-note{flex-direction:row;align-items:center;justify-content:space-between}}
.site-foot{padding:44px 0 32px;background:#0A0A0A;color:#D4D4D8;border-top:1px solid #202024}
.foot-grid{display:grid;grid-template-columns:1fr;gap:28px}
@media(min-width:640px){.foot-grid{grid-template-columns:repeat(2,1fr)}}
@media(min-width:960px){.foot-grid{grid-template-columns:1.6fr 1fr 1fr 1fr 1fr}}
.foot-head{margin:0 0 12px;font-family:var(--font-mono);font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#EF4444}
.foot-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:7px}
.foot-list a{font-size:13px;color:#D4D4D8;transition:color 140ms}
.foot-list a:hover{color:#FFFFFF}
.foot-bio{margin:12px 0 0;font-size:13px;color:#A1A1AA;line-height:1.6;max-width:34ch}
.foot-bottom{margin-top:32px;padding-top:20px;border-top:1px solid #202024;display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;font-family:var(--font-mono);font-size:10.5px;color:#A1A1AA}
</style>
</head>
<body>
<a class="skip" href="#main">Skip to main content</a>

<header class="site-head">
  <div class="wrap head-row">
    <a class="brand" href="${PORTAL_URL}/" aria-label="xSypher Open-Source Portal Home">
      ${XSYPHER_MARK_SVG}
      <span class="brand-text">
        <span class="brand-word"><span class="bx">x</span>Sypher</span>
        <span class="brand-sub">Open-Source &amp; Research Portal</span>
      </span>
    </a>
    <nav class="head-nav" aria-label="Portal sections">
      <a href="#tools">Tools</a>
      <a href="#publications">Publications</a>
      <a href="#pillars">Pillars</a>
      <a href="#opensource">Open Source</a>
      <a href="#stack">Stack</a>
    </nav>
    <div class="head-actions">
      <button type="button" class="btn-theme" id="theme-toggle" aria-label="Toggle color theme">Theme</button>
      <a href="${SITE_URL}" class="btn-primary head-cta-desk">Visit xSypher.com <span aria-hidden="true">→</span></a>
      <button type="button" class="btn-menu" id="menu-toggle" aria-label="Toggle navigation menu" aria-expanded="false" aria-controls="mobile-nav">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
      </button>
    </div>
  </div>
  <nav class="mobile-nav" id="mobile-nav" aria-label="Mobile navigation">
    <a href="#tools">Tools</a>
    <a href="#publications">Publications</a>
    <a href="#pillars">Pillars</a>
    <a href="#opensource">Open Source</a>
    <a href="#stack">Stack</a>
    <a href="${SITE_URL}">Visit xSypher.com →</a>
  </nav>
</header>

<main id="main">
  <!-- Hero Masthead -->
  <section class="hero">
    <div class="wrap">
      <p class="mono-kicker">Official GitHub Engineering Portal · xSypher.com</p>
      <h1>Systems Engineering Research, Open-Source Defense &amp; Zero-Log Tools.</h1>
      <p class="hero-lead">
        Independent technical publication and engineering companion for <a href="${SITE_URL}">xSypher</a> — connecting primary-source
        <a href="${SITE_URL}/latest">Research</a>, <a href="${SITE_URL}/tools">Client-Side Tools</a>, and the
        <a href="${SITE_URL}/clearance">Clearance &amp; Proof Protocol</a> with open-source security repositories.
      </p>
      <div class="hero-cta-row">
        <a href="${SITE_URL}" class="btn-primary">Read on xSypher.com <span aria-hidden="true">→</span></a>
        <a href="${SITE_URL}/tools" class="btn-secondary">Explore Engineering Tools</a>
      </div>
      <dl class="telemetry" aria-label="Portal summary metrics">
        <div class="telemetry-cell"><dt>Editorial Scope</dt><dd>4 Core Pillars</dd></div>
        <div class="telemetry-cell"><dt>Tools Runtime</dt><dd>100% Client-Side</dd></div>
        <div class="telemetry-cell"><dt>Methodology</dt><dd>Primary-Source Audits</dd></div>
        <div class="telemetry-cell"><dt>Ecosystem</dt><dd>Open-Source Repos</dd></div>
      </dl>
    </div>
  </section>

  <!-- Section 1: Engineering Tools -->
  <section class="section" id="tools" aria-labelledby="tools-heading">
    <div class="wrap">
      <div class="sec-head">
        <div>
          <p class="mono-kicker">Engineering Tools</p>
          <h2 class="sec-title" id="tools-heading">Zero-Log Browser-Native Utilities</h2>
        </div>
        <a href="${SITE_URL}/tools" class="sec-link">Browse All Tools on xSypher.com →</a>
      </div>
${renderToolsSection(snapshot.tools)}
    </div>
  </section>

  <!-- Section 2: Latest Indexed Publications (Zero Duplicates) -->
  <section class="section" id="publications" aria-labelledby="pub-heading">
    <div class="wrap">
      <div class="sec-head">
        <div>
          <p class="mono-kicker">Latest Research &amp; Breakdowns</p>
          <h2 class="sec-title" id="pub-heading">Verified Index from xSypher.com</h2>
        </div>
        <a href="${SITE_URL}/latest" class="sec-link">All Articles on xSypher.com →</a>
      </div>
      <div class="filter-bar" role="tablist" aria-label="Filter publications by format">
        <button type="button" class="filter-tab" role="tab" aria-selected="true" data-filter="all">All (${snapshot.publications.length})</button>
        <button type="button" class="filter-tab" role="tab" aria-selected="false" data-filter="deep-dive">Deep Dives</button>
        <button type="button" class="filter-tab" role="tab" aria-selected="false" data-filter="breakdown">Breakdowns</button>
      </div>
      <div class="pub-grid" id="pub-grid">
${renderPublicationsGrid(snapshot.publications)}
      </div>
    </div>
  </section>

  <!-- Section 3: 4 Core Coverage Pillars -->
  <section class="section" id="pillars" aria-labelledby="pillars-heading">
    <div class="wrap">
      <div class="sec-head">
        <div>
          <p class="mono-kicker">Coverage Architecture</p>
          <h2 class="sec-title" id="pillars-heading">4 Core Engineering Pillars</h2>
        </div>
        <a href="${SITE_URL}/signals" class="sec-link">Signals Wire →</a>
      </div>
      <div class="pillar-grid">
        ${PILLARS.map(
          (p) => `<a href="${p.href}" class="pillar-card">
          <span class="pillar-icon">${p.icon}</span>
          <h3>${escapeHtml(p.name)}</h3>
          <p>${escapeHtml(p.scope)}</p>
          <span class="card-link">Explore Pillar →</span>
        </a>`
        ).join("\n        ")}
      </div>
    </div>
  </section>

  <!-- Section 4: Open-Source Repositories & Public Technology Stack -->
  <section class="section" id="opensource" aria-labelledby="oss-heading">
    <div class="wrap">
      <div class="sec-head">
        <div>
          <p class="mono-kicker">Open-Source Engineering</p>
          <h2 class="sec-title" id="oss-heading">Public Repositories &amp; Defense Kits</h2>
        </div>
        <a href="https://github.com/thexsypher" class="sec-link">GitHub Organization →</a>
      </div>
      <div class="oss-grid">
        ${OSS_REPOS.map(
          (repo) => `<article class="oss-card">
          <div class="meta-row">
            <span class="mono-kicker">${escapeHtml(repo.label)}</span>
            <span class="meta-muted">${escapeHtml(repo.language)}</span>
          </div>
          <h3><a href="${repo.url}">${escapeHtml(repo.name)}</a></h3>
          <p>${escapeHtml(repo.description)}</p>
          <div class="oss-links">
            <a href="${repo.url}" class="card-link">View on GitHub →</a>
            <a href="${repo.articleUrl}" class="meta-muted">Companion Research →</a>
          </div>
        </article>`
        ).join("\n        ")}
      </div>

      <div id="stack" style="padding-top:40px">
        <p class="mono-kicker">Public Technology Ecosystem</p>
        <h3 class="sec-title" style="font-size:20px;margin-top:6px">High-Level Platform Foundations</h3>
        <div class="stack-grid" role="list" aria-label="Public technology stack">
          ${PUBLIC_STACK.map(
            (tech) => `<div class="stack-cell" role="listitem">
            <span class="stack-logo">${tech.svg}</span>
            <span class="stack-name">${escapeHtml(tech.name)}</span>
            <span class="stack-role">${escapeHtml(tech.role)}</span>
          </div>`
          ).join("\n          ")}
        </div>
      </div>
    </div>
  </section>

  <!-- Section 5: Editorial Verification Standards -->
  <section class="section" id="standards" aria-labelledby="std-heading" style="border-bottom:0">
    <div class="wrap">
      <div class="sec-head">
        <div>
          <p class="mono-kicker">Governance &amp; Trust</p>
          <h2 class="sec-title" id="std-heading">Editorial Verification Standards</h2>
        </div>
        <a href="${SITE_URL}/page/editorial-standards" class="sec-link">Full Standards Policy →</a>
      </div>
      <div class="std-grid">
        <div class="std-cell">
          <span class="mono-kicker">01 · Sourcing</span>
          <h3>Primary-Source Verification</h3>
          <p>Claims trace directly to official advisories, RFC specifications, source disclosures, and first-hand reproductions.</p>
          <a href="${SITE_URL}/page/editorial-standards" class="card-link">Editorial Standards →</a>
        </div>
        <div class="std-cell">
          <span class="mono-kicker">02 · Accountability</span>
          <h3>Reproducible Benchmarks</h3>
          <p>Methodology and corrections are documented publicly so engineers can audit results and challenge assumptions.</p>
          <a href="${SITE_URL}/page/corrections" class="card-link">Corrections Policy →</a>
        </div>
        <div class="std-cell">
          <span class="mono-kicker">03 · Reputation</span>
          <h3>Clearance &amp; Proof Protocol</h3>
          <p>Contributor accuracy, peer verification, and domain precision are tracked transparently through Protocol v2.</p>
          <a href="${SITE_URL}/clearance" class="card-link">Clearance &amp; Proof →</a>
        </div>
      </div>
      <div class="masthead-note">
        <div>
          <span class="mono-kicker">Institutional Masthead</span>
          <p style="margin:4px 0 0;font-size:13.5px;color:var(--muted)">
            Founded by <strong style="color:var(--ink)">Anwar Iqbal Dawar</strong> (Founder &amp; Editor-in-Chief).
          </p>
        </div>
        <a href="${SITE_URL}/authors" class="btn-secondary">Full Newsroom Masthead →</a>
      </div>
    </div>
  </section>
</main>

<footer class="site-foot">
  <div class="wrap">
    <div class="foot-grid">
      <div>
        <a class="brand" href="${SITE_URL}" aria-label="xSypher Home" style="color:#FAFAFA">
          ${XSYPHER_MARK_SVG}
          <span class="brand-text">
            <span class="brand-word"><span class="bx">x</span>Sypher</span>
          </span>
        </a>
        <p class="foot-bio">
          Independent technical publication and zero-log engineering tools platform covering AI Systems, Cybersecurity, Cloud &amp; Infrastructure, and Systems Engineering.
        </p>
      </div>
      <div>
        <p class="foot-head">Coverage Pillars</p>
        <ul class="foot-list">
          ${PILLARS.map((p) => `<li><a href="${p.href}">${escapeHtml(p.name)}</a></li>`).join("\n          ")}
          <li><a href="${SITE_URL}/latest">Latest Research</a></li>
          <li><a href="${SITE_URL}/breakdown">Breakdowns</a></li>
          <li><a href="${SITE_URL}/signals">Signals Wire</a></li>
        </ul>
      </div>
      <div>
        <p class="foot-head">Tools Hub</p>
        <ul class="foot-list">
          <li><a href="${SITE_URL}/tools">All Engineering Tools</a></li>
          ${snapshot.tools.map((t) => `<li><a href="${escapeHtml(t.canonicalUrl)}">${escapeHtml(t.title)}</a></li>`).join("\n          ")}
          <li><a href="${SITE_URL}/clearance">Clearance &amp; Proof</a></li>
        </ul>
      </div>
      <div>
        <p class="foot-head">Newsroom</p>
        <ul class="foot-list">
          <li><a href="${SITE_URL}/page/about">About xSypher</a></li>
          <li><a href="${SITE_URL}/authors">Editorial Team</a></li>
          <li><a href="${SITE_URL}/page/editorial-standards">Editorial Standards</a></li>
          <li><a href="${SITE_URL}/page/corrections">Corrections Policy</a></li>
          <li><a href="${SITE_URL}/contribute">Contribute</a></li>
          <li><a href="${SITE_URL}/page/contact">Contact Desk</a></li>
        </ul>
      </div>
      <div>
        <p class="foot-head">Feeds &amp; Code</p>
        <ul class="foot-list">
          <li><a href="${SITE_URL}/feed.xml">RSS Feed (/feed.xml)</a></li>
          <li><a href="${PORTAL_URL}/sitemap.xml">Portal Sitemap</a></li>
          <li><a href="${PORTAL_URL}/llms.txt">LLMs Index (/llms.txt)</a></li>
          <li><a href="https://github.com/thexsypher">GitHub Organization</a></li>
          <li><a href="https://x.com/ThexSypher">X / @ThexSypher</a></li>
        </ul>
      </div>
    </div>
    <div class="foot-bottom">
      <span>© 2026 xSypher Media. Primary origin: <a href="${SITE_URL}" style="color:#FAFAFA">xsypher.com</a></span>
      <span>Index synced: ${escapeHtml(syncedDate)}</span>
    </div>
  </div>
</footer>

<script>
(function(){
  var btn=document.getElementById("theme-toggle");
  function label(){if(!btn)return;var d=document.documentElement.getAttribute("data-theme")==="dark";btn.textContent=d?"Light":"Dark";}
  label();
  if(btn){btn.addEventListener("click",function(){var next=document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark";document.documentElement.setAttribute("data-theme",next);try{localStorage.setItem("xsypher-portal-theme",next);}catch(e){}label();});}
  var menu=document.getElementById("menu-toggle"),mnav=document.getElementById("mobile-nav");
  if(menu&&mnav){menu.addEventListener("click",function(){var open=mnav.classList.toggle("open");menu.setAttribute("aria-expanded",String(open));});mnav.querySelectorAll("a").forEach(function(a){a.addEventListener("click",function(){mnav.classList.remove("open");menu.setAttribute("aria-expanded","false");});});}
  var tabs=document.querySelectorAll(".filter-tab"),cards=document.querySelectorAll(".pub-card");
  tabs.forEach(function(tab){tab.addEventListener("click",function(){var k=tab.getAttribute("data-filter");tabs.forEach(function(t){t.setAttribute("aria-selected",t===tab?"true":"false");});cards.forEach(function(c){c.hidden=!(k==="all"||c.getAttribute("data-kind")===k);});});});
})();
</script>
</body>
</html>
`;
}

function renderSitemap(snapshot) {
  const lastmod = (snapshot.generatedAt || new Date().toISOString()).slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${PORTAL_URL}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
}

function renderRobots() {
  return [
    "User-agent: Googlebot",
    "Allow: /",
    "",
    "User-agent: Bingbot",
    "Allow: /",
    "",
    "User-agent: OAI-SearchBot",
    "Allow: /",
    "",
    "User-agent: GPTBot",
    "Allow: /",
    "",
    "User-agent: ClaudeBot",
    "Allow: /",
    "",
    "User-agent: PerplexityBot",
    "Allow: /",
    "",
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${PORTAL_URL}/sitemap.xml`,
    "",
  ].join("\n");
}

function renderLlms(snapshot) {
  return [
    "# xSypher — Open-Source Engineering Portal",
    "",
    "> Companion open-source portal and auto-synced research index for xSypher (https://xsypher.com) — an independent technical publication and zero-log engineering tools platform covering AI Systems, Cybersecurity, Cloud & Infrastructure, and Systems Engineering.",
    "",
    `Canonical publication: ${SITE_URL}`,
    `Portal: ${PORTAL_URL}/`,
    `Last synced: ${snapshot.generatedAt}`,
    "",
    "## Core Pillars",
    "",
    ...PILLARS.map((p) => `- [${p.name}](${p.href}): ${p.scope}`),
    "",
    "## Zero-Log Engineering Tools",
    "",
    `- [All Engineering Tools](${SITE_URL}/tools): client-side security and systems utilities running strictly on the native Web Crypto API`,
    ...snapshot.tools.map((t) => `- [${t.title}](${t.canonicalUrl}): ${t.summary}`),
    "",
    "## Open-Source Repositories",
    "",
    ...OSS_REPOS.map((r) => `- [${r.name}](${r.url}): ${r.description}`),
    "",
    "## Recent Indexed Research & Breakdowns",
    "",
    ...snapshot.publications.map((p) => `- [${p.title}](${p.canonicalUrl}) (${p.type === "breakdown" ? "Breakdown" : "Deep Dive"} · ${p.pillar}): ${p.summary}`),
    "",
    "## Standards & Feeds",
    "",
    `- [RSS Feed](${SITE_URL}/feed.xml)`,
    `- [Newsroom Masthead](${SITE_URL}/authors)`,
    `- [Editorial Standards](${SITE_URL}/page/editorial-standards)`,
    `- [Corrections Policy](${SITE_URL}/page/corrections)`,
    `- [Clearance & Proof](${SITE_URL}/clearance)`,
    "",
  ].join("\n");
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let snapshot = readExistingSnapshot();

  if (!BUILD_ONLY) {
    try {
      const candidates = await discoverCandidates();
      if (candidates.length === 0) {
        throw new Error("Discovery returned 0 candidates.");
      }
      const verified = await runPool(candidates, verifyAndEnrich);

      // Deduplicate by canonical URL
      const byUrl = new Map();
      for (const item of verified) {
        if (!byUrl.has(item.canonicalUrl)) byUrl.set(item.canonicalUrl, item);
      }
      const unique = [...byUrl.values()];
      const tools = unique
        .filter((x) => x.type === "tool")
        .sort((a, b) => a.title.localeCompare(b.title));
      const publications = unique
        .filter((x) => x.type === "deep-dive" || x.type === "breakdown")
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
        .slice(0, MAX_PUBLICATIONS);

      if (tools.length === 0 && publications.length === 0) {
        throw new Error("Verification returned 0 live indexable items.");
      }

      snapshot = {
        generatedAt: new Date().toISOString(),
        source: SITE_URL,
        tools,
        publications,
      };
      fs.writeFileSync(INDEX_JSON_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
      log(`Saved data/xsypher-index.json (tools=${tools.length}, publications=${publications.length})`);
    } catch (err) {
      if (snapshot) {
        warn(`Sync unavailable (${err.message}); preserving last known good data/xsypher-index.json.`);
      } else {
        console.error(`[sync-xsypher:fatal] No cached snapshot and sync failed: ${err.message}`);
        process.exit(1);
      }
    }
  } else if (!snapshot) {
    console.error("[sync-xsypher:fatal] --build-only passed but data/xsypher-index.json does not exist.");
    process.exit(1);
  }

  fs.writeFileSync(INDEX_HTML_PATH, renderHtml(snapshot), "utf8");
  fs.writeFileSync(SITEMAP_PATH, renderSitemap(snapshot), "utf8");
  fs.writeFileSync(LLMS_PATH, renderLlms(snapshot), "utf8");
  fs.writeFileSync(ROBOTS_PATH, renderRobots(), "utf8");

  const ddCount = snapshot.publications.filter((p) => p.type === "deep-dive").length;
  const bdCount = snapshot.publications.filter((p) => p.type === "breakdown").length;
  log(`Built index.html, sitemap.xml, llms.txt, robots.txt (tools=${snapshot.tools.length}, deepDives=${ddCount}, breakdowns=${bdCount})`);
}

main().catch((err) => {
  console.error("[sync-xsypher:fatal]", err);
  process.exit(1);
});

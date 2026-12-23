<div align="center">
  <h1>@cyanheads/end-of-support-mcp-server</h1>
  <p><b>Check end-of-life dates, support status, and upgrade targets on endoflife.date for devices, operating systems, software, and AI models via MCP. STDIO or Streamable HTTP.</b>
  <div>5 Tools</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.1.1-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/end-of-support-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.5.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/end-of-support-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/end-of-support-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.4-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/end-of-support-mcp-server/releases/latest/download/end-of-support-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22end-of-support-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fend-of-support-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://end-of-support.caseyjhand.com/mcp](https://end-of-support.caseyjhand.com/mcp)

</div>

---

## Overview

Support end dates for devices, operating systems, software, cloud services, and hosted AI models, from [endoflife.date](https://endoflife.date), a community-maintained catalog of about 490 products. Ask whether something is still supported, until when, and what to move to, in the words you already have. Use it to check one phone or PC, or to audit an inventory, a container stack, or an SBOM. Runs as a stdio process, a local Streamable HTTP server, or the public hosted endpoint above, with no API key. Ships the `end-of-support-guide` agent skill (`skill://end-of-support-guide/SKILL.md`), which covers when a result does not mean what it seems to.

Answers from `lifecycle_check_versions` on 2026-12-22:

| Sent as `product` | Answer |
|:---|:---|
| `Galaxy S21` | Galaxy S21 5G, `ended`: security updates stopped on 2026-02-21 |
| `Windows 10 Home` | `ambiguous_cycle`, but all 14 releases it can mean have lost standard support, so the exact version is not needed to say so. Move to Windows 11 26H2 |
| `node:20-alpine` | Node.js 20, `extended_only`: security support ended on 2026-04-30, and only commercial support remains. Move to Node.js 26. Alpine Linux is reported as the base image |
| `pkg:deb/debian/postgresql-15@15.5-0+deb12u1?distro=debian-12` (an SBOM line) | PostgreSQL 15, `supported` until 2027-11-11 upstream, but packaged by Debian 12, whose own dates decide (standard support until 2028-06-30) |

The dates are the endoflife.date community's reading of vendor pages, and the server checks for a new copy once a day. The vendor's own policy page, linked for most products, is the authority. A release without a published end date is reported that way, never as supported forever. The catalog holds support dates only, not vulnerabilities or prices, and tracks computers by operating system rather than model (Microsoft Surface is the exception).

### Tools

| Tool | Description |
|:---|:---|
| `lifecycle_check_versions` | Check support status, end dates, latest patch, and what to move to for up to 500 devices, systems, or packages in one call |
| `lifecycle_get_product` | Get one product and its release cycles |
| `lifecycle_search_products` | Find products by words, category, tag, CPE, or purl |
| `lifecycle_list_expiring` | List support phases that end in a date window, soonest first |
| `lifecycle_list_reference` | Look up statuses, matching rules, where to find a version, categories, tags, coverage, and data freshness |

## Capability reference

### `lifecycle_check_versions` <sub>tool</sub>

- `items` takes 1–500 of `{ product, version? }`, answered in order. `product` (up to 300 characters) is a name, alias, device model, whole phrase, container image, CPE, or purl; `version` (up to 1,000) is a version, codename, build, edition, model, or pasted version-command output
- Each result has an `outcome` (`matched`, `ambiguous_cycle`, `version_needed`, `cycle_not_found`, `ambiguous_product`, `product_not_found`); a match adds `status` (`supported`, `maintenance`, `extended_only`, `ended`), per-phase dates, `latest`, `behind_latest`, and `move_to`. A miss is a result, not an error
- An ambiguous answer lists up to 20 `candidates` and sets `standard_support` when they all agree; `related` names the distribution, base image, or host system the input shows, and the newest system an iPhone, iPad, or Apple Watch runs
- A range (`>=18`, `^3.9`) or a list of versions returns every release it allows, never one of its ends as the installed version. Each item is one product: in `PostgreSQL 14, Redis 6, Adobe Reader` only the first is checked, and `notice` names the parts left over, whether or not the catalog has them

---

### `lifecycle_get_product` <sub>tool</sub>

- `product` in any form `lifecycle_check_versions` accepts, where a version (`python 3.8`) lists only the cycles it means; `cycle_filter` narrows long lists such as phone models; ended cycles are left out unless `include_ended` is `true`, and `include_identifiers` adds CPE, purl, and Repology identifiers
- 25 cycles per page by default, up to 500, continued with `next_offset`
- `outcome` is `found`, `ambiguous_product`, or `product_not_found`. A found product has its own phase names, release policy and iCalendar links, `cycle_counts` by status, and each cycle's dates, latest patch, and source-specific `custom` fields

---

### `lifecycle_search_products` <sub>tool</sub>

- `text`, `category`, `tag`, and `identifier` (CPE or purl) combine with AND; no filters lists the whole catalog. `text` also searches release names, so a phone model or codename finds its product
- 25 products per page by default, up to 500
- Each row has the number of releases with standard support and the newest of them, plus `matched_cycles` when the words were found in releases

---

### `lifecycle_list_expiring` <sub>tool</sub>

- `from` and `to` (`YYYY-MM-DD`) default to today and 90 days after `from`; `phases` (`active`, `standard`, `extended`) defaults to `standard`. Narrow with `category`, `tag`, or up to 500 `products`, where a version limits an entry to the releases it means. A malformed or reversed window fails as `invalid_window`
- 25 events per page by default, up to 2,500. Each has the phase, its `date` and `date_status`, `extended_until`, and the `move_to` release to plan for, when there is one
- Releases with no published end date cannot appear: they are counted in `undated_count`, and named in `undated` when `products` is sent. `scope` shows how each entry was read, and `unresolved_products` what was not found

---

### `lifecycle_list_reference` <sub>tool</sub>

- One `topic` per call: `status`, `matching`, `find_version`, `product_notes`, `categories`, `tags`, `identifiers`, `coverage`, or `data`
- `coverage` lists the device and AI model products and known gaps; `data` reports load state, build time, last failure, and the data license

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

endoflife.date-specific:

- One in-memory copy of the catalog answers every call, revalidated daily. If a refresh fails, the last copy keeps serving and responses say how old it is. Before a first copy loads, calls that need it fail with the retryable `snapshot_unavailable`
- Reads phone models, Windows builds and editions, SQL Server, Exchange, and SharePoint builds, container images, CPEs, purls, `os-release` lines, and pasted version-command output
- Tells upstream software from a Linux distribution's backported package, and a managed service such as Amazon EKS or RDS from the community release it runs
- Text it cannot fully explain is a miss that can name the closest product, rather than a guess

Agent-friendly output:

- Provenance on every response: `checked_on`, `data_generated_at`, and `attribution`, with a `product_url` for each product
- Uncertainty stays visible: `date_status` separates published dates, lower bounds (`earliest`), and missing ones
- Typed `outcome` values with `guidance` naming the next call, so callers branch on data
- A `limit` above a tool's cap is lowered with a `notice` (or rejected, see `LIFECYCLE_CLAMP_LIMITS`)

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http end-of-support-mcp-server https://end-of-support.caseyjhand.com/mcp
```

Or run it locally:

```sh
claude mcp add end-of-support-mcp-server -- npx -y @cyanheads/end-of-support-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "end-of-support-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/end-of-support-mcp-server"]
    }
  }
}
```

The server downloads the catalog from `endoflife.date` when it starts, so it needs outbound HTTPS. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `LIFECYCLE_CLAMP_LIMITS` | Lower a `limit` above a tool's cap to the cap, with a notice. Set `false` to reject it instead. | `true` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). A relative path resolves against the application root, which for an installed server is the server package's own directory. | `<app-root>/logs` |
| `OTEL_ENABLED` | Enable [OpenTelemetry](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for every server setting and the common framework overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.4.4](https://bun.sh/) or higher (or Node.js v24+).

- **Clone and install**:

  ```sh
  git clone https://github.com/cyanheads/end-of-support-mcp-server.git
  cd end-of-support-mcp-server && bun install
  cp .env.example .env   # optional: nothing is required
  ```

- **Build and run the production version**:

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:http
  # or
  bun run start:stdio
  ```

- **Run checks and tests**:
  ```sh
  bun run devcheck  # Lints, formats, type-checks, and more
  bun run test      # Runs the test suite
  ```

### Docker

```sh
docker run --rm -p 3010:3010 ghcr.io/cyanheads/end-of-support-mcp-server:latest
```

The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/end-of-support-mcp-server`. To run it over stdio from an MCP client, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "ghcr.io/cyanheads/end-of-support-mcp-server:latest"]`. To build locally, `docker build -t end-of-support-mcp-server .`; OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point: registers the five tools and starts the catalog load. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`) and their shared schemas and rendering. |
| `src/services/snapshot` | Loads, validates, indexes, and refreshes the endoflife.date catalog. The only code that calls it. |
| `src/services/resolver` | Turns text into a product and a release. |
| `src/services/lifecycle` | Status, dates, upgrade targets, related systems, and notes. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `tests/` | Unit and integration tests, mirroring the `src/` structure. |
| `skills/` | The published `end-of-support-guide` agent skill, served over MCP and shipped in the package, the `.mcpb` bundle, and the Docker image. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for logging
- Register new tools in the `createApp()` arrays in `src/index.ts`
- Wrap external API calls: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## Data and credit

Every product, release, date, and identifier comes from [endoflife.date](https://endoflife.date) ([source](https://github.com/endoflife-date/endoflife.date)), MIT, Copyright 2020 endoflife.date contributors. See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

## License

This project is licensed under the Apache 2.0 License. See the [LICENSE](./LICENSE) file for details.

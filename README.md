<div align="center">
  <h1>@cyanheads/end-of-support-mcp-server</h1>
  <p><b>Check end-of-life dates, support status, and upgrade targets on endoflife.date for devices, operating systems, software, and AI models via MCP. STDIO or Streamable HTTP.</b>
  <div>5 Tools</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.1.7-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/end-of-support-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/end-of-support-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/end-of-support-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0%2B-blueviolet.svg?style=flat-square)](https://bun.sh/)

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

End-of-support dates for phones, operating systems, databases, cloud services, and AI models, from [endoflife.date](https://endoflife.date). Ask if an old phone still gets security updates, or check an inventory or SBOM in batches of 500 to see which versions need an upgrade and what to move to. No API key needed.

### Tools

| Tool | Description |
|:---|:---|
| `lifecycle_check_versions` | Check whether up to 500 devices, systems, or packages are still supported, until when, and what to move to |
| `lifecycle_get_product` | Get one product’s support policy text, releases or models, dates and latest patch |
| `lifecycle_search_products` | Find products by words, category, tag, CPE, or purl |
| `lifecycle_list_expiring` | List what loses support in a period, across the catalog or only the products and versions you run |
| `lifecycle_list_reference` | Look up what a status means, where to find a version number, and what the catalog covers |

Ships the [`end-of-support-guide`](./skills/end-of-support-guide/SKILL.md) agent skill (`skill://end-of-support-guide/SKILL.md`): checks to make before calling something safe, unsupported, or due for replacement.

### What you can send

`lifecycle_check_versions` reads names and versions the way you have them:

| Sent as `product` | What comes back |
|:---|:---|
| `Galaxy S21` | Security updates ended on 2026-02-21 |
| `Windows 10 Home` | Standard support is over, whichever release it is. Move to Windows 11 |
| `node:20-alpine` | Free security fixes for Node.js 20 ended on 2026-04-30. Alpine Linux is named as the base image, to check separately |
| `PostgreSQL 14 on RDS` | Amazon's dates for RDS: standard support until 2027-02-28, extended support until 2030-02-28 |
| `pkg:deb/debian/postgresql-15@15.5-0+deb12u1?distro=debian-12` | PostgreSQL 15 is supported upstream until 2027-11-11, but Debian 12 built this package, so Debian’s dates decide. Standard support ends 2028-06-30, with ELTS available through 2033-06-30 |
| `claude-opus-4-20250514` | Ended on 2026-06-15. Anthropic recommends `claude-opus-4-8` |

### What it covers

About 490 products, with more than 9,000 releases and models between them. Some of them:

| Kind | Examples |
|:---|:---|
| Phones, tablets, and watches | Samsung Galaxy, iPhone, iPad, Apple Watch, Google Pixel, Motorola, Nokia, OnePlus, Sony Xperia |
| Operating systems | Windows, Windows Server, macOS, iOS, Android, Ubuntu, Debian, Red Hat Enterprise Linux, VMware ESXi, FortiOS |
| Languages and frameworks | Python, Node.js, Java, PHP, .NET, Go, Ruby on Rails, Django, Angular, Spring Boot |
| Databases and server software | PostgreSQL, MySQL, SQL Server, Oracle Database, MongoDB, Redis, Kubernetes, nginx, Exchange, WordPress |
| Cloud services | Amazon EKS, RDS, Aurora, and Lambda; Azure Kubernetes Service; Google Kubernetes Engine |
| AI models | Anthropic Claude and OpenAI API models |

- Not in the catalog: Huawei and Xiaomi phones, Chromebooks, Synology, most home routers, Gemini models, and most libraries. `product_not_found` means support is unknown, not that it has ended
- Laptops and desktops are checked by operating system, not by model. Microsoft Surface is the exception
- The dates are the endoflife.date contributors' reading of vendor pages. The vendor's own policy, linked for most products, is the authority
- Check vulnerabilities separately. Even a supported release can have open vulnerabilities

## Capability reference

### `lifecycle_check_versions` <sub>tool</sub>

- Send 1–500 `items` per check. Each takes a `product` (up to 300 characters) and an optional `version` (up to 1,000), such as a build, codename, version command output, dependency tree, or Yarn or pnpm lock entry
- By default the server validates up to 5,000 entries and checks the first 500 in order, including repeats. Only checked items contribute to results and counts. If `not_checked` appears, resend its `count` items starting at zero-based `from_index`, in batches of 500
- You can paste a single line such as `FROM node:18-alpine AS build`, `image: postgres:13` or `X-Powered-By: PHP/7.4.3` into `product`. Send command output, `Name` and `Version` records or a Maven dependency in `version` alongside the product name
- `outcome` is `matched`, `ambiguous_cycle`, `version_needed`, `cycle_not_found`, `ambiguous_product`, or `product_not_found`. A miss is a result with `guidance`, not an error
- `status` is `supported`, `maintenance` (usually security fixes only), `extended_only` (what remains usually has to be bought), or `ended`
- A match also has the end date of each support phase, the `latest` patch with `behind_latest`, and `move_to` where there is a release to upgrade to
- When several releases fit, `candidates` lists up to 20, and `standard_support` is set if they all agree. A range such as `>=18` describes allowed releases. Use the locked or installed version for a patch comparison. Prerelease image tags give `behind_latest: unknown`
- `related` names the Linux distribution, base image, or host system in the text, and the newest system an iPhone, iPad, or Apple Watch runs. `iPhone iOS 17` identifies the OS but still needs a model
- `related[].extended` gives the related release’s extended phase when offered. Read `note` and the notes linked by `note_ids` for eligibility. A date alone says nothing about enrollment
- Rocky Linux, AlmaLinux, Oracle Linux and RHEL dates cover major releases. Read the product note before relying on fixes for a pinned minor release
- Send one product per item. In `PostgreSQL 14, Redis 6` only the first is checked, and `notice` names the rest
- A phone, an image, and a build number in one call: `{ "items": [{ "product": "Galaxy S21" }, { "product": "node:20-alpine" }, { "product": "SQL Server", "version": "15.0.4335.1" }] }`

---

### `lifecycle_get_product` <sub>tool</sub>

- `product` in any form `lifecycle_check_versions` accepts. An embedded version (`python 3.8`, `python:django 3.2.25`) narrows the list unless `cycle_filter` is set
- `cycle_filter` narrows long lists such as phone models. When words find nothing, an exact AI model alias finds every release that lists it. `include_identifiers` adds CPE, purl, and Repology identifiers
- Ended releases are hidden by default except for a specific match or when all releases named in `product` have ended. For the full history use the bare product name, `include_ended: true`, no `cycle_filter`, and `offset: 0`. Follow `next_offset`
- 25 releases per page by default, `limit` up to 500
- `outcome` is `found`, `ambiguous_product`, or `product_not_found`. A found product comes with `cycle_counts` by status, the vendor's `release_policy_url`, and `calendar_url`, an iCalendar feed of its end dates
- `product.policy_text` contains the contributor-written explanation from the product page. Check `notice` for stale or missing text. The field is `null` until a copy is available. The vendor’s policy decides eligibility
- Galaxy S24 models: `{ "product": "Samsung Mobile", "cycle_filter": "s24" }`

---

### `lifecycle_search_products` <sub>tool</sub>

- `text`, `category`, `tag`, and `identifier` (a CPE or purl) combine with AND; with none, it lists the whole catalog. `text` also searches releases and falls back to a whole AI model alias when words find nothing
- Use `tag` for a vendor’s full catalog (`amazon` for AWS), here or in `lifecycle_list_expiring`. A vendor name alone can fit several products
- 25 products per page by default, `limit` up to 500
- Each row has `supported_cycle_count`, `newest_supported`, and, when the words were found in releases, `matched_cycles`

---

### `lifecycle_list_expiring` <sub>tool</sub>

- `from` and `to` (`YYYY-MM-DD`) default to today and 90 days after `from`. Past windows work too; a malformed or reversed one fails as `invalid_window`
- `phases` takes `active`, `standard` (default), and `extended`. Narrow with `category`, `tag`, or up to 500 `products`, with or without a version
- 25 events per page by default, `limit` up to 2,500. Each has `date`, `days_from_today`, `extended_until`, and `move_to`
- Releases with no published end date can't appear. `undated_count` counts them, and `undated` names them when `products` is sent
- Events before `from` are outside the window. Check installed versions with `lifecycle_check_versions` to catch support that has already ended
- For an included entry that identifies one product and release in `extended_only` today, `scope[].current_extension` shows the phase and its end date if known, even with zero events. Read `notes` for eligibility and charges
- What to renew in 2027: `{ "products": ["Windows Server 2016", "Ubuntu 22.04", "EKS 1.33"], "from": "2027-01-01", "to": "2027-12-31", "phases": ["standard", "extended"] }`

---

### `lifecycle_list_reference` <sub>tool</sub>

- One `topic` per call: `status`, `matching`, `find_version`, `product_notes`, `categories`, `tags`, `identifiers`, `coverage`, or `data`
- `find_version` says where to read a version or model on each system, `coverage` lists the device brands, AI models, and known gaps, and `data` reports how fresh the catalog is
- For known gaps such as a Chromebook or Synology DSM, the lookup tools point to the maker’s page. For Gemini, choose the Gemini API or Google Cloud link according to where the model runs

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

endoflife.date-specific:

- Names are matched on the server, against a copy of the whole catalog held in memory. What you check is never sent to endoflife.date
- The copy is checked for changes once a day. If that fails, the last one keeps serving and `notice` says when it was built. If the copy omits unreadable products, every tool names them in `notice`. Until a first copy has loaded, tools that need it fail with the retryable `snapshot_unavailable`
- Reads Windows builds and editions; SQL Server, Exchange, and SharePoint builds; `os-release` lines; and the output of commands such as `java -version`
- Keeps apart what has its own dates: a package that a Linux distribution patches itself, and a managed service such as Amazon EKS or RDS
- Text it can't fully explain is a miss that can name the closest product, never a guess

Agent-friendly output:

- Provenance: `checked_on`, `data_generated_at`, and `attribution` on every response, and a `product_url` for each product
- Uncertainty: `date_status` tells a published date from a lower bound (`earliest`) and a missing one. A release without an end date is never reported as supported forever
- Next steps: when nothing matches exactly, `guidance` says what to send instead
- A `limit` above a tool's cap is lowered with a `notice`, or rejected with `LIFECYCLE_CLAMP_LIMITS=false`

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

Allow outbound HTTPS to `endoflife.date` for the catalog and `codeload.github.com` for the optional policy text. Both load at startup and refresh daily. Catalog lookups work while the policy archive is unavailable. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `LIFECYCLE_CLAMP_LIMITS` | Lower oversized page limits and check the first 500 of up to 5,000 inventory items, with a notice. `false` rejects oversized page limits and inventories over 500. The calendar always takes at most 500 products. | `true` |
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

Requires [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+).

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
| `src/index.ts` | Registers the five tools and starts both background loads. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`) and their shared schemas and rendering. |
| `src/services/snapshot` | Loads, validates and refreshes the catalog and product policies independently. |
| `src/services/resolver` | Turns text into a product and a release. |
| `src/services/lifecycle` | Status, dates, upgrade targets, related systems, and notes. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `tests/` | Unit and integration tests, mirroring the `src/` structure. |
| `skills/` | The published `end-of-support-guide` agent skill. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for logging
- Register new tools in the `tools` array of `createApp()` in `src/index.ts`
- Wrap external API calls: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## Data and credit

The catalog and policy text come from [endoflife.date](https://endoflife.date) ([source](https://github.com/endoflife-date/endoflife.date)), MIT, Copyright 2020 endoflife.date contributors. See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

## License

This project is licensed under the Apache 2.0 License. See the [LICENSE](./LICENSE) file for details.

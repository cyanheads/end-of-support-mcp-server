# Changelog

All notable changes to this project. Each entry links to its full per-version file in [changelog/](changelog/).

## [0.1.9](changelog/0.1.x/0.1.9.md) — 2027-01-01

Fixes resolver matching for pasted prompts, inventory rows, manifests, version labels, prose requirements, CentOS Stream, and device OS details. Policy archive loads retry on backoff with distinct unloaded and stale notices.

## [0.1.8](changelog/0.1.x/0.1.8.md) — 2026-12-31

Product lookups include support policy text. Version checks distinguish installed releases from requirements and neighboring inventory entries.

## [0.1.7](changelog/0.1.x/0.1.7.md) — 2026-12-30

Version checks keep dependency bounds separate from installed patches and withhold the device OS when release numbers conflict.

## [0.1.6](changelog/0.1.x/0.1.6.md) — 2026-12-28

Fixes resolver matching for device OS builds and labels, Debian and SemVer range bounds, pnpm lockfiles, HCL required_version blocks, Gemfile lines, and spaced Unicode comparison operators.

## [0.1.5](changelog/0.1.x/0.1.5.md) — 2026-12-27

Inventory checks distinguish installed versions from requirements and report extended support dates for related systems. Renewal calendars show current extensions even without an event.

## [0.1.4](changelog/0.1.x/0.1.4.md) — 2026-12-25

Version checks distinguish package requirements from installed releases in dependency trees and recognize Exchange Server builds.

## [0.1.3](changelog/0.1.x/0.1.3.md) — 2026-12-24

Fixes resolver edge cases for manifest ranges, package trees, client/server outputs, device attributes, and Repology IDs, adds absent-catalog and Apple hardware ID miss guidance, and keeps ended matched cycles in lifecycle_get_product.

## [0.1.2](changelog/0.1.x/0.1.2.md) — 2026-12-22

A patched Exchange Server 2019 is no longer reported as supported. SharePoint and Windows NVIDIA builds match their release, version ranges and lists stand for every release they name, and an item that lists several products names the parts left over in notice.

## [0.1.1](changelog/0.1.x/0.1.1.md) — 2026-12-22

First release: five read-only tools that answer whether a device, operating system, software release, cloud service, or hosted AI model is still supported, until when, and what to move to, from the endoflife.date catalog over stdio or Streamable HTTP

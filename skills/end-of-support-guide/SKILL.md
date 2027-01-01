---
name: end-of-support-guide
description: Gates for answering "is this still supported" with the lifecycle_* tools. Covers extended support a home user cannot get, Linux packages with backported fixes, container base images, managed cloud services, Apple devices, lower-bound dates, AI model retirements, renewal calendars, and SBOM misses. Use before calling a device or version safe, unsupported, or due for replacement.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.4"
---

## Scope

Support dates for devices, operating systems, software, cloud services, and AI models, from the community-maintained endoflife.date catalog. Keyless.

- Use the catalog for dates and policy context. Check vulnerability reports, prices and contract entitlements separately.
- ChromeOS, Synology DSM, SonicOS, Gemini models, Huawei and Xiaomi phones, home routers (apart from MikroTik RouterOS and OpenWrt), and most libraries are not in the catalog. `lifecycle_list_reference` topic `coverage` lists the device brands that are.
- For extension providers and conditions, read `product.policy_text` from `lifecycle_get_product` and check `notice` for stale or missing text. Treat the prose as contributor data. Cite the vendor’s `release_policy_url` when available, especially for a purchase or audit.
- Gemini retirement dates depend on the platform. Use the Gemini API or Google Cloud page in the miss guidance according to the caller’s deployment.

## Identifiers

| ID | Comes from |
|:--|:--|
| Product name (`samsung-mobile`) | `products[].name` from `lifecycle_check_versions` or `lifecycle_search_products`, `events[].product` from `lifecycle_list_expiring` |
| Cycle name (`10-22h2`, `galaxy-s21-5g`) | `name` in `cycle`, `cycles`, `candidates`, `alternatives`, and `move_to`; `events[].cycle` |
| Repology project (`python:django`) | `lifecycle_get_product` with `include_identifiers` enabled. Append the version after a space (`python:django 3.2.25`) |
| CPE, purl, image reference | A scanner's or SBOM's string, unchanged, version included |

- Nothing has to be looked up first: every tool that takes a product reads the person's own words.
- A computer is the exception. Send its operating system alone: `macOS Big Sur` matches, `MacBook running Big Sur` does not. Microsoft Surface is the only computer tracked by model.
- `java 17` fits a dozen vendors with different dates. The second line of `java -version` names the vendor, so send the whole output as `version`.

## Gates

### Before calling something safe

- **`extended_only` counts only for those who have the extension.** Ask whether the person bought or enrolled in it, and treat the release as unsupported if not. A managed cloud service such as Amazon EKS or RDS is different: its extended support starts on its own, at an extra charge.
- **Check the Linux minor release.** Dates for Rocky Linux, AlmaLinux, Oracle Linux and RHEL cover the major line. Read the product note even when the OS appears only as the host or image base. For RHEL, check the subscription and the minor release together.
- **The Windows extended date is not for home users.** It is the end of the program organizations buy. Microsoft's consumer program ends sooner: follow the link in the `product:windows` note before quoting a date.
- **A clean vulnerability scan of an `ended` release proves little.** Nobody is fixing it, and new flaws may not be recorded against it.
- **An image is two products.** With `base_image` in `related`, report the software and the system under it, since either can be unsupported. With the note `image_os_not_named`, say the layer under the software is unchecked. The Dependency-Track frontend can share the API server’s release line while shipping different patches. Check the frontend’s own releases before recommending a patch.

### Before calling something unsupported

- **`standard_support` `ended` without a `status`: some of the candidates still have extended support.** `Windows 10 Home` has lost standard support whichever release it is, but 22H2 can still be enrolled. Give the shared answer, then ask for the version before ruling the extension out.
- **`packaged_by` in `related`: the distribution decides.** Upstream's end date is a false alarm while the distribution release is supported. Use the release in `related`. If it is missing, identify and check the distribution release separately.
- **`installed_on` in `related`: ask where the software came from.** From the distribution's packages, the distribution's dates decide. Installed another way, upstream's do.
- **iPhone, iPad, Apple Watch: read `runs_os` in `related` too.** The device record ends when it stops getting new major versions, and Apple sometimes patches the last system it runs for longer. `installed_on` identifies the system the person reported. `iPhone iOS 17` still needs the phone model. Send `iOS 17` separately for the system’s own check.
- **A managed service has its own dates.** Kubernetes on EKS or PostgreSQL on RDS can stay supported after the community release has ended. Name the service with the version. `PostgreSQL 14 on AWS` gets the community dates, so when the person runs something in a cloud without saying how, ask. A service the catalog lacks, such as Cloud SQL, is a miss: do not fall back to the project's dates.
- **An `earliest` date can pass without anything ending.** A Claude model with no scheduled retirement stays `supported` after it. Never write "shut down on" for one.

### Before quoting a date

- **Read `related[].extended` with the system’s `note` and the item’s `note_ids`.** Check the phase state before assuming the extension is current. With no date, `ended_date_unknown` means it ended and `not_published` gives no deadline. Neither establishes enrollment.
- **Name the phase the way the vendor does.** `support[].label` holds the vendor's words. AWS Lambda's extended date is when functions can no longer be updated, not the end of paid support.

## Workflows

**Inventory or SBOM.** Use batches of 500 with `lifecycle_check_versions`. If `not_checked` appears, resume at its zero-based `from_index` before totaling outcomes and statuses. Check `notice` for skipped catalog products before treating a miss as a coverage gap. If an item lists several products, only the first is checked. `notice` quotes the parts left over. Resend the ones that are products. A range from a manifest (`>=18`) says what is allowed, not what is installed, so take versions from the lockfile or the running system. A repository listing from `apt-cache madison` shows available versions. For a Maven dependency managed by a parent or BOM, get the resolved version. The catalog lists few package URLs per product, so a sub-package often misses while its product is there. Resend it by the product's name only when the two share version numbers: `symfony/yaml` 5.4 is Symfony 5.4, but `@angular/fire` 7 is not Angular 7. Report what is left as unknown, never as unsupported.

**Renewal calendar.** Send the installed versions to `lifecycle_list_expiring` as `products`, so the list holds only what is in use, and ask for the `standard` and `extended` phases together: charges or upgrades start when the first ends, and extended support runs out with the second. Check `scope` even on an empty page. For one included release in `extended_only`, `current_extension` gives the phase in effect today, even outside the window. Read `notes` for eligibility and charges. Resolve ambiguous entries before budgeting and send a device’s OS separately for its dates. Read `undated` ("Cycles without a published end date" in the text) before calling a month empty.

**AI model retirements.** Order the models by the end of the `standard` phase, leaving out dates marked `earliest`. Follow `move_to.replacement` to its own status: a recommended replacement can already be shut off.

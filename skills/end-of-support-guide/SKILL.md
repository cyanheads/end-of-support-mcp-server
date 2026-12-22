---
name: end-of-support-guide
description: Gates for answering "is this still supported" with the lifecycle_* tools. Covers ambiguous Windows and phone answers, extended support a home user cannot get, Linux packages with backported fixes, container base images, missing and lower-bound dates, AI model retirements, and SBOM misses. Use before calling a device or version safe, unsupported, or due for replacement.
license: Apache-2.0
metadata:
  author: cyanheads
  version: "1.0"
---

## Scope

Support dates for devices, operating systems, software, cloud services, and AI models, from the community-maintained endoflife.date catalog. Keyless.

- Dates only. Vulnerabilities, prices, and what a support contract covers come from elsewhere.
- Computers are tracked by operating system, not by model. Microsoft Surface is the exception.
- ChromeOS, Synology DSM, SonicOS, Gemini models, home routers (apart from MikroTik RouterOS and OpenWrt), and most libraries are not in the catalog. `lifecycle_list_reference` topic `coverage` lists the device brands that are.
- The vendor's policy page is the authority. Link `release_policy_url` when a date decides a purchase or an audit.

## Identifiers

| ID | Comes from |
|:--|:--|
| Product name (`samsung-mobile`) | `products[].name` from `lifecycle_check_versions` or `lifecycle_search_products`, `events[].product` from `lifecycle_list_expiring` |
| Cycle name (`10-22h2`, `galaxy-s21-5g`) | `name` in `cycle`, `cycles`, `candidates`, `alternatives`, and `move_to`; `events[].cycle` |
| CPE, purl, image reference | Pass a scanner's or SBOM's string unchanged as `product`, version included |

Names work in every tool, so nothing has to be looked up first. Send what the person said, unsplit. The exception is a computer: send its operating system alone, `macOS Big Sur` rather than `MacBook running Big Sur`.

## Gates

### Before asking for a version

- **An ambiguous answer can still be an answer.** When `standard_support` is set on an `ambiguous_cycle` result, every candidate agrees. `Windows 10 Home` has lost standard support whichever release it is. Say so, then ask for the version only if the exact date matters.
- **Ask in the person's terms.** `products[]` says where to read the version on that device. Relay it instead of asking for "the version".

### Before calling something safe

- **`extended_only` is not "supported".** Free fixes have stopped. What remains usually has to be bought or enrolled in, so say which it is, and treat the release as unsupported if the person has not done that.
- **The Windows extended date is not for home users.** It is the end of the program organizations buy. Microsoft's consumer program ends sooner: follow the link in the `product:windows` note before quoting a date.
- **A clean vulnerability scan of an `ended` release proves little.** Nobody is fixing it, and new flaws may not be recorded against it.
- **An image is two products.** With `base_image` present, report the software and the system under it, since either can be unsupported. With the note `image_os_not_named`, say the layer under the software is unchecked.

### Before calling something unsupported

- **`packaged_by` present: the distribution decides.** It backports fixes under the old version number, so upstream's end date is a false alarm while the distribution release is supported. Report the distribution's dates, checked as an item of its own.
- **`installed_on` present: ask where the software came from.** From the distribution's packages, the distribution's dates decide. Installed another way, upstream's do.
- **`behind_latest` is `unknown` for both** on a Linux distribution, because the version number of a distribution's build does not show which fixes it has.
- **iPhone, iPad, Apple Watch: read `runs_os` in `related` too.** The device record ends when it stops getting new major versions. Apple sometimes patches the last system it runs for longer. To check the installed system, send it as an item of its own: `iOS 15.8` is not a version of the product `iPhone`.
- **A managed service has its own dates.** Kubernetes on EKS or PostgreSQL on RDS can stay supported, or billed as extended, after the community release has ended. Name the service with the version, and when the person runs something in a cloud without saying how, ask.
- **An `earliest` date is a floor, not an end.** This includes one that has passed: a Claude model with no scheduled retirement stays `supported` after it. Never write "shut down on" for it.
- **`product_not_found` is not "unsupported".** Report it as unknown.

### Before quoting a date

- **A null date is not "forever".** `not_published` means support is on and the source gives no end. `ended_date_unknown` means it is over and the source does not say when.
- **`patched_after_end` does not extend support.** A vendor shipped a late patch. Quote the recorded end and mention that the later patch exists.
- **Name the phase the way the vendor does.** `support[].label` holds the vendor's words. AWS Lambda's extended date is when functions can no longer be updated, not paid support, and the product's note says so.

## Workflows

**Inventory or SBOM.** Send everything in one `lifecycle_check_versions` call and group the results by `outcome` and `status`. Settle the ambiguous ones from `standard_support`. Resend each identifier that missed by the product's name: the catalog lists few package URLs per product, so a sub-package often misses while its product is there. Report what is left as unknown.

**Renewal calendar.** `lifecycle_list_expiring` takes the installed versions, not only product names, so the list holds only what is in use. Ask for the `standard` and `extended` phases together: the first is when charges or upgrades start, the second when they end. It lists what ends inside the window. An entry whose `scope` row reads `extended_only` with no events is already on extended support, and `lifecycle_check_versions` says until when. Read `undated` ("Cycles without a published end date" in the text) before calling a month empty. Prices are not in the data.

**Java.** `java 17` fits a dozen vendors with different dates. The second line of `java -version` names the vendor, so send the whole output as `version`.

**AI model retirements.** Order the models by the end of the `standard` phase, leaving out dates marked `earliest`. Follow `move_to.replacement` to its own status: a recommended replacement can be scheduled for retirement or already shut off. The dates cover the provider's own API, and cloud platforms that resell a model set their own.

**Finding a product.** After a miss, `lifecycle_search_products` with one or two words also searches release names, so a codename or a phone model finds its product.

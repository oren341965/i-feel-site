# Product resource organization

Owner instruction: 2026-12-07. Product materials must be discoverable by the existing
agents through one canonical product destination, rather than scattered links.

## Ownership and completion

- Brown owns the material inventory and gap recovery through the existing Assignment/ACK/Result route.
- H01 owns product-page organization, domain-hub links, sitemap and rendered search discoverability.
- H04 verifies image identity, video destination and scope. A generic demonstration must not be described as a model-specific tutorial without evidence.
- H05 checks the public `agent-info.json` and `llms.txt` paths to the same canonical page and materials.
- Relevant vertical agents reuse that destination; do not copy the library into separate pages per agent.
- Record task owner, missing materials, PR, checks, actual deployed URLs and worker read-back separately. Do not count a chat instruction as an ACK or a merged change as worker consumption.

## TC5 reference implementation

Source: `src/data/siemens-tc5-resources.json`. The Astro product page and public
agent profile both consume this record. Group images, videos, projects, planning
tools and documents; preserve original assets and existing URLs.

Canonical destination: `/siemens-tc5/`. Entry points: `/siemens-knx-products/`,
`/knx-switch-advisor/`, `/agent-info.json` and `/llms.txt`.

TC5 routing: H01/H04/H05 maintain the material; V01 villas, V02 new apartments,
V04 penthouses and V06 developers reuse it for KNX projects. V03 resident upgrades
does not receive KNX/new-infrastructure offers. Other routes require a relevant
verified project need; do not imply that a room interface replaces BMS or an AV system.

## Subsequent product work

Before creating content, look for an existing canonical product page and resource
record. Inventory public assets and identify the responsible existing agent route.
Link each verified asset once in the product record and expose the record through
the existing public profile. Link the domain hub and llms index to the product page.
Keep customer files, private correspondence, offers, contact lists and credentials
out of public assets and records.

Follow AGENTS.md: isolated work branch, editorial review, build/checks and Draft PR.
Merge requires explicit owner approval. After approved deployment, run verify-live
and the required Search Console workflow. Installing the updated skill and proving
runtime consumption are separate operations; no scheduler or access changes are
authorized by this organization rule.

# end-of-support-mcp-server - Directory Structure

Generated on: 2027-01-01 04:41:56

```text
end-of-support-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   └── template.md
├── docs/
│   └── design.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── end-of-support-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── mcp-server/
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── check-versions.tool.ts
│   │       │   ├── get-product.tool.ts
│   │       │   ├── list-expiring.tool.ts
│   │       │   ├── list-reference.tool.ts
│   │       │   └── search-products.tool.ts
│   │       └── shared/
│   │           ├── answer-each.ts
│   │           ├── catalog-filters.ts
│   │           ├── cycle-schemas.ts
│   │           ├── guidance.ts
│   │           ├── list-page.ts
│   │           ├── maker-pages.ts
│   │           ├── optional-text.ts
│   │           ├── reference-topics.ts
│   │           ├── render-lifecycle.ts
│   │           ├── render-version-check.ts
│   │           ├── response-meta.ts
│   │           └── version-check.ts
│   ├── services/
│   │   ├── lifecycle/
│   │   │   ├── behind-latest.ts
│   │   │   ├── calendar-date.ts
│   │   │   ├── move-to.ts
│   │   │   ├── phase-ends.ts
│   │   │   ├── product-notes.ts
│   │   │   ├── related-records.ts
│   │   │   ├── select-notes.ts
│   │   │   ├── support-scope.ts
│   │   │   └── support-status.ts
│   │   ├── resolver/
│   │   │   ├── build-number.ts
│   │   │   ├── cycle-hit.ts
│   │   │   ├── cycle-numbers.ts
│   │   │   ├── filter-cycles.ts
│   │   │   ├── find-cycle.ts
│   │   │   ├── find-host.ts
│   │   │   ├── find-image.ts
│   │   │   ├── find-model.ts
│   │   │   ├── find-others.ts
│   │   │   ├── find-product.ts
│   │   │   ├── find-runtime.ts
│   │   │   ├── find-service.ts
│   │   │   ├── identifiers.ts
│   │   │   ├── inventory-rows.ts
│   │   │   ├── known-words.ts
│   │   │   ├── list-parts.ts
│   │   │   ├── locate-services.ts
│   │   │   ├── maven-version.ts
│   │   │   ├── name-keys.ts
│   │   │   ├── normalize.ts
│   │   │   ├── os-release.ts
│   │   │   ├── other-product.ts
│   │   │   ├── package-tree.ts
│   │   │   ├── powershell-table.ts
│   │   │   ├── product-hit.ts
│   │   │   ├── product-line.ts
│   │   │   ├── python-marker.ts
│   │   │   ├── read-cycle.ts
│   │   │   ├── resolve.ts
│   │   │   ├── resolver-tables.ts
│   │   │   ├── resolver-types.ts
│   │   │   ├── search-catalog.ts
│   │   │   ├── service-tables.ts
│   │   │   ├── shared-name.ts
│   │   │   ├── spelled-text.ts
│   │   │   ├── suggest-name.ts
│   │   │   ├── tidy-text.ts
│   │   │   ├── vendor-image.ts
│   │   │   ├── version-range.ts
│   │   │   ├── version-token.ts
│   │   │   ├── windows-cycles.ts
│   │   │   └── year-names.ts
│   │   └── snapshot/
│   │       ├── policy-archive.ts
│   │       ├── policy-service.ts
│   │       ├── snapshot-index.ts
│   │       ├── snapshot-service.ts
│   │       ├── snapshot-types.ts
│   │       └── upstream-schema.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   └── server-config.test.ts
│   ├── fixtures/
│   │   ├── LICENSE-endoflife.date.txt
│   │   ├── products-full.2026-12-22.json.gz
│   │   └── resolver-cases.json
│   ├── fuzz/
│   │   └── tools.fuzz.test.ts
│   ├── helpers/
│   │   ├── catalog.ts
│   │   ├── commonmark.ts
│   │   ├── fake-upstream.preload.ts
│   │   ├── lifecycle.ts
│   │   ├── loaded-service.test.ts
│   │   ├── loaded-service.ts
│   │   ├── maker-guidance.ts
│   │   ├── policy-archive.ts
│   │   ├── rendered-fields.ts
│   │   ├── resolution.ts
│   │   ├── scripted-upstream.ts
│   │   ├── stdio-server.ts
│   │   └── tool-calls.ts
│   ├── integration/
│   │   ├── stdio-server.int.test.ts
│   │   └── tool-contracts.int.test.ts
│   ├── services/
│   │   ├── lifecycle/
│   │   │   ├── behind-latest.test.ts
│   │   │   ├── calendar-date.test.ts
│   │   │   ├── move-to.test.ts
│   │   │   ├── phase-ends.test.ts
│   │   │   ├── product-notes.test.ts
│   │   │   ├── related-records.test.ts
│   │   │   ├── select-notes.test.ts
│   │   │   ├── support-scope.test.ts
│   │   │   └── support-status.test.ts
│   │   ├── resolver/
│   │   │   ├── filter-cycles.test.ts
│   │   │   ├── find-others.test.ts
│   │   │   ├── hostile-input.test.ts
│   │   │   ├── installed-version.test.ts
│   │   │   ├── inventory.test.ts
│   │   │   ├── normalize.test.ts
│   │   │   ├── os-release.test.ts
│   │   │   ├── resolve-cycle.test.ts
│   │   │   ├── resolve-host.test.ts
│   │   │   ├── resolve-product.test.ts
│   │   │   ├── resolve-service.test.ts
│   │   │   ├── resolver-cases.test.ts
│   │   │   ├── resolver-tables.test.ts
│   │   │   ├── search-catalog.test.ts
│   │   │   ├── suggest-name.test.ts
│   │   │   ├── version-range.test.ts
│   │   │   └── windows-cycles.test.ts
│   │   └── snapshot/
│   │       ├── policy-service.test.ts
│   │       ├── snapshot-index.test.ts
│   │       └── snapshot-service.test.ts
│   ├── smoke/
│   │   └── definitions.smoke.test.ts
│   └── tools/
│       ├── catalog-states.test.ts
│       ├── check-versions.tool.test.ts
│       ├── counters.test.ts
│       ├── dependency-inputs.tool.test.ts
│       ├── every-field-rendered.test.ts
│       ├── get-product.tool.test.ts
│       ├── guidance.test.ts
│       ├── limits-rejected.test.ts
│       ├── limits.test.ts
│       ├── list-expiring.tool.test.ts
│       ├── list-reference.tool.test.ts
│       ├── long-calls.test.ts
│       ├── minor-support.test.ts
│       ├── product-identity.test.ts
│       ├── related-support.test.ts
│       ├── rendered-text.test.ts
│       ├── resolver-inputs.test.ts
│       ├── response-weight.test.ts
│       ├── search-products.tool.test.ts
│       └── upstream-text.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── THIRD_PARTY_NOTICES.md
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._

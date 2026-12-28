# Development Workflow

## Commands and Hooks

Read root and affected-package `package.json` scripts before choosing commands.
Use the pinned pnpm version and preserve overrides/patches in
`pnpm-workspace.yaml` during dependency changes.

Root `tsconfig.json` owns the ESNext target; active workspace packages inherit it.
Explicit standard-library lists also use ESNext, retaining each host's DOM/worker
types. Studio's Vite bundle and generated/projection TypeScript checks target
ESNext as well. The generated-module test compiler loads only the ESNext standard
library, avoiding browser-library work in strict server-module checks. The
billing fixture uses the workspace TypeScript compiler for strict ESNext
diagnostics on its large closure and the same runtime transpilation path.
Generated-module oracle tests reuse `generatedTypeScriptCompilerOptions` from
codegen's `test/helpers/compiled-typescript.ts`; NodeNext checks retain their module
resolution settings. This keeps strict diagnostics while avoiding default DOM
libraries and unrelated ambient test types, including under root V8 coverage.
Root coverage and Codegen's package runner share the 30-second generated-module
test budget from `test/helpers/vitest-budget.ts`. These integration cases include
strict TypeScript compilation and runtime checks; the budget is not a performance
acceptance threshold.
Project-runtime's `project-implementation.test.ts` and the two strict generated
execution cases in `cdm-rune-implementations.test.ts` use that same budget in the
package and root coverage runners. The CDM removal/signature checks and other
runtime tests retain their default budgets.
Codegen's isolated Python workflow builds only its dependency graph. Shared
implementation fixtures therefore import pure publication selection from the CDM
catalog module, without loading source publication/storage or project-config.
Integration tests that publish, lock and install bundles run in Project Runtime
against Codegen's built exports. The full curated publisher separately builds
the project-runtime dependency graph.
Runtime engine requirements remain those declared in each package manifest. Development
and CI use Node 26.13.0 LTS from the root `.node-version`; setup-node steps share
that file. This tooling baseline does not change published package compatibility
or the independent Cloudflare workerd/V8 and browser engine feature sets.
ESNext preserves native decorators that supported Node engines cannot execute.
Codegen's build and Vitest plugin share `scripts/explicit-decorators.ts`, lowering
only the existing authored instrumentation decorators with the newest named
compiler target (ES2025). The post-build pass regenerates those JavaScript files
and source maps from their TypeScript source; declarations and projections retain
ESNext. Do not widen its decorator matcher or inject new instrumentation sites.

Generated model decorators are a separate public emitter feature, enabled by
default. Generated-module execution tests use `transpileGeneratedTypeScript` to
lower decorated modules to ES2025; source and strict diagnostics stay ESNext.
Studio's Sucrase execution/validation paths request `typescript.decorators: false`
and receive equivalent registration calls from the same definition builder.
Downloads and Code previews keep decorators enabled. Do not broaden the authored
instrumentation lowering pass to accommodate generated model decorators.

- The pre-commit hook runs `lint-staged`, applying Oxlint fixes before formatting staged JS/TS files with oxfmt; JSON-family files are formatted directly. Formatting runs last so import rewrites cannot leave CI style drift. The pre-push hook runs type checking. Prefer the existing `simple-git-hooks` / `lint-staged` setup for hook changes.
- `SKIP_SIMPLE_GIT_HOOKS=1` bypasses hooks; report skipped verification when relevant.
- After codegen render changes, run `pnpm --filter @rune-langium/codegen run build` so consumers receive updated dist output.
- After switching stacked branches, force affected TypeScript builds with `pnpm --filter <package> exec tsc -b --force` before testing consumers. For Codegen, follow a forced compiler run with its package `build` to reapply explicit decorator lowering. Incremental build caches can leave `dist` from the previous branch; source-only tests do not verify those exports.
- The Cloudflare combined build rebuilds `@rune-langium/instrumentation-core`, `@rune-langium/core` and `@rune-langium/worker-core` before bundling Studio and Pages Functions; both consumers resolve those packages through their compiled exports.
- The combined build excludes `.map` files from all public asset copies while retaining original build maps locally. Its static-output preflight rejects source maps and files above Cloudflare Pages' 25 MiB limit, and logs the largest asset. Run `pnpm --filter @rune-langium/docs test` for packaging regressions and `pnpm run build:cloudflare` for the complete artifact check.
- For temporary Pages diagnostics, set the non-secret `INSTRUMENTATION_*` values in the build environment. The combined build writes only those values to the generated root `wrangler.toml`; rebuild and redeploy to enable or remove them. Keep secrets in Cloudflare.
- Base development PRs on `develop` and promote through a `develop` to `master` PR. Pages and production Workers deploy from `master`. Refresh the hosted `develop` preview on demand with the [Pages deployment API](https://developers.cloudflare.com/api/resources/pages/subresources/projects/subresources/deployments/methods/create/).
- Use root `pnpm dev` for Studio hot reload with local Workers and Pages Functions. Keep the proxy paths and worker ports together in `apps/studio/scripts/dev-services.mjs`. See the [Studio local development instructions](../../apps/studio/README.md#local-development-with-cloudflare-services) for seeding local storage.

## React lifecycle checks

For Studio React changes, run `pnpm run doctor:ci --base <base-sha>` alongside
focused lifecycle tests. The PR lint job fetches the merge commit's parents,
verifies the exact base ancestor and blocks newly introduced React Doctor errors; existing findings are compared
against the same base rather than silently waived. Unsafe assertions on fallible
lookup results are errors. This scan uses the installed tool without its remote
score or dependency service.

Use the shared `useLatestRef` for callbacks that need the latest committed value;
do not update such refs during render. Test transitions from ready to pending
and back, replacement during asynchronous work, cancellation and kept-alive hidden
views. The shared browser fixture rejects page crashes, uncaught client exceptions
and Studio's render-error screen. Static checks do not prove snapshot/source
ownership or replace these runtime checks.

## CDM example data CI

Hosted preparation changes: generate the client driver with
`node apps/cdm-example-data-worker/scripts/build-driver.mjs` (never edit its JSON
bundle), run `check:driver`, regenerate Wrangler types after binding changes, and
run the data-worker, worker-core execution and Studio preparation gateway/client
tests. The data-worker suite exercises real Miniflare D1, Worker Loader, private
RPC and network denial, with the same example queries on native SQLite.
Prototype changes also require project-config preparation/revision tests,
Studio preparation/Save/session tests and the optimized `prepared-workflow.spec.ts`
journey, which verifies isolated calculation and explicit offline persistence.
It covers valid, invalid and unavailable base-provider checks, plus rejection of
invalid prepared data. Runtime-capture tests cover unsaved module and driver edits.
Run J29 when changing schema/validation lifetimes; reference-view publication must
not restart an unchanged captured-project operation.
Keep its numeric GitHub-ID allowlist closed by default. The combined Pages build
adds the private execution binding only when `CDM_EXAMPLE_EXECUTION_ENABLED=true`;
the default build must work before the private Worker has been deployed.

The CDM example's reference-data workflow is `.github/workflows/cdm-example-data.yml`
in this repository. It is gated on example-specific setup/activation, runs only
on the default branch, and acquires six benchmark series and private SONIA OIS curve captures independently. It applies
reviewed Drizzle migrations through Wrangler and publishes complete D1/R2 snapshots;
publication reuses the existing `CLOUDFLARE_API_TOKEN` upload secret, which must
include D1 access for this example's database as well as R2 access.
Manual `verify_access` dispatch exercises that credential using a zero-row D1
update and temporary R2 object readback/cleanup, separately from publication.
It does not deploy a Worker or update project pins. Its read service and ORM live
only in `apps/cdm-example-data-worker`. Use `db:generate` after schema changes,
commit SQL and metadata together, and run `db:check`, the package tests, build and
type checks. These tests use native SQLite and Miniflare matching Wrangler's own
runtime version; they require no cloud credentials. See the service README for
manual backfills, offline v1 imports and activation variables.

## Browser CI Dependencies

For expression and composition edits, run the core source-region and linked-scope
tests, Studio parser-worker and expression-document tests, and the visual-editor
expression builder and round-trip suites. In managed Chromium, use
`test/e2e/workflow-function-builder.spec.ts` to exercise Source and Canvas
against a local workspace. Verify the published file and Undo against the original
bytes, including comments and line endings.

Change feedback: run Studio's `change-feedback`, `ChangeFeedbackText`, SourceEditor,
CodePreviewPanel and FormPreviewPanel unit suites. The real-browser
`test/e2e/change-feedback.spec.ts` checks both edit directions, quiet origins,
inert/temporary removals, exact sample JSON and reduced motion. It also checks
Structure-origin edits, Graph targets and quiet canvas movement. Run against an
owned local Vite server and preserve existing development servers. The same suite
is included in the optimized pre-merge `candidate-polish` project. Visual cues
are not proof that a model edit or persistence operation succeeded; the existing
canonical edit, source-publication and Save checks remain authoritative.

The main CI matrix runs the complete package suite (`lint-and-test`) and root V8
coverage (`coverage`) in parallel, each with the existing 30-minute job limit.
They share fixture installation and build steps; lint, corpus verification and
inventory uploads run once in `lint-and-test`, while Codecov consumes only the
coverage job's report. Both jobs must pass before merge. Test selection, coverage
thresholds and per-test budgets are unchanged.
The package suite runs one package at a time, leaving Vitest to manage the
runner's CPU parallelism. The unchanged rename-cascade 100 ms guard runs first
in a single-worker step. Only the subsequent recursive run sets
`RUNE_CI_RENAME_GUARD_SEPARATE=1` to exclude that file in visual-editor; other
package test commands, local defaults and root coverage remain unchanged.

The pre-merge candidate UX suite runs on four `ubuntu-latest` jobs with one
Playwright worker per runner. Each shard lists the full candidate plan, writes
its own manifest/reports/traces, and sanitizes its evidence before upload. The
aggregate gate requires every planned test exactly once, every required journey
record (64 on the current suite) with a clean first-attempt verdict and budgets,
matching run/head identity, and successful redaction for every shard. On a
failed-job rerun, GitHub reuses successful jobs. The downloader selects the
latest artifact by shard name within the run, and the aggregate manifest
records the attempt that produced each shard. The stable `studio-ux-candidate`
artifact keeps the original shard evidence and adds a combined Playwright JSON
report, browsable HTML report, and a root `report/run-manifest.json`. The ordinary
local `test:ux-candidate` command remains unsharded and retains its full-suite
teardown.
ZIP redaction preserves the original archive entry set; synthesized directory
entries break Playwright's blob-report merger even when the ZIP can be read.
Embedded report ZIPs are decoded and sanitized, then protected while surrounding
HTML/JSON is redacted. Credential-shaped Base64 sequences must never be rewritten
as raw text; structured token fields must still be removed before restoring payloads.

The `studio-a11y` job removes the runner image's priority-1 Azure HTTP entry from
`/etc/apt/apt-mirrors.txt` before Playwright installs Ubuntu dependencies. The
image's official HTTPS archive/security fallbacks and priorities remain intact;
APT signature verification and the existing test commands are unchanged. This
avoids the upstream [Azure mirror stall](https://github.com/actions/runner-images/issues/14594)
without retry loops or larger timeout budgets. The step is a no-op when the
runner has no mirror list.

## Form Dependencies

`@zod-to-form/react@0.13.1` exports the shared `SectionRenderer` used by custom Inspector layouts, from [zod-to-form PR #222](https://github.com/pradeepmouli/zod-to-form/pull/222). Use that public export directly. Keep exact core/React package declarations and workspace overrides aligned, and recheck configured Inspector sections when upgrading.

Keep Studio's explicit `Input: {}` override in its canonical form component map.
The shadcn preset alone falls back to native HTML for uncontrolled text fields;
verify the generated form imports the shared Input and renders its `data-slot`
and focus treatment. Do not replace canonical configuration validation to style
workspace settings.

Studio's z2f adapter re-exports design-system labels, descriptions and errors and
visual-editor's shared FieldTemplate. Keep its generated-checkbox alignment hook;
do not recreate form composition or validation to adjust spacing. After changing
shared controls, run Studio and visual-editor units/type-checks, then the optimized
candidate suite, including `control-spacing.spec.ts` for native selection,
keyboard focus, generated checkbox alignment and compact field rhythm, and
`specialized-controls.spec.ts` for cardinality errors, namespace filtering and
source-picker keyboard selection. That suite records matched picker screenshots
and geometry in light/Daikonic at 1280px and 390px for visual comparison.
Public control-prop changes also require the [design-sync preview and contract
checks](../../.design-sync/NOTES.md#build); its hidden preview tree has a separate
TypeScript project and is outside workspace package type-checks.

Keep `@zod-to-form/vite` exactly pinned to `0.5.3` in Studio and visual-editor for the unified configuration contract. Babel 8 requires Node `^22.18.0 || >=24.11.0`; the current jsdom 31 test toolchain requires the higher range `^22.22.2 || ^24.15.0 || >=26.0.0`. Published package engine declarations retain that combined supported range; the root tooling engine requires Node >=26.13.0. Older Node 22/24 releases and Node 23/25 are unsupported. The previous `0.4.8` plugin compatibility pin applied to the old Node 22.13 floor.

## Dependency Compatibility and Audit Exceptions

`drizzle-orm@0.45.4` has a declaration-only patch for its SQLite proxy callback.
It reuses the package's existing `SqliteRemoteResult` so an absent `.get()` row
is permitted, matching `mapGetResult` at runtime. Both ESM and CommonJS
declarations are patched; runtime JavaScript is unchanged. The catalog and hosted
read connection share `sqliteProxyResult`, preserving `undefined` for a missing
row and arrays for `.all()`/`.values()`. Remove the patch when upstream callback
types accept the absent-row case; retain native SQLite and isolated D1 regressions.

`@xyflow/react@13.0.3` uses changesets and split stores. Keep batched graph
updates on the upstream changeset API. Its ESM bundle also has a module-local
ResizeObserver patch in `patches/@xyflow__react@13.0.3.patch` to defer both node
and viewport measurements. Each observer coalesces by target and clears queued
measurements when disconnected. Deferring only one of the two observers still
reproduces native observer errors while resizing the Explore center panes.
Recheck those errors, semantic zoom geometry and graph selection after reference
hydration before removing or rebasing the patch.
`selected-object-polish.spec.ts` covers zoom, pane resize and selection, and
J04c checks that the selected node remains visible after reference hydration.

`@lspeasy/core@3.0.2` imports `type-fest` in its published declarations without declaring the dependency. The workspace package extension supplies `type-fest@5.10.0` so type checking cannot pick up an incompatible hoisted copy from another tool. [Upstream issue #307](https://github.com/pradeepmouli/lspeasy/issues/307) tracks removal after the package declares its own dependency.

`langium-zod@0.12.4` declares its own `x-to-zod` range starting at 0.10.11. Keep that upstream range and verify generated Zod schemas and the domain surface when the resolved converter changes.

`patchedDependencies` applies a nesting/AST traversal guard to every transitive `braces@3.0.3` copy used by development tooling. The patch backports only the structural guards from [upstream PR #82 at commit `1f11eb5`](https://github.com/micromatch/braces/pull/82/commits/1f11eb558be9ea0cda87861408bb766e2e714086); it does not include that PR's separate range or parent-queue changes. Parsing permits at most 128 nested brace/parenthesis containers. Recursive walkers reject child depth over 128, child cycles and more than 65,536 visits with `SyntaxError` / `ERR_BRACES_COMPLEXITY`. Shared acyclic children remain valid. Terminal nodes add an edge, so 127 parsed containers leave room for a literal leaf in subsequent traversal. These bounds do not limit Cartesian expansion cardinality or arbitrary AST property getters.

Run `node --test scripts/braces-patch.test.mjs` after install or dependency changes; CI verifies the patch through the actual Stylelint dependency. The test's optional `BRACES_TEST_PACKAGE` path allows comparison against an unpatched package without changing workspace resolution.

The audit still identifies the patched package as version 3.0.3, so `auditConfig.ignoreGhsas` remains limited to `GHSA-vfj7-8cjw-p6xm`. This version-based exception accompanies a local runtime mitigation; it does not mean npm has published a fixed release. [Issue #572](https://github.com/pradeepmouli/rune-langium/issues/572) tracks replacing the backport and removing the exception when that release is available. Use `pnpm audit --prod` to check the production tree separately.

Keep core’s Langium dependency range at `^4.4.0` while verified reference locks use `langium@4.4.0`. The project runtime uses that range to check serialized toolchain compatibility. The lockfile can still resolve a compatible newer patch.

Keep TypeScript `6.0.3` in docs and the `typescript-classic` alias in codegen: TypeDoc's peer range and codegen's compiler API need that release, while normal workspace compilation uses TypeScript 7.

The October dependency refresh uses React/React DOM `19.3.1` and Zod `4.6.7` in both manifests and workspace overrides. Mutative 2 retains the producer API but changes patch ordering and patch-value identity; verify forward/inverse replay, edit reconciliation and source synchronization when upgrading it. Camelcase 10 requires Node 22, within the existing supported range.

The October 26 dependency refresh uses react-day-picker 10 through the shared
Calendar wrapper and vscode-languageserver 11. The December dependency refresh uses resolver 7.0.10.
`@zod-to-form/react@0.13.3` and `@zod-to-form/vite@0.5.3` declare support
for resolver 5 and 7.0.8 onward in the 7.x series. Recheck generated form validation,
error display and submission when upgrading the resolver. TypeDoc and the
codegen compiler-API alias retain TypeScript 6.0.3, while workspace compilation
uses TypeScript 7.0.2. The root OpenTelemetry API override stays at 1.9.1 because
react-doctor's Sentry/OpenTelemetry 2.12 SDK peers exclude 1.10; remove the cap
when that dependency chain declares support. Do not suppress peer checks. Miniflare retains its scoped Undici 7 override at
7.30.2 for the HTTP parser fixes; do not force its consumers onto Undici 8.

The November 24 audit reports one development-tool advisory.
`minimatch@10.2.6` is affected by
[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), but forcing
v11 breaks TypeDoc 0.28.20's `Minimatch.matchOne` call during entry-point discovery.
Use an upstream-compatible TypeDoc release before replacing its matcher. Preserve
compatible versions for the legacy production v3/v5 consumers. The prior
[deepmerge advisory](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) was withdrawn.
The `@esbuild-kit/core-utils>esbuild` override moves Drizzle Kit's legacy
development loader to the patched 0.25 line for
[GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99).
Run the data worker's `db:check` when changing this override.

After CodeMirror updates, run `pnpm dedupe` and check `pnpm why -r @codemirror/state @codemirror/view`. Studio and its LSP client must resolve the same state/view classes; duplicate copies make editor extensions and workspace overrides incompatible. Force affected TypeScript builds afterward to invalidate cached module resolutions.

Core's Langium dependency range is also the accepted serialized-reference format
range in `projectToolchainDiagnostics`. Keep its `^4.4.0` compatibility floor
while resolving the current 4.4.x patch in the lockfile. Raising that floor with
`update --latest` rejects already published 4.4.0 cohorts and existing project
locks. Only narrow it deliberately with migration/publication planning and the
reference restore tests; fixtures must not be rewritten merely to hide that break.

## Production UX checkout

Before merging Studio UX changes, build the workspace dependencies and run
`pnpm --filter @rune-langium/studio run test:ux-candidate`, which rebuilds Studio
before testing its optimized output. The browser CI job runs
this gate on every PR and uploads `dist/ux-candidate`: journey manifest,
screenshots, failed-test traces and Playwright reports. Its owned strict-port
preview serves the optimized candidate bundle through the same static-asset
substitution fixture used by manual candidate reviews; public hosted APIs remain
real. This tests candidate frontend code against deployed services, not candidate
Pages Functions. Function changes still require their unit/integration checks.
The post-deployment freshness gate is excluded because a candidate is intentionally
not deployed. All other production UX journeys plus focused Export, reading-space,
recents and nested-validation cases run with zero retries. Time budgets match the
deployed suite except `formRender`, which is 8 seconds here because GitHub's shared
runners vary in speed (`CANDIDATE_TIMING_BUDGETS` in `test/prod-ux/timings.ts`).
The candidate polish cases also cover inherited enum options after native row
drops, required scalar grid editing in both themes, byte-preserving source-doc
folding, metadata semantics, native built-in mappings/pattern execution, and Export's vertical split. These cases and child
annotation persistence use the shared `studio-test` fixture so candidate reviews
exercise built assets rather than the deployed frontend.
Focused tests (`test.only`) are forbidden, so an accidentally committed focus
cannot silently reduce the pre-merge gate's coverage.
The candidate suite includes native namespace override/Extend journeys: read-only
siblings, multiple local files sharing a reference namespace, real-worker execution,
receipt-backed export, and reload persistence. Their pinned artifact fixtures use
the canonical resolver and serialized decoder; only HTTP transport is replaced.
CI authenticates public CDM GitHub GETs through a Node-only transport so shared
runner IP rate limits do not block source discovery. The credential never enters
browser requests or Playwright's API tracing; other hosts, repositories, methods
and redirects are excluded. Response bytes still come from GitHub, without fixtures
or response caching. Local/deployed reviews remain anonymous unless this candidate-only
transport is explicitly configured.
Candidate runs exercise the candidate `/api/reference-source` handler in Node
against live GitHub bytes, with the same restricted CI authentication transport;
Pages route cache/failure/allowlist behavior has separate function tests. This
exception is recorded in candidate metadata; other backend endpoints stay deployed.
Explore exposes its authoritative project/reference
loading state as `aria-busy`; restored-layout checks wait for readiness within the
existing workbench deadline before searching its inventory.
Before any UX evidence upload, `apps/studio/scripts/redact-test-artifacts.mjs`
scrubs signed LSP socket paths, session JSON and bearer headers from manifests,
trace ZIP resources/events and embedded HTML report archives. Upload is gated on
successful sanitization, including on failed test runs; unreadable archives fail
closed with their file/nested-entry location and byte count. The collector also redacts its text sinks before persistence. Keep the
real Playwright response/warning canary and embedded-report tests in the candidate
gate. Tracing remains enabled for failure diagnosis; this does not change browser
or Worker instrumentation. Production builds omit untagged instrumentation unless
`VITE_ENABLE_INSTRUMENTATION=true`, and runtime diagnostics remain separately gated.
The candidate teardown rejects empty reports, degraded or blocked journeys and
retried evidence, including soft codegen failures and timing-budget findings.
Keep assertions about warning-free acknowledged edits and the selected root's
visible generated declaration, rather than successful Save/download alone.
Geometry assertions measure panes and wait for finite layout animations before
comparing content-sized editors; use exact accessible names when focus controls
share a pane name. Reuse these helpers in local and production tests.

`pnpm --filter @rune-langium/studio run test:prod-ux` exercises the deployed Studio.
Smoke and UX suites share `loadCurrentCdm` in `test/helpers/workspace-launcher.ts`:
select a release, review its closure, Save, and wait for a visible reference type.
The project-reference flow publishes verified source/index inventory before
semantic linking finishes; legacy-loader spinner assumptions do not apply to
that flow. Semantic readiness remains separate from source visibility.

Reference startup changes: run `project-reference-view`, `use-project-reference-view`
and `StudioToastProvider` unit suites, then optimized J20/J29. Verified source/index
publication must remain separate from semantic readiness; cover requests queued
while linking, cancellation and workspace changes. J20 retains its 10-second
source-open budget, exact source comparison and no-artifact-refetch assertion.

Inspector latency changes also run the `curated-declaration` service/worker,
`curated-declaration-client` and `CuratedDeclarationInspector` unit suites, then
optimized J04c, J05, J9, J19 curated-readonly and J28. Cover managed capture reads
without legacy artifact fetches, capture replacement, worker cleanup and
cancellation. Function selection must retain Studio's full implementation editor.
Closure publication changes also run `parser-worker-closure`, `project-reference-view`
and `use-project-reference-view` tests: identity-only replies must contain the
complete linked closure, preserve local inheritance and overrides, leave unrelated
documents deferred, and reject identities outside the verified capture.
J05 measures populated declared fields separately from fully linked readiness;
retain its existing 3-second first-content budget.

J23–J28 cover workspace YAML in both themes, named Export targets and retained
outputs, Rune JSON metadata/Choice reopen, workspace selection isolation, failed
example repair, and blank workspaces returning from reference review to Explore.
J29 adds live pinned CDM gas-example selection/validation in Object builder,
source-preserving reload and execution-catalog input binding. It exercises the
published examples and actual workers without fixture endpoint substitution;
returned Rune diagnostics are distinct from validator exceptions. The gas cases
retain six actual Rune issues and disclose canonical union alternatives; they
check multiline diagnostic geometry in both themes and reject premature missing-type
warnings after reload. Binding the
catalog input is not acceptance of its full business-event execution.
`test/e2e/prod-review-polish.spec.ts` checks narrow desktop workspace identity at
Medium/Large text, the Git recovery route, generated-code reading height and
light dock/code contrast. The contrast scan includes the dock headers that the
broader J17 sweep excludes as third-party chrome.
Local and production wrappers reuse those journey helpers and preserve operation
evidence across reloads. J17 sweeps both themes; the fixed-dark-theme exception is
retired. Set `PROD_UX_DESKTOP_ONLY=1` for a desktop-only production run, including nested
reload steps. The default suite and local viewport tests retain phone coverage.

Use the existing `codeMirrorDocument` helper to compare source bytes across reload:
CodeMirror's rendered DOM is virtualized and is not the full document. Review the
manifest, screenshots, traces, endpoint checks and canonical deployment separately;
a passing selector does not establish that the visible state is useful. Keep real
production failures visible instead of weakening assertions or adding ledger entries.
Production journey teardown also fails on premature `ComputedScopes`, detached
`AST node has no document`, and cyclic reference resolution errors, retaining the
console evidence and a failing manifest verdict. J20 checks both original source
bytes and a ready function preview before its cold/warm checkpoints and cache
request comparison. Source opening has a 10-second budget; subsequent preview
readiness uses the `formRender` budget: 5 seconds deployed, 8 in the candidate gate.
Gate errors name recorded operations that exceeded these budgets. Network
cancellations remain separate evidence and do not establish the degradation cause.
Blank-reference ready checkpoints require selected Inspector content, not only
the declaration inventory or preview form.
Reference-view changes require `project-reference-view` service/provider and
parser-worker tests, including namespace overrides, concurrent publication,
retry recovery and cancellation during scope preparation. J03 and J28 exercise
the live Nightly closure; preserve their warning checks and the stable-release variant.
To validate candidate assets against live endpoints without deploying, serve an
owned optimized preview and set `PROD_UX_ASSET_ORIGIN=http://127.0.0.1:<port>`.
The isolated checkout context substitutes only Studio static assets while retaining
the deployed page origin and real endpoint requests. Label this candidate coverage,
not production deployment acceptance; the default run uses deployed assets.

## Public CLI and LSP dependency closure

The CLI and LSP server ship compiled modules rather than bundled workspace
dependencies. Their full runtime closure, including project-config,
project-runtime, curated-schema and instrumentation-core, must remain publishable
with public scoped access. `node --test scripts/package-publication.test.mjs`
checks that closure in CI. Build and inspect local `pnpm pack` artifacts when
changing exports or package metadata; packing is not registry publication.

## Generated Sources


Do not hand-edit generated AST, Zod, editable-domain, or conformance files.
Change the grammar, generator inputs/configuration, or authoritative generator,
then regenerate the affected surface:

```bash
pnpm --filter @rune-langium/core run generate
pnpm --filter @rune-langium/core run generate:zod
pnpm --filter @rune-langium/core run generate:domain
pnpm --filter @rune-langium/visual-editor run generate:schemas
pnpm --filter @rune-langium/codegen run generate:sql-node-types
```

Run only the generators affected by the change.

After public API changes, run `pnpm --filter @rune-langium/docs run docs:api`
and refresh each affected tracked `skills/rune-langium-*` bundle from its
`apps/docs/skills/` output. Remove obsolete reference files when the generated
layout changes; retaining them can advertise exports that no longer exist.
The package command runs from `apps/docs`: Skillit's `llmsTxtOutDir` is relative
to that working directory, so `public` refreshes the tracked LLM API indexes
in `apps/docs/public/`. The postprocessor removes generated trailing whitespace.
Include those generated indexes with API removals. Codegen API generation targets
its outbound `/export` entry; the root barrel is intentionally empty. This does
not imply generated coverage of `/import` or `/rosetta`.
Domain generation applies the same safe lint fixes as the commit hook before
formatting, so its type-only imports reproduce in CI.
The pinned `langium-zod@0.12.4` patch retains setters for contained-node unions, including recursive `RosettaAttributeReference.receiver`. Union setters use the canonical dehydrated field type; mixed primitive/node unions remain excluded. Core's generator and public-domain tests cover this surface. Remove the patch after an upstream release supports these operations and regeneration preserves the exported API.
Langium CLI 4.4.0 grammar generation is verified on the Node 26.13.0 tooling
baseline. The former `Invalid URL` limitation on Node 24/26 no longer applies to
this toolchain. When the CLI asks
whether to delete additional generated files, retain `domain.ts` and
`zod-schemas.ts`; their separate generators own them.
`langium-zod` is exactly pinned in workspace overrides and core/visual-editor
manifests; update those together if deliberately upgrading the generator.
SQL node types derive from the exactly pinned `@l1xnan/tree-sitter-sql` grammar.

## Testing and Editor Setup

UI hardening: include Studio's ExportPreviewPanel, InstancePayloadPanel,
InstrumentationErrorBoundary and FormPreviewPanel suites. The candidate gate's
studio-hardening.spec.ts checks compact long Graph members with named links at
HD, wide desktop and narrow widths in both themes; production J05 also checks
the natural height of the hydrated BusinessCenters card, independently of zoom.
Export failure/retry tests must preserve the captured download and ignore late
results from a previous artifact. Keep these UX checks separate from loading
performance profiling and hosted acceptance.

Vitest configs use `workspaceTestCache(import.meta.url)` for a package-local
filesystem module cache. Independent `pnpm -r test` processes otherwise share
the workspace cache and can delete each other's files while invalidating it
after lockfile changes. Keep this shared cache policy when adding a package;
it does not change test selection, timeout or retry budgets.

- Use Vitest for public APIs and shared architecture seams. Prefer focused package checks for isolated changes; broaden for affected consumers.
- Full TypeScript corpus verification: build core, curated-schema, and codegen, then run `pnpm run verify:codegen-corpus`. The check pins upstream commits in `scripts/fixtures/codegen-corpus.json`, reuses the production artifact builder and cached archives, and strictly compiles every generated file. To check a browser download, run `pnpm run verify:codegen-corpus --zip /absolute/path/typescript-output.zip`. Dependencies must be installed; the check uses the real Temporal package. Caches and serialized artifacts stay under ignored `dist/`.
- The always-on rule fixtures in `test/fixtures/regressions/rule-inference/` cover reporting/eligibility rule linking and generated TypeScript/Python execution across namespaces, including empty Choice branches. These supplement the full CDM parse/link gate; the CDM corpus may contain zero reporting/eligibility rules.
- Core's `test/conformance/cdm-corpus.test.ts` parses every CDM production file and links the complete CDM/FpML/Rune dependency workspace through `assertValidDocuments`. The projection census enforces the same gate before generating any declaration; syntax-invalid documents and unresolved references cannot be skipped. Both use `loadCorpusFixtures`, which rejects an empty dependency set. CI populates all three fixture sets through `scripts/update-fixtures.sh`; local results must identify their snapshot versions.
- The complete dependency-linking test has a three-minute budget, including under V8 coverage on shared CI runners; this is not a performance acceptance threshold. Main CI runs for every PR base, including stacked branches, so a green auxiliary check cannot substitute for the full gate.
- Real CDM/Rune/FpML fixtures live under hidden `.resources/`. Prefer them for corpus repros, and guard or skip corpus-dependent tests when absent.
- Hermetic upstream test slices live in [test/fixtures/third-party](../../test/fixtures/third-party/README.md), with their pinned licenses, notices and integrity manifests. Studio's expression cohort uses the existing `referenceFiles` integrity loader through `expressionReferenceFiles`; keep its source bytes unchanged when relocating it.
- Verify fixture revisions before claiming upstream parity. The September 12 refresh found a February Rune reference checkout; current production CDM/FpML needed `as` narrowing and schema declarations. A successful parse or ZIP download does not establish that the entire generated corpus passes strict TypeScript compilation.
- Studio Playwright tests must wait for visible readiness, not `networkidle`, when workers or LSP traffic remain active.
- Structure expansion diagnostics: with an owned Studio server, run `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5193 pnpm --filter @rune-langium/studio exec playwright test test/perf/structure-expansion.spec.ts --retries=0 --reporter=list`. The attached JSON measures actual click-to-DOM, first animation frame and stable child bounds for small/dense branches and unrelated workspace declarations. It excludes automation's click preparation and does not impose a machine-specific budget. October 20 local development samples showed 13–21ms for two fields and 34–96ms for 100 fields; these are diagnostic samples, not deployed acceptance or a proven root cause.
- Use `fullSourceEditor(page)` from `apps/studio/test/helpers/source-editor.ts` for full-file Source checks in local and production browser journeys. A global `source-editor` test ID or visibility filter can also match visited Inspector condition editors; scope expression editors to their implementation region instead.
- Curated artifact persistence: run Studio's `test/services/curated-artifact-cache.test.ts`, `test/services/workspace-curated-persistence.test.ts`, `test/services/workspace-parse-routing.test.ts`, `test/components/App-workspace-isolation.test.tsx`, and `test/integration/curated-source-editor.test.tsx`. `playwright test test/e2e/curated-cache.spec.ts --retries=0` uses isolated browser contexts and fixture API responses to verify real IndexedDB reuse across reloads/tabs, normal Explorer/Source navigation reuse, legacy source loading, parser linking, recovery after payload eviction, and corrupt deferred JSON recovery when either fixture namespace is first linked. Unit checks also cover coalesced recovery, workspace changes during refetch and fresh-network failures. It does not require a hosted LSP or assert production timings.
- Progressive curated Inspector hydration: run `test/workers/curated-declaration.test.ts`, `test/services/curated-declaration.test.ts`, `test/shell/CuratedDeclarationInspector.test.tsx` and `test/e2e/curated-progressive-inspector.spec.ts`. The browser check withholds the full closure until actual declaration fields are visible, then verifies inherited Inspector content, a preview field, original Source and reload reuse. J05 distinguishes `inspectorFirstContent` from full `hydration`; the declaration-first marker is never semantic readiness. Use an owned Vite server and `PLAYWRIGHT_BASE_URL`. The [investigation](../investigations/2026-10-18-curated-progressive-hydration.md) records the local CDM A/B measurements and pending deployed acceptance.
- Background curated seeding: add `test/services/curated-cache-client.test.ts`, `test/services/curated-cache-seeder.test.ts`, Pages' parse tests and `test/e2e/curated-background-cache.spec.ts`. The browser regression uses real SharedWorker/dedicated workers and IndexedDB, verifies one shared download across two tabs and a subsequent foreground hydration with zero downloaded model documents. Chromium target interception supplies the public gzip fixture because Playwright page routing does not intercept SharedWorker traffic. Run against an explicitly owned Vite server via `PLAYWRIGHT_BASE_URL`; the suite does not measure production latency. Keep `pako` in Vite's eager dependency-discovery entries so a first background fetch does not cause a development reload.
- Curated latency diagnostics can enable the existing opt-in trace pipeline for `previewHydrateDocuments`, `previewBuildDocuments`, `previewGenerateSchema`, `previewGenerateProjection` and `previewExecuteFunction`. These worker boundaries capture timings without source, AST or instance values, including sanitized failure signatures. Compare router/cache spans separately; nested stage timings are not additive. The [October 18 investigation](../investigations/2026-10-18-curated-performance-and-optimization.md) records local proxy limits, matched-order function checks and the description-only linking gate.
- Expression editing: `pnpm --filter @rune-langium/studio exec playwright test test/e2e/expression-workspace.spec.ts --retries=0` checks the pinned CDM function and Data-condition slices, body-only generated views, expansion without remounting, shared Compose drafts and Undo, inline picker and editor accessibility, and narrow layouts at the largest pane font setting. The inline controls receive 125% root text scaling with computed-size proof before bounds and axe scans. Source/Inspector network ownership additionally requires `PLAYWRIGHT_EXPRESSION_LSP=1` and a local LSP Worker, with Studio's `VITE_LSP_SESSION_URL` and `VITE_LSP_WS_URL` pointing at it. The network cases also verify both split-file dispatch orders without missing-document protocol errors. They skip explicitly without the Worker; unit tests still cover read-only, stale revision and workspace-change guards. Hosted curated read-only and the production J10 journey require a deployed build and are separate from local acceptance.
- Production smoke: `pnpm --filter @rune-langium/studio run test:prod-smoke`. Endpoint and fuller UX checks are documented in [TESTING.md](../TESTING.md).
- Code-tab managed downloads: run `test/components/CodePreviewPanel-table-flow.test.tsx`,
  `test/components/DownloadConfigDialog.test.tsx` and `test/services/export-request.test.ts`.
  The desktop `test/e2e/reference-code-download.spec.ts` uses a pinned reference fixture
  and the real download worker, checks ZIP contents/receipt and dialog accessibility.
  Production J11 checks the published CDM namespace and downloaded artifact separately.
- Tailwind IntelliSense uses `.vscode/settings.json`: `tailwindCSS.experimental.configFile` maps `apps/studio/src/app.css` to Studio, design-system, and visual-editor source trees.

## Claude Design Sync

- `.design-sync/` holds the inputs for syncing `@rune-langium/design-system` (plus visual-editor presentational pieces) to the claude.ai/design project "Daikonic Studio Components" via the `/design-sync` skill: `config.json`, authored `previews/<Name>.tsx` (story source: the prod-ux journeys), the `conventions.md` header the design agent reads, and the Tailwind entry compiled by `build-css.mjs`.
- Read `.design-sync/NOTES.md` before re-syncing — it records the build steps, composition gotchas, and re-sync risks. Staged converter scripts (`.ds-sync/`), build output (`ds-bundle/`), and grades (`.design-sync/.cache/`) are ignored.
- Build from the repo root with `node .design-sync/build.mjs` after staging the converter. The wrapper derives visual-editor prop declarations from TypeScript component signatures into ignored `.design-sync/.cache/config.json` before invoking the converter. Do not maintain handwritten `dtsPropsFor` in the tracked configuration.
- CI type-checks every authored preview and checks generated/source prop assignability plus Command filtering and selection. The commands in `.design-sync/NOTES.md` also cover local bundle rendering.
- When a design-system component's API, class vocabulary, or tokens change, re-sync so the design agent's `.d.ts`, previews, and conventions stay true.

## Shared Agent Configuration

- Keep Claude plugin preferences in `.claude/settings.json`; do not copy Claude hook or permission syntax into Codex configuration. Preserve ignored local settings and machine-specific MCP registrations.
- Infigraph is supplied through the active agent environment. Check tool availability before adding a duplicate project MCP server. `.mcp.json` currently configures Playwright.
- For new skills, put the canonical copy in `.agents/skills/<skill-name>/` and a relative symlink at `.github/skills/<skill-name>` pointing to `../../.agents/skills/<skill-name>`.

## Comment Review

Requires the `ast-grep` CLI on PATH. The audit is read-only:

```bash
pnpm run audit:comments
node scripts/audit-comments.mjs --json > /tmp/rune-comment-audit.json
node scripts/audit-comments.mjs packages/codegen/src
pnpm run test:comment-audit
```

`rules/comment-audit.yml` queries comment nodes in TypeScript, TSX, and JavaScript,
including JSDoc. The reporter groups consecutive line comments only when no code
separates them. It selects multiline groups and comments mentioning spec/issue
references or historical phrases, ranking references/history before length.

The default scope is `apps` and `packages`. Scripts, generated directories,
tests, fixtures, dependencies, and dist output are excluded. Comments containing
license, compiler, linter, coverage, or instrumentation directives are also
excluded. These exclusions favor retaining directives over finding every comment.

Matches are review candidates, not violations. Keep API contracts, format tables,
and security/lifecycle constraints. Remove planning or review history and comments
that merely repeat the code; preserve substantive rationale when shortening.
There is no autofix or commit gate. `sgconfig.yml` uses repository-relative paths.

## Source Audit

Oxlint uses `oxlint.config.ts` with `defineConfig` from `oxlint`. The old
`oxlintrc.json` name was not discovered by the CLI, and its nested rule names were
invalid. Newly activated import/type-style rules start as warnings so existing
findings do not block unrelated work. Nested package configurations still apply
to normal `pnpm run lint`.

```bash
pnpm run audit:source
pnpm exec oxlint --config oxlint.audit.config.ts --disable-nested-config apps packages --format json
```

The audit enables type-aware assertion/union checks through `oxlint-tsgolint`,
plus selected redundant-control-flow and spread rules. Build workspace dependencies
first when declaration output is missing or stale. Tests, scripts, fixtures,
dependencies, and build output are excluded. Generated source is included for
review; fix its authoritative generator rather than applying fixes to generated
files. Codegen golden outputs may need regeneration when generator output changes.

Treat diagnostics as review candidates. Apply only reviewed rule-specific safe
fixes, then run type checking and affected tests. An assertion removal should not
change emitted JavaScript. The typed configuration format is experimental in the
installed Oxlint CLI and runs through its Node entry point (`pnpm exec oxlint`).

## Copilot CLI Language Server

`.github/lsp.json` starts the workspace TypeScript 7 native LSP with
`pnpm exec tsc --lsp --stdio`; the root `lsp.json` is a compatibility symlink.
Run `pnpm install` first. TSX/JSX use their React language IDs. The Rust server
entry is preserved and requires `rust-analyzer` on PATH.

After changing the config, exit and relaunch Copilot CLI, then run `/lsp` to
check status. This config does not add an LSP tool to an already-running Codex
session. The native server can also be queried over standard LSP stdio.

Curated publication changes: run `node --test scripts/lib/curated-sources.test.mjs scripts/upload-serialized-artifacts.test.mjs`. These verify source selection, dependency ordering, immutable cohort manifests, and failures at every latest-pointer step without writing to R2. Run Studio Pages Function tests for shared parse/download closure and cohort selection, and mirror-worker tests for cron metadata preservation when changing publication.

The nightly artifact builder follows CDM `master`, resolves that exact commit's
`rune-fpml.version` and `rosetta.dsl.version` to released dependency commits, and
records the cohort in `resolved-sources.json`. CDM's direct Rune dependency can
upgrade FpML's older transitive requirement within the same major version;
newer or cross-major requirements fail selection. Every selected document must
still pass the linking gate. `--sources` accepts an explicit cohort for reproducible
checks; `scripts/fixtures/codegen-corpus.json` records the verified cohort.

Nightly is a moving curated view of upstream `master`, with no stability or
reproducibility guarantee. Commit and build date describe provenance, not a
release. An explicit `cdm_release` dispatch verifies that upstream release tag and
its dependency releases, publishes immutable source/serialized artifacts and
cohort manifests, then promotes release catalogs in dependency order. It never
advances Nightly's `latest` pointers. Changes to curated implementations or their
publisher on `master` rebuild the release selected by
`scripts/fixtures/native-implementation-sources.json`. The builder's
`--release-pins` mode verifies every upstream tag and dependency commit against
those pins before serialization. The same uploader appends the new cohort to the
release catalog, preserving prior locked cohorts. Publication runs share one queue
so a Nightly run cannot cancel a pending release refresh.
Source archives use their own SHA-256 object keys and checksums; release catalog
promotion requires their upload receipts alongside the serialized artifacts.

CDM still uses legacy function annotations removed by
[Rune's schema migration](https://github.com/finos/rune-dsl/commit/5ed7142f1a6b2e82885e9ab1e9cb5b8479d67c8b).
Both artifact builders apply core's `addLegacyAnnotations` to the runtime annotation
document before linking. It adds only missing `ingest`, `enrich`, and `projection`
declarations, reusing the same definitions as the bundled standard library.
Upstream declarations and newer schema annotations are preserved; unknown names
remain errors. Serialized annotation documents include this explicit dialect
compatibility bridge; upstream archive bytes and their hashes remain unchanged.

The CDM reference battery uses checked-in sources and Python goldens, so normal tests need no Python or downloads. [Its fixture guide](../../packages/codegen/test/fixtures/cdm-reference/README.md) documents regeneration and explicit coverage limits. Run the codegen compilation matrix and Studio worker parity test together when changing function semantics or input adapters.

## Dependency Merge Readiness

`auto-approve-deps.yml` approves eligible trusted-bot dependency updates; it does
not request auto-merge while its own checks are pending. `Finalize Dependency
Updates` runs after CI/approval workflows complete and reads only the trusted
default-branch helper. It reloads the PR, verifies the same repository and commit,
requires approval, no changes-requested reviews, successful core CI gates and all
reported checks to finish successfully, then uses the ordinary merge API with an
expected SHA. Approval runs on `pull_request`, because GitHub blocks
`pull_request_target` in public repositories by default. The finalizer still
accepts `pull_request_target` completions and then uses the associated PR
snapshot’s head SHA; their workflow SHA can identify the base commit. Missing
snapshots and stale heads never fall back to that base commit. Major/security
updates remain manual. Unknown API errors fail the
workflow; pending checks simply wait for another completion event. The existing
GitHub Actions version-pin job remains separate.

`dep-update.yml` skips every patched or deliberately pinned package. Add a new
patch to its exclusion list, or pnpm stops the whole update with
`ERR_PNPM_UNUSED_PATCH` once a newer version of that package is published.

Validate workflow changes with `node --test scripts/lib/dependency-automerge.test.mjs`
and a workflow syntax checker. An old failed auto-approval run (such as #551) needs a fresh PR event after
the fix lands, for example a bot refresh/rebase. Rerunning the old run preserves
its original workflow revision. The finalizer never ignores failed checks.

## Unified zod-to-form Migration Verification

The migration uses published core **0.12.0**, React **0.13.1**, codegen **0.11.0**, Vite **0.5.1**, and Zod **4.6.7**. The registry lockfile resolves those npm releases.

Verified on the supported Node **22.22.2** floor:

- `pnpm install --frozen-lockfile --engine-strict`.
- Studio config tests: 6 pass, including real Excel defaults/rejection parity with compilation off/on.
- Visual-editor editor/section tests: 183 pass.
- Studio production bundle and visual-editor build.

Full workspace type checks and explicit bundler-resolution TypeScript checks of both config files also pass. Rebuild Studio's dependencies before type checking when their compiled exports are stale.

Compilation remains disabled. All five hand-authored EditorForms enable L1 through a shared policy and schema-derived Controller validation bridge. Regression checks cover canonical identifier unions, optional values, independent field validation, and array reorder/remove/add. Safe L2 adoption is tracked in [issue #574](https://github.com/pradeepmouli/rune-langium/issues/574).

## CDM implementation checks

CDM implementation changes: run `pnpm run verify:native-implementations` after
building dependencies. It checks the inventory helper tests, exact upstream cohort,
signature-bound Rune feasibility, exclusive implementation locations, pinned
handwritten Java references, source-pack generation and dispatch fixture integrity.
Run Codegen's `test/implementations`, project-runtime's
`test/cdm-rune-implementations.test.ts` and Studio's identically named real-worker
suite. Curated publication carries selected implementation payloads; reference
installation copies Rune overrides into normal project sources. Codegen never
searches the CDM catalog. Include project-runtime's `curated-implementations` suite
and Studio's `project-references` Save/readback suite when changing this boundary.
The pinned `cdm-dispatch` suite verifies the upstream and curated day-count
selectors in strict TypeScript layouts and Python. Keep documented upstream
differences and verify Actual/Actual AFB against Strata 1.7.0's
`DayCounts.ACT_ACT_AFB.relativeYearFraction`.
The same fixture builder checks `cdm-calculation-period` and its handwritten Java
test/helpers. Codegen's `calculation-period.test.ts` checks every original selector
with an explicit finite Rune calendar provider; Studio's real-worker counterpart
also removes that provider. The native-implementation browser suite executes the
closure from a publication-produced multi-document bundle. Synthetic calendars
are test data and must never enter the curated implementation catalog.
The `cdm-calendar` cohort verifies the four Rune date helpers and both
adjustable-date resolvers against 76 published handwritten Java cases via
`scripts/verify-calendar.py`. Codegen checks all three strict TypeScript
layouts and Python. The Project Runtime and desktop/390px Prototype tests
verify the installed `impl.cdm.calendar` helpers and modified following.
Run the same oracle with `--suite cdm-commodity-periods` to check the 19
commodity schedule reference cases. The generated-target tests also exercise
the pinned FpML term rule and non-progress guards.
Codegen's `period-range.test.ts` executes the workspace `CalculationPeriodRange`
override and its date helpers in strict TypeScript and Python. Project Runtime's
suite verifies installation, removal and local edits. The worker and
desktop/390px Prototype cases exercise the range from a published fixture.
Run `scripts/verify-period-range.py` with the shared JDK 21 artifact cache to
verify the 22 handwritten Java reference cases.
`frequency.test.ts` covers the reusable Strata Rune port and CDM adapter in
strict TypeScript layouts, Python, curated source installation and the managed
Studio worker. The native-implementation browser suite checks fresh installation
and valid/unsupported frequency execution at desktop/390px. The ordinary tests
use pinned offline expectations. For the independent JVM oracle, run
`python3 scripts/verify-strata-frequency.py --cache-dir /tmp/rune-strata-frequency`:
it checksum-verifies the published Strata 1.7.0 artifacts and executes 70 cases
using Java 11+ source-file launching. No JVM is required in emitted artifacts.
The same fixture builder verifies `cdm-strike-schedule`, including its original
handwritten Java implementation and available upstream license/notice files. Codegen,
project-runtime and Studio `strike-schedule.test.ts` suites cover 16 positional
cases, explicit partial results and canonical required-date validation. The
native-implementation browser suite imports and executes the installed mapper
at desktop/390px. Runtime generated-module tests use the shared compilation
budget. The shared `test/helpers/curated-rune-project.ts` fixture publishes,
verifies and installs the pinned multi-model cohort through production paths.
Codegen's `test/emit/counted-reduction.test.ts` compares the optimized counted folds
with the original lowering, including empty/single/duplicate values, missing and
sparse entries, fractional/out-of-range positions, temporary-name collisions,
escaping accumulators and condition/binding barriers. Keep the recognizer based
on linked declarations rather than CDM/function names. Run the full Codegen suite
and rebuild its dist before checking the managed worker or optimized browser.
Allocation/timing diagnostics measure generated modules after warmup, separately
from generation, compilation and profiling; they are not CI timing thresholds.
For the optional independent JVM check, run
`python3 scripts/verify-strike-schedule.py --cache-dir /tmp/rune-strike-schedule`
with JDK 21+. Both oracle entrypoints reuse
`scripts/lib/java_reference_oracle.py` to verify pinned artifact and source bytes;
the Java binaries are test-only and are never packaged in curated targets.
`--issue-markdown` on the audit writes #646's generated table for review/publication.
Project Runtime's `reset-forward-rates.test.ts` exercises the installed reset
and interpolation bodies, missing provider diagnostics and the original FX
caller. The optimized Prototype suite uses a curated forward curve fixture and
checks the out-of-range diagnostic. The fixture builder reuses byte-identical
source slices from the billing cohort and verifies each pinned checksum.
`rounding.test.ts` in Codegen, project-runtime and Studio checks published native
precision, increment and significant-figure rounding; the same browser suite
exercises enum inputs, exact-division failures and Rune preconditions at
desktop/390px. `python3 scripts/verify-rounding.py --cache-dir
/tmp/rune-rounding` independently checks 309 numeric/error results and Java scales using the
shared checksum-pinned oracle. The target number API does not retain scale;
large no-op counts and nonfinite/overflow admission are tested separately without
allocating a huge Java scale. New cases retain exact `referenceValue` decimal
strings separately from their finite target-number expectations. Original pinned
Java source bytes and the first 168 expectations remain unchanged.
The worker suites also cover overlapping schema/input-validation requests, queued
source/curated replacement, signature drift and recovery after corrected imports.

Project Runtime's `equity-settlement.test.ts` covers provider prerequisites,
payment-schedule precedence and original CDM callers in generated TypeScript
and Python. The optimized Prototype suite executes a bundled funding leg with
a master confirmation's payment date.

Project Runtime's `collateral-portfolio.test.ts` covers the installed eligibility
and portfolio bodies, provider boundaries, and identical TypeScript/Python
cases. The optimized Prototype journey exercises eligibility using a mapped
currency enum and the pinned CDM criteria evaluator.

Vector implementations share that delivery boundary. `vectors.test.ts` in Codegen,
project-runtime and Studio checks the 73-case pinned vector corpus, three strict
TypeScript layouts, standalone Python under hostile decimal state, publication
and authored Rune override precedence. `python3 scripts/verify-vectors.py
--cache-dir /tmp/rune-vectors` reuses checksum-pinned JVM artifacts and verifies
both handwritten implementations plus their arithmetic helper. The native browser
suite exercises enum-based vector operations and cumulative growth at desktop/390px.

## Python projection checks

Codegen builds regenerate the browser-safe runtime string from
`packages/codegen/src/projection/python-runtime.py`. Edit that Python source;
never hand-edit `projection/generated/python-runtime-source.ts`.
`pnpm --filter @rune-langium/codegen run generate:python-runtime` regenerates it;
`node packages/codegen/scripts/generate-python-runtime.mjs --check` verifies it.
Python projection tests require Python >=3.13 and fail explicitly if it is absent.
Set `PYTHON_BINARY` to the supported interpreter when the shell's `python3` is older.
The standard-library driver checks Python 3.13 syntax and compares runtime behavior
with the shared TypeScript helpers; it does not run Python inside Studio.
Direct-export regressions also call native functions with omitted/`None` primitive
collections, bounded numeric lists and false/empty-string elements. Check the
shared native-call cardinality boundary rather than adding per-function defaults;
retain each native body's own element admission checks.

The `Python Projections` workflow runs the grammar census, syntax/runtime tests,
pinned CDM execution battery and both inverse round-trip suites on every PR; it
has no path filter. Main CI also installs Python 3.13 before package tests.
The staged corpus scan reuses core's fixture loader and links all three bundles
together. Its ignored `packages/codegen/dist/python-projection-coverage.json`
records versions, content hashes, counts and syntax/linking exclusions. The
checked-in census and execution battery remain required when `.resources` is absent.

## Inspector validation (#562 / #595)

Main CI's `lint-and-test` job has a 30-minute budget for the full package suite and root coverage run. PR #601's 20-minute run passed package tests but hit GitHub's job timeout during coverage; this budget preserves both runs and subsequent audit/bundle checks.

Use the shared construct assessment rather than a LOC threshold. Test canonical field/target/metadata actions, form selection/leases/flush, rich source trivia and parsed render/reconcile seams. Core grammar changes require regeneration of AST, domain operations and both Core/visual-editor schemas with their package scripts; never patch generated schema text. Regenerated DataReference/AttributeReference receivers are recursive canonical unions, not UI approximations.

`PLAYWRIGHT_BASE_URL=http://127.0.0.1:5174 pnpm --filter @rune-langium/studio exec playwright test test/e2e/inspector-details.spec.ts test/e2e/expression-workspace.spec.ts --retries=0` checks saved OPFS source before reload, enum paging/display/reorder, inherited inspection/override, bounded pointer/touch/keyboard divider behavior, 200% text size/axe and continuous implementation sessions. Start an owned Vite server directly on 5174; preserve user servers and browser tabs. `pnpm --filter @rune-langium/studio run test:z2f-hmr` uses a disposable schema copy and its own random-port server. Read all attached screenshots and report the explicit network-LSP/hosted coverage gaps.

Studio worker formatter imports are listed in `vite.config.ts`'s dependency
optimization entries; the Node-only Ruff entry is excluded from browser discovery.
Keep these subpaths explicit when updating formatter packages so a cold development
session does not trigger a late dependency reload. Validate with `pnpm --filter
@rune-langium/studio run test:z2f-hmr` and the expression browser journey's Python
view; production formatter imports remain lazy.

## Compose verification

For composition changes, run Core's `test/api/function-composition.test.ts`,
Studio's `composition-edit`, `expression-scope`, `workflow-repository`,
`WorkflowFunctionBuilder`, perspective registry/host and expression-workspace suites,
and Codegen's `test/emit/workflow-function.test.ts`. Rebuild Core/Codegen before
Studio consumes their dist exports. The existing
`test/e2e/workflow-function-builder.spec.ts` now exercises the dedicated Compose
perspective: exact source preservation, layout-only moves, retained nested drafts,
unsupported-body fallback, creation/execution/nested reuse and saved reload.
The node-binding journey checks variable drag and keyboard binding, output
definition replacement, comment-preserving reordering, shared producer tags and
cycle refusal before source publication. The parser-worker test verifies private
candidate restoration after both success and failure; composition-edit covers LF/CRLF.
The primitive journey covers the bottom tray, independent function search,
click/drag placement, discard without persistence and labels/icons after an expression edit.
Studio's `composition-starters` tests validate every factory in a linked Rune
workspace; `composition-primitives` checks presentation by canonical expression kind.
Zero-argument replacement is covered by both entered expressions and variable
binding. The creation form retains loaded arguments when the same callee is reselected.
The creation journey starts in Compose before Prototype has mounted. Library tests
retain a matching navigation request through initialization and discard foreign-workspace requests.
Include visual-editor layout tests when changing the shared stateless layout helper.
It covers HD/Full HD/narrow bounds and axe; it remains in the optimized candidate
suite. Run against an owned server and preserve user servers/worktrees. An
ordinary Rune marker model is installed atomically with new source/recipes; test
existing local marker preservation and source-pattern exclusion.

## Prototype workflow verification

Browser fixtures that replace a complete project configuration use
`seedProjectBackingFiles` with Studio unloaded, then restore the same workspace.
If a disposable namespace file creates the backing first, wait for its exact
persisted bytes before seeding, not for its semantic parse. Unloading cancels
that disposable request; the restored full fixture must still pass ordinary
project readiness and real execution assertions. Keep the bootstrap persistence
deadline bounded independently of the hosted parser's deadline.
Writing a new configuration piecemeal into a running app exposes empty files and
Chromium swap entries to background snapshot capture. Live external-edit tests
still use `projectBackingFiles`; preserve conflict/validation errors there. The
backing reader excludes Chromium `.crswap` files and briefly reacquires invalidated
OPFS handles during atomic saves; persistent read errors still fail the journey.

For Flow changes, run Studio's `workflow-validation`, `preview-session-client`,
`function-session-store`, `InstanceInspectorPanel`, arrival and Prototype perspective
unit suites, plus `packages/codegen/test/emit/function-input-checks.test.ts`.
`PLAYWRIGHT_BASE_URL=http://127.0.0.1:<owned-port> pnpm --filter @rune-langium/studio exec playwright test test/e2e/prototype-workbench.spec.ts --retries=0`
checks real worker preconditions/execution, stale output invalidation, primitive and
scalar returns, bypass, bulk import and equal bindings, and viewport/axe checks.
`test/e2e/prototype-density.spec.ts` is also in the optimized candidate gate. It
checks 1280×720 and 1920×1080 desktop layouts, keyboard scrolling through long
forms, retained values/execution, wrapping saved names, and a narrow fallback.
Rebuild codegen before Studio consumes new generated metadata. Preserve user-owned
servers and worktrees. Local checks do not establish deployed acceptance.

Prototype/Explore navigation changes: include Studio's `test/services/prototype-navigation.test.ts`, `test/services/workflow-navigation.test.ts`, and `test/components/WorkflowNode.test.tsx`. The `type-navigation` journey in `test/e2e/prototype-workbench.spec.ts` checks input/function navigation, pointer and keyboard context menus, Inspector return actions and retained drafts/results. Native text-field menus remain available; declaration identity includes kind, independently of labels.

Reference example/codec changes: run Core's Rune JSON tests, project-config example
reader tests, project-runtime reference/example/data suites, Codegen preview and
metadata suites, and Studio's ReferenceExampleImport, FormPreviewPanel, example
repository, preview-session-client, project-worker-bridge and real worker suites.
`PLAYWRIGHT_BASE_URL=http://127.0.0.1:<owned-port> pnpm --filter @rune-langium/studio exec playwright test test/e2e/reference-examples.spec.ts --retries=0`
checks desktop/390px discovery, metadata-preserving input edits, explicit binding,
execution, Save/reopen, viewport fit and axe. Its transport/model fixture tests
integration; the separate pinned CDM payload test establishes upstream byte and
codec fidelity, not a complete CDM trade. Pinned third-party fixtures are excluded
from formatting so upstream bytes and integrity hashes stay intact.

J29's restored gas examples wait for completed input validation using the shared
`PREVIEW_PREPARATION_TIMEOUT_MS` deadline. Reload rebuilds the worker and curated
schema closure; a shorter UI-action timeout can expire during that preparation.
The completed-validation and unchanged saved-payload assertions remain required.

Code-list changes: run project-runtime's `code-lists`/`project-capabilities` suites,
Codegen's `runtime/project-bindings` suite and Studio's `PreviewEnumInput`/
`FormPreviewPanel` suites. `test/e2e/project-resources.spec.ts` verifies the pinned
CDM list in desktop/390px Prototype, execution/unknown-code validation and resource
availability recovery. Preserve pinned third-party bytes and integrity manifests.

Curated implementation catalog changes: run Codegen's `test/implementations` plus Python runtime
checks and the Studio real-worker suite. Run `pnpm run verify:native-implementations`
after building Core/Codegen/project-runtime; it verifies Git hashes and the pinned
cohort's declarations/signatures/target coverage. Source pins and inventory updates
must be reviewed together; `--write` is explicit. The native calendar browser
journey in `test/e2e/native-implementations.spec.ts` covers desktop/390px execution,
viewport fit and axe. Keep unavailable financial engines/data dependencies visible.

Materialized resource enums: include Codegen's `test/runtime/code-list-enum.test.ts`
and project-runtime's `code-lists`, `project-capabilities` and `build-project`
suites. They check unsanitized wire codes, identifier collisions, labels,
standalone TypeScript/Python execution, schema/SQL/XSD generation without injected
resource adapters, and unchanged source bytes across a fresh graph. The desktop
`project-resources.spec.ts` journey checks punctuation-bearing values through the
real managed worker plus invalid-resource recovery; retain the pinned CDM list case.
Curated enum changes also require a pinned serialized publication build and
readback of the linked reference enums. The native-implementation Prototype
journey imports a published enum and calls the upstream validator without a
workspace JSON copy.

Generated XSD validation tests require libxml2's `xmllint` on PATH (or
`XMLLINT_BINARY` pointing to it). macOS supplies it; Debian/Ubuntu use
`libxml2-utils`, installed explicitly in the main CI job. The shared
`test/helpers/xsd-validation.ts` compiles the emitted local schema closure with
network access disabled and validates accepted/rejected XML instances. A parser
or string-presence assertion alone does not establish XSD correctness.

## Reference example corpus gate

Run `pnpm run verify:reference-examples` after building core, codegen and
project-runtime. CI uses checksum-pinned CDM 7.8.0 with its FpML 3.8.0 and Rune
10.15.1 dependencies, scans every JSON/XML path, checks descriptor references and
imports typed JSON examples through shared preparation plus the linked decoder.
It also runs the same validator compiler and generated-module loader as Prototype,
including inherited collections and condition-function dependencies. Compilation
and validator exceptions fail the gate. Ordinary Rune issues from incomplete upstream
translations are recorded in each entry's `validation` result and are not presented
as successful validation.
The report at `dist/reference-example-import-report.json` distinguishes genuine
imports from headerless selection requirements, array inputs and pinned empty
upstream files. Unknown Rune payloads outside discovery roots fail the gate.
Review the complete inventory when changing pins; never normalize upstream bytes
or add a blanket expected-failure allowance. XML remains a separate codec milestone.

Execution catalogs use the upstream `*-execution-descriptor.json` array contract
(`inputFile`, `expectedOutputFile`, `executableFunctionClass`, name/description and
optional Markdown/native-function metadata). Shared schema/path validation refuses
traversal and conflicting bindings. Cataloged input bundles import with the exact
Rune function identity, retaining the original catalog entry in provenance. Import
leaves the current workflow unchanged; explicitly selecting the saved bundle opens
the function and seeds its argument fields. Java-only catalog functions remain
unavailable until their implementation is supported.


## Deep-navigation runtime generation

Complete effective export selections do not traverse declaration references just
to compute an empty dependency-only provenance map. The fast path applies only
when every effective root is already explicit; partial selections retain normal
closure and provenance, including namespace overrides and dispatch families.
Selection performance changes require the declaration-selection and preview-schema
regressions, full Codegen tests and affected Studio export/preview journeys.

Codegen builds regenerate `expr/generated/deep-runtime-source.ts` from the shared
`expr/deep-paths.ts`. Edit the canonical traversal, then run
`pnpm --filter @rune-langium/codegen run generate:deep-runtime`.
`node packages/codegen/scripts/generate-deep-runtime.mjs --check` checks the
formatter-stable output; the Python Projections workflow runs this with its
existing runtime source check. Both generators share `scripts/runtime-source.mjs`.

Codegen also regenerates `expr/generated/rune-json-runtime-source.ts` from Core's
canonical `serialization/rune-json.ts` via `generate:rune-json-runtime`. Run
`node packages/codegen/scripts/generate-rune-json-runtime.mjs --check` to verify it;
the Python Projections workflow checks all three committed runtime sources before
the Codegen build can regenerate them, then checks generated target types after
the build. A post-build source comparison alone cannot detect committed drift.

Public value changes require the strict generated compilation/runtime tests in
`test/emit/value-api.test.ts`, `test/emit/polymorphic-json-api.test.ts`,
inheritance/namespace tests and the pinned codegen
corpus check. Rebuild Codegen before Studio consumes it. The desktop
`test/e2e/source-projection.spec.ts` checks `._.` display, apply and undo through the
real expression-edit pipeline; it is separate from production acceptance.

Native built-in mapping changes also require `test/emit/native-builtin-api.test.ts`,
the builtin profile parity suite, Core Rune JSON checks and Studio's real-worker
`test/workers/native-pattern-preview.test.ts`. These cover native instance guards,
fixed-pattern versus ordinary-string emission, JSON hydration and serialization,
collection equality keys, all TypeScript layouts and form-input conversion.

`test/e2e/workbench-reading-space.spec.ts` checks desktop/narrow-desktop automatic
Preview yielding, explicit visibility overrides, retained form/code nodes,
Source focus at full measured width, native preview maximize/restore, wide reload
recovery, explicit Inspect/file navigation out of focus, file tabs/New file and
global file search from maximized Code Preview, Reset focus clearing,
search/count contrast, keyboard help/legend disclosure and complete import-error
visibility above the footer. `WorkbenchHost-side-panels.test.tsx` saves an automatic
collapse after another group is resized, then reloads with enough actual center
space to reopen. `responsive-layout.test.ts` preserves native geometry/topology
and removes stale automatic intent after manual choices. Keep geometry assertions: hiding peers
alone does not prove a focused editor gained space. This local coverage is
separate from deployed production acceptance.

The compact type-glyph regression also composites browser-converted foreground
and ancestor background colors, stopping at an opaque surface. Keep it alongside
Axe: the selected Daikonic glyph's layered OKLCH colors passed Axe despite a
computed ratio below 4.5. Unsupported painted/opacity layers must require a fresh
measurement rather than silently assuming a background.

Nested union diagnostic changes require translator and saved-record round-trip
coverage in `packages/codegen/test/instances/validation-diagnostics.test.ts`,
recursive source-path adaptation through the real-validator worker test, and
`WorkflowValidation.test.tsx` disclosure checks. Rebuild Codegen first: Studio's
worker consumes its public dist entry. The real-Rune nested Choice journey in
`test/e2e/workflow-nested-validation.spec.ts` checks both themes through a saved
workflow and the actual worker; separate branches must remain separate forms.

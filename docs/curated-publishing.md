# Curated artifacts and reference releases

The curated publisher has two identities. Development publications update
`/curated/<model>/manifest.json`; their date/content-hash artifact versions are
implementation details. Reference release catalogs at `/releases/<model>` map
explicit GitHub release tags to exact source commits and immutable cohort
manifests. A development ref is never inferred to be a release tag.

Studio offers the moving mirror as **Nightly** alongside tagged releases. Its
workspace request is `release: nightly`; it does not save a commit, artifact
cohort or lock entry. Opening or refreshing reads the current mirror and verifies
its current dependency set. No per-commit Nightly retention is promised or
required for reopening a workspace. Tagged release locks retain their existing
immutable guarantees.

The shared `curated-schema` package owns both contracts. Catalog entries retain
repository/tag/commit, manifest URL, cohort, the SHA-256 of the exact manifest
bytes, compatible release dependencies and the compiler/toolchain identity.
The mirror serves catalogs with short caching, ETags, HEAD and its usual CORS
policy. Missing or invalid catalogs return unavailable responses; latest is not
used as a substitute. The Worker route configuration includes `/releases/*`.

## Preparing a release build

Build the required packages, then provide the actual CDM release tag:

```sh
pnpm --filter '@rune-langium/project-runtime...' run build
node --max-old-space-size=4096 scripts/build-serialized-artifacts.mjs --release '<cdm-release-tag>'
bash scripts/upload-serialized-artifacts.sh --dry-run
```

The source adapter verifies GitHub release records and tag objects, including
annotated tags, and follows pinned upstream POM metadata for the known CDM/FpML
compatibility adapter. It downloads exact commits and records their mappings in
`dist/curated-artifacts/resolved-sources.json`. It does not run Maven or Java.
Catalog dependency edges describe the actual jointly linked compatible artifact
set, using the existing namespace graph. A tag that moved to another source
commit cannot replace an already advertised mapping. Rebuilding unchanged source
in a new compatible set appends another immutable cohort variant; previous
variants remain advertised so an older parent release can still resolve its
exact dependency cohort. Bytes at an existing cohort cannot be replaced.

The existing GitHub Actions publisher accepts an optional `cdm_release` manual
dispatch input and uses this same path. Scheduled runs and a blank input retain
the development publication path. The input is passed through an environment
variable and quoted command argument. Publication-policy tests run in normal CI.

The normal build without `--release` retains the development publication path.
The existing `--sources` option accepts explicitly prepared source pins; it is
separate from the verified release build option and must preserve release
provenance when used for release publication.

Dry run fetches current public metadata and checks local serialized-artifact
checksums. It writes proposed manifests/catalogs under a fresh
`dist/curated-publication-preview.*` directory, prints its path and uploads
nothing. It does not claim the proposed objects have been published.

## Publication order

The scheduled Nightly workflow first reconciles the public CDM release list with
the curated catalog. `node scripts/reconcile-curated-releases.mjs --list` performs
read-only discovery. It ignores drafts/prereleases and discovers missing stable
tags published since the first already-curated release, including maintenance
releases from older major lines. A catalog must be explicitly seeded first.
CDM 5 releases have no `rune-fpml` dependency, so they build from CDM and Rune DSL
alone. Every other release, and Nightly, must still name an exact FpML version.

Reconciliation builds each tag through the same release verifier and publisher
as an explicit dispatch, in its own `dist/curated-releases/<tag>` directory.
`CURATED_ARTIFACT_DIR` selects that directory for the existing uploader. Every tag
must pass linking, checksum and immutable upload-receipt gates. A failed tag is
reported without promoting it. Catalog preparation bypasses HTTP caches so a
second publication cannot overwrite a preceding release using a stale catalog.
Other releases are still attempted; any failure keeps the workflow red.
The independent Nightly build still runs and retains its moving identity. Release
catalog writes never advance Nightly pointers or label a tagged release Nightly.

Build failures, uploader exits and uploader exceptions are isolated per release:
later tags still build and publish before the aggregate failure is reported. The
workflow's Nightly build and upload depend on their own prerequisite outcomes,
so a red reconciliation step does not suppress a valid Nightly publication.

FpML 3.13.0's documented `schema` declarations require Rune's optional definition
after the format. Core parses and serializes that documentation; source rendering
preserves it. CDM 7.9.0 resolves to FpML 3.13.0 and Rune DSL 10.15.3. Local builds
and publication dry runs do not establish a published release.

Qualified transform annotations such as `[ingest fpml.fpml514ConfirmationXML]`
resolve the schema through Core's normal namespace/import-alias scope. Legacy
`[ingest XML]` attributes retain their existing targets. Annotation parsing or
linking errors still block serialization; source text is never rewritten to hide them.

The upload script prepares the entire set first. Publication uploads all
versioned bundles and namespace artifacts, then every immutable cohort manifest.
Only successful upload receipts permit catalog promotion. Dependency catalogs
are written before consumers; a dependency failure prevents consumer promotion.
Latest pointers are updated afterwards through the existing path. Each object
write is atomic; the group is not a multi-object transaction. Previously locked
cohort URLs remain usable independently of current catalogs or latest pointers.

No publication or Worker deployment is performed by tests. Ordering and
interruption checks use a mocked uploader:

```sh
node --test scripts/lib/curated-sources.test.mjs scripts/lib/curated-releases.test.mjs scripts/upload-serialized-artifacts.test.mjs
pnpm --filter @rune-langium/curated-schema test
pnpm --filter @rune-langium/curated-mirror-worker test
```

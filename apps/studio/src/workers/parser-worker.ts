// @instrumentation-codemod-applied
// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Pradeep Mouli

/**
 * Parser Web Worker — offloads Rune DSL parsing to a background thread (T097).
 *
 * Accepts messages with { type: 'parse', content: string } or
 * { type: 'parseWorkspace', files: { name: string; content: string }[] }
 * and returns parsed results.
 */

import { reviewProjectCompatibility } from '@rune-langium/project-runtime';
import type { ProjectDiagnostic } from '@rune-langium/project-config';
import { prepareReferenceArtifact } from '../services/reference-artifact-decoder.js';
import { handleInspectNamespace } from '../services/curated-declaration-models.js';
import { curatedArtifactIdentity } from '../services/curated-artifact-identity.js';
import type { DecodedReferenceArtifact } from '@rune-langium/project-runtime/references';
import { isRecord } from '../services/message-guards.js';
import {
  getExpressionScope,
  getExpressionPickerContext,
  describeFunctionComposition,
  type FunctionComposition,
  formatExpressionInsertion,
  getExpressionRegions,
  getFunctionAliasInsertion,
  getFunctionImplementationRegion,
  getNodeSourceRegion,
  findExpressionOwner,
  type ExpressionScopeEntry,
  type ExpressionPickerContext,
  type ExpressionPickerRequest,
  type RosettaExpression,
  parseExpressionDraft,
  isRosettaExpression,
  type SourceRegion,
  createRuneDslServices,
  collectNamespaceDependencies,
  RuneDslIndexManager,
  namespaceFromSource,
  preserveCstText,
  serializeRuneModel,
  hydrateModelDocuments,
  invalidateProjectResolution,
  readLspModelMetadata,
  relinkModelReferences,
  isRosettaModel,
  type DeferredModelProvider,
  type RosettaModel
} from '@rune-langium/core';
import type { CuratedSerializedDocument } from '@rune-langium/curated-schema';
import {
  AstUtils,
  DocumentState,
  isMultiReference,
  URI,
  EmptyFileSystem,
  type AstNode,
  type AstNodeDescription,
  type LangiumDocument
} from 'langium';
import { parseErrorMessages } from '../services/parse-errors.js';
import { buildDependencyGraph } from '../services/curated-closure.js';
import { isWorkerGlobalScope } from './runtime-guards.js';
import { installInstrumentationWorkerSink } from '../services/instrumentation/worker-sink.js';
import { withInstrumentation, Capture } from '../services/instrumentation/core.js';

// This module is ALSO imported on the main thread (workspace.ts imports the
// `isParseResponse` etc. guards) — gate behind `isWorkerGlobalScope()` so the
// main thread's `configureInstrumentation` slot (set by the browser sink at
// bootstrap) is never hijacked by this worker-side wiring. Same shared-gate
// rationale as the message listener registered below (PR #214).
if (isWorkerGlobalScope()) {
  installInstrumentationWorkerSink((msg) =>
    (self as unknown as { postMessage(message: unknown): void }).postMessage(msg)
  );
}

export interface ParseRequest {
  type: 'parse';
  id: string;
  content: string;
  /** Optional document URI (e.g. system:// for base-type files). */
  uri?: string;
}

export interface ParseWorkspaceRequest {
  type: 'parseWorkspace';
  id: string;
  files: Array<{
    name: string;
    content: string;
    serializedModelJson?: CuratedSerializedDocument['modelJson'];
    exports?: Array<{ type: string; name: string; path: string }>;
  }>;
}

export interface LinkDocumentRequest {
  type: 'linkDocument';
  id: string;
  uri: string;
  /** Additional roots share one scope build and dependency snapshot. */
  additionalUris?: readonly string[];
  /** Return the complete linked closure as models, or only identities for an already captured view. */
  snapshot?: boolean | 'uris';
}

export interface LinkDocumentResponse {
  type: 'linkDocumentResult';
  id: string;
  linked: boolean;
  errors: string[];
  /** Newly linked corpus models, or the complete linked closure when snapshot was requested. */
  newModels: RosettaModel[];
  /** Complete linked closure identities when snapshot is 'uris'; model snapshots are omitted. */
  materializedUris?: string[];
  /** Immutable artifacts whose deferred models failed to materialize. */
  invalidArtifactKeys?: string[];
}

export interface ExpressionScopeRequest {
  type: 'expressionScope';
  id: string;
  uri: string;
  name: string;
  kind?: string;
  region?: SourceRegion;
  draftCondition?: 'precondition' | 'postcondition';
  picker?: ExpressionPickerRequest;
  composition?: boolean;
  compositionCallables?: boolean;
  compositionCandidate?: string;
  files?: ParseWorkspaceRequest['files'];
}
export interface ExpressionScopeResponse {
  type: 'expressionScopeResult';
  id: string;
  entries: ExpressionScopeEntry[];
  composition?: FunctionComposition;
  picker?: ExpressionPickerContext;
  error?: string;
}

export interface HydrateRequest {
  type: 'hydrate';
  id: string;
  /** Documents to register with the deferred-model provider, each with its own exports for the index. */
  documents: Array<{
    uri: string;
    content: string;
    /** Serialized langium AST as JSON string (from JsonSerializer.serialize). */
    serializedModel: string;
    /** Export descriptions for the symbol index, scoped to this document. */
    exports: Array<{ type: string; name: string; path: string }>;
    /** Canonical resolved dependency edges, already derived from this serialized model. */
    references?: string[];
    /**
     * Set on curated-bundle entries (added by /api/parse:functions/api/parse.ts).
     * Absent on user-file entries. The studio uses this to mark workspace
     * files refOnly without parsing URI prefixes — prefix inference
     * false-positives when a user file lives under `${bundleId}/...`.
     */
    bundleId?: string;
    /** Immutable manifest artifact identity for browser-side delta hydration. */
    artifactKey?: string;
    namespace?: string;
    /** Source text was loaded for read-only display; unrelated closure docs omit it. */
    sourceLoaded?: boolean;
  }>;
}

export interface HydrateResponse {
  type: 'hydrateResult';
  id: string;
  ok: boolean;
  error?: string;
}

export interface InspectNamespaceRequest {
  type: 'inspectNamespace';
  id: string;
  documents: Array<{ uri: string; serializedModel: string }>;
}

export interface InspectNamespaceResponse {
  type: 'inspectNamespaceResult';
  id: string;
  /** Declaration snapshots only; never evidence of dependency/link readiness. */
  models: RosettaModel[];
  error?: string;
}

export interface DecodeReferenceRequest {
  type: 'decodeReference';
  id: string;
  bytes: Uint8Array;
}
export interface DecodeReferenceResponse {
  type: 'decodeReferenceResult';
  id: string;
  artifact?: DecodedReferenceArtifact;
  error?: string;
}
export interface ReviewReferenceRequest {
  type: 'reviewReference';
  id: string;
  input: Parameters<typeof reviewProjectCompatibility>;
}
export interface ReviewReferenceResponse {
  type: 'reviewReferenceResult';
  id: string;
  diagnostics?: ProjectDiagnostic[];
  error?: string;
}
export type WorkerRequest =
  | ReviewReferenceRequest
  | DecodeReferenceRequest
  | ParseRequest
  | ParseWorkspaceRequest
  | LinkDocumentRequest
  | HydrateRequest
  | InspectNamespaceRequest
  | ExpressionScopeRequest;

export interface ParseResponse {
  type: 'parseResult';
  id: string;
  model: RosettaModel | null;
  errors: string[];
}

export interface DeferredExportEntry {
  filePath: string;
  namespace: string;
  exports: Array<{ type: string; name: string }>;
}

export interface ParseWorkspaceResponse {
  type: 'parseWorkspaceResult';
  id: string;
  models: RosettaModel[];
  parsedModels: Array<{ filePath: string; model: RosettaModel; serializedModelJson?: string }>;
  errors: Record<string, string[]>;
  deferredExports: DeferredExportEntry[];
  dependencyGraph?: Record<string, string[]>;
  /**
   * Optional curated-bundle file map produced ONLY by the routed parse path
   * (workspace.ts:parseWorkspaceViaRouter). Lets the studio populate
   * LoadedModel.files with reference-only entries so the file count and
   * picker reflect curated bundle contents even though source text isn't
   * available client-side. The in-worker parseWorkspace path doesn't set
   * this — workers can't fetch curated bundles directly.
   */
  curatedRefOnlyFiles?: Record<string, import('../types/model-types.js').CachedFile[]>;
  /** Resolved manifest identities, including implicitly required bundles. */
  curatedBundleVersions?: Record<string, string>;
  curatedCacheSeeds?: import('../services/curated-cache-seeds.js').CuratedCacheSeed[];
}

export type WorkerResponse =
  | ReviewReferenceResponse
  | DecodeReferenceResponse
  | ParseResponse
  | ParseWorkspaceResponse
  | LinkDocumentResponse
  | HydrateResponse
  | InspectNamespaceResponse
  | ExpressionScopeResponse;

// Deferred corpus model map: URI string → raw JSON (never deserialized until needed).
// Populated by handleParseWorkspace, consumed lazily by RuneDslLinker.loadAstNode
// when Langium resolves cross-references during handleLinkDocument.
const deferredModelJson = new Map<string, string>();
const deferredModelReferences = new Map<string, string[]>();
let installedProjectDocuments: HydrateRequest['documents'] | undefined;
const deferredArtifactKeys = new Map<string, string>();
const invalidArtifactKeys = new Set<string>();
// User models are already published in the routed parse response.
const publishedUserModelUris = new Set<string>();

// Accumulates models deserialized via the deferred provider during a single
// handleLinkDocument call so they can be returned in LinkDocumentResponse.newModels.
// Reset at the start of each handleLinkDocument call.
let newModelsAccumulator: RosettaModel[] = [];

const deferredProvider: DeferredModelProvider = {
  getModel(uri: string): AstNode | undefined {
    if (!deferredModelJson.has(uri)) return undefined;
    const entries: Array<{ uri: string; json: string }> = [];
    try {
      // Immutable serialized pointers already identify their exact targets.
      // Register their closure together before Core revives any references,
      // including cycles; do not resolve the corpus again through name scopes.
      const pending = [uri];
      const visited = new Set<string>();
      while (pending.length) {
        const current = pending.pop()!;
        if (visited.has(current)) continue;
        visited.add(current);
        const json = deferredModelJson.get(current);
        if (json === undefined) continue;
        entries.push({ uri: current, json });
        for (const dependency of deferredModelReferences.get(current) ?? readLspModelMetadata(json).references) {
          pending.push(URI.parse(dependency).toString());
        }
      }
      const hydrated = hydrateModelDocuments({ RuneDsl, shared: RuneDsl.shared }, entries);
      for (const { model, document } of hydrated) {
        if (!isRosettaModel(model)) throw new Error('Expected a serialized RosettaModel');
        const key = document.uri.toString();
        if (publishedUserModelUris.has(key)) {
          // Editable source snapshots may predate the reference capture. Keep
          // their authored names on the canonical live scope/link boundary.
          relinkModelReferences(RuneDsl, model);
        } else newModelsAccumulator.push(model);
        deferredModelJson.delete(key);
        deferredModelReferences.delete(key);
      }
      return hydrated[0]!.model;
    } catch (error) {
      for (const entry of entries) {
        const key = deferredArtifactKeys.get(entry.uri);
        if (key) invalidArtifactKeys.add(key);
      }
      throw error;
    }
  },
  consume(uri: string): void {
    deferredModelJson.delete(uri);
    deferredModelReferences.delete(uri);
  }
};

const { RuneDsl } = createRuneDslServices(EmptyFileSystem, deferredProvider);
const factory = RuneDsl.shared.workspace.LangiumDocumentFactory;
const builder = RuneDsl.shared.workspace.DocumentBuilder;
const indexManager = RuneDsl.shared.workspace.IndexManager as RuneDslIndexManager;

// Track the active Langium services used by the most recent parseWorkspace.
let activeBuilder: typeof builder = builder;
let activeLangiumDocs = RuneDsl.shared.workspace.LangiumDocuments;

export const isParseResponse = withInstrumentation(
  function isParseResponse(value: unknown): value is ParseResponse {
    if (!isRecord(value)) {
      return false;
    }
    return (
      value.type === 'parseResult' &&
      typeof value.id === 'string' &&
      Array.isArray(value.errors) &&
      value.errors.every((entry) => typeof entry === 'string') &&
      (value.model === null || isRecord(value.model))
    );
  },
  {
    op: 'isParseResponse',
    capture: Capture.Output,
    sanitize: (value, which) => (which === 'output' ? value : undefined)
  }
);

export const isParseWorkspaceResponse = withInstrumentation(
  function isParseWorkspaceResponse(value: unknown): value is ParseWorkspaceResponse {
    if (!isRecord(value) || value.type !== 'parseWorkspaceResult' || typeof value.id !== 'string') {
      return false;
    }
    if (!Array.isArray(value.models) || !value.models.every((entry) => isRecord(entry))) {
      return false;
    }
    if (
      !Array.isArray(value.parsedModels) ||
      !value.parsedModels.every(
        (entry) => isRecord(entry) && typeof entry.filePath === 'string' && isRecord(entry.model)
      )
    ) {
      return false;
    }
    if (!isRecord(value.errors)) {
      return false;
    }
    if (
      !Object.values(value.errors).every(
        (entry) => Array.isArray(entry) && entry.every((message) => typeof message === 'string')
      )
    ) {
      return false;
    }
    if (!Array.isArray(value.deferredExports)) {
      return false;
    }
    return true;
  },
  {
    op: 'isParseWorkspaceResponse',
    capture: Capture.Output,
    sanitize: (value, which) => (which === 'output' ? value : undefined)
  }
);

// ---------------------------------------------------------------------------
// Worker message handler
// ---------------------------------------------------------------------------

/** Match the server's canonical wire form; never send live Langium objects. */
function modelSnapshot(
  model: RosettaModel,
  json = serializeRuneModel(RuneDsl.serializer.JsonSerializer, model)
): RosettaModel {
  return JSON.parse(json) as RosettaModel;
}

// Not `export const` here — this function is exported once, below, via
// the grouped `export { handleParse, handleParseWorkspace,
// handleLinkDocument };` statement (the codemod would otherwise introduce
// a duplicate-export TS2323 conflict with that pre-existing statement).
const handleParse = withInstrumentation(
  async function handleParse(req: ParseRequest): Promise<ParseResponse> {
    try {
      const document = await factory.fromString(req.content, URI.parse(req.uri ?? 'inmemory:///model.rosetta'));
      await builder.build([document], { validation: false, eagerLinking: false });
      const errors = parseErrorMessages(document.parseResult);
      const model = document.parseResult.value as RosettaModel;
      if (model) preserveCstText(model);
      return { type: 'parseResult', id: req.id, model: model ? modelSnapshot(model) : null, errors };
    } catch (e) {
      return {
        type: 'parseResult',
        id: req.id,
        model: null,
        errors: [(e as Error).message]
      };
    }
    // `req.content` is raw model source and output's `model`/`errors` carry
    // raw AST/parser message text — never captured. Only a safe count.
  },
  {
    op: 'handleParse',
    capture: Capture.Output,
    sanitize: (value, which) =>
      which === 'output' ? { errorCount: (value as ParseResponse).errors.length } : undefined
  }
);

async function resetWorkspace(): Promise<void> {
  const documents = RuneDsl.shared.workspace.LangiumDocuments.all.toArray();
  const indexedUris = new Map(
    indexManager.allElements().map((description) => [description.documentUri.toString(), description.documentUri])
  );
  // The builder owns parsed-document cleanup; deferred stubs have no document.
  await builder.update(
    [],
    documents.map((document) => document.uri)
  );
  for (const uri of indexedUris.values()) indexManager.remove(uri);
  installedProjectDocuments = undefined;
  deferredModelJson.clear();
  deferredModelReferences.clear();
  deferredArtifactKeys.clear();
  invalidArtifactKeys.clear();
  publishedUserModelUris.clear();
}

// See handleParse's comment above — exported via the grouped statement below.
const handleParseWorkspace = withInstrumentation(
  async function handleParseWorkspace(req: ParseWorkspaceRequest): Promise<ParseWorkspaceResponse> {
    const errors: Record<string, string[]> = {};
    try {
      const langiumDocs = RuneDsl.shared.workspace.LangiumDocuments;
      const userDocs: LangiumDocument<AstNode>[] = [];
      const models: RosettaModel[] = [];
      const parsedModels: Array<{ filePath: string; model: RosettaModel; serializedModelJson?: string }> = [];
      const deferredExports: DeferredExportEntry[] = [];

      await resetWorkspace();

      for (const file of req.files) {
        const uri = URI.parse(file.name);
        if (langiumDocs.hasDocument(uri)) langiumDocs.deleteDocument(uri);

        // DEPRECATED (019 Phase 0): pre-parsed corpus content no longer flows through
        // this path. The server-side /api/parse Pages Function fetches curated bundles
        // from curated-mirror directly and returns them in hydrationState. This branch
        // remains as a compatibility shim. The bounded standalone worker path
        // accepts raw user sources only, never serialized corpus entries. The
        // `.bundle-marker` synthetic file entries (workspace.ts BUNDLE_MARKER_SUFFIX)
        // also flow through this branch with `serializedModelJson: '{}'` and content '',
        // which the deferred-model machinery handles harmlessly.
        if (file.serializedModelJson) {
          // Corpus file — store raw JSON for lazy deserialization by RuneDslLinker.
          // Nothing is deserialized or added to LangiumDocuments here.
          deferredModelJson.set(uri.toString(), file.serializedModelJson);

          if (file.exports?.length) {
            // Register export stubs in IndexManager so Langium's scope provider can
            // locate corpus types when building cross-references in user documents.
            const descriptions: AstNodeDescription[] = file.exports.map((exp) => ({
              type: exp.type,
              name: exp.name,
              path: exp.path,
              documentUri: uri
            }));
            indexManager.registerExports(uri, descriptions);

            // Emit namespace-explorer stubs for the UI (no Langium involvement).
            const ns = namespaceFromSource(file.content);
            deferredExports.push({
              filePath: file.name,
              namespace: ns,
              exports: file.exports.map((exp) => ({ type: exp.type, name: exp.name }))
            });
          }
        } else {
          // User file — parse from source text and register in LangiumDocuments.
          const doc = factory.fromString(file.content, uri);
          langiumDocs.addDocument(doc);
          userDocs.push(doc);
        }
      }

      // Build user docs with eagerLinking: false — indexed but not yet linked.
      // Corpus docs are never built here; RuneDslLinker handles them on demand.
      if (userDocs.length > 0) {
        await builder.build(userDocs, { validation: false, eagerLinking: false });
      }

      // Track the active services so linkDocument can find documents from this parse.
      activeBuilder = builder;
      activeLangiumDocs = langiumDocs;

      // Pre-build URI→file name map to avoid O(N²) lookup in the collection loop.
      const uriToFileName = new Map<string, string>();
      for (const file of req.files) {
        uriToFileName.set(URI.parse(file.name).toString(), file.name);
      }

      // User files populate both models[] and parsedModels[].
      // Corpus models are not included here — they are not yet deserialized.
      for (const document of userDocs) {
        const model = document.parseResult.value as RosettaModel;
        if (model) {
          preserveCstText(model);
          const serializedModelJson = serializeRuneModel(RuneDsl.serializer.JsonSerializer, model);
          const snapshot = modelSnapshot(model, serializedModelJson);
          models.push(snapshot);
          const fileName = uriToFileName.get(document.uri?.toString() ?? '');
          if (fileName)
            parsedModels.push({
              filePath: fileName,
              model: snapshot,
              serializedModelJson
            });
        }
        const fileErrors = parseErrorMessages(document.parseResult);
        if (fileErrors.length > 0) {
          const docUri = document.uri?.toString() ?? '';
          const fileName = uriToFileName.get(docUri) ?? docUri;
          errors[fileName] = fileErrors;
        }
      }

      const namespaceModels = userDocs.flatMap((document) => {
        const model = document.parseResult.value;
        return isRosettaModel(model)
          ? [
              {
                namespace: namespaceFromSource(document.textDocument.getText()),
                imports: model.imports.map((entry) => entry.importedNamespace)
              }
            ]
          : [];
      });
      return {
        type: 'parseWorkspaceResult',
        id: req.id,
        models,
        parsedModels,
        dependencyGraph: buildDependencyGraph(
          namespaceModels,
          new Map(),
          new Set(namespaceModels.map((model) => model.namespace)),
          collectNamespaceDependencies(userDocs)
        ),
        errors,
        deferredExports
      };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[parser-worker] parseWorkspace failed', {
        id: req.id,
        error
      });
      const detail =
        error instanceof Error ? [error.message, error.stack].filter(Boolean).join('\n') : 'Workspace parsing failed.';
      return {
        type: 'parseWorkspaceResult',
        id: req.id,
        models: [],
        parsedModels: [],
        errors: {
          __worker__: [detail]
        },
        deferredExports: []
      };
    }
    // Same rationale as handleParse above — raw content in, raw AST/messages
    // out; only counts are safe.
  },
  {
    op: 'handleParseWorkspace',
    capture: Capture.Output,
    sanitize: (value, which) => {
      if (which !== 'output') return undefined;
      const result = value as ParseWorkspaceResponse;
      return { modelCount: result.models.length, errorFileCount: Object.keys(result.errors).length };
    }
  }
);

// See handleParse's comment above — exported via the grouped statement below.
const handleLinkDocument = withInstrumentation(
  async function handleLinkDocument(req: LinkDocumentRequest): Promise<LinkDocumentResponse> {
    newModelsAccumulator = [];
    invalidArtifactKeys.clear();
    let targetArtifactKey: string | undefined;
    try {
      const roots: LangiumDocument<AstNode>[] = [];
      const uris = new Set([req.uri, ...(req.additionalUris ?? [])].map((uri) => URI.parse(uri).toString()));
      for (const uri of uris) {
        const targetUri = URI.parse(uri);
        targetArtifactKey = deferredArtifactKeys.get(uri);
        // Materialize every requested root before building their shared scopes.
        let doc: LangiumDocument<AstNode> | undefined;
        if (deferredModelJson.has(uri)) {
          deferredProvider.getModel(uri);
          doc = activeLangiumDocs.getDocument(targetUri);
        } else if (activeLangiumDocs.hasDocument(targetUri)) {
          doc = activeLangiumDocs.getDocument(targetUri);
        }
        if (!doc) {
          return { type: 'linkDocumentResult', id: req.id, linked: false, errors: [], newModels: [] };
        }
        roots.push(doc);
      }

      // eagerLinking: true runs Langium's linker immediately.
      // RuneDslLinker.loadAstNode handles transitive corpus deps on demand,
      // each calling deferredProvider.getModel() which appends to newModelsAccumulator.
      // Only already-materialized documents participate. Compute their scopes
      // together before linking or serializing a newly captured dependency closure.
      // Deferred corpus entries remain lazy and do not enter this batch.
      const linkMaterialized = async (requested: readonly LangiumDocument[] = []) => {
        const unlinked = () => activeLangiumDocs.all.toArray().filter((entry) => entry.state < DocumentState.Linked);
        let pending = [...new Set([...requested, ...unlinked()])];
        while (pending.length) {
          await activeBuilder.build(pending, { validation: false, eagerLinking: true });
          pending = unlinked();
        }
      };
      await linkMaterialized(roots);

      const errors: string[] = [];
      for (const diag of roots.flatMap((doc) => doc.diagnostics ?? [])) {
        // `Diagnostic.message` widened to `string | MarkupContent` in newer LSP types.
        errors.push(typeof diag.message === 'string' ? diag.message : diag.message.value);
      }
      const snapshots = new Set(newModelsAccumulator);
      if (req.snapshot) {
        // A repeated request still needs the whole linked closure, even when
        // these dependencies were materialized by an earlier consumer/install.
        const pending = [...roots];
        const visited = new Set<string>();
        const installed =
          installedProjectDocuments &&
          new Set(installedProjectDocuments.map((entry) => URI.parse(entry.uri).toString()));
        while (pending.length) {
          const current = pending.pop()!;
          const uri = current.uri.toString();
          if (visited.has(uri)) continue;
          visited.add(uri);
          if (current.state < DocumentState.Linked) await linkMaterialized([current]);
          const model = current.parseResult.value;
          if (!isRosettaModel(model)) continue;
          snapshots.add(model);
          for (const node of AstUtils.streamAst(model)) {
            for (const { reference } of AstUtils.streamReferences(node)) {
              const targets = isMultiReference(reference) ? reference.items.map((item) => item.ref) : [reference.ref];
              for (const target of targets) {
                if (!target) continue;
                const dependency = AstUtils.getDocument(target);
                if (!installed || installed.has(dependency.uri.toString())) pending.push(dependency);
              }
            }
          }
        }
      }
      if (invalidArtifactKeys.size) {
        return {
          type: 'linkDocumentResult',
          id: req.id,
          linked: false,
          errors: [...errors, 'A deferred curated model could not be deserialized'],
          newModels: [],
          invalidArtifactKeys: [...invalidArtifactKeys]
        };
      }
      await linkMaterialized();
      return {
        type: 'linkDocumentResult',
        id: req.id,
        linked: true,
        errors,
        newModels: req.snapshot === 'uris' ? [] : [...snapshots].map((model) => modelSnapshot(model)),
        ...(req.snapshot === 'uris'
          ? { materializedUris: [...snapshots].map((model) => AstUtils.getDocument(model).uri.toString()) }
          : {})
      };
    } catch (error) {
      if (targetArtifactKey) invalidArtifactKeys.add(targetArtifactKey);
      return {
        type: 'linkDocumentResult',
        id: req.id,
        linked: false,
        errors: [(error as Error).message],
        newModels: [],
        ...(invalidArtifactKeys.size ? { invalidArtifactKeys: [...invalidArtifactKeys] } : {})
      };
    }
    // `req.uri` is a workspace-relative document URI (uri.ts convention) —
    // safe. Output errors/newModels carry raw content — only counts captured.
  },
  {
    op: 'handleLinkDocument',
    capture: Capture.Input | Capture.Output,
    sanitize: (value, which) => {
      if (which === 'input') return { uri: (value as [LinkDocumentRequest])[0].uri };
      const result = value as LinkDocumentResponse;
      return { linked: result.linked, errorCount: result.errors.length, newModelCount: result.newModels.length };
    }
  }
);

type HydrationDocument = HydrateRequest['documents'][number];

function sameHydrationDocument(previous: HydrationDocument, next: HydrationDocument): boolean {
  return (
    previous.uri === next.uri &&
    previous.serializedModel === next.serializedModel &&
    previous.bundleId === next.bundleId &&
    previous.artifactKey === next.artifactKey &&
    JSON.stringify(previous.references) === JSON.stringify(next.references) &&
    JSON.stringify(previous.exports) === JSON.stringify(next.exports)
  );
}

function addedCuratedDocuments(
  previous: HydrateRequest['documents'],
  next: HydrateRequest['documents']
): HydrationDocument[] | undefined {
  if (next.length <= previous.length) return;
  const remaining = new Map(next.map((document) => [URI.parse(document.uri).toString(), document]));
  if (remaining.size !== next.length) return;
  for (const document of previous) {
    const uri = URI.parse(document.uri).toString();
    const updated = remaining.get(uri);
    if (!updated || !sameHydrationDocument(document, updated)) return;
    remaining.delete(uri);
  }
  const added = [...remaining.values()];
  if (
    added.every(
      ({ artifactKey, bundleId }) =>
        artifactKey && bundleId && curatedArtifactIdentity(artifactKey)?.bundleId === bundleId
    )
  )
    return added;
}

async function handleHydrate(req: HydrateRequest): Promise<HydrateResponse> {
  try {
    const previous = installedProjectDocuments;
    if (
      previous?.length === req.documents.length &&
      req.documents.every((doc, index) => sameHydrationDocument(previous[index]!, doc))
    )
      return { type: 'hydrateResult', id: req.id, ok: true };

    // Published references already have canonical targets. Editable documents
    // resolve authored names against live scopes, which new exports can change.
    const added = previous && addedCuratedDocuments(previous, req.documents);
    const canExtend =
      added &&
      invalidArtifactKeys.size === 0 &&
      activeLangiumDocs.all.every((document) => {
        const key = deferredArtifactKeys.get(document.uri.toString());
        return Boolean(key && curatedArtifactIdentity(key));
      });
    if (canExtend) invalidateProjectResolution(RuneDsl);
    else await resetWorkspace();

    // Register each document using a single canonical URI for both the deferred-model
    // store and the symbol index, so deferredProvider.getModel() and registerExports()
    // always agree on the key.
    for (const doc of canExtend ? added : req.documents) {
      const uri = URI.parse(doc.uri);
      if (!doc.bundleId) publishedUserModelUris.add(uri.toString());
      deferredModelJson.set(uri.toString(), doc.serializedModel);
      if (doc.references) deferredModelReferences.set(uri.toString(), doc.references);
      if (doc.artifactKey) deferredArtifactKeys.set(uri.toString(), doc.artifactKey);
      if (doc.exports?.length) {
        const descriptions: AstNodeDescription[] = doc.exports.map((e) => ({
          type: e.type,
          name: e.name,
          path: e.path,
          documentUri: uri
        }));
        indexManager.registerExports(uri, descriptions);
      }
    }
    installedProjectDocuments = req.documents;
    return { type: 'hydrateResult', id: req.id, ok: true };
  } catch (err) {
    return {
      type: 'hydrateResult',
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

function prepareDraftPicker(
  owner: Parameters<typeof getExpressionRegions>[0],
  source: string,
  { target, draftSource, trail }: ExpressionPickerRequest
): ExpressionPickerRequest | undefined {
  if ('root' in target || !target.draftAddress || draftSource === undefined) return;
  const alias = 'draftAlias' in target;
  const postCondition = 'draftCondition' in target && target.draftCondition === 'postcondition';
  if ((alias || postCondition) && owner.$type !== 'RosettaFunction')
    throw new Error('Select a function to edit this expression.');
  const { candidate, parsed } = parseExpressionDraft(draftSource);
  if (parsed.hasErrors) return;
  const from =
    owner.$type === 'Data'
      ? getNodeSourceRegion(owner).to
      : postCondition
        ? getFunctionImplementationRegion(owner, source).to
        : getFunctionAliasInsertion(owner, source).from;
  let header = postCondition ? 'post-condition: ' : 'condition: ';
  if (alias) {
    let name = '_studioDraft';
    while (source.includes(name) || draftSource.includes(name)) name += '_';
    header = `alias ${name}: `;
  }
  const { text, expressionFrom } = formatExpressionInsertion(source, from, header, candidate);
  const translate = ({ from, to }: SourceRegion) => ({ from: expressionFrom + from, to: expressionFrom + to });
  const address = target.draftAddress;
  return {
    target: { ...address, root: translate(address.root), range: translate(address.range) },
    trail,
    candidateSource: source.slice(0, from) + text + source.slice(from)
  };
}

async function handleExpressionScope(
  req: ExpressionScopeRequest,
  privateCandidate = false
): Promise<ExpressionScopeResponse> {
  try {
    const candidateSource = req.compositionCandidate ?? req.picker?.candidateSource;
    if (candidateSource !== undefined) {
      if (!req.files) throw new Error('A candidate requires the captured workspace.');
      const originals = req.files;
      const owner = URI.parse(req.uri).toString();
      let found = false;
      const files = originals.map((file) => {
        if (URI.parse(file.name).toString() !== owner) return file;
        found = true;
        return { ...file, content: candidateSource, serializedModelJson: undefined };
      });
      if (!found) throw new Error('The captured function source is unavailable.');
      // This handler owns the existing serialized worker queue until restoration.
      // No queued request or published model can observe a private node draft.
      try {
        const picker = req.picker && { ...req.picker, candidateSource: undefined };
        return await handleExpressionScope({ ...req, picker, compositionCandidate: undefined, files }, true);
      } finally {
        await handleParseWorkspace({ type: 'parseWorkspace', id: req.id, files: originals });
      }
    }
    if (req.files) {
      const parsed = await handleParseWorkspace({ type: 'parseWorkspace', id: req.id, files: req.files });
      const uri = URI.parse(req.uri).toString();
      const errors = Object.entries(parsed.errors).flatMap(([file, errors]) =>
        file === '__worker__' || URI.parse(file).toString() === uri ? errors : []
      );
      if (errors.length) throw new Error(errors.join('\n'));
    }
    const linked = await handleLinkDocument({ type: 'linkDocument', id: req.id, uri: req.uri });
    if (!linked.linked) throw new Error('The expression document is not loaded.');
    const doc = activeLangiumDocs.getDocument(URI.parse(req.uri));
    const model = doc?.parseResult.value as RosettaModel | undefined;
    const owner = model && findExpressionOwner(model, req);
    if (!owner || (owner.$type !== 'RosettaFunction' && owner.$type !== 'Data'))
      throw new Error('The expression owner is unavailable.');
    if (req.composition) {
      if (owner.$type !== 'RosettaFunction') throw new Error('Select a function to compose.');
      const composition = describeFunctionComposition(owner, req.compositionCallables ? RuneDsl : undefined);
      if (privateCandidate && composition.supported && doc) {
        // Reuse the language validator; unrelated declarations do not block a node edit.
        const region = getNodeSourceRegion(owner);
        const diagnostics = await RuneDsl.validation.DocumentValidator.validateDocument(doc);
        for (const diagnostic of diagnostics) {
          const from = doc.textDocument.offsetAt(diagnostic.range.start);
          const to = doc.textDocument.offsetAt(diagnostic.range.end);
          if (diagnostic.severity !== 1 || from < region.from || to > region.to) continue;
          const message = typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value;
          composition.reasons.push({ message, region: { from, to }, code: 'unsupported' });
        }
        composition.supported = composition.reasons.length === 0;
      }
      return {
        type: 'expressionScopeResult',
        id: req.id,
        entries: [],
        composition
      };
    }
    const draft = req.picker && doc && prepareDraftPicker(owner, doc.textDocument.getText(), req.picker);
    if (draft) return handleExpressionScope({ ...req, picker: draft });
    const target = req.picker?.target;
    const draftCondition = target && 'draftCondition' in target ? target.draftCondition : req.draftCondition;
    const draftAlias = target && 'draftAlias' in target;
    let expression: RosettaExpression | undefined;
    if (draftCondition || draftAlias) {
      if (draftAlias && owner.$type !== 'RosettaFunction') throw new Error('Select a function to add an alias.');
      const postCondition = draftCondition === 'postcondition';
      // This synthetic node supplies scope at the insertion point without editing the linked document.
      expression = {
        $type: 'RosettaBooleanLiteral',
        value: true,
        $container: {
          $type: draftAlias ? 'ShortcutDeclaration' : 'Condition',
          postCondition,
          $container: owner,
          $containerProperty: draftAlias ? 'shortcuts' : postCondition ? 'postConditions' : 'conditions'
        },
        $containerProperty: 'expression'
      } as unknown as RosettaExpression;
    } else {
      const address = target && 'root' in target ? target : undefined;
      const root = address?.root ?? req.region;
      const row = getExpressionRegions(owner).find(
        (entry) => entry.region.from === root?.from && entry.region.to === root?.to
      );
      if (row && isRosettaExpression(row.expression)) {
        expression = row.expression;
        if (address) {
          const locator = RuneDsl.workspace.AstNodeLocator;
          const prefix = locator.getAstNodePath(expression);
          expression = AstUtils.streamAst(expression).find((node): node is RosettaExpression => {
            if (!isRosettaExpression(node)) return false;
            const region = getNodeSourceRegion(node);
            return (
              region.from === address.range.from &&
              region.to === address.range.to &&
              locator.getAstNodePath(node) === prefix + address.path
            );
          });
        }
      }
    }
    if (!expression) throw new Error('The expression source changed. Reopen the builder.');
    const argumentIndex = target && 'root' in target ? target.argumentIndex : undefined;
    const picker = req.picker && getExpressionPickerContext(expression, RuneDsl, req.picker.trail, argumentIndex);
    return {
      type: 'expressionScopeResult',
      id: req.id,
      entries: picker?.entries ?? getExpressionScope(expression, RuneDsl),
      picker
    };
  } catch (error) {
    return {
      type: 'expressionScopeResult',
      id: req.id,
      entries: [],
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

// ---------------------------------------------------------------------------
// Exported dispatcher — testable in Node without spinning up a Web Worker
// ---------------------------------------------------------------------------

// Langium's document/index services are mutable. A complete request, including
// scope's parse/link/read sequence, must own them until its response is captured.
let requestQueue: Promise<unknown> = Promise.resolve();
export const dispatchWorkerRequest = withInstrumentation(
  async function dispatchWorkerRequest(req: WorkerRequest): Promise<WorkerResponse> {
    const run = async (): Promise<WorkerResponse> => {
      switch (req.type) {
        case 'reviewReference':
          try {
            return {
              type: 'reviewReferenceResult',
              id: req.id,
              diagnostics: await reviewProjectCompatibility(...req.input)
            };
          } catch (error) {
            return {
              type: 'reviewReferenceResult',
              id: req.id,
              error: error instanceof Error ? error.message : String(error)
            };
          }
        case 'decodeReference':
          try {
            return { type: 'decodeReferenceResult', id: req.id, artifact: await prepareReferenceArtifact(req.bytes) };
          } catch (error) {
            return {
              type: 'decodeReferenceResult',
              id: req.id,
              error: error instanceof Error ? error.message : String(error)
            };
          }
        case 'parse':
          return handleParse(req);
        case 'parseWorkspace':
          return handleParseWorkspace(req);
        case 'linkDocument':
          return handleLinkDocument(req);
        case 'hydrate':
          return handleHydrate(req);
        case 'expressionScope':
          return handleExpressionScope(req);
        case 'inspectNamespace':
          return handleInspectNamespace(req);
      }
    };
    const response = requestQueue.then(run);
    requestQueue = response.catch(() => undefined);
    return response;
    // Delegates to already-instrumented handlers above (each with its own
    // tailored sanitizer) — capturing here too would be redundant and riskier
    // (this dispatcher sees every request/response shape generically).
  },
  { op: 'dispatchWorkerRequest' }
);

// ---------------------------------------------------------------------------
// Register message listener (only when running as a worker)
// ---------------------------------------------------------------------------

// `isWorkerGlobalScope` lives in ./runtime-guards.ts so that every worker
// module in this directory can share the same gate (see PR #214 — the prod
// regression that motivated the shared helper).
if (isWorkerGlobalScope()) {
  self.addEventListener('message', async (e: MessageEvent<WorkerRequest>) => {
    const response = await dispatchWorkerRequest(e.data);
    self.postMessage(response);
  });
}

export const isLinkDocumentResponse = withInstrumentation(
  function isLinkDocumentResponse(value: unknown): value is LinkDocumentResponse {
    if (!isRecord(value)) return false;
    return (
      value.type === 'linkDocumentResult' &&
      typeof value.id === 'string' &&
      typeof value.linked === 'boolean' &&
      Array.isArray(value.errors) &&
      value.errors.every((e) => typeof e === 'string') &&
      Array.isArray(value.newModels) &&
      (value.materializedUris === undefined ||
        (Array.isArray(value.materializedUris) && value.materializedUris.every((uri) => typeof uri === 'string')))
    );
  },
  {
    op: 'isLinkDocumentResponse',
    capture: Capture.Output,
    sanitize: (value, which) => (which === 'output' ? value : undefined)
  }
);

export { handleParse, handleParseWorkspace, handleLinkDocument };

// Test-only accessors. Exported for use by parser-worker-harness.ts.
// Not part of the worker's public message API.
export const _testInternals = withInstrumentation(
  function _testInternals() {
    return {
      deferredModelJson,
      services: RuneDsl
    };
    // Test-only escape hatch returning live internal state (deferredModelJson,
    // raw Langium services) — never capturable.
  },
  { op: '_testInternals' }
);

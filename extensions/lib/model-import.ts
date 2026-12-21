import type { ModelCatalogPreset } from "../../lib/model-catalog";
import { ContextWindowError, parseContextWindow } from "../../lib/model-context";

export const IMPORT_CONTEXT_KEY = "piWebImportContextWindow";
const DEFAULTS_URL = "/api/desktop/model-import";
const CATALOG_URL = "/api/desktop/model-import-catalog";

type ProvidersMap = Record<string, Record<string, unknown>>;
interface WithProviders {
  providers?: Record<string, object>;
}

export interface ImportableModel {
  id: string;
  name?: string;
  reasoning?: boolean;
  input?: string[];
  contextWindow?: number;
  maxTokens?: number;
  cost?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
}

export type ModelImportStatus =
  | { provider: string; phase: "loading" }
  | { provider: string; phase: "done"; total: number; matched: number; failed: number };

export function parseImportContextWindow(value: unknown): number | undefined {
  const parsed = parseContextWindow(value);
  return parsed !== undefined && Number.isSafeInteger(parsed) ? parsed : undefined;
}

export function extractImportContextWindows(config: WithProviders): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [providerId, provider] of Object.entries((config.providers ?? {}) as ProvidersMap)) {
    if (!provider || typeof provider !== "object" || !Object.hasOwn(provider, IMPORT_CONTEXT_KEY)) continue;
    const value = parseImportContextWindow(provider[IMPORT_CONTEXT_KEY]);
    if (value === undefined) throw new ContextWindowError(providerId);
    result[providerId] = value;
  }
  return result;
}

/**
 * Validates and normalizes `piWebImportContextWindow` fields to integers before
 * saving so invalid desktop defaults abort prior to writing `models.json` and
 * string/number representations stay canonical for dirty checking.
 */
export function normalizeImportDefaults<T extends WithProviders>(config: T): T {
  const extracted = extractImportContextWindows(config);
  if (!config.providers) return config;
  let changed = false;
  const providers: ProvidersMap = {};
  for (const [providerId, provider] of Object.entries(config.providers as ProvidersMap)) {
    if (
      provider
      && typeof provider === "object"
      && Object.hasOwn(provider, IMPORT_CONTEXT_KEY)
      && provider[IMPORT_CONTEXT_KEY] !== extracted[providerId]
    ) {
      providers[providerId] = { ...provider, [IMPORT_CONTEXT_KEY]: extracted[providerId] };
      changed = true;
    } else {
      providers[providerId] = provider;
    }
  }
  return changed ? { ...config, providers } : config;
}

export function withoutImportDefaults<T extends WithProviders>(config: T): T {
  if (!config.providers) return config;
  const providers = Object.fromEntries(
    Object.entries(config.providers as ProvidersMap).map(([providerId, provider]) => {
      if (!provider || typeof provider !== "object" || !Object.hasOwn(provider, IMPORT_CONTEXT_KEY)) {
        return [providerId, provider];
      }
      const rest = { ...provider };
      delete rest[IMPORT_CONTEXT_KEY];
      return [providerId, rest];
    }),
  );
  return { ...config, providers };
}

export async function withImportDefaults<T extends WithProviders>(
  config: T,
): Promise<{ config: T; loaded: boolean }> {
  if (!config.providers) return { config, loaded: true };
  let stored: Record<string, unknown> = {};
  try {
    const response = await fetch(DEFAULTS_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await response.json()) as { contextWindows?: Record<string, unknown> };
    if (response.ok && data.contextWindows && typeof data.contextWindows === "object") {
      stored = data.contextWindows;
    } else {
      return { config, loaded: false };
    }
  } catch {
    return { config, loaded: false };
  }
  const providers = Object.fromEntries(
    Object.entries(config.providers as ProvidersMap).map(([providerId, provider]) =>
      provider && typeof provider === "object" && Object.hasOwn(stored, providerId)
        ? [providerId, { ...provider, [IMPORT_CONTEXT_KEY]: stored[providerId] }]
        : [providerId, provider],
    ),
  );
  return { config: { ...config, providers }, loaded: true };
}

/**
 * Guards against clobbering other providers' stored defaults when the initial
 * desktop defaults load failed. Call before writing `models.json`.
 */
export function assertImportDefaultsWritable(config: WithProviders, defaultsLoaded: boolean): void {
  if (defaultsLoaded) return;
  const contextWindows = extractImportContextWindows(config);
  if (Object.keys(contextWindows).length > 0) {
    throw new Error("Could not load existing desktop import defaults; reload Settings before editing them.");
  }
}

export async function saveImportDefaults(config: WithProviders, defaultsLoaded: boolean): Promise<void> {
  if (!defaultsLoaded) return;
  const contextWindows = extractImportContextWindows(config);

  const response = await fetch(DEFAULTS_URL, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contextWindows }),
  });
  if (response.ok) return;
  let detail = "";
  try {
    detail = ((await response.json()) as { error?: string }).error ?? "";
  } catch {
    // Status code is sufficient.
  }
  throw new Error(detail || `HTTP ${response.status}`);
}

export async function fetchBatchImportPresets(
  ids: string[],
  provider: string,
  baseUrl?: string,
): Promise<{ presets: Map<string, ModelCatalogPreset>; failed: number }> {
  const presets = new Map<string, ModelCatalogPreset>();
  let failed = 0;
  for (let start = 0; start < ids.length; start += 300) {
    const batch = ids.slice(start, start + 300);
    try {
      const response = await fetch(CATALOG_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: batch, provider, baseUrl }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { presets: { id: string; preset: ModelCatalogPreset }[] };
      for (const { id, preset } of data.presets) presets.set(id, preset);
    } catch {
      failed = ids.length - start;
      break;
    }
  }
  return { presets, failed };
}

/**
 * Merges a models.dev catalog preset into an imported model without overwriting
 * values the provider already returned. Applies `defaultContextWindow` when set.
 */
export function mergeCatalogPresetIntoModel<T extends ImportableModel>(
  model: T,
  preset: ModelCatalogPreset | undefined,
  defaultContextWindow?: number,
): T {
  const next: T = { ...model };
  if (preset) {
    if (!next.name && preset.name) next.name = preset.name;
    if (next.reasoning === undefined && preset.reasoning !== undefined) next.reasoning = preset.reasoning;
    if ((!next.input || next.input.length === 0) && preset.input?.length) next.input = [...preset.input];
    if (next.contextWindow === undefined && preset.contextWindow !== undefined) next.contextWindow = preset.contextWindow;
    if (next.maxTokens === undefined && preset.maxTokens !== undefined) next.maxTokens = preset.maxTokens;
    if (!next.cost && preset.cost) next.cost = { ...preset.cost };
  }
  if (defaultContextWindow !== undefined) {
    next.contextWindow = defaultContextWindow;
  }
  return next;
}

/**
 * Runs async catalog auto-fill for a newly imported batch of models.
 * Consecutive imports on the same provider each merge their own `idSet`
 * independently so an earlier batch is never dropped by a later import.
 */
export function runModelImportEnrichment(
  providerName: string,
  addedIds: string[],
  baseUrl: string | undefined,
  onStatus: (status: ModelImportStatus) => void,
  onMerge: (presets: Map<string, ModelCatalogPreset>, idSet: ReadonlySet<string>) => void,
): void {
  if (addedIds.length === 0) return;
  onStatus({ provider: providerName, phase: "loading" });
  void fetchBatchImportPresets(addedIds, providerName, baseUrl).then(({ presets, failed }) => {
    if (presets.size > 0) onMerge(presets, new Set(addedIds));
    onStatus({ provider: providerName, phase: "done", total: addedIds.length, matched: presets.size, failed });
  });
}

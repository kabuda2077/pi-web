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

export async function withImportDefaults<T extends WithProviders>(config: T): Promise<T> {
  if (!config.providers) return config;
  let stored: Record<string, unknown> = {};
  try {
    const response = await fetch(DEFAULTS_URL, { cache: "no-store" });
    const data = (await response.json()) as { contextWindows?: Record<string, unknown> };
    if (response.ok && data.contextWindows && typeof data.contextWindows === "object") {
      stored = data.contextWindows;
    }
  } catch {
    return config;
  }
  const providers = Object.fromEntries(
    Object.entries(config.providers as ProvidersMap).map(([providerId, provider]) =>
      provider && typeof provider === "object" && Object.hasOwn(stored, providerId)
        ? [providerId, { ...provider, [IMPORT_CONTEXT_KEY]: stored[providerId] }]
        : [providerId, provider],
    ),
  );
  return { ...config, providers };
}

export async function saveImportDefaults(config: WithProviders): Promise<void> {
  const response = await fetch(DEFAULTS_URL, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contextWindows: extractImportContextWindows(config) }),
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

/** Runs async catalog auto-fill for newly imported models and applies matched presets via `onMerge`. */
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

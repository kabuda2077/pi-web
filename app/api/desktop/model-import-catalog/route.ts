import { NextResponse } from "next/server";
import {
  flattenModelsDevCatalog,
  recommendModelCatalogPreset,
  type ModelCatalogEntry,
} from "@/lib/model-catalog";
import { createRefreshingCache } from "@/lib/refreshing-cache";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const MODELS_DEV_URL = "https://models.dev/api.json";
const CATALOG_TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;

async function fetchCatalog(): Promise<ModelCatalogEntry[]> {
  const response = await fetch(MODELS_DEV_URL, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`models.dev returned HTTP ${response.status}`);
  const entries = flattenModelsDevCatalog(await response.json());
  if (entries.length === 0) throw new Error("models.dev returned an empty catalog");
  return entries;
}

// Reuses pi-web's shared in-memory catalog cache without modifying app/api/models-config/catalog/route.ts.
const loadCatalog = createRefreshingCache("pi-web:models-dev-catalog", CATALOG_TTL_MS, fetchCatalog);

export async function POST(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  const body = (await request.json().catch(() => null)) as {
    ids?: unknown;
    provider?: unknown;
    baseUrl?: unknown;
  } | null;

  if (
    !Array.isArray(body?.ids)
    || body.ids.length > 300
    || !body.ids.every((id: unknown) => typeof id === "string")
    || typeof body.provider !== "string"
    || (body.baseUrl != null && typeof body.baseUrl !== "string")
  ) {
    return NextResponse.json({ error: "Invalid model import batch" }, { status: 400 });
  }

  try {
    const entries = await loadCatalog();
    const presets = Array.from(new Set<string>(body.ids)).flatMap((id) => {
      const match = recommendModelCatalogPreset(entries, id, body.provider as string, (body.baseUrl as string) ?? "");
      return match.exactMatches ? [{ id, preset: match.preset }] : [];
    });
    return NextResponse.json({ presets });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 502 },
    );
  }
}

import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { readDesktopConfigStrict, updateDesktopConfig } from "@/extensions/lib/desktop-config";
import { parseImportContextWindow } from "@/extensions/lib/model-import";

export const dynamic = "force-dynamic";

const MAX_PROVIDERS = 1000;

export function GET() {
  try {
    const config = readDesktopConfigStrict();
    return Response.json({ contextWindows: config.modelImportContextWindows });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  let body: { contextWindows?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const raw = body?.contextWindows;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return Response.json({ error: "contextWindows must be an object" }, { status: 400 });
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > MAX_PROVIDERS) {
    return Response.json({ error: "Too many providers" }, { status: 400 });
  }

  const next: Record<string, number> = {};
  for (const [providerId, value] of entries) {
    const parsed = parseImportContextWindow(value);
    if (parsed === undefined) {
      return Response.json(
        { error: `Context window of ${providerId} must be a positive whole number of tokens` },
        { status: 400 },
      );
    }
    Object.defineProperty(next, providerId, {
      value: parsed,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  const saved = await updateDesktopConfig((config, save) => {
    config.modelImportContextWindows = next;
    save();
    return config.modelImportContextWindows;
  });
  return Response.json({ contextWindows: saved });
}

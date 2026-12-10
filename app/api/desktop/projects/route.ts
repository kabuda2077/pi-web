import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { allowFileRoot } from "@/lib/allowed-roots";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { readDesktopConfig, updateDesktopConfig } from "@/extensions/lib/desktop-config";
import { normalizePathKey } from "@/extensions/lib/temp-chats";

export const dynamic = "force-dynamic";

export function GET() {
  const config = readDesktopConfig();
  return Response.json({ projects: config.pinnedProjects });
}

export async function POST(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  let body: { path?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const raw = body?.path;
  if (typeof raw !== "string" || !raw || raw.includes("\0") || !isAbsolute(raw)) {
    return Response.json({ error: "Select an absolute directory path" }, { status: 400 });
  }

  let canonical: string;
  try {
    canonical = realpathSync.native(raw);
    if (!statSync(canonical).isDirectory()) throw new Error("not a directory");
    accessSync(canonical, constants.R_OK);
  } catch {
    return Response.json({ error: "Select an existing, readable directory" }, { status: 400 });
  }

  allowFileRoot(canonical);
  const key = normalizePathKey(canonical);
  const projects = await updateDesktopConfig((config, save) => {
    if (!config.pinnedProjects.some((p) => normalizePathKey(p) === key)) {
      config.pinnedProjects.unshift(canonical);
      save();
    }
    return config.pinnedProjects;
  });

  return Response.json({ path: canonical, projects });
}

export async function DELETE(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  let body: { path?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body?.path !== "string" || !body.path) {
    return Response.json({ error: "Missing path" }, { status: 400 });
  }
  const key = normalizePathKey(body.path);
  const projects = await updateDesktopConfig((config, save) => {
    const next = config.pinnedProjects.filter((p) => normalizePathKey(p) !== key);
    if (next.length !== config.pinnedProjects.length) {
      config.pinnedProjects = next;
      save();
    }
    return config.pinnedProjects;
  });
  return Response.json({ projects });
}

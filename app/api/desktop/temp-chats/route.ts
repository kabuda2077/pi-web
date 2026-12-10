import { allowFileRoot } from "@/lib/allowed-roots";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { getRpcSessionInfos } from "@/lib/rpc-manager";
import { listSessionSummaries } from "@/lib/session-reader";
import {
  normalizePathKey,
  readTempChats,
  releaseTempChat,
  reserveTempChat,
  setTempChatRoot,
  TempChatRootError,
} from "@/extensions/lib/temp-chats";

export const dynamic = "force-dynamic";

function holderOf(request: Request): string | undefined {
  const holder = new URL(request.url).searchParams.get("holder");
  return holder && holder.length <= 100 ? holder : undefined;
}

function failure(error: unknown) {
  const status = error instanceof TempChatRootError ? 400 : 500;
  return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status });
}

export function GET() {
  try {
    return Response.json(readTempChats());
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const sessions = [
      ...(await listSessionSummaries()),
      ...getRpcSessionInfos({ includeTransient: true }),
    ];
    const used = new Set(sessions.map((s) => normalizePathKey(s.cwd)));
    const chat = await reserveTempChat((cwd) => used.has(normalizePathKey(cwd)), holderOf(request));
    allowFileRoot(chat.cwd);
    return Response.json(chat);
  } catch (error) {
    return failure(error);
  }
}

export function DELETE(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  const url = new URL(request.url);
  releaseTempChat({ holder: holderOf(request), cwd: url.searchParams.get("cwd") });
  return Response.json({ released: true });
}

export async function PUT(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  let body: { root?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    return Response.json(await setTempChatRoot(body?.root));
  } catch (error) {
    return failure(error);
  }
}

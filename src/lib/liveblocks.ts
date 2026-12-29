import "server-only";

import { Liveblocks } from "@liveblocks/node";

let liveblocksClient: Liveblocks | null = null;

export function getLiveblocksClient(): Liveblocks | null {
  const secret = process.env.LIVEBLOCKS_SECRET_KEY;

  if (!secret || !secret.startsWith("sk_")) {
    return null;
  }

  if (!liveblocksClient) {
    liveblocksClient = new Liveblocks({ secret });
  }

  return liveblocksClient;
}
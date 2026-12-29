"use client";

import { LiveblocksProvider, RoomProvider } from "@liveblocks/react";
import type { ReactNode } from "react";

type Context = "personal" | "project" | "share";

export default function LiveblocksRoom({
  noteId,
  context,
  projectId,
  shareToken,
  children,
}: {
  noteId: string;
  context: Context;
  projectId?: string;
  shareToken?: string;
  children: ReactNode;
}) {
  const room = `nwoke-note:${noteId}`;

  return (
    <LiveblocksProvider
      authEndpoint={async (requestedRoom) => {
        const response = await fetch("/api/liveblocks/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room: requestedRoom || room,
            noteId,
            context,
            ...(projectId ? { projectId } : {}),
            ...(shareToken ? { shareToken } : {}),
          }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Liveblocks authorization failed.");
        return data;
      }}
    >
      <RoomProvider id={room} initialPresence={{}}>
        {children}
      </RoomProvider>
    </LiveblocksProvider>
  );
}

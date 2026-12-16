import { api } from "./client";

let session: Promise<void> | null = null;

/**
 * Get the owner cookie once before any upload. Without it, parallel first uploads would each
 * receive a different owner id and all but one file would become inaccessible.
 */
export function ensureSession(): Promise<void> {
  session ??= api.GET("/api/v1/session").then(
    ({ response }) => {
      if (!response.ok) throw new Error(`session ${response.status}`);
    },
  );
  session.catch(() => {
    session = null;
  });
  return session;
}

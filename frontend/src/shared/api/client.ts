import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

/** Empty in development (same-origin via Next rewrites); the API origin in production. */
export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

export const api = createClient<paths>({ baseUrl: API_BASE, credentials: "include" });

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export type FileOut = components["schemas"]["FileOut"];

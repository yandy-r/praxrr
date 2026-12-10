/**
 * Naming token shape types shared by the per-Arr naming token sets.
 *
 * Shared between frontend (preview, token reference) and backend (validation).
 * No Svelte/DOM dependencies — pure TypeScript.
 */

export interface NamingToken {
  token: string;
  description: string;
  example: string;
}

export interface TokenCategory {
  name: string;
  tokens: NamingToken[];
}

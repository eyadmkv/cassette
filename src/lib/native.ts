// The only place that talks to the native layer. Keeping every `invoke` in one
// file means the IPC surface can be read in a single screen and the rest of the
// frontend stays free of Tauri specifics.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** True inside the Tauri window. A plain browser preview has no native layer. */
export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function secureGet(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("secure_get");
}

export async function secureSet(value: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("secure_set", { value });
}

export async function secureClear(): Promise<void> {
  if (!isTauri()) return;
  await invoke("secure_clear");
}

export async function openExternal(url: string): Promise<void> {
  await invoke("open_external", { url });
}

export async function oauthStart(portHint: number): Promise<number> {
  return invoke<number>("oauth_start", { portHint });
}

export async function oauthCancel(): Promise<void> {
  if (!isTauri()) return;
  await invoke("oauth_cancel");
}

export function onOauthCallback(handler: (query: string) => void): Promise<UnlistenFn> {
  return listen<string>("oauth://callback", (event) => handler(event.payload));
}

export function onOauthError(handler: (message: string) => void): Promise<UnlistenFn> {
  return listen<string>("oauth://error", (event) => handler(event.payload));
}

export function onOauthCancelled(handler: () => void): Promise<UnlistenFn> {
  return listen("oauth://cancelled", () => handler());
}

export async function probeTarget(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("probe_target");
}

export async function probeResult(payload: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("probe_result", { payload });
}

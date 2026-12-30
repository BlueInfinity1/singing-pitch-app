export function redactAiDebug<T>(value: T, secrets?: string[]): T;
export function formatAiDebugBundle(value: { app: Record<string, unknown>; context: Record<string, unknown>; diagnostic?: unknown }, secrets?: string[]): string;

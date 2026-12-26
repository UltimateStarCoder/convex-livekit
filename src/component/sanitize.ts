export function sanitizeAttributes(input: unknown) {
  const entries = Object.entries(record(input)).filter(
    (entry): entry is [string, string] => {
      const [key, value] = entry;
      return (
        typeof value === "string" &&
        /^[ -~]{1,1024}$/.test(key) &&
        !/^[$_]/.test(key)
      );
    },
  );
  return entries.length
    ? Object.fromEntries(entries.slice(0, 1024))
    : undefined;
}

export function sanitizePermission(input: unknown) {
  if (!input) return undefined;
  const p = record(input);
  return {
    canSubscribe: bool(p.canSubscribe),
    canPublish: bool(p.canPublish),
    canPublishData: bool(p.canPublishData),
    canPublishSources: Array.isArray(p.canPublishSources)
      ? p.canPublishSources.map(enumValue).filter((x) => x !== undefined)
      : undefined,
    canUpdateMetadata: bool(p.canUpdateMetadata),
    canSubscribeMetrics: bool(p.canSubscribeMetrics),
    canManageAgentSession: bool(p.canManageAgentSession),
    canReceiveSensitiveData: Array.isArray(p.canReceiveSensitiveData)
      ? p.canReceiveSensitiveData.map(enumValue).filter((x) => x !== undefined)
      : undefined,
    hidden: bool(p.hidden),
    recorder: bool(p.recorder),
    agent: bool(p.agent),
  };
}

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function text(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

export function bool(value: unknown) {
  return typeof value === "boolean" ? value : undefined;
}

export function enumValue(value: unknown) {
  return text(value) ?? number(value);
}

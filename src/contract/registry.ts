export type RegistryEntry = { operatorRoot: string; revealCommitment: string };
export type Registry = ReadonlyMap<string, RegistryEntry>;

export function parseRegistry(text: string): Registry {
  const m = new Map<string, RegistryEntry>();
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const parts = t.split(/\s+/);
    if (
      parts.length !== 3 ||
      !/^[0-9a-f]{64}$/.test(parts[1]!) ||
      !/^[0-9a-f]{64}$/.test(parts[2]!) ||
      m.has(parts[0]!)
    )
      throw new Error(`malformed registry line: ${t}`);
    m.set(parts[0]!, { operatorRoot: parts[1]!, revealCommitment: parts[2]! });
  }
  return m;
}

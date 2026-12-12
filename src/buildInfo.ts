export const BUILD = { commit: __APP_COMMIT__, dirty: __APP_DIRTY__ } as const;
export const shortCommit = (c: string) => (c.length >= 12 ? c.slice(0, 12) : c);

/** What a field of something that is kept on several devices can hold. */
type FieldValue = string | number | boolean | null;

export type MergedChange<Fields> = {
  /** What both sides want. Where they disagree it still holds what is on the server. */
  merged: Fields;
  /** The fields that both sides changed, each into something else. */
  disputed: (keyof Fields)[];
};

/**
 * Combines what was changed on a device with what was changed on the server
 * meanwhile. `base` is what the device saw when the user began. A field that only
 * one side changed takes the value of that side.
 */
export function mergeChange<Fields extends Record<keyof Fields, FieldValue>>({ base, device, server }: { base: Fields; device: Fields; server: Fields }): MergedChange<Fields> {
  const merged = { ...server };
  const disputed: (keyof Fields)[] = [];
  for (const field of Object.keys(server) as (keyof Fields)[]) {
    if (device[field] === base[field] || device[field] === server[field]) continue;
    if (server[field] === base[field]) merged[field] = device[field];
    else disputed.push(field);
  }
  return { merged, disputed };
}

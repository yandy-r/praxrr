import type { EmbedBuilder } from '../builder.ts';

/** Discord's hard limits are 6000 chars / 25 fields per embed; 5800 leaves headroom. */
export const MAX_EMBED_SIZE = 5800;
export const MAX_FIELDS_PER_EMBED = 25;
export const MAX_FIELD_VALUE = 1024;
export const MAX_FIELD_NAME = 256;

/** Truncate an embed field name to the field-name limit. */
export function truncateFieldName(name: string): string {
  if (name.length <= MAX_FIELD_NAME) return name;
  return name.slice(0, MAX_FIELD_NAME - 3) + '...';
}

/** Character count of an embed's current content. */
export function getEmbedSize(embed: EmbedBuilder): number {
  const built = embed.build();
  let size = 0;
  if (built.author?.name) size += built.author.name.length;
  if (built.title) size += built.title.length;
  if (built.description) size += built.description.length;
  if (built.footer?.text) size += built.footer.text.length;
  if (built.timestamp) size += built.timestamp.length;
  if (built.fields) {
    for (const field of built.fields) {
      size += field.name.length + field.value.length;
    }
  }
  return size;
}

/** Number of fields on an embed. */
export function getFieldCount(embed: EmbedBuilder): number {
  return embed.build().fields?.length ?? 0;
}

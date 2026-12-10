import type { TrashGuideSourceArrType } from '#shared/trashguide/types.ts';

export interface ConfigOption {
  name: string;
}

export interface Database {
  id: number;
  name: string;
  namingConfigs: ConfigOption[];
  qualityDefinitionsConfigs: ConfigOption[];
  mediaSettingsConfigs: ConfigOption[];
}

export interface TrashGuideMediaManagementSource {
  sourceId: number;
  sourceName: string;
  sourceArrType: TrashGuideSourceArrType;
  namingEntities: string[];
  qualitySizeEntities: string[];
  selectedNaming: string | null;
  selectedQualityDefinitions: string | null;
}

export type SourceType = 'pcd' | 'trash';

export type ParsedSelection =
  | { sourceType: 'pcd'; databaseId: number; configName: string }
  | { sourceType: 'trash'; sourceId: number; itemName: string }
  | null;

export type SelectionOption = {
  value: string;
  label: string;
};

export function encodeValue(sourceType: SourceType, id: number, name: string): string {
  return JSON.stringify([sourceType, id, name]);
}

export function parseSelectionValue(value: string): ParsedSelection {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;

    // New 3-element format: [sourceType, id, name]
    if (parsed.length === 3) {
      const sourceType = parsed[0] as SourceType;
      const id = Number(parsed[1]);
      const name = String(parsed[2]);
      if (Number.isNaN(id) || !name) return null;

      if (sourceType === 'pcd') {
        return { sourceType: 'pcd', databaseId: id, configName: name };
      }
      if (sourceType === 'trash') {
        return { sourceType: 'trash', sourceId: id, itemName: name };
      }
      return null;
    }

    // Legacy 2-element format: [databaseId, configName]
    if (parsed.length === 2) {
      const databaseId = Number(parsed[0]);
      const configName = String(parsed[1]);
      if (!Number.isNaN(databaseId) && configName) {
        return { sourceType: 'pcd', databaseId, configName };
      }
    }
  } catch {
    // Ignore malformed values and clear selection.
  }
  return null;
}

import { type ArrAppType, isArrAppType } from '#shared/arr/capabilities.ts';
import type { EntityType } from '#shared/pcd/portable.ts';
import { getArrTypeLabel } from './rows.ts';

/** Everything that differs between the media management lists, apart from their columns and tags. */
export interface ListSection {
  /** Route segment under /media-management/[databaseId]/ */
  slug: 'naming' | 'media-settings' | 'quality-definitions';
  /** Page title; lowercased in "unknown type" errors */
  title: string;
  /** Singular noun for one config, pluralized with "s" */
  configNoun: string;
  /** Noun used by the search and source filter controls */
  searchNoun: string;
  searchKeys: ('name' | 'arr_type')[];
  /** Entity type per Arr app. Explicit so no app is inferred from a sibling. */
  entityTypes: Record<ArrAppType, EntityType>;
  /** Segment of the TRaSH guide entity page; null when TRaSH sources have no such entity */
  trashSlug: 'naming' | 'quality-sizes' | null;
  /** localStorage keys. Saved preferences depend on them, so do not rename. */
  storage: {
    view: string;
    searchPrefix: string;
    localOnlyPrefix: string;
    sourceFilterPrefix: string;
  };
}

export const NAMING_SECTION: ListSection = {
  slug: 'naming',
  title: 'Naming',
  configNoun: 'naming config',
  searchNoun: 'naming configs',
  searchKeys: ['name', 'arr_type'],
  entityTypes: { radarr: 'radarr_naming', sonarr: 'sonarr_naming', lidarr: 'lidarr_naming' },
  trashSlug: 'naming',
  storage: {
    view: 'namingSettingsView',
    searchPrefix: 'namingConfigsSearch',
    localOnlyPrefix: 'namingLocalOnly',
    sourceFilterPrefix: 'namingSourceFilter',
  },
};

export const MEDIA_SETTINGS_SECTION: ListSection = {
  slug: 'media-settings',
  title: 'Media Settings',
  configNoun: 'media settings config',
  searchNoun: 'media settings',
  searchKeys: ['name', 'arr_type'],
  entityTypes: {
    radarr: 'radarr_media_settings',
    sonarr: 'sonarr_media_settings',
    lidarr: 'lidarr_media_settings',
  },
  trashSlug: null,
  storage: {
    view: 'mediaSettingsView',
    searchPrefix: 'mediaSettingsConfigsSearch',
    localOnlyPrefix: 'mediaSettingsLocalOnly',
    sourceFilterPrefix: 'mediaSettingsSourceFilter',
  },
};

export const QUALITY_DEFINITIONS_SECTION: ListSection = {
  slug: 'quality-definitions',
  title: 'Quality Definitions',
  configNoun: 'quality definitions config',
  searchNoun: 'quality definitions',
  searchKeys: ['name'],
  entityTypes: {
    radarr: 'radarr_quality_definitions',
    sonarr: 'sonarr_quality_definitions',
    lidarr: 'lidarr_quality_definitions',
  },
  trashSlug: 'quality-sizes',
  storage: {
    view: 'qualityDefinitionsView',
    searchPrefix: 'qualityDefinitionsConfigsSearch',
    localOnlyPrefix: 'qualityDefinitionsLocalOnly',
    sourceFilterPrefix: 'qualityDefinitionsSourceFilter',
  },
};

/** Identifies the row a clone, copy, clipboard or export button was pressed on. */
export interface RowActionDetail {
  name: string;
  arr_type: string;
}

type RowActionTarget =
  { ok: true; name: string; arrType: ArrAppType; entityType: EntityType } | { ok: false; error: string };

/** Validate a row action and resolve its entity type. The name is a lookup key, so it is returned untrimmed. */
export function resolveRowActionTarget(section: ListSection, { name, arr_type }: RowActionDetail): RowActionTarget {
  if (!name?.trim()) {
    return { ok: false, error: `Missing ${section.configNoun} name` };
  }

  if (!isArrAppType(arr_type)) {
    return { ok: false, error: `Unknown ${section.title.toLowerCase()} type "${getArrTypeLabel(arr_type)}"` };
  }

  return { ok: true, name, arrType: arr_type, entityType: section.entityTypes[arr_type] };
}

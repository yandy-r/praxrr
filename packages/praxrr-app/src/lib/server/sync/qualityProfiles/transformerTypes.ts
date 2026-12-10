/**
 * Quality Profile transformer types
 * PCD-side quality profile shapes and the comparable preview payload
 */

import type { ArrLanguage, ArrQualityProfileItem } from '#arr/types.ts';

export interface PcdQualityProfile {
  id: number;
  name: string;
  upgradesAllowed: boolean;
  minimumCustomFormatScore: number;
  upgradeUntilScore: number;
  upgradeScoreIncrement: number;
  qualities: PcdQualityItem[];
  language: PcdLanguageConfig | null;
  customFormats: PcdCustomFormatScore[];
}

export interface PcdQualityItem {
  type: 'quality' | 'group';
  referenceId: number;
  name: string;
  position: number;
  enabled: boolean;
  upgradeUntil: boolean;
  members?: { id: number; name: string }[];
}

export interface PcdLanguageConfig {
  id: number;
  name: string;
  type: 'must' | 'only' | 'not' | 'simple';
}

export interface PcdCustomFormatScore {
  formatId: number;
  formatName: string;
  score: number;
}

export interface QualityProfileComparableInput {
  name?: string;
  items?: unknown;
  language?: ArrLanguage;
  upgradeAllowed?: boolean;
  cutoff?: number;
  minFormatScore?: number;
  cutoffFormatScore?: number;
  minUpgradeFormatScore?: number;
  formatItems?: unknown;
}

export interface QualityProfileComparablePayload {
  name: string;
  items: ArrQualityProfileItem[];
  language?: ArrLanguage;
  upgradeAllowed: boolean;
  cutoff: number;
  minFormatScore: number;
  cutoffFormatScore: number;
  /** Omitted for Lidarr, whose quality profile resource has no `minUpgradeFormatScore`. */
  minUpgradeFormatScore?: number;
  /** Keyed by `format` id; `name` is excluded (see `normalizeQualityProfileForPreview`). */
  formatItems: { format: number; score: number }[];
}

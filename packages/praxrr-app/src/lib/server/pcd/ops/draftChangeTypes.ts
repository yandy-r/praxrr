import type { OperationType } from '../core/types.ts';
import type { QualityDefinitionEntry } from '#shared/pcd/display.ts';

export type ParsedMetadata = {
  operation?: OperationType;
  entity?: string;
  name?: string;
  previousName?: string;
  summary?: string;
  title?: string;
  changed_fields?: string[];
  stable_key?: { key: string; value: string };
  depends_on?: Array<{ entity?: string; key?: string; value?: string }>;
  group_id?: string;
  generated?: boolean;
};

export type DraftOpDetails = {
  id: number;
  operation: OperationType;
  title: string;
  summary?: string;
  createdAt: string;
  sequence: number | null;
  groupId?: string;
  generated?: boolean;
};

export type FieldAggregate = {
  field: string;
  label: string;
  before?: unknown;
  after?: unknown;
  add?: unknown[];
  remove?: unknown[];
  items?: unknown[];
  beforeItems?: unknown[];
  afterItems?: unknown[];
  conditions?: ConditionDiff[];
  tests?: TestDiff[];
};

export type ConditionSnapshot = {
  type?: string;
  arrType?: string;
  negate?: boolean;
  required?: boolean;
  values?: Record<string, unknown> | null;
};

export type ConditionDiff = {
  name: string;
  change: 'added' | 'removed' | 'updated';
  before?: ConditionSnapshot;
  after?: ConditionSnapshot;
};

export type TestSnapshot = {
  title?: string;
  type?: string;
  shouldMatch?: boolean;
  description?: string | null;
};

export type TestDiff = {
  name: string;
  change: 'added' | 'removed' | 'updated';
  before?: TestSnapshot;
  after?: TestSnapshot;
};

export type DraftEntitySectionRow =
  | {
      kind: 'field';
      field: string;
      label: string;
      before?: unknown;
      after?: unknown;
      add?: unknown[];
      remove?: unknown[];
    }
  | {
      kind: 'quality_definition_entries';
      field: string;
      label: string;
      beforeEntries?: QualityDefinitionEntry[];
      afterEntries?: QualityDefinitionEntry[];
    }
  | {
      kind: 'conditions';
      field: string;
      label: string;
      rows: ConditionDiff[];
    }
  | {
      kind: 'tests';
      field: string;
      label: string;
      rows: TestDiff[];
    }
  | {
      kind: 'custom_format_scores';
      field: string;
      label: string;
      rows: Array<{
        custom_format_name: string;
        arr_type: string;
        before: number | null;
        after: number | null;
      }>;
    }
  | {
      kind: 'ordered_items';
      field: string;
      label: string;
      beforeItems?: Array<{
        type: string;
        name: string;
        position: number;
        enabled: boolean;
        upgradeUntil: boolean;
        members?: Array<{ name: string }>;
      }>;
      afterItems?: Array<{
        type: string;
        name: string;
        position: number;
        enabled: boolean;
        upgradeUntil: boolean;
        members?: Array<{ name: string }>;
      }>;
    };

export type DraftEntitySection = {
  id: string;
  title: string;
  rows: DraftEntitySectionRow[];
};

export type DraftEntityChange = {
  key: string;
  entity: string;
  name: string;
  operation: OperationType;
  summary: string;
  changedFields: string[];
  updatedAt: string;
  ops: DraftOpDetails[];
  sections: DraftEntitySection[];
  requires?: Array<{ key: string; entity: string; name: string }>;
  groupId?: string;
  generated?: boolean;
};

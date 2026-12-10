import type { QualityDefinitionEntry } from '#shared/pcd/display.ts';
import type { DraftEntitySection, DraftEntitySectionRow, FieldAggregate } from './draftChangeTypes.ts';

export function buildSections(entity: string, aggregates: Map<string, FieldAggregate>): DraftEntitySection[] {
  if (aggregates.size === 0) return [];

  if (entity === 'quality_profile') {
    const generalFields = ['name', 'description', 'tags', 'language'];
    const scoringFields = [
      'minimum_custom_format_score',
      'upgrade_until_score',
      'upgrade_score_increment',
      'custom_format_scores',
    ];
    const qualitiesFields = ['ordered_items'];

    const sections: DraftEntitySection[] = [];

    const buildSectionRows = (fields: string[]): DraftEntitySectionRow[] => {
      const rows: DraftEntitySectionRow[] = [];
      for (const field of fields) {
        const aggregate = aggregates.get(field);
        if (!aggregate) continue;
        if (field === 'custom_format_scores') {
          rows.push({
            kind: 'custom_format_scores',
            field,
            label: aggregate.label,
            rows: (aggregate.items ?? []) as Array<{
              custom_format_name: string;
              arr_type: string;
              before: number | null;
              after: number | null;
            }>,
          });
          continue;
        }
        if (field === 'ordered_items') {
          rows.push({
            kind: 'ordered_items',
            field,
            label: aggregate.label,
            beforeItems: (aggregate.beforeItems ?? []) as Array<{
              type: string;
              name: string;
              position: number;
              enabled: boolean;
              upgradeUntil: boolean;
              members?: Array<{ name: string }>;
            }>,
            afterItems: (aggregate.afterItems ?? []) as Array<{
              type: string;
              name: string;
              position: number;
              enabled: boolean;
              upgradeUntil: boolean;
              members?: Array<{ name: string }>;
            }>,
          });
          continue;
        }
        rows.push({
          kind: 'field',
          field,
          label: aggregate.label,
          before: aggregate.before,
          after: aggregate.after,
          add: aggregate.add,
          remove: aggregate.remove,
        });
      }
      return rows;
    };

    const generalRows = buildSectionRows(generalFields);
    if (generalRows.length > 0) sections.push({ id: 'general', title: 'General', rows: generalRows });

    const scoringRows = buildSectionRows(scoringFields);
    if (scoringRows.length > 0) sections.push({ id: 'scoring', title: 'Scoring', rows: scoringRows });

    const qualitiesRows = buildSectionRows(qualitiesFields);
    if (qualitiesRows.length > 0) sections.push({ id: 'qualities', title: 'Qualities', rows: qualitiesRows });

    return sections;
  }

  if (entity === 'custom_format') {
    const generalFields = ['name', 'description', 'include_in_rename', 'tags'];
    const sections: DraftEntitySection[] = [];
    const buildSectionRows = (fields: string[]): DraftEntitySectionRow[] => {
      const rows: DraftEntitySectionRow[] = [];
      for (const field of fields) {
        const aggregate = aggregates.get(field);
        if (!aggregate) continue;
        rows.push({
          kind: 'field',
          field,
          label: aggregate.label,
          before: aggregate.before,
          after: aggregate.after,
          add: aggregate.add,
          remove: aggregate.remove,
        });
      }
      return rows;
    };

    const generalRows = buildSectionRows(generalFields);
    if (generalRows.length > 0) sections.push({ id: 'general', title: 'General', rows: generalRows });

    const conditionsAggregate = aggregates.get('conditions');
    if (conditionsAggregate?.conditions && conditionsAggregate.conditions.length > 0) {
      sections.push({
        id: 'conditions',
        title: 'Conditions',
        rows: [
          {
            kind: 'conditions',
            field: 'conditions',
            label: 'Conditions',
            rows: conditionsAggregate.conditions,
          },
        ],
      });
    }

    const testsAggregate = aggregates.get('tests');
    if (testsAggregate?.tests && testsAggregate.tests.length > 0) {
      sections.push({
        id: 'tests',
        title: 'Tests',
        rows: [
          {
            kind: 'tests',
            field: 'tests',
            label: 'Tests',
            rows: testsAggregate.tests,
          },
        ],
      });
    }

    return sections;
  }

  if (entity === 'regular_expression') {
    const sections: DraftEntitySection[] = [];
    const generalFields = ['name', 'pattern', 'description', 'regex101_id', 'tags'];

    const generalRows: DraftEntitySectionRow[] = [];
    for (const field of generalFields) {
      const aggregate = aggregates.get(field);
      if (!aggregate) continue;
      generalRows.push({
        kind: 'field',
        field,
        label: aggregate.label,
        before: aggregate.before,
        after: aggregate.after,
        add: aggregate.add,
        remove: aggregate.remove,
      });
    }
    if (generalRows.length > 0) {
      sections.push({ id: 'general', title: 'General', rows: generalRows });
    }

    return sections;
  }

  if (entity === 'radarr_quality_definitions' || entity === 'sonarr_quality_definitions') {
    const sections: DraftEntitySection[] = [];
    const generalFields = ['name'];

    const generalRows: DraftEntitySectionRow[] = [];
    for (const field of generalFields) {
      const aggregate = aggregates.get(field);
      if (!aggregate) continue;
      generalRows.push({
        kind: 'field',
        field,
        label: aggregate.label,
        before: aggregate.before,
        after: aggregate.after,
        add: aggregate.add,
        remove: aggregate.remove,
      });
    }
    if (generalRows.length > 0) {
      sections.push({ id: 'general', title: 'General', rows: generalRows });
    }

    const entriesAggregate = aggregates.get('entries');
    if (entriesAggregate) {
      sections.push({
        id: 'entries',
        title: 'Entries',
        rows: [
          {
            kind: 'quality_definition_entries',
            field: 'entries',
            label: entriesAggregate.label,
            beforeEntries: entriesAggregate.before as QualityDefinitionEntry[] | undefined,
            afterEntries: entriesAggregate.after as QualityDefinitionEntry[] | undefined,
          },
        ],
      });
    }

    return sections;
  }

  const fallbackRows: DraftEntitySectionRow[] = [];
  for (const aggregate of aggregates.values()) {
    fallbackRows.push({
      kind: 'field',
      field: aggregate.field,
      label: aggregate.label,
      before: aggregate.before,
      after: aggregate.after,
      add: aggregate.add,
      remove: aggregate.remove,
    });
  }

  return [{ id: 'changes', title: 'Changes', rows: fallbackRows }];
}

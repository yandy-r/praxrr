import type { Column } from '#ui/table/types.ts';
import type { TestWithResult } from './+page.server.ts';

export type Test = TestWithResult;
export type Condition = Test['conditions'][number];

export const columns: Column<Test>[] = [
  {
    key: 'title',
    header: 'Release Title',
    sortable: true,
  },
  {
    key: 'should_match',
    header: 'Expected',
    width: 'w-40',
    align: 'center',
    sortable: true,
  },
  {
    key: 'type',
    header: 'Type',
    width: 'w-24',
    align: 'center',
    sortable: true,
  },
  {
    key: 'result',
    header: 'Result',
    width: 'w-24',
    align: 'center',
    sortable: true,
  },
];

export function getRowId(test: Test) {
  return `${test.title}:${test.type}`;
}

export function groupConditionsByType(conditions: Condition[]) {
  return conditions.reduce<Record<string, Condition[]>>((acc, condition) => {
    if (!acc[condition.conditionType]) acc[condition.conditionType] = [];
    acc[condition.conditionType].push(condition);
    return acc;
  }, {});
}

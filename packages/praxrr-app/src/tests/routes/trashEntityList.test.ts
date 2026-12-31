import { assertEquals } from '@std/assert';
import type { Column } from '#ui/table/types.ts';
import {
  buildTrashEntityColumns,
  buildTrashListNextUrl,
  filterTrashEntitiesByQuery,
  getAllowedSortKeys,
  getTrashEntityRowHref,
  getTrashListEmptyMessage,
  getTrashSourceFilterStorageKey,
  parseTrashListUrlState,
  TRASH_CUSTOM_FORMATS_SECTION,
  TRASH_NAMING_SECTION,
  TRASH_QUALITY_PROFILES_SECTION,
  TRASH_QUALITY_SIZES_SECTION,
  type TrashEntityRow,
} from '../../routes/databases/trash/[id]/components/trashEntityList.ts';

interface TestRow extends TrashEntityRow {
  quality_count?: number;
}

const rows: TestRow[] = [
  {
    name: 'HDR10+',
    sourceType: 'trash',
    sourceDatabaseId: 1,
    sourceDatabaseName: 'TRaSH Radarr',
    trashId: 'cf-1',
    quality_count: 10,
  },
  {
    name: 'Dolby Vision',
    sourceType: 'trash',
    sourceDatabaseId: 2,
    sourceDatabaseName: 'TRaSH Sonarr',
    trashId: 'cf-2',
    quality_count: 8,
  },
  {
    name: 'Fallback Source Item',
    trashId: 'cf-3',
  },
];

Deno.test('trash entity list: storage keys remain byte-identical across all four sections', () => {
  assertEquals(
    [
      TRASH_CUSTOM_FORMATS_SECTION,
      TRASH_NAMING_SECTION,
      TRASH_QUALITY_PROFILES_SECTION,
      TRASH_QUALITY_SIZES_SECTION,
    ].map((section) => getTrashSourceFilterStorageKey(section.storagePrefix, 42)),
    [
      'trashCustomFormatsSourceFilter:42',
      'trashNamingSourceFilter:42',
      'trashQualityProfilesSourceFilter:42',
      'trashQualitySizesSourceFilter:42',
    ]
  );
});

Deno.test('trash entity list: buildTrashEntityColumns prepends Source only when showAllSourcesTab is true', () => {
  const extraColumns: Column<TestRow>[] = [
    { key: 'quality_count', header: 'Quality Count', align: 'center', sortable: true },
  ];

  assertEquals(buildTrashEntityColumns(extraColumns, false), [
    { key: 'name', header: 'Name', sortable: true },
    ...extraColumns,
  ]);
  assertEquals(buildTrashEntityColumns(extraColumns, true), [
    { key: 'sourceDatabaseName', header: 'Source', sortable: true },
    { key: 'name', header: 'Name', sortable: true },
    ...extraColumns,
  ]);
  assertEquals(buildTrashEntityColumns([], true), [
    { key: 'sourceDatabaseName', header: 'Source', sortable: true },
    { key: 'name', header: 'Name', sortable: true },
  ]);
});

Deno.test('trash entity list: getAllowedSortKeys includes base keys and sortable extra columns only', () => {
  const extraColumns: Column<TestRow>[] = [
    { key: 'description', header: 'Description' },
    { key: 'quality_count', header: 'Quality Count', sortable: true },
  ];

  assertEquals(getAllowedSortKeys([]), ['name', 'sourceDatabaseName']);
  assertEquals(getAllowedSortKeys(extraColumns), ['name', 'sourceDatabaseName', 'quality_count']);
});

Deno.test('trash entity list: parseTrashListUrlState restores query and validates allowed sort keys', () => {
  const allowed = ['name', 'sourceDatabaseName', 'quality_count'];

  assertEquals(parseTrashListUrlState(new URLSearchParams(), allowed), {
    query: '',
    sort: null,
  });

  assertEquals(parseTrashListUrlState(new URLSearchParams('q=%20HDR%20&sort=name&dir=desc'), allowed), {
    query: 'HDR',
    sort: { key: 'name', direction: 'desc' },
  });

  assertEquals(parseTrashListUrlState(new URLSearchParams('sort=quality_count&dir=invalid'), allowed), {
    query: '',
    sort: { key: 'quality_count', direction: 'asc' },
  });

  assertEquals(parseTrashListUrlState(new URLSearchParams('sort=unknown&dir=desc'), allowed), {
    query: '',
    sort: null,
  });
});

Deno.test(
  'trash entity list: buildTrashListNextUrl updates q/sort/dir while preserving unrelated params and hash',
  () => {
    assertEquals(
      buildTrashListNextUrl('http://localhost/databases/trash/1/custom-formats?tab=1#top', '  hdr ', {
        key: 'name',
        direction: 'desc',
      }),
      '/databases/trash/1/custom-formats?tab=1&q=hdr&sort=name&dir=desc#top'
    );

    // Returns null when nothing changes.
    assertEquals(
      buildTrashListNextUrl('http://localhost/databases/trash/1/custom-formats?q=hdr&sort=name&dir=asc', 'hdr', {
        key: 'name',
        direction: 'asc',
      }),
      null
    );

    // Deletes q, sort, and dir when cleared.
    assertEquals(
      buildTrashListNextUrl(
        'http://localhost/databases/trash/1/custom-formats?q=hdr&sort=name&dir=desc&keep=1',
        '',
        null
      ),
      '/databases/trash/1/custom-formats?keep=1'
    );
  }
);

Deno.test('trash entity list: filterTrashEntitiesByQuery filters case-insensitively by name', () => {
  assertEquals(
    filterTrashEntitiesByQuery(rows, '').map((row) => row.name),
    ['HDR10+', 'Dolby Vision', 'Fallback Source Item']
  );

  assertEquals(
    filterTrashEntitiesByQuery(rows, 'hdr').map((row) => row.name),
    ['HDR10+']
  );

  assertEquals(
    filterTrashEntitiesByQuery(rows, 'VISION').map((row) => row.name),
    ['Dolby Vision']
  );

  assertEquals(filterTrashEntitiesByQuery(rows, 'nonexistent'), []);
});

Deno.test('trash entity list: getTrashListEmptyMessage matches exact copy for all filter combinations', () => {
  assertEquals(
    getTrashListEmptyMessage('custom formats', true, true),
    'No custom formats match your search and selected sources'
  );
  assertEquals(
    getTrashListEmptyMessage('naming configs', true, false),
    'No naming configs match your selected sources'
  );
  assertEquals(getTrashListEmptyMessage('quality profiles', false, true), 'No quality profiles match your search');
  assertEquals(getTrashListEmptyMessage('quality sizes', false, false), 'No quality sizes match your search');
});

Deno.test(
  'trash entity list: getTrashEntityRowHref links using row source id or fallback and returns null without trashId',
  () => {
    assertEquals(
      getTrashEntityRowHref('custom-formats', { sourceDatabaseId: 7, trashId: 'abc-123' }, 1),
      '/databases/trash/7/custom-formats/abc-123/'
    );
    assertEquals(
      getTrashEntityRowHref('naming', { trashId: 'radarr-naming' }, 5),
      '/databases/trash/5/naming/radarr-naming/'
    );
    assertEquals(
      getTrashEntityRowHref('quality-profiles', { sourceDatabaseId: 3, trashId: 'qp-1' }, 1),
      '/databases/trash/3/quality-profiles/qp-1/'
    );
    assertEquals(
      getTrashEntityRowHref('quality-sizes', { sourceDatabaseId: 9, trashId: 'movie' }, 1),
      '/databases/trash/9/quality-sizes/movie/'
    );
    assertEquals(getTrashEntityRowHref('custom-formats', { sourceDatabaseId: 7 }, 1), null);
    assertEquals(getTrashEntityRowHref('custom-formats', { sourceDatabaseId: 7, trashId: '' }, 1), null);
  }
);

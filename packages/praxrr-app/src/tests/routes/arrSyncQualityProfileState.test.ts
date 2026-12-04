import { assertEquals } from '@std/assert';
import { filterQualityProfileState } from '../../routes/arr/[id]/sync/qualityProfileState.ts';

Deno.test('quality profile state keeps only exact names from the selected database', () => {
  const databases = [
    { id: 1, qualityProfiles: [{ name: ' Movies ' }, { name: 'Unchecked' }] },
    { id: 2, qualityProfiles: [{ name: 'Shared' }, { name: 'Movies' }] },
  ];
  const state = {
    1: { ' Movies ': true, Shared: true, ' movies ': true, Unchecked: false },
    2: { Shared: true, Deleted: true },
    3: { Movies: true },
  };

  assertEquals(filterQualityProfileState(databases, state), {
    available: {
      1: { ' Movies ': true, Unchecked: false },
      2: { Shared: true },
    },
    hasUnavailableSelections: true,
  });
});

Deno.test('quality profile state reports cleanup when every saved selection is unavailable', () => {
  const databases = [{ id: 1, qualityProfiles: [{ name: 'Replacement' }] }];

  assertEquals(filterQualityProfileState(databases, { 1: { Renamed: true } }), {
    available: {},
    hasUnavailableSelections: true,
  });
  assertEquals(filterQualityProfileState(databases, { 1: { Renamed: false } }), {
    available: {},
    hasUnavailableSelections: false,
  });
});

Deno.test('quality profile state follows changes to the loaded catalog', () => {
  const state = { 1: { Compatible: true, Changed: true } };
  const initial = [{ id: 1, qualityProfiles: [{ name: 'Compatible' }, { name: 'Changed' }] }];
  const refreshed = [{ id: 1, qualityProfiles: [{ name: 'Compatible' }] }];

  assertEquals(filterQualityProfileState(initial, state), {
    available: state,
    hasUnavailableSelections: false,
  });
  assertEquals(filterQualityProfileState(refreshed, state), {
    available: { 1: { Compatible: true } },
    hasUnavailableSelections: true,
  });
});

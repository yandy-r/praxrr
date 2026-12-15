import type { LayoutServerLoad } from './$types';
import { getEditPageOverride, pcdManager } from '#pcd/index.ts';

/** Local-override summary shared by every tab. Invalid params are left to the tab's own load to report. */
export const load: LayoutServerLoad = async ({ params }) => {
  const databaseId = Number(params.databaseId);
  const id = Number(params.id);
  const cache = pcdManager.getCache(databaseId);
  if (!cache?.isBuilt() || !Number.isInteger(id)) return { localOverride: null };

  const entity = await cache.kb.selectFrom('quality_profiles').select('name').where('id', '=', id).executeTakeFirst();
  return {
    localOverride: entity ? getEditPageOverride(databaseId, 'qualityProfile', undefined, entity.name) : null,
  };
};

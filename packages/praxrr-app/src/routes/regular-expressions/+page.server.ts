import type { ServerLoad } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';

export const load: ServerLoad = () => {
  const databases = pcdManager.getAll();

  return {
    databases,
  };
};

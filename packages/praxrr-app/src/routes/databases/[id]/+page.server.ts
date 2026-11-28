import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
  const { database } = await parent();

  if (database.has_personal_access_token || database.personal_access_token) {
    redirect(302, `/databases/${params.id}/changes`);
  } else {
    redirect(302, `/databases/${params.id}/commits`);
  }
};

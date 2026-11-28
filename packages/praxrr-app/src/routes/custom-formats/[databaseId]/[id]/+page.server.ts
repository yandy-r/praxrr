import { redirect } from '@sveltejs/kit';
import type { ServerLoad } from '@sveltejs/kit';

export const load: ServerLoad = async ({ params }) => {
  throw redirect(303, `/custom-formats/${params.databaseId}/${params.id}/general`);
};

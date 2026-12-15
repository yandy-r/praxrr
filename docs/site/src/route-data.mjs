import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { withVersionBase } from './utils/version-base.mjs';

// Starlight renders frontmatter `hero.actions[].link` without Astro's `base`, so on a
// versioned build such as /next/ the splash buttons would open the stable docs. Content links
// are handled separately by src/plugins/version-base-links.mjs.
export const onRequest = defineRouteMiddleware(({ locals }) => {
  for (const action of locals.starlightRoute.entry.data.hero?.actions ?? []) {
    action.link = withVersionBase(action.link, import.meta.env.BASE_URL);
  }
});

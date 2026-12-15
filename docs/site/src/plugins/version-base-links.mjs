import { defineHastPlugin } from 'satteri';
import { withVersionBase } from '../utils/version-base.mjs';

// Astro does not add `base` to root-relative links written in Markdown, so on a versioned
// build such as /next/ a content link to /guides/configuration/ would leave the version and
// land on the stable docs. This Sätteri hast plugin prefixes root-relative `<a href>` values
// in content with the active version's base. With base '/' it does nothing. Frontmatter hero
// links do not pass through it; see src/route-data.mjs.
//
// Pass the base as given to Astro's `base` ('/' or '/next').
export function versionBaseLinks(base) {
  return defineHastPlugin({
    name: 'praxrr-version-base-links',
    element: {
      filter: ['a'],
      visit(node, ctx) {
        const href = node.properties.href;
        if (typeof href !== 'string') return;
        const versioned = withVersionBase(href, base);
        if (versioned !== href) ctx.setProperty(node, 'href', versioned);
      },
    },
  });
}

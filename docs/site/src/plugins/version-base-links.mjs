import { defineHastPlugin } from 'satteri';

// Astro does not add `base` to root-relative links written in Markdown, so on a versioned
// build such as /next/ a content link to /guides/configuration/ would leave the version and
// land on the stable docs. This Sätteri hast plugin prefixes root-relative `<a href>` values
// in content with the active version's base. With base '/' it does nothing.
//
// Pass the base as given to Astro's `base` ('/' or '/next').
export function versionBaseLinks(base) {
  const prefix = base.replace(/\/+$/, '');

  return defineHastPlugin({
    name: 'praxrr-version-base-links',
    element: {
      filter: ['a'],
      visit(node, ctx) {
        const href = node.properties.href;
        if (!prefix || typeof href !== 'string') return;
        const isRootRelative = href.startsWith('/') && !href.startsWith('//');
        const alreadyPrefixed = href === prefix || href.startsWith(`${prefix}/`);
        if (isRootRelative && !alreadyPrefixed) ctx.setProperty(node, 'href', `${prefix}${href}`);
      },
    },
  });
}

// Prefixes a root-relative href with the active version's base ('/' or '/next', with or
// without a trailing slash). External, relative, and already-prefixed hrefs are unchanged.
export function withVersionBase(href, base) {
  const prefix = base.replace(/\/+$/, '');
  const isRootRelative = href.startsWith('/') && !href.startsWith('//');
  const alreadyPrefixed = href === prefix || href.startsWith(`${prefix}/`);
  return prefix && isRootRelative && !alreadyPrefixed ? `${prefix}${href}` : href;
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(siteRoot, '../..');

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, ...valueParts] = arg.replace(/^--/, '').split('=');
    return [key, valueParts.join('=')];
  })
);

const schemaSource = path.resolve(
  siteRoot,
  args.get('schema-source') ?? process.env.PRAXRR_SCHEMA_DOCS_SOURCE ?? '../../packages/praxrr-schema'
);
const dbSource = path.resolve(
  siteRoot,
  args.get('db-source') ?? process.env.PRAXRR_DB_DOCS_SOURCE ?? '../../packages/praxrr-db'
);

// Files the imported docs link to that are not imported themselves (README.md,
// CONTRIBUTING.md, ...) are linked on the public mirror repos, whose layout matches the
// import sources.
const SCHEMA_REPO_URL = 'https://github.com/yandy-r/praxrr-schema/blob/main';
const DB_REPO_URL = 'https://github.com/yandy-r/praxrr-db/blob/main';

const imports = [
  {
    source: path.join(schemaSource, 'docs/structure.md'),
    target: path.join(siteRoot, 'src/content/docs/schema/structure.md'),
    route: '/schema/structure/',
    sourceRoot: schemaSource,
    repoUrl: SCHEMA_REPO_URL,
    title: 'Structure',
    description: 'Imported PCD schema structure reference.',
    fallback:
      'The schema structure reference is imported from `praxrr-schema/docs/structure.md` during the docs build.',
  },
  {
    source: path.join(schemaSource, 'docs/manifest.md'),
    target: path.join(siteRoot, 'src/content/docs/schema/manifest.md'),
    route: '/schema/manifest/',
    sourceRoot: schemaSource,
    repoUrl: SCHEMA_REPO_URL,
    title: 'Manifest',
    description: 'Imported PCD manifest reference.',
    fallback: 'The manifest reference is imported from `praxrr-schema/docs/manifest.md` during the docs build.',
  },
  {
    source: path.join(dbSource, 'README.md'),
    target: path.join(siteRoot, 'src/content/docs/database/readme.md'),
    route: '/database/readme/',
    sourceRoot: dbSource,
    repoUrl: DB_REPO_URL,
    title: 'Mirror README',
    description: 'Imported PCD database mirror README.',
    fallback: 'The database README is imported from `praxrr-db/README.md` during the docs build.',
  },
];

for (const doc of imports) {
  mkdirSync(path.dirname(doc.target), { recursive: true });
  const body = existsSync(doc.source) ? normalizeMarkdown(readFileSync(doc.source, 'utf8'), doc) : `${doc.fallback}\n`;

  writeFileSync(
    doc.target,
    `---\ntitle: ${JSON.stringify(doc.title)}\ndescription: ${JSON.stringify(doc.description)}\n---\n\n${body.trim()}\n`
  );
}

console.log(
  `Imported external docs from ${path.relative(repoRoot, schemaSource)} and ${path.relative(repoRoot, dbSource)}`
);

function normalizeMarkdown(markdown, doc) {
  const relativeSource = path.relative(repoRoot, doc.source);
  const withoutFrontmatter = markdown.replace(/^---\n[\s\S]*?\n---\n+/, '');
  const demoted = withoutFrontmatter.replace(/^# /gm, '## ');

  return `> Source: \`${relativeSource}\`\n\n${rewriteRelativeLinks(demoted, doc)}`;
}

// The site serves every page with a trailing slash (/schema/manifest/), so a source-relative
// link such as `structure.md` would resolve to /schema/manifest/structure.md and 404. Point
// links at another imported doc to its site route, and links at any other file to the mirror
// repo. Fenced code blocks are left untouched.
function rewriteRelativeLinks(markdown, doc) {
  const routesBySource = new Map(imports.map((entry) => [entry.source, entry.route]));
  let fence = null;

  return markdown
    .split('\n')
    .map((line) => {
      const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
      if (marker && (fence === null || (marker[0] === fence[0] && marker.length >= fence.length))) {
        fence = fence === null ? marker : null;
        return line;
      }
      if (fence !== null) return line;
      return line.replace(/\]\(([^)\s]+)\)/g, (_match, target) => `](${rewriteTarget(target, doc, routesBySource)})`);
    })
    .join('\n');
}

function rewriteTarget(target, doc, routesBySource) {
  // Leave URLs with a scheme, in-page anchors, and root-relative site links alone.
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('/')) {
    return target;
  }

  const hashIndex = target.indexOf('#');
  const linkPath = hashIndex === -1 ? target : target.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : target.slice(hashIndex);
  const resolved = path.resolve(path.dirname(doc.source), decodeURI(linkPath));

  const route = routesBySource.get(resolved);
  if (route) return `${route}${hash}`;

  const fromRoot = path.relative(doc.sourceRoot, resolved);
  if (fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) {
    throw new Error(
      `${doc.source}: link "${target}" points outside ${doc.sourceRoot}; cannot map it to the mirror repo`
    );
  }
  return `${doc.repoUrl}/${fromRoot.split(path.sep).map(encodeURIComponent).join('/')}${hash}`;
}

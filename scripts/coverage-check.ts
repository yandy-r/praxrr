/**
 * Coverage report + per-directory floors (YAN-564).
 *
 * Reads the raw V8 coverage written by `deno task test:coverage`, renders an LCOV report under
 * dist/coverage/lcov.info, aggregates line coverage per configured path prefix and fails when any
 * prefix drops below its floor in scripts/coverage-floors.json.
 *
 * Usage:
 *   deno task test:coverage            # collect dist/coverage/raw
 *   deno task coverage:check           # report + enforce floors (exit 1 on a drop)
 *   deno task coverage:check --update  # ratchet floors up to the current coverage (never down)
 *
 * When GITHUB_STEP_SUMMARY is set, the report table is appended to the job summary.
 */

const repoRoot = Deno.cwd();
const rawDir = `${repoRoot}/dist/coverage/raw`;
const lcovPath = `${repoRoot}/dist/coverage/lcov.info`;
const floorsPath = `${repoRoot}/scripts/coverage-floors.json`;
const update = Deno.args.includes('--update');
const RATCHET_HEADROOM = 1;

interface FloorsFile {
  description?: string;
  floors: Record<string, number>;
}

interface FileCoverage {
  path: string;
  linesFound: number;
  linesHit: number;
}

async function renderLcov(): Promise<string> {
  try {
    await Deno.stat(rawDir);
  } catch {
    console.error(`No raw coverage at ${rawDir}. Run \`deno task test:coverage\` first.`);
    Deno.exit(1);
  }

  const { code, stderr } = await new Deno.Command('deno', {
    args: [
      'coverage',
      rawDir,
      '--lcov',
      `--output=${lcovPath}`,
      '--include=/packages/praxrr-app/src/lib/',
      '--exclude=/node_modules/|/tests/|\\.test\\.ts$',
    ],
    stdout: 'inherit',
    stderr: 'piped',
  }).output();
  if (code !== 0) {
    console.error(new TextDecoder().decode(stderr));
    Deno.exit(code);
  }
  return await Deno.readTextFile(lcovPath);
}

export function parseLcov(lcov: string, root: string): FileCoverage[] {
  const files: FileCoverage[] = [];
  let current: FileCoverage | null = null;
  for (const line of lcov.split('\n')) {
    if (line.startsWith('SF:')) {
      const source = line.slice(3).replace(/^file:\/\//, '');
      current = {
        path: source.startsWith(`${root}/`) ? source.slice(root.length + 1) : source,
        linesFound: 0,
        linesHit: 0,
      };
    } else if (current && line.startsWith('LF:')) {
      current.linesFound = Number(line.slice(3));
    } else if (current && line.startsWith('LH:')) {
      current.linesHit = Number(line.slice(3));
    } else if (current && line === 'end_of_record') {
      files.push(current);
      current = null;
    }
  }
  return files;
}

export function coverageFor(prefix: string, files: FileCoverage[]): { pct: number; files: number } {
  const matching = files.filter(
    (f) => f.path === prefix || f.path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
  );
  const found = matching.reduce((sum, f) => sum + f.linesFound, 0);
  const hit = matching.reduce((sum, f) => sum + f.linesHit, 0);
  return { pct: found === 0 ? 0 : (hit / found) * 100, files: matching.length };
}

if (import.meta.main) {
  const files = parseLcov(await renderLcov(), repoRoot);
  const config = JSON.parse(await Deno.readTextFile(floorsPath)) as FloorsFile;

  const rows: string[] = ['| Path | Files | Line % | Floor | Status |', '| --- | ---: | ---: | ---: | --- |'];
  const failures: string[] = [];
  const nextFloors: Record<string, number> = {};

  for (const [prefix, floor] of Object.entries(config.floors)) {
    const { pct, files: count } = coverageFor(prefix, files);
    const ok = count > 0 && pct + 1e-9 >= floor;
    if (!ok) {
      failures.push(
        count === 0 ? `${prefix}: no covered files found` : `${prefix}: ${pct.toFixed(2)}% is below the ${floor}% floor`
      );
    }
    // Ratchet: floors only move up. Leave one point of headroom below the current coverage so
    // timing-dependent branches cannot flake CI.
    nextFloors[prefix] = Math.max(floor, Math.floor(pct) - RATCHET_HEADROOM);
    rows.push(`| \`${prefix}\` | ${count} | ${pct.toFixed(2)} | ${floor} | ${ok ? 'ok' : '**below floor**'} |`);
  }

  const total = files.reduce((acc, f) => ({ found: acc.found + f.linesFound, hit: acc.hit + f.linesHit }), {
    found: 0,
    hit: 0,
  });
  const totalPct = total.found === 0 ? 0 : (total.hit / total.found) * 100;

  const report = [
    '## Coverage',
    '',
    `Line coverage of \`packages/praxrr-app/src/lib\` files loaded by tests: **${totalPct.toFixed(2)}%** (${files.length} files). LCOV: \`dist/coverage/lcov.info\`.`,
    '',
    ...rows,
    '',
  ].join('\n');
  console.log(report);

  const summaryPath = Deno.env.get('GITHUB_STEP_SUMMARY');
  if (summaryPath) {
    await Deno.writeTextFile(summaryPath, `${report}\n`, { append: true });
  }

  if (update) {
    await Deno.writeTextFile(floorsPath, `${JSON.stringify({ ...config, floors: nextFloors }, null, 2)}\n`);
    console.log(`Ratcheted floors written to ${floorsPath}`);
  }

  if (failures.length > 0) {
    console.error('\nCoverage floors not met:');
    for (const failure of failures) console.error(`  - ${failure}`);
    Deno.exit(1);
  }
}

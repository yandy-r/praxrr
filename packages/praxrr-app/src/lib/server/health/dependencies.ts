import type { components } from '#api/v1.d.ts';
import { getLastSuccessfulContact } from '#arr/instanceContacts.ts';
import { isParserHealthy } from '#arr/parser/index.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { isPluginsEnabled, pluginHost } from '#server/plugins/index.ts';

const PARSER_HEALTH_TIMEOUT_MS = 2_000;

/**
 * The parser is optional. It counts as configured when `PARSER_HOST` is set: by the operator, by the
 * dev/preview launchers, or by `utils/parser/spawn.ts` after it auto-spawns the bundled binary. An
 * unreachable parser that was never configured is reported as healthy-but-not-configured so it does
 * not degrade overall health; a configured parser that is down is degraded.
 */
function isParserConfigured(): boolean {
  return Boolean(Deno.env.get('PARSER_HOST'));
}

export async function checkParser(): Promise<components['schemas']['ParserHealth']> {
  if (await isParserHealthy(PARSER_HEALTH_TIMEOUT_MS)) return { status: 'healthy' };
  return isParserConfigured()
    ? { status: 'degraded', message: 'Release parser unavailable' }
    : { status: 'healthy', message: 'Release parser not configured' };
}

export function checkArrInstances(): components['schemas']['ArrInstancesHealth'] {
  try {
    const instances = arrInstancesQueries.getAll().map((instance) => ({
      instanceId: instance.id,
      enabled: instance.enabled === 1,
      lastSuccessfulContactAt: getLastSuccessfulContact(instance),
    }));
    const missingContact = instances.some((instance) => instance.enabled && instance.lastSuccessfulContactAt === null);
    return { status: missingContact ? 'degraded' : 'healthy', instances };
  } catch {
    return {
      status: 'degraded',
      instances: [],
      message: 'Could not read Arr contact history',
    };
  }
}

export function checkPlugins(): components['schemas']['PluginsHealth'] {
  const enabled = isPluginsEnabled();
  if (!enabled) return { status: 'healthy', enabled };

  const message = pluginHost.getReloadIssue();
  return message ? { status: 'degraded', enabled, message } : { status: 'healthy', enabled };
}

import { clamp0100 } from './policy.ts';
import type {
  CheckStatus,
  DnsAddressClassCounts,
  DnsTransportEvidence,
  InstanceFact,
  SecurityCheck,
  SecurityCheckId,
  ShieldBand,
  ShieldFix,
  SubScore,
  TransportRow,
  TransportTier,
} from './types.ts';
import { rec, result } from './checkResult.ts';

const ARR_TRANSPORT_WEIGHT = 30;

// --- transport score tiers --------------------------------------------------------------------

const PRIVATE_HTTP_SCORE = 65;
const PUBLIC_HTTP_SCORE = 30;

const ZERO_DNS_COUNTS: DnsAddressClassCounts = Object.freeze({
  loopback: 0,
  private: 0,
  linkLocal: 0,
  public: 0,
  special: 0,
});

/** Inert evidence carried by rows whose URL classification deliberately performs no DNS work. */
const NOT_APPLICABLE_DNS: DnsTransportEvidence = Object.freeze({
  outcome: 'not-applicable',
  source: 'none',
  ipv4: ZERO_DNS_COUNTS,
  ipv6: ZERO_DNS_COUNTS,
  retainedCount: 0,
  observedAt: null,
  incomplete: false,
  truncated: false,
  addressClassesChanged: false,
});

function mean(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

// --- host classification (pure; no network, no server imports) --------------------------------

type HostClass = 'loopback' | 'private' | 'docker-alias' | 'unknown' | 'public';

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function isIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  return match.slice(1, 5).every((octet) => Number(octet) <= 255);
}

/** RFC1918 / loopback / link-local classification for an IPv4 LITERAL (caller handles `0.0.0.0`). */
function classifyIpv4(host: string): HostClass {
  const [a, b] = host.split('.').map(Number);
  if (a === 127) return 'loopback';
  if (a === 10) return 'private';
  if (a === 192 && b === 168) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 169 && b === 254) return 'private'; // link-local
  return 'public';
}

/**
 * Classify a URL host into a trust tier from Praxrr's own knowledge — NO DNS, NO probing. Unknown
 * multi-label FQDNs and non-local IPv6 are graded conservatively as `unknown` (not `public`) so
 * split-horizon DNS never triggers a false "wide open" alarm. Only a routable IPv4 literal is `public`.
 */
export function classifyHost(rawHost: string): HostClass {
  const host = stripBrackets(rawHost.trim().toLowerCase());
  if (host.length === 0) return 'unknown';
  if (host === 'localhost' || host === '0.0.0.0') return 'loopback';
  // Only `::1` is IPv6 loopback; `::` is the unspecified/wildcard address (analog of 0.0.0.0), not loopback.
  if (host === '::1') return 'loopback';
  if (isIpv4(host)) return classifyIpv4(host);
  if (host.includes(':')) {
    // IPv6 literal: unique-local (fc00::/7) and link-local (fe80::/10) are private; the rest unknown.
    if (/^f[cd]/.test(host)) return 'private';
    if (host.startsWith('fe80')) return 'private';
    return 'unknown';
  }
  if (/\.(local|lan|home|internal)$/.test(host)) return 'private';
  if (!host.includes('.')) return 'docker-alias'; // single-label host (e.g. a docker service name)
  return 'unknown';
}

/**
 * Loopback BIND detection for the auth check. The wildcard binds `0.0.0.0` and `::` bind ALL
 * interfaces and are therefore NOT loopback — only `localhost`, `::1`, and `127.0.0.0/8` are.
 * Exported so the engine's proxy-trust advisory builder shares the same "spoofable context" rule.
 */
export function isLoopbackBindHost(rawHost: string): boolean {
  const host = stripBrackets(rawHost.trim().toLowerCase());
  if (host === 'localhost' || host === '::1') return true;
  return isIpv4(host) && Number(host.split('.')[0]) === 127;
}

// --- transport rows (shared by the arr_transport check and the engine table) ------------------

interface TransportGrade {
  readonly scheme: 'http' | 'https';
  readonly host: string;
  readonly tier: TransportTier;
  readonly score: SubScore;
  readonly status: CheckStatus;
  readonly dns: DnsTransportEvidence;
}

function totalDnsClass(evidence: DnsTransportEvidence, key: keyof DnsAddressClassCounts): number {
  return evidence.ipv4[key] + evidence.ipv6[key];
}

/**
 * Grade an unknown multi-label HTTP hostname from already-materialized DNS facts. Public evidence is
 * monotonic: it remains actionable even when another family failed or the retained set truncated.
 */
function gradeDnsEvidence(host: string, evidence: DnsTransportEvidence): TransportGrade {
  const publicCount = totalDnsClass(evidence, 'public');
  const localCount =
    totalDnsClass(evidence, 'loopback') + totalDnsClass(evidence, 'private') + totalDnsClass(evidence, 'linkLocal');
  const specialCount = totalDnsClass(evidence, 'special');
  const complete = evidence.outcome === 'resolved' && !evidence.incomplete && !evidence.truncated;

  if (evidence.addressClassesChanged) {
    return {
      scheme: 'http',
      host,
      tier: 'mixed',
      score: PUBLIC_HTTP_SCORE,
      status: 'action',
      dns: evidence,
    };
  }

  if (publicCount > 0) {
    const mixed = localCount > 0 || specialCount > 0 || !complete;
    return {
      scheme: 'http',
      host,
      tier: mixed ? 'mixed' : 'public',
      score: PUBLIC_HTTP_SCORE,
      status: 'action',
      dns: evidence,
    };
  }

  if (complete && localCount > 0 && specialCount === 0) {
    return {
      scheme: 'http',
      host,
      tier: 'private',
      score: PRIVATE_HTTP_SCORE,
      status: 'attention',
      dns: evidence,
    };
  }

  return {
    scheme: 'http',
    host,
    tier: 'unknown',
    score: PRIVATE_HTTP_SCORE,
    status: 'attention',
    dns: evidence,
  };
}

function gradeUrl(rawUrl: string, dns: DnsTransportEvidence | undefined): TransportGrade {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    const scheme = rawUrl.trim().toLowerCase().startsWith('https') ? 'https' : 'http';
    return {
      scheme,
      host: '(unparseable URL)',
      tier: 'unknown',
      score: null,
      status: 'na',
      dns: NOT_APPLICABLE_DNS,
    };
  }

  const host = url.hostname;
  if (url.protocol === 'https:') {
    return {
      scheme: 'https',
      host,
      tier: 'encrypted',
      score: 100,
      status: 'pass',
      dns: NOT_APPLICABLE_DNS,
    };
  }

  switch (classifyHost(host)) {
    case 'loopback':
      return {
        scheme: 'http',
        host,
        tier: 'loopback',
        score: 100,
        status: 'pass',
        dns: NOT_APPLICABLE_DNS,
      };
    case 'docker-alias':
      return {
        scheme: 'http',
        host,
        tier: 'docker-alias',
        score: 100,
        status: 'pass',
        dns: NOT_APPLICABLE_DNS,
      };
    case 'private':
      return {
        scheme: 'http',
        host,
        tier: 'private',
        score: PRIVATE_HTTP_SCORE,
        status: 'attention',
        dns: NOT_APPLICABLE_DNS,
      };
    case 'unknown':
      return gradeDnsEvidence(host, dns ?? NOT_APPLICABLE_DNS);
    case 'public':
      return {
        scheme: 'http',
        host,
        tier: 'public',
        score: PUBLIC_HTTP_SCORE,
        status: 'action',
        dns: NOT_APPLICABLE_DNS,
      };
  }
}

function transportRowFor(instance: InstanceFact): TransportRow {
  const grade = gradeUrl(instance.url, instance.dns);
  const fix: ShieldFix =
    grade.score !== null && grade.score < 100
      ? {
          kind: 'instance-link',
          instanceId: instance.id,
          href: `/arr/${instance.id}`,
          label: 'Edit connection',
        }
      : { kind: 'none' };
  return {
    instanceId: instance.id,
    instanceName: instance.name,
    arrType: instance.arrType,
    scheme: grade.scheme,
    host: grade.host,
    tier: grade.tier,
    score: grade.score,
    status: grade.status,
    dns: grade.dns,
    fix,
  };
}

/** Grade every enabled Arr connection's transport from its stored URL (never `external_url`). */
export function buildTransportRows(instances: readonly InstanceFact[]): TransportRow[] {
  return instances.map(transportRowFor);
}

// --- arr_transport ----------------------------------------------------------------------------

const ID_TRANSPORT: SecurityCheckId = 'arr_transport';
const LABEL_TRANSPORT = 'Arr connection transport';

function dnsRecommendationDetail(row: TransportRow): readonly string[] {
  const observedByDns = row.dns.outcome !== 'not-applicable';
  if (!observedByDns) {
    return [
      `Praxrr talks to ${row.instanceName} at http://${row.host}; its API key crosses the network in cleartext on every request${
        row.tier === 'public' ? ' over what looks like a public address' : ''
      }.`,
      'Point Praxrr at an https URL, or front the instance with TLS.',
    ];
  }

  if (row.dns.addressClassesChanged) {
    return [
      `Address scope changed in DNS evidence observed from Praxrr's resolver for ${row.instanceName}.`,
      'DNS alone does not prove WAN reachability or identify the cause of the change.',
      'Review its A and AAAA records, and point Praxrr at an https URL or front the instance with TLS.',
    ];
  }

  if (row.tier === 'mixed') {
    return [
      `Mixed address scopes were observed from Praxrr's resolver for ${row.instanceName}; at least one public address was present.`,
      'DNS alone does not prove WAN reachability, and the available evidence may be incomplete.',
      'Review its A and AAAA records, and point Praxrr at an https URL or front the instance with TLS.',
    ];
  }

  if (row.tier === 'public') {
    return [
      `A public address was observed from Praxrr's resolver for ${row.instanceName}.`,
      'DNS alone does not prove WAN reachability.',
      'Point Praxrr at an https URL, or front the instance with TLS.',
    ];
  }

  if (row.tier === 'private') {
    return [
      `Only loopback, private, or link-local addresses were observed from Praxrr's resolver for ${row.instanceName}.`,
      'DNS is mutable, and the API key still crosses this connection in plaintext.',
      'Point Praxrr at an https URL, or front the instance with TLS.',
    ];
  }

  const unavailable = ['timeout', 'failed', 'empty', 'budget-exceeded'].includes(row.dns.outcome);
  return [
    unavailable
      ? `DNS evidence was unavailable from Praxrr's resolver for ${row.instanceName}; this does not mean the Arr service is down.`
      : `DNS evidence observed from Praxrr's resolver for ${row.instanceName} was incomplete or not safely classifiable.`,
    'No local-only conclusion can be made from this evidence.',
    'Point Praxrr at an https URL or front the instance with TLS, and review its A and AAAA records.',
  ];
}

export const arrTransport: SecurityCheck = {
  id: ID_TRANSPORT,
  label: LABEL_TRANSPORT,
  weight: ARR_TRANSPORT_WEIGHT,
  score(inputs) {
    const W = ARR_TRANSPORT_WEIGHT;
    const rows = buildTransportRows(inputs.instances);
    const scored = rows.map((r) => r.score).filter((s): s is number => s !== null);

    if (rows.length === 0) {
      return result(
        ID_TRANSPORT,
        LABEL_TRANSPORT,
        null,
        W,
        'na',
        false,
        null,
        ['No enabled Arr instances to evaluate.'],
        []
      );
    }
    if (scored.length === 0) {
      return result(
        ID_TRANSPORT,
        LABEL_TRANSPORT,
        null,
        W,
        'na',
        false,
        null,
        ['No Arr instance URL could be parsed.'],
        []
      );
    }

    const score = clamp0100(mean(scored));
    const plaintext = rows.filter((r) => r.score !== null && r.score < 100);
    const actionableRows = rows.filter((r) => r.tier === 'public' || r.tier === 'mixed');

    let status: CheckStatus = 'pass';
    let critical = false;
    let cap: ShieldBand | null = null;
    if (actionableRows.length > 0) {
      status = 'action';
      critical = true;
      cap = 'guarded';
    } else if (plaintext.length > 0) {
      status = 'attention';
    }

    const detail = [`${scored.length} enabled instance(s); ${plaintext.length} reached over plaintext http.`];
    const recommendations = plaintext.map((row) =>
      rec(
        `${row.instanceName} is reached over plaintext http`,
        dnsRecommendationDetail(row),
        row.tier === 'public' || row.tier === 'mixed' ? 'danger' : 'warning',
        row.fix
      )
    );

    return result(ID_TRANSPORT, LABEL_TRANSPORT, score, W, status, critical, cap, detail, recommendations);
  },
};

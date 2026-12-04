import type { PostureInputs, SecurityCheck, SecurityCheckId, ShieldRecommendation } from './types.ts';
import { rec, result } from './checkResult.ts';
import { isLoopbackBindHost } from './arrTransportCheck.ts';

const CONTROL_PLANE_AUTH_WEIGHT = 40;

// --- control_plane_auth -----------------------------------------------------------------------

const ID_AUTH: SecurityCheckId = 'control_plane_auth';
const LABEL_AUTH = 'Control-plane authentication';

function oidcInvalidEntriesRecommendation(inputs: PostureInputs): ShieldRecommendation | null {
  const invalidEntry = inputs.oidcAllowlistInvalidEntries[0];
  if (invalidEntry === undefined) return null;
  // "The remaining entries still apply" is only true while at least one usable entry remains; when
  // no usable entry is left, the blocked recommendation carries the sign-in impact instead.
  const detail = [
    `Some OIDC_ALLOWED_EMAILS entries (for example ${invalidEntry}) are not valid email addresses or @domain values, so they match nobody. Fix or remove them${
      inputs.oidcAllowlistUsableEntryCount > 0 ? '; the remaining entries still apply.' : '.'
    }`,
  ];
  return rec('OIDC allowlist entries were ignored', detail, 'warning', {
    kind: 'env-var',
    name: 'OIDC_ALLOWED_EMAILS',
    docHref: 'https://docs.praxrr.dev/guides/configuration/#restricting-which-oidc-identities-may-sign-in',
    label: 'Fix the ignored allowlist entries',
  });
}

const OIDC_ENDPOINT_LABEL = {
  discovery: 'discovery URL (OIDC_DISCOVERY_URL)',
  authorization: 'authorization endpoint',
  token: 'token endpoint',
  jwks: 'JWKS endpoint',
} as const;

function oidcInsecureEndpointsRecommendation(inputs: PostureInputs): ShieldRecommendation | null {
  if (inputs.oidcInsecureEndpoints.length === 0) return null;
  const names = inputs.oidcInsecureEndpoints.map((kind) => OIDC_ENDPOINT_LABEL[kind]).join(', ');
  return rec(
    'OIDC sign-in is blocked by an insecure endpoint',
    [
      `The OIDC ${names} does not use https, so Praxrr refuses to sign anyone in. Use an https URL; plain http is accepted only for loopback hosts (localhost, 127.0.0.0/8, ::1). Check OIDC_DISCOVERY_URL and the endpoints your provider advertises.`,
    ],
    'warning',
    {
      kind: 'env-var',
      name: 'OIDC_DISCOVERY_URL',
      docHref: 'https://docs.praxrr.dev/guides/configuration/#oidc-endpoint-transport',
      label: 'Use an https OIDC provider URL',
    }
  );
}

export const controlPlaneAuth: SecurityCheck = {
  id: ID_AUTH,
  label: LABEL_AUTH,
  weight: CONTROL_PLANE_AUTH_WEIGHT,
  score(inputs) {
    const W = CONTROL_PLANE_AUTH_WEIGHT;
    switch (inputs.authMode) {
      case 'on':
        return result(
          ID_AUTH,
          LABEL_AUTH,
          100,
          W,
          'pass',
          false,
          null,
          ['Every page requires a signed-in user; API tokens authenticate only /api/v1/* requests.'],
          []
        );
      case 'oidc': {
        const invalidRecommendation = oidcInvalidEntriesRecommendation(inputs);
        // Ignored entries surface in EVERY OIDC branch; only the "remaining entries still apply"
        // phrase inside the recommendation is conditional on a usable entry remaining.
        const invalidRecommendations: ShieldRecommendation[] = invalidRecommendation ? [invalidRecommendation] : [];

        if (!inputs.oidcConfigured) {
          return result(
            ID_AUTH,
            LABEL_AUTH,
            50,
            W,
            'attention',
            false,
            null,
            [
              inputs.oidcPartiallyConfigured
                ? 'OIDC is selected but only partially configured.'
                : 'OIDC is selected but not configured yet.',
            ],
            [
              rec(
                inputs.oidcPartiallyConfigured
                  ? 'OIDC is only partially configured'
                  : 'OIDC is enabled but not configured',
                [
                  inputs.oidcPartiallyConfigured
                    ? 'Some OIDC settings are set but others are missing, so sign-in is broken. Set OIDC_DISCOVERY_URL, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET.'
                    : 'Set OIDC_DISCOVERY_URL, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET so sign-in works; until then users cannot authenticate.',
                ],
                'warning',
                { kind: 'env-var', name: 'OIDC_DISCOVERY_URL', label: 'Complete the OIDC configuration' }
              ),
              ...invalidRecommendations,
            ]
          );
        }

        // Provider configured: an endpoint that fails the transport policy blocks every sign-in,
        // so it grades like the other "sign-in is blocked" states regardless of the allowlist.
        const insecureRecommendation = oidcInsecureEndpointsRecommendation(inputs);
        if (insecureRecommendation) {
          return result(
            ID_AUTH,
            LABEL_AUTH,
            70,
            W,
            'attention',
            false,
            null,
            ['OIDC uses a provider endpoint that is not served over https, so sign-ins are refused.'],
            [insecureRecommendation, ...invalidRecommendations]
          );
        }

        // Grade the sign-in allowlist.
        if (inputs.oidcAllowlistConfigured) {
          if (inputs.oidcAllowlistUsableEntryCount === 0) {
            return result(
              ID_AUTH,
              LABEL_AUTH,
              70,
              W,
              'attention',
              false,
              null,
              ['OIDC has an identity allowlist, but none of its entries can match, so new sign-ins are blocked.'],
              [
                rec(
                  'OIDC sign-in is blocked without a usable allowlist',
                  [
                    'The allowlist has no usable subject, email, email-domain or group entries. Fix or replace the values in OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS; OIDC_ALLOW_ALL_USERS cannot override a configured allowlist.',
                  ],
                  'warning',
                  {
                    kind: 'env-var',
                    name: 'OIDC_ALLOWED_SUBJECTS',
                    docHref:
                      'https://docs.praxrr.dev/guides/configuration/#restricting-which-oidc-identities-may-sign-in',
                    label:
                      'Set a usable OIDC sign-in allowlist (OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS)',
                  }
                ),
                ...invalidRecommendations,
              ]
            );
          }

          return result(
            ID_AUTH,
            LABEL_AUTH,
            100,
            W,
            'pass',
            false,
            null,
            ['Authentication is delegated to your OIDC provider, and only allowlisted identities can sign in.'],
            invalidRecommendations
          );
        }

        if (inputs.oidcAllowAllUsers) {
          return result(
            ID_AUTH,
            LABEL_AUTH,
            50,
            W,
            'attention',
            false,
            null,
            ['Authentication is delegated to your OIDC provider; every identity it accepts may sign in.'],
            [
              rec(
                'Any OIDC identity can sign in',
                [
                  'OIDC_ALLOW_ALL_USERS is set and no allowlist is, so every account your provider accepts becomes a Praxrr administrator. Restrict sign-in with OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS — and also limit who can reach this client in the provider.',
                ],
                'warning',
                {
                  kind: 'env-var',
                  name: 'OIDC_ALLOWED_SUBJECTS',
                  docHref:
                    'https://docs.praxrr.dev/guides/configuration/#restricting-which-oidc-identities-may-sign-in',
                  label:
                    'Restrict which identities may sign in (OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS)',
                }
              ),
              ...invalidRecommendations,
            ]
          );
        }

        return result(
          ID_AUTH,
          LABEL_AUTH,
          70,
          W,
          'attention',
          false,
          null,
          [
            'OIDC is configured, but no identity allowlist is set, so new sign-ins are refused. Set one of OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS.',
          ],
          [
            rec(
              'OIDC sign-in is blocked until an allowlist is set',
              [
                'No OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS is set, so Praxrr refuses every new OIDC sign-in. Set one of the allowlist variables to restore sign-in.',
              ],
              'warning',
              {
                kind: 'env-var',
                name: 'OIDC_ALLOWED_SUBJECTS',
                docHref: 'https://docs.praxrr.dev/guides/configuration/#restricting-which-oidc-identities-may-sign-in',
                label:
                  'Set an OIDC sign-in allowlist (OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS)',
              }
            ),
            ...invalidRecommendations,
          ]
        );
      }
      case 'local':
        return result(
          ID_AUTH,
          LABEL_AUTH,
          60,
          W,
          'attention',
          false,
          null,
          ['Requests from local addresses bypass authentication.'],
          [
            rec(
              'Local requests are not authenticated',
              [
                `AUTH=local lets any client on a local or loopback address reach Praxrr without signing in; anything that appears local has full control on port ${inputs.port}.`,
              ],
              'warning',
              { kind: 'env-var', name: 'AUTH', label: 'Set AUTH=on to authenticate every client' }
            ),
          ]
        );
      case 'off': {
        if (isLoopbackBindHost(inputs.bindHost)) {
          return result(
            ID_AUTH,
            LABEL_AUTH,
            55,
            W,
            'attention',
            false,
            null,
            [`Authentication is disabled; Praxrr binds only to loopback (${inputs.bindHost}).`],
            [
              rec(
                'Authentication is disabled',
                [
                  'AUTH=off authenticates no requests. Praxrr binds to loopback, so exposure depends on any proxy or port-forwarding you configured — enable AUTH, or ensure a trusted authenticating proxy fronts it.',
                ],
                'warning',
                { kind: 'env-var', name: 'AUTH', label: 'Set AUTH=on or AUTH=oidc' }
              ),
            ]
          );
        }
        return result(
          ID_AUTH,
          LABEL_AUTH,
          35,
          W,
          'action',
          true,
          'exposed',
          [`Authentication is disabled and Praxrr binds to ${inputs.bindHost}:${inputs.port}.`],
          [
            rec(
              'Praxrr accepts unauthenticated requests',
              [
                `AUTH=off authenticates no requests and relies on an unverifiable upstream proxy. If none fronts Praxrr, anyone who reaches ${inputs.bindHost}:${inputs.port} has full control of every connected Arr.`,
              ],
              'danger',
              { kind: 'env-var', name: 'AUTH', label: 'Set AUTH=on or AUTH=oidc' }
            ),
          ]
        );
      }
    }
  },
};

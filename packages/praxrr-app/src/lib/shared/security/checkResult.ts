import { NARRATION_TEMPLATE_VERSION, type NarrationLine, type NarrationTone } from '$shared/narration/index.ts';
import type {
  CheckResult,
  CheckStatus,
  SecurityCheckId,
  ShieldBand,
  ShieldFix,
  ShieldRecommendation,
  SubScore,
} from './types.ts';

// --- helpers ----------------------------------------------------------------------------------

function line(headline: string, detail: readonly string[], tone: NarrationTone): NarrationLine {
  return { headline, detail, tone, templateVersion: NARRATION_TEMPLATE_VERSION };
}

export function rec(
  headline: string,
  detail: readonly string[],
  tone: NarrationTone,
  fix: ShieldFix
): ShieldRecommendation {
  return { line: line(headline, detail, tone), fix };
}

export function result(
  id: SecurityCheckId,
  label: string,
  score: SubScore,
  weight: number,
  status: CheckStatus,
  critical: boolean,
  bandCapWhenAction: ShieldBand | null,
  detail: readonly string[],
  recommendations: readonly ShieldRecommendation[]
): CheckResult {
  // `contribution` and `recoverablePoints` are placeholders; the engine overwrites them post-rollup.
  return {
    id,
    label,
    score,
    weight,
    contribution: 0,
    recoverablePoints: 0,
    status,
    critical,
    bandCapWhenAction,
    detail,
    recommendations,
  };
}

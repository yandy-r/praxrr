/**
 * Pure Config Health degradation notification projection (generic content + sanitized Discord embed).
 */

import { type HealthArrType } from '#shared/health/types.ts';
import { Colors, type DiscordEmbed, type EmbedField } from '../notifications/notifiers/discord/embed.ts';
import {
  ELLIPSIS,
  HEALTH_DEGRADATION_EMBED_FIELD_NAME_LIMIT,
  HEALTH_DEGRADATION_EMBED_FIELD_VALUE_LIMIT,
  HEALTH_DEGRADATION_EMBED_MAX_FIELDS,
  HEALTH_DEGRADATION_EMBED_TEXT_BUDGET,
  HEALTH_DEGRADATION_EMBED_TITLE_LIMIT,
  HEALTH_DEGRADATION_MAX_CONTRIBUTORS,
  type HealthDegradedCriterionContext,
  type HealthDegradedEvent,
  type HealthDegradedNotificationProjection,
  type MeasurableHealthBand,
} from './degradationTypes.ts';

function redactUnsafeDisplayText(value: string): string {
  return value
    .replace(/\b(?:https?|ftp):\/\/[^\s]+/giu, '[link removed]')
    .replace(/\bwww\.[^\s]+/giu, '[link removed]')
    .replace(/\bsk-[a-z0-9_-]{16,}\b/giu, '[secret removed]')
    .replace(/\b[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\b/giu, '[secret removed]')
    .replace(/\b[a-f0-9]{32,}\b/giu, '[secret removed]')
    .replace(/\b(api[_-]?key|token|secret|authorization|password)\s*[=:]\s*\S+/giu, '$1=[secret removed]');
}

function sanitizeDiscordText(value: string): string {
  const normalized = redactUnsafeDisplayText(value).replace(/\r\n?/g, '\n');
  const withoutControls = Array.from(normalized, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    const isC0OrC1 = codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f);
    const isBidiControl =
      codePoint === 0x061c ||
      codePoint === 0x200e ||
      codePoint === 0x200f ||
      (codePoint >= 0x202a && codePoint <= 0x202e) ||
      (codePoint >= 0x2066 && codePoint <= 0x2069);
    if (isC0OrC1) return character === '\n' ? ' ' : '';
    return isBidiControl ? '' : character;
  }).join('');
  return withoutControls.replace(/[\\`*_{}[\]()#+.!|>-]/g, '\\$&');
}

function truncateVisible(value: string, limit: number): string {
  if (value.length <= limit) return value;
  let result = '';
  for (const character of value) {
    if (result.length + character.length > limit - ELLIPSIS.length) break;
    result += character;
  }
  return `${result}${ELLIPSIS}`;
}

function boundedDiscordText(value: string, limit: number, fallback = '—'): string {
  const safe = sanitizeDiscordText(value).trim();
  return truncateVisible(safe || fallback, limit);
}

function bandLabel(band: MeasurableHealthBand): string {
  if (band === 'healthy') return 'Healthy';
  if (band === 'attention') return 'Attention';
  return 'Needs review';
}

function appLabel(arrType: HealthArrType): string {
  if (arrType === 'radarr') return 'Radarr';
  if (arrType === 'sonarr') return 'Sonarr';
  return 'Lidarr';
}

function signedScoreChange(event: HealthDegradedEvent): string {
  const change = event.currentScore - event.previousScore;
  return `${change > 0 ? '+' : ''}${change} point${Math.abs(change) === 1 ? '' : 's'}`;
}

function contributorLine(context: HealthDegradedCriterionContext): string {
  const label = context.label || 'Criterion';
  if (context.kind === 'current-context') {
    const suggestion = context.suggestion ? ` — ${context.suggestion}` : '';
    return `• ${label}: ${context.currentScore}/100 current context${suggestion}`;
  }
  const suggestion = context.suggestion ? ` — ${context.suggestion}` : '';
  return `• ${label}: ${context.previousScore}→${context.currentScore} (−${context.scoreDrop})${suggestion}`;
}

function embedTextLength(embed: DiscordEmbed): number {
  return (
    (embed.title?.length ?? 0) +
    (embed.description?.length ?? 0) +
    (embed.author?.name.length ?? 0) +
    (embed.footer?.text.length ?? 0) +
    (embed.fields ?? []).reduce((total, field) => total + field.name.length + field.value.length, 0)
  );
}

function fitEmbedBudget(embed: DiscordEmbed): DiscordEmbed {
  if (embedTextLength(embed) <= HEALTH_DEGRADATION_EMBED_TEXT_BUDGET) {
    return embed;
  }
  const fields = [...(embed.fields ?? [])];
  for (
    let index = fields.length - 1;
    index >= 0 && embedTextLength({ ...embed, fields }) > HEALTH_DEGRADATION_EMBED_TEXT_BUDGET;
    index--
  ) {
    const over = embedTextLength({ ...embed, fields }) - HEALTH_DEGRADATION_EMBED_TEXT_BUDGET;
    const field = fields[index];
    fields[index] = {
      ...field,
      value: truncateVisible(field.value, Math.max(1, field.value.length - over)),
    };
  }
  return { ...embed, fields };
}

/** Project validated event data into bounded generic content and one sanitized warning embed. */
export function buildHealthDegradedNotification(event: HealthDegradedEvent): HealthDegradedNotificationProjection {
  const app = appLabel(event.arrType);
  const title = boundedDiscordText(
    `Config health decreased on ${event.instanceName || 'Arr instance'}`,
    HEALTH_DEGRADATION_EMBED_TITLE_LIMIT
  );
  const previous = `${event.previousScore}/100 · ${bandLabel(event.previousBand)}`;
  const current = `${event.currentScore}/100 · ${bandLabel(event.currentBand)}`;
  const change = `${signedScoreChange(event)} · ${event.kind === 'band' ? 'worse band' : 'score decrease'}`;

  const context = event.contributors.length
    ? event.contributors.slice(0, HEALTH_DEGRADATION_MAX_CONTRIBUTORS).map(contributorLine).join('\n')
    : 'No single criterion change was identified.';
  const contextName = event.contributors[0]?.kind === 'current-context' ? 'Current context' : 'Contributors';
  const fields: EmbedField[] = [
    { name: 'Previous', value: previous, inline: true },
    { name: 'Current', value: current, inline: true },
    { name: 'Change', value: change, inline: false },
    { name: 'App', value: app, inline: true },
    { name: contextName, value: context, inline: false },
    { name: 'Observed', value: event.generatedAt, inline: false },
    { name: 'Details', value: event.detailsPath, inline: false },
  ]
    .slice(0, HEALTH_DEGRADATION_EMBED_MAX_FIELDS)
    .map((field) => ({
      ...field,
      name: boundedDiscordText(field.name, HEALTH_DEGRADATION_EMBED_FIELD_NAME_LIMIT),
      value: boundedDiscordText(field.value, HEALTH_DEGRADATION_EMBED_FIELD_VALUE_LIMIT),
    }));

  const embed = fitEmbedBudget({
    title,
    color: Colors.WARNING,
    timestamp: event.generatedAt,
    fields,
    footer: { text: 'Praxrr Config Health' },
  });

  const topContext = event.contributors[0];
  const contextSummary = topContext
    ? topContext.kind === 'contributor'
      ? ` Largest contributor: ${topContext.label || 'criterion'} ${topContext.previousScore}→${topContext.currentScore}.`
      : ` Current context: ${topContext.label || 'criterion'} ${topContext.currentScore}/100.`
    : ' No single criterion change was identified.';
  const message = boundedDiscordText(
    `${event.instanceName || 'Arr instance'} (${app}) changed from ${previous} to ${current}; ${signedScoreChange(
      event
    )}.${contextSummary} Review ${event.detailsPath}.`,
    HEALTH_DEGRADATION_EMBED_FIELD_VALUE_LIMIT
  );

  return { title, message, embed };
}

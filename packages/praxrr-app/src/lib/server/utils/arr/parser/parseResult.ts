/** Maps the parser's wire enums onto the app's parse model. */

import type { ParseResponse } from './transport.ts';
import { Language, QualityModifier, QualitySource, ReleaseType, type ParseResult, type Resolution } from './types.ts';

export function toParseResult(data: ParseResponse): ParseResult {
  return {
    title: data.title,
    type: data.type,
    source: QualitySource[data.source as keyof typeof QualitySource] ?? QualitySource.Unknown,
    resolution: data.resolution as Resolution,
    modifier: QualityModifier[data.modifier as keyof typeof QualityModifier] ?? QualityModifier.None,
    revision: data.revision,
    languages: data.languages.map((l) => Language[l as keyof typeof Language] ?? Language.Unknown),
    releaseGroup: data.releaseGroup,
    movieTitles: data.movieTitles,
    year: data.year,
    edition: data.edition,
    imdbId: data.imdbId,
    tmdbId: data.tmdbId,
    hardcodedSubs: data.hardcodedSubs,
    releaseHash: data.releaseHash,
    episode: data.episode
      ? {
          seriesTitle: data.episode.seriesTitle,
          seasonNumber: data.episode.seasonNumber,
          episodeNumbers: data.episode.episodeNumbers,
          absoluteEpisodeNumbers: data.episode.absoluteEpisodeNumbers,
          airDate: data.episode.airDate,
          fullSeason: data.episode.fullSeason,
          isPartialSeason: data.episode.isPartialSeason,
          isMultiSeason: data.episode.isMultiSeason,
          isMiniSeries: data.episode.isMiniSeries,
          special: data.episode.special,
          releaseType: ReleaseType[data.episode.releaseType as keyof typeof ReleaseType] ?? ReleaseType.Unknown,
        }
      : null,
  };
}

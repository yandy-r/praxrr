import { type ArrAppType, isArrAppType } from '#shared/arr/capabilities.ts';
import radarrLogo from '#lib/client/assets/Radarr.svg';
import sonarrLogo from '#lib/client/assets/Sonarr.svg';
import lidarrLogo from '#lib/client/assets/Lidarr.png';

const logos: Record<ArrAppType, string> = {
  radarr: radarrLogo,
  sonarr: sonarrLogo,
  lidarr: lidarrLogo,
};

/** Logo for an Arr type, or null when the type is not a known app. */
export function getArrLogo(arrType: string): string | null {
  return isArrAppType(arrType) ? logos[arrType] : null;
}

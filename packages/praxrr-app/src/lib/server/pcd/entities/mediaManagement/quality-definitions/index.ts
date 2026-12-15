/**
 * Quality definitions queries
 */

export { list, getRadarrByName, getSonarrByName, getLidarrByName, getAvailableQualities } from './read.ts';

export {
  createRadarrQualityDefinitions,
  createSonarrQualityDefinitions,
  createLidarrQualityDefinitions,
} from './create.ts';

export {
  updateRadarrQualityDefinitions,
  updateSonarrQualityDefinitions,
  updateLidarrQualityDefinitions,
} from './update.ts';

export {
  removeRadarrQualityDefinitions,
  removeSonarrQualityDefinitions,
  removeLidarrQualityDefinitions,
} from './delete.ts';

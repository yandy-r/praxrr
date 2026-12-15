/**
 * Naming queries index
 */

export {
  list,
  getLidarrByName,
  getRadarrByName,
  getSonarrByName,
  getRadarrDefaults,
  getSonarrDefaults,
  getLidarrDefaults,
} from './read.ts';

export { createLidarrNaming, createRadarrNaming, createSonarrNaming } from './create.ts';

export { updateLidarrNaming, updateRadarrNaming, updateSonarrNaming } from './update.ts';

export { removeLidarrNaming, removeRadarrNaming, removeSonarrNaming } from './delete.ts';

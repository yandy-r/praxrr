/**
 * Public surface of the Quality Goals engine. Consumers import contracts, the engine,
 * presets, and {@link GOALS_ENGINE_VERSION} from here. Pure — safe to import from client and server.
 */

export * from './types.ts';
export * from './presets.ts';
export { computeGoalPlan } from './engine.ts';
export { buildCeilingLadder, GoalLadderMappingError } from './ladder.ts';
export type { GoalQualityFact } from './ladder.ts';

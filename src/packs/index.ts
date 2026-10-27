// pack registry — importing this module registers every pack.
// Imported by sim/run.ts so packFor() is live wherever the model
// registry is.
import './vehicle';
import './banana';

export { packFor, allPacks } from './contract';
export type { OperationPack, PackAffordance, PackTunable, PackViewpoint, PackEnvironment, PackFidelity } from './contract';

/**
 * The nearby entry: what phones use to find each other and talk with no internet
 * (docs/nearby-sync-plan.md 5.12). Absent from `index.ts`, so the web bundle does
 * not carry it.
 */
export * from './nearbyClient';
export * from './nearbyDiag';
export * from './nearbyFiles';
export * from './nearbyIntake';
export * from './nearbyKeep';
export * from './nearbyLink';
export * from './nearbyMarks';
export * from './libraryFileOrigins';
export * from './nearbyOpening';
export * from './nearbyPartners';
export * from './nearbyRoom';
export * from './nearbySession';
export * from './nearbySessionTypes';
export * from './nearbySessionOptions';
export { joinOnlyKeep, joinOnlyPort, type NearbyJoinGranted, type NearbyJoinInviter, type NearbyJoinNewcomer, type NearbyJoinOwn } from './nearbyJoinPorts';
export { arrangePlan, awdlOptions, mayHandOn, wifiDirectOptions } from './nearbyArrange';
export { libraryLinkKey } from './nearbyFilesStep';
export * from './nearbyWire';
export { deliverRefusedNow, deliveryRefusals } from './nearbyDeliver';
export { isServerVerdict, type NearbyPlatform } from './nearbyUpkeep';
export * from './nearbyCopy';

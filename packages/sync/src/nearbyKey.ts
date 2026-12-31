/** A device meta key of nearby's for one stream, and for one signer when given. Alone in its file: the web's client reads it, and carries nothing else of nearby's. */
export const nearbyKey = (orgId: string, streamId: string, what: string, signer?: string): string =>
  `${what}:${orgId}/${streamId}${signer === undefined ? '' : `:${signer}`}`;

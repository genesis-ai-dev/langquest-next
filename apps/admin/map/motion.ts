/** Whether the person asked their device for less movement: then the map jumps in place of moving. */
export const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

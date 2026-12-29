/** Whether what is behind shows through. */
export const isGlass = (d) => d.opacity < 1 || !!d.soft;
/** Draws with the same key differ only in place, colour and the like, so a graphics card draws them in one go. */
export const batchKey = (d) => `${d.paint?.key || ''}|${d.key}|${d.at || 0}|${d.tex}|${d.normal || ''}|${d.surface || ''}|${d.glowMap || ''}|${d.glowColor || ''}|${d.lit}|${!!d.two}|${!!d.soft}|${isGlass(d)}|${!!d.smooth}`;

/** Geräteeigenschaften für die Bildgrösse. */
let maxTex: number | null = null;

export function maxTextureSize(): number {
  if (maxTex !== null) return maxTex;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    maxTex = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 4096;
    (gl?.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
  } catch {
    maxTex = 4096;
  }
  return maxTex;
}

export function isMobileDevice(): boolean {
  const uaMobile = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile;
  if (typeof uaMobile === 'boolean') return uaMobile;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 900;
  return coarse && small || /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent);
}

/** Maximale Panoramabreite für dieses Gerät (8192, kleiner bei schwacher GPU, 4096 auf Mobilgeräten). */
export function maxPanoramaWidth(): number {
  return Math.min(8192, maxTextureSize(), isMobileDevice() ? 4096 : 8192);
}

export function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Pure, deterministic geometry and scroll-choreography helpers for the Helix landing page.
 * Kept DOM-free so both SSR prerendering and automated unit tests can invoke them safely.
 */

export function clamp(value: number, min = 0, max = 1): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

export function easeOutCubic(t: number): number {
  const x = clamp(t);
  return 1 - (1 - x) ** 3;
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export function easeOutBack(t: number, overshoot = 1.4): number {
  const x = clamp(t);
  const c3 = overshoot + 1;
  return 1 + c3 * (x - 1) ** 3 + overshoot * (x - 1) ** 2;
}

/** Map a normalized scroll progress `p` into a 0..1 window `[start, end]`. */
export function segmentProgress(p: number, start: number, end: number): number {
  if (end <= start) return p >= end ? 1 : 0;
  return clamp((p - start) / (end - start), 0, 1);
}

export interface OrbitNodePose {
  x: number;
  y: number;
  scale: number;
  opacity: number;
  depth: number;
  angle: number;
}

export interface OrbitConfig {
  index: number;
  total: number;
  ring: 'inner' | 'outer';
  /** Elapsed time in seconds for gentle orbital rotation. */
  timeSec: number;
  /** Collapse progress 0 (orbiting) -> 1 (collapsed into Helix core). */
  collapse: number;
  /** Horizontal radius of the outer ellipse in px. */
  radiusX: number;
  /** Vertical radius of the outer ellipse in px. */
  radiusY: number;
  /** Whether the user is currently hovering this node. */
  isHovered?: boolean;
}

/**
 * Computes a single ACP agent node's position, scale, depth, and opacity as it orbits
 * around the Helix core and spirals cleanly inward during collapse.
 */
export function computeOrbitNodePose({
  index,
  total,
  ring,
  timeSec,
  collapse,
  radiusX,
  radiusY,
  isHovered = false,
}: OrbitConfig): OrbitNodePose {
  const safeTotal = Math.max(1, total);
  const c = clamp(collapse);
  const easedCollapse = easeInOutCubic(c);

  // Inner ring rotates gently clockwise; outer ring slightly slower counter-clockwise
  const baseSpeed = ring === 'inner' ? 0.14 : -0.1;
  const ringScale = ring === 'inner' ? 0.62 : 1.0;
  const phaseOffset = ring === 'inner' ? Math.PI / 6 : -Math.PI / 2;

  // Add a subtle vortex swirl as nodes pull inward into the Helix core
  const swirl = easedCollapse * (ring === 'inner' ? 1.35 : -1.15);
  const angle = (index / safeTotal) * Math.PI * 2 + phaseOffset + timeSec * baseSpeed + swirl;

  // Radius collapses from full ellipse down to the Helix core center
  const radiusFactor = lerp(ringScale, 0.03, easedCollapse);
  const hoverLift = isHovered && c < 0.3 ? 1.06 : 1;

  const x = Math.cos(angle) * radiusX * radiusFactor * hoverLift;
  const y = Math.sin(angle) * radiusY * radiusFactor * hoverLift;

  // Subtle depth cue from vertical position in the tilted ellipse (-1 back .. +1 front)
  const depth = Math.sin(angle);
  const baseDepthScale = lerp(0.9, 1.06, (depth + 1) * 0.5);
  const collapseScale = c < 0.75 ? lerp(1, 0.72, c / 0.75) : lerp(0.72, 0.12, (c - 0.75) / 0.25);
  const scale = baseDepthScale * collapseScale * (isHovered && c < 0.35 ? 1.09 : 1);

  const opacity = c < 0.68 ? 1 : clamp(1 - (c - 0.68) / 0.26, 0, 1);

  return { x, y, scale, opacity, depth, angle };
}

export interface HeroStageMetrics {
  /** 0..1 collapse progress of the 12 orbiting ACP nodes into the Helix core. */
  collapseProgress: number;
  /** 0..1 shockwave burst ring expansion at the exact collapse peak. */
  shockwaveProgress: number;
  /** 0..1 core glow & scale surge during absorption. */
  coreSurge: number;
  /** 0..1 reveal progress of the 3D Helix Workspace window after collapse. */
  workspaceReveal: number;
  /** 3D perspective X-tilt in degrees (flattens from 20deg to 0deg). */
  workspaceRotateX: number;
  /** Vertical lift offset for the workspace frame in px. */
  workspaceTranslateY: number;
  /** Scale for the workspace frame. */
  workspaceScale: number;
  /** Opacity of the orbital constellation layer. */
  orbitLayerOpacity: number;
}

/**
 * Maps hero scroll progress (0..1) into synchronized collapse -> shockwave -> workspace reveal values.
 */
export function computeHeroStageMetrics(scrollProgress: number): HeroStageMetrics {
  const p = clamp(scrollProgress);

  const collapseProgress = easeInOutCubic(segmentProgress(p, 0.04, 0.54));
  const shockwaveProgress = easeOutCubic(segmentProgress(p, 0.44, 0.72));

  // Core surges smoothly as agents absorb, then fades as workspace opens
  const surgeIn = easeOutCubic(segmentProgress(p, 0.22, 0.52));
  const surgeOut = easeInOutCubic(segmentProgress(p, 0.54, 0.72));
  const coreSurge = clamp(surgeIn * (1 - surgeOut));

  const workspaceReveal = easeOutCubic(segmentProgress(p, 0.48, 0.84));
  const workspaceRotateX = lerp(22, 0, workspaceReveal);
  const workspaceTranslateY = lerp(88, 0, workspaceReveal);
  const workspaceScale = lerp(0.88, 1, workspaceReveal);

  const orbitLayerOpacity = clamp(1 - segmentProgress(p, 0.5, 0.66));

  return {
    collapseProgress,
    shockwaveProgress,
    coreSurge,
    workspaceReveal,
    workspaceRotateX,
    workspaceTranslateY,
    workspaceScale,
    orbitLayerOpacity,
  };
}

export interface RelayStepState {
  id: string;
  progress: number;
  isActive: boolean;
  isComplete: boolean;
}

/**
 * Computes activation progress for the 4 sequential stages of the Multi-Model Agent Teamwork relay.
 */
export function computeRelayStages(scrollProgress: number): RelayStepState[] {
  const p = clamp(scrollProgress);
  const windows: readonly { id: string; start: number; end: number }[] = [
    { id: 'planner', start: 0.02, end: 0.24 },
    { id: 'implementers', start: 0.24, end: 0.54 },
    { id: 'tester', start: 0.54, end: 0.78 },
    { id: 'reviewer', start: 0.78, end: 0.96 },
  ];

  return windows.map((w) => {
    const progress = easeOutCubic(segmentProgress(p, w.start, w.end));
    return {
      id: w.id,
      progress,
      isActive: progress > 0.05 && progress < 0.99,
      isComplete: progress >= 0.99,
    };
  });
}

/**
 * Computes the document scrollY position that frames a target block cleanly inside the
 * visible viewport below a sticky header. If the block fits inside the available height,
 * it centers it vertically; otherwise it aligns the block neatly below the header.
 */
export function computeCenteredScrollTop(
  elementTopInDoc: number,
  elementHeight: number,
  viewportHeight: number,
  headerHeight = 56,
  minTopPadding = 12
): number {
  const availableHeight = Math.max(1, viewportHeight - headerHeight);
  if (elementHeight <= availableHeight) {
    const extraSpace = availableHeight - elementHeight;
    return Math.max(0, Math.round(elementTopInDoc - headerHeight - extraSpace / 2));
  }
  return Math.max(0, Math.round(elementTopInDoc - headerHeight - minTopPadding));
}

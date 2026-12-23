/**
 * Lightweight 2D spring-and-collision physics for the interactive ACP agent tile pile.
 * Pure & DOM-free so it runs at 60fps in the browser and is cleanly unit-testable in Node.
 */

export interface PileBody {
  id: string;
  /** Center X in local container coordinates (px). */
  x: number;
  /** Center Y in local container coordinates (px). */
  y: number;
  vx: number;
  vy: number;
  /** Current angle in radians. */
  angle: number;
  angularVelocity: number;
  /** Resting home center X (px). */
  homeX: number;
  /** Resting home center Y (px). */
  homeY: number;
  /** Resting home angle in radians. */
  homeAngle: number;
  /** Visual tile width/height in px. */
  size: number;
  /** Collision radius in px. */
  radius: number;
  /** Temporary pop highlight intensity (0..1). */
  glow: number;
}

export interface PilePointer {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  draggingId: string | null;
}

export interface PileBounds {
  width: number;
  height: number;
}

export function createPileBody(
  id: string,
  homeX: number,
  homeY: number,
  size: number,
  homeAngleDeg: number
): PileBody {
  const rad = (homeAngleDeg * Math.PI) / 180;
  return {
    id,
    x: homeX,
    y: homeY,
    vx: 0,
    vy: 0,
    angle: rad,
    angularVelocity: 0,
    homeX,
    homeY,
    homeAngle: rad,
    size,
    radius: size * 0.48,
    glow: 0,
  };
}

/**
 * Triggers a playful upward pop + spin impulse on a clicked/tapped tile.
 */
export function triggerTilePop(body: PileBody, direction = 1): void {
  body.vy -= 440;
  body.vx += direction * 110;
  body.angularVelocity += direction * 7.5;
  body.glow = 1;
}

/**
 * Advances the interactive pile physics by `dt` seconds (clamped for tab-switch safety).
 * Returns `true` if any body still has meaningful motion or glow requiring another frame.
 */
export function stepAgentPilePhysics(
  bodies: PileBody[],
  pointer: PilePointer,
  bounds: PileBounds,
  dtSec: number
): boolean {
  const dt = Math.min(Math.max(dtSec, 0.001), 0.032);
  const pointerSpeed = Math.hypot(pointer.vx, pointer.vy);
  const pointerRadius = 64;

  // 1. Apply pointer interaction (drag or hover scatter/repel) + soft spring return
  for (const body of bodies) {
    if (pointer.draggingId === body.id && pointer.active) {
      // Smoothly pull grabbed tile directly to cursor while keeping velocity for flinging
      const dx = pointer.x - body.x;
      const dy = pointer.y - body.y;
      body.vx = dx * 24;
      body.vy = dy * 24;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      body.angularVelocity += (pointer.vx * 0.0035 - body.angularVelocity) * 0.2;
      body.angle += body.angularVelocity * dt;
      body.glow = Math.min(1, body.glow + dt * 6);
      continue;
    }

    // Soft elastic spring pulling displaced tiles gently back to their home pile
    const springK = 15;
    const damping = Math.exp(-4.6 * dt);
    const angularSpringK = 14;
    const angularDamping = Math.exp(-5.4 * dt);

    const homeDx = body.homeX - body.x;
    const homeDy = body.homeY - body.y;
    body.vx += homeDx * springK * dt;
    body.vy += homeDy * springK * dt;

    const angleDiff = Math.atan2(
      Math.sin(body.homeAngle - body.angle),
      Math.cos(body.homeAngle - body.angle)
    );
    body.angularVelocity += angleDiff * angularSpringK * dt;

    // Cursor proximity repulsion & sweep impulse
    if (pointer.active && pointer.draggingId === null) {
      const dx = body.x - pointer.x;
      const dy = body.y - pointer.y;
      const dist = Math.hypot(dx, dy);
      const hitDist = body.radius + pointerRadius;

      if (dist < hitDist && dist > 0.01) {
        const proximity = 1 - dist / hitDist;
        const nx = dx / dist;
        const ny = dy / dist;

        // Gentle hover push so tiles part smoothly under the mouse
        const pushStrength = 980 * proximity * proximity;
        body.vx += nx * pushStrength * dt;
        body.vy += ny * pushStrength * dt;

        // Kinetic sweep impulse proportional to mouse movement speed
        if (pointerSpeed > 25) {
          const clampedVx = Math.max(-1400, Math.min(1400, pointer.vx));
          const clampedVy = Math.max(-1400, Math.min(1400, pointer.vy));
          const sweepFactor = 1.9 * proximity;
          body.vx += clampedVx * sweepFactor * dt * 6;
          body.vy += clampedVy * sweepFactor * dt * 6;

          // Torque from cross-product of cursor offset and sweep velocity
          const torque = (nx * clampedVy - ny * clampedVx) * 0.009 * proximity;
          body.angularVelocity += torque * dt * 14;
        } else {
          // Subtle playful tilt when hovering slowly
          body.angularVelocity += (nx * 1.4 - body.angularVelocity * 0.25) * proximity * dt * 4;
        }

        body.glow = Math.max(body.glow, Math.min(1, proximity * 1.35));
      }
    }

    body.vx *= damping;
    body.vy *= damping;
    body.angularVelocity *= angularDamping;

    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.angularVelocity * dt;
    body.glow = Math.max(0, body.glow - dt * 2.4);
  }

  // 2. Elastic tile-to-tile collisions so bumping one agent knocks its neighbors
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius - 4;

      if (dist < minDist && dist > 0.001) {
        const overlap = minDist - dist;
        const nx = dx / dist;
        const ny = dy / dist;

        const aDragged = pointer.draggingId === a.id;
        const bDragged = pointer.draggingId === b.id;

        if (aDragged) {
          b.x += nx * overlap;
          b.y += ny * overlap;
        } else if (bDragged) {
          a.x -= nx * overlap;
          a.y -= ny * overlap;
        } else {
          a.x -= nx * overlap * 0.5;
          a.y -= ny * overlap * 0.5;
          b.x += nx * overlap * 0.5;
          b.y += ny * overlap * 0.5;
        }

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const restitution = 0.62;
          const impulse = -(1 + restitution) * velAlongNormal * 0.5;
          if (!aDragged) {
            a.vx -= impulse * nx;
            a.vy -= impulse * ny;
            a.angularVelocity -= impulse * 0.012;
          }
          if (!bDragged) {
            b.vx += impulse * nx;
            b.vy += impulse * ny;
            b.angularVelocity += impulse * 0.012;
          }
          const impactGlow = Math.min(0.85, Math.abs(velAlongNormal) / 360);
          a.glow = Math.max(a.glow, impactGlow);
          b.glow = Math.max(b.glow, impactGlow);
        }
      }
    }
  }

  // 3. Soft container boundary bounces so tiles never fly out of view
  const padX = 12;
  const padTop = 18;
  const padBottom = 6;
  for (const body of bodies) {
    if (pointer.draggingId === body.id) continue;
    const minX = body.radius + padX;
    const maxX = Math.max(minX, bounds.width - body.radius - padX);
    const minY = body.radius + padTop;
    const maxY = Math.max(minY, bounds.height - body.radius - padBottom);

    if (body.x < minX) {
      body.x = minX;
      body.vx = Math.abs(body.vx) * 0.55;
    } else if (body.x > maxX) {
      body.x = maxX;
      body.vx = -Math.abs(body.vx) * 0.55;
    }

    if (body.y < minY) {
      body.y = minY;
      body.vy = Math.abs(body.vy) * 0.55;
    } else if (body.y > maxY) {
      body.y = maxY;
      body.vy = -Math.abs(body.vy) * 0.5;
    }
  }

  // Check if simulation can safely go idle
  let active = pointer.active;
  for (const body of bodies) {
    const speed = Math.hypot(body.vx, body.vy);
    const homeDist = Math.hypot(body.homeX - body.x, body.homeY - body.y);
    const angleDelta = Math.abs(body.homeAngle - body.angle);
    if (
      speed > 2 ||
      homeDist > 0.6 ||
      Math.abs(body.angularVelocity) > 0.02 ||
      angleDelta > 0.008 ||
      body.glow > 0.01
    ) {
      active = true;
      break;
    }
  }

  return active;
}

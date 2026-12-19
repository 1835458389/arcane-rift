import { MAP_HALF_SIZE, MAP_OBSTACLES } from '../data/mapConfig';
import type { MapObstacle } from '../types/game';
import { clamp } from './CombatSystem';

function resolveSingleObstacle(
  x: number,
  z: number,
  radius: number,
  obs: MapObstacle
): { x: number; z: number; collided: boolean } {
  if (obs.kind === 'CIRCLE') {
    const r = (obs.radius ?? 2) + radius;
    const dx = x - obs.x;
    const dz = z - obs.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < r * r) {
      const dist = Math.sqrt(distSq) || 0.001;
      return {
        x: obs.x + (dx / dist) * r,
        z: obs.z + (dz / dist) * r,
        collided: true,
      };
    }
    return { x, z, collided: false };
  }

  // Oriented bounding box in XZ plane
  const angle = obs.rotationY ?? 0;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const dx = x - obs.x;
  const dz = z - obs.z;

  // Transform point into obstacle local space
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  const hw = obs.halfW ?? 2;
  const hd = obs.halfD ?? 2;
  const clampedX = clamp(lx, -hw, hw);
  const clampedZ = clamp(lz, -hd, hd);

  const penX = lx - clampedX;
  const penZ = lz - clampedZ;
  const distSq = penX * penX + penZ * penZ;

  if (distSq >= radius * radius) {
    return { x, z, collided: false };
  }

  let outLx = lx;
  let outLz = lz;

  if (distSq > 0.00001) {
    const d = Math.sqrt(distSq);
    outLx = clampedX + (penX / d) * radius;
    outLz = clampedZ + (penZ / d) * radius;
  } else {
    // Center of circle is strictly inside box: push out along nearest edge
    const overlapX = hw + radius - Math.abs(lx);
    const overlapZ = hd + radius - Math.abs(lz);
    if (overlapX < overlapZ) {
      outLx = lx >= 0 ? hw + radius : -(hw + radius);
    } else {
      outLz = lz >= 0 ? hd + radius : -(hd + radius);
    }
  }

  // Transform back to world space
  const invCos = Math.cos(angle);
  const invSin = Math.sin(angle);
  return {
    x: obs.x + (outLx * invCos - outLz * invSin),
    z: obs.z + (outLx * invSin + outLz * invCos),
    collided: true,
  };
}

export function isPointBlockedByObstacle(x: number, z: number, radius = 0.6): MapObstacle | null {
  for (const obs of MAP_OBSTACLES) {
    const res = resolveSingleObstacle(x, z, radius, obs);
    if (res.collided) return obs;
  }
  return null;
}

export function resolveObstacleCollisions(
  x: number,
  z: number,
  radius: number
): { x: number; z: number } {
  let rx = clamp(x, -MAP_HALF_SIZE + 2.5, MAP_HALF_SIZE - 2.5);
  let rz = clamp(z, -MAP_HALF_SIZE + 2.5, MAP_HALF_SIZE - 2.5);

  for (let pass = 0; pass < 2; pass++) {
    for (const obs of MAP_OBSTACLES) {
      const res = resolveSingleObstacle(rx, rz, radius, obs);
      rx = res.x;
      rz = res.z;
    }
  }

  return {
    x: clamp(rx, -MAP_HALF_SIZE + 2.5, MAP_HALF_SIZE - 2.5),
    z: clamp(rz, -MAP_HALF_SIZE + 2.5, MAP_HALF_SIZE - 2.5),
  };
}

export function resolveDashOrFlashDestination(
  startX: number,
  startZ: number,
  targetX: number,
  targetZ: number,
  radius: number
): { x: number; z: number; vaultedWall: boolean } {
  const clampedX = clamp(targetX, -MAP_HALF_SIZE + 3, MAP_HALF_SIZE - 3);
  const clampedZ = clamp(targetZ, -MAP_HALF_SIZE + 3, MAP_HALF_SIZE - 3);

  const hitObs = isPointBlockedByObstacle(clampedX, clampedZ, radius);
  if (!hitObs) {
    return { x: clampedX, z: clampedZ, vaultedWall: false };
  }

  const dx = clampedX - startX;
  const dz = clampedZ - startZ;
  const dist = Math.hypot(dx, dz) || 1;
  const nx = dx / dist;
  const nz = dz / dist;

  // If obstacle is vaultable (thin jungle cliff or base wall), probe up to +4.2m beyond to complete over-wall hop!
  if (hitObs.vaultable) {
    for (let extra = 1.2; extra <= 4.5; extra += 0.8) {
      const probeX = clamp(clampedX + nx * extra, -MAP_HALF_SIZE + 3, MAP_HALF_SIZE - 3);
      const probeZ = clamp(clampedZ + nz * extra, -MAP_HALF_SIZE + 3, MAP_HALF_SIZE - 3);
      if (!isPointBlockedByObstacle(probeX, probeZ, radius)) {
        return { x: probeX, z: probeZ, vaultedWall: true };
      }
    }
  }

  // Otherwise stop cleanly outside the near side of the obstacle
  for (let frac = 0.85; frac >= 0.1; frac -= 0.15) {
    const backX = startX + dx * frac;
    const backZ = startZ + dz * frac;
    if (!isPointBlockedByObstacle(backX, backZ, radius)) {
      return { x: backX, z: backZ, vaultedWall: false };
    }
  }

  return { x: startX, z: startZ, vaultedWall: false };
}

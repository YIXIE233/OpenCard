// WelcomeGravityField simulation, ported from the Vue original (Gate4 oc/gravity.ts).
// Lengths are in short-side units (1.0 = short side): spawn radius, center radius, blob radius.
const FALL_BLOB_COUNT = 16;
const SPAWN_RADIUS = 0.62;
const CENTER_RADIUS = 0.16;
const BLOB_RADIUS = 0.022;
const RIM_BLOB_COUNT = 6;
const RIM_BLOB_RADIUS = 0.03;
const RIM_ANGULAR_SPEED = 0.14;
const RIM_RADIUS_WOBBLE = 0.07;
const RIM_WOBBLE_RATE = 0.35;
const GROWTH_DISTANCE = 0.16;
const FADE_DISTANCE = 0.05;
const GRAVITY = 0.01;
const MAX_FRAME_SECONDS = 0.05;
const MAX_SUBSTEP_SECONDS = 1 / 240;
export const GRAVITY_BLOB_COUNT = FALL_BLOB_COUNT + RIM_BLOB_COUNT;
export type GravityBlobData = [number, number, number, number];
type Blob = { angle: number; radius: number; velocity: number; blobRadius: number };
type RimBlob = { phase: number; angularSpeed: number; blobRadius: number };
export type RandomSource = () => number;
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let result = Math.imul(state ^ (state >>> 15), 1 | state);
    result = (result + Math.imul(result ^ (result >>> 7), 61 | result)) ^ result;
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}
function smoothStep(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return clamped * clamped * (3 - 2 * clamped);
}
export interface GravityField {
  step(deltaSeconds: number): GravityBlobData[];
}
export function createGravityField(random: RandomSource = Math.random): GravityField {
  const data = new Float32Array(GRAVITY_BLOB_COUNT * 4);
  let elapsed = 0;
  const spawn = (angle = random() * Math.PI * 2): Blob => ({
    angle,
    radius: SPAWN_RADIUS * (0.98 + random() * 0.04),
    velocity: 0,
    blobRadius: BLOB_RADIUS * (0.8 + random() * 0.4),
  });
  const growthOf = (radius: number) => smoothStep((SPAWN_RADIUS - radius) / GROWTH_DISTANCE);
  const absorbedRadiusOf = (blobRadius: number) => CENTER_RADIUS - Math.max(blobRadius, FADE_DISTANCE);
  const fadeOf = (radius: number, blobRadius: number) => {
    if (radius >= CENTER_RADIUS) return 1;
    const absorbed = absorbedRadiusOf(blobRadius);
    return smoothStep((radius - absorbed) / (CENTER_RADIUS - absorbed));
  };
  const blobs: Blob[] = Array.from({ length: FALL_BLOB_COUNT }, () => spawn());
  for (const [index, blob] of blobs.entries()) {
    blob.radius = SPAWN_RADIUS * (1 - (index + random()) / (FALL_BLOB_COUNT + 1));
  }
  const rimBlobs: RimBlob[] = Array.from({ length: RIM_BLOB_COUNT }, (_, index) => ({
    phase: (index / RIM_BLOB_COUNT) * Math.PI * 2,
    angularSpeed: (index % 2 === 0 ? 1 : -1) * RIM_ANGULAR_SPEED * (0.7 + random() * 0.6),
    blobRadius: RIM_BLOB_RADIUS * (0.8 + random() * 0.5),
  }));
  const write = () => {
    for (const [index, blob] of blobs.entries()) {
      data[index * 4] = Math.cos(blob.angle) * blob.radius;
      data[index * 4 + 1] = Math.sin(blob.angle) * blob.radius;
      data[index * 4 + 2] = blob.blobRadius * growthOf(blob.radius) * fadeOf(blob.radius, blob.blobRadius);
      data[index * 4 + 3] = 0;
    }
    for (const [index, rim] of rimBlobs.entries()) {
      const slot = (FALL_BLOB_COUNT + index) * 4;
      const angle = rim.phase + elapsed * rim.angularSpeed;
      const radius = CENTER_RADIUS * (1 + RIM_RADIUS_WOBBLE * Math.sin(elapsed * RIM_WOBBLE_RATE + rim.phase));
      data[slot] = Math.cos(angle) * radius;
      data[slot + 1] = Math.sin(angle) * radius;
      data[slot + 2] = rim.blobRadius;
      data[slot + 3] = 0;
    }
  };
  write();
  return {
    step(deltaSeconds: number): GravityBlobData[] {
      const dt = Math.min(MAX_FRAME_SECONDS, Math.max(0, deltaSeconds));
      elapsed += dt;
      const stepCount = Math.max(1, Math.ceil(dt / MAX_SUBSTEP_SECONDS));
      const step = dt / stepCount;
      for (const blob of blobs) {
        for (let index = 0; index < stepCount; index += 1) {
          const distance = Math.max(blob.radius, CENTER_RADIUS * 0.5);
          blob.velocity -= (GRAVITY / (distance * distance)) * step;
          blob.radius += blob.velocity * step;
        }
        if (blob.radius <= absorbedRadiusOf(blob.blobRadius)) Object.assign(blob, spawn());
      }
      write();
      return Array.from({ length: GRAVITY_BLOB_COUNT }, (_, i) =>
        [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!, 0] as GravityBlobData);
    },
  };
}

/**
 * Web only: finds the ball in the camera picture. Several methods cover for each other:
 *  - an object detector knows what a ball looks like, but is slow and misses blurred ones;
 *  - colour (learned from the detector, or from the player tapping the ball) is quick and runs on every frame;
 *  - motion finds a ball that is only a blur, and tells the ball in play from one lying around;
 *  - gravity: nothing but a ball flies in a curve like that.
 */
import { BallColor, findMoved, type Pixels } from '@/lib/ball/color';
import { Patch } from '@/lib/ball/patch';
import { BALL_SIZES, scanColours, type BallScan } from '@/lib/ball/scan';
import { Scene } from '@/lib/ball/scene';
import { BallTracker, metreInPicture, type BallCandidate, type BallFix } from '@/lib/ball/tracker';
import { L, visible, type PoseFrame } from '@/lib/pose/geometry';
import { createBallDetector, type BallDetector } from '@/lib/pose/tracker';

/** Height of the small picture used for colour. A ball 3 m away is about 20 pixels wide in it. */
const SMALL = 240;
/** Input size of the detector. */
const CROP = 320;
/** Things the detector tends to call a small ball, a tennis ball or rolled socks. Trusted less than "sports ball". */
const LOOKALIKES = ['orange', 'apple'];
/** The scout gives up sooner, so it is free for the next thing that moves. */
const SCOUT_MS = 350;
/** A size 5 football, in metres. Until the real size is known. */
const USUAL_RADIUS = 0.11;

export type Picture = HTMLVideoElement | HTMLCanvasElement;
const sizeOf = (p: Picture) => ('videoWidth' in p ? { w: p.videoWidth, h: p.videoHeight } : { w: p.width, h: p.height });

/** Where the player's head is, in picture heights. It's round and ball-sized, so a search must not settle on it. */
function headOf(pose: PoseFrame | null, aspect: number, metre: number) {
  if (!pose || !visible(pose.image[L.nose])) return null;
  return { x: pose.image[L.nose].x * aspect, y: pose.image[L.nose].y - 0.03 * metre, r: 0.16 * metre };
}

/** The player's lower foot, in picture heights. */
function floorOf(pose: PoseFrame | null, metre: number): number | undefined {
  const ys = pose ? [L.lHeel, L.rHeel, L.lFoot, L.rFoot].filter((i) => visible(pose.image[i])).map((i) => pose.image[i].y) : [];
  return ys.length ? Math.max(...ys) + 0.03 * metre : undefined;
}

/** Arms, legs, trunk and head as lines with a thickness, in picture heights. They move too, so motion alone there isn't a ball. */
function bodyOf(pose: PoseFrame | null, aspect: number, metre: number) {
  if (!pose) return (_x: number, _y: number, extra = 0) => extra > 0;
  const at = (i: number) => ({ x: pose.image[i].x * aspect, y: pose.image[i].y });
  const lines = (
    [
      [L.lShoulder, L.lElbow, 0.08], [L.rShoulder, L.rElbow, 0.08], [L.lElbow, L.lWrist, 0.08], [L.rElbow, L.rWrist, 0.08], [L.lWrist, 19, 0.11], [L.rWrist, 20, 0.11],
      [L.lHip, L.lKnee, 0.11], [L.rHip, L.rKnee, 0.11], [L.lKnee, L.lAnkle, 0.09], [L.rKnee, L.rAnkle, 0.09], [L.lHeel, L.lFoot, 0.08], [L.rHeel, L.rFoot, 0.08],
      [L.lShoulder, L.rHip, 0.16], [L.rShoulder, L.lHip, 0.16], [L.nose, L.nose, 0.18],
    ] as [number, number, number][]
  )
    .filter(([a, b]) => visible(pose.image[a], 0.3) && visible(pose.image[b], 0.3))
    .map(([a, b, thick]) => ({ a: at(a), b: at(b), thick: thick * metre }));
  return (x: number, y: number, extra = 0) =>
    lines.some(({ a, b, thick }) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = dx * dx + dy * dy;
      const k = len ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 0;
      return Math.hypot(x - a.x - dx * k, y - a.y - dy * k) < thick + extra;
    });
}

export class BallFinder {
  private detector: BallDetector | null = null;
  private tracker = new BallTracker();
  /** Follows something that moves like a ball while the real one is lost, or while what we follow just lies there. */
  private scout = new BallTracker(Infinity, SCOUT_MS);
  private scoutAgreedAt = -Infinity;
  private color = new BallColor();
  private scene = new Scene();
  private patch = new Patch();
  private seenAt = -Infinity;
  private patchAt = -Infinity;
  /** A spot the ball was seen to leave. */
  private vacated: { t: number; x: number; y: number } | null = null;
  /** Where it was last seen. */
  private at = { x: 0, y: 0 };
  /** Looks in a row with a ball somewhere else, while the one we follow can't be seen. */
  private elsewhere = 0;
  private small = document.createElement('canvas');
  private crop = document.createElement('canvas');
  private metre = 0;
  private aspect = 0;
  private frame = 0;
  private look = 0;
  private detectMs = 20;
  /** Looks in a row in which the detector did not see a ball where colour says it is. */
  private misses = 0;
  private lastStamp = 0;
  private learnedAt = -Infinity;
  /** When the detector last agreed that this is the ball, or it flew like one. */
  private confirmedAt = 0;
  /** Real radius in metres, from what the detector saw. */
  private size: number | null = null;
  /** Set once the player has tapped the ball: real size, in metres. */
  private taughtSize: number | null = null;
  private teachAt: { x: number; y: number } | null = null;
  /** The detector couldn't be loaded. Tapping the ball still works. */
  failed = false;

  get ready() {
    return this.failed || this.detector !== null;
  }

  /** Scanned by the player: its colours are known from the start, and nothing has to confirm it's a ball. */
  private scanned = false;

  constructor(scan?: BallScan | null) {
    if (scan) {
      const { ball, around } = scanColours(scan);
      this.color.load(ball, around);
      this.scanned = this.color.usable;
      if (this.scanned) this.taughtSize = BALL_SIZES[scan.size].radius;
    }
    this.crop.width = CROP;
    this.crop.height = CROP;
    createBallDetector().then(
      (d) => (this.detector = d),
      () => (this.failed = true),
    );
  }

  /** The player tapped the ball, at 0..1 picture coordinates. Works for socks and anything else. */
  teach(x: number, y: number) {
    this.teachAt = { x, y };
  }

  update(video: Picture, pose: PoseFrame | null, t: number): BallFix | null {
    const { w: pw, h: ph } = sizeOf(video);
    const aspect = pw / ph;
    if (aspect !== this.aspect) {
      this.aspect = aspect;
      this.tracker = new BallTracker(aspect);
      this.scout = new BallTracker(aspect, SCOUT_MS);
    }
    const m = metreInPicture(pose, aspect);
    if (m && m > 0.05) this.metre += (m - this.metre) * (this.metre ? 0.1 : 1);
    const metre = this.metre || 0.4;
    this.frame++;

    const w = Math.round(SMALL * aspect);
    if (this.small.width !== w || this.small.height !== SMALL) {
      this.small.width = w;
      this.small.height = SMALL;
    }
    const ctx = this.small.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, SMALL);
    const img = ctx.getImageData(0, 0, w, SMALL);
    this.scene.update(img, t);
    const { moved } = this.scene;

    const candidates: BallCandidate[] = [];
    if (this.teachAt) {
      const cx = this.teachAt.x * w;
      const cy = this.teachAt.y * SMALL;
      this.teachAt = null;
      const r = this.color.teach(img, cx, cy, 5);
      const spot = this.color.usable ? this.color.find(img, r, { x: cx, y: cy, reach: r * 1.5 }) : null;
      const at = spot ?? { x: cx, y: cy };
      this.taughtSize = r / SMALL / metre;
      this.tracker.reset();
      this.scout.reset();
      candidates.push({ x: at.x / SMALL, y: at.y / SMALL, r: r / SMALL, score: 1, certain: true });
    }

    const floor = floorOf(pose, metre);
    const p = this.tracker.predict(t, metre, floor);
    const head = headOf(pose, aspect, metre);
    const onBody = bodyOf(pose, aspect, metre);
    /** Found where it was by its colours or its look alone, which may be whatever is behind the ball. */
    let byLook = false;
    if (p && !candidates.length) {
      /** Once the place behind it shows again, it has left, however much that place looks like a ball. */
      const bare = (at: { x: number; y: number; r: number }, ms: number) => {
        const v = this.vacated;
        if (v && t - v.t < ms && Math.hypot(at.x - v.x, at.y - v.y) < at.r * 0.7) return true;
        // A rolling ball soon shows another side, one at rest doesn't.
        const fresh = t - this.patchAt < (this.tracker.still ? 900 : 200);
        if (!fresh || this.stirred(at) < 0.35 || !this.patch.changed(img, at.x * SMALL, at.y * SMALL)) return false;
        this.vacated = { t, x: at.x, y: at.y };
        return true;
      };
      const still = (at: BallCandidate | null) => (at && !bare(at, 400) ? at : null);
      // Everything changed just where it lay still: that isn't the ball moving, that is it gone.
      const left = this.tracker.still && this.stirred(p) > 0.6;
      const gone = (at: BallCandidate) => Math.hypot(at.x - p.x, at.y - p.y) < p.r * 0.7 && (left || (p.speed < 0.8 && bare(at, 150)));
      // In mid-air with nothing around, it stays on its path. Give it a moment before believing otherwise: walls exist.
      const hittable = p.speed < 1.2 || t - this.seenAt > 110 || p.y + p.r > (floor ?? 1) - 0.1 * metre || onBody(p.x, p.y, p.r + 0.15 * metre);
      if (this.color.usable) {
        // On its path first. Failing that, a slow ball may be where it was; a fast one is hidden or blurred.
        let spot = moved && this.byColor(img, p, Math.max(p.near, p.r), moved);
        if (!spot && moved && !p.outside) {
          // A slow ball still covers part of where it just was, so only some of it counts as moved.
          const whole = this.byColor(img, p, Math.max(p.near, p.r));
          if (whole && this.stirred(whole) > 0.35) spot = still(whole);
        }
        if (!spot && !p.outside && (p.speed < 1.2 || !moved)) {
          spot = still(this.byColor(img, p, p.r * 1.5));
          byLook = spot !== null;
        }
        if (spot && !gone(spot)) candidates.push(spot);
        else if (moved && hittable) {
          const wide = this.byColor(img, p, Math.max(p.reach, p.r * 3), moved);
          // Hair and skin move too, and a head is as round as a ball.
          if (wide && !gone(wide)) candidates.push(head && Math.hypot(wide.x - head.x, wide.y - head.y) < head.r ? { ...wide, score: wide.score * 0.5 } : onBody(wide.x, wide.y) ? { ...wide, score: wide.score * 0.75 } : wide);
        }
      }
      if (!candidates.length && !p.outside && t - this.seenAt < 120 && t - this.patchAt < 700) {
        const spot = this.patch.find(img, { x: p.x * SMALL, y: p.y * SMALL, reach: Math.max(p.near, p.r * 0.7) * SMALL });
        const at = still(spot && { x: spot.x / SMALL, y: spot.y / SMALL, r: p.r, score: spot.score });
        if (at && !gone(at)) {
          byLook = true;
          candidates.push(at);
        }
      }
      if (moved && p.speed > 0.8) {
        // Too blurred for its colours, or they are the same as what's behind it: anything ball-sized on its path will do.
        const r = Math.max(2, p.r * SMALL);
        const [spot] = findMoved(moved, w, SMALL, r, { x: p.x * SMALL, y: p.y * SMALL, reach: Math.max(p.near, p.r) * SMALL });
        const at = spot && { x: spot.x / SMALL, y: spot.y / SMALL, r: p.r, score: spot.score * 0.35, vague: true };
        const known = at && candidates.some((c) => Math.hypot(c.x - p.x, c.y - p.y) <= p.near);
        if (at && !known && !onBody(at.x, at.y)) {
          candidates.push(at);
        }
      }
      if (moved && hittable && !candidates.some((c) => Math.hypot(c.x - p.x, c.y - p.y) <= p.near)) {
        // Kicked so hard that it's a smear. The follower wants to see it twice.
        const r = Math.max(2, p.r * SMALL);
        for (const s of findMoved(moved, w, SMALL, r, { x: p.x * SMALL, y: p.y * SMALL, reach: p.reach * SMALL }, 3)) {
          const at = { x: s.x / SMALL, y: s.y / SMALL, r: p.r, score: s.score * 0.35, vague: true };
          if (!onBody(at.x, at.y) && !gone(at)) candidates.push(at);
        }
      }
    }

    if (!p && !candidates.length && this.scanned) {
      // A scanned ball is known by its colours alone, also lying still: look everywhere for it.
      const r = Math.max(2, (this.taughtSize ?? this.size ?? USUAL_RADIUS) * metre * SMALL);
      for (const s of this.color.findAll(img, r, undefined, null, 2)) {
        const at = { x: s.x / SMALL, y: s.y / SMALL, r: r / SMALL, score: s.score };
        // A shirt in the ball's colours is on the body; a ball usually isn't.
        if (s.score > 0.55 && !(head && Math.hypot(at.x - head.x, at.y - head.y) < head.r)) candidates.push(onBody(at.x, at.y) ? { ...at, score: at.score * 0.6 } : at);
      }
    }

    // Every frame while searching or when colour can't help, now and then to stay honest otherwise.
    /** Only motion says it's there: not enough to keep the detector away. */
    const vague = candidates.length > 0 && candidates.every((c) => c.vague);
    const placed = candidates.length > 0 && !vague;
    const lost = !this.tracker.locked || t - this.seenAt > 130;
    const idle = lost || (!this.taughtSize && !this.scanned && this.tracker.still);
    const scouted = idle ? this.explore(img, moved, t, floor, onBody) : null;
    if (!idle) this.scout.reset();
    const every = (placed && !byLook ? 2 : 1) * (this.detectMs > 45 ? 3 : this.detectMs > 20 ? 2 : 1);
    let found: BallCandidate[] = [];
    let looked = false;
    if (this.detector && (this.frame % every === 0 || (scouted && this.frame % 2 === 0 && this.detectMs < 45))) {
      looked = true;
      const turn = this.look++;
      // Something is flying about: look there first, but not only there, as it may be a hand.
      const target = scouted && turn % 3 !== 2 ? this.scout.predict(t, metre, floor) : null;
      // If it isn't where we think, every other look goes wider.
      found = this.detect(video, aspect, pose, target ?? (this.misses % 2 === 0 ? p : null), turn).filter((c) => this.tracker.locked || !head || Math.hypot(c.x - head.x, c.y - head.y) > head.r);
      if (scouted) {
        const ball = found.find((c) => Math.hypot(c.x - scouted.x, c.y - scouted.y) < Math.max(c.r, scouted.r) * 1.3);
        if (ball && ball.score > 0.25) this.scoutAgreedAt = t;
      }
      // A ball that flew a moment ago can't be one that was there all along: that's another ball, lying around.
      const arrived = (c: BallCandidate) => this.stirred(c) > 0.15 || this.coverAt(c) > 0.3;
      if (p && p.speed > 0.8) found = found.filter((c) => Math.hypot(c.x - p.x, c.y - p.y) <= p.near || Math.hypot(c.x - this.at.x, c.y - this.at.y) < p.r * 2 || arrived(c));
      // While waiting for it to come back, the detector may see it somewhere we never expected.
      const back = p && t - this.seenAt > 200 ? found.find((c) => c.score > 0.4 && Math.hypot(c.x - p.x, c.y - p.y) > p.reach && (arrived(c) || t - this.seenAt > 900)) : undefined;
      this.elsewhere = back ? this.elsewhere + 1 : 0;
      if (back && this.elsewhere >= 2) this.tracker.reset();
      let agreed = false;
      for (const c of found) {
        if (!placed) {
          const fine = this.color.usable ? this.byColor(img, c, c.r) : null;
          // Of several balls, the one in play.
          candidates.push({ ...c, ...(fine && { x: fine.x, y: fine.y }), score: c.score + (p ? 0 : 0.5 * this.stirred(c)) });
          continue;
        }
        // Colour already places it well, and mixing two methods makes the path jump. Only use this to correct a wrong lock.
        const same = candidates.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < Math.max(o.r, c.r) * 1.2);
        if (same) {
          agreed = true;
          this.confirmedAt = t;
          this.learn(img, c, t);
          if (byLook && !this.color.usable) candidates[0] = { ...candidates[0], x: c.x, y: c.y };
          byLook = false;
        } else if (!target && !this.taughtSize && !this.scanned && c.score > 0.35 && !found.some((o) => o !== c && o.score > c.score)) {
          // The detector knows a ball when it sees one; colour only knows something similar.
          if (p && Math.hypot(c.x - p.x, c.y - p.y) > p.reach) {
            // Two balls, perhaps. The one that flies about is the one being played with.
            if (this.misses < 2 || t - this.confirmedAt < 700) continue;
            this.tracker.reset();
          }
          candidates.length = 0;
          candidates.push(c);
          agreed = true;
          this.confirmedAt = t;
        }
      }
      if (!target) this.misses = agreed || !placed ? 0 : this.misses + 1;
    }

    // What the scout follows is the ball once the detector says so, or once it flew like the ball we already know.
    if (scouted && this.scout.locked) {
      const way = this.scout.travelled(t, metre, 400) ?? 0;
      const known = this.color.usable && this.color.match(img, scouted.x * SMALL, scouted.y * SMALL, scouted.r * SMALL) > 0.55;
      const sure = t - this.scoutAgreedAt < 500 && (lost || way > 0.35);
      // In the dark the detector may never say so. Then only a good long flight will do.
      const flies = this.scout.ballistic(metre) && (known && this.size ? way > 0.35 : way > 0.5 && this.size === null);
      if (sure || flies) {
        [this.tracker, this.scout] = [this.scout, this.tracker];
        this.scout.reset();
        this.confirmedAt = t;
        this.misses = 0;
        if (flies) this.learn(img, { ...scouted, score: 0.5 }, t);
        this.remember(img, scouted, t);
        return scouted;
      }
    }

    const fix = this.tracker.update(candidates, t, metre, floor);
    if (!this.tracker.locked) this.confirmedAt = t;
    else if (fix) {
      const match = looked && !placed && found.find((c) => Math.hypot(c.x - fix.x, c.y - fix.y) < c.r);
      if (match) {
        this.confirmedAt = t;
        this.learn(img, match, t);
      }
      // Colour can settle on a lamp or a shirt, and those don't fly. If nothing says it's a ball, let go and search again.
      if (this.detector && !this.taughtSize && !this.scanned && t - this.confirmedAt > 900) {
        if (this.tracker.ballistic(metre)) this.confirmedAt = t - 400;
        else {
          this.tracker.reset();
          return null;
        }
      }
      // Only motion says so: it may be a blur, so keep the last good look.
      // And a look can't vouch for itself, or it would slowly turn into whatever is behind the ball.
      if (!byLook && (looked || !vague)) this.remember(img, fix, t);
      else {
        this.seenAt = t;
        this.at = { x: fix.x, y: fix.y };
      }
    }
    return fix;
  }

  /** Keeps the scout on something ball-sized that moves, by colour if we know the ball, otherwise on motion alone. */
  private explore(img: Pixels, moved: Uint8Array | null, t: number, floor: number | undefined, onBody: (x: number, y: number) => boolean): BallFix | null {
    if (!moved) return null;
    const metre = this.metre || 0.4;
    const r = (this.taughtSize ?? this.size ?? USUAL_RADIUS) * metre;
    const small = Math.max(2, r * SMALL);
    const p = this.scout.predict(t, metre, floor);
    const near = p ? { x: p.x * SMALL, y: p.y * SMALL, reach: Math.max(p.reach, p.r * 3) * SMALL } : undefined;
    const spots = this.color.usable ? this.color.findAll(img, small, near, moved, 3) : [];
    if (!spots.length) spots.push(...findMoved(moved, img.width, img.height, small, near, 4).map((s) => ({ ...s, score: s.score * 0.4 })).filter((s) => !onBody(s.x / SMALL, s.y / SMALL)));
    return this.scout.update(spots.map((s) => ({ x: s.x / SMALL, y: s.y / SMALL, r, score: s.score })), t, metre, floor);
  }

  private remember(img: Pixels, fix: BallFix, t: number) {
    this.seenAt = t;
    this.at = { x: fix.x, y: fix.y };
    this.patchAt = t;
    this.patch.forget();
    this.patch.remember(img, fix.x * SMALL, fix.y * SMALL, fix.r * SMALL);
  }

  private coverAt(c: { x: number; y: number; r: number }) {
    return this.scene.share(this.scene.covered, c.x * SMALL, c.y * SMALL, c.r * SMALL * 0.8);
  }

  /** 0..1: how much of this spot moved just now. */
  private stirred(c: { x: number; y: number; r: number }): number {
    return this.scene.share(this.scene.moved, c.x * SMALL, c.y * SMALL, c.r * SMALL);
  }

  private learn(img: Pixels, c: BallCandidate, t: number) {
    if (c.score < (this.tracker.ballistic(this.metre || 0.4) ? 0.25 : 0.4) || t - this.learnedAt < 150) return;
    this.learnedAt = t;
    const size = c.r / (this.metre || 0.4);
    this.size = this.size === null ? size : this.size + (size - this.size) * 0.1;
    this.color.learn(img, c.x * SMALL, c.y * SMALL, c.r * SMALL, this.taughtSize || this.scanned ? 0.05 : 0.15);
  }

  /** Everything here is in picture heights. */
  private byColor(img: Pixels, at: { x: number; y: number; r: number }, reach: number, moved?: Uint8Array | null): BallCandidate | null {
    const spot = this.color.find(img, Math.max(2, at.r * SMALL), { x: at.x * SMALL, y: at.y * SMALL, reach: reach * SMALL }, moved);
    return spot && { x: spot.x / SMALL, y: spot.y / SMALL, r: at.r, score: spot.score };
  }

  /** Runs the detector on one square of the picture, so a small ball isn't shrunk away. */
  private detect(video: Picture, aspect: number, pose: PoseFrame | null, p: { x: number; y: number; r: number; reach: number } | null, turn: number): BallCandidate[] {
    let side = Math.min(1, aspect);
    let cx = aspect / 2;
    let cy = 0.5;
    if (p) {
      side = Math.min(side, Math.max(0.35, p.r * 8, p.reach * 2));
      cx = p.x;
      cy = p.y;
    } else {
      // Searching: take turns between the feet, the hands and everything.
      const ids = [[L.lAnkle, L.rAnkle], [L.lWrist, L.rWrist], null][turn % 3];
      if (ids && pose && ids.every((i) => visible(pose.image[i], 0.3))) {
        cx = ((pose.image[ids[0]].x + pose.image[ids[1]].x) / 2) * aspect;
        cy = (pose.image[ids[0]].y + pose.image[ids[1]].y) / 2;
        side = Math.min(side, 1.3 * (this.metre || 0.4));
      }
    }
    const x0 = Math.max(0, Math.min(aspect - side, cx - side / 2));
    const y0 = Math.max(0, Math.min(1 - side, cy - side / 2));
    const px = sizeOf(video).h;
    const ctx = this.crop.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(video, x0 * px, y0 * px, side * px, side * px, 0, 0, CROP, CROP);
    if (this.scene.brightness < 75) {
      // A dim room: lift the picture, as the detector learned from daylight.
      const lift = Math.min(3, 110 / Math.max(20, this.scene.brightness));
      const v = Math.round(255 * (1 - 1 / lift));
      ctx.globalCompositeOperation = 'color-dodge';
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, 0, CROP, CROP);
      ctx.globalCompositeOperation = 'source-over';
    }
    const start = performance.now();
    this.lastStamp = Math.max(this.lastStamp + 1, start);
    const { detections } = this.detector!.detectForVideo(this.crop, this.lastStamp);
    this.detectMs += (performance.now() - start - this.detectMs) * 0.1;

    const k = side / CROP;
    const out: BallCandidate[] = [];
    for (const d of detections) {
      const b = d.boundingBox;
      const c = d.categories[0];
      if (!b || !c) continue;
      const round = b.width / b.height;
      if (round < 0.5 || round > 2) continue; // Blur stretches a ball, but not this much.
      out.push({
        x: x0 + (b.originX + b.width / 2) * k,
        y: y0 + (b.originY + b.height / 2) * k,
        // Blur makes the box longer one way, so the shorter side is closer to the truth.
        r: (Math.min(b.width, b.height) * 0.75 + Math.max(b.width, b.height) * 0.25) * 0.5 * k,
        score: LOOKALIKES.includes(c.categoryName) ? c.score * 0.6 : c.score,
      });
    }
    return out;
  }
}

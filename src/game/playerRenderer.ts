import { Attacker, Goalkeeper, KitStyle, PlayerAppearance, PlayerBuild } from './types';

function buildMultipliers(build: PlayerBuild): {
  shoulder: number;
  waist: number;
  hip: number;
  arm: number;
  thigh: number;
  calf: number;
} {
  switch (build) {
    case 'slender':
      return { shoulder: 0.92, waist: 0.88, hip: 0.92, arm: 0.88, thigh: 0.9, calf: 0.9 };
    case 'broad':
      return { shoulder: 1.07, waist: 1.0, hip: 1.03, arm: 1.05, thigh: 1.07, calf: 1.05 };
    case 'towering':
      return { shoulder: 1.09, waist: 1.02, hip: 1.03, arm: 1.06, thigh: 1.06, calf: 1.04 };
    default:
      return { shoulder: 1.0, waist: 0.96, hip: 0.98, arm: 1.0, thigh: 1.0, calf: 1.0 };
  }
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Guaranteed solid, zero-hole, anatomically tapered limb using convex quad + filled end caps!
// Never uses self-intersecting atan2 arcs.
function drawSolidSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r1: number,
  r2: number,
  color: string,
  addShading = true
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.max(0.001, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;

  // Main solid convex tapered shaft
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
  ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
  ctx.lineTo(x2 - nx * r2, y2 - ny * r2);
  ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
  ctx.closePath();
  ctx.fill();

  // Solid rounded joint caps (eliminates any gaps or seams at knees/elbows/shoulders!)
  ctx.beginPath();
  ctx.arc(x1, y1, r1, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x2, y2, r2, 0, Math.PI * 2);
  ctx.fill();

  // Subtle cylindrical 3D lighting across the limb (sun from upper-left)
  if (addShading) {
    const midX = (x1 + x2) * 0.5;
    const midY = (y1 + y2) * 0.5;
    const rAvg = (r1 + r2) * 0.5;
    const g = ctx.createLinearGradient(
      midX - nx * rAvg,
      midY - ny * rAvg,
      midX + nx * rAvg,
      midY + ny * rAvg
    );
    g.addColorStop(0, 'rgba(255, 255, 240, 0.16)');
    g.addColorStop(0.42, 'rgba(255, 255, 255, 0.02)');
    g.addColorStop(0.75, 'rgba(0, 0, 0, 0.1)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0.24)');

    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
    ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
    ctx.lineTo(x2 - nx * r2, y2 - ny * r2);
    ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

// Fill realistic shaded club kit pattern clipped inside torso path
function fillKitPattern(
  ctx: CanvasRenderingContext2D,
  kit: KitStyle,
  halfW: number,
  topY: number,
  botY: number
): void {
  const w = halfW * 2;
  const h = botY - topY;
  ctx.fillStyle = kit.primary;
  ctx.fillRect(-halfW - 4, topY - 4, w + 8, h + 8);

  if (kit.pattern === 'stripes') {
    ctx.fillStyle = kit.secondary;
    const stripeW = w / 5;
    ctx.fillRect(-halfW + stripeW * 0.45, topY - 2, stripeW * 0.9, h + 4);
    ctx.fillRect(-stripeW * 0.45, topY - 2, stripeW * 0.9, h + 4);
    ctx.fillRect(halfW - stripeW * 1.35, topY - 2, stripeW * 0.9, h + 4);
  } else if (kit.pattern === 'halves') {
    ctx.fillStyle = kit.secondary;
    ctx.fillRect(0, topY - 2, halfW + 4, h + 4);
  } else if (kit.pattern === 'sash') {
    ctx.fillStyle = kit.secondary;
    ctx.beginPath();
    ctx.moveTo(-halfW * 0.85, botY + 2);
    ctx.lineTo(-halfW * 0.2, botY + 2);
    ctx.lineTo(halfW * 0.85, topY - 2);
    ctx.lineTo(halfW * 0.2, topY - 2);
    ctx.closePath();
    ctx.fill();
  } else if (kit.pattern === 'chevron') {
    ctx.fillStyle = kit.secondary;
    ctx.beginPath();
    ctx.moveTo(-halfW - 2, topY + h * 0.22);
    ctx.lineTo(0, topY + h * 0.44);
    ctx.lineTo(halfW + 2, topY + h * 0.22);
    ctx.lineTo(halfW + 2, topY + h * 0.36);
    ctx.lineTo(0, topY + h * 0.58);
    ctx.lineTo(-halfW - 2, topY + h * 0.36);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle vertical fabric lighting (shoulder sunlight + waist tuck shadow)
  const vShade = ctx.createLinearGradient(0, topY, 0, botY);
  vShade.addColorStop(0, 'rgba(255, 255, 240, 0.14)');
  vShade.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
  vShade.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = vShade;
  ctx.fillRect(-halfW - 4, topY - 4, w + 8, h + 8);

  // Realistic cylindrical side shading (sun from upper-left)
  const hShade = ctx.createLinearGradient(-halfW, 0, halfW, 0);
  hShade.addColorStop(0, 'rgba(255, 255, 240, 0.16)');
  hShade.addColorStop(0.32, 'rgba(255, 255, 255, 0.02)');
  hShade.addColorStop(0.72, 'rgba(0, 0, 0, 0.08)');
  hShade.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = hShade;
  ctx.fillRect(-halfW - 4, topY - 4, w + 8, h + 8);

  // Subtle natural cloth drape creases near lower back
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.1)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-halfW * 0.45, botY - h * 0.18);
  ctx.quadraticCurveTo(0, botY - h * 0.1, halfW * 0.42, botY - h * 0.19);
  ctx.moveTo(-halfW * 0.3, botY - h * 0.07);
  ctx.quadraticCurveTo(0, botY - h * 0.02, halfW * 0.32, botY - h * 0.08);
  ctx.stroke();
}

// Natural realistic hair rendering with smooth volume, fade gradient, and strand highlights
function drawHair(
  ctx: CanvasRenderingContext2D,
  headY: number,
  hr: number,
  appearance: PlayerAppearance,
  hairColor: string,
  view: 'back' | 'front'
): void {
  const { hairStyle, hairHighlight } = appearance;
  ctx.save();

  if (hairStyle === 'buzzFade') {
    const fade = ctx.createLinearGradient(0, headY - hr, 0, headY + hr * 0.25);
    fade.addColorStop(0, hairColor);
    fade.addColorStop(0.72, hairColor);
    fade.addColorStop(1, 'rgba(20, 15, 12, 0.0)');
    ctx.fillStyle = fade;
    ctx.beginPath();
    if (view === 'back') {
      ctx.ellipse(0, headY - hr * 0.22, hr * 0.94, hr * 0.84, 0, Math.PI * 0.9, Math.PI * 2.1);
      ctx.lineTo(hr * 0.84, headY + hr * 0.24);
      ctx.lineTo(-hr * 0.84, headY + hr * 0.24);
    } else {
      ctx.ellipse(0, headY - hr * 0.3, hr * 0.94, hr * 0.68, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(hr * 0.9, headY - hr * 0.18);
      ctx.quadraticCurveTo(0, headY - hr * 0.4, -hr * 0.9, headY - hr * 0.18);
    }
    ctx.closePath();
    ctx.fill();
  } else if (hairStyle === 'curlyFade' || hairStyle === 'yamalCurls') {
    // Smooth low taper fade base
    const fade = ctx.createLinearGradient(0, headY - hr * 0.3, 0, headY + hr * 0.32);
    fade.addColorStop(0, hairColor);
    fade.addColorStop(1, 'rgba(20,16,14,0)');
    ctx.fillStyle = fade;
    ctx.beginPath();
    ctx.ellipse(0, headY - hr * 0.05, hr * 0.94, hr * 0.72, 0, Math.PI * 0.9, Math.PI * 2.1);
    ctx.lineTo(hr * 0.82, headY + hr * 0.32);
    ctx.lineTo(-hr * 0.82, headY + hr * 0.32);
    ctx.closePath();
    ctx.fill();

    // Soft layered curly crown silhouette
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.ellipse(0, headY - hr * 0.44, hr * 0.92, hr * 0.64, 0, 0, Math.PI * 2);
    ctx.fill();

    const curls = 12;
    for (let i = 0; i < curls; i++) {
      const a = Math.PI * (0.94 + (i / (curls - 1)) * 1.12);
      const r = hr * (0.76 + (i % 2) * 0.12);
      const cx = Math.cos(a) * r;
      const cy = headY - hr * 0.28 + Math.sin(a) * hr * 0.58;
      ctx.fillStyle =
        hairStyle === 'yamalCurls' && hairHighlight && i % 3 === 1
          ? hairHighlight
          : hairColor;
      ctx.beginPath();
      ctx.arc(cx, cy, hr * (0.25 + (i % 2) * 0.05), 0, Math.PI * 2);
      ctx.fill();
    }
    if (hairStyle === 'yamalCurls' && hairHighlight) {
      ctx.fillStyle = hairHighlight;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.arc(i * hr * 0.28, headY - hr * 0.68 + Math.abs(i) * hr * 0.07, hr * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (hairStyle === 'blondeBun') {
    // Rich golden blonde hair gradient swept cleanly into a realistic low ponytail/bun (Erling Haaland)
    const hairGrad = ctx.createLinearGradient(-hr, headY - hr, hr, headY + hr * 0.5);
    hairGrad.addColorStop(0, hairHighlight ?? '#F4E3B2');
    hairGrad.addColorStop(0.5, hairColor);
    hairGrad.addColorStop(1, '#9E7E43');
    ctx.fillStyle = hairGrad;

    ctx.beginPath();
    ctx.ellipse(0, headY - hr * 0.24, hr * 0.98, hr * 0.86, 0, Math.PI * 0.84, Math.PI * 2.16);
    ctx.lineTo(hr * 0.88, headY + hr * 0.24);
    ctx.quadraticCurveTo(0, headY + hr * 0.42, -hr * 0.88, headY + hr * 0.24);
    ctx.closePath();
    ctx.fill();

    // Subtle natural brushed hair strands converging toward the hair tie
    ctx.strokeStyle = 'rgba(130, 100, 48, 0.35)';
    ctx.lineWidth = Math.max(0.9, hr * 0.06);
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(i * hr * 0.25, headY - hr * 0.88 + Math.abs(i) * hr * 0.09);
      ctx.quadraticCurveTo(i * hr * 0.12, headY - hr * 0.3, 0, headY + hr * 0.06);
      ctx.stroke();
    }

    if (view === 'back') {
      // Dark hairband
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.ellipse(0, headY + hr * 0.08, hr * 0.25, hr * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();

      // Natural golden blonde bun/knot with depth shading
      const bunGrad = ctx.createRadialGradient(-hr * 0.1, headY + hr * 0.18, hr * 0.05, 0, headY + hr * 0.24, hr * 0.34);
      bunGrad.addColorStop(0, hairHighlight ?? '#F7EBC4');
      bunGrad.addColorStop(0.65, hairColor);
      bunGrad.addColorStop(1, '#9E7D41');
      ctx.fillStyle = bunGrad;
      ctx.beginPath();
      ctx.ellipse(0, headY + hr * 0.24, hr * 0.33, hr * 0.31, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 90, 38, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else if (hairStyle === 'frenchCrop') {
    const fade = ctx.createLinearGradient(0, headY - hr * 0.2, 0, headY + hr * 0.25);
    fade.addColorStop(0, hairColor);
    fade.addColorStop(1, 'rgba(100,80,55,0)');
    ctx.fillStyle = fade;
    ctx.beginPath();
    ctx.ellipse(0, headY, hr * 0.94, hr * 0.72, 0, Math.PI * 0.9, Math.PI * 2.1);
    ctx.lineTo(hr * 0.85, headY + hr * 0.24);
    ctx.lineTo(-hr * 0.85, headY + hr * 0.24);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.roundRect(-hr * 0.88, headY - hr * 1.04, hr * 1.76, hr * 0.86, hr * 0.3);
    ctx.fill();
  } else if (hairStyle === 'flow') {
    const grad = ctx.createLinearGradient(-hr, headY - hr, hr, headY + hr * 0.3);
    grad.addColorStop(0, '#7C5A3B');
    grad.addColorStop(0.55, hairColor);
    grad.addColorStop(1, '#362415');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, headY - hr * 0.28, hr * 1.02, hr * 0.82, 0, Math.PI * 0.8, Math.PI * 2.2);
    ctx.lineTo(hr * 0.94, headY + hr * 0.2);
    ctx.quadraticCurveTo(0, headY + hr * 0.28, -hr * 0.94, headY + hr * 0.2);
    ctx.closePath();
    ctx.fill();
  } else {
    const grad = ctx.createLinearGradient(-hr, headY - hr, hr, headY + hr * 0.3);
    grad.addColorStop(0, 'rgba(255,255,255,0.16)');
    grad.addColorStop(0.35, hairColor);
    grad.addColorStop(1, hairColor);
    ctx.fillStyle = grad;
    ctx.beginPath();
    if (view === 'back') {
      ctx.ellipse(0, headY - hr * 0.22, hr * 0.96, hr * 0.84, 0, Math.PI * 0.88, Math.PI * 2.12);
      ctx.lineTo(hr * 0.84, headY + hr * 0.24);
      ctx.quadraticCurveTo(0, headY + hr * 0.08, -hr * 0.84, headY + hr * 0.24);
    } else {
      ctx.ellipse(0, headY - hr * 0.34, hr * 0.98, hr * 0.74, -0.04, Math.PI * 0.92, Math.PI * 2.08);
      ctx.quadraticCurveTo(hr * 0.32, headY - hr * 0.64, -hr * 0.92, headY - hr * 0.22);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = hairColor;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

// Sculpted athletic football boot planted solidly on the grass
function drawBoot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  primary: string,
  accent: string,
  flip = 1
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip, 1);

  // Crisp grass contact shadow directly under sole
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(s * 0.015, s * 0.014, s * 0.115, s * 0.028, 0, 0, Math.PI * 2);
  ctx.fill();

  // Boot body
  ctx.fillStyle = primary;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-s * 0.068, -s * 0.038);
  ctx.lineTo(s * 0.025, -s * 0.042);
  ctx.quadraticCurveTo(s * 0.115, -s * 0.018, s * 0.108, s * 0.012);
  ctx.lineTo(-s * 0.072, s * 0.012);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle boot highlight/stripe
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.2, s * 0.016);
  ctx.beginPath();
  ctx.moveTo(-s * 0.03, -s * 0.01);
  ctx.lineTo(s * 0.062, -s * 0.018);
  ctx.stroke();

  ctx.restore();
}

// ===================== REALISTIC FOREGROUND ATTACKER (BACK VIEW) =====================

export function drawRealisticAttacker(
  ctx: CanvasRenderingContext2D,
  attacker: Attacker,
  screenX: number,
  screenY: number,
  baseScale: number,
  stride: number,
  kickSwing: number,
  bodyTilt: number
): void {
  const heightFactor = attacker.appearance.heightM / 1.84;
  const s = baseScale * 0.94 * heightFactor;
  const b = buildMultipliers(attacker.appearance.build);
  const kit = attacker.kit;
  const surname = attacker.name.split(' ').slice(-1)[0].toUpperCase();

  // Soft feathered sunlit afternoon shadow cast behind/right of attacker
  ctx.save();
  const shadX = screenX + s * 0.14;
  const shadY = screenY + s * 0.01;
  const shadRx = s * 0.48 * b.shoulder;
  const shadRy = s * 0.09;
  const shadGrad = ctx.createRadialGradient(shadX, shadY, shadRx * 0.14, shadX, shadY, shadRx);
  shadGrad.addColorStop(0, 'rgba(8, 24, 6, 0.4)');
  shadGrad.addColorStop(0.65, 'rgba(8, 24, 6, 0.22)');
  shadGrad.addColorStop(1, 'rgba(8, 24, 6, 0)');
  ctx.fillStyle = shadGrad;
  ctx.beginPath();
  ctx.ellipse(shadX, shadY, shadRx, shadRy, 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(screenX, screenY);
  ctx.rotate(bodyTilt);

  // Subtle leg stride & follow-through offset matched to preferred foot
  const leftIsKick = attacker.foot === 'Left';
  const leftKickLift = leftIsKick ? kickSwing * s * 0.24 : 0;
  const rightKickLift = !leftIsKick ? kickSwing * s * 0.24 : 0;
  const lStride = -stride * s * 0.08 - leftKickLift;
  const rStride = stride * s * 0.08 - rightKickLift;

  const hipX = s * 0.132 * b.hip;
  const kneeY = -s * 0.46;
  const ankleY = -s * 0.042;

  // === LEGS (100% solid quads, knees, curved calves, socks & boots) ===
  // Left leg
  drawSolidSegment(ctx, -hipX, -s * 0.86, -hipX - s * 0.015, kneeY + lStride * 0.5, s * 0.092 * b.thigh, s * 0.068 * b.calf, attacker.skinTone);
  drawSolidSegment(ctx, -hipX - s * 0.015, kneeY + lStride * 0.5, -hipX - s * 0.02, ankleY + lStride, s * 0.072 * b.calf, s * 0.046, attacker.skinTone);
  // Left knee-high club sock
  drawSolidSegment(ctx, -hipX - s * 0.017, kneeY + s * 0.06 + lStride * 0.55, -hipX - s * 0.02, ankleY + lStride, s * 0.075 * b.calf, s * 0.05, kit.socks);
  ctx.fillStyle = kit.accent;
  ctx.fillRect(-hipX - s * 0.017 - s * 0.076 * b.calf, kneeY + s * 0.04 + lStride * 0.55, s * 0.152 * b.calf, s * 0.04);

  // Right leg
  drawSolidSegment(ctx, hipX, -s * 0.86, hipX + s * 0.015, kneeY + rStride * 0.5, s * 0.092 * b.thigh, s * 0.068 * b.calf, attacker.skinTone);
  drawSolidSegment(ctx, hipX + s * 0.015, kneeY + rStride * 0.5, hipX + s * 0.02, ankleY + rStride, s * 0.072 * b.calf, s * 0.046, attacker.skinTone);
  // Right knee-high club sock
  drawSolidSegment(ctx, hipX + s * 0.017, kneeY + s * 0.06 + rStride * 0.55, hipX + s * 0.02, ankleY + rStride, s * 0.075 * b.calf, s * 0.05, kit.socks);
  ctx.fillStyle = kit.accent;
  ctx.fillRect(hipX + s * 0.017 - s * 0.076 * b.calf, kneeY + s * 0.04 + rStride * 0.55, s * 0.152 * b.calf, s * 0.04);

  // Boots planted firmly at bottom of ankles
  drawBoot(ctx, -hipX - s * 0.02, ankleY + s * 0.032 + lStride, s, attacker.appearance.bootPrimary, attacker.appearance.bootAccent, -1);
  drawBoot(ctx, hipX + s * 0.02, ankleY + s * 0.032 + rStride, s, attacker.appearance.bootPrimary, attacker.appearance.bootAccent, 1);

  // === ATHLETIC SHORTS ===
  const shortW = s * 0.252 * b.hip;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-shortW * 0.92, -s * 1.0);
  ctx.lineTo(shortW * 0.92, -s * 1.0);
  ctx.lineTo(shortW * 1.03, -s * 0.65);
  ctx.lineTo(s * 0.025, -s * 0.65);
  ctx.lineTo(0, -s * 0.77);
  ctx.lineTo(-s * 0.025, -s * 0.65);
  ctx.lineTo(-shortW * 1.03, -s * 0.65);
  ctx.closePath();
  ctx.fillStyle = kit.shorts;
  ctx.fill();
  const sGrad = ctx.createLinearGradient(-shortW, 0, shortW, 0);
  sGrad.addColorStop(0, 'rgba(255,255,240,0.14)');
  sGrad.addColorStop(0.55, 'rgba(0,0,0,0.04)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = sGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.restore();

  // === ARMS (Seamless shoulders -> biceps -> elbows -> forearms -> hands) ===
  const shX = s * 0.255 * b.shoulder;
  const shY = -s * 1.44;
  const lElbowX = -shX - s * 0.08;
  const lElbowY = -s * 1.2 + stride * s * 0.05;
  const lHandX = -shX - s * 0.095 - Math.abs(stride) * s * 0.04;
  const lHandY = -s * 0.94 + stride * s * 0.07;

  const rElbowX = shX + s * 0.08;
  const rElbowY = -s * 1.2 - stride * s * 0.05;
  const rHandX = shX + s * 0.095 + Math.abs(stride) * s * 0.04;
  const rHandY = -s * 0.94 - stride * s * 0.07;

  // Bare biceps & forearms drawn first (solid, zero holes!)
  drawSolidSegment(ctx, -shX, shY, lElbowX, lElbowY, s * 0.062 * b.arm, s * 0.048 * b.arm, attacker.skinTone);
  drawSolidSegment(ctx, lElbowX, lElbowY, lHandX, lHandY, s * 0.048 * b.arm, s * 0.036, attacker.skinTone);
  drawSolidSegment(ctx, shX, shY, rElbowX, rElbowY, s * 0.062 * b.arm, s * 0.048 * b.arm, attacker.skinTone);
  drawSolidSegment(ctx, rElbowX, rElbowY, rHandX, rHandY, s * 0.048 * b.arm, s * 0.036, attacker.skinTone);

  // Sculpted natural hands
  ctx.fillStyle = attacker.skinTone;
  ctx.beginPath();
  ctx.ellipse(lHandX, lHandY + s * 0.02, s * 0.034, s * 0.046, 0.12, 0, Math.PI * 2);
  ctx.ellipse(rHandX, rHandY + s * 0.02, s * 0.034, s * 0.046, -0.12, 0, Math.PI * 2);
  ctx.fill();

  // Short jersey sleeves smoothly draped from shoulder caps
  const lSlvX = lerpNum(-shX, lElbowX, 0.72);
  const lSlvY = lerpNum(shY, lElbowY, 0.72);
  const rSlvX = lerpNum(shX, rElbowX, 0.72);
  const rSlvY = lerpNum(shY, rElbowY, 0.72);
  drawSolidSegment(ctx, -shX + s * 0.02, shY, lSlvX, lSlvY, s * 0.09 * b.arm, s * 0.068 * b.arm, kit.primary);
  drawSolidSegment(ctx, shX - s * 0.02, shY, rSlvX, rSlvY, s * 0.09 * b.arm, s * 0.068 * b.arm, kit.primary);

  // Captain armband (left upper arm)
  if (attacker.appearance.captainArmband) {
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = s * 0.048;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(lerpNum(-shX, lElbowX, 0.62), lerpNum(shY, lElbowY, 0.62));
    ctx.lineTo(lerpNum(-shX, lElbowX, 0.76), lerpNum(shY, lElbowY, 0.76));
    ctx.stroke();
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = s * 0.014;
    ctx.beginPath();
    ctx.moveTo(lerpNum(-shX, lElbowX, 0.68), lerpNum(shY, lElbowY, 0.68));
    ctx.lineTo(lerpNum(-shX, lElbowX, 0.71), lerpNum(shY, lElbowY, 0.71));
    ctx.stroke();
  }

  // Wrist tape
  if (attacker.appearance.wristTape) {
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(lerpNum(lElbowX, lHandX, 0.8), lerpNum(lElbowY, lHandY, 0.8), s * 0.036, 0, Math.PI * 2);
    ctx.arc(lerpNum(rElbowX, rHandX, 0.8), lerpNum(rElbowY, rHandY, 0.8), s * 0.036, 0, Math.PI * 2);
    ctx.fill();
  }

  // === SCULPTED ATHLETIC TORSO (V-taper back view, smooth rounded shoulders) ===
  const chestW = s * 0.295 * b.shoulder;
  const waistW = s * 0.238 * b.waist;
  const topY = -s * 1.54;
  const botY = -s * 0.94;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-chestW * 0.42, topY - s * 0.02);
  ctx.quadraticCurveTo(0, topY + s * 0.02, chestW * 0.42, topY - s * 0.02);
  ctx.quadraticCurveTo(chestW * 0.84, topY + s * 0.02, chestW, topY + s * 0.14);
  ctx.quadraticCurveTo(chestW * 0.92, -s * 1.24, waistW, botY);
  ctx.quadraticCurveTo(0, botY + s * 0.04, -waistW, botY);
  ctx.quadraticCurveTo(-chestW * 0.92, -s * 1.24, -chestW, topY + s * 0.14);
  ctx.quadraticCurveTo(-chestW * 0.84, topY + s * 0.02, -chestW * 0.42, topY - s * 0.02);
  ctx.closePath();

  ctx.save();
  ctx.clip();
  fillKitPattern(ctx, kit, chestW, topY, botY);
  ctx.restore();

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.2)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Subtle ribbed collar trim
  ctx.strokeStyle = kit.accent;
  ctx.lineWidth = Math.max(1.8, s * 0.022);
  ctx.beginPath();
  ctx.moveTo(-chestW * 0.36, topY - s * 0.01);
  ctx.quadraticCurveTo(0, topY + s * 0.055, chestW * 0.36, topY - s * 0.01);
  ctx.stroke();

  // Player Surname across shoulders
  ctx.fillStyle = kit.numberColor;
  ctx.font = `700 ${Math.max(8, Math.round(s * 0.11))}px "Barlow Condensed", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(surname, 0, -s * 1.38);

  // Big bold squad number
  ctx.font = `800 ${Math.max(15, Math.round(s * 0.32))}px "Barlow Condensed", sans-serif`;
  ctx.fillText(String(attacker.number), 0, -s * 1.13);

  ctx.restore();

  // === NECK, EARS, HEAD & SIGNATURE HAIRSTYLE ===
  const neckW = s * 0.082 * b.waist;
  drawSolidSegment(ctx, 0, -s * 1.66, 0, -s * 1.52, neckW, neckW * 1.12, attacker.skinTone, true);

  const headY = -s * 1.75;
  const hr = s * 0.15;

  ctx.fillStyle = attacker.skinTone;
  ctx.beginPath();
  ctx.ellipse(-hr * 0.93, headY + hr * 0.04, hr * 0.15, hr * 0.24, -0.1, 0, Math.PI * 2);
  ctx.ellipse(hr * 0.93, headY + hr * 0.04, hr * 0.15, hr * 0.24, 0.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, headY, hr * 0.9, hr * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();

  const hShade = ctx.createLinearGradient(-hr, headY, hr, headY);
  hShade.addColorStop(0, 'rgba(255,255,240,0.14)');
  hShade.addColorStop(0.7, 'rgba(0,0,0,0.06)');
  hShade.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = hShade;
  ctx.fill();

  drawHair(ctx, headY, hr, attacker.appearance, attacker.hairColor, 'back');

  ctx.restore();
}

// ===================== REALISTIC GOALKEEPER (FRONT VIEW) =====================

export function drawRealisticGoalkeeper(
  ctx: CanvasRenderingContext2D,
  keeper: Goalkeeper,
  screenX: number,
  screenY: number,
  baseScale: number,
  diveAmount: number,
  diveAngle: number,
  readyStance: boolean,
  swayPhase: number
): void {
  const heightFactor = keeper.appearance.heightM / 1.92;
  const s = baseScale * 1.02 * heightFactor;
  const b = buildMultipliers(keeper.appearance.build);
  const kit = keeper.kit;

  ctx.save();
  ctx.translate(screenX, screenY - s * 0.78);
  ctx.rotate(diveAngle);

  const crouch = readyStance ? s * 0.045 : 0;
  const hipX = s * 0.13 * b.hip;
  const footX = s * (readyStance ? 0.34 : 0.24 + diveAmount * 0.15);
  const kneeX = s * (readyStance ? 0.27 : 0.19 + diveAmount * 0.09);
  const kneeY = s * 0.43;
  const ankleY = s * 0.72;

  // === ATHLETIC LEGS & HIGH SOCKS (100% solid, zero holes!) ===
  drawSolidSegment(ctx, -hipX, s * 0.22 + crouch, -kneeX, kneeY, s * 0.088 * b.thigh, s * 0.066 * b.calf, keeper.skinTone);
  drawSolidSegment(ctx, -kneeX, kneeY, -footX, ankleY, s * 0.068 * b.calf, s * 0.046, keeper.skinTone);
  drawSolidSegment(ctx, lerpNum(-kneeX, -footX, 0.12), lerpNum(kneeY, ankleY, 0.12), -footX, ankleY, s * 0.072 * b.calf, s * 0.048, kit.socks);

  drawSolidSegment(ctx, hipX, s * 0.22 + crouch, kneeX, kneeY, s * 0.088 * b.thigh, s * 0.066 * b.calf, keeper.skinTone);
  drawSolidSegment(ctx, kneeX, kneeY, footX, ankleY, s * 0.068 * b.calf, s * 0.046, keeper.skinTone);
  drawSolidSegment(ctx, lerpNum(kneeX, footX, 0.12), lerpNum(kneeY, ankleY, 0.12), footX, ankleY, s * 0.072 * b.calf, s * 0.048, kit.socks);

  drawBoot(ctx, -footX, ankleY + s * 0.032, s, keeper.appearance.bootPrimary, keeper.appearance.bootAccent, -1);
  drawBoot(ctx, footX, ankleY + s * 0.032, s, keeper.appearance.bootPrimary, keeper.appearance.bootAccent, 1);

  // === SHORTS ===
  const shortW = s * 0.245 * b.hip;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-shortW * 0.92, s * 0.08 + crouch);
  ctx.lineTo(shortW * 0.92, s * 0.08 + crouch);
  ctx.lineTo(shortW * 1.04, s * 0.36 + crouch * 0.5);
  ctx.lineTo(s * 0.025, s * 0.36 + crouch * 0.5);
  ctx.lineTo(0, s * 0.24 + crouch * 0.5);
  ctx.lineTo(-s * 0.025, s * 0.36 + crouch * 0.5);
  ctx.lineTo(-shortW * 1.04, s * 0.36 + crouch * 0.5);
  ctx.closePath();
  ctx.fillStyle = kit.shorts;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.restore();

  // === LONG-SLEEVED ARMS & PADDED GLOVES ===
  const shX = s * 0.24 * b.shoulder;
  const shY = -s * 0.26 + crouch;
  const handX = s * (readyStance ? 0.68 : 0.72 + diveAmount * 0.22);
  const handY = readyStance
    ? -s * (0.28 + Math.sin(swayPhase * 2) * 0.035)
    : -s * (0.56 + diveAmount * 0.22);

  const lElbX = lerpNum(-shX, -handX, 0.52);
  const lElbY = lerpNum(shY, handY, 0.52) + (readyStance ? s * 0.05 : 0);
  const rElbX = lerpNum(shX, handX, 0.52);
  const rElbY = lerpNum(shY, handY, 0.52) + (readyStance ? s * 0.05 : 0);

  drawSolidSegment(ctx, -shX, shY, lElbX, lElbY, s * 0.075 * b.arm, s * 0.055 * b.arm, kit.primary);
  drawSolidSegment(ctx, lElbX, lElbY, -handX, handY, s * 0.055 * b.arm, s * 0.044, kit.primary);
  drawSolidSegment(ctx, shX, shY, rElbX, rElbY, s * 0.075 * b.arm, s * 0.055 * b.arm, kit.primary);
  drawSolidSegment(ctx, rElbX, rElbY, handX, handY, s * 0.055 * b.arm, s * 0.044, kit.primary);

  if (keeper.appearance.captainArmband) {
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = s * 0.048;
    ctx.beginPath();
    ctx.moveTo(lerpNum(-shX, lElbX, 0.45), lerpNum(shY, lElbY, 0.45));
    ctx.lineTo(lerpNum(-shX, lElbX, 0.65), lerpNum(shY, lElbY, 0.65));
    ctx.stroke();
  }

  // Padded keeper gloves with clean wrist cuff
  const drawGlove = (gx: number, gy: number, dir: -1 | 1) => {
    ctx.save();
    ctx.translate(gx, gy);
    ctx.fillStyle = keeper.gloveColor;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
    ctx.lineWidth = 1;
    ctx.fillRect(-s * 0.036, -s * 0.028, s * 0.072, s * 0.056);
    ctx.beginPath();
    ctx.ellipse(dir * s * 0.028, -s * 0.015, s * 0.068, s * 0.078, dir * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  drawGlove(-handX, handY, -1);
  drawGlove(handX, handY, 1);

  // === SCULPTED GOALKEEPER TORSO ===
  const chestW = s * 0.258 * b.shoulder;
  const waistW = s * 0.21 * b.waist;
  const topY = -s * 0.35 + crouch;
  const botY = s * 0.14 + crouch;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-chestW * 0.42, topY);
  ctx.quadraticCurveTo(0, topY + s * 0.045, chestW * 0.42, topY);
  ctx.lineTo(chestW, topY + s * 0.09);
  ctx.quadraticCurveTo(chestW * 0.9, -s * 0.1 + crouch, waistW, botY);
  ctx.lineTo(-waistW, botY);
  ctx.quadraticCurveTo(-chestW * 0.9, -s * 0.1 + crouch, -chestW, topY + s * 0.09);
  ctx.closePath();

  ctx.save();
  ctx.clip();
  fillKitPattern(ctx, kit, chestW, topY, botY);
  ctx.restore();

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.fillStyle = kit.numberColor;
  ctx.font = `800 ${Math.max(9, Math.round(s * 0.155))}px "Barlow Condensed", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(keeper.number), 0, -s * 0.1 + crouch);

  ctx.restore();

  // === NECK, FACE, BEARD & HAIR ===
  drawSolidSegment(ctx, 0, -s * 0.44 + crouch, 0, -s * 0.32 + crouch, s * 0.068, s * 0.075, keeper.skinTone, true);

  const headY = -s * 0.54 + crouch;
  const hr = s * 0.142;

  ctx.fillStyle = keeper.skinTone;
  ctx.beginPath();
  ctx.ellipse(-hr * 0.92, headY + hr * 0.04, hr * 0.15, hr * 0.24, 0, 0, Math.PI * 2);
  ctx.ellipse(hr * 0.92, headY + hr * 0.04, hr * 0.15, hr * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, headY, hr * 0.86, hr * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle sunlit face contour shading matching upper-left daylight
  const fShade = ctx.createLinearGradient(-hr * 0.86, headY, hr * 0.86, headY);
  fShade.addColorStop(0, 'rgba(255, 255, 240, 0.14)');
  fShade.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
  fShade.addColorStop(1, 'rgba(0, 0, 0, 0.2)');
  ctx.fillStyle = fShade;
  ctx.beginPath();
  ctx.ellipse(0, headY, hr * 0.86, hr * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle nose bridge shadow
  ctx.strokeStyle = 'rgba(60, 30, 20, 0.22)';
  ctx.lineWidth = Math.max(0.7, hr * 0.055);
  ctx.beginPath();
  ctx.moveTo(hr * 0.04, headY + hr * 0.02);
  ctx.lineTo(hr * 0.06, headY + hr * 0.26);
  ctx.stroke();

  // Natural facial beard shading
  const beard = keeper.appearance.beardStyle;
  if (beard !== 'none') {
    ctx.save();
    ctx.fillStyle = keeper.hairColor;
    ctx.globalAlpha = beard === 'stubble' ? 0.24 : beard === 'trimmed' ? 0.58 : 0.82;
    ctx.beginPath();
    ctx.ellipse(0, headY + hr * 0.56, hr * 0.72, hr * (beard === 'full' ? 0.48 : 0.38), 0, 0, Math.PI);
    ctx.fill();
    ctx.fillRect(-hr * 0.3, headY + hr * 0.4, hr * 0.6, hr * 0.09);
    ctx.restore();
  }

  // Focused eyebrows, eyes & mouth
  ctx.strokeStyle = keeper.hairColor;
  ctx.lineWidth = Math.max(0.9, hr * 0.085);
  ctx.beginPath();
  ctx.moveTo(-hr * 0.46, headY - hr * 0.16);
  ctx.lineTo(-hr * 0.16, headY - hr * 0.13);
  ctx.moveTo(hr * 0.16, headY - hr * 0.13);
  ctx.lineTo(hr * 0.46, headY - hr * 0.16);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(-hr * 0.28, headY + hr * 0.03, Math.max(1.2, hr * 0.08), 0, Math.PI * 2);
  ctx.arc(hr * 0.28, headY + hr * 0.03, Math.max(1.2, hr * 0.08), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(70, 35, 25, 0.55)';
  ctx.lineWidth = Math.max(0.8, hr * 0.065);
  ctx.beginPath();
  ctx.moveTo(-hr * 0.18, headY + hr * 0.52);
  ctx.lineTo(hr * 0.18, headY + hr * 0.52);
  ctx.stroke();

  drawHair(ctx, headY, hr, keeper.appearance, keeper.hairColor, 'front');

  ctx.restore();
}

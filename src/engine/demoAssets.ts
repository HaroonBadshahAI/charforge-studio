// Procedural built-in demo assets (zero external network fetches, zero copyright issues, instant try-it-now)
import { makeCanvas, getCtx } from './imageTools';

export const SVG_EXAMPLES: Record<string, string> = {
  Hero: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">
  <rect width="600" height="800" fill="#00ff00"/>
  <!-- Hair back -->
  <ellipse cx="300" cy="128" rx="68" ry="72" fill="#2b2118"/>
  <!-- Neck -->
  <rect x="282" y="180" width="36" height="44" rx="12" fill="#f5c6a5"/>
  <!-- Left & Right Arms (A-pose 45 deg) -->
  <path d="M242 224 L132 390 L166 412 L260 264 Z" fill="#2563eb"/>
  <path d="M358 224 L468 390 L434 412 L340 264 Z" fill="#2563eb"/>
  <!-- Hands -->
  <circle cx="142" cy="410" r="22" fill="#f5c6a5"/>
  <circle cx="458" cy="410" r="22" fill="#f5c6a5"/>
  <!-- Legs -->
  <path d="M246 420 L224 692 L274 692 L292 454 Z" fill="#1e293b"/>
  <path d="M354 420 L376 692 L326 692 L308 454 Z" fill="#1e293b"/>
  <!-- Shoes -->
  <rect x="214" y="684" width="68" height="36" rx="14" fill="#d97706"/>
  <rect x="318" y="684" width="68" height="36" rx="14" fill="#d97706"/>
  <!-- Torso jacket -->
  <path d="M236 218 Q300 202 364 218 L356 430 L244 430 Z" fill="#2563eb"/>
  <!-- White inner shirt & belt -->
  <polygon points="282,216 318,216 312,400 288,400" fill="#f8fafc"/>
  <rect x="242" y="398" width="116" height="22" rx="6" fill="#0f172a"/>
  <rect x="288" y="401" width="24" height="16" rx="3" fill="#f59e0b"/>
  <!-- Head -->
  <ellipse cx="300" cy="136" rx="56" ry="62" fill="#f5c6a5"/>
  <!-- Hair bangs -->
  <path d="M242 126 Q256 70 300 68 Q344 70 358 126 Q334 98 300 104 Q266 98 242 126 Z" fill="#2b2118"/>
  <!-- Eyes & smile -->
  <ellipse cx="278" cy="138" rx="8" ry="10" fill="#1e1b18"/>
  <ellipse cx="322" cy="138" rx="8" ry="10" fill="#1e1b18"/>
  <circle cx="275" cy="134" r="3" fill="#ffffff"/>
  <circle cx="319" cy="134" r="3" fill="#ffffff"/>
  <path d="M286 168 Q300 178 314 168" fill="none" stroke="#a15c44" stroke-width="4" stroke-linecap="round"/>
</svg>`,
  House: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
  <rect width="400" height="300" fill="#16264d"/>
  <circle cx="320" cy="60" r="28" fill="#fff0b8"/>
  <rect y="230" width="400" height="70" fill="#1f5a3f"/>
  <rect x="120" y="140" width="160" height="100" fill="#e9d3ac"/>
  <path d="M100 145 L200 70 L300 145 Z" fill="#c9402f"/>
  <rect x="182" y="180" width="38" height="60" fill="#6b3f2a"/>
  <rect x="238" y="165" width="28" height="28" fill="#ffd21f"/>
</svg>`,
  Door: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
  <rect width="400" height="300" fill="#070b18"/>
  <path d="M150 260 L250 260 L340 300 L60 300 Z" fill="#ffe2a8" opacity="0.35"/>
  <rect x="150" y="50" width="100" height="210" fill="#ffe2a8"/>
  <path d="M150 50 L118 38 L118 276 L150 260 Z" fill="#26345f"/>
  <circle cx="200" cy="140" r="13" fill="#070b18"/>
  <path d="M180 162 Q200 150 220 162 L224 215 L216 262 L204 262 L200 222 L196 262 L184 262 L176 215 Z" fill="#070b18"/>
</svg>`,
  Heart: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 180">
  <path d="M100 165 C20 110 10 50 55 30 C80 20 97 40 100 55 C103 40 120 20 145 30 C190 50 180 110 100 165 Z" fill="#d42a1c"/>
</svg>`,
};

function drawCharacterView(g: CanvasRenderingContext2D, cx: number, scale: number, isBack: boolean) {
  g.save();
  g.translate(cx, 50 * scale);
  g.scale(scale, scale);

  // Hair base
  g.fillStyle = '#2c221e';
  g.beginPath();
  g.ellipse(0, 74, 56, 60, 0, 0, Math.PI * 2);
  g.fill();

  // Neck
  g.fillStyle = '#f2c1a0';
  g.beginPath();
  g.roundRect(-16, 122, 32, 36, 10);
  g.fill();

  // Arms (A-pose ~45 deg out)
  const drawArm = (dir: number) => {
    g.fillStyle = '#2563eb';
    g.beginPath();
    g.moveTo(dir * 46, 158);
    g.lineTo(dir * 160, 322);
    g.lineTo(dir * 128, 344);
    g.lineTo(dir * 38, 206);
    g.closePath();
    g.fill();

    // Cuff
    g.fillStyle = '#e2e8f0';
    g.beginPath();
    g.moveTo(dir * 145, 300);
    g.lineTo(dir * 162, 324);
    g.lineTo(dir * 130, 346);
    g.lineTo(dir * 114, 322);
    g.closePath();
    g.fill();

    // Hand
    g.fillStyle = '#f2c1a0';
    g.beginPath();
    g.ellipse(dir * 154, 348, 20, 22, dir * 0.4, 0, Math.PI * 2);
    g.fill();
  };
  drawArm(-1);
  drawArm(1);

  // Legs (clearly separated)
  const drawLeg = (dir: number) => {
    g.fillStyle = '#1e293b';
    g.beginPath();
    g.moveTo(dir * 48, 354);
    g.lineTo(dir * 68, 622);
    g.lineTo(dir * 20, 622);
    g.lineTo(dir * 8, 392);
    g.closePath();
    g.fill();

    // Knee highlight
    g.fillStyle = '#334155';
    g.beginPath();
    g.ellipse(dir * 42, 495, 16, 12, 0, 0, Math.PI * 2);
    g.fill();

    // Shoe
    g.fillStyle = '#d97706';
    g.beginPath();
    g.roundRect(dir > 0 ? 14 : -78, 616, 64, 34, 12);
    g.fill();
    g.fillStyle = '#f8fafc';
    g.fillRect(dir > 0 ? 14 : -78, 640, 64, 10);
  };
  drawLeg(-1);
  drawLeg(1);

  // Torso jacket
  g.fillStyle = '#2563eb';
  g.beginPath();
  g.moveTo(-54, 152);
  g.quadraticCurveTo(0, 138, 54, 152);
  g.lineTo(48, 368);
  g.lineTo(-48, 368);
  g.closePath();
  g.fill();

  // Jacket details (front vs back)
  if (!isBack) {
    g.fillStyle = '#f8fafc';
    g.beginPath();
    g.moveTo(-16, 152);
    g.lineTo(16, 152);
    g.lineTo(10, 340);
    g.lineTo(-10, 340);
    g.closePath();
    g.fill();

    // Belt + buckle
    g.fillStyle = '#0f172a';
    g.fillRect(-50, 336, 100, 22);
    g.fillStyle = '#f59e0b';
    g.beginPath();
    g.roundRect(-12, 339, 24, 16, 4);
    g.fill();
  } else {
    // Back hood / emblem
    g.fillStyle = '#1d4ed8';
    g.beginPath();
    g.roundRect(-34, 158, 68, 46, 16);
    g.fill();
    g.fillStyle = '#f59e0b';
    g.beginPath();
    g.arc(0, 258, 18, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0f172a';
    g.fillRect(-50, 336, 100, 22);
  }

  // Head
  if (!isBack) {
    g.fillStyle = '#f2c1a0';
    g.beginPath();
    g.ellipse(0, 82, 46, 52, 0, 0, Math.PI * 2);
    g.fill();

    // Hair bangs
    g.fillStyle = '#2c221e';
    g.beginPath();
    g.moveTo(-48, 72);
    g.quadraticCurveTo(-36, 18, 0, 18);
    g.quadraticCurveTo(36, 18, 48, 72);
    g.quadraticCurveTo(22, 48, 0, 56);
    g.quadraticCurveTo(-22, 48, -48, 72);
    g.fill();

    // Eyes
    g.fillStyle = '#18181b';
    g.beginPath();
    g.ellipse(-18, 84, 6.5, 8.5, 0, 0, Math.PI * 2);
    g.ellipse(18, 84, 6.5, 8.5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-20, 81, 2.6, 0, Math.PI * 2);
    g.arc(16, 81, 2.6, 0, Math.PI * 2);
    g.fill();

    // Blush & smile
    g.fillStyle = 'rgba(239, 68, 68, 0.22)';
    g.beginPath();
    g.ellipse(-28, 98, 7, 4, 0, 0, Math.PI * 2);
    g.ellipse(28, 98, 7, 4, 0, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = '#9a5540';
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-11, 109);
    g.quadraticCurveTo(0, 117, 11, 109);
    g.stroke();
  } else {
    // Back of head hair
    g.fillStyle = '#2c221e';
    g.beginPath();
    g.ellipse(0, 80, 52, 56, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3f312b';
    g.beginPath();
    g.ellipse(-14, 62, 16, 26, -0.3, 0, Math.PI * 2);
    g.fill();
  }

  g.restore();
}

/** Generates a crisp 1200x800 Front + Back A-pose demo character sheet on #00FF00 green screen */
export function createDemoCharacterSheet(): HTMLCanvasElement {
  const c = makeCanvas(1200, 800);
  const g = getCtx(c);
  g.fillStyle = '#00ff00';
  g.fillRect(0, 0, c.width, c.height);

  drawCharacterView(g, 310, 1.05, false);
  drawCharacterView(g, 890, 1.05, true);
  return c;
}

/** Generates separate Front, Back, and Left Side views for multi-view demo testing */
export function createDemoMultiViews(): {
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
  left: HTMLCanvasElement;
} {
  const makeSingle = (isBack: boolean) => {
    const c = makeCanvas(600, 800);
    const g = getCtx(c);
    g.fillStyle = '#00ff00';
    g.fillRect(0, 0, c.width, c.height);
    drawCharacterView(g, 300, 1.05, isBack);
    return c;
  };

  // Side profile silhouette (Left view facing right)
  const left = makeCanvas(500, 800);
  const g = getCtx(left);
  g.fillStyle = '#00ff00';
  g.fillRect(0, 0, left.width, left.height);
  g.save();
  g.translate(250, 50 * 1.05);
  g.scale(1.05, 1.05);
  // Head profile
  g.fillStyle = '#f2c1a0';
  g.beginPath();
  g.ellipse(4, 80, 44, 52, 0, 0, Math.PI * 2);
  g.fill();
  // Hair back
  g.fillStyle = '#2c221e';
  g.beginPath();
  g.ellipse(-10, 74, 46, 54, 0, Math.PI * 0.4, Math.PI * 1.85);
  g.fill();
  // Neck
  g.fillStyle = '#f2c1a0';
  g.fillRect(-14, 124, 28, 34);
  // Torso side depth (with subtle hood/backpack curve)
  g.fillStyle = '#1271c8';
  g.beginPath();
  g.roundRect(-36, 150, 74, 214, 24);
  g.fill();
  // Arm side
  g.fillStyle = '#1d4ed8';
  g.beginPath();
  g.roundRect(-16, 166, 36, 178, 16);
  g.fill();
  // Leg side
  g.fillStyle = '#1e293b';
  g.beginPath();
  g.roundRect(-24, 356, 50, 266, 16);
  g.fill();
  // Shoe extending forward
  g.fillStyle = '#fba100';
  g.beginPath();
  g.roundRect(-24, 616, 86, 34, 12);
  g.fill();
  g.restore();

  return {
    front: makeSingle(false),
    back: makeSingle(true),
    left,
  };
}

/** Generates 8 walking stick-character demo frames for the Flipbook tool */
export function createDemoFlipbookFrames(): HTMLCanvasElement[] {
  const frames: HTMLCanvasElement[] = [];
  for (let i = 0; i < 8; i++) {
    const c = makeCanvas(320, 320);
    const g = getCtx(c);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 320, 320);
    const t = (i / 8) * Math.PI * 2;
    const bob = Math.abs(Math.sin(t)) * 10;
    const legA = Math.sin(t) * 0.55;
    const armA = -Math.sin(t) * 0.5;

    g.strokeStyle = '#1e293b';
    g.lineWidth = 8;
    g.lineCap = 'round';
    g.fillStyle = '#f59e0b';

    // Ground
    g.strokeStyle = '#cbd5e1';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(40, 278);
    g.lineTo(280, 278);
    g.stroke();

    const cx = 160;
    const hipY = 182 - bob;
    const shY = 118 - bob;

    // Back leg & arm
    g.strokeStyle = '#64748b';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(cx, hipY);
    g.lineTo(cx - Math.sin(legA) * 44, hipY + 46);
    g.lineTo(cx - Math.sin(legA) * 56, 272);
    g.stroke();

    g.beginPath();
    g.moveTo(cx, shY);
    g.lineTo(cx - Math.sin(armA) * 48, shY + 52);
    g.stroke();

    // Torso
    g.strokeStyle = '#2563eb';
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(cx, shY);
    g.lineTo(cx, hipY);
    g.stroke();

    // Head
    g.fillStyle = '#f59e0b';
    g.beginPath();
    g.arc(cx, shY - 26, 20, 0, Math.PI * 2);
    g.fill();

    // Front leg & arm
    g.strokeStyle = '#0f172a';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(cx, hipY);
    g.lineTo(cx + Math.sin(legA) * 44, hipY + 46);
    g.lineTo(cx + Math.sin(legA) * 56, 272);
    g.stroke();

    g.beginPath();
    g.moveTo(cx, shY);
    g.lineTo(cx + Math.sin(armA) * 48, shY + 52);
    g.stroke();

    frames.push(c);
  }
  return frames;
}

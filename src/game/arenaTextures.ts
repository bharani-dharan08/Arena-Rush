import * as THREE from 'three';

export interface ArenaTextureSet {
  canvasAlbedo: THREE.CanvasTexture;
  canvasBump: THREE.CanvasTexture;
  canvasRoughness: THREE.CanvasTexture;
  apronAlbedo: THREE.CanvasTexture;
  jumbotronAlbedo: THREE.CanvasTexture;
  metalBump: THREE.CanvasTexture;
  gloveBump: THREE.CanvasTexture;
  gloveRoughness: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  skinBump: THREE.CanvasTexture;
  skinRoughness: THREE.CanvasTexture;
  dispose: () => void;
}

export interface FighterSkinTexturePair {
  albedo: THREE.CanvasTexture;
  dispose: () => void;
}

// Deterministic pseudo-random helper for consistent procedural grain without flicker
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function createFighterSkinAlbedo(
  baseHex: string,
  maxAnisotropy: number,
): FighterSkinTexturePair {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const baseColor = new THREE.Color(baseHex);
  const rBase = Math.round(baseColor.r * 255);
  const gBase = Math.round(baseColor.g * 255);
  const bBase = Math.round(baseColor.b * 255);

  ctx.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
  ctx.fillRect(0, 0, size, size);

  // Warm hemoglobin / subsurface micro-variation mottling so skin never looks plastic
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const coarse =
        Math.sin(x * 0.045) * Math.cos(y * 0.045) * 0.5 +
        Math.sin((x + y) * 0.025) * 0.5;
      const fine = (hash2(x, y) - 0.5) * 2;
      const warmShift = coarse * 7 + fine * 4.5;
      data[idx] = Math.max(0, Math.min(255, rBase + warmShift * 1.15));
      data[idx + 1] = Math.max(0, Math.min(255, gBase + warmShift * 0.85));
      data[idx + 2] = Math.max(0, Math.min(255, bBase + warmShift * 0.65));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle vertical anatomical depth gradient (slightly warmer/richer in recesses)
  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0, 'rgba(255, 224, 200, 0.06)');
  vGrad.addColorStop(0.45, 'rgba(180, 90, 60, 0.05)');
  vGrad.addColorStop(1, 'rgba(30, 15, 10, 0.1)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  const albedo = new THREE.CanvasTexture(canvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = Math.min(4, maxAnisotropy);

  return {
    albedo,
    dispose: () => albedo.dispose(),
  };
}

export function createArenaTextures(maxAnisotropy: number): ArenaTextureSet {
  // 1. Vegas PPV Ring Canvas Albedo (matte woven duck canvas + rosin wear + championship medallion)
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Rich championship slate-blue-charcoal canvas base (high contrast against all skin tones)
  ctx.fillStyle = '#1f2633';
  ctx.fillRect(0, 0, 1024, 1024);

  // Woven heavy duck-canvas cross-hatch fibers
  ctx.strokeStyle = 'rgba(255,255,255,0.022)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 1024; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 1024);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(1024, i);
    ctx.stroke();
  }

  // Organic rosin dust & fight-night footwork scuff marks concentrated in center ring
  for (let i = 0; i < 240; i++) {
    const a = hash2(i, 1.3) * Math.PI * 2;
    const r = Math.pow(hash2(i, 4.7), 0.7) * 340;
    const sx = 512 + Math.cos(a) * r;
    const sy = 512 + Math.sin(a) * r;
    const sr = 10 + hash2(i, 9.1) * 34;
    const scuff = ctx.createRadialGradient(sx, sy, 1, sx, sy, sr);
    const bright = hash2(i, 2.2) > 0.35;
    scuff.addColorStop(0, bright ? 'rgba(226, 232, 240, 0.045)' : 'rgba(10, 14, 22, 0.07)');
    scuff.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = scuff;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft overhead warm tungsten falloff baked gently onto canvas
  const rad = ctx.createRadialGradient(512, 512, 50, 512, 512, 540);
  rad.addColorStop(0, 'rgba(255, 236, 200, 0.14)');
  rad.addColorStop(0.55, 'rgba(255, 230, 195, 0.04)');
  rad.addColorStop(1, 'rgba(4, 6, 12, 0.48)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Outer perimeter double championship rule lines (champagne gold + crisp slate-white)
  ctx.strokeStyle = 'rgba(212, 168, 83, 0.42)';
  ctx.lineWidth = 4;
  ctx.strokeRect(52, 52, 920, 920);

  ctx.strokeStyle = 'rgba(241, 245, 249, 0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(70, 70, 884, 884);

  // Restrained corner markers (Player 1 Cyan top-left, Player 2 Violet bottom-right)
  ctx.fillStyle = 'rgba(34, 211, 238, 0.48)';
  ctx.beginPath();
  ctx.moveTo(52, 52);
  ctx.lineTo(185, 52);
  ctx.lineTo(52, 185);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(167, 139, 250, 0.48)';
  ctx.beginPath();
  ctx.moveTo(972, 972);
  ctx.lineTo(839, 972);
  ctx.lineTo(972, 839);
  ctx.closePath();
  ctx.fill();

  // Center championship PPV ring medallion
  ctx.strokeStyle = 'rgba(212, 168, 83, 0.34)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(512, 512, 178, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(512, 512, 160, 0, Math.PI * 2);
  ctx.stroke();

  // Horizontal championship rule bars flanking center emblem
  ctx.strokeStyle = 'rgba(212, 168, 83, 0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(220, 512);
  ctx.lineTo(318, 512);
  ctx.moveTo(706, 512);
  ctx.lineTo(804, 512);
  ctx.stroke();

  ctx.fillStyle = 'rgba(248, 250, 252, 0.22)';
  ctx.font = '800 48px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ARENA RUSH', 512, 498);

  ctx.fillStyle = 'rgba(212, 168, 83, 0.34)';
  ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('WORLD CHAMPIONSHIP BOXING', 512, 540);

  const canvasAlbedo = new THREE.CanvasTexture(canvas);
  canvasAlbedo.colorSpace = THREE.SRGBColorSpace;
  canvasAlbedo.anisotropy = maxAnisotropy;

  // 2. Canvas Bump Map (linear weave + fine fiber texture)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const idx = (y * 512 + x) * 4;
      const weave = ((x & 2) ^ (y & 2)) ? 10 : -10;
      const grain = (hash2(x * 0.5, y * 0.5) - 0.5) * 18;
      const v = Math.max(0, Math.min(255, 128 + weave + grain));
      bImg.data[idx] = v;
      bImg.data[idx + 1] = v;
      bImg.data[idx + 2] = v;
      bImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  const canvasBump = new THREE.CanvasTexture(bumpCanvas);
  canvasBump.wrapS = THREE.RepeatWrapping;
  canvasBump.wrapT = THREE.RepeatWrapping;
  canvasBump.repeat.set(6, 6);

  // 3. Canvas Roughness Map (slightly smoother polished scuffs near center, matte edges)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#dcdcdc'; // ~0.86 roughness
  rCtx.fillRect(0, 0, 512, 512);
  const rGrad = rCtx.createRadialGradient(256, 256, 20, 256, 256, 230);
  rGrad.addColorStop(0, 'rgba(175, 175, 175, 0.55)'); // slightly worn ~0.72
  rGrad.addColorStop(1, 'rgba(235, 235, 235, 0)');
  rCtx.fillStyle = rGrad;
  rCtx.fillRect(0, 0, 512, 512);
  const canvasRoughness = new THREE.CanvasTexture(roughCanvas);

  // 4. Ring Apron Championship Skirt Banner (1024x256)
  const apronCanvas = document.createElement('canvas');
  apronCanvas.width = 1024;
  apronCanvas.height = 256;
  const aCtx = apronCanvas.getContext('2d')!;
  aCtx.fillStyle = '#0d1018';
  aCtx.fillRect(0, 0, 1024, 256);

  // Subtle fabric tension pleats
  for (let x = 0; x < 1024; x += 24) {
    const shade = 14 + Math.round(Math.sin(x * 0.08) * 5);
    aCtx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 12}, 0.55)`;
    aCtx.fillRect(x, 0, 12, 256);
  }

  // Champagne gold top & bottom championship bars
  aCtx.fillStyle = '#b98f41';
  aCtx.fillRect(0, 0, 1024, 14);
  aCtx.fillStyle = 'rgba(212, 168, 83, 0.45)';
  aCtx.fillRect(0, 232, 1024, 8);

  // Original broadcast apron branding
  aCtx.fillStyle = '#f1f5f9';
  aCtx.font = '800 84px "Barlow Condensed", sans-serif';
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.fillText('ARENA RUSH', 512, 114);

  aCtx.fillStyle = '#d4a853';
  aCtx.font = '600 22px "Plus Jakarta Sans", sans-serif';
  aCtx.fillText('CHAMPIONSHIP FIGHT NIGHT  ·  LAS VEGAS', 512, 178);

  // Flanking corner accents on apron
  aCtx.fillStyle = '#22d3ee';
  aCtx.fillRect(40, 88, 6, 80);
  aCtx.fillStyle = '#a78bfa';
  aCtx.fillRect(978, 88, 6, 80);

  const apronAlbedo = new THREE.CanvasTexture(apronCanvas);
  apronAlbedo.colorSpace = THREE.SRGBColorSpace;
  apronAlbedo.anisotropy = maxAnisotropy;

  // 5. Overhead Stadium Jumbotron / Fascia Display Texture (1024x256)
  const jumboCanvas = document.createElement('canvas');
  jumboCanvas.width = 1024;
  jumboCanvas.height = 256;
  const jCtx = jumboCanvas.getContext('2d')!;
  const jBg = jCtx.createLinearGradient(0, 0, 1024, 0);
  jBg.addColorStop(0, '#0a1622');
  jBg.addColorStop(0.5, '#12151f');
  jBg.addColorStop(1, '#191129');
  jCtx.fillStyle = jBg;
  jCtx.fillRect(0, 0, 1024, 256);

  // Subtle gold hairline top/bottom border
  jCtx.fillStyle = '#d4a853';
  jCtx.fillRect(0, 8, 1024, 4);
  jCtx.fillRect(0, 244, 1024, 4);

  jCtx.fillStyle = 'rgba(212, 168, 83, 0.9)';
  jCtx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  jCtx.textAlign = 'center';
  jCtx.textBaseline = 'middle';
  jCtx.fillText('MAIN EVENT  ·  PAY-PER-VIEW CHAMPIONSHIP', 512, 72);

  jCtx.fillStyle = '#f8fafc';
  jCtx.font = '800 94px "Barlow Condensed", sans-serif';
  jCtx.fillText('ARENA RUSH', 512, 158);

  const jumbotronAlbedo = new THREE.CanvasTexture(jumboCanvas);
  jumbotronAlbedo.colorSpace = THREE.SRGBColorSpace;
  jumbotronAlbedo.anisotropy = maxAnisotropy;

  // 6. Brushed Metal Bump Map (linear space)
  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = 256;
  metalCanvas.height = 256;
  const mCtx = metalCanvas.getContext('2d')!;
  for (let y = 0; y < 256; y++) {
    const streak = 112 + ((y * 53) % 32);
    mCtx.fillStyle = `rgb(${streak},${streak},${streak})`;
    mCtx.fillRect(0, y, 256, 1);
  }
  const metalBump = new THREE.CanvasTexture(metalCanvas);
  metalBump.wrapS = THREE.RepeatWrapping;
  metalBump.wrapT = THREE.RepeatWrapping;

  // 7. Full-Grain Leather Glove Bump & Roughness Maps (pebbled cowhide + seam stitch line)
  const gloveBumpCanvas = document.createElement('canvas');
  gloveBumpCanvas.width = 256;
  gloveBumpCanvas.height = 256;
  const gCtx = gloveBumpCanvas.getContext('2d')!;
  const gImg = gCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const idx = (y * 256 + x) * 4;
      const pebble = Math.sin(x * 0.55) * Math.cos(y * 0.55) * 14 + (hash2(x, y) - 0.5) * 20;
      // Subtle seam crease running horizontally across mid-glove
      const seam = Math.abs(y - 128) < 2 ? -42 : 0;
      const v = Math.max(0, Math.min(255, 128 + pebble + seam));
      gImg.data[idx] = v;
      gImg.data[idx + 1] = v;
      gImg.data[idx + 2] = v;
      gImg.data[idx + 3] = 255;
    }
  }
  gCtx.putImageData(gImg, 0, 0);
  const gloveBump = new THREE.CanvasTexture(gloveBumpCanvas);
  gloveBump.wrapS = THREE.RepeatWrapping;
  gloveBump.wrapT = THREE.RepeatWrapping;

  const gloveRoughCanvas = document.createElement('canvas');
  gloveRoughCanvas.width = 256;
  gloveRoughCanvas.height = 256;
  const grCtx = gloveRoughCanvas.getContext('2d')!;
  grCtx.fillStyle = '#5c5c5c'; // ~0.36 polished leather base
  grCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) {
    const gx = hash2(i, 3.1) * 256;
    const gy = hash2(i, 7.4) * 256;
    grCtx.fillStyle = 'rgba(130, 130, 130, 0.25)';
    grCtx.beginPath();
    grCtx.arc(gx, gy, 8 + hash2(i, 1.9) * 14, 0, Math.PI * 2);
    grCtx.fill();
  }
  const gloveRoughness = new THREE.CanvasTexture(gloveRoughCanvas);
  gloveRoughness.wrapS = THREE.RepeatWrapping;
  gloveRoughness.wrapT = THREE.RepeatWrapping;

  // 8. Satin Boxing Trunks Weave & Fold Bump Map
  const fabCanvas = document.createElement('canvas');
  fabCanvas.width = 256;
  fabCanvas.height = 256;
  const fCtx = fabCanvas.getContext('2d')!;
  const fImg = fCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const idx = (y * 256 + x) * 4;
      const twill = ((x + y) % 4 === 0 ? 10 : -4);
      const fold = Math.sin(x * 0.14 + Math.sin(y * 0.04) * 2.0) * 18;
      const v = Math.max(0, Math.min(255, 128 + twill + fold));
      fImg.data[idx] = v;
      fImg.data[idx + 1] = v;
      fImg.data[idx + 2] = v;
      fImg.data[idx + 3] = 255;
    }
  }
  fCtx.putImageData(fImg, 0, 0);
  const fabricBump = new THREE.CanvasTexture(fabCanvas);
  fabricBump.wrapS = THREE.RepeatWrapping;
  fabricBump.wrapT = THREE.RepeatWrapping;
  fabricBump.repeat.set(2, 2);

  // 9. Anatomical Skin Micro-Pore Bump & Sweat-Sheen Roughness Maps
  const skinBumpCanvas = document.createElement('canvas');
  skinBumpCanvas.width = 256;
  skinBumpCanvas.height = 256;
  const skCtx = skinBumpCanvas.getContext('2d')!;
  const skImg = skCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const idx = (y * 256 + x) * 4;
      const pore = (hash2(x, y) - 0.5) * 16;
      const v = Math.max(0, Math.min(255, 128 + pore));
      skImg.data[idx] = v;
      skImg.data[idx + 1] = v;
      skImg.data[idx + 2] = v;
      skImg.data[idx + 3] = 255;
    }
  }
  skCtx.putImageData(skImg, 0, 0);
  const skinBump = new THREE.CanvasTexture(skinBumpCanvas);
  skinBump.wrapS = THREE.RepeatWrapping;
  skinBump.wrapT = THREE.RepeatWrapping;
  skinBump.repeat.set(4, 4);

  const skinRoughCanvas = document.createElement('canvas');
  skinRoughCanvas.width = 256;
  skinRoughCanvas.height = 256;
  const srCtx = skinRoughCanvas.getContext('2d')!;
  // Matte-natural skin baseline (~0.64) with subtle athletic sweat sheen patches (~0.45)
  srCtx.fillStyle = '#a4a4a4';
  srCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 36; i++) {
    const sx = hash2(i, 5.2) * 256;
    const sy = hash2(i, 8.7) * 256;
    const radSweat = 14 + hash2(i, 2.3) * 26;
    const g = srCtx.createRadialGradient(sx, sy, 2, sx, sy, radSweat);
    g.addColorStop(0, 'rgba(115, 115, 115, 0.55)');
    g.addColorStop(1, 'rgba(164, 164, 164, 0)');
    srCtx.fillStyle = g;
    srCtx.beginPath();
    srCtx.arc(sx, sy, radSweat, 0, Math.PI * 2);
    srCtx.fill();
  }
  const skinRoughness = new THREE.CanvasTexture(skinRoughCanvas);
  skinRoughness.wrapS = THREE.RepeatWrapping;
  skinRoughness.wrapT = THREE.RepeatWrapping;

  // 10. Soft Radial Contact Shadow Disc (for grounded feet & fighter shadow)
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(128, 128, 12, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.52, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);

  return {
    canvasAlbedo,
    canvasBump,
    canvasRoughness,
    apronAlbedo,
    jumbotronAlbedo,
    metalBump,
    gloveBump,
    gloveRoughness,
    fabricBump,
    contactShadow,
    skinBump,
    skinRoughness,
    dispose: () => {
      canvasAlbedo.dispose();
      canvasBump.dispose();
      canvasRoughness.dispose();
      apronAlbedo.dispose();
      jumbotronAlbedo.dispose();
      metalBump.dispose();
      gloveBump.dispose();
      gloveRoughness.dispose();
      fabricBump.dispose();
      contactShadow.dispose();
      skinBump.dispose();
      skinRoughness.dispose();
    },
  };
}

/* ============================================================================
 *  CRIMSON LOONG · ENHANCED PROCEDURAL 3D CINEMA ENGINE (Zero-Asset Three.js)
 *  Features:
 *    1. Procedural Modeling (lofted dragon, tapered antler horns, Xieshan roofs,
 *       articulated cambered wings, jagged karst massifs, arched bridge)
 *    2. PBR Materials (baked albedo, normal, roughness, metalness, emissive maps
 *       + procedural PMREM environment reflections)
 *    3. Instancing (1,400+ multi-tier Huangshan pines, alpine shrubs, cranes,
 *       sculpted volumetric-look cumulus cloud clusters)
 *    4. Shadow Mapping (2048x2048 PCFSoftShadowMap with dynamic target tracking)
 *    5. Water Shader (custom GLSL animated mountain lake + scrolling waterfalls)
 *    6. Emissive Lighting (temple lanterns, glowing village, dragon eyes, throat
 *       ember seams, dynamic fire-breath point light)
 *    7. Particle Systems (golden sun motes, waterfall mist, wingtip vortex trails,
 *       blackbody fire-breath & ember sparks)
 *    8. Bloom & Color Grading (custom HDR multi-pass Gaussian bloom + ACES Filmic
 *       + teal/gold split-tone grade + vignette + deterministic film grain)
 * ========================================================================== */
(function (global) {
  'use strict';

  const DURATION = 60.0;

  // --------------------------------------------------------------------------
  // 00. DETERMINISTIC MATH, PRNG & NOISE PRIMITIVES
  // --------------------------------------------------------------------------
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(x, lo, hi) {
    return x < lo ? lo : x > hi ? hi : x;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function hash2(x, y) {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function hash3(x, y, z) {
    const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function noise2(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
  }

  function noise3(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const uz = fz * fz * (3 - 2 * fz);
    const n000 = hash3(ix, iy, iz), n100 = hash3(ix + 1, iy, iz);
    const n010 = hash3(ix, iy + 1, iz), n110 = hash3(ix + 1, iy + 1, iz);
    const n001 = hash3(ix, iy, iz + 1), n101 = hash3(ix + 1, iy, iz + 1);
    const n011 = hash3(ix, iy + 1, iz + 1), n111 = hash3(ix + 1, iy + 1, iz + 1);
    return lerp(
      lerp(lerp(n000, n100, ux), lerp(n010, n110, ux), uy),
      lerp(lerp(n001, n101, ux), lerp(n011, n111, ux), uy),
      uz
    );
  }

  function fbm2(x, y, octaves) {
    let val = 0, amp = 0.5, freq = 1;
    for (let i = 0; i < octaves; i++) {
      val += amp * noise2(x * freq, y * freq);
      freq *= 2.02;
      amp *= 0.5;
    }
    return val;
  }

  function fbm3(x, y, z, octaves) {
    let val = 0, amp = 0.5, freq = 1;
    for (let i = 0; i < octaves; i++) {
      val += amp * noise3(x * freq, y * freq, z * freq);
      freq *= 2.03;
      amp *= 0.5;
    }
    return val;
  }

  function ridge3(x, y, z, octaves) {
    let val = 0, amp = 0.5, freq = 1;
    for (let i = 0; i < octaves; i++) {
      const n = 1.0 - Math.abs(noise3(x * freq, y * freq, z * freq) * 2.0 - 1.0);
      val += amp * n * n;
      freq *= 2.1;
      amp *= 0.5;
    }
    return val;
  }

  // True 1D Perlin gradient noise + multi-octave fBM for organic handheld camera shake
  function perlinGrad1(i) {
    return (hash2(i * 1.37, 17.31) * 2.0 - 1.0);
  }
  function perlin1(x) {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * f * (f * (f * 6 - 15) + 10); // Quintic Perlin fade
    const g0 = perlinGrad1(i) * f;
    const g1 = perlinGrad1(i + 1) * (f - 1.0);
    return lerp(g0, g1, u) * 1.85;
  }
  function perlinFbm1(x, octaves) {
    let sum = 0, amp = 0.5, freq = 1.0, norm = 0;
    for (let i = 0; i < (octaves || 3); i++) {
      sum += amp * perlin1(x * freq + i * 19.7);
      norm += amp;
      freq *= 2.07;
      amp *= 0.5;
    }
    return sum / (norm || 1);
  }

  // Merge simple non-indexed/indexed BufferGeometries with matching pos/normal/uv
  function mergeGeometries(geos) {
    const posList = [], normList = [], uvList = [], colList = [];
    let hasColor = geos.some((g) => !!g.attributes.color);
    for (const src of geos) {
      const g = src.index ? src.toNonIndexed() : src;
      if (!g.attributes.normal) g.computeVertexNormals();
      const pos = g.attributes.position;
      const norm = g.attributes.normal;
      const uv = g.attributes.uv;
      const col = g.attributes.color;
      for (let i = 0; i < pos.count; i++) {
        posList.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        normList.push(norm.getX(i), norm.getY(i), norm.getZ(i));
        if (uv) uvList.push(uv.getX(i), uv.getY(i));
        else uvList.push(0, 0);
        if (hasColor) {
          if (col) colList.push(col.getX(i), col.getY(i), col.getZ(i));
          else colList.push(1, 1, 1);
        }
      }
      if (g !== src) g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(posList, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normList, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvList, 2));
    if (hasColor) out.setAttribute('color', new THREE.Float32BufferAttribute(colList, 3));
    return out;
  }

  function colorizeGeometry(geo, r, g, b, jitter, rng) {
    const count = geo.attributes.position.count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const j = jitter ? (rng() - 0.5) * jitter : 0;
      arr[i * 3 + 0] = clamp(r + j, 0, 1);
      arr[i * 3 + 1] = clamp(g + j, 0, 1);
      arr[i * 3 + 2] = clamp(b + j, 0, 1);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geo;
  }

  // Variable-radius closed-tip swept tube along a 3D curve
  function buildTaperedTube(curve, tubularSegs, radialSegs, radiusFn, uvScaleU, uvScaleV) {
    const frames = curve.computeFrenetFrames(tubularSegs, false);
    const positions = [];
    const uvs = [];
    const indices = [];
    const p = new THREE.Vector3();
    const v = new THREE.Vector3();

    for (let i = 0; i <= tubularSegs; i++) {
      const t = i / tubularSegs;
      curve.getPointAt(t, p);
      const r = Math.max(0.002, radiusFn(t));
      const N = frames.normals[i];
      const B = frames.binormals[i];
      for (let j = 0; j <= radialSegs; j++) {
        const phi = (j / radialSegs) * Math.PI * 2;
        const c = Math.cos(phi), s = Math.sin(phi);
        v.copy(p)
          .addScaledVector(N, c * r)
          .addScaledVector(B, s * r);
        positions.push(v.x, v.y, v.z);
        uvs.push((j / radialSegs) * (uvScaleU || 1), t * (uvScaleV || 1));
      }
    }
    const stride = radialSegs + 1;
    for (let i = 0; i < tubularSegs; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + (j + 1);
        const d = i * stride + (j + 1);
        indices.push(a, b, d, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // Construct a Three.js BufferGeometry from a watertight Sculta-Pipe GLB part
  // with optional axis flips (preserving triangle winding) and triplanar UVs.
  function buildScultaGeometry(part, uvScale, opts) {
    opts = opts || {};
    const flipX = !!opts.flipX;
    const flipZ = !!opts.flipZ;
    const sx = (opts.scale || 1) * (flipX ? -1 : 1);
    const sy = opts.scale || 1;
    const sz = (opts.scale || 1) * (flipZ ? -1 : 1);
    const tx = opts.tx || 0, ty = opts.ty || 0, tz = opts.tz || 0;
    const reverseWinding = flipX !== flipZ;

    const srcPos = part.pos;
    const posArr = new Float32Array(srcPos.length);
    for (let i = 0; i < srcPos.length; i += 3) {
      posArr[i + 0] = srcPos[i + 0] * sx + tx;
      posArr[i + 1] = srcPos[i + 1] * sy + ty;
      posArr[i + 2] = srcPos[i + 2] * sz + tz;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));

    if (part.idx) {
      const idxArr = new Uint32Array(part.idx.length);
      for (let i = 0; i < part.idx.length; i += 3) {
        idxArr[i + 0] = part.idx[i + 0];
        if (reverseWinding) {
          idxArr[i + 1] = part.idx[i + 2];
          idxArr[i + 2] = part.idx[i + 1];
        } else {
          idxArr[i + 1] = part.idx[i + 1];
          idxArr[i + 2] = part.idx[i + 2];
        }
      }
      geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
    }

    if (part.norm && !reverseWinding && !opts.recomputeNormals) {
      const nArr = new Float32Array(part.norm.length);
      for (let i = 0; i < part.norm.length; i += 3) {
        nArr[i + 0] = part.norm[i + 0] * (flipX ? -1 : 1);
        nArr[i + 1] = part.norm[i + 1];
        nArr[i + 2] = part.norm[i + 2] * (flipZ ? -1 : 1);
      }
      geo.setAttribute('normal', new THREE.BufferAttribute(nArr, 3));
    } else {
      geo.computeVertexNormals();
    }

    // Triplanar box-projected UVs so PBR scale/rock/tile/horn maps wrap crisply
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    const sc = uvScale || 0.14;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ax = Math.abs(norm.getX(i)), ay = Math.abs(norm.getY(i)), az = Math.abs(norm.getZ(i));
      if (ay >= ax && ay >= az) {
        uv[i * 2 + 0] = x * sc;
        uv[i * 2 + 1] = z * sc;
      } else if (ax >= az) {
        uv[i * 2 + 0] = z * sc;
        uv[i * 2 + 1] = y * sc;
      } else {
        uv[i * 2 + 0] = x * sc;
        uv[i * 2 + 1] = y * sc;
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  }

  // Convert heightfield float buffer into a tangent-space normal CanvasTexture
  function bakeNormalCanvas(heightField, size, strength) {
    const cvs = document.createElement('canvas');
    cvs.width = size;
    cvs.height = size;
    const ctx = cvs.getContext('2d');
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const dx = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
        const dy = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;
        let nx = -dx, ny = -dy, nz = 1.0;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= len; ny /= len; nz /= len;
        const idx = (y * size + x) * 4;
        d[idx + 0] = Math.round((nx * 0.5 + 0.5) * 255);
        d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  // --------------------------------------------------------------------------
  // 15. PROCEDURAL PBR TEXTURE SUITES (Albedo + Normal + Roughness + Emissive)
  // --------------------------------------------------------------------------
  function buildTextureSuites(rng) {
    // --- A. Dragon Iridescent Slate-Teal & Gold-Rim Scales PBR Suite ---
    const scSize = 512;
    const scHeight = new Float32Array(scSize * scSize);
    const cAlb = document.createElement('canvas');
    cAlb.width = cAlb.height = scSize;
    const ctxAlb = cAlb.getContext('2d');
    const imgAlb = ctxAlb.createImageData(scSize, scSize);

    const cRough = document.createElement('canvas');
    cRough.width = cRough.height = scSize;
    const ctxRough = cRough.getContext('2d');
    const imgRough = ctxRough.createImageData(scSize, scSize);

    const cMetal = document.createElement('canvas');
    cMetal.width = cMetal.height = scSize;
    const ctxMetal = cMetal.getContext('2d');
    const imgMetal = ctxMetal.createImageData(scSize, scSize);

    const cEm = document.createElement('canvas');
    cEm.width = cEm.height = scSize;
    const ctxEm = cEm.getContext('2d');
    const imgEm = ctxEm.createImageData(scSize, scSize);

    const cols = 16, rows = 20;
    for (let y = 0; y < scSize; y++) {
      const v = (y / scSize) * rows;
      const row = Math.floor(v);
      const fv = v - row;
      for (let x = 0; x < scSize; x++) {
        const u = (x / scSize) * cols + (row % 2) * 0.5;
        const col = Math.floor(u);
        const fu = u - col;

        // Distance inside overlapping rounded dragon scale tile
        const dx = fu - 0.5;
        const dy = fv * 0.9;
        const dist = Math.sqrt(dx * dx * 1.15 + dy * dy);
        // Sculpted scale ridge + subtle central keel
        const keel = Math.exp(-dx * dx * 28.0) * (1.0 - smoothstep(0.42, 0.58, dist)) * 0.25;
        const shield = smoothstep(0.60, 0.16, dist);
        const bevel = smoothstep(0.58, 0.44, dist) * (1.0 - smoothstep(0.44, 0.34, dist));
        const rimGlow = smoothstep(0.54, 0.44, dist) * smoothstep(0.32, 0.44, dist);
        const h = clamp(shield * 0.72 + bevel * 0.18 + keel + (noise2(x * 0.15, y * 0.15) - 0.5) * 0.08, 0, 1);
        scHeight[y * scSize + x] = h;

        const varT = hash2(col % cols, row % rows);
        // Vibrant iridescent slate-teal + cyan sheen + antique gold rims (Ref Image 2)
        const baseR = lerp(42, 82, varT) + shield * 28;
        const baseG = lerp(96, 158, varT) + shield * 44;
        const baseB = lerp(118, 182, varT) + shield * 46;

        const r = clamp(lerp(baseR * 0.48, baseR, smoothstep(0.15, 0.6, h)) + rimGlow * 155 + keel * 42, 0, 255);
        const g = clamp(lerp(baseG * 0.48, baseG, smoothstep(0.15, 0.6, h)) + rimGlow * 118 + keel * 36, 0, 255);
        const b = clamp(lerp(baseB * 0.48, baseB, smoothstep(0.15, 0.6, h)) + rimGlow * 48 + keel * 22, 0, 255);

        const idx = (y * scSize + x) * 4;
        imgAlb.data[idx + 0] = r;
        imgAlb.data[idx + 1] = g;
        imgAlb.data[idx + 2] = b;
        imgAlb.data[idx + 3] = 255;

        // Roughness: smooth specular crowns, rougher crevices
        const rough = clamp(lerp(0.86, 0.24, shield) - keel * 0.1, 0.18, 0.92) * 255;
        imgRough.data[idx + 0] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rough;
        imgRough.data[idx + 3] = 255;

        // Metalness: metallic gold rims and iridescent scale plates
        const metal = clamp(shield * 0.52 + rimGlow * 0.42, 0.12, 0.92) * 255;
        imgMetal.data[idx + 0] = imgMetal.data[idx + 1] = imgMetal.data[idx + 2] = metal;
        imgMetal.data[idx + 3] = 255;

        // Emissive seam mask (glows molten amber between scales when roaring!)
        const seam = smoothstep(0.32, 0.08, h);
        imgEm.data[idx + 0] = Math.round(seam * 255);
        imgEm.data[idx + 1] = Math.round(seam * 110);
        imgEm.data[idx + 2] = Math.round(seam * 24);
        imgEm.data[idx + 3] = 255;
      }
    }
    ctxAlb.putImageData(imgAlb, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    ctxMetal.putImageData(imgMetal, 0, 0);
    ctxEm.putImageData(imgEm, 0, 0);

    const scaleAlbedo = new THREE.CanvasTexture(cAlb);
    const scaleRough = new THREE.CanvasTexture(cRough);
    const scaleMetal = new THREE.CanvasTexture(cMetal);
    const scaleEmissive = new THREE.CanvasTexture(cEm);
    const scaleNormal = bakeNormalCanvas(scHeight, scSize, 4.5);
    scaleAlbedo.colorSpace = THREE.SRGBColorSpace;
    scaleEmissive.colorSpace = THREE.SRGBColorSpace;
    [scaleAlbedo, scaleRough, scaleMetal, scaleEmissive, scaleNormal].forEach((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(3, 18);
    });

    // --- B. Ventral Underbelly Ribbed Scutes ---
    const bCvs = document.createElement('canvas');
    bCvs.width = 256; bCvs.height = 512;
    const bCtx = bCvs.getContext('2d');
    const bHeight = new Float32Array(256 * 256);
    for (let y = 0; y < 512; y++) {
      const band = (y % 22) / 22;
      const shade = Math.sin(band * Math.PI);
      const r = Math.round(lerp(98, 212, shade));
      const g = Math.round(lerp(82, 178, shade));
      const b = Math.round(lerp(56, 122, shade));
      bCtx.fillStyle = `rgb(${r},${g},${b})`;
      bCtx.fillRect(0, y, 256, 1);
      if (y < 256) {
        for (let x = 0; x < 256; x++) {
          bHeight[y * 256 + x] = Math.sin(((y % 16) / 16) * Math.PI);
        }
      }
    }
    const bellyAlbedo = new THREE.CanvasTexture(bCvs);
    bellyAlbedo.colorSpace = THREE.SRGBColorSpace;
    bellyAlbedo.wrapS = bellyAlbedo.wrapT = THREE.RepeatWrapping;
    const bellyNormal = bakeNormalCanvas(bHeight, 256, 3.0);

    // --- C. Corrugated Ringed Horn PBR Suite (Ref Image 2) ---
    const hSize = 256;
    const hHeight = new Float32Array(hSize * hSize);
    const hCvs = document.createElement('canvas');
    hCvs.width = hCvs.height = hSize;
    const hCtx = hCvs.getContext('2d');
    const hImg = hCtx.createImageData(hSize, hSize);
    for (let y = 0; y < hSize; y++) {
      const ring = Math.sin((y / hSize) * Math.PI * 2 * 22);
      for (let x = 0; x < hSize; x++) {
        const grain = (noise2(x * 0.25, y * 0.08) - 0.5) * 0.3;
        const val = clamp(0.5 + ring * 0.36 + grain, 0, 1);
        hHeight[y * hSize + x] = val;
        const idx = (y * hSize + x) * 4;
        hImg.data[idx + 0] = Math.round(lerp(52, 206, val));
        hImg.data[idx + 1] = Math.round(lerp(42, 168, val));
        hImg.data[idx + 2] = Math.round(lerp(30, 108, val));
        hImg.data[idx + 3] = 255;
      }
    }
    hCtx.putImageData(hImg, 0, 0);
    const hornAlbedo = new THREE.CanvasTexture(hCvs);
    hornAlbedo.colorSpace = THREE.SRGBColorSpace;
    hornAlbedo.wrapS = hornAlbedo.wrapT = THREE.RepeatWrapping;
    const hornNormal = bakeNormalCanvas(hHeight, hSize, 3.8);

    // --- D. Translucent Backlit Veined Wing Membrane (Ref Image 3) ---
    const wSize = 512;
    const wCvs = document.createElement('canvas');
    wCvs.width = wCvs.height = wSize;
    const wCtx = wCvs.getContext('2d');
    const wGrad = wCtx.createLinearGradient(0, 0, wSize, wSize);
    wGrad.addColorStop(0.0, '#4f463c');
    wGrad.addColorStop(0.45, '#8c6950');
    wGrad.addColorStop(0.85, '#b8855c');
    wGrad.addColorStop(1.0, '#614f43');
    wCtx.fillStyle = wGrad;
    wCtx.fillRect(0, 0, wSize, wSize);

    // Subtle mottling blotches
    for (let i = 0; i < 220; i++) {
      const px = rng() * wSize, py = rng() * wSize, rad = 10 + rng() * 34;
      const g = wCtx.createRadialGradient(px, py, 2, px, py, rad);
      const dark = rng() > 0.45;
      g.addColorStop(0, dark ? 'rgba(34,26,24,0.22)' : 'rgba(230,175,115,0.20)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      wCtx.fillStyle = g;
      wCtx.beginPath();
      wCtx.arc(px, py, rad, 0, Math.PI * 2);
      wCtx.fill();
    }
    // Branching organic veins
    wCtx.lineCap = 'round';
    for (let i = 0; i < 28; i++) {
      let x = rng() * wSize * 0.35;
      let y = rng() * wSize;
      wCtx.strokeStyle = `rgba(42,24,18,${0.25 + rng() * 0.25})`;
      wCtx.lineWidth = 1.0 + rng() * 2.2;
      wCtx.beginPath();
      wCtx.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += 35 + rng() * 48;
        y += (rng() - 0.48) * 58;
        wCtx.lineTo(x, y);
      }
      wCtx.stroke();
    }
    const wingAlbedo = new THREE.CanvasTexture(wCvs);
    wingAlbedo.colorSpace = THREE.SRGBColorSpace;
    const wingHeight = new Float32Array(256 * 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        wingHeight[y * 256 + x] = fbm2(x * 0.06, y * 0.06, 4);
      }
    }
    const wingNormal = bakeNormalCanvas(wingHeight, 256, 2.2);

    // --- E. Karst Granite Cliff Rock PBR Suite (Ref Image 1 & 3) ---
    const rSize = 512;
    const rHeight = new Float32Array(rSize * rSize);
    const rCvs = document.createElement('canvas');
    rCvs.width = rCvs.height = rSize;
    const rCtx = rCvs.getContext('2d');
    const rImg = rCtx.createImageData(rSize, rSize);
    const rRoughCvs = document.createElement('canvas');
    rRoughCvs.width = rRoughCvs.height = rSize;
    const rRoughCtx = rRoughCvs.getContext('2d');
    const rRoughImg = rRoughCtx.createImageData(rSize, rSize);

    for (let y = 0; y < rSize; y++) {
      for (let x = 0; x < rSize; x++) {
        // Cool weathered limestone karst fractures (minimal horizontal banding)
        const vert = fbm2(x * 0.055, y * 0.018, 4);
        const strata = fbm2(x * 0.018 + vert * 0.8, y * 0.045, 3);
        const micro = fbm2(x * 0.14, y * 0.14, 3);
        const h = clamp(vert * 0.52 + strata * 0.28 + micro * 0.20, 0, 1);
        rHeight[y * rSize + x] = h;
        const shade = lerp(115, 232, h);
        const idx = (y * rSize + x) * 4;
        rImg.data[idx + 0] = Math.round(shade * 0.90);
        rImg.data[idx + 1] = Math.round(shade * 0.95);
        rImg.data[idx + 2] = Math.round(clamp(shade * 1.05, 0, 255));
        rImg.data[idx + 3] = 255;
        const rough = Math.round(lerp(240, 145, micro));
        rRoughImg.data[idx + 0] = rRoughImg.data[idx + 1] = rRoughImg.data[idx + 2] = rough;
        rRoughImg.data[idx + 3] = 255;
      }
    }
    rCtx.putImageData(rImg, 0, 0);
    rRoughCtx.putImageData(rRoughImg, 0, 0);
    const rockAlbedo = new THREE.CanvasTexture(rCvs);
    rockAlbedo.colorSpace = THREE.SRGBColorSpace;
    const rockRough = new THREE.CanvasTexture(rRoughCvs);
    const rockNormal = bakeNormalCanvas(rHeight, rSize, 4.2);
    [rockAlbedo, rockRough, rockNormal].forEach((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(5, 5);
    });

    // --- F. Ribbed Ceramic Roof Tile PBR Suite ---
    const tSize = 256;
    const tHeight = new Float32Array(tSize * tSize);
    const tCvs = document.createElement('canvas');
    tCvs.width = tCvs.height = tSize;
    const tCtx = tCvs.getContext('2d');
    for (let y = 0; y < tSize; y++) {
      for (let x = 0; x < tSize; x++) {
        const rib = Math.sin((x / tSize) * Math.PI * 2 * 18) * 0.5 + 0.5;
        const row = ((y % 24) / 24);
        const h = rib * 0.65 + row * 0.35;
        tHeight[y * tSize + x] = h;
      }
    }
    tCtx.fillStyle = '#263442';
    tCtx.fillRect(0, 0, tSize, tSize);
    for (let x = 0; x < tSize; x += 14) {
      tCtx.fillStyle = 'rgba(110,145,175,0.22)';
      tCtx.fillRect(x, 0, 5, tSize);
      tCtx.fillStyle = 'rgba(10,16,22,0.45)';
      tCtx.fillRect(x + 9, 0, 5, tSize);
    }
    const tileAlbedo = new THREE.CanvasTexture(tCvs);
    tileAlbedo.colorSpace = THREE.SRGBColorSpace;
    tileAlbedo.wrapS = tileAlbedo.wrapT = THREE.RepeatWrapping;
    tileAlbedo.repeat.set(3, 2);
    const tileNormal = bakeNormalCanvas(tHeight, tSize, 3.0);

    // Roughness & metalness maps for glazed ceramic roof tiles + micro-imperfections
    const trCvs = document.createElement('canvas');
    trCvs.width = trCvs.height = tSize;
    const trCtx = trCvs.getContext('2d');
    const trImg = trCtx.createImageData(tSize, tSize);
    const tmCvs = document.createElement('canvas');
    tmCvs.width = tmCvs.height = tSize;
    const tmCtx = tmCvs.getContext('2d');
    const tmImg = tmCtx.createImageData(tSize, tSize);
    for (let y = 0; y < tSize; y++) {
      for (let x = 0; x < tSize; x++) {
        const h = tHeight[y * tSize + x];
        const wear = fbm2(x * 0.09, y * 0.09, 3);
        const rVal = Math.round(clamp(lerp(0.68, 0.24, h) + (wear - 0.5) * 0.22, 0.16, 0.92) * 255);
        const mVal = Math.round(clamp(h * 0.34 + (wear - 0.5) * 0.12, 0.05, 0.55) * 255);
        const idx = (y * tSize + x) * 4;
        trImg.data[idx] = trImg.data[idx + 1] = trImg.data[idx + 2] = rVal; trImg.data[idx + 3] = 255;
        tmImg.data[idx] = tmImg.data[idx + 1] = tmImg.data[idx + 2] = mVal; tmImg.data[idx + 3] = 255;
      }
    }
    trCtx.putImageData(trImg, 0, 0);
    tmCtx.putImageData(tmImg, 0, 0);
    const tileRough = new THREE.CanvasTexture(trCvs);
    const tileMetal = new THREE.CanvasTexture(tmCvs);
    [tileRough, tileMetal].forEach((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(3, 2);
    });

    // Furrowed pine bark PBR suite (albedo + roughness + normal + micro-grain)
    const bkSize = 256;
    const bkHeight = new Float32Array(bkSize * bkSize);
    const bkCvs = document.createElement('canvas'); bkCvs.width = bkCvs.height = bkSize;
    const bkCtx = bkCvs.getContext('2d'); const bkImg = bkCtx.createImageData(bkSize, bkSize);
    const bkRCvs = document.createElement('canvas'); bkRCvs.width = bkRCvs.height = bkSize;
    const bkRCtx = bkRCvs.getContext('2d'); const bkRImg = bkRCtx.createImageData(bkSize, bkSize);
    for (let y = 0; y < bkSize; y++) {
      for (let x = 0; x < bkSize; x++) {
        const furrow = fbm2(x * 0.16, y * 0.032, 4);
        const grit = (noise2(x * 0.35, y * 0.35) - 0.5) * 0.18;
        const h = clamp(furrow + grit, 0, 1);
        bkHeight[y * bkSize + x] = h;
        const idx = (y * bkSize + x) * 4;
        bkImg.data[idx + 0] = Math.round(lerp(42, 108, h));
        bkImg.data[idx + 1] = Math.round(lerp(28, 74, h));
        bkImg.data[idx + 2] = Math.round(lerp(18, 48, h));
        bkImg.data[idx + 3] = 255;
        const rv = Math.round(clamp(lerp(0.95, 0.70, h), 0.55, 0.98) * 255);
        bkRImg.data[idx] = bkRImg.data[idx + 1] = bkRImg.data[idx + 2] = rv; bkRImg.data[idx + 3] = 255;
      }
    }
    bkCtx.putImageData(bkImg, 0, 0);
    bkRCtx.putImageData(bkRImg, 0, 0);
    const barkAlbedo = new THREE.CanvasTexture(bkCvs); barkAlbedo.colorSpace = THREE.SRGBColorSpace;
    const barkRough = new THREE.CanvasTexture(bkRCvs);
    const barkNormal = bakeNormalCanvas(bkHeight, bkSize, 3.6);
    [barkAlbedo, barkRough, barkNormal].forEach((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 4);
    });

    // Procedural roughness maps for wing membrane & corrugated horns (micro-imperfections)
    const wrCvs = document.createElement('canvas'); wrCvs.width = wrCvs.height = 256;
    const wrCtx = wrCvs.getContext('2d'); const wrImg = wrCtx.createImageData(256, 256);
    const hrCvs = document.createElement('canvas'); hrCvs.width = hrCvs.height = 256;
    const hrCtx = hrCvs.getContext('2d'); const hrImg = hrCtx.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const idx = (y * 256 + x) * 4;
        const wv = Math.round(clamp(0.45 + wingHeight[y * 256 + x] * 0.44 + (noise2(x * 0.4, y * 0.4) - 0.5) * 0.14, 0.25, 0.92) * 255);
        wrImg.data[idx] = wrImg.data[idx + 1] = wrImg.data[idx + 2] = wv; wrImg.data[idx + 3] = 255;
        const hv = Math.round(clamp(lerp(0.68, 0.22, hHeight[y * 256 + x]) + (noise2(x * 0.3, y * 0.3) - 0.5) * 0.12, 0.16, 0.88) * 255);
        hrImg.data[idx] = hrImg.data[idx + 1] = hrImg.data[idx + 2] = hv; hrImg.data[idx + 3] = 255;
      }
    }
    wrCtx.putImageData(wrImg, 0, 0);
    hrCtx.putImageData(hrImg, 0, 0);
    const wingRough = new THREE.CanvasTexture(wrCvs);
    const hornRough = new THREE.CanvasTexture(hrCvs);
    hornRough.wrapS = hornRough.wrapT = THREE.RepeatWrapping;

    // Fine plaster / lacquered surface micro-roughness noise map
    const mrCvs = document.createElement('canvas'); mrCvs.width = mrCvs.height = 256;
    const mrCtx = mrCvs.getContext('2d'); const mrImg = mrCtx.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const n = fbm2(x * 0.08, y * 0.08, 3);
        const grain = (noise2(x * 0.45, y * 0.45) - 0.5) * 0.16;
        const v = Math.round(clamp(0.32 + n * 0.48 + grain, 0.14, 0.94) * 255);
        const idx = (y * 256 + x) * 4;
        mrImg.data[idx] = mrImg.data[idx + 1] = mrImg.data[idx + 2] = v; mrImg.data[idx + 3] = 255;
      }
    }
    mrCtx.putImageData(mrImg, 0, 0);
    const microRough = new THREE.CanvasTexture(mrCvs);
    microRough.wrapS = microRough.wrapT = THREE.RepeatWrapping;
    microRough.repeat.set(3, 3);

    // --- G. Soft Radial Glow Sprite (Particles / Lantern Halos / Fire) ---
    const gCvs = document.createElement('canvas');
    gCvs.width = gCvs.height = 128;
    const gCtx = gCvs.getContext('2d');
    const gg = gCtx.createRadialGradient(64, 64, 2, 64, 64, 64);
    gg.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    gg.addColorStop(0.28, 'rgba(255,245,220,0.75)');
    gg.addColorStop(0.65, 'rgba(255,210,150,0.20)');
    gg.addColorStop(1.0, 'rgba(255,180,100,0.0)');
    gCtx.fillStyle = gg;
    gCtx.fillRect(0, 0, 128, 128);
    const glowTex = new THREE.CanvasTexture(gCvs);

    // --- H. Dragon Eye with Vertical Slit Pupil (Ref Image 2) ---
    const eCvs = document.createElement('canvas');
    eCvs.width = eCvs.height = 256;
    const eCtx = eCvs.getContext('2d');
    const eg = eCtx.createRadialGradient(128, 128, 10, 128, 128, 124);
    eg.addColorStop(0.0, '#fff299');
    eg.addColorStop(0.35, '#ff9914');
    eg.addColorStop(0.75, '#c43e06');
    eg.addColorStop(1.0, '#1a0a04');
    eCtx.fillStyle = eg;
    eCtx.fillRect(0, 0, 256, 256);
    // Dark reptilian vertical slit
    eCtx.fillStyle = '#090502';
    eCtx.beginPath();
    eCtx.ellipse(128, 128, 16, 86, 0, 0, Math.PI * 2);
    eCtx.fill();
    // Specular catchlight
    eCtx.fillStyle = '#ffffff';
    eCtx.beginPath();
    eCtx.arc(104, 92, 12, 0, Math.PI * 2);
    eCtx.fill();
    const eyeTex = new THREE.CanvasTexture(eCvs);
    eyeTex.colorSpace = THREE.SRGBColorSpace;

    return {
      scaleAlbedo, scaleRough, scaleMetal, scaleEmissive, scaleNormal,
      bellyAlbedo, bellyNormal,
      hornAlbedo, hornNormal, hornRough,
      wingAlbedo, wingNormal, wingRough,
      rockAlbedo, rockRough, rockNormal,
      tileAlbedo, tileNormal, tileRough, tileMetal,
      barkAlbedo, barkRough, barkNormal,
      microRough,
      glowTex, eyeTex
    };
  }

  // --------------------------------------------------------------------------
  // 20. SKY DOME, SUN DISC & PROCEDURAL PMREM ENVIRONMENT MAP
  // --------------------------------------------------------------------------
  function buildSkyAndEnv(scene, renderer, sunDir) {
    const skyGeo = new THREE.SphereGeometry(3200, 40, 28);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDir: { value: sunDir.clone().normalize() },
        uZenith: { value: new THREE.Color(0x0c3d75) },
        uMidSky: { value: new THREE.Color(0x3a84c6) },
        uHorizon: { value: new THREE.Color(0xf6c993) },
        uSunCol: { value: new THREE.Color(0xfff1cf) },
        uTime: { value: 0 }
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uSunDir;
        uniform vec3 uZenith;
        uniform vec3 uMidSky;
        uniform vec3 uHorizon;
        uniform vec3 uSunCol;
        uniform float uTime;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * vnoise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 sky = mix(uHorizon, uMidSky, smoothstep(0.0, 0.34, h));
          sky = mix(sky, uZenith, smoothstep(0.28, 0.92, h));

          // Subtle below-horizon mist bounce
          if (d.y < 0.0) {
            sky = mix(uHorizon * 0.85, vec3(0.28, 0.44, 0.56), smoothstep(0.0, -0.35, d.y));
          }

          // High wispy cirrus cloud streaks
          if (d.y > 0.04) {
            vec2 cuv = d.xz / (d.y + 0.18) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
            float c = fbm(cuv);
            float cirrus = smoothstep(0.48, 0.78, c) * smoothstep(0.04, 0.25, d.y) * 0.42;
            vec3 cCol = mix(vec3(0.95, 0.96, 1.0), uSunCol * 1.15, pow(max(dot(d, uSunDir), 0.0), 3.0));
            sky = mix(sky, cCol, cirrus);
          }

          // Mie forward scattering glow + crisp HDR sun disc
          float cosTheta = max(dot(d, uSunDir), 0.0);
          sky += uSunCol * pow(cosTheta, 7.0) * 0.55;
          sky += vec3(1.0, 0.92, 0.75) * pow(cosTheta, 64.0) * 1.15;
          float disc = smoothstep(0.9986, 0.9994, cosTheta);
          sky += vec3(2.8, 2.35, 1.65) * disc;

          gl_FragColor = vec4(sky, 1.0);
        }
      `
    });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyMesh);

    // Bake PMREM environment from a copy of our procedural sky (gives gorgeous PBR reflections!)
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envSky = new THREE.Mesh(new THREE.SphereGeometry(200, 24, 16), skyMat);
      envScene.add(envSky);
      // Warm bounce floor so metallic dragon belly reflects golden clouds/forest
      const bounce = new THREE.Mesh(
        new THREE.CircleGeometry(190, 24),
        new THREE.MeshBasicMaterial({ color: 0x3b5848 })
      );
      bounce.rotation.x = -Math.PI / 2;
      bounce.position.y = -40;
      envScene.add(bounce);
      const envRT = pmrem.fromScene(envScene, 0.035);
      scene.environment = envRT.texture;
      pmrem.dispose();
    } catch (e) {
      // Fallback safely if PMREM unsupported
    }

    return { skyMat, skyMesh };
  }

  // --------------------------------------------------------------------------
  // 30. SACRED KARST MOUNTAIN MASSIF, SURROUNDING SPIRES & TERRAIN (Sculta SDF)
  // --------------------------------------------------------------------------
  function buildWorld(scene, tex, rng) {
    const SA = global.SCULTA_ASSETS || {};
    let scultaPartCount = 0;

    // Colorize & add crisp alpine crag relief onto a watertight Sculta mountain mesh
    function prepareScultaPeak(part, seedOff, snowYFrac, reliefScale) {
      const geo = buildScultaGeometry(part, 0.025, { recomputeNormals: true });
      const pos = geo.attributes.position;
      let minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const height = Math.max(1, maxY - minY);

      // Subtle karst ridge micro-displacement on non-base vertices
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const ny = (y - minY) / height;
        if (ny > 0.04) {
          const r = Math.sqrt(x * x + z * z);
          if (r > 0.5) {
            const ang = Math.atan2(z, x);
            const ridge = ridge3(Math.cos(ang) * 2.1 + seedOff, ny * 3.4, Math.sin(ang) * 2.1 - seedOff, 3);
            const crag = fbm3(x * 0.04 + seedOff, y * 0.03, z * 0.04, 3);
            const flute = Math.sin(ang * 7.0 + crag * 2.4) * reliefScale * 0.35 * (1.0 - ny * 0.45);
            const disp = ((ridge - 0.36) * reliefScale + (crag - 0.5) * reliefScale * 0.55 + flute) * smoothstep(0.04, 0.22, ny);
            const inv = 1.0 / r;
            x += x * inv * disp;
            z += z * inv * disp;
            if (ny > 0.85) y += (ridge - 0.25) * reliefScale * 0.65;
            pos.setXYZ(i, x, y, z);
          }
        }
      }

      geo.computeVertexNormals();
      const norm = geo.attributes.normal;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const ny = (y - minY) / height;
        const slope = norm.getY(i);
        const noise = fbm3(pos.getX(i) * 0.05 + seedOff, y * 0.04, pos.getZ(i) * 0.05, 3);

        const snowMask = smoothstep(snowYFrac - 0.08, snowYFrac + 0.10, ny + (slope - 0.55) * 0.24 + (noise - 0.5) * 0.15);
        const mossMask = smoothstep(0.38, 0.78, slope + (noise - 0.5) * 0.28) * (1.0 - smoothstep(snowYFrac - 0.14, snowYFrac + 0.02, ny));

        let cr = lerp(0.32, 0.58, noise);
        let cg = lerp(0.36, 0.62, noise);
        let cb = lerp(0.41, 0.68, noise);

        cr = lerp(cr, 0.14 + noise * 0.08, mossMask * 0.86);
        cg = lerp(cg, 0.36 + noise * 0.14, mossMask * 0.86);
        cb = lerp(cb, 0.16 + noise * 0.06, mossMask * 0.86);

        cr = lerp(cr, 0.90 + noise * 0.10, snowMask);
        cg = lerp(cg, 0.94 + noise * 0.06, snowMask);
        cb = lerp(cb, 0.99, snowMask);

        // Baked ground-contact & crevice Ambient Occlusion (adds sculpted weight at cliffs & base!)
        const aoBase = lerp(0.58, 1.0, smoothstep(0.0, 0.28, ny));
        const aoCrevice = lerp(0.76, 1.0, smoothstep(-0.18, 0.52, slope));
        const aoMicro = lerp(0.88, 1.06, noise);
        const ao = clamp(aoBase * aoCrevice * aoMicro, 0.48, 1.0);

        cols[i * 3 + 0] = cr * ao;
        cols[i * 3 + 1] = cg * ao;
        cols[i * 3 + 2] = cb * ao;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      return geo;
    }

    const mountainMat = new THREE.MeshStandardMaterial({
      map: tex.rockAlbedo,
      normalMap: tex.rockNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: tex.rockRough,
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.04
    });

    const heroPart = SA.mountain && SA.mountain.hero_peak;
    const spirePart = SA.mountain && SA.mountain.spire_peak;

    // Hero Sacred Central Karst Massif (Sculta SDF base + alpine crags, Y=0 at foot)
    const heroGeo = prepareScultaPeak(heroPart, 1.7, 0.56, 11.5);
    const heroMountain = new THREE.Mesh(heroGeo, mountainMat);
    heroMountain.position.set(0, -6, 0);
    heroMountain.castShadow = true;
    heroMountain.receiveShadow = true;
    scene.add(heroMountain);
    scultaPartCount++;

    // Hero secondary towering alpine snow peak behind central massif (clear of orbit path!)
    const backPeakGeo = prepareScultaPeak(heroPart, 9.3, 0.42, 13.0);
    const backPeak = new THREE.Mesh(backPeakGeo, mountainMat);
    backPeak.position.set(-68, -6, -238);
    backPeak.scale.set(1.06, 1.32, 1.06);
    backPeak.rotation.y = 1.2;
    backPeak.castShadow = true;
    backPeak.receiveShadow = true;
    scene.add(backPeak);
    scultaPartCount++;

    // Twin dramatic flanking cliff shoulders
    const shoulderL = new THREE.Mesh(prepareScultaPeak(spirePart, 4.1, 0.78, 8.0), mountainMat);
    shoulderL.position.set(-54, -8, 30);
    shoulderL.scale.set(1.18, 0.72, 1.18);
    shoulderL.castShadow = true; shoulderL.receiveShadow = true;
    scene.add(shoulderL);
    scultaPartCount++;

    const shoulderR = new THREE.Mesh(prepareScultaPeak(spirePart, 6.8, 0.80, 7.5), mountainMat);
    shoulderR.position.set(52, -8, 26);
    shoulderR.scale.set(1.14, 0.67, 1.14);
    shoulderR.rotation.y = 2.1;
    shoulderR.castShadow = true; shoulderR.receiveShadow = true;
    scene.add(shoulderR);
    scultaPartCount++;

    // Distant jagged Karst spire rings (20 Sculta SDF spires)
    const spireGeos = [
      prepareScultaPeak(spirePart, 11.4, 0.68, 9.0),
      prepareScultaPeak(spirePart, 17.9, 0.58, 10.5),
      prepareScultaPeak(spirePart, 24.2, 0.74, 8.5)
    ];
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const dist = i < 10 ? 310 + rng() * 110 : 540 + rng() * 240;
      const sGeo = spireGeos[i % spireGeos.length];
      const spire = new THREE.Mesh(sGeo, mountainMat);
      const sc = i < 10 ? 0.82 + rng() * 0.52 : 1.15 + rng() * 0.85;
      spire.position.set(Math.cos(ang) * dist, -12, Math.sin(ang) * dist);
      spire.scale.set(sc * (0.9 + rng() * 0.35), sc * (0.88 + rng() * 0.42), sc * (0.9 + rng() * 0.35));
      spire.rotation.y = rng() * Math.PI * 2;
      spire.castShadow = i < 10;
      spire.receiveShadow = true;
      scene.add(spire);
      scultaPartCount++;
    }

    // Continuous Valley Terrain with sculpted hills around the lake basin
    const terrainSize = 2600;
    const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, 96, 96);
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position;
    const tCols = new Float32Array(tPos.count * 3);
    for (let i = 0; i < tPos.count; i++) {
      const x = tPos.getX(i), z = tPos.getZ(i);
      const r = Math.sqrt(x * x + z * z);
      const basin = smoothstep(80, 260, r);
      const ridgeRim = smoothstep(420, 1180, r);
      const h = -7.5 + fbm2(x * 0.008 + 3.1, z * 0.008 - 1.7, 4) * 32 * basin +
        ridgeRim * (85 + fbm2(x * 0.004, z * 0.004, 4) * 180) +
        (r < 110 ? Math.max(0, 1.0 - r / 110) * 14 : 0);
      tPos.setY(i, h);

      const n = fbm2(x * 0.025, z * 0.025, 3);
      if (h < 1.2) {
        // Sandy/pebble shore under water
        tCols[i * 3 + 0] = 0.20;
        tCols[i * 3 + 1] = 0.24;
        tCols[i * 3 + 2] = 0.22;
      } else if (h < 55) {
        // Lush forest floor & meadow
        tCols[i * 3 + 0] = lerp(0.08, 0.18, n);
        tCols[i * 3 + 1] = lerp(0.22, 0.36, n);
        tCols[i * 3 + 2] = lerp(0.09, 0.16, n);
      } else {
        // Distant alpine slate hills
        tCols[i * 3 + 0] = lerp(0.26, 0.56, smoothstep(70, 210, h));
        tCols[i * 3 + 1] = lerp(0.32, 0.62, smoothstep(70, 210, h));
        tCols[i * 3 + 2] = lerp(0.36, 0.70, smoothstep(70, 210, h));
      }
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    terrainGeo.computeVertexNormals();
    const terrain = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02
      })
    );
    terrain.receiveShadow = true;
    scene.add(terrain);

    // Helper: estimate terrain Y for instancing flora accurately
    function sampleTerrainY(x, z) {
      const r = Math.sqrt(x * x + z * z);
      const basin = smoothstep(80, 260, r);
      const ridgeRim = smoothstep(420, 1180, r);
      return -7.5 + fbm2(x * 0.008 + 3.1, z * 0.008 - 1.7, 4) * 32 * basin +
        ridgeRim * (85 + fbm2(x * 0.004, z * 0.004, 4) * 180) +
        (r < 110 ? Math.max(0, 1.0 - r / 110) * 14 : 0);
    }

    return { heroMountain, backPeak, mountainMat, sampleTerrainY, scultaPartCount };
  }

  // --------------------------------------------------------------------------
  // 35. SCULTA-PIPE WATERTIGHT ARCHITECTURE: PAGODAS, PAIFANG GATE, BRIDGE, LANTERNS
  //     All base meshes authored & verified (WT=ok NM=0 B=0) with sculta-3d
  // --------------------------------------------------------------------------
  function buildArchitecture(scene, tex, mountainMat) {
    const SA = global.SCULTA_ASSETS || {};
    let scultaPartCount = 0;

    const matRed = new THREE.MeshStandardMaterial({
      color: 0xb5241c,
      roughnessMap: tex.microRough,
      roughness: 0.46,
      metalness: 0.18
    });
    const matWall = new THREE.MeshStandardMaterial({
      color: 0xf4eee0,
      roughnessMap: tex.microRough,
      roughness: 0.84,
      metalness: 0.02
    });
    const matStone = new THREE.MeshStandardMaterial({
      map: tex.rockAlbedo,
      normalMap: tex.rockNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: tex.rockRough,
      color: 0xcbd2d9,
      roughness: 0.84,
      metalness: 0.06
    });
    const matRoof = new THREE.MeshStandardMaterial({
      map: tex.tileAlbedo,
      normalMap: tex.tileNormal,
      roughnessMap: tex.tileRough,
      metalnessMap: tex.tileMetal,
      roughness: 0.52,
      metalness: 0.36,
      side: THREE.DoubleSide
    });
    const matGold = new THREE.MeshStandardMaterial({
      color: 0xe8b846,
      roughnessMap: tex.microRough,
      roughness: 0.28,
      metalness: 0.92
    });
    const matBronze = new THREE.MeshStandardMaterial({
      color: 0x3b3126,
      roughnessMap: tex.microRough,
      roughness: 0.46,
      metalness: 0.82
    });
    const matLantern = new THREE.MeshStandardMaterial({
      color: 0xffb34d,
      emissive: 0xff6e18,
      emissiveIntensity: 3.6,
      roughness: 0.38
    });
    const matWin = new THREE.MeshStandardMaterial({
      color: 0xffdc92,
      emissive: 0xff8c28,
      emissiveIntensity: 2.4
    });
    const haloMat = new THREE.SpriteMaterial({
      map: tex.glowTex,
      color: 0xff9b38,
      transparent: true,
      opacity: 0.76,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const lanternLights = [];
    const lanternPositions = []; // world-space { x, y, z, scale } for InstancedMesh!

    function addLanternPoint(x, y, z, scale) {
      lanternPositions.push({ x, y, z, scale });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.set(5.4 * scale, 5.4 * scale, 1);
      halo.position.set(x, y + 0.85 * scale, z);
      scene.add(halo);
    }

    // Build shared watertight Sculta geometries for Pagoda
    const pg = SA.pagoda ? {
      base: buildScultaGeometry(SA.pagoda.base, 0.08),
      walls: buildScultaGeometry(SA.pagoda.walls, 0.12),
      columns: buildScultaGeometry(SA.pagoda.columns, 0.16),
      roofs: buildScultaGeometry(SA.pagoda.roofs, 0.12),
      finial: buildScultaGeometry(SA.pagoda.finial, 0.22)
    } : null;

    function placeScultaPagoda(pos, rotY, scale, addLight) {
      if (!pg) return;
      const g = new THREE.Group();
      const parts = [
        [pg.base, matStone],
        [pg.walls, matWall],
        [pg.columns, matRed],
        [pg.roofs, matRoof],
        [pg.finial, matGold]
      ];
      parts.forEach(([geo, mat]) => {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
        scultaPartCount++;
      });

      // Warm glowing paper sanctuary windows along Tier 1 & Tier 2 walls
      [[6.8, 3.96, 2.8, 2.4], [14.2, 3.06, 2.2, 2.0]].forEach(([wy, d, ww, wh]) => {
        for (let s = 0; s < 4; s++) {
          const ang = (s * Math.PI) / 2;
          const wm = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), matWin);
          wm.position.set(Math.sin(ang) * d, wy, Math.cos(ang) * d);
          wm.rotation.y = ang;
          g.add(wm);
        }
      });

      g.position.set(pos[0], pos[1], pos[2]);
      g.rotation.y = rotY;
      g.scale.setScalar(scale);
      scene.add(g);

      // Register world-space eave corners for instanced Sculta hanging lanterns
      const cosR = Math.cos(rotY), sinR = Math.sin(rotY);
      [[-6.8, 7.2, -6.8], [6.8, 7.2, -6.8], [6.8, 7.2, 6.8], [-6.8, 7.2, 6.8],
       [-5.4, 14.5, -5.4], [5.4, 14.5, -5.4], [5.4, 14.5, 5.4], [-5.4, 14.5, 5.4]].forEach(([lx, ly, lz]) => {
        const wx = pos[0] + (lx * cosR + lz * sinR) * scale;
        const wy = pos[1] + ly * scale;
        const wz = pos[2] + (-lx * sinR + lz * cosR) * scale;
        addLanternPoint(wx, wy, wz, 0.85 * scale);
      });

      if (addLight) {
        const pl = new THREE.PointLight(0xff8c30, 82, 130, 1.5);
        pl.position.set(pos[0], pos[1] + 10 * scale, pos[2] + 5 * scale);
        scene.add(pl);
        lanternLights.push(pl);
      }
    }

    // 5 Sacred Sculta Pagodas crowning cliff terraces & summit (prominent along orbit!)
    const pagodaPlacements = [
      { pos: [26, 34, 62], rotY: 0.35, s: 1.38, light: true },     // Front-right waterfall terrace
      { pos: [-38, 44, 58], rotY: -0.45, s: 1.28, light: true },   // Front-left bridge terrace
      { pos: [56, 58, -18], rotY: -1.4, s: 1.22, light: true },    // East cliff monastery
      { pos: [-54, 72, -16], rotY: 1.5, s: 1.22, light: true },    // West cliff monastery
      { pos: [0, 144, 4], rotY: 0.15, s: 1.18, light: true }       // Grand Summit Sanctuary
    ];
    pagodaPlacements.forEach((p) => placeScultaPagoda(p.pos, p.rotY, p.s, p.light));

    // Sculta 3-Arch Carved Stone Bridge spanning front ravine
    if (SA.bridge && SA.bridge.bridge_body) {
      const brGeo = buildScultaGeometry(SA.bridge.bridge_body, 0.08);
      const bridgeMesh = new THREE.Mesh(brGeo, matStone);
      bridgeMesh.position.set(0, 34, 88);
      bridgeMesh.scale.set(2.15, 1.65, 1.85);
      bridgeMesh.rotation.y = 0.08;
      bridgeMesh.castShadow = true;
      bridgeMesh.receiveShadow = true;
      scene.add(bridgeMesh);
      scultaPartCount++;

      // Warm flickering lantern glow illuminating the carved stone arches
      const brLight = new THREE.PointLight(0xff9436, 95, 110, 1.4);
      brLight.position.set(0, 50, 96);
      scene.add(brLight);
      lanternLights.push(brLight);

      // Glowing Sculta lanterns along both sides of the stone bridge posts
      for (let i = -3; i <= 3; i += 2) {
        addLanternPoint(i * 9.5, 48.5, 93.2, 0.95);
        addLanternPoint(i * 9.5, 48.5, 82.8, 0.95);
      }
    }

    // 2 Sacred Sculta Paifang Cloud Gates (front valley avenue + upper summit approach)
    if (SA.gate) {
      const gtFrameGeo = buildScultaGeometry(SA.gate.gate_frame, 0.14);
      const gtRoofGeo = buildScultaGeometry(SA.gate.gate_roof, 0.14);
      [
        { pos: [0, 2, 128], rotY: 0.08, s: 1.85 },
        { pos: [-16, 86, 52], rotY: -0.32, s: 1.22 }
      ].forEach((gp) => {
        const g = new THREE.Group();
        const mf = new THREE.Mesh(gtFrameGeo, matRed);
        mf.castShadow = true; mf.receiveShadow = true;
        const mr = new THREE.Mesh(gtRoofGeo, matRoof);
        mr.castShadow = true; mr.receiveShadow = true;
        g.add(mf, mr);
        g.position.set(gp.pos[0], gp.pos[1], gp.pos[2]);
        g.rotation.y = gp.rotY;
        g.scale.setScalar(gp.s);
        scene.add(g);
        scultaPartCount += 2;
        addLanternPoint(gp.pos[0] - 6.2 * gp.s, gp.pos[1] + 6.4 * gp.s, gp.pos[2], 1.1);
        addLanternPoint(gp.pos[0] + 6.2 * gp.s, gp.pos[1] + 6.4 * gp.s, gp.pos[2], 1.1);
      });
    }

    // INSTANCED Sculta Hanging Imperial Lanterns (globe + bronze hex caps/ring/tassel!)
    if (SA.lantern && lanternPositions.length > 0) {
      const lGlobeGeo = buildScultaGeometry(SA.lantern.lantern_globe, 0.5);
      const lTrimGeo = buildScultaGeometry(SA.lantern.lantern_trim, 0.5);
      const globeInst = new THREE.InstancedMesh(lGlobeGeo, matLantern, lanternPositions.length);
      const trimInst = new THREE.InstancedMesh(lTrimGeo, matBronze, lanternPositions.length);
      const dummy = new THREE.Object3D();
      lanternPositions.forEach((lp, i) => {
        dummy.position.set(lp.x, lp.y, lp.z);
        dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
        dummy.scale.setScalar(lp.scale);
        dummy.updateMatrix();
        globeInst.setMatrixAt(i, dummy.matrix);
        trimInst.setMatrixAt(i, dummy.matrix);
      });
      globeInst.instanceMatrix.needsUpdate = true;
      trimInst.instanceMatrix.needsUpdate = true;
      scene.add(globeInst, trimInst);
      scultaPartCount += 2;
    }

    // Distant glowing golden valley village beacons (Ref Image 2!)
    const villageGroup = new THREE.Group();
    const vLightMat = new THREE.MeshBasicMaterial({ color: 0xffc66d });
    const vRng = makeRng(90210);
    for (let i = 0; i < 48; i++) {
      const ang = 0.8 + (vRng() - 0.5) * 1.1;
      const dist = 165 + vRng() * 90;
      const vx = Math.cos(ang) * dist, vz = Math.sin(ang) * dist;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.75 + vRng() * 0.65, 6, 6), vLightMat);
      dot.position.set(vx, 3.0 + vRng() * 7.0, vz);
      villageGroup.add(dot);
    }
    scene.add(villageGroup);

    return { matLantern, lanternLights, scultaPartCount };
  }

  // --------------------------------------------------------------------------
  // 40. INSTANCING: SCULTA HUANGSHAN PINES, ALPINE SHRUBS & GLIDING BIRDS
  // --------------------------------------------------------------------------
  function buildInstancedFloraAndBirds(scene, tex, sampleTerrainY, rng) {
    const SA = global.SCULTA_ASSETS || {};
    let scultaPartCount = 0;

    // --- A. Multi-Tiered Sculta Huangshan Pine Prototype (Trunk + Canopy) ---
    const trunkGeo = buildScultaGeometry(SA.pine.pine_trunk, 0.35);
    const canopyGeo = buildScultaGeometry(SA.pine.pine_canopy, 0.25);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: tex.barkAlbedo,
      normalMap: tex.barkNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: tex.barkRough,
      roughness: 0.92,
      metalness: 0.02
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x266230,
      roughnessMap: tex.microRough,
      roughness: 0.84,
      metalness: 0.02
    });

    const PINE_COUNT = 1400;
    const pineTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, PINE_COUNT);
    const pineCanopies = new THREE.InstancedMesh(canopyGeo, canopyMat, PINE_COUNT);
    pineTrunks.castShadow = true;
    pineTrunks.receiveShadow = true;
    pineCanopies.castShadow = true;
    pineCanopies.receiveShadow = true;
    scultaPartCount += 2;
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    for (let i = 0; i < PINE_COUNT; i++) {
      let x, y, z, sc;
      if (i < 420) {
        // Cliff-clinging pines hugging hero mountain ledges (Ref Image 1)
        const ang = rng() * Math.PI * 2;
        const elev = rng(); // 0 = base, 1 = mid cliff
        const rad = lerp(66, 26, elev) + (rng() - 0.5) * 14;
        x = Math.cos(ang) * rad;
        z = Math.sin(ang) * rad;
        y = 14 + elev * 78;
        sc = 0.72 + rng() * 0.65;
      } else {
        // Lush forest blanket encircling valley & hills (guaranteed above lake shoreline)
        const ang = rng() * Math.PI * 2;
        let rad = 115 + Math.pow(rng(), 0.75) * 420;
        x = Math.cos(ang) * rad;
        z = Math.sin(ang) * rad;
        y = sampleTerrainY(x, z);
        if (y < 2.2) {
          rad += 95;
          x = Math.cos(ang) * rad;
          z = Math.sin(ang) * rad;
          y = Math.max(2.2, sampleTerrainY(x, z));
        }
        sc = 0.9 + rng() * 1.45;
      }
      dummy.position.set(x, y, z);
      dummy.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI * 2, (rng() - 0.5) * 0.14);
      dummy.scale.set(sc, sc * (0.9 + rng() * 0.35), sc);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(i, dummy.matrix);
      pineCanopies.setMatrixAt(i, dummy.matrix);

      // Rich emerald-olive-jade natural canopy variation
      const gVar = rng();
      tint.setRGB(lerp(0.68, 1.18, gVar), lerp(0.78, 1.24, gVar), lerp(0.62, 1.02, gVar));
      pineCanopies.setColorAt(i, tint);
    }
    pineTrunks.instanceMatrix.needsUpdate = true;
    pineCanopies.instanceMatrix.needsUpdate = true;
    if (pineCanopies.instanceColor) pineCanopies.instanceColor.needsUpdate = true;
    scene.add(pineTrunks, pineCanopies);

    // --- B. Instanced Alpine Wildflowers & Shrubs on sunny lower slopes (Ref Image 3) ---
    const bushGeo = new THREE.DodecahedronGeometry(1.4, 0);
    bushGeo.scale(1.2, 0.75, 1.2);
    const bushMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.0 });
    const BUSH_COUNT = 550;
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, BUSH_COUNT);
    const flowerPalette = [0x2a6128, 0x3b7a30, 0x9b6ed1, 0xe8b63a, 0xe86c8c, 0xdfe8f0];
    let bushPlaced = 0;
    for (let i = 0; i < BUSH_COUNT; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 85 + rng() * 220;
      const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
      const y = sampleTerrainY(x, z) + 0.5;
      if (y < 2.2) continue;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const s = 0.6 + rng() * 1.1;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      bushes.setMatrixAt(bushPlaced, dummy.matrix);
      tint.setHex(flowerPalette[bushPlaced % flowerPalette.length]);
      bushes.setColorAt(bushPlaced, tint);
      bushPlaced++;
    }
    bushes.count = bushPlaced;
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    scene.add(bushes);

    // --- C. Instanced Gliding Mountain Cranes circling the spires ---
    const birdGeo = new THREE.BufferGeometry();
    const bv = new Float32Array([
      0, 0, 1.2, -2.4, 0.2, -0.4, 0, 0, -0.8,
      0, 0, 1.2, 0, 0, -0.8, 2.4, 0.2, -0.4
    ]);
    birdGeo.setAttribute('position', new THREE.BufferAttribute(bv, 3));
    birdGeo.computeVertexNormals();
    const BIRD_COUNT = 26;
    const birds = new THREE.InstancedMesh(
      birdGeo,
      new THREE.MeshBasicMaterial({ color: 0xfff8ee, side: THREE.DoubleSide }),
      BIRD_COUNT
    );
    const birdData = [];
    for (let i = 0; i < BIRD_COUNT; i++) {
      birdData.push({
        ang: rng() * Math.PI * 2,
        rad: 215 + rng() * 145,
        y: 82 + rng() * 88,
        speed: 0.08 + rng() * 0.08,
        scale: 0.8 + rng() * 0.65,
        phase: rng() * Math.PI * 2
      });
    }
    scene.add(birds);

    function updateBirds(t) {
      for (let i = 0; i < BIRD_COUNT; i++) {
        const b = birdData[i];
        const a = b.ang + t * b.speed;
        const x = Math.cos(a) * b.rad;
        const z = Math.sin(a) * b.rad;
        const y = b.y + Math.sin(t * 0.9 + b.phase) * 3.5;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, -a, Math.sin(t * 5.2 + b.phase) * 0.28);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        birds.setMatrixAt(i, dummy.matrix);
      }
      birds.instanceMatrix.needsUpdate = true;
    }

    return { updateBirds, scultaPartCount };
  }

  // --------------------------------------------------------------------------
  // 45. VOLUMETRIC-LOOK SCULPTED SCULTA CUMULUS CLOUD BANKS (Rim-Light Shader)
  // --------------------------------------------------------------------------
  function buildClouds(scene, sunDir, rng) {
    const SA = global.SCULTA_ASSETS || {};
    // Watertight Sculta SDF cloud cluster normalized to unit radius (~1.0)
    const cloudGeo = buildScultaGeometry(SA.cloud.cloud_puff, 0.05, { scale: 1.0 / 20.0 });
    const scultaPartCount = 1;

    const cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: sunDir.clone().normalize() },
        uTopCol: { value: new THREE.Color(0xfffaf0) },
        uMidCol: { value: new THREE.Color(0xf2e6d6) },
        uBotCol: { value: new THREE.Color(0x88a9cb) },
        uFogCol: { value: new THREE.Color(0xb9d6ec) }
      },
      vertexShader: `
        varying vec3 vNorm;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vNorm;
        varying vec3 vWorldPos;
        uniform vec3 uSunDir;
        uniform vec3 uTopCol;
        uniform vec3 uMidCol;
        uniform vec3 uBotCol;
        uniform vec3 uFogCol;
        void main() {
          vec3 n = normalize(vNorm);
          vec3 v = normalize(cameraPosition - vWorldPos);
          float ndl = dot(n, uSunDir) * 0.5 + 0.5;
          float up = n.y * 0.5 + 0.5;
          vec3 col = mix(uBotCol, uMidCol, smoothstep(0.15, 0.62, up));
          col = mix(col, uTopCol, smoothstep(0.45, 0.95, ndl * 0.65 + up * 0.45));
          // Silver-lining forward scatter rim
          float rimBase = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          float silver = pow(max(dot(-v, uSunDir), 0.0), 5.0) * rimBase;
          col += vec3(1.0, 0.92, 0.72) * silver * 0.65;
          // Gentle aerial haze fade + wispy soft billowy edge transparency
          float dist = length(cameraPosition - vWorldPos);
          float fogAmt = smoothstep(280.0, 1450.0, dist);
          col = mix(col, uFogCol, fogAmt * 0.70);
          float ndv = clamp(dot(n, v), 0.0, 1.0);
          float puff = 0.5 + 0.5 * sin(vWorldPos.x * 0.065 + vWorldPos.z * 0.055) * cos(vWorldPos.y * 0.09);
          float softEdge = smoothstep(0.08, 0.78, ndv + (puff - 0.5) * 0.24);
          float nearFade = smoothstep(25.0, 80.0, dist);
          gl_FragColor = vec4(col, softEdge * nearFade * 0.72);
        }
      `
    });

    const CLOUD_COUNT = 135;
    const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_COUNT);
    const baseData = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < CLOUD_COUNT; i++) {
      let ang, dist, y, sx, sy, sz;
      if (i < 75) {
        // Sea-of-clouds blanket rolling outside the lake/flight path (Ref Image 1 & 2)
        ang = (i / 75) * Math.PI * 2 + (rng() - 0.5) * 0.25;
        dist = 245 + rng() * 340;
        y = 14 + rng() * 26;
        sx = 48 + rng() * 52;
        sy = 26 + rng() * 20;
        sz = 42 + rng() * 48;
      } else if (i < 110) {
        // Dramatic mid-horizon cumulus towers flanking distant peaks
        ang = rng() * Math.PI * 2;
        dist = 420 + rng() * 360;
        y = 65 + rng() * 75;
        sx = 58 + rng() * 68;
        sy = 42 + rng() * 40;
        sz = 52 + rng() * 60;
      } else {
        // Sparse sunlit upper-sky clouds behind the peak (keeping flight path wide open!)
        ang = rng() * Math.PI * 2;
        dist = 360 + rng() * 380;
        y = 178 + rng() * 65;
        sx = 42 + rng() * 54;
        sy = 26 + rng() * 24;
        sz = 36 + rng() * 44;
      }
      baseData.push({ ang, dist, y, sx, sy, sz, rotY: rng() * Math.PI * 2, drift: 0.004 + rng() * 0.006 });
    }
    scene.add(clouds);

    function updateClouds(t) {
      for (let i = 0; i < CLOUD_COUNT; i++) {
        const c = baseData[i];
        const a = c.ang + t * c.drift;
        dummy.position.set(Math.cos(a) * c.dist, c.y + Math.sin(t * 0.35 + i) * 1.4, Math.sin(a) * c.dist);
        dummy.rotation.set(0, c.rotY + t * 0.01, 0);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        clouds.setMatrixAt(i, dummy.matrix);
      }
      clouds.instanceMatrix.needsUpdate = true;
    }

    return { updateClouds, scultaPartCount };
  }

  // --------------------------------------------------------------------------
  // 50. CUSTOM GLSL WATER SHADER & ANIMATED CASCADING WATERFALLS
  // --------------------------------------------------------------------------
  function buildWaterAndWaterfalls(scene, sunDir) {
    // Reflective Alpine Lake & Valley Waters
    const waterGeo = new THREE.CircleGeometry(420, 72);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone().normalize() },
        uDeepCol: { value: new THREE.Color(0x0b2d47) },
        uShallowCol: { value: new THREE.Color(0x1f768a) },
        uSkyCol: { value: new THREE.Color(0x76b0df) },
        uSunCol: { value: new THREE.Color(0xffeed0) }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 p = position;
          float w = sin(p.x * 0.09 + uTime * 1.6) * cos(p.z * 0.08 - uTime * 1.2) * 0.35;
          p.y += w;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uDeepCol;
        uniform vec3 uShallowCol;
        uniform vec3 uSkyCol;
        uniform vec3 uSunCol;

        float wave(vec2 p, float t) {
          float w = 0.0;
          w += sin(p.x * 0.24 + t * 2.1 + sin(p.y * 0.16)) * 0.35;
          w += sin(p.y * 0.38 - t * 1.7 + cos(p.x * 0.21)) * 0.25;
          w += sin((p.x + p.y) * 0.55 + t * 2.8) * 0.15;
          w += cos((p.x - p.y * 1.2) * 0.85 - t * 3.1) * 0.08;
          return w;
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float eps = 0.35;
          float h0 = wave(p, uTime);
          float hx = wave(p + vec2(eps, 0.0), uTime);
          float hz = wave(p + vec2(0.0, eps), uTime);
          vec3 n = normalize(vec3((h0 - hx) * 0.65, 1.0, (h0 - hz) * 0.65));

          vec3 v = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.6);
          fresnel = clamp(fresnel * 0.92 + 0.08, 0.0, 1.0);

          float r = length(p);
          float depthT = smoothstep(55.0, 160.0, r);
          vec3 baseCol = mix(uShallowCol, uDeepCol, depthT);

          // Animated turquoise caustics shimmer near mountain base
          float caustic = pow(max(0.0, sin(p.x * 0.4 + h0 * 2.5) * cos(p.y * 0.4 - uTime * 1.4)), 4.0);
          baseCol += vec3(0.18, 0.55, 0.60) * caustic * (1.0 - depthT) * 0.45;

          // Sky reflection + crisp glittering sun specular path
          vec3 reflDir = reflect(-v, n);
          vec3 reflCol = mix(uSkyCol, uSunCol, pow(max(dot(reflDir, uSunDir), 0.0), 6.0));
          vec3 col = mix(baseCol, reflCol, fresnel);

          vec3 halfV = normalize(uSunDir + v);
          float spec = pow(max(dot(n, halfV), 0.0), 160.0);
          col += uSunCol * spec * 2.6;

          // Shore foam rings around mountain & plunge pools
          float shoreFoam = smoothstep(68.0, 56.0, r) + smoothstep(0.55, 0.78, h0) * (1.0 - depthT) * 0.28;
          col = mix(col, vec3(0.88, 0.95, 1.0), clamp(shoreFoam * 0.55, 0.0, 0.75));

          gl_FragColor = vec4(col, 0.92);
        }
      `
    });
    const lake = new THREE.Mesh(waterGeo, waterMat);
    lake.position.y = 0.8;
    scene.add(lake);

    // Animated Cascading Waterfalls hugging the cliffs (Ref Image 1)
    const fallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunCol: { value: new THREE.Color(0xfff4de) }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uSunCol;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
        }

        void main() {
          float s1 = noise(vec2(vUv.x * 12.0, vUv.y * 6.0 - uTime * 3.8));
          float s2 = noise(vec2(vUv.x * 24.0 + 3.1, vUv.y * 12.0 - uTime * 5.6));
          float foam = smoothstep(0.32, 0.86, s1 * 0.65 + s2 * 0.35);
          float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
          float topFade = smoothstep(1.0, 0.90, vUv.y);
          float botSpray = smoothstep(0.18, 0.0, vUv.y) * 0.45;
          vec3 col = mix(vec3(0.45, 0.78, 0.96), vec3(0.95, 0.98, 1.0), foam + botSpray);
          col *= mix(vec3(0.88, 0.94, 1.0), uSunCol * 1.15, foam * 0.45);
          float alpha = (0.48 + foam * 0.48 + botSpray * 0.3) * edgeFade * topFade;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
        }
      `
    });

    const waterfallPaths = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(24, 92, 34),
        new THREE.Vector3(31, 66, 46),
        new THREE.Vector3(38, 34, 58),
        new THREE.Vector3(44, 0, 68)
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-22, 86, 36),
        new THREE.Vector3(-28, 56, 48),
        new THREE.Vector3(-34, 24, 62),
        new THREE.Vector3(-38, 0, 72)
      ])
    ];
    const plungePools = [];
    waterfallPaths.forEach((curve) => {
      const segs = 28;
      const pos = [], uvs = [], idx = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = curve.getPointAt(t);
        const w = lerp(2.2, 6.2, t);
        const out = new THREE.Vector3(p.x, 0, p.z).normalize();
        const side = new THREE.Vector3(-out.z, 0, out.x);
        pos.push(p.x - side.x * w, p.y, p.z - side.z * w);
        pos.push(p.x + side.x * w, p.y, p.z + side.z * w);
        uvs.push(0, 1.0 - t, 1, 1.0 - t);
        if (i < segs) {
          const a = i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      scene.add(new THREE.Mesh(g, fallMat));
      plungePools.push(curve.getPointAt(1));
    });

    function updateWater(t) {
      waterMat.uniforms.uTime.value = t;
      fallMat.uniforms.uTime.value = t;
    }

    return { updateWater, plungePools };
  }

  // --------------------------------------------------------------------------
  // 60. HERO 3D DRAGON: CONTINUOUS LOFTED BODY, SCULPTED HEAD, CAMBERED WINGS
  // --------------------------------------------------------------------------
  function buildDragon(scene, tex) {
    const SA = global.SCULTA_ASSETS || {};
    let scultaPartCount = 0;
    const dragonRoot = new THREE.Group();
    scene.add(dragonRoot);

    // Rich PBR iridescent slate-teal dragon scales (Ref Image 2)
    const scaleMat = new THREE.MeshPhysicalMaterial({
      map: tex.scaleAlbedo,
      normalMap: tex.scaleNormal,
      normalScale: new THREE.Vector2(1.6, 1.6),
      roughnessMap: tex.scaleRough,
      metalnessMap: tex.scaleMetal,
      emissiveMap: tex.scaleEmissive,
      emissive: new THREE.Color(0xff5500),
      emissiveIntensity: 0.08,
      roughness: 0.55,
      metalness: 0.65,
      clearcoat: 0.55,
      clearcoatRoughness: 0.28,
      side: THREE.DoubleSide
    });

    const bellyMat = new THREE.MeshStandardMaterial({
      map: tex.bellyAlbedo,
      normalMap: tex.bellyNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.45,
      metalness: 0.35
    });

    const hornMat = new THREE.MeshStandardMaterial({
      map: tex.hornAlbedo,
      normalMap: tex.hornNormal,
      roughnessMap: tex.hornRough,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughness: 0.46,
      metalness: 0.48
    });

    const crestMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d52,
      emissive: 0x6b2806,
      emissiveIntensity: 0.08,
      roughnessMap: tex.microRough,
      roughness: 0.48,
      metalness: 0.34,
      side: THREE.DoubleSide
    });

    const eyeMat = new THREE.MeshBasicMaterial({ map: tex.eyeTex });

    // Translucent backlit leathery wing membrane with roughness micro-variation (Ref Image 3)
    const wingMembraneMat = new THREE.MeshPhysicalMaterial({
      map: tex.wingAlbedo,
      normalMap: tex.wingNormal,
      roughnessMap: tex.wingRough,
      normalScale: new THREE.Vector2(1.25, 1.25),
      emissive: new THREE.Color(0xd96e26),
      emissiveMap: tex.wingAlbedo,
      emissiveIntensity: 0.28, // backlit subsurface amber glow!
      roughness: 0.68,
      metalness: 0.08,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide
    });

    // --- A. Continuous Lofted Serpentine Body (NO sphere caterpillar!) ---
    const BODY_SEGS = 64;
    const BODY_RAD = 14;
    const bodyStride = BODY_RAD + 1;
    const bodyVertCount = (BODY_SEGS + 1) * bodyStride;
    const bodyPos = new Float32Array(bodyVertCount * 3);
    const bodyUv = new Float32Array(bodyVertCount * 2);
    const bodyIdx = [];

    for (let i = 0; i <= BODY_SEGS; i++) {
      for (let j = 0; j <= BODY_RAD; j++) {
        const idx = i * bodyStride + j;
        bodyUv[idx * 2 + 0] = j / BODY_RAD;
        bodyUv[idx * 2 + 1] = i / BODY_SEGS;
      }
      if (i < BODY_SEGS) {
        for (let j = 0; j < BODY_RAD; j++) {
          const a = i * bodyStride + j;
          const b = (i + 1) * bodyStride + j;
          const c = (i + 1) * bodyStride + j + 1;
          const d = i * bodyStride + j + 1;
          bodyIdx.push(a, b, d, b, c, d);
        }
      }
    }
    const bodyGeo = new THREE.BufferGeometry();
    bodyGeo.setAttribute('position', new THREE.BufferAttribute(bodyPos, 3));
    bodyGeo.setAttribute('uv', new THREE.BufferAttribute(bodyUv, 2));
    bodyGeo.setIndex(bodyIdx);
    const bodyMesh = new THREE.Mesh(bodyGeo, scaleMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.frustumCulled = false;
    dragonRoot.add(bodyMesh);

    // Continuous ventral golden belly keel strip running underneath the body
    const BELLY_RAD = 6;
    const bellyStride = BELLY_RAD + 1;
    const bellyPos = new Float32Array((BODY_SEGS + 1) * bellyStride * 3);
    const bellyUv = new Float32Array((BODY_SEGS + 1) * bellyStride * 2);
    const bellyIdx = [];
    for (let i = 0; i <= BODY_SEGS; i++) {
      for (let j = 0; j <= BELLY_RAD; j++) {
        const idx = i * bellyStride + j;
        bellyUv[idx * 2 + 0] = j / BELLY_RAD;
        bellyUv[idx * 2 + 1] = (i / BODY_SEGS) * 6.0;
      }
      if (i < BODY_SEGS) {
        for (let j = 0; j < BELLY_RAD; j++) {
          const a = i * bellyStride + j;
          const b = (i + 1) * bellyStride + j;
          const c = (i + 1) * bellyStride + j + 1;
          const d = i * bellyStride + j + 1;
          bellyIdx.push(a, b, d, b, c, d);
        }
      }
    }
    const bellyGeo = new THREE.BufferGeometry();
    bellyGeo.setAttribute('position', new THREE.BufferAttribute(bellyPos, 3));
    bellyGeo.setAttribute('uv', new THREE.BufferAttribute(bellyUv, 2));
    bellyGeo.setIndex(bellyIdx);
    const bellyMesh = new THREE.Mesh(bellyGeo, bellyMat);
    bellyMesh.receiveShadow = true;
    bellyMesh.frustumCulled = false;
    dragonRoot.add(bellyMesh);

    // Continuous Dorsal Spine Crest Ribbon (swept serrated spines)
    const spineGeo = new THREE.ConeGeometry(0.42, 2.2, 4);
    spineGeo.rotateX(-0.55);
    spineGeo.translate(0, 1.0, 0);
    const dorsalSpines = new THREE.InstancedMesh(spineGeo, hornMat, BODY_SEGS);
    dorsalSpines.castShadow = true;
    dorsalSpines.frustumCulled = false;
    dragonRoot.add(dorsalSpines);

    // Anatomical radius profile along dragon spine t ∈ [0..1] (0=neck, 1=tail tip)
    function bodyRadius(t) {
      if (t < 0.08) return lerp(2.05, 2.65, t / 0.08);       // Muscular neck
      if (t < 0.24) return lerp(2.65, 3.65, smoothstep(0.08, 0.22, t)); // Broad chest/thorax
      if (t < 0.50) return lerp(3.65, 2.35, (t - 0.24) / 0.26); // Tapered abdomen
      return lerp(2.35, 0.22, Math.pow((t - 0.50) / 0.50, 0.85)); // Graceful whip tail
    }

    // --- B. Sculpted Watertight Sculta-Pipe Dragon Head (+Z Forward, Ref Image 2) ---
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0, 0);
    dragonRoot.add(headGroup);

    const DH = SA.dragon_head;
    const eyeGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffb32e,
      emissive: 0xff6e12,
      emissiveIntensity: 1.35,
      roughness: 0.14,
      metalness: 0.10
    });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0a0502 });

    // Balanced 1:1 triplanar scale material for Sculta head & upper wing arms
    const headScaleAlbedo = tex.scaleAlbedo.clone(); headScaleAlbedo.repeat.set(1, 1); headScaleAlbedo.needsUpdate = true;
    const headScaleNormal = tex.scaleNormal.clone(); headScaleNormal.repeat.set(1, 1); headScaleNormal.needsUpdate = true;
    const headScaleRough = tex.scaleRough.clone(); headScaleRough.repeat.set(1, 1); headScaleRough.needsUpdate = true;
    const headScaleMetal = tex.scaleMetal.clone(); headScaleMetal.repeat.set(1, 1); headScaleMetal.needsUpdate = true;
    const headScaleEmissive = tex.scaleEmissive.clone(); headScaleEmissive.repeat.set(1, 1); headScaleEmissive.needsUpdate = true;
    const headScaleMat = new THREE.MeshPhysicalMaterial({
      map: headScaleAlbedo,
      normalMap: headScaleNormal,
      normalScale: new THREE.Vector2(1.9, 1.9),
      roughnessMap: headScaleRough,
      metalnessMap: headScaleMetal,
      emissiveMap: headScaleEmissive,
      emissive: new THREE.Color(0xff5500),
      emissiveIntensity: 0.04,
      roughness: 0.48,
      metalness: 0.62,
      clearcoat: 0.55,
      clearcoatRoughness: 0.25,
      side: THREE.DoubleSide
    });

    // Flip X+Z (= 180° around Y, winding preserved!) so snout points +Z forward
    const headUpperMesh = new THREE.Mesh(
      buildScultaGeometry(DH.head_upper, 0.28, { flipX: true, flipZ: true }),
      headScaleMat
    );
    headUpperMesh.castShadow = true;
    headUpperMesh.receiveShadow = true;
    headGroup.add(headUpperMesh);
    scultaPartCount++;

    const headHornsMesh = new THREE.Mesh(
      buildScultaGeometry(DH.head_horns, 0.24, { flipX: true, flipZ: true }),
      hornMat
    );
    headHornsMesh.castShadow = true;
    headHornsMesh.receiveShadow = true;
    headGroup.add(headHornsMesh);
    scultaPartCount++;

    const headFangsMesh = new THREE.Mesh(
      buildScultaGeometry(DH.head_fangs, 0.45, { flipX: true, flipZ: true }),
      hornMat
    );
    headGroup.add(headFangsMesh);
    scultaPartCount++;

    const headEyesMesh = new THREE.Mesh(
      buildScultaGeometry(DH.head_eyes, 0.5, { flipX: true, flipZ: true }),
      eyeGlowMat
    );
    headGroup.add(headEyesMesh);
    scultaPartCount++;

    // Crisp reptilian vertical slit irises facing outward on the Sculta eyeballs
    for (const side of [-1, 1]) {
      const slit = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), pupilMat);
      slit.scale.set(0.5, 2.3, 0.8);
      slit.position.set(side * 2.04, 0.80, 3.30);
      slit.rotation.y = side * 0.25;
      headGroup.add(slit);
    }

    // Hinged lower jaw (Sculta SDF-swept jaw translated so hinge is at jawPivot origin!)
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, -0.55, 1.40);
    const headJawMesh = new THREE.Mesh(
      buildScultaGeometry(DH.head_jaw, 0.28, { flipX: true, flipZ: true, ty: 0.55, tz: -1.40 }),
      headScaleMat
    );
    headJawMesh.castShadow = true;
    jawPivot.add(headJawMesh);
    scultaPartCount++;
    for (const fx of [-0.72, 0.72]) {
      const lf = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.8, 6), hornMat);
      lf.position.set(fx, 0.35, 5.4);
      jawPivot.add(lf);
    }
    headGroup.add(jawPivot);

    // Molten glowing throat/mouth core (visible during roar!)
    const mouthGlowMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.0 });
    const mouthCore = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), mouthGlowMat);
    mouthCore.position.set(0, -0.25, 3.6);
    headGroup.add(mouthCore);

    const breathLight = new THREE.PointLight(0xff721c, 0, 145, 1.4);
    breathLight.position.set(0, 0, 8.2);
    headGroup.add(breathLight);

    // Flowing curved tubular barbels (whiskers updated in-place — zero per-frame GC thrash!)
    const WHISK_SEG = 14;
    const WHISK_RAD = 5;
    const whiskers = [];
    for (const side of [-1, 1]) {
      const wStride = WHISK_RAD + 1;
      const wPos = new Float32Array((WHISK_SEG + 1) * wStride * 3);
      const wUv = new Float32Array((WHISK_SEG + 1) * wStride * 2);
      const wIdx = [];
      for (let i = 0; i <= WHISK_SEG; i++) {
        for (let j = 0; j <= WHISK_RAD; j++) {
          const id = i * wStride + j;
          wUv[id * 2 + 0] = j / WHISK_RAD;
          wUv[id * 2 + 1] = (i / WHISK_SEG) * 2.0;
        }
        if (i < WHISK_SEG) {
          for (let j = 0; j < WHISK_RAD; j++) {
            const a = i * wStride + j;
            const b = a + wStride;
            const c = b + 1;
            const d = a + 1;
            wIdx.push(a, b, d, b, c, d);
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(wUv, 2));
      geo.setIndex(wIdx);
      const mesh = new THREE.Mesh(geo, hornMat);
      mesh.frustumCulled = false;
      headGroup.add(mesh);
      whiskers.push({ side, mesh, geo });
    }

    // --- C. Articulated Cambered Sculta-Pipe Wings (Rooted inside thorax!) ---
    const DW = SA.dragon_wing;
    function createArticulatedWing(side) {
      const shoulder = new THREE.Group();
      const elbow = new THREE.Group();
      const wrist = new THREE.Group();
      shoulder.add(elbow);
      elbow.add(wrist);

      // flipZ matches Sculta Z-backward to +Z-forward; flipX mirrors left wing cleanly
      const flipOpts = { flipX: side < 0, flipZ: true };

      // Muscular Sculta upper arm (shoulder → elbow)
      const arm1 = new THREE.Mesh(buildScultaGeometry(DW.wing_arm1, 0.30, flipOpts), headScaleMat);
      arm1.castShadow = true;
      shoulder.add(arm1);
      scultaPartCount++;

      // Sculta forearm (elbow → wrist)
      elbow.position.set(side * 9.8, 3.6, -2.8);
      const arm2 = new THREE.Mesh(buildScultaGeometry(DW.wing_arm2, 0.24, flipOpts), hornMat);
      arm2.castShadow = true;
      elbow.add(arm2);
      scultaPartCount++;

      // Sculta wrist phalanx fingers + thumb claw hook (Ref Image 3!)
      wrist.position.set(side * 11.2, 6.2, 2.4);
      const fingersMesh = new THREE.Mesh(buildScultaGeometry(DW.wing_fingers, 0.22, flipOpts), hornMat);
      fingersMesh.castShadow = true;
      wrist.add(fingersMesh);
      scultaPartCount++;

      // Parametric reference curves matching exact Sculta bone paths for dynamic membrane stitching
      const fingerTipsLocal = [
        new THREE.Vector3(side * 24.5, 2.8, -1.5),
        new THREE.Vector3(side * 22.0, -0.8, -11.5),
        new THREE.Vector3(side * 13.5, -2.6, -18.5),
        new THREE.Vector3(side * 4.5, -3.5, -20.5)
      ];
      const fingerCurves = fingerTipsLocal.map((tip, idx) => {
        const mid = new THREE.Vector3(tip.x * 0.52, tip.y * 0.4 + 1.4 - idx * 0.25, tip.z * 0.48 + 0.8);
        return new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), mid, tip]);
      });

      // Dynamic stitched world-space membrane updated cleanly every frame (zero gap / zero disconnect!)
      const W_U = 10, W_V = 4;
      const dPos = new Float32Array((W_U + 1) * (W_V + 1) * 3);
      const dUv = new Float32Array((W_U + 1) * (W_V + 1) * 2);
      const dIdx = [];
      for (let v = 0; v <= W_V; v++) {
        for (let u = 0; u <= W_U; u++) {
          const i = v * (W_U + 1) + u;
          dUv[i * 2 + 0] = u / W_U;
          dUv[i * 2 + 1] = v / W_V;
        }
        if (v < W_V) {
          for (let u = 0; u < W_U; u++) {
            const a = v * (W_U + 1) + u;
            const b = a + 1;
            const c = a + (W_U + 1);
            const d = c + 1;
            dIdx.push(a, b, c, b, d, c);
          }
        }
      }
      const sailGeo = new THREE.BufferGeometry();
      sailGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      sailGeo.setAttribute('uv', new THREE.BufferAttribute(dUv, 2));
      sailGeo.setIndex(dIdx);
      const sailMesh = new THREE.Mesh(sailGeo, wingMembraneMat);
      sailMesh.castShadow = true;
      sailMesh.receiveShadow = true;
      sailMesh.frustumCulled = false;
      dragonRoot.add(sailMesh);
      dragonRoot.add(shoulder);

      return { side, shoulder, elbow, wrist, fingerCurves, sailGeo, W_U, W_V };
    }

    const wings = [createArticulatedWing(-1), createArticulatedWing(1)];

    // --- D. 4 Articulated Limbs (tucked aerodynamically in flight) ---
    const limbs = [];
    [0.20, 0.20, 0.44, 0.44].forEach((spineT, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      const isFore = idx < 2;
      const g = new THREE.Group();
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.92, 4.6, 8), scaleMat);
      thigh.rotation.x = 0.65;
      thigh.rotation.z = side * 0.4;
      thigh.position.set(side * 1.1, -1.6, -1.2);
      g.add(thigh);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 4.2, 8), scaleMat);
      shin.rotation.x = 1.05;
      shin.position.set(side * 1.4, -3.1, -3.4);
      g.add(shin);
      for (let c = -1; c <= 1; c++) {
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.20, 1.5, 5), hornMat);
        claw.rotation.x = 1.9;
        claw.position.set(side * 1.4 + c * 0.36, -3.9, -5.2);
        g.add(claw);
      }
      g.castShadow = true;
      dragonRoot.add(g);
      limbs.push({ group: g, spineT, side, isFore });
    });

    // Temp vectors for zero-GC updates
    const tmpP = new THREE.Vector3();
    const tmpT = new THREE.Vector3();
    const tmpN = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    const tmpUp = new THREE.Vector3(0, 1, 0);
    const tmpM = new THREE.Matrix4();
    const tmpDummy = new THREE.Object3D();
    const spinePts = Array.from({ length: BODY_SEGS + 1 }, () => new THREE.Vector3());
    const spineTan = Array.from({ length: BODY_SEGS + 1 }, () => new THREE.Vector3());
    const spineRight = Array.from({ length: BODY_SEGS + 1 }, () => new THREE.Vector3());
    const spineUp = Array.from({ length: BODY_SEGS + 1 }, () => new THREE.Vector3());

    // Helper: sample world-space point on dragon leading edge / trailing edge for wing membrane
    const leadPts = Array.from({ length: 11 }, () => new THREE.Vector3());
    const trailPts = Array.from({ length: 11 }, () => new THREE.Vector3());
    const tmpV = new THREE.Vector3();

    // Secondary motion spring-chain state (tail lag, follow-through & air drag)
    const tailLag = Array.from({ length: BODY_SEGS + 1 }, () => new THREE.Vector3());
    const tailVel = Array.from({ length: BODY_SEGS + 1 }, () => new THREE.Vector3());
    const prevHeadPos = new THREE.Vector3();
    let hasPrevHead = false;
    let lastDragonT = -1;
    let airSpeed = 12;

    function updateDragon(t, u, flightCurve) {
      // Evaluate aerodynamic wing-stroke lift vs gravity dip on torso
      const glideFactor = smoothstep(22, 26, t) * (1.0 - smoothstep(42, 46, t));
      const flapFreq = 2.6;
      const flapPhase = t * flapFreq;
      const flap = Math.sin(flapPhase) * lerp(0.58, 0.22, glideFactor) + 0.14;
      // Opposite vertical lift impulse on downstroke vs slight gravity dip on upstroke recovery
      const gravityLiftBob = -Math.sin(flapPhase - 0.55) * lerp(1.55, 0.45, glideFactor);
      const dtSim = lastDragonT >= 0 ? clamp(Math.abs(t - lastDragonT), 0.004, 0.05) : 0.0167;
      const isReset = lastDragonT < 0 || Math.abs(t - lastDragonT) > 1.2;
      lastDragonT = t;

      // Evaluate tighter, fiercer winged-dragon spine trailing behind head with spring follow-through
      const bodyArcLen = 0.052; // Shorter, more athletic dragon body (was 0.082)
      // Keep entire body unrolled straight from t=0 (never bunch the tail at start of curve!)
      const uMapped = lerp(bodyArcLen + 0.010, 0.998, u);
      for (let i = 0; i <= BODY_SEGS; i++) {
        const f = i / BODY_SEGS;
        const su = clamp(uMapped - f * bodyArcLen, 0.0005, 0.9995);
        flightCurve.getPointAt(su, spinePts[i]);
        flightCurve.getTangentAt(su, spineTan[i]).normalize();
        const right = spineRight[i].crossVectors(tmpUp, spineTan[i]).normalize();
        const bUp = spineUp[i].crossVectors(spineTan[i], right).normalize();

        // Natural fluid swimming wave + micro-Perlin organic turbulence (never mathematically sterile!)
        const waveEnv = smoothstep(0.0, 0.14, f) * lerp(1.0, 1.95, f);
        const microTurb = perlinFbm1(t * 1.4 - f * 4.5, 2) * 0.95 * waveEnv;
        const latWave = Math.sin(t * 3.8 - f * 10.5) * 3.1 * waveEnv + microTurb;
        const verWave = Math.cos(t * 2.5 - f * 7.2) * 1.45 * waveEnv + gravityLiftBob * lerp(1.0, 0.45, f);
        spinePts[i].addScaledVector(right, latWave).addScaledVector(bUp, verWave);

        // Secondary motion: damped spring follow-through increasing from thorax (f=0) to tail tip (f=1)
        if (isReset || i < 4) {
          tailLag[i].copy(spinePts[i]);
          tailVel[i].set(0, 0, 0);
        } else {
          const stiff = lerp(95.0, 22.0, f * f);
          const damp = lerp(16.0, 6.2, f * f);
          const ax = (spinePts[i].x - tailLag[i].x) * stiff - tailVel[i].x * damp;
          const ay = (spinePts[i].y - tailLag[i].y) * stiff - tailVel[i].y * damp;
          const az = (spinePts[i].z - tailLag[i].z) * stiff - tailVel[i].z * damp;
          tailVel[i].x += ax * dtSim; tailVel[i].y += ay * dtSim; tailVel[i].z += az * dtSim;
          tailLag[i].addScaledVector(tailVel[i], dtSim);
          // Blend secondary lag softly onto distal whip segments
          spinePts[i].lerp(tailLag[i], smoothstep(0.06, 0.9, f) * 0.68);
        }
      }

      if (hasPrevHead && !isReset) {
        airSpeed = lerp(airSpeed, clamp(spinePts[0].distanceTo(prevHeadPos) / dtSim, 4, 48), 0.12);
      }
      prevHeadPos.copy(spinePts[0]);
      hasPrevHead = true;

      // Position & orient sculpted head at spinePts[0] (and sync matrixWorld for fire origin!)
      headGroup.position.copy(spinePts[0]);
      const hMat = tmpM.makeBasis(spineRight[0], spineUp[0], spineTan[0]);
      headGroup.quaternion.setFromRotationMatrix(hMat);
      headGroup.updateMatrixWorld(true);

      // Climactic roar envelope (46.5s - 56.5s)
      const roarEnv = smoothstep(46.5, 49.0, t) * (1.0 - smoothstep(54.2, 57.5, t));
      jawPivot.rotation.x = roarEnv * 0.58 + Math.sin(t * 1.6) * 0.04;
      mouthGlowMat.opacity = roarEnv * 0.95;
      breathLight.intensity = roarEnv * 28.0; // Warm golden glow on jaw/fangs without washing out teal scales
      scaleMat.emissiveIntensity = 0.03 + roarEnv * 0.15; // Subtle amber vein ember pulse during roar
      headScaleMat.emissiveIntensity = 0.03 + roarEnv * 0.15;

      // Animate flowing whiskers with air-drag sweepback & secondary tip lag (zero allocation)
      const dragStretch = clamp(airSpeed / 18.0, 0.5, 2.2);
      whiskers.forEach((w) => {
        const pos = w.geo.attributes.position;
        const wStride = WHISK_RAD + 1;
        for (let i = 0; i <= WHISK_SEG; i++) {
          const fk = i / WHISK_SEG;
          const lag = fk * fk;
          const cx = w.side * (0.95 + fk * 4.2) + Math.sin(t * 5.2 - fk * 5.4) * lag * 1.35 + perlinFbm1(t * 2.2 + fk * 3.1 + w.side, 2) * lag * 0.65;
          const cy = -0.1 - fk * 1.45 + Math.cos(t * 4.4 - fk * 4.8) * lag * 1.05 - lag * 0.55; // Slight gravity droop + flutter
          const cz = 6.8 - fk * (9.5 + dragStretch * 2.2);
          const r = lerp(0.14, 0.025, fk);
          for (let j = 0; j <= WHISK_RAD; j++) {
            const phi = (j / WHISK_RAD) * Math.PI * 2;
            const id = i * wStride + j;
            pos.setXYZ(id, cx + Math.cos(phi) * r, cy + Math.sin(phi) * r, cz);
          }
        }
        pos.needsUpdate = true;
        w.geo.computeVertexNormals();
      });

      // Update lofted body & belly geometries + dorsal spine instancing
      const bp = bodyGeo.attributes.position;
      const blp = bellyGeo.attributes.position;
      for (let i = 0; i <= BODY_SEGS; i++) {
        const f = i / BODY_SEGS;
        const r = bodyRadius(f);
        const C = spinePts[i], R = spineRight[i], U = spineUp[i];

        // Dorsal body ring
        for (let j = 0; j <= BODY_RAD; j++) {
          const phi = (j / BODY_RAD) * Math.PI * 2;
          const cx = Math.cos(phi) * r * 1.06;
          const cy = Math.sin(phi) * r * 0.96;
          const idx = i * bodyStride + j;
          bp.setXYZ(idx,
            C.x + R.x * cx + U.x * cy,
            C.y + R.y * cx + U.y * cy,
            C.z + R.z * cx + U.z * cy
          );
        }

        // Golden underbelly scute strip hugging lower arc
        for (let j = 0; j <= BELLY_RAD; j++) {
          const phi = Math.PI + (j / BELLY_RAD) * Math.PI; // bottom half only
          const cx = Math.cos(phi) * r * 0.90;
          const cy = Math.sin(phi) * r * 1.02 - 0.08;
          const idx = i * bellyStride + j;
          blp.setXYZ(idx,
            C.x + R.x * cx + U.x * cy,
            C.y + R.y * cx + U.y * cy,
            C.z + R.z * cx + U.z * cy
          );
        }

        // Dorsal spine crest
        if (i < BODY_SEGS) {
          const sc = (0.55 + Math.sin(f * Math.PI) * 0.72) * (1.0 - f * 0.45);
          tmpDummy.position.set(C.x + U.x * r * 0.85, C.y + U.y * r * 0.85, C.z + U.z * r * 0.85);
          tmpM.makeBasis(R, U, spineTan[i]);
          tmpDummy.quaternion.setFromRotationMatrix(tmpM);
          tmpDummy.scale.set(sc, sc * (1.1 + roarEnv * 0.25), sc);
          tmpDummy.updateMatrix();
          dorsalSpines.setMatrixAt(i, tmpDummy.matrix);
        }
      }
      bp.needsUpdate = true;
      blp.needsUpdate = true;
      bodyGeo.computeVertexNormals();
      bellyGeo.computeVertexNormals();
      dorsalSpines.instanceMatrix.needsUpdate = true;

      // Update Articulated Wings (gliding gracefully with majestic power strokes + secondary lag!)
      const wingIdx = Math.floor(BODY_SEGS * 0.18);
      const wingRootPos = spinePts[wingIdx];
      const wR = spineRight[wingIdx], wU = spineUp[wingIdx], wT = spineTan[wingIdx];
      const wMat = tmpM.makeBasis(wR, wU, wT);
      // Secondary follow-through lag along shoulder -> elbow -> wrist + subtle wind micro-flutter
      const elbowLag = Math.sin(flapPhase - 0.85) * lerp(0.36, 0.15, glideFactor);
      const wristLag = Math.sin(flapPhase - 1.55) * lerp(0.32, 0.12, glideFactor) + perlinFbm1(t * 3.1, 2) * 0.05;

      const wingTipsWorld = [];
      wings.forEach((w) => {
        // Root solidly INSIDE thorax flank (zero gap!)
        w.shoulder.position.copy(wingRootPos)
          .addScaledVector(wR, w.side * 1.9)
          .addScaledVector(wU, 1.3);
        w.shoulder.quaternion.setFromRotationMatrix(wMat);
        w.shoulder.rotateZ(w.side * -flap);
        w.shoulder.rotateX(flap * 0.12);

        w.elbow.rotation.set(0, 0, w.side * -elbowLag);
        w.wrist.rotation.set(wristLag * 0.18, 0, w.side * -wristLag);
        w.shoulder.updateMatrixWorld(true);

        // Record world wingtip for vortex trail particles
        const tipLocal = w.fingerCurves[0].getPointAt(1.0);
        const tipWorld = tipLocal.clone().applyMatrix4(w.wrist.matrixWorld);
        wingTipsWorld.push(tipWorld);

        // Stitch dynamic cambered wing sail directly onto actual bone world coordinates!
        const sp = w.sailGeo.attributes.position;
        const U_STEPS = w.W_U, V_STEPS = w.W_V;
        const torsoBackIdx = Math.floor(BODY_SEGS * 0.36);

        // Sample leading edge: shoulder → elbow → wrist → finger[0] tip
        for (let iu = 0; iu <= U_STEPS; iu++) {
          const fu = iu / U_STEPS;
          if (fu < 0.22) {
            const p = tmpV.set(0, 0, 0).lerp(w.elbow.position, fu / 0.22);
            leadPts[iu].copy(p.applyMatrix4(w.shoulder.matrixWorld));
          } else if (fu < 0.48) {
            const p = tmpV.set(0, 0, 0).lerp(w.wrist.position, (fu - 0.22) / 0.26);
            leadPts[iu].copy(p.applyMatrix4(w.elbow.matrixWorld));
          } else {
            w.fingerCurves[0].getPointAt((fu - 0.48) / 0.52, leadPts[iu]);
            leadPts[iu].applyMatrix4(w.wrist.matrixWorld);
          }

          // Sample trailing scalloped edge from torso flank out across finger tips
          if (fu < 0.22) {
            const fBody = fu / 0.22;
            trailPts[iu].copy(spinePts[torsoBackIdx])
              .addScaledVector(spineRight[torsoBackIdx], w.side * 1.4)
              .lerp(w.fingerCurves[3].getPointAt(1.0).applyMatrix4(w.wrist.matrixWorld), fBody * 0.85);
          } else if (fu < 0.48) {
            const f2 = (fu - 0.22) / 0.26;
            const pA = w.fingerCurves[3].getPointAt(1.0).applyMatrix4(w.wrist.matrixWorld);
            const pB = w.fingerCurves[2].getPointAt(1.0).applyMatrix4(w.wrist.matrixWorld);
            trailPts[iu].copy(pA).lerp(pB, f2);
          } else if (fu < 0.74) {
            const f2 = (fu - 0.48) / 0.26;
            const pA = w.fingerCurves[2].getPointAt(1.0).applyMatrix4(w.wrist.matrixWorld);
            const pB = w.fingerCurves[1].getPointAt(1.0).applyMatrix4(w.wrist.matrixWorld);
            trailPts[iu].copy(pA).lerp(pB, f2);
          } else {
            const f2 = (fu - 0.74) / 0.26;
            const pA = w.fingerCurves[1].getPointAt(1.0).applyMatrix4(w.wrist.matrixWorld);
            const pB = w.fingerCurves[0].getPointAt(1.0).applyMatrix4(w.wrist.matrixWorld);
            trailPts[iu].copy(pA).lerp(pB, f2);
          }
          // Bat-wing concave scallop dip between fingers
          const scallop = Math.abs(Math.sin(fu * Math.PI * 3.8)) * 0.14;
          trailPts[iu].lerp(leadPts[iu], scallop);
        }

        // Fill membrane grid with gentle aerodynamic camber billow
        for (let iv = 0; iv <= V_STEPS; iv++) {
          const fv = iv / V_STEPS;
          for (let iu = 0; iu <= U_STEPS; iu++) {
            const fu = iu / U_STEPS;
            tmpP.copy(leadPts[iu]).lerp(trailPts[iu], fv);
            const camber = Math.sin(fv * Math.PI) * Math.sin(fu * Math.PI) * 1.15;
            tmpP.addScaledVector(wU, camber);
            const idx = iv * (U_STEPS + 1) + iu;
            sp.setXYZ(idx, tmpP.x, tmpP.y, tmpP.z);
          }
        }
        sp.needsUpdate = true;
        w.sailGeo.computeVertexNormals();
      });

      // Update 4 articulated limbs
      limbs.forEach((l) => {
        const li = Math.floor(l.spineT * BODY_SEGS);
        l.group.position.copy(spinePts[li]).addScaledVector(spineRight[li], l.side * 1.6);
        tmpM.makeBasis(spineRight[li], spineUp[li], spineTan[li]);
        l.group.quaternion.setFromRotationMatrix(tmpM);
        l.group.rotateX(Math.sin(t * 2.8 + (l.isFore ? 0 : 1.5)) * 0.14 - roarEnv * 0.45);
      });

      return {
        headPos: spinePts[0].clone(),
        forward: spineTan[0].clone(),
        right: spineRight[0].clone(),
        up: spineUp[0].clone(),
        mouthWorld: new THREE.Vector3(0, -0.2, 6.8).applyMatrix4(headGroup.matrixWorld),
        wingTipsWorld,
        roarEnv
      };
    }

    return { updateDragon, dragonRoot, scaleMat, scultaPartCount };
  }

  // --------------------------------------------------------------------------
  // 70. PARTICLE SYSTEMS (Motes, Waterfall Mist, Wingtip Trails, Fire Breath)
  // --------------------------------------------------------------------------
  function buildParticles(scene, dragonScene, tex, plungePools, rng) {
    function makeParticleMaterial(size, opacity, blending) {
      return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: blending || THREE.AdditiveBlending,
        uniforms: {
          uTex: { value: tex.glowTex },
          uBaseSize: { value: size },
          uOpacity: { value: opacity }
        },
        vertexShader: `
          attribute float aSize;
          attribute vec3 aColor;
          attribute float aAlpha;
          varying vec3 vColor;
          varying float vAlpha;
          uniform float uBaseSize;
          void main() {
            vColor = aColor;
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp(uBaseSize * aSize * (280.0 / max(-mv.z, 1.0)), 1.0, 180.0);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform sampler2D uTex;
          uniform float uOpacity;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            vec4 tex = texture2D(uTex, gl_PointCoord);
            float a = tex.a * vAlpha * uOpacity;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vColor * tex.rgb, a);
          }
        `
      });
    }

    // --- A. Golden Sun Motes & Floating Alpine Spores ---
    const MOTE_N = 850;
    const mPos = new Float32Array(MOTE_N * 3);
    const mCol = new Float32Array(MOTE_N * 3);
    const mSize = new Float32Array(MOTE_N);
    const mAlpha = new Float32Array(MOTE_N);
    const moteSeeds = [];
    for (let i = 0; i < MOTE_N; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 30 + rng() * 240;
      moteSeeds.push({
        x: Math.cos(ang) * rad,
        y: 12 + rng() * 195,
        z: Math.sin(ang) * rad,
        sp: 0.4 + rng() * 0.9,
        ph: rng() * Math.PI * 2
      });
      const warm = rng();
      mCol[i * 3 + 0] = lerp(1.0, 1.0, warm);
      mCol[i * 3 + 1] = lerp(0.86, 0.72, warm);
      mCol[i * 3 + 2] = lerp(0.55, 0.35, warm);
      mSize[i] = 0.5 + rng() * 1.1;
      mAlpha[i] = 0.4 + rng() * 0.6;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    moteGeo.setAttribute('aColor', new THREE.BufferAttribute(mCol, 3));
    moteGeo.setAttribute('aSize', new THREE.BufferAttribute(mSize, 1));
    moteGeo.setAttribute('aAlpha', new THREE.BufferAttribute(mAlpha, 1));
    scene.add(new THREE.Points(moteGeo, makeParticleMaterial(2.6, 0.78, THREE.AdditiveBlending)));

    // --- B. Waterfall Plunge-Pool Mist Plumes ---
    const MIST_N = 200;
    const msPos = new Float32Array(MIST_N * 3);
    const msCol = new Float32Array(MIST_N * 3);
    const msSize = new Float32Array(MIST_N);
    const msAlpha = new Float32Array(MIST_N);
    const mistSeeds = [];
    for (let i = 0; i < MIST_N; i++) {
      mistSeeds.push({
        pool: i % plungePools.length,
        offX: (rng() - 0.5) * 18,
        offZ: (rng() - 0.5) * 18,
        lifeOff: rng(),
        spd: 0.22 + rng() * 0.22
      });
      msCol[i * 3 + 0] = 0.88;
      msCol[i * 3 + 1] = 0.94;
      msCol[i * 3 + 2] = 1.0;
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(msPos, 3));
    mistGeo.setAttribute('aColor', new THREE.BufferAttribute(msCol, 3));
    mistGeo.setAttribute('aSize', new THREE.BufferAttribute(msSize, 1));
    mistGeo.setAttribute('aAlpha', new THREE.BufferAttribute(msAlpha, 1));
    scene.add(new THREE.Points(mistGeo, makeParticleMaterial(26.0, 0.42, THREE.NormalBlending)));

    // --- C. Climactic Fire Breath & Ember Stream (46.5s - 57s) ---
    const FIRE_N = 420;
    const fPos = new Float32Array(FIRE_N * 3);
    const fCol = new Float32Array(FIRE_N * 3);
    const fSize = new Float32Array(FIRE_N);
    const fAlpha = new Float32Array(FIRE_N);
    const fireSeeds = [];
    for (let i = 0; i < FIRE_N; i++) {
      fireSeeds.push({
        lifeOff: rng(),
        spd: 0.95 + rng() * 0.65,
        sx: (rng() - 0.5) * 2.0,
        sy: (rng() - 0.5) * 2.0,
        sz: (rng() - 0.5) * 2.0,
        isEmber: i % 5 === 0
      });
    }
    const fireGeo = new THREE.BufferGeometry();
    fireGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fireGeo.setAttribute('aColor', new THREE.BufferAttribute(fCol, 3));
    fireGeo.setAttribute('aSize', new THREE.BufferAttribute(fSize, 1));
    fireGeo.setAttribute('aAlpha', new THREE.BufferAttribute(fAlpha, 1));
    const firePoints = new THREE.Points(fireGeo, makeParticleMaterial(22.0, 0.62, THREE.AdditiveBlending));
    firePoints.frustumCulled = false;
    dragonScene.add(firePoints);

    // --- D. Deterministic Wingtip Vortex Cloud Trails ---
    const TRAIL_N = 180;
    const trPos = new Float32Array(TRAIL_N * 3);
    const trCol = new Float32Array(TRAIL_N * 3);
    const trSize = new Float32Array(TRAIL_N);
    const trAlpha = new Float32Array(TRAIL_N);
    for (let i = 0; i < TRAIL_N; i++) {
      trCol[i * 3 + 0] = 0.98;
      trCol[i * 3 + 1] = 0.95;
      trCol[i * 3 + 2] = 0.90;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trPos, 3));
    trailGeo.setAttribute('aColor', new THREE.BufferAttribute(trCol, 3));
    trailGeo.setAttribute('aSize', new THREE.BufferAttribute(trSize, 1));
    trailGeo.setAttribute('aAlpha', new THREE.BufferAttribute(trAlpha, 1));
    const trailPts = new THREE.Points(trailGeo, makeParticleMaterial(11.0, 0.34, THREE.NormalBlending));
    trailPts.frustumCulled = false;
    dragonScene.add(trailPts);

    function updateParticles(t, u, flightCurve, dragonState) {
      // Motes drift gently
      const mp = moteGeo.attributes.position;
      const ma = moteGeo.attributes.aAlpha;
      for (let i = 0; i < MOTE_N; i++) {
        const s = moteSeeds[i];
        mp.setXYZ(i,
          s.x + Math.sin(t * 0.45 * s.sp + s.ph) * 8.0,
          s.y + Math.sin(t * 0.32 * s.sp + s.ph * 1.4) * 5.0,
          s.z + Math.cos(t * 0.38 * s.sp + s.ph) * 8.0
        );
        ma.setX(i, 0.32 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.1 + s.ph)));
      }
      mp.needsUpdate = true;
      ma.needsUpdate = true;

      // Waterfall mist rising with parabolic buoyancy + air-drag lateral dispersion
      const msp = mistGeo.attributes.position;
      const mss = mistGeo.attributes.aSize;
      const msa = mistGeo.attributes.aAlpha;
      for (let i = 0; i < MIST_N; i++) {
        const s = mistSeeds[i];
        const life = (t * s.spd + s.lifeOff) % 1.0;
        const drag = (1.0 - Math.exp(-life * 2.1)) / 2.1; // Air drag slows spray outward
        const pool = plungePools[s.pool];
        const arcY = 30.0 * drag - 9.8 * life * life * 0.55; // Parabolic launch + gravity settle
        msp.setXYZ(i,
          pool.x + s.offX * (0.55 + drag * 2.4),
          pool.y + 1.5 + arcY,
          pool.z + s.offZ * (0.55 + drag * 2.4)
        );
        mss.setX(i, lerp(0.5, 1.85, life));
        msa.setX(i, Math.sin(life * Math.PI) * 0.82);
      }
      msp.needsUpdate = true;
      mss.needsUpdate = true;
      msa.needsUpdate = true;

      // Fire breath with REAL ballistic physics: gravity, air drag & parabolic ember arcs!
      const fp = fireGeo.attributes.position;
      const fc = fireGeo.attributes.aColor;
      const fs = fireGeo.attributes.aSize;
      const fa = fireGeo.attributes.aAlpha;
      const rEnv = dragonState.roarEnv;
      const origin = dragonState.mouthWorld;
      const fwd = dragonState.forward;
      const rgt = dragonState.right;
      const up = dragonState.up;

      for (let i = 0; i < FIRE_N; i++) {
        if (rEnv <= 0.01) {
          fa.setX(i, 0);
          continue;
        }
        const s = fireSeeds[i];
        const life = (t * s.spd + s.lifeOff) % 1.0;
        // Analytical air-drag distance: v0 * (1 - exp(-k * t)) / k
        const dragK = s.isEmber ? 1.15 : 1.75;
        const dragFactor = (1.0 - Math.exp(-dragK * life)) / dragK;
        const v0 = s.isEmber ? 92.0 : 78.0;
        const dist = dragFactor * v0;
        const spread = dragFactor * (s.isEmber ? 16.5 : 12.2);
        const swirl = Math.sin(life * 8.0 + t * 6.0 + i) * dragFactor * 2.8;
        // Embers drop along true parabolic gravity arcs (-0.5 * g * t^2); hot flame rises via thermal buoyancy!
        const gravY = s.isEmber ? (-0.5 * 22.0 * life * life) : (4.8 * dragFactor);
        fp.setXYZ(i,
          origin.x + fwd.x * dist + rgt.x * (s.sx * spread + swirl) + up.x * (s.sy * spread),
          origin.y + fwd.y * dist + rgt.y * (s.sx * spread + swirl) + up.y * (s.sy * spread) + gravY,
          origin.z + fwd.z * dist + rgt.z * (s.sx * spread + swirl) + up.z * (s.sy * spread)
        );
        // Blackbody ramp (rich fiery orange-gold flame tongues without clipping core white)
        if (life < 0.22) {
          fc.setXYZ(i, 1.42, 0.96, 0.42);
        } else if (life < 0.56) {
          const k = (life - 0.22) / 0.34;
          fc.setXYZ(i, lerp(1.25, 0.98, k), lerp(0.68, 0.24, k), lerp(0.18, 0.04, k));
        } else {
          const k = (life - 0.56) / 0.44;
          fc.setXYZ(i, lerp(0.75, 0.18, k), lerp(0.20, 0.04, k), 0.02);
        }
        fs.setX(i, s.isEmber ? lerp(0.26, 0.11, life) : lerp(0.38, 1.85, life));
        fa.setX(i, (1.0 - life * life) * rEnv * (s.isEmber ? 0.92 : 0.56));
      }
      fp.needsUpdate = true;
      fc.needsUpdate = true;
      fs.needsUpdate = true;
      fa.needsUpdate = true;

      // Deterministic wingtip trails sampling recent curve positions
      const tp = trailGeo.attributes.position;
      const ts = trailGeo.attributes.aSize;
      const ta = trailGeo.attributes.aAlpha;
      const half = TRAIL_N / 2;
      for (let i = 0; i < half; i++) {
        const age = i / half;
        const tu = clamp(u - 0.011 - age * 0.036, 0.001, 0.999);
        const cp = flightCurve.getPointAt(tu);
        const ct = flightCurve.getTangentAt(tu).normalize();
        const cr = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), ct).normalize();
        const flapHist = Math.sin((t - age * 2.1) * 2.6) * 5.2;
        for (let s = 0; s < 2; s++) {
          const side = s === 0 ? -1 : 1;
          const idx = s * half + i;
          const span = lerp(19.0, 26.0, age);
          tp.setXYZ(idx, cp.x + cr.x * side * span, cp.y + 2.5 + flapHist + age * 2.0, cp.z + cr.z * side * span);
          ts.setX(idx, lerp(0.32, 1.5, age));
          ta.setX(idx, Math.sin(age * Math.PI) * (1.0 - age) * 0.65);
        }
      }
      tp.needsUpdate = true;
      ts.needsUpdate = true;
      ta.needsUpdate = true;
    }

    return { updateParticles };
  }

  // --------------------------------------------------------------------------
  // 80. PURE THREE.JS HDR BLOOM & CINEMATIC COLOR GRADING POST-PIPELINE
  // --------------------------------------------------------------------------
  function buildPostPipeline(renderer, width, height) {
    const canFloatRT =
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.get('EXT_color_buffer_float') || renderer.extensions.get('EXT_color_buffer_half_float'));
    const rtType = canFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const makeRT = (w, h) => {
      const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
        type: rtType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false
      });
      return rt;
    };

    const sceneRT = makeRT(width, height);
    const brightRT = makeRT(Math.floor(width / 2), Math.floor(height / 2));
    const blurA = makeRT(Math.floor(width / 4), Math.floor(height / 4));
    const blurB = makeRT(Math.floor(width / 4), Math.floor(height / 4));

    // Half-res RGBA-packed linear depth target (100% universal WebGL1/WebGL2 — powers SSAO + Bokeh DOF!)
    const depthRT = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2)), {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false
    });
    const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

    const fsScene = new THREE.Scene();
    const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const fsGeo = new THREE.PlaneGeometry(2, 2);

    const brightMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: 0.78 }
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uThreshold;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float soft = smoothstep(uThreshold - 0.18, uThreshold + 0.35, lum);
          gl_FragColor = vec4(c * soft, 1.0);
        }
      `
    });

    const blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uDir: { value: new THREE.Vector2(1, 0) },
        uRes: { value: new THREE.Vector2(width / 4, height / 4) }
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uDir;
        uniform vec2 uRes;
        varying vec2 vUv;
        void main() {
          vec2 step = uDir / uRes * 1.45;
          vec3 col = texture2D(tDiffuse, vUv).rgb * 0.227027;
          col += texture2D(tDiffuse, vUv + step * 1.3846).rgb * 0.316216;
          col += texture2D(tDiffuse, vUv - step * 1.3846).rgb * 0.316216;
          col += texture2D(tDiffuse, vUv + step * 3.2308).rgb * 0.070270;
          col += texture2D(tDiffuse, vUv - step * 3.2308).rgb * 0.070270;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    const compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        tDepth: { value: null },
        uBloomStrength: { value: 0.48 },
        uExposure: { value: 1.06 },
        uTime: { value: 0 },
        uNear: { value: 0.8 },
        uFar: { value: 5200.0 },
        uFocusDist: { value: 65.0 },
        uMotionBlur: { value: new THREE.Vector2(0, 0) },
        uTexel: { value: new THREE.Vector2(1.0 / width, 1.0 / height) }
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform sampler2D tDepth;
        uniform float uBloomStrength;
        uniform float uExposure;
        uniform float uTime;
        uniform float uNear;
        uniform float uFar;
        uniform float uFocusDist;
        uniform vec2 uMotionBlur;
        uniform vec2 uTexel;
        varying vec2 vUv;

        const vec4 UNPACK = vec4(1.0 / (256.0 * 256.0 * 256.0), 1.0 / (256.0 * 256.0), 1.0 / 256.0, 1.0);
        float readLinearDepth(vec2 uv) {
          vec4 packed = texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999)));
          float z = dot(packed, UNPACK);
          float viewZ = (uNear * uFar) / ((uNear - uFar) * z + uFar);
          return clamp(viewZ, uNear, uFar);
        }

        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }

        float grainHash(vec2 p) {
          return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
        }

        void main() {
          vec2 fromCenter = vUv - 0.5;
          float r2 = dot(fromCenter, fromCenter);

          // 1. Directional velocity motion blur (subtle camera-pan streak on moving backgrounds)
          vec2 mb = uMotionBlur;
          vec3 col = vec3(0.0);
          float mbLen = length(mb);
          if (mbLen > 0.0004) {
            float totalW = 0.0;
            for (int i = -3; i <= 3; i++) {
              float fi = float(i) / 3.0;
              float w = 1.0 - abs(fi) * 0.52;
              vec2 uvTap = clamp(vUv + mb * fi, vec2(0.001), vec2(0.999));
              col += texture2D(tScene, uvTap).rgb * w;
              totalW += w;
            }
            col /= totalW;
          } else {
            // Subtle optical corner chromatic aberration
            vec2 ca = fromCenter * r2 * 0.0055;
            col.r = texture2D(tScene, vUv + ca).r;
            col.g = texture2D(tScene, vUv).g;
            col.b = texture2D(tScene, vUv - ca).b;
          }

          // 2. Shallow Depth of Field (Bokeh) focused on the dragon distance!
          float centerD = readLinearDepth(vUv);
          float coc = clamp((abs(centerD - uFocusDist) - 48.0) / 320.0, 0.0, 1.0);
          // Also keep gentle optical depth-falloff around screen edges
          float dofRad = coc * 4.5;
          if (dofRad > 0.35 && centerD < 2600.0) {
            vec3 bokehAcc = col;
            float bWeight = 1.0;
            for (int i = 0; i < 8; i++) {
              float ang = float(i) * 2.3999632; // Golden-angle Vogel spiral
              float rr = sqrt((float(i) + 0.5) / 8.0) * dofRad;
              vec2 tapUv = clamp(vUv + vec2(cos(ang), sin(ang)) * rr * uTexel, vec2(0.001), vec2(0.999));
              vec3 tapCol = texture2D(tScene, tapUv).rgb;
              float lumBoost = 1.0 + max(0.0, dot(tapCol, vec3(0.2126, 0.7152, 0.0722)) - 0.7) * 0.65;
              bokehAcc += tapCol * lumBoost;
              bWeight += lumBoost;
            }
            col = mix(col, bokehAcc / bWeight, coc * 0.72);
          }

          // 3. Lightweight Screen-Space Ambient Occlusion (SSAO) darkening ground/cliff contact seams
          float occ = 0.0;
          float aoRad = 6.5;
          if (centerD < 900.0) {
            for (int i = 0; i < 6; i++) {
              float ang = float(i) * 1.0471975 + grainHash(vUv * 412.0) * 0.6;
              vec2 sUv = clamp(vUv + vec2(cos(ang), sin(ang)) * aoRad * uTexel, vec2(0.001), vec2(0.999));
              float sd = readLinearDepth(sUv);
              float diff = centerD - sd;
              if (diff > 0.6 && diff < 28.0) occ += smoothstep(28.0, 2.0, diff) * 0.12;
            }
            col *= (1.0 - clamp(occ * 0.78, 0.0, 0.36));
          }

          // 4. Additive HDR bloom
          vec3 bloom = texture2D(tBloom, vUv).rgb;
          col += bloom * uBloomStrength;

          // 5. Exposure + ACES Filmic tone mapping
          col = aces(col * uExposure);

          // 6. Cinematic split-tone color grade (cool sapphire shadows / warm golden highlights)
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          vec3 shadowTint = vec3(0.92, 0.98, 1.08);
          vec3 highTint = vec3(1.06, 1.01, 0.92);
          col *= mix(shadowTint, highTint, smoothstep(0.12, 0.82, lum));

          // 7. Gentle film contrast S-curve + saturation lift
          col = mix(col, smoothstep(0.0, 1.0, col), 0.22);
          col = mix(vec3(lum), col, 1.12);

          // 8. Soft radial vignette
          float vig = smoothstep(0.88, 0.28, length(fromCenter * vec2(1.15, 0.95)));
          col *= mix(0.68, 1.0, vig);

          // 9. Deterministic micro-imperfection film grain
          float g = (grainHash(vUv * 1200.0 + fract(uTime * 17.3)) - 0.5) * 0.022;
          col = clamp(col + g, 0.0, 1.0);

          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    const fsQuad = new THREE.Mesh(fsGeo, brightMat);
    fsScene.add(fsQuad);

    function render(scene, camera, t, roarEnv, optics) {
      optics = optics || {};

      // 0. Fast half-res linear depth pre-pass for SSAO + Bokeh DOF (skip sky/clouds/transparent FX)
      const restoreVis = [];
      scene.traverse((o) => {
        if ((o.isMesh || o.isPoints || o.isSprite) && o.visible && o.material && (o.material.depthWrite === false || o.material.transparent)) {
          o.visible = false;
          restoreVis.push(o);
        }
      });
      const prevOverride = scene.overrideMaterial;
      scene.overrideMaterial = depthMat;
      renderer.setRenderTarget(depthRT);
      renderer.setClearColor(0xffffff, 1);
      renderer.clear();
      renderer.render(scene, camera);
      scene.overrideMaterial = prevOverride;
      for (let i = 0; i < restoreVis.length; i++) restoreVis[i].visible = true;

      // 1. Render main scene into HDR buffer
      renderer.setRenderTarget(sceneRT);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);

      // 2. Bright-pass extract
      fsQuad.material = brightMat;
      brightMat.uniforms.tDiffuse.value = sceneRT.texture;
      renderer.setRenderTarget(brightRT);
      renderer.render(fsScene, fsCam);

      // 3. Multi-pass separable Gaussian blur (2 full H+V rounds = silky wide bloom)
      fsQuad.material = blurMat;
      blurMat.uniforms.tDiffuse.value = brightRT.texture;
      blurMat.uniforms.uDir.value.set(1, 0);
      renderer.setRenderTarget(blurA);
      renderer.render(fsScene, fsCam);

      blurMat.uniforms.tDiffuse.value = blurA.texture;
      blurMat.uniforms.uDir.value.set(0, 1);
      renderer.setRenderTarget(blurB);
      renderer.render(fsScene, fsCam);

      blurMat.uniforms.tDiffuse.value = blurB.texture;
      blurMat.uniforms.uDir.value.set(2.1, 0);
      renderer.setRenderTarget(blurA);
      renderer.render(fsScene, fsCam);

      blurMat.uniforms.tDiffuse.value = blurA.texture;
      blurMat.uniforms.uDir.value.set(0, 2.1);
      renderer.setRenderTarget(blurB);
      renderer.render(fsScene, fsCam);

      // 4. Composite SSAO + Bokeh DOF + Motion Blur + HDR Bloom + ACES + Grade
      fsQuad.material = compositeMat;
      compositeMat.uniforms.tScene.value = sceneRT.texture;
      compositeMat.uniforms.tBloom.value = blurB.texture;
      compositeMat.uniforms.tDepth.value = depthRT.texture;
      compositeMat.uniforms.uBloomStrength.value = 0.44 + roarEnv * 0.24;
      compositeMat.uniforms.uTime.value = t;
      compositeMat.uniforms.uNear.value = camera.near;
      compositeMat.uniforms.uFar.value = camera.far;
      compositeMat.uniforms.uFocusDist.value = optics.focusDist || 65.0;
      if (optics.motionBlur) {
        compositeMat.uniforms.uMotionBlur.value.copy(optics.motionBlur);
      } else {
        compositeMat.uniforms.uMotionBlur.value.set(0, 0);
      }
      renderer.setRenderTarget(null);
      renderer.render(fsScene, fsCam);
    }

    function resize(w, h) {
      sceneRT.setSize(Math.max(1, w), Math.max(1, h));
      brightRT.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
      depthRT.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
      blurA.setSize(Math.max(1, Math.floor(w / 4)), Math.max(1, Math.floor(h / 4)));
      blurB.setSize(Math.max(1, Math.floor(w / 4)), Math.max(1, Math.floor(h / 4)));
      blurMat.uniforms.uRes.value.set(Math.max(1, Math.floor(w / 4)), Math.max(1, Math.floor(h / 4)));
      compositeMat.uniforms.uTexel.value.set(1.0 / Math.max(1, w), 1.0 / Math.max(1, h));
    }

    return { render, resize };
  }

  // --------------------------------------------------------------------------
  // 88. MASTER FILM INITIALIZER (Shared by HyperFrames & Interactive Player)
  // --------------------------------------------------------------------------
  function createDragonFilm(container, options) {
    options = options || {};
    const width = options.width || 1920;
    const height = options.height || 1080;
    const maxPR = options.maxPixelRatio || 1;
    const onFrame = options.onFrame || null;

    const rng = makeRng(20261227);
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x9fc4de, 0.00058);

    // Optional transparent foreground overlay canvas so the DRAGON soars ABOVE HTML info cards!
    const dragonOverlayCanvas = options.dragonOverlayCanvas || null;
    const fgCtx = dragonOverlayCanvas ? dragonOverlayCanvas.getContext('2d') : null;
    const dragonScene = dragonOverlayCanvas ? new THREE.Scene() : scene;

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.8, 5200);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: !!dragonOverlayCanvas,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, maxPR));
    if (dragonOverlayCanvas) {
      dragonOverlayCanvas.width = renderer.domElement.width;
      dragonOverlayCanvas.height = renderer.domElement.height;
    }
    renderer.toneMapping = THREE.NoToneMapping; // Handled in HDR post composite shader!
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const sunDir = new THREE.Vector3(0.58, 0.42, -0.68).normalize();
    const tex = buildTextureSuites(rng);
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);
    [tex.scaleAlbedo, tex.scaleNormal, tex.scaleRough, tex.scaleMetal, tex.rockAlbedo, tex.rockNormal, tex.tileAlbedo, tex.tileNormal, tex.tileRough, tex.tileMetal, tex.hornAlbedo, tex.hornNormal, tex.hornRough, tex.wingRough, tex.barkAlbedo, tex.barkNormal, tex.barkRough, tex.microRough].forEach((t) => {
      if (t) t.anisotropy = maxAniso;
    });
    const { skyMat } = buildSkyAndEnv(scene, renderer, sunDir);
    if (dragonOverlayCanvas && scene.environment) {
      dragonScene.environment = scene.environment;
    }

    // THREE-POINT LIGHTING RIG + SOFT SHADOWS (Key + Cool Fill + Warm Rim)
    const sunLight = new THREE.DirectionalLight(0xfff0d2, 2.95);
    sunLight.position.copy(sunDir).multiplyScalar(420);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.radius = 3.5; // Soft penumbra shadow edges!
    sunLight.shadow.camera.near = 40;
    sunLight.shadow.camera.far = 960;
    const sd = 210;
    sunLight.shadow.camera.left = -sd;
    sunLight.shadow.camera.right = sd;
    sunLight.shadow.camera.top = sd;
    sunLight.shadow.camera.bottom = -sd;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.06;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Opposite cool sapphire fill light for sculpted shadow depth
    const fillLight = new THREE.DirectionalLight(0x7cb6f0, 0.92);
    fillLight.position.set(-280, 140, -240);
    scene.add(fillLight);

    const hemiLight = new THREE.HemisphereLight(0x88cbff, 0x2f5438, 1.48);
    scene.add(hemiLight);

    // Warm sunset backlight grazing dragon's scales & translucent wing membranes
    const rimLight = new THREE.DirectionalLight(0xffad4d, 2.15);
    rimLight.position.set(-380, 190, 290);
    scene.add(rimLight);

    // Mirror three-point lighting inside foreground dragon overlay scene when split!
    let dSunLight = null;
    if (dragonOverlayCanvas) {
      dSunLight = new THREE.DirectionalLight(0xfff0d2, 3.05);
      dSunLight.position.copy(sunDir).multiplyScalar(420);
      const dFill = new THREE.DirectionalLight(0x7cb6f0, 0.95);
      dFill.position.set(-280, 140, -240);
      const dHemi = new THREE.HemisphereLight(0x98d2ff, 0x3b5c42, 1.5);
      const dRim = new THREE.DirectionalLight(0xffad4d, 2.35);
      dRim.position.set(-380, 190, 290);
      dragonScene.add(dSunLight, dFill, dHemi, dRim);
    }

    const world = buildWorld(scene, tex, rng);
    const arch = buildArchitecture(scene, tex, world.mountainMat);
    const flora = buildInstancedFloraAndBirds(scene, tex, world.sampleTerrainY, rng);
    const clouds = buildClouds(scene, sunDir, rng);
    const water = buildWaterAndWaterfalls(scene, sunDir);
    const dragon = buildDragon(dragonScene, tex);
    const fx = buildParticles(scene, dragonScene, tex, water.plungePools, rng);
    const post = buildPostPipeline(renderer, width, height);

    // Continuous 1-minute 3D flight spline with generous clearance from central mountain
    // Act I (0-14s): Emerging through sunlit cloud sea toward mountain
    // Act II (14-28s): Diving past waterfalls, arched bridge, glowing pagodas & lake
    // Act III (28-45s): Ascending spiral revolution coiling around the sacred karst peak
    // Act IV (45-60s): Cresting the snow summit, climactic roar + fire breath into sunset
    const flightCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-195, 138, 175),
      new THREE.Vector3(-135, 128, 145),
      new THREE.Vector3(-42, 118, 152),
      new THREE.Vector3(62, 108, 142),
      new THREE.Vector3(140, 88, 92),

      new THREE.Vector3(156, 60, 18),
      new THREE.Vector3(128, 36, 98),
      new THREE.Vector3(48, 28, 148),
      new THREE.Vector3(-56, 32, 146),
      new THREE.Vector3(-132, 48, 92),

      new THREE.Vector3(-138, 72, -16),
      new THREE.Vector3(-84, 92, -108),
      new THREE.Vector3(36, 110, -124),
      new THREE.Vector3(122, 126, -38),
      new THREE.Vector3(96, 142, 82),

      new THREE.Vector3(6, 162, 112),
      new THREE.Vector3(-76, 180, 62),
      new THREE.Vector3(-64, 198, -28),
      new THREE.Vector3(24, 218, -76),
      new THREE.Vector3(110, 248, -110)
    ], false, 'centripetal', 0.5);

    // Damped Tracking Camera + Perlin Noise Handheld Shake + Optical Motion Blur Vector
    const camPosCur = new THREE.Vector3();
    const camLookCur = new THREE.Vector3();
    const camPrevPos = new THREE.Vector3();
    const camMotionVec = new THREE.Vector2(0, 0);
    let camInitialized = false;
    let lastCamT = -1;

    // 3rd-Person Cinematic Flank Chase Camera with Damped Tracking & Handheld Perlin Shake
    function updateCamera(t, ds) {
      const hp = ds.headPos;
      const fwd = ds.forward;
      const radialOut = new THREE.Vector3(hp.x, 0, hp.z).normalize();

      // Smoothly modulate 3rd-person distance & elevation across acts
      let back = 52, up = 16, out = 36, lookFwd = 18, lookIn = 20, fov = 48;
      if (t < 14) {
        const p = smoothstep(0, 14, t);
        back = lerp(56, 48, p);
        up = lerp(18, 14, p);
        out = lerp(38, 32, p);
        lookIn = 18;
        fov = 48;
      } else if (t < 28) {
        const p = smoothstep(14, 28, t);
        back = lerp(48, 44, p);
        up = lerp(14, 15, p);
        out = lerp(30, 34, p);
        lookIn = 28; // Frame waterfalls, bridge, pagodas & lake beside the dragon!
        fov = 52;
      } else if (t < 45) {
        back = 46;
        up = 15;
        out = 36;
        lookIn = 26;
        fov = 50;
      } else {
        // Dramatic heroic 3/4 view showcasing roaring jaws, fire stream, backlit wings & full body!
        const p = smoothstep(45, 52, t);
        back = lerp(46, 20, p);
        up = lerp(15, 11, p);
        out = lerp(36, 46, p);
        lookFwd = lerp(18, 16, p);
        lookIn = lerp(26, 6, p);
        fov = lerp(50, 48, p);
      }

      // On portrait mobile viewports (e.g. 6.7" 412x915 / 430x932), pull camera back & widen FOV
      // so the dragon is noticeably smaller and framed in full view behind cards (desktop unchanged).
      const mobileZoom = camera.aspect < 0.85 ? clamp((0.85 - camera.aspect) / 0.45, 0, 1) : 0;
      if (mobileZoom > 0) {
        const pull = 1 + mobileZoom * 1.15;
        back *= pull;
        out *= pull;
        up += mobileZoom * 14;
        fov += mobileZoom * 18;
      }

      const desiredPos = hp.clone()
        .addScaledVector(fwd, -back)
        .addScaledVector(new THREE.Vector3(0, 1, 0), up)
        .addScaledVector(radialOut, out);

      // Clamp camera cleanly above valley floor/water & outside central spire
      const camR = Math.sqrt(desiredPos.x * desiredPos.x + desiredPos.z * desiredPos.z);
      if (camR < 92 && desiredPos.y < 165) {
        const push = radialOut.clone().multiplyScalar(92 - camR);
        desiredPos.add(push);
      }
      if (desiredPos.y < 10) desiredPos.y = 10;

      const desiredLook = hp.clone()
        .addScaledVector(fwd, lookFwd)
        .addScaledVector(radialOut, -lookIn);

      const dtCam = lastCamT >= 0 ? clamp(Math.abs(t - lastCamT), 0.002, 0.08) : 0.0167;
      const snap = !camInitialized || Math.abs(t - lastCamT) > 2.2;
      lastCamT = t;

      if (snap) {
        camPosCur.copy(desiredPos);
        camLookCur.copy(desiredLook);
        camPrevPos.copy(desiredPos);
        camMotionVec.set(0, 0);
        camInitialized = true;
      } else {
        // Damped camera tracking: camera smoothly lags behind banking dragon
        const dampPos = 1.0 - Math.exp(-dtCam * 5.2);
        const dampLook = 1.0 - Math.exp(-dtCam * 7.4);
        camPrevPos.copy(camPosCur);
        camPosCur.lerp(desiredPos, dampPos);
        camLookCur.lerp(desiredLook, dampLook);

        const velDelta = camPosCur.clone().sub(camPrevPos);
        const spd = clamp(velDelta.length() * 0.0045, 0, 0.016);
        camMotionVec.set(
          clamp(velDelta.dot(ds.right) * 0.0028, -0.012, 0.012),
          clamp(velDelta.dot(ds.up) * 0.0022 + spd * 0.25, -0.010, 0.010)
        );
      }

      // Subtle organic handheld camera shake using multi-octave Perlin gradient noise!
      const shakeAmp = 0.55 + ds.roarEnv * 1.15;
      const shakeX = perlinFbm1(t * 0.72 + 3.1, 3) * shakeAmp;
      const shakeY = perlinFbm1(t * 0.64 + 19.4, 3) * shakeAmp * 0.85;
      const shakeRoll = perlinFbm1(t * 0.48 + 41.2, 2) * (0.010 + ds.roarEnv * 0.014);

      camera.position.set(
        camPosCur.x + shakeX,
        camPosCur.y + shakeY,
        camPosCur.z + perlinFbm1(t * 0.52 + 7.7, 2) * shakeAmp * 0.5
      );
      camera.lookAt(
        camLookCur.x + shakeX * 0.35,
        camLookCur.y + shakeY * 0.35,
        camLookCur.z
      );
      camera.rotateZ(shakeRoll);

      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      return {
        focusDist: camera.position.distanceTo(hp),
        motionBlur: camMotionVec
      };
    }

    function updateFrame(t) {
      t = clamp(t, 0, DURATION);
      const u = t / DURATION;

      skyMat.uniforms.uTime.value = t;
      clouds.updateClouds(t);
      flora.updateBirds(t);
      water.updateWater(t);

      // Subtle living lantern pulse
      arch.matLantern.emissiveIntensity = 3.0 + Math.sin(t * 4.5) * 0.45;
      arch.lanternLights.forEach((pl, i) => {
        pl.intensity = 48 + Math.sin(t * 5.1 + i * 1.9) * 10;
      });

      const dragonState = dragon.updateDragon(t, u, flightCurve);
      fx.updateParticles(t, u, flightCurve, dragonState);
      const optics = updateCamera(t, dragonState);

      // Keep high-res shadow frustum tightly centered on the dragon + nearby cliffs
      sunLight.target.position.copy(dragonState.headPos);
      sunLight.position.copy(dragonState.headPos).addScaledVector(sunDir, 360);
      sunLight.target.updateMatrixWorld();
      if (dSunLight) {
        dSunLight.position.copy(dragonState.headPos).addScaledVector(sunDir, 360);
      }

      // 1. Optional transparent dragon-only foreground pass -> blitted onto #dragon-canvas (z-index ABOVE info cards!)
      if (dragonOverlayCanvas && fgCtx) {
        const prevTone = renderer.toneMapping;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
        renderer.setRenderTarget(null);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, true);
        renderer.render(dragonScene, camera);
        fgCtx.clearRect(0, 0, dragonOverlayCanvas.width, dragonOverlayCanvas.height);
        fgCtx.drawImage(renderer.domElement, 0, 0, dragonOverlayCanvas.width, dragonOverlayCanvas.height);
        renderer.toneMapping = prevTone;
      }

      // 2. Render world scene through HDR Bloom + SSAO + Bokeh DOF + Motion Blur + ACES Grade
      post.render(scene, camera, t, dragonState.roarEnv, optics);

      // Project 3D dragon head & chest to normalized viewport coordinates [0..1] for reactive UI cards!
      camera.updateMatrixWorld();
      const headNdc = dragonState.headPos.clone().project(camera);
      const chestWorld = dragonState.headPos.clone().addScaledVector(dragonState.forward, -16.0);
      const chestNdc = chestWorld.project(camera);
      dragonState.headScreen = {
        x: (headNdc.x * 0.5 + 0.5),
        y: (-headNdc.y * 0.5 + 0.5),
        visible: headNdc.z >= -1 && headNdc.z <= 1
      };
      dragonState.chestScreen = {
        x: (chestNdc.x * 0.5 + 0.5),
        y: (-chestNdc.y * 0.5 + 0.5),
        visible: chestNdc.z >= -1 && chestNdc.z <= 1
      };

      if (onFrame) onFrame(t, dragonState);
    }

    function resize(w, h) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (dragonOverlayCanvas) {
        dragonOverlayCanvas.width = renderer.domElement.width;
        dragonOverlayCanvas.height = renderer.domElement.height;
      }
      post.resize(w, h);
    }

    // Evaluate initial frame synchronously
    updateFrame(0);

    // Expose measurable subsystem inventory for deterministic validation
    let instancedObjectCount = 0;
    let instancedMeshCount = 0;
    let pbrMaterialCount = 0;
    let shaderMaterialCount = 0;
    let emissiveLightCount = 0;
    let particleCount = 0;
    let proceduralMeshCount = 0;
    const seenMats = new Set();
    scene.traverse((obj) => {
      if (obj.isInstancedMesh) {
        instancedMeshCount++;
        instancedObjectCount += obj.count;
      } else if (obj.isMesh) {
        proceduralMeshCount++;
      } else if (obj.isPoints && obj.geometry && obj.geometry.attributes.position) {
        particleCount += obj.geometry.attributes.position.count;
      } else if (obj.isPointLight) {
        emissiveLightCount++;
      }
      if (obj.material && !seenMats.has(obj.material)) {
        seenMats.add(obj.material);
        if (obj.material.isMeshPhysicalMaterial || obj.material.isMeshStandardMaterial) pbrMaterialCount++;
        if (obj.material.isShaderMaterial) shaderMaterialCount++;
      }
    });
    const stats = {
      proceduralMeshCount,
      pbrMaterialCount,
      shaderMaterialCount,
      instancedMeshCount,
      instancedObjectCount,
      shadowMapEnabled: !!renderer.shadowMap.enabled,
      shadowMapSize: sunLight.shadow.mapSize.x,
      hasEnvMap: !!scene.environment,
      emissiveLightCount,
      particleCount,
      scultaPartCount: world.scultaPartCount + arch.scultaPartCount + flora.scultaPartCount + clouds.scultaPartCount + dragon.scultaPartCount,
      postHdrFloat: !!renderer.capabilities.isWebGL2 && !!(renderer.extensions.get('EXT_color_buffer_float') || renderer.extensions.get('EXT_color_buffer_half_float')),
      anisotropy: maxAniso,
      dragonOverlayActive: !!dragonOverlayCanvas,
      threePointLighting: true
    };

    return { updateFrame, resize, DURATION, renderer, scene, camera, stats };
  }

  global.createDragonFilm = createDragonFilm;
})(window);

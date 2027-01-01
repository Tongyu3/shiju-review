import React, { useEffect, useRef, useState } from 'react';
import type { SwitchMaterialId } from '../types';

export interface MaterialMeta {
  id: SwitchMaterialId;
  name: string;
  tagline: string;
  knobType: 'dewdrop' | 'inkbead' | 'pebble' | 'pearl';
  stageImg: string;
  crop: [number, number, number, number]; // sx, sy, sw, sh inside 768x512 stage image
  leftX: number;
  rightX: number;
  cy: number;
  r0: number;
  subTint: [number, number, number];
  envSilver: [number, number, number];
}

export const SWITCH_MATERIALS: MaterialMeta[] = [
  {
    id: 'ice',
    name: '冰晶',
    tagline: '冰川多面体 · 2.15x 融水透镜',
    knobType: 'dewdrop',
    stageImg: '/materials/stage_ice.jpg',
    crop: [128, 144, 512, 256],
    leftX: 256,
    rightX: 516,
    cy: 274,
    r0: 96,
    subTint: [0.56, 0.72, 0.86],
    envSilver: [0.90, 0.94, 0.97],
  },
  {
    id: 'moss',
    name: '苔藓蕨花',
    tagline: '立体微距苔藓 · 2.15x 露珠透镜',
    knobType: 'dewdrop',
    stageImg: '/materials/stage_moss.jpg',
    crop: [122, 134, 536, 268],
    leftX: 274,
    rightX: 506,
    cy: 274,
    r0: 94,
    subTint: [0.46, 0.66, 0.12],
    envSilver: [0.84, 0.87, 0.84],
  },
  {
    id: 'amber',
    name: '暖金琥珀',
    tagline: '悬浮微气泡 · 透亮琥珀露珠',
    knobType: 'dewdrop',
    stageImg: '/materials/stage_amber.jpg',
    crop: [130, 128, 516, 258],
    leftX: 262,
    rightX: 522,
    cy: 256,
    r0: 96,
    subTint: [0.88, 0.56, 0.14],
    envSilver: [0.95, 0.84, 0.66],
  },
  {
    id: 'celadon',
    name: '宋韵青瓷',
    tagline: '冰裂开片釉面 · 液态青瓷珠',
    knobType: 'dewdrop',
    stageImg: '/materials/stage_celadon.jpg',
    crop: [124, 130, 516, 258],
    leftX: 248,
    rightX: 508,
    cy: 256,
    r0: 96,
    subTint: [0.46, 0.70, 0.62],
    envSilver: [0.86, 0.92, 0.90],
  },
  {
    id: 'ink',
    name: '宣纸水墨',
    tagline: '手造宣纸 · 墨韵光珠',
    knobType: 'inkbead',
    stageImg: '/materials/track_ink.jpg',
    crop: [0, 0, 480, 240],
    leftX: 138,
    rightX: 342,
    cy: 120,
    r0: 84,
    subTint: [0.32, 0.34, 0.38],
    envSilver: [0.88, 0.87, 0.85],
  },
  {
    id: 'stone',
    name: '溪流鹅卵石',
    tagline: '天然砂岩 · 澄澈水珠',
    knobType: 'dewdrop',
    stageImg: '/materials/track_stone.jpg',
    crop: [0, 0, 480, 240],
    leftX: 138,
    rightX: 342,
    cy: 120,
    r0: 84,
    subTint: [0.70, 0.60, 0.48],
    envSilver: [0.89, 0.86, 0.82],
  },
  {
    id: 'sand',
    name: '枯山水沙',
    tagline: '禅意细沙 · 静谧黑石',
    knobType: 'pebble',
    stageImg: '/materials/track_sand.jpg',
    crop: [0, 0, 480, 240],
    leftX: 138,
    rightX: 342,
    cy: 120,
    r0: 84,
    subTint: [0.78, 0.72, 0.62],
    envSilver: [0.92, 0.90, 0.86],
  },
  {
    id: 'linen',
    name: '手作亚麻',
    tagline: '编织亚麻 · 温润珠光',
    knobType: 'pearl',
    stageImg: '/materials/track_linen.jpg',
    crop: [0, 0, 480, 240],
    leftX: 138,
    rightX: 342,
    cy: 120,
    r0: 84,
    subTint: [0.82, 0.74, 0.66],
    envSilver: [0.94, 0.91, 0.87],
  },
  {
    id: 'slate',
    name: '深岩板岩',
    tagline: '火山玄武岩 · 澄澈光滴',
    knobType: 'dewdrop',
    stageImg: '/materials/track_slate.jpg',
    crop: [0, 0, 480, 240],
    leftX: 138,
    rightX: 342,
    cy: 120,
    r0: 84,
    subTint: [0.46, 0.56, 0.68],
    envSilver: [0.78, 0.84, 0.90],
  },
];

// Shared image cache so multiple MaterialSwitches never reload the same JPG
const imageCache = new Map<string, HTMLImageElement>();

function loadCachedImg(url: string, fallbackUrl: string, onLoad: (img: HTMLImageElement) => void) {
  const existing = imageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    onLoad(existing);
    return;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    imageCache.set(url, img);
    onLoad(img);
  };
  img.onerror = () => {
    if (url !== fallbackUrl) loadCachedImg(fallbackUrl, fallbackUrl, onLoad);
  };
  img.src = url;
}

const VS_SRC = `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const FS_SRC = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uTex;
  uniform vec2 uRes;
  uniform vec4 uCropUv;    // x0, y0, w, h in [0..1]
  uniform vec2 uCenter;    // pixel coords in cropped space
  uniform vec2 uRadii;     // rx, ry in cropped space
  uniform float uDomeRatio;
  uniform float uKnobMode; // 0=dewdrop, 1=inkbead, 2=pebble, 3=pearl
  uniform float uNightMix; // 0.0 = sunlit day, 1.0 = moonlit night
  uniform vec3 uSubTint;
  uniform vec3 uEnvSilver;

  vec2 toTexUv(vec2 cropUv) {
    return clamp(uCropUv.xy + clamp(cropUv, 0.002, 0.998) * uCropUv.zw, 0.002, 0.998);
  }

  vec3 sampleOpticBlur(vec2 cropUv, float pxRadius) {
    if (pxRadius < 0.35) return texture2D(uTex, toTexUv(cropUv)).rgb;
    vec2 step = vec2(pxRadius) / uRes;
    vec3 acc = texture2D(uTex, toTexUv(cropUv)).rgb * 0.24;
    acc += texture2D(uTex, toTexUv(cropUv + vec2( step.x, 0.0))).rgb * 0.11;
    acc += texture2D(uTex, toTexUv(cropUv + vec2(-step.x, 0.0))).rgb * 0.11;
    acc += texture2D(uTex, toTexUv(cropUv + vec2(0.0,  step.y))).rgb * 0.11;
    acc += texture2D(uTex, toTexUv(cropUv + vec2(0.0, -step.y))).rgb * 0.11;
    vec2 d = step * 0.707;
    acc += texture2D(uTex, toTexUv(cropUv + vec2( d.x,  d.y))).rgb * 0.08;
    acc += texture2D(uTex, toTexUv(cropUv + vec2(-d.x,  d.y))).rgb * 0.08;
    acc += texture2D(uTex, toTexUv(cropUv + vec2( d.x, -d.y))).rgb * 0.08;
    acc += texture2D(uTex, toTexUv(cropUv + vec2(-d.x, -d.y))).rgb * 0.08;
    return acc;
  }

  float skylightPatch(vec2 p, vec2 center, vec2 size, float angle) {
    vec2 d = p - center;
    float ca = cos(angle), sa = sin(angle);
    vec2 r = vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y) / size;
    float warp = 0.12 * sin(r.x * 3.1 + r.y * 2.4);
    float dist = max(abs(r.x) + warp, abs(r.y) - warp * 0.6);
    return smoothstep(1.06, 0.78, dist);
  }

  vec3 gradeNight(vec3 c, float nightMix) {
    // Deep, cinematic moonlit night grading: dims bright daytime exposure & cools shadows naturally
    vec3 moonTint = vec3(0.42, 0.49, 0.60);
    vec3 darkCol = pow(max(c, vec3(0.001)), vec3(1.18)) * moonTint;
    return mix(c, darkCol, clamp(nightMix, 0.0, 1.0));
  }

  void main() {
    vec2 px = vUv * uRes;
    vec3 baseCol = gradeNight(texture2D(uTex, toTexUv(vUv)).rgb, uNightMix);

    // Grounded contact shadow on substrate
    vec2 shD = (px - (uCenter + vec2(3.0, 6.0) * uDomeRatio)) / (uRadii * 1.04);
    float shadow = exp(-dot(shD, shD) * 2.6) * mix(0.44, 0.58, uNightMix);
    vec3 col = baseCol * (1.0 - shadow);

    // Subtle warm sunlit or cool moonlit transmitted light below lower rim
    if (uKnobMode < 0.5) {
      vec2 caD = (px - (uCenter + vec2(5.0, 10.0) / uDomeRatio)) / (uRadii * 0.62);
      vec3 activeTint = mix(uSubTint, uSubTint * 0.45 + vec3(0.18, 0.28, 0.38), uNightMix);
      col += activeTint * (exp(-dot(caD, caD) * 3.2) * mix(0.15, 0.12, uNightMix) * uDomeRatio);
    }

    vec2 p = (px - uCenter) / uRadii;
    float r2 = dot(p, p);
    if (r2 >= 1.0) {
      gl_FragColor = vec4(col, 1.0);
      return;
    }

    float z = sqrt(max(0.0001, 1.0 - r2));
    vec3 N = normalize(vec3(p.x, p.y, z / max(0.65, uDomeRatio)));
    float cosI = clamp(N.z, 0.0, 1.0);
    float bottomWeight = clamp((p.y + 0.12) / 1.12, 0.0, 1.0);

    vec3 envRim = mix(uEnvSilver, vec3(0.44, 0.54, 0.66), uNightMix);
    vec3 specCol = mix(vec3(0.97, 0.98, 0.97), vec3(0.76, 0.86, 0.96), uNightMix);

    vec3 knobCol;
    if (uKnobMode < 0.5) {
      // Crystal 2.15x Convex Optical Water Droplet (Daylight -> Moonlit Night)
      float effMag = 1.0 + 1.15 * (0.72 + 0.28 * uDomeRatio);
      float radialFactor = mix(1.0 / effMag, 1.08, pow(r2, 2.6));
      vec2 refrUv = (uCenter + p * uRadii * radialFactor) / uRes;
      float blurPx = 1.8 * (bottomWeight * bottomWeight * 1.15 + pow(r2, 2.0) * 0.5);
      knobCol = gradeNight(sampleOpticBlur(refrUv, blurPx), uNightMix * 0.92) * (0.98 + 0.06 * z);

      float fresnel = pow(1.0 - cosI, 3.8);
      float topSideGlass = smoothstep(0.56, 0.98, r2) * (0.42 + 0.58 * clamp(-p.y * 0.6 + 0.4, 0.0, 1.0));
      knobCol = mix(knobCol, envRim, topSideGlass * mix(0.46, 0.34, uNightMix));

      float darkThread = smoothstep(0.68, 0.86, r2) * (1.0 - smoothstep(0.88, 0.98, r2));
      knobCol *= (1.0 - darkThread * 0.26);

      float lowerRimGlow = smoothstep(0.28, 0.95, p.y) * smoothstep(0.38, 0.92, r2) * (1.0 - smoothstep(0.92, 1.0, r2));
      vec3 lowerTint = mix(uSubTint, uSubTint * 0.4 + vec3(0.22, 0.32, 0.42), uNightMix);
      knobCol = mix(knobCol, knobCol * 1.14 + lowerTint * 0.30, lowerRimGlow * 0.54);

      vec2 rc = N.xy;
      float w1 = skylightPatch(rc, vec2(-0.20, -0.34), vec2(0.09, 0.06), -0.35);
      float w2 = skylightPatch(rc, vec2( 0.30, -0.22), vec2(0.13, 0.05),  0.12);
      float spec = clamp(w1 * 0.90 + w2 * 0.68, 0.0, 0.90) * mix(1.0, 0.72, uNightMix);
      knobCol = mix(knobCol, specCol, spec);
      knobCol += envRim * fresnel * mix(0.12, 0.20, uNightMix);
    } else if (uKnobMode < 1.5) {
      vec3 L = normalize(vec3(-0.45, -0.55, 0.70));
      vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
      float diff = max(0.0, dot(N, L));
      float spec = pow(max(0.0, dot(N, H)), 64.0) * mix(1.0, 0.7, uNightMix);
      knobCol = vec3(0.05, 0.055, 0.065) + vec3(0.12) * diff * mix(1.0, 0.55, uNightMix) + specCol * spec;
    } else if (uKnobMode < 2.5) {
      vec3 L = normalize(vec3(-0.42, -0.56, 0.71));
      vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
      float diff = max(0.0, dot(N, L));
      float spec = pow(max(0.0, dot(N, H)), 14.0) * 0.22;
      knobCol = gradeNight(vec3(0.16, 0.16, 0.155) + vec3(0.24, 0.235, 0.225) * diff, uNightMix * 0.75) + specCol * spec * 0.7;
    } else {
      vec3 L = normalize(vec3(-0.45, -0.55, 0.70));
      vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
      float diff = max(0.0, dot(N, L));
      float spec = pow(max(0.0, dot(N, H)), 42.0) * 0.82;
      float irid = pow(1.0 - cosI, 2.4) * 0.16;
      knobCol = gradeNight(vec3(0.76, 0.68, 0.63) + vec3(0.24, 0.22, 0.20) * diff, uNightMix * 0.65) + specCol * (irid + spec * mix(1.0, 0.68, uNightMix));
    }

    float featherStart = 0.935 - bottomWeight * 0.055;
    float alpha = 1.0 - smoothstep(featherStart, 1.0, r2);
    gl_FragColor = vec4(mix(col, knobCol, alpha), 1.0);
  }
`;

interface MaterialSwitchProps {
  checked: boolean;
  onToggle: () => void;
  material: SwitchMaterialId;
  title?: string;
  size?: 'sm' | 'md' | 'lg';
  nightMode?: boolean;
  /** When true (Day/Night toggle), smoothly shifts sunlight -> moonlit night in sync with droplet travel */
  syncNightWithPosition?: boolean;
}

/**
 * GPU WebGL Photorealistic Natural-Material Switch
 * Runs true 240Hz Spring-Damper + Volume-Conserving Rayleigh Capillary ODE
 * with real-time 2.15x convex lens refraction and smooth Day -> Moonlit Night shading.
 */
export const MaterialSwitch: React.FC<MaterialSwitchProps> = ({
  checked,
  onToggle,
  material,
  title,
  size = 'md',
  nightMode = false,
  syncNightWithPosition = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const nightRef = useRef({ nightMode, syncNightWithPosition });
  nightRef.current = { nightMode, syncNightWithPosition };
  const stateRef = useRef({
    pos: checked ? 1 : 0,
    vel: 0,
    target: checked ? 1 : 0,
    capDeform: 0,
    capVel: 0,
    texReady: false,
    imgW: 768,
    imgH: 512,
    running: false,
  });

  const glCtxRef = useRef<{
    gl: WebGLRenderingContext;
    tex: WebGLTexture;
    locs: Record<string, WebGLUniformLocation | null>;
  } | null>(null);

  const meta = SWITCH_MATERIALS.find((m) => m.id === material) || SWITCH_MATERIALS[0];
  const metaRef = useRef(meta);
  metaRef.current = meta;

  const dims =
    size === 'lg'
      ? { cssW: 112, cssH: 58, cw: 224, ch: 116 }
      : size === 'sm'
      ? { cssW: 54, cssH: 28, cw: 144, ch: 74 }
      : { cssW: 66, cssH: 34, cw: 164, ch: 84 };

  const renderOnceRef = useRef<() => void>(() => {});

  // Initialize WebGL context once per switch instance
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl || gl.isContextLost()) {
      setWebglUnavailable(true);
      return;
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VS_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FS_SRC);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const locs = {
      uRes: gl.getUniformLocation(prog, 'uRes'),
      uCropUv: gl.getUniformLocation(prog, 'uCropUv'),
      uCenter: gl.getUniformLocation(prog, 'uCenter'),
      uRadii: gl.getUniformLocation(prog, 'uRadii'),
      uDomeRatio: gl.getUniformLocation(prog, 'uDomeRatio'),
      uKnobMode: gl.getUniformLocation(prog, 'uKnobMode'),
      uNightMix: gl.getUniformLocation(prog, 'uNightMix'),
      uSubTint: gl.getUniformLocation(prog, 'uSubTint'),
      uEnvSilver: gl.getUniformLocation(prog, 'uEnvSilver'),
    };
    glCtxRef.current = { gl, tex, locs };

    const drawFrame = () => {
      const ctx = glCtxRef.current;
      const st = stateRef.current;
      const m = metaRef.current;
      if (!ctx || !st.texReady) return;

      const { gl: g, locs: l } = ctx;
      const cw = canvas.width;
      const ch = canvas.height;
      const [sx, sy, sw, sh] = m.crop;
      const iw = st.imgW;
      const ih = st.imgH;

      // Map coordinates from source stage image space into cropped canvas pixel space
      const scaleX = cw / sw;
      const scaleY = ch / sh;
      const leftPx = (m.leftX - sx) * scaleX;
      const rightPx = (m.rightX - sx) * scaleX;
      const cyPx = (m.cy - sy) * scaleY;
      const baseR = m.r0 * Math.min(scaleX, scaleY) * 1.15;

      const stretch = Math.max(-0.22, Math.min(0.28, st.capDeform));
      const rx = baseR * (1 + stretch * 0.72);
      const ry = baseR * (1 - stretch * 0.34);
      const rz = (baseR * baseR * baseR) / (rx * ry);
      const domeRatio = rz / baseR;
      const cx = leftPx + st.pos * (rightPx - leftPx);

      const knobMode =
        m.knobType === 'dewdrop' ? 0 : m.knobType === 'inkbead' ? 1 : m.knobType === 'pebble' ? 2 : 3;

      const nightMix = nightRef.current.syncNightWithPosition
        ? Math.max(0, Math.min(1, st.pos))
        : nightRef.current.nightMode
        ? 1
        : 0;

      g.viewport(0, 0, cw, ch);
      g.uniform2f(l.uRes, cw, ch);
      g.uniform4f(l.uCropUv, sx / iw, sy / ih, sw / iw, sh / ih);
      g.uniform2f(l.uCenter, cx, cyPx);
      g.uniform2f(l.uRadii, rx, ry);
      g.uniform1f(l.uDomeRatio, domeRatio);
      g.uniform1f(l.uKnobMode, knobMode);
      g.uniform1f(l.uNightMix, nightMix);
      g.uniform3f(l.uSubTint, m.subTint[0], m.subTint[1], m.subTint[2]);
      g.uniform3f(l.uEnvSilver, m.envSilver[0], m.envSilver[1], m.envSilver[2]);
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    };

    renderOnceRef.current = drawFrame;

    return () => {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      try {
        gl.deleteTexture(tex);
        if (buf) gl.deleteBuffer(buf);
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      } catch {
        // ignore cleanup errors
      }
      glCtxRef.current = null;
    };
  }, []);

  // Load & bind active material texture whenever material changes
  useEffect(() => {
    const fallback = `/materials/track_${material}.jpg`;
    loadCachedImg(meta.stageImg, fallback, (img) => {
      const ctx = glCtxRef.current;
      if (!ctx) return;
      stateRef.current.imgW = img.naturalWidth || 768;
      stateRef.current.imgH = img.naturalHeight || 512;
      ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, ctx.tex);
      ctx.gl.texImage2D(ctx.gl.TEXTURE_2D, 0, ctx.gl.RGBA, ctx.gl.RGBA, ctx.gl.UNSIGNED_BYTE, img);
      stateRef.current.texReady = true;
      renderOnceRef.current();
    });
  }, [material, meta.stageImg]);

  // Re-render when nightMode prop changes on non-theme switches (e.g. AI switch in Extract)
  useEffect(() => {
    renderOnceRef.current();
  }, [nightMode]);

  // Run true 240Hz Spring-Damper + Rayleigh Capillary ODE when checked changes
  useEffect(() => {
    const st = stateRef.current;
    const nextTarget = checked ? 1 : 0;
    if (st.target !== nextTarget) {
      st.target = nextTarget;
      st.capVel += 1.65;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const rawDt = Math.min(0.04, (now - lastTs) / 1000);
      lastTs = now;
      const subSteps = Math.max(1, Math.ceil(rawDt / (1 / 240)));
      const dt = rawDt / subSteps;
      const k = 250;
      const c = 2 * 0.68 * Math.sqrt(k);

      for (let i = 0; i < subSteps; i++) {
        const acc = -k * (st.pos - st.target) - c * st.vel;
        st.vel += acc * dt;
        st.pos += st.vel * dt;

        const speedStretch = Math.min(0.24, Math.abs(st.vel) * 0.068);
        const brakingImpulse = -acc * Math.sign(st.vel || 1) * 0.0022;
        const capAcc = -420 * (st.capDeform - speedStretch) - 13.5 * st.capVel + brakingImpulse * 16;
        st.capVel += capAcc * dt;
        st.capDeform += st.capVel * dt;
      }

      renderOnceRef.current();

      const settled =
        Math.abs(st.pos - st.target) < 0.0008 &&
        Math.abs(st.vel) < 0.002 &&
        Math.abs(st.capDeform) < 0.001 &&
        Math.abs(st.capVel) < 0.002;

      if (!settled) {
        rafId = requestAnimationFrame(step);
      } else {
        st.pos = st.target;
        st.vel = 0;
        st.capDeform = 0;
        st.capVel = 0;
        renderOnceRef.current();
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [checked]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={onToggle}
      style={{ width: `${dims.cssW}px`, height: `${dims.cssH}px` }}
      className="relative rounded-full overflow-hidden p-0 border-0 cursor-pointer shrink-0 active:scale-[0.97] transition-transform"
    >
      {webglUnavailable ? (
        <div
          className="w-full h-full relative rounded-full bg-cover bg-center transition-all duration-300"
          style={{
            backgroundImage: `url(/materials/track_${material}.jpg)`,
            filter: (syncNightWithPosition ? checked : nightMode)
              ? 'brightness(0.58) saturate(0.85)'
              : 'none',
          }}
        >
          <span
            className="absolute top-1/2 -translate-y-1/2 rounded-full transition-all duration-300 shadow-md"
            style={{
              width: `${Math.round(dims.cssH * 0.78)}px`,
              height: `${Math.round(dims.cssH * 0.78)}px`,
              left: checked
                ? `${dims.cssW - Math.round(dims.cssH * 0.78) - 4}px`
                : '4px',
              background:
                meta.knobType === 'inkbead' || meta.knobType === 'pebble'
                  ? 'radial-gradient(circle at 35% 30%, #4b5563, #111827)'
                  : 'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.92), rgba(220,235,248,0.55) 60%, rgba(160,185,210,0.45))',
              border: '1px solid rgba(255,255,255,0.65)',
            }}
          />
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          width={dims.cw}
          height={dims.ch}
          className="w-full h-full block rounded-full"
        />
      )}
      {/* Crisp recessed glass bezel overlay: cleanly seals the perimeter with ZERO white fringe */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{
          boxShadow:
            'inset 0 2px 5px rgba(0, 0, 0, 0.34), inset 0 -1px 2px rgba(255, 255, 255, 0.24), inset 0 0 0 1px rgba(255, 255, 255, 0.16)',
        }}
      />
    </button>
  );
};

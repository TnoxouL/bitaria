import { useEffect, useRef } from "react";

interface LiquidGlassCanvasProps {
  imageUrl?: string | null;
  cornerRadius?: number;
  light?: boolean;
  className?: string;
}

const VS_SOURCE = `
precision mediump float;
attribute vec2 a_position;
varying vec2 v_uv;
varying vec2 v_shape;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  v_shape = a_position * 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FS_SOURCE = `
precision mediump float;
uniform sampler2D u_tex;
uniform vec2 u_size;
uniform float u_radius;
uniform float u_ior;
uniform float u_thickness;
uniform float u_normalStrength;
uniform float u_transition;
uniform float u_smooth;
uniform float u_highlightWidth;
uniform vec4 u_overlay;
uniform float u_tintStrength;
varying vec2 v_uv;
varying vec2 v_shape;

float sminPoly(float a, float b, float k) {
  if (k <= 0.0) return min(a, b);
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float smaxPoly(float a, float b, float k) {
  if (k <= 0.0) return max(a, b);
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(b, a, h) + k * h * (1.0 - h);
}

float sdBoxSmooth(vec2 p, vec2 b, float r, float k) {
  vec2 q = abs(p) - b + r;
  float termA = smaxPoly(q.x, q.y, k);
  float termB = sminPoly(termA, 0.0, k * 0.5);
  vec2 qLen = vec2(smaxPoly(q.x, 0.0, k), smaxPoly(q.y, 0.0, k));
  return termB + length(qLen) - r;
}

float heightFromSdf(vec2 p, vec2 b, float r, float k, float tw) {
  float d = sdBoxSmooth(p, b, r, k) / tw;
  float h = 1.0 - (1.0 / (1.0 + exp(-d * 5.5)));
  return clamp(h, 0.0, 1.0);
}

void main() {
  float r = min(u_radius, min(u_size.x, u_size.y) * 0.5);
  vec2 p = v_shape * u_size;
  vec2 halfSize = u_size * 0.5;
  float dist = sdBoxSmooth(p, halfSize, r, u_smooth);
  if (dist > 0.5) discard;

  vec2 step1 = vec2(0.75 / u_size.x, 0.75 / u_size.y);
  float hx1 = heightFromSdf((v_shape + vec2(step1.x, 0.0)) * u_size, halfSize, r, u_smooth, u_transition);
  float hx2 = heightFromSdf((v_shape - vec2(step1.x, 0.0)) * u_size, halfSize, r, u_smooth, u_transition);
  float hy1 = heightFromSdf((v_shape + vec2(0.0, step1.y)) * u_size, halfSize, r, u_smooth, u_transition);
  float hy2 = heightFromSdf((v_shape - vec2(0.0, step1.y)) * u_size, halfSize, r, u_smooth, u_transition);

  float dx = (hx1 - hx2) / 1.5;
  float dy = (hy1 - hy2) / 1.5;
  vec3 normal = normalize(vec3(-dx * u_normalStrength, -dy * u_normalStrength, 1.0));

  vec3 inc = vec3(0.0, 0.0, -1.0);
  vec3 refIn = refract(inc, normal, 1.0 / u_ior);
  vec3 refOut = refract(refIn, -normal, u_ior);
  vec2 offset = (refOut.xy * u_thickness) / u_size;
  vec2 uv = clamp(v_uv + offset, 0.002, 0.998);

  vec2 px = vec2(2.2 / u_size.x, 2.2 / u_size.y);
  vec4 col = texture2D(u_tex, uv) * 0.36;
  col += texture2D(u_tex, clamp(uv + vec2(px.x, 0.0), 0.002, 0.998)) * 0.16;
  col += texture2D(u_tex, clamp(uv - vec2(px.x, 0.0), 0.002, 0.998)) * 0.16;
  col += texture2D(u_tex, clamp(uv + vec2(0.0, px.y), 0.002, 0.998)) * 0.16;
  col += texture2D(u_tex, clamp(uv - vec2(0.0, px.y), 0.002, 0.998)) * 0.16;

  float hVal = heightFromSdf(p, halfSize, r, u_smooth, u_transition);
  vec4 mixed = mix(col, u_overlay, u_tintStrength * (0.65 + 0.35 * hVal));

  float edgeDist = abs(dist);
  float edgeAlpha = max(0.0, 1.0 - smoothstep(0.0, u_highlightWidth, edgeDist));
  float dir = (normal.x * normal.y + 1.0) * 0.5;
  float spec = edgeAlpha * (0.28 + 0.52 * dir);

  gl_FragColor = mix(mixed, vec4(1.0, 1.0, 1.0, 1.0), spec * 0.16);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function buildFallbackBackdropCanvas(light: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (ctx !== null) {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    if (light) {
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.5, "#eef2ff");
      grad.addColorStop(1, "#e7e5e4");
    } else {
      grad.addColorStop(0, "#172033");
      grad.addColorStop(0.45, "#111219");
      grad.addColorStop(1, "#090a0e");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    const glow = ctx.createRadialGradient(72, 48, 8, 72, 48, 150);
    glow.addColorStop(0, light ? "rgba(99,102,241,0.16)" : "rgba(56,189,248,0.22)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 256, 256);
  }
  return c;
}

export function LiquidGlassCanvas({
  imageUrl,
  cornerRadius = 26,
  light = false,
  className = "",
}: LiquidGlassCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;
    const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false });
    if (gl === null) return undefined;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VS_SOURCE);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS_SOURCE);
    if (vs === null || fs === null) return undefined;

    const program = gl.createProgram();
    if (program === null) return undefined;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined;

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const posLoc = gl.getAttribLocation(program, "a_position");
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    let disposed = false;

    const draw = () => {
      if (disposed) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(gl.getUniformLocation(program, "u_tex"), 0);
      gl.uniform2f(gl.getUniformLocation(program, "u_size"), rect.width || 350, rect.height || 700);
      gl.uniform1f(gl.getUniformLocation(program, "u_radius"), cornerRadius);
      gl.uniform1f(gl.getUniformLocation(program, "u_ior"), 1.12);
      gl.uniform1f(gl.getUniformLocation(program, "u_thickness"), 34.0);
      gl.uniform1f(gl.getUniformLocation(program, "u_normalStrength"), 5.8);
      gl.uniform1f(gl.getUniformLocation(program, "u_transition"), 9.0);
      gl.uniform1f(gl.getUniformLocation(program, "u_smooth"), 0.0);
      gl.uniform1f(gl.getUniformLocation(program, "u_highlightWidth"), 2.6);
      if (light) {
        gl.uniform4f(gl.getUniformLocation(program, "u_overlay"), 0.99, 0.99, 0.98, 1.0);
        gl.uniform1f(gl.getUniformLocation(program, "u_tintStrength"), 0.78);
      } else {
        gl.uniform4f(gl.getUniformLocation(program, "u_overlay"), 0.06, 0.07, 0.09, 1.0);
        gl.uniform1f(gl.getUniformLocation(program, "u_tintStrength"), 0.74);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    const uploadFallback = () => {
      const fallback = buildFallbackBackdropCanvas(light);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fallback);
      draw();
    };

    uploadFallback();

    if (imageUrl) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (disposed) return;
        try {
          const off = document.createElement("canvas");
          off.width = 360;
          off.height = 640;
          const octx = off.getContext("2d");
          if (octx !== null) {
            const scale = Math.max(off.width / img.width, off.height / img.height) * 1.24;
            const dw = img.width * scale;
            const dh = img.height * scale;
            const dx = (off.width - dw) * 0.5;
            const dy = (off.height - dh) * 0.5;
            octx.fillStyle = light ? "#f4f3ef" : "#0b0c10";
            octx.fillRect(0, 0, off.width, off.height);
            octx.filter = light
              ? "blur(44px) saturate(1.25) brightness(1.15)"
              : "blur(40px) saturate(1.48) brightness(0.76)";
            octx.drawImage(img, dx, dy, dw, dh);
            octx.filter = "none";
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, off);
            draw();
            return;
          }
          uploadFallback();
        } catch {
          uploadFallback();
        }
      };
      img.src = imageUrl;
    }

    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);

    return () => {
      disposed = true;
      observer.disconnect();
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [imageUrl, cornerRadius, light]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
}

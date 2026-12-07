/**
 * Optical WebGL2 Liquid Glass Renderer
 *
 * Optical SDF refraction, chromatic dispersion, Fresnel reflection, and specular glare
 * techniques adapted from Liquid Glass Studio (https://github.com/iyinchao/liquid-glass-studio)
 * Copyright (c) 2024 Charles Yin — MIT License.
 *
 * Uses an application-owned procedural aquatic field as the refracted background
 * (never captures or transmits live DOM/screen pixels).
 */

import type { GlassRenderConfig, GlassRenderer } from './GlassRenderer';

const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_shapeType; // 0 = capsule, 1 = superellipse, 2 = rounded
uniform float u_isDark;
uniform float u_variant; // 0 = regular, 1 = clear, 2 = dark
uniform float u_refraction;
uniform float u_fresnel;
uniform float u_dispersion;
uniform float u_glare;

// Superellipse / rounded box SDF in normalized aspect-corrected space
float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

// Controlled procedural aquatic backdrop field for deterministic optical refraction
vec3 sampleAquaticField(vec2 uv, float isDark) {
  float wave1 = sin(uv.x * 5.2 + u_time * 0.35) * cos(uv.y * 4.1 - u_time * 0.25);
  float wave2 = cos((uv.x + uv.y) * 7.5 - u_time * 0.2);
  float caustic = 0.5 + 0.5 * (wave1 * 0.6 + wave2 * 0.4);

  if (isDark > 0.5) {
    vec3 deep = vec3(0.05, 0.09, 0.14);
    vec3 teal = vec3(0.08, 0.32, 0.34);
    vec3 cyan = vec3(0.14, 0.45, 0.52);
    return mix(deep, mix(teal, cyan, caustic), 0.55);
  } else {
    vec3 mist = vec3(0.91, 0.96, 0.97);
    vec3 aqua = vec3(0.76, 0.90, 0.90);
    vec3 teal = vec3(0.58, 0.82, 0.80);
    return mix(mist, mix(aqua, teal, caustic), 0.52);
  }
}

void main() {
  vec2 aspect = vec2(u_resolution.x / max(u_resolution.y, 1.0), 1.0);
  vec2 p = (v_uv - 0.5) * aspect;
  vec2 halfSize = aspect * 0.5 - vec2(0.01);

  float radius = u_shapeType < 0.5
    ? halfSize.y
    : (u_shapeType < 1.5 ? min(halfSize.x, halfSize.y) * 0.42 : min(halfSize.x, halfSize.y) * 0.26);

  float d = sdRoundedBox(p, halfSize, radius);
  float aa = fwidth(d) + 0.002;
  float mask = 1.0 - smoothstep(-aa, aa, d);
  if (mask <= 0.001) {
    discard;
  }

  // Approximate surface normal from SDF gradient near the curved bezel
  vec2 eps = vec2(0.003, 0.0);
  vec2 grad = normalize(vec2(
    sdRoundedBox(p + eps.xy, halfSize, radius) - sdRoundedBox(p - eps.xy, halfSize, radius),
    sdRoundedBox(p + eps.yx, halfSize, radius) - sdRoundedBox(p - eps.yx, halfSize, radius)
  ) + vec2(1e-5));

  float edgeFactor = smoothstep(-0.22, 0.0, d);
  vec2 refractOffset = grad * edgeFactor * u_refraction * 0.08;

  // Chromatic dispersion across RGB channels
  float disp = u_dispersion * 0.018 * edgeFactor;
  float r = sampleAquaticField(v_uv - refractOffset * (1.0 - disp), u_isDark).r;
  float g = sampleAquaticField(v_uv - refractOffset, u_isDark).g;
  float b = sampleAquaticField(v_uv - refractOffset * (1.0 + disp), u_isDark).b;
  vec3 refracted = vec3(r, g, b);

  // Fresnel rim reflection
  float fresnel = pow(clamp(1.0 + d * 6.0, 0.0, 1.0), 3.0) * u_fresnel;

  // Specular glare highlight along top-left rim
  float glareAngle = dot(grad, normalize(vec2(-0.65, 0.76)));
  float specular = pow(max(glareAngle, 0.0), 6.0) * edgeFactor * u_glare;

  vec3 glassTint = u_variant > 1.5
    ? vec3(0.04, 0.06, 0.10)
    : (u_isDark > 0.5 ? vec3(0.09, 0.13, 0.20) : vec3(0.96, 0.99, 1.0));

  float tintMix = u_variant > 1.5 ? 0.72 : (u_variant > 0.5 ? 0.28 : 0.56);
  vec3 color = mix(refracted, glassTint, tintMix);
  color += vec3(0.85, 0.96, 1.0) * (fresnel * 0.32 + specular * 0.42);

  float alpha = (u_variant > 1.5 ? 0.88 : (u_variant > 0.5 ? 0.42 : 0.74)) * mask;
  fragColor = vec4(color, alpha);
}
`;

export class WebGLGlassRenderer implements GlassRenderer {
  public readonly tier = 'webgl2' as const;

  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buffer: WebGLBuffer | null = null;
  private rafId: number | null = null;
  private config: GlassRenderConfig | null = null;
  private startTime = performance.now();
  private lost = false;
  private onContextLostCallback?: () => void;

  constructor(onContextLost?: () => void) {
    this.onContextLostCallback = onContextLost;
  }

  public mount(canvas: HTMLCanvasElement, config: GlassRenderConfig): boolean {
    this.canvas = canvas;
    this.config = config;

    try {
      const gl = canvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: false,
        antialias: true,
        powerPreference: 'low-power',
      });
      if (!gl) return false;
      this.gl = gl;

      canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
      canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

      if (!this.initResources(gl)) {
        this.dispose();
        return false;
      }

      this.startLoop();
      return true;
    } catch {
      this.dispose();
      return false;
    }
  }

  private initResources(gl: WebGL2RenderingContext): boolean {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return false;

    const program = gl.createProgram();
    if (!program) return false;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return false;
    }
    this.program = program;

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !buffer) return false;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const posLoc = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.vao = vao;
    this.buffer = buffer;
    return true;
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.onContextLostCallback?.();
  };

  private handleContextRestored = () => {
    if (!this.gl) return;
    this.lost = false;
    if (this.initResources(this.gl)) {
      this.startLoop();
    }
  };

  public update(config: GlassRenderConfig): void {
    this.config = config;
    if (config.reducedMotion) {
      this.renderFrame(0);
    }
  }

  public resize(width: number, height: number, dpr: number): void {
    if (!this.canvas || !this.gl) return;
    const clampedDpr = Math.min(dpr, 2);
    const targetW = Math.max(1, Math.floor(width * clampedDpr));
    const targetH = Math.max(1, Math.floor(height * clampedDpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.gl.viewport(0, 0, targetW, targetH);
    }
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = () => {
      if (this.lost) return;
      if (typeof document !== 'undefined' && document.hidden) {
        this.rafId = requestAnimationFrame(tick);
        return;
      }
      const elapsed = this.config?.reducedMotion ? 0 : (performance.now() - this.startTime) * 0.001;
      this.renderFrame(elapsed);
      if (!this.config?.reducedMotion) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private renderFrame(timeSec: number): void {
    const gl = this.gl;
    const program = this.program;
    const config = this.config;
    if (!gl || !program || !config || !this.canvas || this.lost) return;

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(gl.getUniformLocation(program, 'u_resolution'), this.canvas.width, this.canvas.height);
    gl.uniform1f(gl.getUniformLocation(program, 'u_time'), timeSec);
    gl.uniform1f(
      gl.getUniformLocation(program, 'u_shapeType'),
      config.shape === 'capsule' ? 0 : config.shape === 'superellipse' ? 1 : 2,
    );
    gl.uniform1f(gl.getUniformLocation(program, 'u_isDark'), config.theme === 'dark' ? 1 : 0);
    gl.uniform1f(
      gl.getUniformLocation(program, 'u_variant'),
      config.variant === 'dark' ? 2 : config.variant === 'clear' ? 1 : 0,
    );
    gl.uniform1f(gl.getUniformLocation(program, 'u_refraction'), config.tuning.refractionStrength);
    gl.uniform1f(gl.getUniformLocation(program, 'u_fresnel'), config.tuning.fresnelIntensity);
    gl.uniform1f(gl.getUniformLocation(program, 'u_dispersion'), config.tuning.dispersionStrength);
    gl.uniform1f(gl.getUniformLocation(program, 'u_glare'), config.tuning.edgeHighlight);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.canvas) {
      this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
      this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    }
    if (this.gl) {
      if (this.buffer) this.gl.deleteBuffer(this.buffer);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.buffer = null;
    this.vao = null;
    this.program = null;
    this.gl = null;
    this.canvas = null;
  }
}

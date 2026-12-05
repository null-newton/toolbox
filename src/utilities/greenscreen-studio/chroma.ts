// WebGL chroma-key compositor. Draws a "cover"-fitted background, then each
// layer of the stack on top in order: every layer is keyed on its own colour in
// YCbCr chroma space (distance from the key's Cb/Cr, like OBS's chroma key),
// has its colour spill suppressed and is blended with premultiplied alpha.

export type RGB = [number, number, number]

export interface LayerParams {
  key: RGB // 0–255
  similarity: number // 0–1
  smoothness: number // 0–1
  spill: number // 0–1
  scale: number
  offset: [number, number] // in output uv units, y up
  mirror: boolean
}

export interface Layer {
  source: TexImageSource
  width: number
  height: number
  /** Re-upload every frame (video, camera). Static sources upload when the source changes. */
  dynamic: boolean
}

export interface StackItem {
  /** Stable id: one GPU texture is kept per id. */
  id: string
  layer: Layer
  params: LayerParams
}

export interface RenderOptions {
  transparent: boolean
  /** Show only this layer's alpha matte (black/white) instead of the composite. */
  matteId?: string | null
}

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() { v_uv = (a_pos + 1.0) * 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }
`

const FRAG = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_pass; // 0 = background, 1 = keyed layer
uniform vec2 u_bgScale;
uniform vec3 u_key;
uniform float u_sim;
uniform float u_smooth;
uniform float u_spill;
uniform float u_scale;
uniform vec2 u_fit;
uniform vec2 u_offset;
uniform float u_mirror;
uniform float u_matte;

vec2 chroma(vec3 c) {
  return vec2(
    -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b,
    0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b
  );
}

void main() {
  if (u_pass < 0.5) {
    gl_FragColor = vec4(texture2D(u_tex, (v_uv - 0.5) * u_bgScale + 0.5).rgb, 1.0);
    return;
  }
  vec2 fuv = (v_uv - 0.5 - u_offset) / (u_scale * u_fit) + 0.5;
  if (u_mirror > 0.5) fuv.x = 1.0 - fuv.x;
  float inside = step(0.0, fuv.x) * step(fuv.x, 1.0) * step(0.0, fuv.y) * step(fuv.y, 1.0);
  vec4 fg = texture2D(u_tex, clamp(fuv, 0.0, 1.0));

  float dist = distance(chroma(fg.rgb), chroma(u_key)) - u_sim * 0.5;
  float alpha = pow(clamp(dist / max(u_smooth * 0.5, 0.0005), 0.0, 1.0), 1.5) * inside;
  float spillAmount = pow(clamp(dist / max(u_spill * 0.5, 0.0005), 0.0, 1.0), 1.5);
  float luma = dot(fg.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 col = mix(vec3(luma), fg.rgb, spillAmount);

  if (u_matte > 0.5) { gl_FragColor = vec4(vec3(alpha), 1.0); return; }
  gl_FragColor = vec4(col * alpha, alpha);
}
`

const BG_ID = '__background__'
const UNIFORMS = ['u_tex', 'u_pass', 'u_bgScale', 'u_key', 'u_sim', 'u_smooth', 'u_spill', 'u_scale', 'u_fit', 'u_offset', 'u_mirror', 'u_matte'] as const

export class ChromaRenderer {
  private gl: WebGLRenderingContext
  private program: WebGLProgram
  private uniforms = {} as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>
  private textures = new Map<string, { tex: WebGLTexture; source: TexImageSource | null }>()

  readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true })
    if (!gl) throw new Error('WebGL is not available.')
    this.gl = gl
    this.program = link(gl, VERT, FRAG)
    gl.useProgram(this.program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const pos = gl.getAttribLocation(this.program, 'a_pos')
    gl.enableVertexAttribArray(pos)
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)

    for (const name of UNIFORMS) this.uniforms[name] = gl.getUniformLocation(this.program, name)
    gl.uniform1i(this.uniforms.u_tex, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  /** Bind the texture kept for `id`, uploading `layer` when it changed. Returns false until the source has data. */
  private bind(id: string, layer: Layer) {
    const { gl } = this
    let entry = this.textures.get(id)
    if (!entry) {
      entry = { tex: makeTexture(gl), source: null }
      this.textures.set(id, entry)
    }
    gl.bindTexture(gl.TEXTURE_2D, entry.tex)
    if (layer.dynamic || layer.source !== entry.source) {
      if (!ready(layer.source)) return entry.source !== null
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer.source)
      entry.source = layer.source
    }
    return true
  }

  render(stack: StackItem[], bg: Layer | null, opts: RenderOptions) {
    const { gl, uniforms: u } = this
    const outAspect = this.canvas.width / this.canvas.height
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(0, 0, 0, opts.matteId ? 1 : 0)
    gl.clear(gl.COLOR_BUFFER_BIT)

    const used = new Set<string>()
    if (bg && !opts.transparent && !opts.matteId) {
      used.add(BG_ID)
      if (this.bind(BG_ID, bg)) {
        const bgAspect = bg.width / bg.height
        gl.uniform1f(u.u_pass, 0)
        const [sx, sy] = bgAspect > outAspect ? [outAspect / bgAspect, 1] : [1, bgAspect / outAspect]
        gl.uniform2f(u.u_bgScale, sx, sy)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
    }

    gl.uniform1f(u.u_pass, 1)
    for (const { id, layer, params: p } of stack) {
      if (opts.matteId && id !== opts.matteId) continue
      used.add(id)
      if (!this.bind(id, layer)) continue
      const fit = containFit(layer.width / layer.height, outAspect)
      gl.uniform3f(u.u_key, p.key[0] / 255, p.key[1] / 255, p.key[2] / 255)
      gl.uniform1f(u.u_sim, p.similarity)
      gl.uniform1f(u.u_smooth, p.smoothness)
      gl.uniform1f(u.u_spill, p.spill)
      gl.uniform1f(u.u_scale, p.scale)
      gl.uniform2f(u.u_fit, fit[0], fit[1])
      gl.uniform2f(u.u_offset, p.offset[0], p.offset[1])
      gl.uniform1f(u.u_mirror, p.mirror ? 1 : 0)
      gl.uniform1f(u.u_matte, opts.matteId ? 1 : 0)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    // Free textures of layers that are gone (keep hidden ones only while they're in use)
    if (!opts.matteId) {
      for (const [id, entry] of this.textures) {
        if (!used.has(id)) { gl.deleteTexture(entry.tex); this.textures.delete(id) }
      }
    }
  }

  dispose() {
    const { gl } = this
    for (const entry of this.textures.values()) gl.deleteTexture(entry.tex)
    this.textures.clear()
    gl.deleteProgram(this.program)
  }
}

/** Share of the output frame (x, y) a "contain"-fitted layer occupies at scale 1. */
export function containFit(layerAspect: number, outAspect: number): [number, number] {
  return layerAspect > outAspect ? [1, outAspect / layerAspect] : [layerAspect / outAspect, 1]
}

const chromaOf = (c: RGB) => {
  const [r, g, b] = c.map((v) => v / 255)
  return [-0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 * r - 0.418688 * g - 0.081312 * b]
}

/** How opaque a pixel of colour `rgb` stays after keying (same formula as the shader). */
export function keyAlpha(rgb: RGB, p: Pick<LayerParams, 'key' | 'similarity' | 'smoothness'>) {
  const [a1, a2] = chromaOf(rgb), [b1, b2] = chromaOf(p.key)
  const dist = Math.hypot(a1 - b1, a2 - b2) - p.similarity * 0.5
  return Math.pow(Math.min(1, Math.max(0, dist / Math.max(p.smoothness * 0.5, 0.0005))), 1.5)
}

function ready(source: TexImageSource) {
  if (source instanceof HTMLVideoElement) return source.readyState >= 2 && source.videoWidth > 0
  if (source instanceof HTMLImageElement) return source.complete && source.naturalWidth > 0
  return true
}

function makeTexture(gl: WebGLRenderingContext) {
  const tex = gl.createTexture()
  if (!tex) throw new Error('Could not create texture.')
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
  return tex
}

function link(gl: WebGLRenderingContext, vs: string, fs: string) {
  const program = gl.createProgram()
  if (!program) throw new Error('Could not create shader program.')
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('Could not create shader.')
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error')
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Link error')
  return program
}

/** Read the average colour of a small area of `source` around pixel (x, y). */
export function sampleColor(source: CanvasImageSource, x: number, y: number, radius = 3): RGB {
  const size = radius * 2 + 1
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, x - radius, y - radius, size, size, 0, 0, size, size)
  return average(ctx.getImageData(0, 0, size, size).data, () => true)
}

/** Guess the screen colour from the frame's border: whichever of green or blue dominates. */
export function detectKey(source: CanvasImageSource, width: number, height: number): RGB | null {
  const w = 96, h = Math.max(8, Math.round((96 * height) / width))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const border: number[] = []
  const band = Math.max(2, Math.round(h * 0.08))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (y < band || y >= h - band || x < band || x >= w - band) border.push((y * w + x) * 4)
  }
  const greenish = (i: number) => data[i + 1] - Math.max(data[i], data[i + 2]) > 25
  const blueish = (i: number) => data[i + 2] - Math.max(data[i], data[i + 1]) > 25
  const greens = border.filter(greenish), blues = border.filter(blueish)
  const pick = greens.length >= blues.length ? greens : blues
  if (pick.length < border.length * 0.1) return null
  const set = new Set(pick)
  return average(data, (i) => set.has(i))
}

function average(data: Uint8ClampedArray, include: (i: number) => boolean): RGB {
  let r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i < data.length; i += 4) {
    if (!include(i)) continue
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
  }
  return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [0, 177, 64]
}

export const toHex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
export const fromHex = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB

export function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return null
  const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
  return types.find((t) => MediaRecorder.isTypeSupported(t)) ?? null
}

export function downloadBlob(blob: Blob, filename: string) {
  downloadUrl(URL.createObjectURL(blob), filename, true)
}

/** Save an object URL as a file. The link must be in the document for Firefox; revoke late so slow saves finish. */
export function downloadUrl(url: string, filename: string, revoke = false) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  if (revoke) setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// Offline video export: decodes the base clip frame by frame with mediabunny
// (WebCodecs), samples every other video layer (and a video background) at the
// same, looped, time, composites the stack through an off-screen ChromaRenderer
// and re-encodes it with the base clip's audio. Runs faster than realtime and
// never touches the on-screen preview.
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  ConversionCanceledError,
  Input,
  Mp4OutputFormat,
  Output,
  VideoSampleSink,
  WebMOutputFormat,
  canEncodeVideo,
  type VideoSample,
} from 'mediabunny'
import { ChromaRenderer, type Layer, type LayerParams, type StackItem } from './chroma'

export type ExportSource =
  | { kind: 'base' } // the clip being converted (sets length and audio)
  | { kind: 'video'; file: Blob; duration: number }
  | { kind: 'still'; layer: Layer }

export interface ExportLayer {
  id: string
  width: number
  height: number
  params: LayerParams
  source: ExportSource
}

export interface ExportBackground {
  still: Layer | null
  video: { file: Blob; width: number; height: number; duration: number } | null
}

export class ClipExportUnsupportedError extends Error {}

export interface ClipExport {
  promise: Promise<{ blob: Blob; ext: string }>
  cancel: () => void
}

/** Reads frames of a looping video at arbitrary times, keeping the last good frame. */
class Sampler {
  private held: VideoSample | null = null
  private input: Input
  private sink: VideoSampleSink | null
  private duration: number

  private constructor(input: Input, sink: VideoSampleSink | null, duration: number) {
    this.input = input
    this.sink = sink
    this.duration = duration
  }

  static async open(file: Blob, duration: number) {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack().catch(() => null)
    const sink = track && (await track.canDecode().catch(() => false)) ? new VideoSampleSink(track) : null
    const known = Number.isFinite(duration) && duration > 0 ? duration : await input.computeDuration().catch(() => 0)
    return new Sampler(input, sink, known)
  }

  async frameAt(time: number) {
    if (!this.sink) return null
    const next = await this.sink.getSample(this.duration > 0 ? time % this.duration : time)
    if (next) { this.held?.close(); this.held = next }
    return this.held ? this.held.toCanvasImageSource() : null
  }

  dispose() {
    this.held?.close()
    this.input.dispose()
  }
}

export function exportClip(
  baseFile: Blob,
  size: [number, number],
  layers: ExportLayer[],
  background: ExportBackground,
  transparent: boolean,
  onProgress: (p: number) => void,
): ClipExport {
  let conversion: Conversion | null = null
  let cancelled = false

  const run = async () => {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') throw new ClipExportUnsupportedError()
    const [width, height] = size
    // Transparent video needs VP9-in-WebM; otherwise prefer MP4/H.264 for compatibility
    const useMp4 = !transparent && (await canEncodeVideo('avc', { width, height }).catch(() => false))
    if (!useMp4 && !(await canEncodeVideo('vp9', { width, height }).catch(() => false))) throw new ClipExportUnsupportedError()

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const renderer = new ChromaRenderer(canvas)
    const samplers = new Map<string, Sampler>()
    const input = new Input({ source: new BlobSource(baseFile), formats: ALL_FORMATS })

    try {
      for (const l of layers) if (l.source.kind === 'video') samplers.set(l.id, await Sampler.open(l.source.file, l.source.duration))
      const bgSampler = background.video ? await Sampler.open(background.video.file, background.video.duration) : null
      if (bgSampler) samplers.set('__background__', bgSampler)

      const output = new Output({
        format: useMp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
        target: new BufferTarget(),
      })

      conversion = await Conversion.init({
        input,
        output,
        showWarnings: false,
        video: {
          codec: useMp4 ? 'avc' : 'vp9',
          alpha: transparent ? 'keep' : 'discard',
          forceTranscode: true,
          processedWidth: width,
          processedHeight: height,
          process: async (sample) => {
            const t = sample.timestamp
            const stack: StackItem[] = []
            for (const l of layers) {
              let source: TexImageSource | null
              if (l.source.kind === 'base') source = sample.toCanvasImageSource()
              else if (l.source.kind === 'still') source = l.source.layer.source
              else source = (await samplers.get(l.id)?.frameAt(t)) ?? null
              if (source) stack.push({ id: l.id, params: l.params, layer: { source, width: l.width, height: l.height, dynamic: true } })
            }
            let bg = background.still
            if (bgSampler && background.video) {
              const frame = await bgSampler.frameAt(t)
              bg = frame ? { source: frame, width: background.video.width, height: background.video.height, dynamic: true } : null
            }
            renderer.render(stack, bg, { transparent })
            return canvas
          },
        },
        audio: useMp4 ? { codec: 'aac' } : { codec: 'opus' },
      })
      if (cancelled) throw new ConversionCanceledError()
      if (!conversion.isValid) throw new ClipExportUnsupportedError()
      conversion.onProgress = onProgress
      await conversion.execute()
      const buffer = (output.target as BufferTarget).buffer
      if (!buffer) throw new Error('Export produced no data.')
      return { blob: new Blob([buffer], { type: output.format.mimeType }), ext: useMp4 ? 'mp4' : 'webm' }
    } finally {
      for (const s of samplers.values()) s.dispose()
      renderer.dispose()
      input.dispose()
    }
  }

  const promise = run()
  return {
    promise,
    cancel: () => {
      cancelled = true
      void conversion?.cancel()
    },
  }
}

export const isCancel = (err: unknown) => err instanceof ConversionCanceledError

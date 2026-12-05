// Offline clip export: decodes the foreground video frame by frame with
// mediabunny (WebCodecs), keys each frame through an off-screen ChromaRenderer
// and re-encodes it, copying the clip's audio across. Runs faster than realtime
// and never touches the on-screen preview.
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
import { ChromaRenderer, type ChromaParams, type Layer } from './chroma'

export interface ClipBackground {
  /** Static background (image or painted colour/gradient), or null for none. */
  still: Layer | null
  /** Background video file, sampled at the matching (looped) time. */
  video: { file: Blob; width: number; height: number; duration: number } | null
}

export class ClipExportUnsupportedError extends Error {}

export interface ClipExport {
  promise: Promise<{ blob: Blob; ext: string }>
  cancel: () => void
}

export function exportClip(
  file: Blob,
  size: [number, number],
  params: ChromaParams,
  background: ClipBackground,
  onProgress: (p: number) => void,
): ClipExport {
  let conversion: Conversion | null = null
  let cancelled = false

  const run = async () => {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') throw new ClipExportUnsupportedError()
    const [width, height] = size
    const alpha = params.transparent
    // Transparent video needs VP9-in-WebM; otherwise prefer MP4/H.264 for compatibility
    const useMp4 = !alpha && (await canEncodeVideo('avc', { width, height }).catch(() => false))
    if (!useMp4 && !(await canEncodeVideo('vp9', { width, height }).catch(() => false))) throw new ClipExportUnsupportedError()

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const renderer = new ChromaRenderer(canvas)

    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
    const bgInput = background.video ? new Input({ source: new BlobSource(background.video.file), formats: ALL_FORMATS }) : null
    const bgTrack = bgInput ? await bgInput.getPrimaryVideoTrack() : null
    const bgSink = bgTrack && (await bgTrack.canDecode()) ? new VideoSampleSink(bgTrack) : null
    const held: { bg: VideoSample | null } = { bg: null }

    const output = new Output({
      format: useMp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
      target: new BufferTarget(),
    })

    try {
      conversion = await Conversion.init({
        input,
        output,
        showWarnings: false,
        video: {
          codec: useMp4 ? 'avc' : 'vp9',
          alpha: alpha ? 'keep' : 'discard',
          forceTranscode: true,
          processedWidth: width,
          processedHeight: height,
          process: async (sample) => {
            let bg = background.still
            if (bgSink && background.video) {
              const t = background.video.duration > 0 ? sample.timestamp % background.video.duration : 0
              const next = await bgSink.getSample(t)
              if (next) { held.bg?.close(); held.bg = next }
              if (held.bg) bg = { source: held.bg.toCanvasImageSource(), width: background.video.width, height: background.video.height, dynamic: true }
            }
            renderer.render({ source: sample.toCanvasImageSource(), width: sample.displayWidth, height: sample.displayHeight, dynamic: true }, bg, params)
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
      held.bg?.close()
      renderer.dispose()
      input.dispose()
      bgInput?.dispose()
    }
  }

  return {
    promise: run(),
    cancel: () => {
      cancelled = true
      void conversion?.cancel()
    },
  }
}

export const isCancel = (err: unknown) => err instanceof ConversionCanceledError

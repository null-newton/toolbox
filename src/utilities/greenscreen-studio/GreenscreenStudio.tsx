import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import {
  Camera,
  Check,
  Circle,
  Download,
  Eye,
  FlipHorizontal2,
  ImagePlus,
  LoaderCircle,
  Move,
  Pause,
  Pipette,
  Play,
  RotateCcw,
  ScanEye,
  Square,
  UploadCloud,
  Video,
  WandSparkles,
  X,
} from 'lucide-react'
import { useT } from '../../i18n/LanguageContext'
import { ToolHeader } from '../../components/ToolHeader'
import {
  ChromaRenderer,
  detectKey,
  downloadBlob,
  downloadUrl,
  fromHex,
  pickRecorderMime,
  sampleColor,
  toHex,
  type Layer,
  type RGB,
} from './chroma'
import { ClipExportUnsupportedError, exportClip, isCancel, type ClipExport } from './export-clip'

const STR = {
  en: {
    eyebrow: 'Chroma key · on-device',
    intro: 'Key out a green or blue screen from your webcam, a photo or a video, put anything behind it and export a PNG or video. Nothing is uploaded.',
    source: 'Foreground',
    camera: 'Webcam',
    upload: 'Upload',
    stopCamera: 'Stop camera',
    dropTitle: 'Start with your webcam or a file',
    dropHint: 'Drop a photo or video shot in front of a green or blue screen',
    formats: 'JPG, PNG, WebP, MP4, WebM or MOV',
    key: 'Key colour',
    green: 'Green',
    blue: 'Blue',
    pick: 'Pick from preview',
    picking: 'Click the screen colour in the preview',
    auto: 'Auto-detect',
    autoFailed: 'No clear green or blue screen found along the edges. Pick the colour from the preview instead.',
    similarity: 'Similarity',
    smoothness: 'Edge smoothness',
    spill: 'Spill reduction',
    background: 'Background',
    transparent: 'Clear',
    color: 'Colour',
    yourFile: 'Your image or video',
    replaceBg: 'Choose background file',
    position: 'Position',
    scale: 'Size',
    x: 'Horizontal',
    y: 'Vertical',
    mirror: 'Mirror',
    reset: 'Reset',
    dragHint: 'Drag the preview to move the subject',
    composite: 'Result',
    matte: 'Matte',
    export: 'Export',
    snapshot: 'Save PNG',
    record: 'Record',
    stop: 'Stop & save',
    exportClip: 'Export video',
    exporting: 'Rendering video',
    exportFailed: 'The video could not be exported. Try another file.',
    cancel: 'Cancel',
    ready: 'Your video is ready',
    downloadVideo: 'Download video',
    discard: 'Discard',
    recording: 'Recording',
    noRecorder: 'This browser cannot record video. Try a recent Chrome, Edge, Firefox or Safari.',
    cameraError: 'Could not open the camera. Check that this site may use it.',
    fileError: 'This file could not be read by your browser.',
    noWebgl: 'This browser does not support WebGL, which the studio needs.',
    tipTitle: 'Tips for a clean key',
    tip: 'Light the screen evenly, keep the subject a metre or two in front of it and avoid clothes in the key colour. Raise similarity until the screen disappears, then smoothness for soft hair edges.',
  },
  nl: {
    eyebrow: 'Chroma key · op je apparaat',
    intro: 'Haal een groen of blauw scherm weg uit je webcam, een foto of een video, zet er iets anders achter en exporteer als PNG of video. Er wordt niets geüpload.',
    source: 'Voorgrond',
    camera: 'Webcam',
    upload: 'Uploaden',
    stopCamera: 'Camera stoppen',
    dropTitle: 'Begin met je webcam of een bestand',
    dropHint: 'Sleep een foto of video hierheen, opgenomen voor een groen of blauw scherm',
    formats: 'JPG, PNG, WebP, MP4, WebM of MOV',
    key: 'Sleutelkleur',
    green: 'Groen',
    blue: 'Blauw',
    pick: 'Kies uit voorbeeld',
    picking: 'Klik op de schermkleur in het voorbeeld',
    auto: 'Automatisch',
    autoFailed: 'Geen duidelijk groen of blauw scherm langs de randen gevonden. Kies de kleur dan uit het voorbeeld.',
    similarity: 'Gelijkenis',
    smoothness: 'Zachte randen',
    spill: 'Kleurlek verminderen',
    background: 'Achtergrond',
    transparent: 'Helder',
    color: 'Kleur',
    yourFile: 'Je afbeelding of video',
    replaceBg: 'Achtergrondbestand kiezen',
    position: 'Positie',
    scale: 'Grootte',
    x: 'Horizontaal',
    y: 'Verticaal',
    mirror: 'Spiegelen',
    reset: 'Herstellen',
    dragHint: 'Sleep in het voorbeeld om het onderwerp te verplaatsen',
    composite: 'Resultaat',
    matte: 'Masker',
    export: 'Exporteren',
    snapshot: 'PNG opslaan',
    record: 'Opnemen',
    stop: 'Stoppen & opslaan',
    exportClip: 'Video exporteren',
    exporting: 'Video renderen',
    exportFailed: 'De video kon niet worden geëxporteerd. Probeer een ander bestand.',
    cancel: 'Annuleren',
    ready: 'Je video is klaar',
    downloadVideo: 'Video downloaden',
    discard: 'Verwijderen',
    recording: 'Opname',
    noRecorder: 'Deze browser kan geen video opnemen. Probeer een recente Chrome, Edge, Firefox of Safari.',
    cameraError: 'De camera kon niet worden geopend. Controleer of deze site hem mag gebruiken.',
    fileError: 'Je browser kon dit bestand niet lezen.',
    noWebgl: 'Deze browser ondersteunt geen WebGL, en dat heeft de studio nodig.',
    tipTitle: 'Tips voor een strak resultaat',
    tip: 'Belicht het scherm gelijkmatig, houd het onderwerp een à twee meter ervoor en vermijd kleding in de sleutelkleur. Verhoog de gelijkenis tot het scherm verdwijnt, en daarna de zachtheid voor haar.',
  },
}

type SourceKind = 'camera' | 'image' | 'video'

interface Media {
  kind: SourceKind
  el: HTMLImageElement | HTMLVideoElement
  width: number
  height: number
  name: string
  url?: string
  file?: File
}

type BgMode = 'transparent' | 'color' | 'gradient' | 'file'

const GRADIENTS: [string, string, string][] = [
  ['studio', '#2b3445', '#0b0e14'],
  ['sunset', '#ff9a5a', '#6a2c91'],
  ['ocean', '#4ee6e0', '#1b3a8a'],
  ['mint', '#d9ffe8', '#5fc49a'],
  ['night', '#1e1b4b', '#020617'],
]

const KEY_PRESETS: { id: 'green' | 'blue'; color: RGB }[] = [
  { id: 'green', color: [0, 177, 64] },
  { id: 'blue', color: [0, 71, 187] },
]

const DEFAULTS = { similarity: 0.4, smoothness: 0.12, spill: 0.25 }
const MAX_OUTPUT = 1920

export function GreenscreenStudio() {
  const t = useT(STR)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<ChromaRenderer | null>(null)
  const fgInputRef = useRef<HTMLInputElement>(null)
  const bgInputRef = useRef<HTMLInputElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const audioRef = useRef<{ ctx: AudioContext; dest: MediaStreamAudioDestinationNode; el: HTMLMediaElement } | null>(null)
  const exportRef = useRef<ClipExport | null>(null)
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const [fg, setFg] = useState<Media | null>(null)
  const [bgFile, setBgFile] = useState<Media | null>(null)
  const [bgMode, setBgMode] = useState<BgMode>('gradient')
  const [bgColor, setBgColor] = useState('#1b3a8a')
  const [gradient, setGradient] = useState(2)

  const [key, setKey] = useState<RGB>(KEY_PRESETS[0].color)
  const [similarity, setSimilarity] = useState(DEFAULTS.similarity)
  const [smoothness, setSmoothness] = useState(DEFAULTS.smoothness)
  const [spill, setSpill] = useState(DEFAULTS.spill)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState<[number, number]>([0, 0])
  const [mirror, setMirror] = useState(false)
  const [matte, setMatte] = useState(false)
  const [picking, setPicking] = useState(false)

  const [loading, setLoading] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [recording, setRecording] = useState<null | 'manual' | 'clip'>(null)
  const [elapsed, setElapsed] = useState(0)
  const [progress, setProgress] = useState(0)
  const [outSize, setOutSize] = useState<[number, number]>([0, 0])
  const [error, setError] = useState('')
  // Finished video, saved by an explicit click: browsers block downloads that start long after the user's click
  const [result, setResult] = useState<{ url: string; name: string; size: number } | null>(null)
  const resultUrlRef = useRef<string | null>(null)
  const showResult = useCallback((blob: Blob, name: string) => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    const url = URL.createObjectURL(blob)
    resultUrlRef.current = url
    setResult({ url, name, size: blob.size })
  }, [])
  const discardResult = () => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    resultUrlRef.current = null
    setResult(null)
  }
  const [dragging, setDragging] = useState(false)

  // Latest render inputs, read from the animation loop without restarting it
  const stateRef = useRef({ fg: null as Media | null, bgLayer: null as Layer | null, params: null as Parameters<ChromaRenderer['render']>[2] | null })

  // Background canvas for colour / gradient modes
  const bgCanvas = useMemo(
    () => (bgMode === 'color' || bgMode === 'gradient' ? paintBackground(bgMode === 'color' ? bgColor : GRADIENTS[gradient]) : null),
    [bgMode, bgColor, gradient],
  )

  let bgLayer: Layer | null = null
  if (bgMode === 'file' && bgFile) {
    bgLayer = { source: bgFile.el, width: bgFile.width, height: bgFile.height, dynamic: bgFile.kind !== 'image' }
  } else if (bgCanvas) {
    bgLayer = { source: bgCanvas, width: bgCanvas.width, height: bgCanvas.height, dynamic: false }
  }
  const params = { key, similarity, smoothness, spill, scale, offset, mirror, transparent: bgMode === 'transparent', matte }
  useLayoutEffect(() => {
    stateRef.current = { fg, bgLayer, params }
  })

  // Size the output canvas to the foreground
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !fg) return
    const ratio = Math.min(1, MAX_OUTPUT / Math.max(fg.width, fg.height))
    canvas.width = Math.round((fg.width * ratio) / 2) * 2
    canvas.height = Math.round((fg.height * ratio) / 2) * 2
    setOutSize([canvas.width, canvas.height])
    if (!rendererRef.current) {
      try {
        rendererRef.current = new ChromaRenderer(canvas)
      } catch {
        setError(t.noWebgl)
      }
    }
  }, [fg, t.noWebgl])

  // Render loop
  useEffect(() => {
    let frame = 0
    const loop = () => {
      const { fg: media, bgLayer: bg, params: p } = stateRef.current
      const renderer = rendererRef.current
      if (media && renderer && p) {
        renderer.render({ source: media.el, width: media.width, height: media.height, dynamic: media.kind !== 'image' }, bg, p)
      }
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [])

  // Clean up on unmount
  useEffect(() => () => {
    recorderRef.current?.stop()
    exportRef.current?.cancel()
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    streamRef.current?.getTracks().forEach((track) => track.stop())
    rendererRef.current?.dispose()
    audioRef.current?.ctx.close()
  }, [])

  // Recording timer
  useEffect(() => {
    if (recording !== 'manual') return
    const start = Date.now()
    const id = setInterval(() => setElapsed((Date.now() - start) / 1000), 250)
    return () => { clearInterval(id); setElapsed(0) }
  }, [recording])

  const releaseMedia = useCallback((media: Media | null) => {
    if (!media) return
    if (media.el instanceof HTMLVideoElement) {
      media.el.pause()
      if (media.el.srcObject instanceof MediaStream) media.el.srcObject.getTracks().forEach((track) => track.stop())
    }
    if (media.url) URL.revokeObjectURL(media.url)
  }, [])

  const replaceFg = (next: Media | null) => {
    releaseMedia(stateRef.current.fg)
    stateRef.current.fg = next
    if (!next || next.kind !== 'camera') streamRef.current = null
    setFg(next)
    setPlaying(!!next && next.kind !== 'image')
  }

  const startCamera = async () => {
    setError('')
    setLoading(true)
    try {
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: true })
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } } })
      }
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
      await waitFor(() => video.videoWidth > 0)
      replaceFg({ kind: 'camera', el: video, width: video.videoWidth, height: video.videoHeight, name: 'webcam' })
      streamRef.current = stream
      setMirror(true)
    } catch {
      setError(t.cameraError)
    } finally {
      setLoading(false)
    }
  }

  const loadFile = async (file: File | undefined, target: 'fg' | 'bg') => {
    if (!file) return
    setError('')
    setLoading(true)
    try {
      const media = await openMedia(file)
      if (target === 'fg') {
        replaceFg(media)
        setMirror(false)
        if (media.el instanceof HTMLVideoElement) {
          media.el.loop = true
          media.el.muted = true
          await media.el.play().catch(() => setPlaying(false))
        }
        // Guess the key colour from the frame's edges
        requestAnimationFrame(() => {
          const found = detectKey(media.el, media.width, media.height)
          if (found) setKey(found)
        })
      } else {
        if (bgFile) releaseMedia(bgFile)
        if (media.el instanceof HTMLVideoElement) {
          media.el.loop = true
          media.el.muted = true
          await media.el.play().catch(() => {})
        }
        setBgFile(media)
        setBgMode('file')
      }
    } catch {
      setError(t.fileError)
    } finally {
      setLoading(false)
    }
  }

  const togglePlay = () => {
    if (!fg || !(fg.el instanceof HTMLVideoElement) || fg.kind === 'camera') return
    if (fg.el.paused) { fg.el.play(); setPlaying(true) } else { fg.el.pause(); setPlaying(false) }
  }

  const autoDetect = () => {
    if (!fg) return
    const found = detectKey(fg.el, fg.width, fg.height)
    if (found) { setKey(found); setError('') } else setError(t.autoFailed)
  }

  // Map a point in the preview to foreground pixel coordinates (inverse of the shader transform)
  const toSourcePixel = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const u = (event.clientX - rect.left) / rect.width
    const v = 1 - (event.clientY - rect.top) / rect.height
    let fu = (u - 0.5 - offset[0]) / scale + 0.5
    const fv = (v - 0.5 - offset[1]) / scale + 0.5
    if (mirror) fu = 1 - fu
    return { x: fu * (fg?.width ?? 0), y: (1 - fv) * (fg?.height ?? 0), inside: fu >= 0 && fu <= 1 && fv >= 0 && fv <= 1 }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!fg) return
    if (picking) {
      const p = toSourcePixel(event)
      if (p.inside) setKey(sampleColor(fg.el, Math.round(p.x), Math.round(p.y)))
      setPicking(false)
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { x: event.clientX, y: event.clientY, ox: offset[0], oy: offset[1] }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const rect = event.currentTarget.getBoundingClientRect()
    setOffset([
      clamp(drag.ox + (event.clientX - drag.x) / rect.width, -1, 1),
      clamp(drag.oy - (event.clientY - drag.y) / rect.height, -1, 1),
    ])
  }

  const snapshot = () => {
    canvasRef.current?.toBlob((blob) => blob && downloadBlob(blob, `${stem(fg)}-greenscreen.png`), 'image/png')
  }

  const startRecording = async (mode: 'manual' | 'clip') => {
    const canvas = canvasRef.current
    const mime = pickRecorderMime()
    if (!canvas || !fg || !mime || typeof canvas.captureStream !== 'function') { setError(t.noRecorder); return }
    setError('')
    discardResult()

    const stream = canvas.captureStream(30)
    if (fg.kind === 'camera') {
      streamRef.current?.getAudioTracks().forEach((track) => stream.addTrack(track))
    } else if (fg.el instanceof HTMLVideoElement) {
      // Route the clip's audio into the recording (and the speakers)
      if (!audioRef.current || audioRef.current.el !== fg.el) {
        audioRef.current?.ctx.close()
        const ctx = new AudioContext()
        const node = ctx.createMediaElementSource(fg.el)
        const dest = ctx.createMediaStreamDestination()
        node.connect(dest)
        node.connect(ctx.destination)
        audioRef.current = { ctx, dest, el: fg.el }
      }
      await audioRef.current.ctx.resume()
      audioRef.current.dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track))
    }

    const chunks: Blob[] = []
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    let cancelled = false
    recorder.onstop = () => {
      recorderRef.current = null
      setRecording(null)
      setProgress(0)
      if (fg.el instanceof HTMLVideoElement && fg.kind === 'video') {
        setClipMode(fg.el, false)
        fg.el.play().then(() => setPlaying(true)).catch(() => {})
      }
      if (cancelled || !chunks.length) return
      const type = mime.split(';')[0]
      showResult(new Blob(chunks, { type }), `${stem(fg)}-greenscreen.${type === 'video/mp4' ? 'mp4' : 'webm'}`)
    }
    ;(recorder as MediaRecorder & { cancel?: () => void }).cancel = () => { cancelled = true; recorder.stop() }

    if (mode === 'clip' && fg.el instanceof HTMLVideoElement) {
      const video = fg.el
      await setClipMode(video, true, {
        onProgress: setProgress,
        onEnded: () => recorder.state !== 'inactive' && recorder.stop(),
      })
      recorder.start(1000)
      await video.play()
      setPlaying(true)
    } else {
      recorder.start(1000)
    }
    recorderRef.current = recorder
    setRecording(mode)
  }

  // Render the whole clip off-screen and save it when done; falls back to realtime recording
  const exportVideo = async () => {
    const canvas = canvasRef.current
    if (!canvas || !fg?.file || fg.kind !== 'video') return
    setError('')
    discardResult()
    setProgress(0)
    setRecording('clip')
    const bgVideo = bgMode === 'file' && bgFile?.kind === 'video' && bgFile.file
      ? { file: bgFile.file, width: bgFile.width, height: bgFile.height, duration: (bgFile.el as HTMLVideoElement).duration }
      : null
    const job = exportClip(
      fg.file,
      [canvas.width, canvas.height],
      { ...params, matte: false },
      { still: bgVideo ? null : bgLayer, video: bgVideo },
      setProgress,
    )
    exportRef.current = job
    let fallback = false
    try {
      const { blob, ext } = await job.promise
      showResult(blob, `${stem(fg)}-greenscreen.${ext}`)
    } catch (err) {
      if (err instanceof ClipExportUnsupportedError) fallback = true
      else if (!isCancel(err)) setError(t.exportFailed)
    } finally {
      exportRef.current = null
      setRecording(null)
      setProgress(0)
    }
    if (fallback) await startRecording('clip')
  }

  const cancelExport = () => {
    if (exportRef.current) exportRef.current.cancel()
    else stopRecording(true)
  }

  const stopRecording = (cancel = false) => {
    const recorder = recorderRef.current as (MediaRecorder & { cancel?: () => void }) | null
    if (!recorder || recorder.state === 'inactive') return
    if (cancel) recorder.cancel?.()
    else recorder.stop()
  }

  const resetPosition = () => { setScale(1); setOffset([0, 0]) }
  const animated = !!fg && (fg.kind !== 'image' || (bgMode === 'file' && bgFile?.kind === 'video'))
  const busy = !!recording || loading

  return (
    <div>
      <ToolHeader eyebrow={t.eyebrow} intro={t.intro} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px]">
        <main className="glass min-w-0 overflow-hidden rounded-3xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 p-3">
            <div className="flex gap-2">
              {fg?.kind === 'camera' ? (
                <button type="button" onClick={() => replaceFg(null)} disabled={busy} className={btnGhost}>
                  <X className="size-4" /> {t.stopCamera}
                </button>
              ) : (
                <button type="button" onClick={startCamera} disabled={busy} className={btnGhost}>
                  <Camera className="size-4" /> {t.camera}
                </button>
              )}
              <button type="button" onClick={() => fgInputRef.current?.click()} disabled={busy} className={btnGhost}>
                <UploadCloud className="size-4" /> {t.upload}
              </button>
            </div>
            {fg && (
              <div className="flex rounded-lg border border-white/10 bg-black/20 p-1">
                {([false, true] as const).map((m) => (
                  <button key={String(m)} type="button" onClick={() => setMatte(m)} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${matte === m ? 'bg-white/12 text-white' : 'text-slate-500 hover:text-slate-300'}`}>
                    {m ? <ScanEye className="size-3.5" /> : <Eye className="size-3.5" />} {m ? t.matte : t.composite}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="p-4 sm:p-6">
            {!fg && (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); loadFile(e.dataTransfer.files[0], 'fg') }}
                className={`spotlight flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed p-8 text-center transition ${dragging ? 'border-emerald-400 bg-emerald-400/10' : 'border-white/15 bg-black/10'}`}
              >
                <div className="mb-5 flex size-16 items-center justify-center rounded-2xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300 shadow-[0_0_40px_rgba(16,185,129,.16)]">
                  {loading ? <LoaderCircle className="size-7 animate-spin" /> : <Video className="size-7" />}
                </div>
                <h2 className="text-xl font-bold text-white">{t.dropTitle}</h2>
                <p className="mt-1 max-w-sm text-sm text-slate-500">{t.dropHint}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={startCamera} disabled={loading} className={btnPrimary}><Camera className="size-4" /> {t.camera}</button>
                  <button type="button" onClick={() => fgInputRef.current?.click()} disabled={loading} className={btnGhost}><UploadCloud className="size-4" /> {t.upload}</button>
                </div>
                <p className="mt-4 text-xs text-slate-600">{t.formats}</p>
              </div>
            )}

            <div className={fg ? 'relative overflow-hidden rounded-2xl border border-white/10' : 'hidden'}>
              <div className={`flex items-center justify-center ${bgMode === 'transparent' && !matte ? checker : 'bg-[#0b0e14]'}`}>
                <canvas
                  ref={canvasRef}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={() => { dragRef.current = null }}
                  onPointerCancel={() => { dragRef.current = null }}
                  className={`block max-h-[600px] w-auto max-w-full touch-none ${picking ? 'cursor-crosshair' : 'cursor-move'}`}
                />
              </div>

              {picking && (
                <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
                  <span className="rounded-full border border-white/10 bg-[#080b11]/85 px-3 py-1.5 text-xs font-medium text-white backdrop-blur"><Pipette className="mr-1.5 inline size-3.5" />{t.picking}</span>
                </div>
              )}

              {recording && (
                <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full border border-rose-400/30 bg-[#080b11]/85 px-3 py-1.5 text-xs font-semibold text-rose-200 backdrop-blur">
                  <span className="size-2 animate-pulse rounded-full bg-rose-500" />
                  {recording === 'clip' ? `${t.exporting} · ${Math.round(progress * 100)}%` : `${t.recording} · ${formatTime(elapsed)}`}
                </div>
              )}

              {fg?.kind === 'video' && !recording && (
                <button type="button" onClick={togglePlay} className="absolute bottom-3 left-3 flex size-9 items-center justify-center rounded-full border border-white/10 bg-[#080b11]/80 text-white backdrop-blur hover:bg-[#080b11]" aria-label={playing ? 'Pause' : 'Play'}>
                  {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
                </button>
              )}
            </div>

            {fg && (
              <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                <Move className="size-3.5" /> {t.dragHint}
                <span className="ml-auto font-mono text-slate-600">{outSize[0]} × {outSize[1]}</span>
              </p>
            )}

            {error && <p className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/8 px-3 py-2.5 text-xs leading-5 text-rose-300">{error}</p>}
          </div>
        </main>

        <aside className="space-y-5">
          <Panel icon={<Pipette className="size-4 text-emerald-300" />} title={t.key}>
            <div className="flex items-center gap-2">
              <label className="relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-xl border border-white/15" style={{ background: toHex(key) }} title={toHex(key)}>
                <input type="color" value={toHex(key)} onChange={(e) => setKey(fromHex(e.target.value))} className="absolute inset-0 cursor-pointer opacity-0" />
              </label>
              {KEY_PRESETS.map((p) => (
                <button key={p.id} type="button" onClick={() => setKey(p.color)} className={`${chip} ${toHex(key) === toHex(p.color) ? chipOn : ''}`}>
                  <span className="size-3 rounded-full" style={{ background: toHex(p.color) }} /> {t[p.id]}
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setPicking((p) => !p)} disabled={!fg} className={`${chip} justify-center ${picking ? chipOn : ''}`}><Pipette className="size-3.5" /> {t.pick}</button>
              <button type="button" onClick={autoDetect} disabled={!fg} className={`${chip} justify-center`}><WandSparkles className="size-3.5" /> {t.auto}</button>
            </div>
            <Slider label={t.similarity} value={similarity} onChange={setSimilarity} />
            <Slider label={t.smoothness} value={smoothness} onChange={setSmoothness} />
            <Slider label={t.spill} value={spill} onChange={setSpill} />
          </Panel>

          <Panel icon={<ImagePlus className="size-4 text-emerald-300" />} title={t.background}>
            <div className="grid grid-cols-4 gap-2">
              <Swatch active={bgMode === 'transparent'} onClick={() => setBgMode('transparent')} title={t.transparent} className={checkerSmall} />
              {GRADIENTS.map(([id, a, b], i) => (
                <Swatch key={id} active={bgMode === 'gradient' && gradient === i} onClick={() => { setGradient(i); setBgMode('gradient') }} title={id} style={{ background: `radial-gradient(circle at 50% 30%, ${a}, ${b})` }} />
              ))}
              <label title={t.color} className={`relative cursor-pointer rounded-xl border p-1.5 ${bgMode === 'color' ? 'border-emerald-400/60 bg-emerald-400/10' : 'border-white/8 bg-white/[0.025]'}`}>
                <span className="mx-auto flex size-8 items-center justify-center rounded-lg border border-white/10" style={{ background: bgColor }}>
                  {bgMode === 'color' && <Check className="size-3.5 text-white drop-shadow" />}
                </span>
                <input type="color" value={bgColor} onChange={(e) => { setBgColor(e.target.value); setBgMode('color') }} onClick={() => setBgMode('color')} className="absolute inset-0 cursor-pointer opacity-0" />
              </label>
              <Swatch
                active={bgMode === 'file'}
                onClick={() => (bgFile ? setBgMode('file') : bgInputRef.current?.click())}
                title={t.yourFile}
                style={bgFile?.kind === 'image' ? { backgroundImage: `url(${bgFile.url})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
              >
                {!bgFile && <ImagePlus className="size-4 text-slate-400" />}
                {bgFile?.kind === 'video' && bgMode !== 'file' && <Video className="size-4 text-slate-400" />}
              </Swatch>
            </div>
            <button type="button" onClick={() => bgInputRef.current?.click()} disabled={busy} className={`${chip} mt-3 w-full justify-center`}>
              <UploadCloud className="size-3.5" /> {bgFile ? bgFile.name : t.replaceBg}
            </button>
          </Panel>

          <Panel icon={<Move className="size-4 text-emerald-300" />} title={t.position} action={<button type="button" onClick={resetPosition} className="flex items-center gap-1 text-xs text-slate-500 hover:text-white"><RotateCcw className="size-3" /> {t.reset}</button>}>
            <Slider label={t.scale} value={scale} min={0.2} max={2.5} onChange={setScale} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label={t.x} value={offset[0]} min={-1} max={1} onChange={(v) => setOffset([v, offset[1]])} format={(v) => `${Math.round(v * 100)}`} />
            <Slider label={t.y} value={offset[1]} min={-1} max={1} onChange={(v) => setOffset([offset[0], v])} format={(v) => `${Math.round(v * 100)}`} />
            <button type="button" onClick={() => setMirror((m) => !m)} className={`${chip} mt-4 ${mirror ? chipOn : ''}`}><FlipHorizontal2 className="size-3.5" /> {t.mirror}</button>
          </Panel>

          <Panel icon={<Download className="size-4 text-emerald-300" />} title={t.export}>
            <div className="space-y-2">
              <button type="button" onClick={snapshot} disabled={!fg} className={`${btnPrimary} w-full`}><Download className="size-4" /> {t.snapshot}</button>
              {result && !recording && (
                <div className="space-y-2 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] p-3">
                  <p className="flex items-center gap-2 text-xs font-semibold text-emerald-200"><Check className="size-3.5" /> {t.ready}</p>
                  <p className="truncate text-[11px] text-slate-500">{result.name} · {formatBytes(result.size)}</p>
                  <button type="button" onClick={() => downloadUrl(result.url, result.name)} className={`${btnPrimary} w-full`}><Download className="size-4" /> {t.downloadVideo}</button>
                  <button type="button" onClick={discardResult} className="w-full py-1 text-xs text-slate-500 hover:text-slate-300">{t.discard}</button>
                </div>
              )}
              {recording === 'clip' ? (
                <div className="space-y-3 rounded-xl border border-white/8 bg-black/20 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-slate-300"><LoaderCircle className="size-3.5 animate-spin text-emerald-300" /> {t.exporting}</span>
                    <span className="font-mono text-emerald-300">{Math.round(progress * 100)}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
                  <button type="button" onClick={cancelExport} className={`${btnGhost} w-full justify-center`}><X className="size-4" /> {t.cancel}</button>
                </div>
              ) : recording ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => stopRecording(true)} className={`${btnGhost} justify-center`}><X className="size-4" /> {t.cancel}</button>
                  <button type="button" onClick={() => stopRecording()} className={`${btnDanger} justify-center`}><Square className="size-3.5 fill-current" /> {t.stop}</button>
                </div>
              ) : fg?.kind === 'video' ? (
                <button type="button" onClick={exportVideo} className={`${btnGhost} w-full justify-center`}><Video className="size-4" /> {t.exportClip}</button>
              ) : (
                <button type="button" onClick={() => startRecording('manual')} disabled={!animated} className={`${btnGhost} w-full justify-center`}><Circle className="size-3.5 fill-rose-500 text-rose-500" /> {t.record}</button>
              )}
            </div>
          </Panel>

          <p className="rounded-2xl border border-emerald-300/10 bg-emerald-300/[0.04] px-4 py-3 text-xs leading-5 text-emerald-100/60">
            <span className="font-semibold text-emerald-100/80">{t.tipTitle}.</span> {t.tip}
          </p>
        </aside>
      </div>

      <input ref={fgInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { loadFile(e.target.files?.[0], 'fg'); e.target.value = '' }} />
      <input ref={bgInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { loadFile(e.target.files?.[0], 'bg'); e.target.value = '' }} />
    </div>
  )
}

const btnBase = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-35'
const btnPrimary = `${btnBase} justify-center bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-lg shadow-emerald-950/40 hover:brightness-110`
const btnGhost = `${btnBase} border border-white/10 bg-white/[0.025] text-slate-300 hover:bg-white/5 hover:text-white`
const btnDanger = `${btnBase} border border-rose-400/30 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25`
const chip = 'inline-flex items-center gap-1.5 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2 text-xs font-medium text-slate-300 hover:border-white/15 disabled:cursor-not-allowed disabled:opacity-35'
const chipOn = '!border-emerald-400/50 !bg-emerald-400/10 !text-emerald-200'
const checker = 'bg-[#11151d] bg-[linear-gradient(45deg,#1b202b_25%,transparent_25%),linear-gradient(-45deg,#1b202b_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#1b202b_75%),linear-gradient(-45deg,transparent_75%,#1b202b_75%)] bg-[length:24px_24px] bg-[position:0_0,0_12px,12px_-12px,-12px_0px]'
const checkerSmall = 'bg-[#222] bg-[linear-gradient(45deg,#555_25%,transparent_25%),linear-gradient(-45deg,#555_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#555_75%),linear-gradient(-45deg,transparent_75%,#555_75%)] bg-[length:8px_8px] bg-[position:0_0,0_4px,4px_-4px,-4px_0px]'

function Panel({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="glass rounded-3xl p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">{icon} {title}</div>
        {action}
      </div>
      {children}
    </section>
  )
}

function Slider({ label, value, onChange, min = 0, max = 1, format = (v: number) => `${Math.round(v * 100)}%` }: {
  label: string
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  format?: (v: number) => string
}) {
  return (
    <div className="mt-4">
      <div className="mb-1.5 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
        <span>{label}</span><span className="font-mono normal-case text-emerald-300">{format(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={0.005} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-emerald-500" />
    </div>
  )
}

function Swatch({ active, onClick, title, className = '', style, children }: {
  active: boolean
  onClick: () => void
  title: string
  className?: string
  style?: CSSProperties
  children?: ReactNode
}) {
  return (
    <button type="button" onClick={onClick} title={title} aria-label={title} className={`rounded-xl border p-1.5 ${active ? 'border-emerald-400/60 bg-emerald-400/10' : 'border-white/8 bg-white/[0.025] hover:border-white/15'}`}>
      <span className={`mx-auto flex size-8 items-center justify-center rounded-lg border border-white/10 ${className}`} style={style}>
        {active ? <Check className="size-3.5 text-white drop-shadow" /> : children}
      </span>
    </button>
  )
}

async function openMedia(file: File): Promise<Media> {
  const url = URL.createObjectURL(file)
  try {
    if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
      const video = document.createElement('video')
      video.playsInline = true
      video.preload = 'auto'
      video.src = url
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve()
        video.onerror = () => reject(new Error('decode'))
      })
      return { kind: 'video', el: video, width: video.videoWidth, height: video.videoHeight, name: file.name, url, file }
    }
    const image = new Image()
    image.src = url
    await image.decode()
    return { kind: 'image', el: image, width: image.naturalWidth, height: image.naturalHeight, name: file.name, url, file }
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}

/** Switch a foreground clip between looping silent preview and a one-pass export from the start. */
async function setClipMode(video: HTMLVideoElement, exporting: boolean, handlers?: { onProgress: (p: number) => void; onEnded: () => void }) {
  video.loop = !exporting
  video.muted = !exporting
  video.ontimeupdate = exporting && handlers ? () => handlers.onProgress(video.currentTime / (video.duration || 1)) : null
  video.onended = exporting && handlers ? handlers.onEnded : null
  if (!exporting) return
  video.pause()
  video.currentTime = 0
  await new Promise((resolve) => { video.onseeked = resolve })
  video.onseeked = null
}

function paintBackground(fill: string | [string, string, string]) {
  const c = document.createElement('canvas')
  c.width = 1280
  c.height = 720
  const ctx = c.getContext('2d')!
  if (typeof fill === 'string') {
    ctx.fillStyle = fill
  } else {
    const g = ctx.createRadialGradient(640, 200, 40, 640, 360, 900)
    g.addColorStop(0, fill[1])
    g.addColorStop(1, fill[2])
    ctx.fillStyle = g
  }
  ctx.fillRect(0, 0, c.width, c.height)
  return c
}

function waitFor(check: () => boolean, timeout = 3000) {
  return new Promise<void>((resolve) => {
    const start = Date.now()
    const tick = () => (check() || Date.now() - start > timeout ? resolve() : requestAnimationFrame(tick))
    tick()
  })
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const stem = (media: Media | null) => (media?.name ?? 'greenscreen').replace(/\.[^.]+$/, '')

function formatBytes(bytes: number) {
  return bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

function formatTime(seconds: number) {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

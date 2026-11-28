import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { speakAudio, useConnection, useCourses, useSave } from '../api'
import { ErrorBox, Icon, Notice, PageTitle, SectionTitle, number } from '../components'
import type { AssistantChart, AssistantChatRequest, AssistantChatResponse } from '../types'

type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  chart?: AssistantChart | null
  inputMode: 'text' | 'voice'
  providerUsed?: string
}

type BrowserSpeechRecognition = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error?: string; message?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

const CHART_COLORS = ['#135843', '#255778', '#b98742', '#694c83']
const SILENT_WAV_DATA_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'

const QUICK_PROMPTS = [
  '¿Cómo va el curso en general y qué habilidades están más bajas?',
  'Muéstrame una gráfica de dominio por habilidad',
  'Compara el diagnóstico inicial vs la reevaluación en una gráfica',
  '¿Qué grupos por deficiencia comparten errores en este curso?',
]

function AssistantChartCard({ chart }: { chart: AssistantChart }) {
  const count = chart.labels.length
  if (!count || !chart.series.length) return null

  const rawMax = Math.max(100, ...chart.series.flatMap(s => s.values))
  const maxVal = rawMax <= 100 ? 100 : Math.ceil(rawMax / 10) * 10
  const width = Math.max(400, count * 90)
  const height = 210
  const padLeft = 40
  const padRight = 16
  const padTop = 18
  const padBottom = 50
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const slotW = plotW / count

  return (
    <div className="chart-card stack">
      <div className="row-between">
        <div>
          <h4>{chart.title}</h4>
          {chart.subtitle && <small className="muted">{chart.subtitle}</small>}
        </div>
        <span className="badge badge-neutral">{chart.unit || '%'}</span>
      </div>

      <div className="chart-scroll">
        <svg
          className="assistant-chart-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={chart.title}
        >
          {[0, 0.25, 0.5, 0.75, 1].map(tick => {
            const y = padTop + plotH * (1 - tick)
            return (
              <g key={tick}>
                <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#dce8df" strokeDasharray={tick > 0 ? '3 3' : undefined} />
                <text x={padLeft - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#52695e">
                  {Math.round(maxVal * tick)}
                </text>
              </g>
            )
          })}

          {chart.type === 'line' ? (
            chart.series.map((series, sIdx) => {
              const color = CHART_COLORS[sIdx % CHART_COLORS.length]
              const pts = series.values.map((v, idx) => {
                const x = padLeft + slotW * idx + slotW / 2
                const y = padTop + plotH * (1 - Math.max(0, v) / maxVal)
                return `${x},${y}`
              }).join(' ')
              return (
                <g key={series.name}>
                  <polyline fill="none" stroke={color} strokeWidth="2.5" points={pts} />
                  {series.values.map((v, idx) => {
                    const x = padLeft + slotW * idx + slotW / 2
                    const y = padTop + plotH * (1 - Math.max(0, v) / maxVal)
                    return (
                      <g key={idx}>
                        <circle cx={x} cy={y} r="4" fill={color} />
                        <text x={x} y={Math.max(12, y - 8)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#182c25">
                          {number.format(v)}
                        </text>
                      </g>
                    )
                  })}
                </g>
              )
            })
          ) : (
            chart.labels.map((_, lIdx) => {
              const groupCount = chart.series.length
              const groupWidth = Math.min(slotW * 0.72, 68)
              const barW = Math.max(12, (groupWidth - (groupCount - 1) * 4) / groupCount)
              const startX = padLeft + slotW * lIdx + (slotW - (barW * groupCount + (groupCount - 1) * 4)) / 2
              return chart.series.map((series, sIdx) => {
                const val = Math.max(0, series.values[lIdx] ?? 0)
                const barH = (val / maxVal) * plotH
                const x = startX + sIdx * (barW + 4)
                const y = padTop + plotH - barH
                const color = CHART_COLORS[sIdx % CHART_COLORS.length]
                return (
                  <g key={`${lIdx}-${sIdx}`}>
                    <rect x={x} y={y} width={barW} height={Math.max(2, barH)} rx="4" fill={color} />
                    <text x={x + barW / 2} y={Math.max(12, y - 5)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#182c25">
                      {number.format(val)}
                    </text>
                  </g>
                )
              })
            })
          )}

          {chart.labels.map((label, idx) => {
            const x = padLeft + slotW * idx + slotW / 2
            const short = label.length > 16 ? `${label.slice(0, 15)}…` : label
            return (
              <text key={idx} x={x} y={height - 20} textAnchor="middle" fontSize="10" fill="#2f473d">
                {short}
              </text>
            )
          })}
        </svg>
      </div>

      {chart.series.length > 1 && (
        <div className="actions">
          {chart.series.map((series, idx) => (
            <span className="chart-legend-item" key={series.name}>
              <span className="chart-swatch" style={{ background: CHART_COLORS[idx % CHART_COLORS.length] }} />
              {series.name}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function AssistantChat({ compact = false, onClose }: { compact?: boolean; onClose?: () => void }) {
  const { token } = useConnection()
  const courses = useCourses()
  const courseList = courses.data ?? []
  const activeCourse = courseList[0]
  const currentCourseId = activeCourse?.id ?? ''

  const speechWindow = typeof window !== 'undefined'
    ? (window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition
      AudioContext?: typeof AudioContext
      webkitAudioContext?: typeof AudioContext
    })
    : undefined
  const SpeechRecognitionCtor = speechWindow?.SpeechRecognition ?? speechWindow?.webkitSpeechRecognition
  const speechRecognitionSupported = Boolean(SpeechRecognitionCtor)
  const recorderSupported = typeof window !== 'undefined' && typeof navigator !== 'undefined'
    && Boolean(navigator.mediaDevices?.getUserMedia) && 'MediaRecorder' in window
  const speechSynthesisSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [voiceMode, setVoiceMode] = useState<'browser' | 'recorder'>(() =>
    SpeechRecognitionCtor ? 'browser' : 'recorder'
  )
  const [listening, setListening] = useState(false)
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [speakingId, setSpeakingId] = useState('')
  const [playbackStatus, setPlaybackStatus] = useState('')
  const [voiceNotice, setVoiceNotice] = useState('')

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<BlobPart[]>([])

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef('')
  const audioCtxRef = useRef<AudioContext | null>(null)
  const sourceRef = useRef<AudioBufferSourceNode | null>(null)
  const speakAbortRef = useRef<AbortController | null>(null)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const speechTimerRef = useRef<number | null>(null)
  const threadEndRef = useRef<HTMLDivElement | null>(null)

  const chatMutation = useSave<AssistantChatResponse>([])
  const transcribeMutation = useSave<{ text: string }>([])

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, chatMutation.isPending])

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop()
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      }
      streamRef.current?.getTracks().forEach(track => track.stop())
      speakAbortRef.current?.abort()
      if (speechTimerRef.current !== null) {
        window.clearTimeout(speechTimerRef.current)
        speechTimerRef.current = null
      }
      try {
        sourceRef.current?.stop()
      } catch {
        // Ignora si el nodo ya finalizó
      }
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.removeAttribute('src')
      }
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current)
        audioUrlRef.current = ''
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => { })
      }
      if (speechSynthesisSupported) window.speechSynthesis.cancel()
    }
  }, [speechSynthesisSupported])

  function ensureAudioContext(): AudioContext | null {
    const AudioCtxCtor = speechWindow?.AudioContext ?? speechWindow?.webkitAudioContext
    if (!AudioCtxCtor) return null
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioCtxCtor()
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => { })
    }
    return audioCtxRef.current
  }

  function primeAudio() {
    ensureAudioContext()
    const audio = audioRef.current
    if (!audio) return
    try {
      audio.muted = false
      audio.volume = 1
      audio.src = SILENT_WAV_DATA_URI
      void audio.play().catch(() => { })
    } catch {
      // Ignora si el navegador bloquea la activación previa
    }
  }

  function stopSpeaking() {
    speakAbortRef.current?.abort()
    speakAbortRef.current = null
    if (speechTimerRef.current !== null) {
      window.clearTimeout(speechTimerRef.current)
      speechTimerRef.current = null
    }
    if (sourceRef.current) {
      sourceRef.current.onended = null
      try {
        sourceRef.current.stop()
      } catch {
        // Ignora si ya terminó
      }
      sourceRef.current.disconnect()
      sourceRef.current = null
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => { })
      audioCtxRef.current = null
    }
    if (audioRef.current) {
      audioRef.current.ontimeupdate = null
      audioRef.current.onended = null
      audioRef.current.onerror = null
      audioRef.current.pause()
      audioRef.current.currentTime = 0
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = ''
    }
    if (speechSynthesisSupported) {
      window.speechSynthesis.cancel()
    }
    utteranceRef.current = null
    setSpeakingId('')
    setPlaybackStatus('')
  }

  function speakWithBrowserFallback(text: string, msgId: string, reason: string) {
    if (!speechSynthesisSupported) {
      setSpeakingId('')
      setPlaybackStatus('')
      setVoiceNotice(`No se pudo reproducir el audio automático (${reason || 'navegador sin síntesis local'}).`)
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'es-ES'
    utterance.volume = 1
    const voices = window.speechSynthesis.getVoices()
    const spanish = voices.find(v => v.lang.toLowerCase().startsWith('es'))
    if (spanish) utterance.voice = spanish
    const clearSpeech = () => {
      if (speechTimerRef.current !== null) {
        window.clearTimeout(speechTimerRef.current)
        speechTimerRef.current = null
      }
      utteranceRef.current = null
      setSpeakingId('')
      setPlaybackStatus('')
    }
    utterance.onend = clearSpeech
    utterance.onerror = event => {
      clearSpeech()
      setVoiceNotice(`No se pudo reproducir la voz automática (${event.error || reason || 'bloqueada'}).`)
    }
    utteranceRef.current = utterance
    setSpeakingId(msgId)
    setPlaybackStatus('Hablando (voz local)…')
    if (reason) {
      setVoiceNotice(`Usando voz local (${reason}). Si no se oye, revisa el volumen de Chrome en Windows.`)
    }
    speechTimerRef.current = window.setTimeout(clearSpeech, Math.max(5000, text.length * 110))
    window.setTimeout(() => {
      window.speechSynthesis.resume()
      window.speechSynthesis.speak(utterance)
    }, 60)
  }

  async function playViaAudioContext(blob: Blob, signal: AbortSignal): Promise<{ ok: boolean; errName?: string }> {
    const ctx = ensureAudioContext()
    if (!ctx) return { ok: false, errName: 'AudioContextUnsupported' }
    try {
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('AudioContextSuspended')), 300)),
        ])
      }
      if (signal.aborted) return { ok: true }
      const arrayBuffer = await blob.arrayBuffer()
      if (signal.aborted) return { ok: true }
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0))
      if (signal.aborted) return { ok: true }
      const source = ctx.createBufferSource()
      source.buffer = decoded
      source.connect(ctx.destination)
      source.onended = () => {
        if (sourceRef.current === source) sourceRef.current = null
        setSpeakingId('')
        setPlaybackStatus('')
      }
      sourceRef.current = source
      setPlaybackStatus('Hablando (WebAudio)…')
      source.start(0)
      return { ok: true }
    } catch (err) {
      const errName = err instanceof Error ? err.name || err.message : 'AudioContextError'
      return { ok: false, errName }
    }
  }

  async function speakAnswer(text: string, msgId: string) {
    stopSpeaking()
    setSpeakingId(msgId)
    setPlaybackStatus('Preparando voz…')
    const controller = new AbortController()
    speakAbortRef.current = controller
    let lastError = ''
    try {
      const blob = await speakAudio(text, token, controller.signal)
      if (controller.signal.aborted) return

      const url = URL.createObjectURL(blob)
      audioUrlRef.current = url
      const audio = audioRef.current

      if (audio) {
        try {
          let finished = false
          audio.ontimeupdate = () => {
            if (!audio) return
            const cur = Math.floor(audio.currentTime)
            const total = Number.isFinite(audio.duration) && audio.duration > 0
              ? ` / ${Math.round(audio.duration)}s`
              : ''
            setPlaybackStatus(`Hablando · ${cur}s${total}`)
          }
          audio.onended = () => {
            finished = true
            audio.ontimeupdate = null
            setSpeakingId('')
            setPlaybackStatus('')
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url)
              audioUrlRef.current = ''
            }
          }
          audio.onerror = () => {
            finished = true
            audio.ontimeupdate = null
            setSpeakingId('')
            setPlaybackStatus('')
          }
          audio.muted = false
          audio.volume = 1
          audio.src = url
          await audio.play()

          await new Promise(resolve => window.setTimeout(resolve, 600))
          if (controller.signal.aborted || finished) return
          if (audio.currentTime > 0) return

          // Watchdog: <audio> se quedó estancado en 0s; pasar a WebAudio / speechSynthesis
          audio.ontimeupdate = null
          audio.onended = null
          audio.onerror = null
          audio.pause()
          lastError = 'AudioStalledAtZero'
        } catch (err) {
          audio.ontimeupdate = null
          lastError = err instanceof Error ? err.name || err.message : 'AudioPlayError'
        }
      }

      const ctxResult = await playViaAudioContext(blob, controller.signal)
      if (ctxResult.ok) return
      lastError = ctxResult.errName || lastError || 'PlaybackFailed'
    } catch (err) {
      if (controller.signal.aborted) return
      lastError = err instanceof Error ? err.name || err.message : 'SpeakRequestError'
    }
    speakWithBrowserFallback(text, msgId, lastError)
  }

  function sendMessage(rawText: string, inputMode: 'text' | 'voice') {
    const clean = rawText.trim()
    if (!clean || !currentCourseId || chatMutation.isPending) return

    if (inputMode === 'text') {
      stopSpeaking()
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      inputMode,
    }
    const nextHistory = messages.slice(-8).map(item => ({ role: item.role, text: item.text }))
    setMessages(prev => [...prev, userMsg])
    if (inputMode === 'text') setDraft('')

    const payload: AssistantChatRequest = {
      class_id: currentCourseId,
      student_id: null,
      message: clean,
      history: nextHistory,
      input_mode: inputMode,
    }

    chatMutation.mutate(
      { path: '/assistant/chat', data: payload },
      {
        onSuccess: response => {
          const msgId = `a-${Date.now()}`
          const reply: ChatMessage = {
            id: msgId,
            role: 'assistant',
            text: response.answer,
            chart: response.chart,
            inputMode: response.input_mode,
            providerUsed: response.provider_used,
          }
          setMessages(prev => [...prev, reply])
          // Voz condicional: lee automáticamente SOLO cuando la consulta entró por voz.
          if (response.input_mode === 'voice') {
            void speakAnswer(response.answer, msgId)
          }
        },
      },
    )
  }

  async function startRecorderFallback() {
    if (recording) {
      mediaRecorderRef.current?.stop()
      return
    }
    if (!recorderSupported) {
      setVoiceNotice('Tu navegador no admite captura de audio directa. Escribe tu consulta en el cuadro de texto.')
      return
    }
    stopSpeaking()
    primeAudio()
    setVoiceNotice('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : ''
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = event => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onerror = () => {
        setRecording(false)
        stream.getTracks().forEach(track => track.stop())
        setVoiceNotice('Ocurrió un error al grabar audio desde el micrófono.')
      }
      recorder.onstop = () => {
        setRecording(false)
        stream.getTracks().forEach(track => track.stop())
        streamRef.current = null
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        chunksRef.current = []
        if (!blob.size) {
          setVoiceNotice('No se capturó audio. Intenta grabar nuevamente.')
          return
        }
        const form = new FormData()
        const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
        form.append('file', blob, `consulta.${ext}`)
        setTranscribing(true)
        transcribeMutation.mutate(
          { path: '/assistant/transcribe', data: form },
          {
            onSuccess: res => {
              setTranscribing(false)
              sendMessage(res.text, 'voice')
            },
            onError: err => {
              setTranscribing(false)
              setVoiceNotice(err instanceof Error ? err.message : 'No se pudo transcribir la grabación.')
            },
          },
        )
      }
      mediaRecorderRef.current = recorder
      setRecording(true)
      recorder.start()
    } catch (err) {
      setRecording(false)
      const name = err instanceof DOMException ? err.name : ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceNotice('Permiso de micrófono bloqueado en Chrome. Haz clic en el icono junto a la URL, permite el Micrófono y recarga la página.')
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceNotice('No se encontró ningún micrófono conectado en este dispositivo.')
      } else {
        setVoiceNotice('No se pudo acceder al micrófono desde Chrome. Verifica si otra aplicación lo está usando.')
      }
    }
  }

  function startVoiceInput() {
    setVoiceNotice('')
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setVoiceNotice('Chrome bloquea el micrófono fuera de contextos seguros. Abre la app en http://localhost:5173, http://127.0.0.1:5173 o HTTPS.')
      return
    }
    if (voiceMode === 'recorder' || !SpeechRecognitionCtor) {
      void startRecorderFallback()
      return
    }
    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      return
    }
    stopSpeaking()
    primeAudio()
    const recognition = new SpeechRecognitionCtor()
    recognition.lang = 'es-EC'
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognition.onresult = event => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? ''
      setListening(false)
      if (transcript) {
        sendMessage(transcript, 'voice')
      } else {
        setVoiceNotice('No se detectó voz clara. Intenta hablar más cerca del micrófono.')
      }
    }
    recognition.onerror = event => {
      setListening(false)
      const code = event?.error ?? ''
      if (code === 'aborted') return
      if (code === 'no-speech') {
        setVoiceNotice('No se escuchó voz. Pulsa «Hablar» nuevamente y habla cerca del micrófono.')
        return
      }
      if (code === 'audio-capture') {
        setVoiceNotice('No se detectó micrófono activo en el equipo o está siendo usado por otra aplicación.')
        return
      }
      if (code === 'not-allowed') {
        setVoiceNotice('Permiso de micrófono bloqueado en Chrome. Haz clic en el candado/ajustes junto a la URL, permite el Micrófono y recarga la página.')
        return
      }
      if (code === 'network' || code === 'service-not-allowed') {
        setVoiceMode('recorder')
        setVoiceNotice('El dictado nativo de Chrome dio error de red; se activó la grabación directa de audio. Pulsa «Grabar voz» para hablar y vuelve a pulsar para enviar.')
        return
      }
      setVoiceMode('recorder')
      setVoiceNotice(`Error de voz en Chrome (${code || 'desconocido'}). Se activó la grabación directa de audio como respaldo.`)
    }
    recognition.onend = () => setListening(false)
    recognitionRef.current = recognition
    setListening(true)
    try {
      recognition.start()
    } catch {
      setListening(false)
      setVoiceMode('recorder')
      setVoiceNotice('No se pudo iniciar el dictado nativo de Chrome. Se activó la grabación directa de audio.')
    }
  }

  function onFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    sendMessage(draft, 'text')
  }

  return (
    <>
      <audio ref={audioRef} className="sr-only" playsInline />

      {compact ? (
        <header className="floating-chat-header">
          <div className="floating-chat-brand">
            <span className="brand-mark"><Icon name="tree-structure" /></span>
            <div>
              <strong>Asistente FALLARAÍZ</strong>
              <small>{playbackStatus || 'Habla o escribe para consultar datos'}</small>
            </div>
          </div>
          <div className="actions">
            {speakingId && (
              <button type="button" className="icon-button" title="Detener audio" aria-label="Detener audio" onClick={stopSpeaking}>
                <Icon name="speaker-slash" />
              </button>
            )}
            <Link to="/asistente" className="icon-button" title="Abrir en pantalla completa" aria-label="Expandir chat" onClick={onClose}>
              <Icon name="arrows-out-simple" />
            </Link>
            {onClose && (
              <button type="button" className="icon-button" title="Cerrar" aria-label="Cerrar asistente" onClick={onClose}>
                <Icon name="x" />
              </button>
            )}
          </div>
        </header>
      ) : (
        <PageTitle
          title="Asistente docente"
          detail={playbackStatus || 'Consulta el estado real desde PostgreSQL, solicita gráficas y conversa por texto o voz.'}
          action={
            speakingId ? (
              <button type="button" className="button button-secondary" onClick={stopSpeaking}>
                <Icon name="speaker-slash" />Detener audio
              </button>
            ) : undefined
          }
        />
      )}

      <div className={compact ? 'floating-chat-body' : 'surface padded stack'}>
        {!compact && (
          <SectionTitle
            title="Conversación con datos reales"
            detail={activeCourse?.name}
          />
        )}

        {voiceNotice && <Notice tone="warning">{voiceNotice}</Notice>}
        {!speechRecognitionSupported && !recorderSupported && (
          <Notice>Entrada de voz no disponible en este navegador; la conversación por texto y gráficas sigue activa.</Notice>
        )}

        <div className={compact ? 'floating-quick-prompts' : 'actions'}>
          {(compact ? QUICK_PROMPTS.slice(0, 2) : QUICK_PROMPTS).map(prompt => (
            <button
              key={prompt}
              type="button"
              className="button button-secondary"
              disabled={!currentCourseId || chatMutation.isPending}
              onClick={() => sendMessage(prompt, 'text')}
            >
              <Icon name="chart-bar" />{prompt}
            </button>
          ))}
        </div>

        <div className={`chat-thread ${compact ? 'compact' : ''}`} aria-live="polite">
          {!messages.length && (
            <div className="empty">
              <span className="empty-icon"><Icon name="chat-circle-dots" /></span>
              <h3>Pregunta por tus estudiantes</h3>
              <p>Si hablas por micrófono te responde con voz; si escribes te responde en texto.</p>
            </div>
          )}

          {messages.map(msg => (
            <article key={msg.id} className={`chat-bubble ${msg.role}`}>
              <div className="row-between">
                <small className="muted">
                  {msg.role === 'user'
                    ? (msg.inputMode === 'voice' ? 'Tú (voz)' : 'Tú (texto)')
                    : `Asistente${msg.providerUsed ? ` · ${msg.providerUsed}` : ''}`}
                </small>
                {msg.role === 'assistant' && speakingId === msg.id && (
                  <button
                    type="button"
                    className="button button-plain voice-replay-btn"
                    onClick={stopSpeaking}
                  >
                    <Icon name="speaker-slash" />Detener voz
                  </button>
                )}
              </div>
              <p className="chat-text">{msg.text}</p>
              {msg.chart && <AssistantChartCard chart={msg.chart} />}
            </article>
          ))}

          {chatMutation.isPending && (
            <article className="chat-bubble assistant">
              <small className="muted">Analizando base de datos y generando respuesta…</small>
            </article>
          )}
          <div ref={threadEndRef} />
        </div>

        <ErrorBox error={courses.error ?? chatMutation.error} />
      </div>

      <form className={compact ? 'floating-chat-compose' : 'chat-compose surface padded'} onSubmit={onFormSubmit}>
        <input
          type="text"
          aria-label="Mensaje para el asistente"
          value={draft}
          maxLength={1500}
          placeholder={
            transcribing ? 'Transcribiendo grabación…'
              : recording ? 'Grabando… pulsa Detener'
                : listening ? 'Escuchando…'
                  : 'Escribe o usa el micrófono…'
          }
          disabled={!currentCourseId || chatMutation.isPending || transcribing}
          onChange={event => setDraft(event.target.value)}
        />
        <div className="actions chat-actions">
          <button
            type="button"
            className={`button ${(listening || recording) ? 'button-danger' : 'button-secondary'}`}
            disabled={!currentCourseId || chatMutation.isPending || transcribing}
            onClick={startVoiceInput}
            title="Hablar por voz (el asistente responderá con voz)"
            aria-label="Hablar por voz"
          >
            <Icon name="microphone" />
            {compact
              ? (recording ? 'Enviar' : listening ? 'Parar' : '')
              : (transcribing
                ? 'Transcribiendo…'
                : recording
                  ? 'Detener y enviar'
                  : listening
                    ? 'Detener voz'
                    : voiceMode === 'recorder'
                      ? 'Grabar voz'
                      : 'Hablar')}
          </button>
          <button
            type="submit"
            className="button button-primary"
            disabled={!currentCourseId || !draft.trim() || chatMutation.isPending || transcribing}
            aria-label="Enviar mensaje"
          >
            <Icon name="paper-plane-tilt" />{compact ? '' : 'Enviar'}
          </button>
        </div>
      </form>
    </>
  )
}

export function Assistant() {
  return (
    <div className="stack page-stack">
      <AssistantChat />
    </div>
  )
}

export function FloatingAssistant() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)

  if (pathname === '/asistente') return null

  if (hidden) {
    return (
      <button
        type="button"
        className="fab-assistant-restore"
        aria-label="Mostrar asistente FALLARAÍZ"
        title="Mostrar asistente FALLARAÍZ"
        onClick={() => setHidden(false)}
      >
        <Icon name="tree-structure" />
      </button>
    )
  }

  return (
    <>
      {open && (
        <section className="floating-chat-panel surface" aria-label="Asistente docente FALLARAÍZ">
          <AssistantChat compact onClose={() => setOpen(false)} />
        </section>
      )}
      <div className="fab-assistant-wrap">
        {!open && (
          <button
            type="button"
            className="fab-hide-btn"
            aria-label="Ocultar asistente"
            title="Ocultar asistente"
            onClick={() => setHidden(true)}
          >
            <Icon name="eye-slash" />
            <span>Ocultar</span>
          </button>
        )}
        <button
          type="button"
          className="fab-assistant"
          aria-label={open ? 'Cerrar asistente FALLARAÍZ' : 'Abrir asistente FALLARAÍZ'}
          aria-expanded={open}
          title="Asistente FALLARAÍZ"
          onClick={() => setOpen(prev => !prev)}
        >
          <Icon name={open ? 'x' : 'tree-structure'} />
        </button>
      </div>
    </>
  )
}

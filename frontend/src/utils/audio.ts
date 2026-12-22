/** 语音转写统一输出 16kHz 单声道 16 位 PCM，60 秒约 1.9MB，低于后端 5MB 限制。 */
const TARGET_SAMPLE_RATE = 16000
const MAX_SECONDS = 60

/**
 * 把浏览器录音（Chrome 的 WebM/Opus、Safari 的 MP4/AAC 等）统一转成 16 位 PCM WAV。
 * 后端语音转写接口约定了 wav/mp3，转换后可避免不同操作系统的编码差异。
 * 解码失败时返回 null，由调用方回退到原始录音。
 */
export async function blobToWav(blob: Blob): Promise<Blob | null> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null

  let context: AudioContext | null = null
  try {
    context = new AudioCtx()
    const decoded = await context.decodeAudioData(await blob.arrayBuffer())
    return encodeWav(decoded)
  } catch {
    return null
  } finally {
    if (context) void context.close()
  }
}

function encodeWav(audio: AudioBuffer): Blob {
  const sourceRate = audio.sampleRate || TARGET_SAMPLE_RATE
  const sourceFrames = audio.length
  const channels = Math.max(1, audio.numberOfChannels)
  const channelData: Float32Array[] = []
  for (let channel = 0; channel < channels; channel += 1) {
    channelData.push(audio.getChannelData(channel))
  }

  // 降采样到 16kHz 并截断到 60 秒，确保界面允许的最长录音不会超过后端大小限制
  const frames = Math.min(
    MAX_SECONDS * TARGET_SAMPLE_RATE,
    Math.round((sourceFrames * TARGET_SAMPLE_RATE) / sourceRate),
  )
  const mono = new Float32Array(frames)
  const ratio = sourceRate / TARGET_SAMPLE_RATE
  const sampleAt = (frame: number) => {
    const index = Math.min(sourceFrames - 1, Math.max(0, frame))
    let sum = 0
    for (let channel = 0; channel < channels; channel += 1) {
      sum += channelData[channel][index] ?? 0
    }
    return sum / channels
  }
  for (let frame = 0; frame < frames; frame += 1) {
    const position = frame * ratio
    const left = Math.floor(position)
    const fraction = position - left
    mono[frame] = sampleAt(left) * (1 - fraction) + sampleAt(left + 1) * fraction
  }

  const bytesPerSample = 2
  const dataSize = frames * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // 单声道
  view.setUint32(24, TARGET_SAMPLE_RATE, true)
  view.setUint32(28, TARGET_SAMPLE_RATE * bytesPerSample, true)
  view.setUint16(32, bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let frame = 0; frame < frames; frame += 1) {
    const sample = Math.max(-1, Math.min(1, mono[frame]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index))
  }
}

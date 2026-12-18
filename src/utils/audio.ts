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
  const channels = Math.max(1, Math.min(2, audio.numberOfChannels))
  const sampleRate = audio.sampleRate
  const frames = audio.length
  const bytesPerSample = 2
  const blockAlign = channels * bytesPerSample
  const dataSize = frames * blockAlign
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  const channelData: Float32Array[] = []
  for (let channel = 0; channel < channels; channel += 1) {
    channelData.push(audio.getChannelData(channel))
  }

  let offset = 44
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index))
  }
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { blobToWav } from './audio'

/** 构造一个假的 AudioBuffer，作为 decodeAudioData 的返回值（桩模块）。 */
function fakeAudioBuffer(channels: Float32Array[], sampleRate = 16000): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    sampleRate,
    length: channels[0].length,
    getChannelData: (index: number) => channels[index],
  } as unknown as AudioBuffer
}

function stubAudioContext(decode: () => Promise<AudioBuffer>) {
  const close = vi.fn().mockResolvedValue(undefined)
  class FakeAudioContext {
    decodeAudioData = vi.fn(decode)
    close = close
  }
  vi.stubGlobal('AudioContext', FakeAudioContext)
  return { close }
}

/** jsdom 的 Blob 没有实现 arrayBuffer()，输入用桩对象代替，输出用 FileReader 读取。 */
const inputBlob = () => ({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }) as unknown as Blob

function readBlob(blob: Blob): Promise<DataView> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new DataView(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

function ascii(view: DataView, offset: number, length: number): string {
  return Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join('')
}

describe('blobToWav', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('浏览器不支持 AudioContext 时返回 null', async () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(await blobToWav(inputBlob())).toBeNull()
  })

  it('解码失败时返回 null 并关闭 AudioContext', async () => {
    const { close } = stubAudioContext(() => Promise.reject(new Error('bad data')))
    expect(await blobToWav(inputBlob())).toBeNull()
    expect(close).toHaveBeenCalled()
  })

  it('单声道音频编码为 16 位 PCM WAV，文件头字段正确', async () => {
    const samples = new Float32Array([0, 1, -1, 0.5])
    const { close } = stubAudioContext(() => Promise.resolve(fakeAudioBuffer([samples], 16000)))

    const wav = await blobToWav(inputBlob())
    expect(wav).not.toBeNull()
    expect(wav!.type).toBe('audio/wav')

    const view = await readBlob(wav!)
    const dataSize = samples.length * 2
    expect(view.byteLength).toBe(44 + dataSize)
    expect(ascii(view, 0, 4)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + dataSize)
    expect(ascii(view, 8, 4)).toBe('WAVE')
    expect(ascii(view, 12, 4)).toBe('fmt ')
    expect(view.getUint16(20, true)).toBe(1) // PCM
    expect(view.getUint16(22, true)).toBe(1) // 声道数
    expect(view.getUint32(24, true)).toBe(16000) // 采样率
    expect(view.getUint32(28, true)).toBe(16000 * 2) // 字节率
    expect(view.getUint16(32, true)).toBe(2) // 块对齐
    expect(view.getUint16(34, true)).toBe(16) // 位深
    expect(ascii(view, 36, 4)).toBe('data')
    expect(view.getUint32(40, true)).toBe(dataSize)

    // 采样值：0 → 0，1 → 0x7fff，-1 → -0x8000，0.5 → 0x7fff*0.5 取整
    expect(view.getInt16(44, true)).toBe(0)
    expect(view.getInt16(46, true)).toBe(0x7fff)
    expect(view.getInt16(48, true)).toBe(-0x8000)
    expect(view.getInt16(50, true)).toBe(Math.trunc(0x7fff * 0.5))
    expect(close).toHaveBeenCalled()
  })

  it('超出 [-1, 1] 的采样被截断（边界值）', async () => {
    stubAudioContext(() => Promise.resolve(fakeAudioBuffer([new Float32Array([2, -3])])))
    const view = await readBlob((await blobToWav(inputBlob()))!)
    expect(view.getInt16(44, true)).toBe(0x7fff)
    expect(view.getInt16(46, true)).toBe(-0x8000)
  })

  it('多声道混合为单声道并降采样到 16kHz', async () => {
    const frames = 4800
    const left = new Float32Array(frames).fill(0.5)
    const right = new Float32Array(frames).fill(-0.25)
    stubAudioContext(() => Promise.resolve(fakeAudioBuffer([left, right], 48000)))

    const view = await readBlob((await blobToWav(inputBlob()))!)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16000)
    expect(view.getUint32(28, true)).toBe(16000 * 2)
    expect(view.byteLength).toBe(44 + 1600 * 2)
    // 两声道平均值为 0.125
    expect(view.getInt16(44, true)).toBe(Math.trunc(0x7fff * 0.125))
  })

  it('60 秒 48kHz 立体声录音转换后远小于后端 5MB 上限', async () => {
    const sampleRate = 48000
    const length = sampleRate * 61
    stubAudioContext(() =>
      Promise.resolve(
        fakeAudioBuffer([new Float32Array(length), new Float32Array(length)], sampleRate),
      ),
    )

    const wav = (await blobToWav(inputBlob()))!
    expect(wav.size).toBe(44 + 16000 * 60 * 2)
    expect(wav.size).toBeLessThan(5 * 1024 * 1024)
  })
})

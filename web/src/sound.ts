// Cloth and metal, made on the spot: no sound files to load.
export type Sound = 'gantung' | 'rel' | 'klik' | 'simpan'
let ac: AudioContext | undefined
let on = true
try { on = localStorage.getItem('suara') !== 'mati' } catch { /* private mode */ }
export const soundOn = () => on
export function setSound(v: boolean) {
  on = v
  try { localStorage.setItem('suara', v ? 'nyala' : 'mati') } catch { /* private mode */ }
}

function cloth(a: AudioContext, t: number, length: number, pitch: number, volume: number) {
  const buffer = a.createBuffer(1, a.sampleRate * length, a.sampleRate), d = buffer.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / d.length) ** 2
  const source = a.createBufferSource(), band = a.createBiquadFilter(), gain = a.createGain()
  source.buffer = buffer
  band.type = 'bandpass'
  band.frequency.value = pitch
  band.Q.value = 0.7
  gain.gain.value = volume
  source.connect(band).connect(gain).connect(a.destination)
  source.start(t)
}
function metal(a: AudioContext, t: number, pitch: number, volume: number) {
  for (const k of [1, 2.76, 5.4]) {
    const o = a.createOscillator(), gain = a.createGain()
    o.frequency.value = pitch * k
    gain.gain.setValueAtTime(volume / k, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 / k)
    o.connect(gain).connect(a.destination)
    o.start(t)
    o.stop(t + 0.1)
  }
}

export function play(s: Sound, delay = 0) {
  if (!on || !navigator.userActivation?.hasBeenActive) return
  const a = ac ??= new AudioContext()
  const t = a.currentTime + delay
  if (s === 'gantung') { cloth(a, t, 0.2, 1500, 0.1); metal(a, t + 0.2, 1650 + Math.random() * 250, 0.045) }
  else if (s === 'rel') for (let i = 0; i < 5; i++) metal(a, t + i * 0.055, 1300 + Math.random() * 700, 0.02)
  else if (s === 'klik') metal(a, t, 1500 + Math.random() * 500, 0.018)
  else { cloth(a, t, 0.3, 900, 0.12); metal(a, t + 0.1, 1100, 0.03) }
}

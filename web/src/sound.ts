// Paper, made on the spot: no sound files to load.
export type Sound = 'tempel' | 'balik'
let ac: AudioContext | undefined
let on = true
try { on = localStorage.getItem('suara') !== 'mati' } catch { /* private mode */ }
export const soundOn = () => on
export function setSound(v: boolean) {
  on = v
  try { localStorage.setItem('suara', v ? 'nyala' : 'mati') } catch { /* private mode */ }
}

function paper(a: AudioContext, t: number, length: number, pitch: number, volume: number) {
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

export function play(s: Sound) {
  if (!on || !navigator.userActivation?.hasBeenActive) return
  const a = ac ??= new AudioContext(), t = a.currentTime
  if (s === 'tempel') { paper(a, t, 0.09, 3200, 0.09); paper(a, t + 0.08, 0.05, 700, 0.14) }
  else { paper(a, t, 0.28, 2400, 0.1); paper(a, t + 0.2, 0.12, 1100, 0.08) }
}

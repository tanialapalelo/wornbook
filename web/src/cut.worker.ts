// Finds the garment on a photo, here in the browser: the photo itself never
// leaves the device. A worker keeps the page moving meanwhile.
import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import model from './model/u2netp.onnx?url'
import { firm, keepMain, SIDE, toInput } from './mask'

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm }
let session: Promise<ort.InferenceSession> | undefined

self.onmessage = async (e: MessageEvent<{ id: number; pixels: Uint8ClampedArray }>) => {
  const { id, pixels } = e.data
  try {
    session ??= ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
    const s = await session
    const out = await s.run({ [s.inputNames[0]!]: new ort.Tensor('float32', toInput(pixels), [1, 3, SIDE, SIDE]) })
    const mask = keepMain(firm(out[s.outputNames[0]!]!.data as Float32Array), SIDE, SIDE)
    self.postMessage({ id, mask })
  } catch (err) {
    session = undefined
    self.postMessage({ id, error: String(err) })
  }
}

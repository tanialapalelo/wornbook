// The wall in 3D: two rails and the floor. What hangs in the middle of a rail
// is worn, the rest waits to its left and right. Pulling a rail along changes
// the piece in the middle.
import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { imageURL, type Item, type Kind } from './api'
import type { Outfit } from './rules'
import { play } from './sound'

type Row = 'atas' | 'bawah' | 'lantai'
const ROWS: Row[] = ['atas', 'bawah', 'lantai']
/** Coats hang behind the outfit and are changed from the list only. */
export const rowOf = (k: Kind): Row | undefined =>
  k === 'bawahan' ? 'bawah' : k === 'sepatu' ? 'lantai' : k === 'luaran' ? undefined : 'atas'

/** Real-life size of each kind in metres: height, and the widest it may get. */
const SIZE: Record<Kind, [h: number, w: number]> = {
  atasan: [0.74, 0.72], luaran: [0.82, 0.72], bawahan: [0.9, 0.62], terusan: [1.22, 0.74], sepatu: [0.24, 0.32],
}
const TOP = 1.72, LOW = 1.0
/** For each row: height, first and next distance from the middle, size and turn of what waits. */
const LINE = {
  atas: { y: TOP, first: 0.56, next: 0.17, scale: 0.7, turn: -0.95 },
  bawah: { y: LOW, first: 0.5, next: 0.17, scale: 0.7, turn: -0.95 },
  lantai: { y: 0, first: 0.44, next: 0.34, scale: 0.85, turn: -0.2 },
}
const WALL = -0.2
const WALL_COLOR = '#c4a5a5', TRIM_COLOR = '#c2a3a3'
/** How much of the wall is in view, in metres from top to bottom. */
const VIEW = 2.12
/** How many pictures stay loaded. */
const LOADED = 40

interface Garment {
  item: Item
  root: T.Group
  swing: T.Group
  hook: T.Object3D
  mesh: T.Mesh<T.PlaneGeometry, T.MeshStandardMaterial>
  h: number
  angle: number
  speed: number
  slot: number
  picture?: ImageBitmap | 'loading'
  seen: number
}
interface Rail {
  at: number // which place of the list is in the middle; moves smoothly
  to: number
  away: number // 0 with neighbours in view, 1 when the rail is locked
  open: number // 1 when nothing is worn from this rail and its middle is free
  fast: boolean
  list: Garment[]
}

export interface SceneEvents {
  wear(item: Item): void
  /** The coat was pulled aside. */
  coat(direction: 1 | -1): void
}

export class Scene {
  private renderer: T.WebGLRenderer
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(22, 1, 0.1, 30)
  private steel = new T.MeshStandardMaterial({ color: '#c4c7c9', metalness: 1, roughness: 0.24 })
  private satin = new T.MeshPhysicalMaterial({ color: '#f0d9d2', roughness: 0.5, sheen: 1, sheenRoughness: 0.35, sheenColor: '#ffffff' })
  private brass = new T.MeshStandardMaterial({ color: '#d0a868', metalness: 1, roughness: 0.3, envMapIntensity: 1.6 })
  private low = new T.Group() // the lower rail, out of the way when no clothes hang
  private ties = {} as Record<Row, T.Group>
  private garments = new Map<number, Garment>()
  private rails = Object.fromEntries(ROWS.map(r => [r, { at: 0, to: 0, away: 0, open: 0, fast: false, list: [] }])) as unknown as Record<Row, Rail>
  private locked: ReadonlySet<Kind> = new Set()
  private spinning = false
  private outfit: Outfit = {}
  private half = 1 // half the width in view, in metres
  private above = 0 // pixels under the top bar
  private tall = 1 // pixels below it, which show VIEW metres
  private pull = 0
  private pulling = false
  private awake = 0
  private last = performance.now()
  private frameId = 0
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  private watch: ResizeObserver
  private stop = new AbortController()

  constructor(private canvas: HTMLCanvasElement, private events: SceneEvents) {
    const r = this.renderer = new T.WebGLRenderer({ canvas, antialias: true })
    r.shadowMap.enabled = true
    r.shadowMap.type = T.PCFShadowMap
    r.toneMapping = T.NeutralToneMapping
    this.room()
    this.touch()
    this.watch = new ResizeObserver(() => this.resize())
    this.watch.observe(canvas.parentElement!)
    this.resize()
    const frame = (now: number) => {
      const dt = Math.min(0.04, (now - this.last) / 1000)
      this.last = now
      if (this.awake > 0) {
        this.awake -= dt
        this.step(dt)
        this.renderer.render(this.scene, this.camera)
      }
      this.frameId = requestAnimationFrame(frame)
    }
    this.frameId = requestAnimationFrame(frame)
  }

  /** Shows this outfit, with these clothes to choose from on the rails. */
  show(all: Item[], outfit: Outfit, choice: Item[], locked: ReadonlySet<Kind>) {
    const ids = new Set(all.map(i => i.id))
    for (const [id, g] of this.garments) if (!ids.has(id)) this.drop(g)
    for (const item of all) {
      const g = this.garments.get(item.id)
      if (g && g.item.type === item.type) g.item = item
      else {
        if (g) this.drop(g)
        this.garments.set(item.id, this.hang(item))
      }
    }
    this.outfit = { ...outfit }
    this.low.visible = choice.length > 0
    this.locked = locked
    for (const row of ROWS) {
      const r = this.rails[row]
      const list = choice.filter(i => rowOf(i.type) === row).sort((a, b) => Number(a.type === 'terusan') - Number(b.type === 'terusan'))
      const same = list.length === r.list.length && list.every((i, k) => r.list[k]!.item.id === i.id)
      r.list = list.map(i => this.garments.get(i.id)!)
      const n = r.list.length
      if (!n) continue
      if (!same) r.at = r.to = Math.max(0, r.list.findIndex(g => this.worn(g)))
      this.home(r, this.spinning && !this.fixed(row) ? r.at + Math.max(n, 5) : r.to)
      r.fast = !this.spinning
    }
    this.spinning = false
    this.wake()
  }

  /** Brings what is worn to the middle, by the turn nearest to this place. */
  private home(r: Rail, from: number) {
    const n = r.list.length, k = r.list.findIndex(g => this.worn(g))
    // Nothing worn from this rail: the middle stays open between two places.
    const place = k >= 0 ? k : Math.floor(from) + 0.5
    r.to = place + n * Math.round((from - place) / n)
  }

  /** What hangs next to the middle of the rail for this kind. */
  beside(kind: Kind, direction: 1 | -1): Item | undefined {
    const row = rowOf(kind), r = row && this.rails[row]
    if (!r?.list.length) return
    const n = r.list.length, k = direction > 0 ? Math.floor(r.to) + 1 : Math.ceil(r.to) - 1
    return r.list[((k % n) + n) % n]!.item
  }

  /** The next show() lets every rail that is not locked run round first. */
  spin() { this.spinning = true }

  /**
   * Draws for a few seconds of movement; after that the room rests and costs
   * no battery. Counted in movement, not clock time, so a slow device finishes.
   */
  wake() { this.awake = 4 }

  destroy() {
    cancelAnimationFrame(this.frameId)
    this.watch.disconnect()
    this.stop.abort()
    for (const g of [...this.garments.values()]) this.drop(g)
    this.scene.environment?.dispose()
    this.renderer.dispose()
  }

  /** For tests: moves time forward without waiting for frames. */
  run(seconds: number) {
    for (let i = 0; i < seconds * 60; i++) this.step(1 / 60)
    this.renderer.render(this.scene, this.camera)
  }
  /** For tests: where an item is on the page, and whether it is drawn. */
  where(id: number) {
    const g = this.garments.get(id)!
    const v = g.mesh.getWorldPosition(new T.Vector3()).project(this.camera), r = this.canvas.getBoundingClientRect()
    return { x: Math.round(r.left + (v.x + 1) / 2 * r.width), y: Math.round(r.top + (1 - v.y) / 2 * r.height), shown: g.root.visible }
  }

  // ---------- building ----------

  /** A panelled plaster wall in one colour, oak boards, two brass rails, and late sun through a window. */
  private room() {
    const { scene } = this
    scene.background = new T.Color(WALL_COLOR)
    const pmrem = new T.PMREMGenerator(this.renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.4
    pmrem.dispose()

    const box = (w: number, h: number, d: number, x: number, y: number, z: number, material: T.Material) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), material)
      m.position.set(x, y, z)
      m.castShadow = m.receiveShadow = true
      scene.add(m)
      return m
    }
    const wall = new T.MeshStandardMaterial({ color: WALL_COLOR, roughness: 0.96, map: plaster() })
    const trim = new T.MeshStandardMaterial({ color: TRIM_COLOR, roughness: 0.75 })
    box(12, 6, 0.1, 0, 3, WALL - 0.05, wall).castShadow = false
    box(12, 0.15, 0.018, 0, 0.075, WALL + 0.009, trim)
    box(12, 0.016, 0.028, 0, 0.156, WALL + 0.014, trim)
    // Picture-frame mouldings: a wide one behind the outfit, narrower ones beside it.
    for (const [x, w] of [[0, 1.5], [-1.36, 0.98], [1.36, 0.98], [-2.46, 0.98], [2.46, 0.98]] as const) {
      const low = 0.29, high = 2.4
      for (const [inset, thick, deep] of [[0, 0.02, 0.016], [0.028, 0.008, 0.009]] as const) {
        const half = w / 2 - inset
        for (const s of [-1, 1]) box(thick, high - low, deep, x + s * half, (low + high) / 2, WALL + deep / 2, trim)
        box(half * 2, thick, deep, x, low + inset, WALL + deep / 2, trim)
      }
    }
    const oak = boards()
    box(12, 0.1, 6, 0, -0.05, WALL + 3, new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, map: oak, bumpMap: oak, bumpScale: 0.4 })).castShadow = false

    scene.add(this.low)
    for (const y of [TOP, LOW]) {
      const parent = y === LOW ? this.low : scene
      this.rod([-6, y, 0], [6, y, 0], 0.011, this.brass, parent)
      for (const x of [-1.91, -0.81, 0.81, 1.91]) {
        this.rod([x, y, WALL], [x, y, 0.004], 0.007, this.brass, parent)
        this.rod([x, y, WALL], [x, y, WALL + 0.01], 0.019, this.brass, parent)
      }
    }
    const ribbon = new T.MeshPhysicalMaterial({ color: '#8e1f40', roughness: 0.38, sheen: 0.6, sheenRoughness: 0.3, sheenColor: '#e58aa4', side: T.DoubleSide })
    for (const row of ROWS) {
      // A ribbon ties the hanger to the rail: this piece is locked.
      const tie = this.ties[row] = bow(ribbon)
      tie.visible = false
      scene.add(tie)
    }

    const sun = new T.SpotLight('#ffeedd', 1.7, 0, 0.26, 0.3, 0)
    sun.position.set(-5.2, 4.6, 6.4)
    sun.target.position.set(0.5, 1.15, WALL)
    sun.map = panes()
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.bias = -0.0012
    sun.shadow.normalBias = 0.03
    sun.shadow.radius = 5
    Object.assign(sun.shadow.camera, { near: 3, far: 16 })
    scene.add(sun, sun.target)

    const lamp = new T.DirectionalLight('#fffaf3', 1.8)
    lamp.position.set(-1.5, 3.6, 5.2)
    lamp.target.position.set(0, 0.9, 0)
    lamp.castShadow = true
    lamp.shadow.mapSize.set(2048, 2048)
    lamp.shadow.bias = -0.002
    lamp.shadow.normalBias = 0.03
    lamp.shadow.radius = 9
    lamp.shadow.intensity = 0.55
    Object.assign(lamp.shadow.camera, { left: -3.2, right: 3.2, top: 2, bottom: -2, near: 0.5, far: 12 })
    scene.add(lamp, lamp.target, new T.HemisphereLight('#ffffff', '#dcd6cb', 0.95))
  }

  private rod(from: [number, number, number], to: [number, number, number], r: number, material: T.Material, parent: T.Object3D) {
    const a = new T.Vector3(...from), b = new T.Vector3(...to)
    const m = new T.Mesh(new T.CylinderGeometry(r, r, a.distanceTo(b), 24), material)
    m.position.copy(a).lerp(b, 0.5)
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize())
    m.castShadow = true
    parent.add(m)
  }

  private hanger(kind: Kind, w: number) {
    const g = new T.Group()
    if (kind === 'sepatu') return g
    const tube = (path: [number, number, number][], r: number, material: T.Material) => {
      const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(path.map(p => new T.Vector3(...p))), 40, r, 10), material)
      m.castShadow = true
      g.add(m)
    }
    tube([[-0.022, 0.004, 0], [-0.02, 0.02, 0], [0, 0.03, 0], [0.021, 0.018, 0], [0.02, -0.004, 0], [0.004, -0.022, 0], [0, -0.05, 0]], 0.0026, this.brass)
    if (kind === 'bawahan') {
      tube([[-w * 0.32, -0.056, 0], [0, -0.05, 0], [w * 0.32, -0.056, 0]], 0.005, this.steel)
      for (const s of [-1, 1]) {
        const clip = new T.Mesh(new T.BoxGeometry(0.018, 0.04, 0.02), this.steel)
        clip.position.set(s * w * 0.24, -0.07, 0)
        g.add(clip)
      }
    } else {
      tube([[-w * 0.24, -0.108, -0.006], [-w * 0.17, -0.078, -0.006], [0, -0.05, -0.006], [w * 0.17, -0.078, -0.006], [w * 0.24, -0.108, -0.006]], 0.0135, this.satin)
    }
    return g
  }

  private hang(item: Item): Garment {
    const [tall, wide] = SIZE[item.type], ratio = item.width / item.height
    const h = Math.min(tall, wide / ratio), w = h * ratio
    const cloth = new T.PlaneGeometry(w, h, 32, 32)
    if (item.type !== 'sepatu') {
      const p = cloth.attributes.position!, phase = item.id * 1.7
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / w, y = 0.5 - p.getY(i) / h
        p.setZ(i, 0.008 * Math.sin(x * 15 + phase + y * 2) * y + 0.028 * Math.cos(x * Math.PI) * (0.4 + y * 0.6))
      }
      cloth.computeVertexNormals()
    }
    const mesh = new T.Mesh(cloth, new T.MeshStandardMaterial({ alphaTest: 0.45, alphaToCoverage: true, side: T.DoubleSide, roughness: 0.95, envMapIntensity: 0.7 }))
    mesh.position.y = item.type === 'sepatu' ? h / 2 : -h / 2 - (item.type === 'bawahan' ? 0.062 : 0.045)
    mesh.castShadow = mesh.receiveShadow = true
    const root = new T.Group(), swing = new T.Group(), hook = this.hanger(item.type, w)
    swing.add(hook, mesh)
    root.add(swing)
    root.visible = false
    this.scene.add(root)
    const g: Garment = { item, root, swing, hook, mesh, h, angle: 0, speed: 0, slot: 0, seen: 0 }
    mesh.userData.garment = g
    return g
  }

  private drop(g: Garment) {
    this.unload(g)
    g.root.traverse(o => { if (o instanceof T.Mesh) o.geometry.dispose() })
    g.mesh.material.dispose()
    this.scene.remove(g.root)
    this.garments.delete(g.item.id)
  }

  // Pictures are loaded when first needed and let go when many others came
  // after, so a big wardrobe does not fill a phone's memory.
  private async load(g: Garment) {
    g.picture = 'loading'
    try {
      const res = await fetch(imageURL(g.item.id))
      if (!res.ok) throw new Error(String(res.status))
      const picture = await createImageBitmap(await res.blob())
      if (this.garments.get(g.item.id) !== g) return picture.close()
      const c = document.createElement('canvas')
      c.width = picture.width
      c.height = picture.height
      c.getContext('2d')!.drawImage(picture, 0, 0)
      const map = new T.CanvasTexture(c)
      map.colorSpace = T.SRGBColorSpace
      map.anisotropy = 8
      g.mesh.material.map = map
      g.mesh.material.needsUpdate = true
      g.picture = picture
      const old = [...this.garments.values()].filter(o => typeof o.picture === 'object').sort((a, b) => a.seen - b.seen)
      for (const o of old.slice(0, Math.max(0, old.length - LOADED))) if (!o.root.visible && o !== g) this.unload(o)
    } catch {
      setTimeout(() => { if (g.picture === 'loading') { g.picture = undefined; this.wake() } }, 5000)
    }
    this.wake()
  }
  private unload(g: Garment) {
    if (typeof g.picture === 'object') g.picture.close()
    g.picture = undefined
    g.mesh.material.map?.dispose()
    g.mesh.material.map = null
  }

  // ---------- touch ----------

  private touch() {
    const { canvas } = this, ray = new T.Raycaster(), at = new T.Vector2()
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    probe.canvas.width = probe.canvas.height = 1
    const garmentOf = (hit: T.Intersection) => hit.object.userData.garment as Garment
    const solid = (hit: T.Intersection) => {
      const p = garmentOf(hit).picture
      if (typeof p !== 'object' || !hit.uv) return false
      probe.clearRect(0, 0, 1, 1)
      probe.drawImage(p, Math.floor(hit.uv.x * p.width), Math.floor((1 - hit.uv.y) * p.height), 1, 1, 0, 0, 1, 1)
      return probe.getImageData(0, 0, 1, 1).data[3]! > 90
    }
    const place = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect()
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
    }
    const under = (e: MouseEvent) => {
      const p = place(e)
      ray.setFromCamera(at.set(p.x * 2 - 1, 1 - p.y * 2), this.camera)
      const hits = ray.intersectObjects([...this.garments.values()].filter(g => g.root.visible).map(g => g.mesh))
      // Between trouser legs there is no cloth; what is worn still answers.
      const hit = hits.find(solid) ?? hits.find(h => this.worn(garmentOf(h)))
      return hit && garmentOf(hit)
    }
    const rowAt = (e: MouseEvent): Row => {
      const y = (e.clientY - canvas.getBoundingClientRect().top - this.above) / this.tall
      // The edges between rows, as heights in the room.
      const height = this.camera.position.y + VIEW * (0.5 - y)
      return height > LOW + 0.02 ? 'atas' : height > 0.26 ? 'bawah' : 'lantai'
    }

    let drag: { id: number; x: number; far: number; start: number; garment?: Garment; row?: Row } | undefined
    const opt = { signal: this.stop.signal }
    canvas.addEventListener('pointerdown', e => {
      if (drag || !e.isPrimary || e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      const garment = under(e), coat = garment?.item.type === 'luaran'
      const row = coat ? undefined : garment ? rowOf(garment.item.type) : rowAt(e)
      drag = { id: e.pointerId, x: e.clientX, far: 0, start: row ? this.rails[row].to : 0, garment, row }
      this.wake()
    }, opt)
    canvas.addEventListener('pointermove', e => {
      if (drag?.id !== e.pointerId) return
      const dx = e.clientX - drag.x
      drag.far = Math.max(drag.far, Math.abs(dx))
      if (drag.far > 7) {
        if (drag.row && !this.fixed(drag.row)) this.turn(this.rails[drag.row], drag.start - dx / this.pitch())
        else if (!drag.row && drag.garment) { this.pulling = true; this.pull = dx / 500 }
      }
      this.wake()
    }, opt)
    const release = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return
      const d = drag, dx = e.clientX - d.x
      drag = undefined
      this.pulling = false
      this.wake()
      const cancelled = e.type === 'pointercancel'
      if (!d.row) {
        if (!cancelled && Math.abs(dx) > 45 && !this.locked.has('luaran')) this.events.coat(dx < 0 ? 1 : -1)
        return
      }
      const r = this.rails[d.row]
      if (this.fixed(d.row)) return
      if (d.far <= 7) {
        if (!cancelled && d.garment && !this.worn(d.garment)) this.events.wear(d.garment.item)
        return
      }
      this.settle(r, d.start, !cancelled && Math.abs(dx) > 30)
    }
    canvas.addEventListener('pointerup', release, opt)
    canvas.addEventListener('pointercancel', release, opt)
    let wheel: ReturnType<typeof setTimeout> | undefined, from = 0
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      const row = rowAt(e), r = this.rails[row]
      if (this.fixed(row) || !r.list.length) return
      if (!wheel) from = r.to
      this.turn(r, r.to + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * 0.006)
      clearTimeout(wheel)
      wheel = setTimeout(() => {
        wheel = undefined
        if (!this.stop.signal.aborted) this.settle(r, from, Math.abs(r.to - from) > 0.3)
      }, 160)
      this.wake()
    }, { ...opt, passive: false })
  }
  private turn(r: Rail, to: number) {
    if (Math.round(r.to) !== Math.round(to)) play('klik')
    r.to = to
    r.fast = true
  }
  /** After a pull: wears the piece nearest to the middle, at least the next one; or goes back. */
  private settle(r: Rail, start: number, moved: boolean) {
    const n = r.list.length
    if (!n) return
    this.wake()
    if (!moved) return this.home(r, start) // not to the start itself: the outfit may have changed meanwhile
    const k = r.to = r.to > start ? Math.max(Math.round(r.to), Math.floor(start) + 1) : Math.min(Math.round(r.to), Math.ceil(start) - 1)
    const g = r.list[((k % n) + n) % n]!
    if (!this.worn(g)) this.events.wear(g.item)
    this.wake()
  }
  /** How far to pull for the next piece, in pixels. */
  private pitch() { return this.tall / VIEW * 0.36 }
  private worn(g: Garment) { return this.outfit[g.item.type]?.id === g.item.id }
  private fixed(row: Row) { return [...this.locked].some(k => rowOf(k) === row) }

  // ---------- movement ----------

  private resize() {
    const { width, height } = this.canvas.parentElement!.getBoundingClientRect()
    if (!width || !height) return
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.setSize(width, height, false)
    // The panel and the top bar lie over the room, as wide as its padding says.
    // The outfit hangs in the middle of what they leave free.
    const { paddingTop, paddingRight } = getComputedStyle(this.canvas.parentElement!)
    const above = this.above = parseFloat(paddingTop), right = parseFloat(paddingRight)
    this.tall = height - above
    this.camera.aspect = width / this.tall
    this.half = VIEW / 2 * (width - right) / this.tall
    this.camera.setViewOffset(width, this.tall, right / 2, -above, width, height)
    this.camera.position.set(0, VIEW / 2 - 0.1, VIEW / 2 / Math.tan(T.MathUtils.degToRad(11)))
    this.camera.updateProjectionMatrix()
    this.wake()
  }

  private step(dt: number) {
    const calm = this.calm.matches, { damp, lerp, smoothstep } = T.MathUtils
    const v = new T.Vector3(), before = new T.Vector3(), q = new T.Quaternion(), e = new T.Euler()
    const o = this.outfit, middle = o.luaran ? 0.07 : 0
    if (!this.pulling) this.pull = calm ? 0 : damp(this.pull, 0, 9, dt)
    const places = new Map<Garment, [Row, number]>()
    for (const row of ROWS) {
      const r = this.rails[row], n = r.list.length, away = this.fixed(row) ? 1 : 0
      r.at = calm ? r.to : damp(r.at, r.to, r.fast ? 11 : 4.5, dt)
      r.away = calm ? away : damp(r.away, away, 7, dt)
      const open = r.list.some(g => this.worn(g)) ? 0 : 1
      r.open = calm ? open : damp(r.open, open, 7, dt)
      r.list.forEach((g, k) => {
        let d = (((k - r.at) % n) + n) % n
        if (d >= n / 2) d -= n
        places.set(g, [row, d])
      })
      const tie = this.ties[row]
      tie.visible = away === 1 && open === 0 && row !== 'lantai'
      tie.position.set(middle, LINE[row].y - 0.012, row === 'atas' ? 0.17 : 0.11)
    }

    for (const g of this.garments.values()) {
      const place = places.get(g)
      let scale = 1, turn = 0, jump = false, shown = false, coat = false
      if (place) {
        const [row, d] = place, line = LINE[row], a = Math.abs(d) + this.rails[row].open / 2, side = Math.sign(d), t = smoothstep(a, 0, 1)
        jump = Math.abs(d - g.slot) > 1.5
        g.slot = d
        const first = Math.min(line.first, this.half * 0.94) + (o.luaran && row === 'atas' && side < 0 ? 0.12 : 0)
        const x = side * (t * first + Math.max(0, a - 1) * line.next + t * this.rails[row].away * (this.half + 0.4))
        scale = lerp(1, line.scale, t)
        turn = line.turn * t
        const top = o.atasan && this.garments.get(o.atasan.id)
        const y = row === 'bawah' ? lerp(TOP + 0.115 - (top?.h ?? 0.7), LOW, t) : line.y
        const z = row === 'lantai' ? 0.3 : lerp(row === 'atas' ? 0.13 : 0.07, 0, t)
        v.set(x + middle * (1 - t), y, z)
        shown = Math.abs(x) < this.half + 0.35
      } else if (this.worn(g) && g.item.type === 'luaran') {
        coat = shown = true
        v.set(-0.17 + this.pull, TOP, 0.03)
      }
      if (shown) {
        g.seen = performance.now()
        if (!g.picture) void this.load(g)
      }
      if (!shown || typeof g.picture !== 'object') {
        g.root.visible = false
        continue
      }
      g.hook.visible = g.item.type !== 'bawahan' || Math.abs(g.slot) > 0.4
      q.setFromEuler(e.set(0, turn, 0))
      const p = g.root.position
      if (!g.root.visible || jump || calm) {
        g.root.visible = true
        p.copy(v)
        g.root.quaternion.copy(q)
        g.root.scale.setScalar(scale)
        if (coat && !calm) p.x -= 0.5 // comes in from the side
        before.copy(p)
      } else {
        before.copy(p)
        const f = 1 - Math.exp(-(coat ? 8 : 18) * dt)
        p.lerp(v, f)
        g.root.quaternion.slerp(q, f)
        g.root.scale.setScalar(lerp(g.root.scale.x, scale, f))
      }
      if (calm || g.item.type === 'sepatu') g.angle = 0
      else {
        const moving = (p.x - before.x) / Math.max(dt, 0.001)
        g.speed += (-moving * 2 - g.angle * 55 - g.speed * 4.2) * dt
        g.angle = T.MathUtils.clamp(g.angle + g.speed * dt, -0.22, 0.22)
      }
      g.swing.rotation.z = g.angle
    }
  }
}

function texture(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  if (repeat) {
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.repeat.set(...repeat)
  }
  return map
}
/** The same numbers every time, so the wall looks the same on every visit. */
function dice(seed = 7) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}

/** Limewash: soft clouds from wide brush strokes that cross each other. */
const plaster = () => texture(1024, 1024, x => {
  const r = dice()
  // Stamped, not drawn anew each time: browsers dither gradients, and hundreds of them add up to a grid.
  const brush = (color: string) => {
    const c = document.createElement('canvas'), b = c.getContext('2d')!, g = b.createRadialGradient(128, 128, 0, 128, 128, 128)
    c.width = c.height = 256
    g.addColorStop(0, `rgba(${color},1)`)
    g.addColorStop(1, `rgba(${color},0)`)
    b.fillStyle = g
    b.fillRect(0, 0, 256, 256)
    return c
  }
  const light = brush('255,255,255'), dark = brush('150,148,140')
  x.fillStyle = '#f1f0ec'
  x.fillRect(0, 0, 1024, 1024)
  for (let i = 0; i < 700; i++) {
    const w = 60 + r() * 150, lit = r() < 0.5, px = r() * 1024, py = r() * 1024, turn = (r() < 0.5 ? 0.7 : -0.7) + r() * 0.7 - 0.35
    x.globalAlpha = lit ? 0.09 : 0.05
    for (const [dx, dy] of [[0, 0], [1024, 0], [-1024, 0], [0, 1024], [0, -1024]] as const) {
      x.save()
      x.translate(px + dx, py + dy)
      x.rotate(turn)
      x.drawImage(lit ? light : dark, -w, -w * 0.3, w * 2, w * 0.6)
      x.restore()
    }
  }
}, [5, 2.5])

/** Oak boards that run towards the viewer. */
const boards = () => texture(1024, 1024, x => {
  const r = dice(11), n = 8, w = 1024 / n
  for (let b = 0; b < n; b++) {
    const shade = r()
    x.fillStyle = `rgb(${176 + shade * 24},${138 + shade * 22},${98 + shade * 20})`
    x.fillRect(b * w, 0, w, 1024)
    for (let i = 0; i < 70; i++) {
      x.fillStyle = `rgba(${r() < 0.6 ? '104,70,38' : '226,190,146'},${0.03 + r() * 0.1})`
      x.fillRect(b * w + r() * w, r() * 1024 - 300, 1 + r() * 2, 200 + r() * 800)
    }
    x.fillStyle = 'rgba(58,36,18,.75)'
    x.fillRect(b * w, 0, 3, 1024)
    x.fillRect(b * w, r() * 1000, w, 3)
  }
}, [10, 5])

/** What a tall window lets through. Drawn very small: enlarging it makes the edges soft. */
const panes = () => texture(64, 64, x => {
  x.fillStyle = '#000'
  x.fillRect(0, 0, 64, 64)
  x.fillStyle = '#fff'
  for (let c = 0; c < 2; c++) for (let r = 0; r < 4; r++) x.fillRect(21 + c * 12, 11 + r * 11, 10, 9)
})

/** A satin bow, about 17 cm wide: two loops, two tails and the knot. */
function bow(material: T.Material) {
  const g = new T.Group()
  const part = (draw: (s: T.Shape) => void, z: number) => {
    const shape = new T.Shape()
    draw(shape)
    for (const side of [-1, 1]) {
      const m = new T.Mesh(new T.ExtrudeGeometry(shape, { depth: 0.004, bevelThickness: 0.012, bevelSize: 0.009, bevelOffset: -0.004, bevelSegments: 8, curveSegments: 20 }), material)
      m.scale.x = side
      m.position.z = z
      m.rotation.y = side * -0.25
      m.castShadow = true
      g.add(m)
    }
  }
  part(s => {
    s.moveTo(0.004, 0.006)
    s.bezierCurveTo(0.03, 0.03, 0.06, 0.05, 0.076, 0.036)
    s.bezierCurveTo(0.086, 0.02, 0.084, -0.014, 0.074, -0.022)
    s.bezierCurveTo(0.055, -0.03, 0.03, -0.014, 0.004, -0.006)
  }, 0.004)
  part(s => {
    s.moveTo(0, 0)
    s.bezierCurveTo(0.012, -0.03, 0.016, -0.06, 0.034, -0.096)
    s.lineTo(0.046, -0.082)
    s.lineTo(0.06, -0.088)
    s.bezierCurveTo(0.044, -0.06, 0.03, -0.03, 0.008, 0)
  }, -0.004)
  const knot = new T.Mesh(new T.SphereGeometry(0.013, 20, 16), material)
  knot.scale.set(0.9, 1.1, 0.8)
  knot.position.z = 0.012
  g.add(knot)
  return g
}

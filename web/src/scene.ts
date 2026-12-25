// The fitting room in 3D: the outfit hangs large in the middle, everything
// else waits on two rails and a row of shoes at the side.
import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { imageURL, type Item, type Kind } from './api'
import type { Outfit } from './rules'
import { play } from './sound'

type Row = 'atas' | 'bawah' | 'lantai'
const ROWS: Row[] = ['atas', 'bawah', 'lantai']
const rowOf = (k: Kind): Row => (k === 'bawahan' ? 'bawah' : k === 'sepatu' ? 'lantai' : 'atas')

/** Real-life size of each kind in metres: height, and the widest it may get. */
const SIZE: Record<Kind, [h: number, w: number]> = {
  atasan: [0.74, 0.72], luaran: [0.82, 0.72], bawahan: [0.9, 0.62], terusan: [1.22, 0.74], sepatu: [0.24, 0.3],
}
const RAIL_Y = { atas: 1.66, bawah: 0.84, lantai: 0 }
const SCALE = { atas: 0.64, bawah: 0.64, lantai: 0.72 }
const STEP_X = 0.125, STEP_Z = -0.21, FRONT_Z = 0.35
const TOP = 1.7
/** How many clothes a rail shows at once, and how many pictures stay loaded. */
const SHOWN = 10, LOADED = 40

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
  pull: number
  picture?: ImageBitmap | 'loading'
  seen: number
}
interface Rail { at: number; to: number; list: Garment[]; settle?: ReturnType<typeof setTimeout> }

export interface SceneEvents {
  wear(item: Item): void
  swipe(kind: Kind, direction: 1 | -1): void
  takeOff(kind: Kind): void
}

export class Scene {
  private renderer: T.WebGLRenderer
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(22, 1, 0.1, 30)
  private rack = new T.Group()
  private wires: T.Group[]
  private steel = new T.MeshStandardMaterial({ color: '#c4c7c9', metalness: 1, roughness: 0.24 })
  private wood = new T.MeshStandardMaterial({ color: '#b98a5c', roughness: 0.5 })
  private garments = new Map<number, Garment>()
  private rails: Record<Row, Rail> = { atas: { at: 0, to: 0, list: [] }, bawah: { at: 0, to: 0, list: [] }, lantai: { at: 0, to: 0, list: [] } }
  private outfit: Outfit = {}
  private centre = 0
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
    this.studio()
    this.scene.add(this.rack)
    for (const y of [RAIL_Y.atas, RAIL_Y.bawah]) {
      this.rod([-1.6 * STEP_X, y, FRONT_Z - 1.6 * STEP_Z], [8 * STEP_X, y, FRONT_Z + 8 * STEP_Z], 0.011, this.rack)
    }
    for (const k of [1.2, 6.5]) {
      this.rod([k * STEP_X, RAIL_Y.bawah, FRONT_Z + k * STEP_Z], [k * STEP_X, 4, FRONT_Z + k * STEP_Z], 0.006, this.rack)
    }
    this.wires = [-0.09, 0.02].map(z => {
      const g = new T.Group()
      this.rod([0, TOP + 0.028, z], [0, 4, z], 0.0028, g)
      this.scene.add(g)
      return g
    })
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

  /** Shows this outfit, and these clothes on the rails. */
  show(all: Item[], outfit: Outfit, onRail: Item[]) {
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
    for (const row of ROWS) {
      this.rails[row].list = onRail.filter(i => rowOf(i.type) === row && outfit[i.type]?.id !== i.id).map(i => this.garments.get(i.id)!)
    }
    this.wake()
  }

  spin() {
    for (const row of ROWS) this.rails[row].to += 2 + Math.floor(Math.random() * 2)
    this.wake()
  }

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

  /** A paper backdrop that curves into the floor, and one big soft light. */
  private studio() {
    const { scene } = this
    scene.background = new T.Color('#d5d7d8')
    const pmrem = new T.PMREMGenerator(this.renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.5
    pmrem.dispose()

    const profile: [number, number][] = [[6, 0]]
    for (let i = 0; i <= 24; i++) {
      const a = i / 24 * Math.PI / 2
      profile.push([-1.3 - 0.9 * Math.sin(a), 0.9 - 0.9 * Math.cos(a)])
    }
    profile.push([-2.2, 7])
    const points: number[] = [], faces: number[] = []
    profile.forEach(([z, y], i) => {
      points.push(-9, y, z, 9, y, z)
      const a = i * 2 - 2
      if (i) faces.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    })
    const paper = new T.BufferGeometry()
    paper.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    paper.setIndex(faces)
    paper.computeVertexNormals()
    const wall = new T.Mesh(paper, new T.MeshStandardMaterial({ color: '#a9adb0', roughness: 1, side: T.DoubleSide }))
    wall.receiveShadow = true

    const lamp = new T.DirectionalLight('#fff8ef', 2.3)
    lamp.position.set(-2.6, 3.6, 4.4)
    lamp.target.position.set(0, 0.8, 0)
    lamp.castShadow = true
    lamp.shadow.mapSize.set(2048, 2048)
    lamp.shadow.bias = -0.0005
    lamp.shadow.normalBias = 0.01
    lamp.shadow.radius = 9
    Object.assign(lamp.shadow.camera, { left: -2.6, right: 2.6, top: 2.2, bottom: -2, near: 0.5, far: 12 })
    scene.add(wall, lamp, lamp.target, new T.HemisphereLight('#ffffff', '#c9c6c2', 0.9))
  }

  private rod(from: [number, number, number], to: [number, number, number], r: number, parent: T.Object3D) {
    const a = new T.Vector3(...from), b = new T.Vector3(...to)
    const m = new T.Mesh(new T.CylinderGeometry(r, r, a.distanceTo(b), 16), this.steel)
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
    tube([[-0.022, 0.004, 0], [-0.02, 0.02, 0], [0, 0.03, 0], [0.021, 0.018, 0], [0.02, -0.004, 0], [0.004, -0.022, 0], [0, -0.05, 0]], 0.0026, this.steel)
    if (kind === 'bawahan') {
      tube([[-w * 0.32, -0.056, 0], [0, -0.05, 0], [w * 0.32, -0.056, 0]], 0.005, this.steel)
      for (const s of [-1, 1]) {
        const clip = new T.Mesh(new T.BoxGeometry(0.018, 0.04, 0.02), this.steel)
        clip.position.set(s * w * 0.24, -0.07, 0)
        g.add(clip)
      }
    } else {
      tube([[-w * 0.29, -0.112, -0.006], [-w * 0.17, -0.078, -0.006], [0, -0.05, -0.006], [w * 0.17, -0.078, -0.006], [w * 0.29, -0.112, -0.006]], 0.009, this.wood)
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
    const g: Garment = { item, root, swing, hook, mesh, h, angle: 0, speed: 0, slot: 0, pull: 0, seen: 0 }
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
    const rowAt = (y: number): Row => (y < 0.5 ? 'atas' : y < 0.86 ? 'bawah' : 'lantai')

    let drag: { x: number; y: number; far: number; start: number; garment?: Garment; row?: Row } | undefined
    const opt = { signal: this.stop.signal }
    canvas.addEventListener('pointerdown', e => {
      if (drag) return
      canvas.setPointerCapture(e.pointerId)
      const p = place(e), garment = under(e)
      const row = garment ? (this.worn(garment) ? undefined : rowOf(garment.item.type)) : p.x > 0.6 ? rowAt(p.y) : undefined
      drag = { x: e.clientX, y: e.clientY, far: 0, start: row ? this.rails[row].to : 0, garment, row }
      this.wake()
    }, opt)
    canvas.addEventListener('pointermove', e => {
      if (!drag) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      drag.far = Math.max(drag.far, Math.hypot(dx, dy))
      if (drag.row && drag.far > 7) this.turn(this.rails[drag.row], drag.start + (Math.abs(dx) > Math.abs(dy) ? -dx : dy) / 62)
      else if (drag.garment && !drag.row) drag.garment.pull = dx / 500
      this.wake()
    }, opt)
    const release = (e: PointerEvent) => {
      if (!drag) return
      const d = drag, dx = e.clientX - d.x
      drag = undefined
      if (d.garment) d.garment.pull = 0
      if (d.row) this.rails[d.row].to = Math.round(this.rails[d.row].to)
      this.wake()
      if (e.type === 'pointercancel' || !d.garment) return
      const { item } = d.garment, worn = this.worn(d.garment)
      if (d.far <= 7) {
        if (!worn) this.events.wear(item)
        else if (item.type === 'luaran' || item.type === 'sepatu') this.events.takeOff(item.type)
      } else if (worn && Math.abs(dx) > 45) this.events.swipe(item.type, dx < 0 ? 1 : -1)
    }
    canvas.addEventListener('pointerup', release, opt)
    canvas.addEventListener('pointercancel', release, opt)
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      const rail = this.rails[rowAt(place(e).y)]
      this.turn(rail, rail.to + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * 0.006)
      clearTimeout(rail.settle)
      rail.settle = setTimeout(() => { rail.to = Math.round(rail.to); this.wake() }, 150)
      this.wake()
    }, { ...opt, passive: false })
  }
  private turn(rail: Rail, to: number) {
    if (Math.round(rail.to) !== Math.round(to)) play('klik')
    rail.to = to
  }
  private worn(g: Garment) { return this.outfit[g.item.type]?.id === g.item.id }

  // ---------- movement ----------

  private resize() {
    const { width, height } = this.canvas.parentElement!.getBoundingClientRect()
    if (!width || !height) return
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    const seen = 1.96, half = Math.min(seen / 2 * this.camera.aspect, 1.12)
    this.centre = -0.3 * half
    this.rack.position.x = half * 0.56
    this.camera.position.set(0, 1, seen / 2 / Math.tan(T.MathUtils.degToRad(11)))
    this.camera.lookAt(0, 0.88, 0)
    this.camera.updateProjectionMatrix()
    this.wake()
  }

  private target(g: Garment, v: T.Vector3) {
    const o = this.outfit, x = this.centre + (o.luaran ? 0.1 : 0)
    const { type } = g.item
    if (type === 'bawahan') v.set(x, TOP + 0.115 - (o.atasan ? this.garments.get(o.atasan.id)!.h : 0.74), -0.05)
    else if (type === 'luaran') v.set(this.centre - 0.17, TOP, -0.09)
    else if (type === 'sepatu') v.set(x, 0, 0.3)
    else v.set(x, TOP, 0.02)
    v.x += g.pull
  }

  private step(dt: number) {
    const calm = this.calm.matches, damp = T.MathUtils.damp
    const v = new T.Vector3(), before = new T.Vector3(), q = new T.Quaternion(), e = new T.Euler()
    const coat = !!this.outfit.luaran, [coatWire, topWire] = this.wires as [T.Group, T.Group]
    coatWire.visible = coat
    coatWire.position.x = this.centre - 0.17
    const x = this.centre + (coat ? 0.1 : 0)
    topWire.visible = !!(this.outfit.atasan ?? this.outfit.terusan)
    topWire.position.x = calm ? x : damp(topWire.position.x, x, 7.5, dt)
    const slots = new Map<Garment, number>()
    for (const row of ROWS) {
      const r = this.rails[row]
      r.at = calm ? r.to : damp(r.at, r.to, 9, dt)
      r.list.forEach((g, k) => slots.set(g, k))
    }

    for (const g of this.garments.values()) {
      const on = this.worn(g), place = slots.get(g), row = rowOf(g.item.type)
      let scale = 1, turn = 0, jump = false, shown = on
      if (on) this.target(g, v)
      else if (place !== undefined) {
        const r = this.rails[row], n = r.list.length
        let d = ((place - r.at) % n + n) % n
        if (d > n - 0.5) d -= n
        jump = Math.abs(d - g.slot) > 1.5
        g.slot = d
        shown = d < SHOWN
        v.set(this.rack.position.x + d * STEP_X + (d < 0 ? -d * 1.6 : 0), RAIL_Y[row], FRONT_Z + d * STEP_Z)
        scale = SCALE[row]
        turn = row === 'lantai' ? -0.25 : -0.5
      }
      if (shown) {
        g.seen = performance.now()
        if (!g.picture) void this.load(g)
      }
      if (!shown || typeof g.picture !== 'object') {
        g.root.visible = false
        continue
      }
      g.hook.visible = !(on && g.item.type === 'bawahan')
      q.setFromEuler(e.set(0, turn, 0))
      const p = g.root.position
      if (!g.root.visible || jump || calm) {
        g.root.visible = true
        p.copy(v)
        g.root.quaternion.copy(q)
        g.root.scale.setScalar(scale)
        if (on && !calm) p.add(before.set(0.9, 0, -0.3)) // comes in from the side
        before.copy(p)
      } else {
        before.copy(p)
        const f = 1 - Math.exp(-(on ? 7.5 : 12) * dt)
        p.lerp(v, f)
        g.root.quaternion.slerp(q, f)
        g.root.scale.setScalar(T.MathUtils.lerp(g.root.scale.x, scale, f))
      }
      if (calm || row === 'lantai') g.angle = 0
      else {
        const moving = (p.x - before.x) / Math.max(dt, 0.001)
        g.speed += (-moving * 2.2 - g.angle * 55 - g.speed * 4.2) * dt
        g.angle = T.MathUtils.clamp(g.angle + g.speed * dt, -0.26, 0.26)
      }
      g.swing.rotation.z = g.angle
    }
  }
}

// @ts-check

/**
 * Orca Command Center — Artist-Sculpted 3D Isometric Agent Studio (Three.js r174 + CC0 Kenney GLB Assets)
 *
 * 100% Offline WebGL Miniature Studio:
 * - Real CC0 artist-modeled Kenney 3D Furniture Kit (.glb): desks, ergonomic chairs, monitors,
 *   keyboards, mice, laptops, open bookcases, books, designer lounge sofa & armchair, glass coffee
 *   table, throw pillows, plush bear, espresso bar, coffee machine, mini fridge, bar stools,
 *   standing & table lamps, speakers, coat rack, lush potted plants, and an office cat (.glb).
 * - Real CC0 rigged & animated Kenney Mini-Characters (8 distinct characters with embedded skeletal
 *   animations driven via THREE.AnimationMixer: walk, sit, interact-right, emote-yes, holding-right, idle).
 * - True Orthographic Isometric diorama on a beveled architectural plinth with warm honey-oak parquet,
 *   walnut acoustic slat wall, glowing ORCA STUDIO plaque, recessed panoramic sky/city windows,
 *   Studio PMREM Environment IBL, 2048px soft shadows, and baked radial Contact AO shadows.
 */

import * as THREE from './vendor/three.module.min.js'
import { GLTFLoader } from './vendor/GLTFLoader.js'
import * as SkeletonUtils from './vendor/SkeletonUtils.js'

const assetUrl = (rel) => new URL(rel, import.meta.url).href

// Curated order maximizing visual diversity (hairstyles, outfits, silhouettes)
const CHARACTER_MODELS = [
  './assets3d/characters/character-female-b.glb',
  './assets3d/characters/character-male-b.glb',
  './assets3d/characters/character-female-c.glb',
  './assets3d/characters/character-male-c.glb',
  './assets3d/characters/character-female-a.glb',
  './assets3d/characters/character-male-d.glb',
  './assets3d/characters/character-female-d.glb',
  './assets3d/characters/character-male-a.glb'
]

const DESK_SLOTS = [
  { x: -5.4, z: -2.55, chairX: -5.4, chairZ: -1.68, facing: Math.PI },
  { x: -2.35, z: -2.55, chairX: -2.35, chairZ: -1.68, facing: Math.PI },
  { x: 0.7, z: -2.55, chairX: 0.7, chairZ: -1.68, facing: Math.PI },
  { x: -5.4, z: 1.7, chairX: -5.4, chairZ: 2.57, facing: Math.PI },
  { x: -2.35, z: 1.7, chairX: -2.35, chairZ: 2.57, facing: Math.PI },
  { x: 0.7, z: 1.7, chairX: 0.7, chairZ: 2.57, facing: Math.PI }
]

const REVIEW_SLOTS = [
  { x: 3.3, z: -1.35, facing: 0.2 },
  { x: 4.35, z: -0.95, facing: -0.25 },
  { x: 3.75, z: -0.2, facing: 0.05 }
]

const LOUNGE_WAYPOINTS = [
  { x: 5.55, z: 0.45 },
  { x: 6.7, z: -0.35 },
  { x: 7.45, z: -1.85 },
  { x: 6.1, z: -2.25 },
  { x: 5.75, z: 1.45 },
  { x: 7.9, z: 0.65 },
  { x: 3.85, z: 2.35 }
]

const SOFA_SLOTS = [
  { x: 6.65, z: 3.32, facing: Math.PI },
  { x: 7.55, z: 3.32, facing: Math.PI }
]

const CAMERA_PRESETS = {
  overview: { theta: 0.72, phi: 0.98, zoom: 0.94, target: [0.55, 0.95, 0.0] },
  desks: { theta: 0.52, phi: 0.92, zoom: 1.66, target: [-2.35, 0.95, -0.35] },
  lounge: { theta: -0.42, phi: 0.96, zoom: 1.72, target: [5.85, 0.95, 0.5] }
}

/**
 * @param {string} name
 */
function hashName(name) {
  let h = 0
  const s = String(name || 'orca')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/**
 * @param {string} name
 * @param {string | null | undefined} environment
 */
function isRemoteGpuEnv(name, environment) {
  return Boolean(environment && /win|gpu|rtx|cuda/i.test(environment)) || /windows/i.test(String(name || ''))
}

/**
 * Beveled rounded box helper for architectural plinth & frames
 * @param {number} w
 * @param {number} h
 * @param {number} d
 * @param {number} [r]
 * @param {number} [bevel]
 */
function makeRoundedBoxGeo(w, h, d, r = 0.06, bevel = 0.025) {
  const rr = Math.min(r, w * 0.42, h * 0.42)
  const b = Math.min(bevel, d * 0.35, rr * 0.8)
  const hw = w / 2 - b
  const hh = h / 2 - b
  const shape = new THREE.Shape()
  shape.moveTo(-hw + rr, -hh)
  shape.lineTo(hw - rr, -hh)
  shape.quadraticCurveTo(hw, -hh, hw, -hh + rr)
  shape.lineTo(hw, hh - rr)
  shape.quadraticCurveTo(hw, hh, hw - rr, hh)
  shape.lineTo(-hw + rr, hh)
  shape.quadraticCurveTo(-hw, hh, -hw, hh - rr)
  shape.lineTo(-hw, -hh + rr)
  shape.quadraticCurveTo(-hw, -hh, -hw + rr, -hh)

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.005, d - b * 2),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 6
  })
  geo.center()
  return geo
}

/**
 * Normalize any loaded GLB model to exact target height, centered on X/Z with bottom flush at Y=0,
 * and tune PBR materials so they catch the Studio PMREM environment warmly.
 * @param {THREE.Object3D} rawScene
 * @param {number} targetHeight
 * @param {number} [rotY]
 */
function prepareGlbModel(rawScene, targetHeight, rotY = 0) {
  const wrapper = new THREE.Group()
  const model = rawScene
  model.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = true
      node.receiveShadow = true
      const mats = Array.isArray(node.material) ? node.material : [node.material]
      for (const m of mats) {
        if (!m || !(m instanceof THREE.MeshStandardMaterial)) continue
        const mn = (m.name || '').toLowerCase()
        if (mn.includes('metal') || mn.includes('chrome') || mn.includes('steel')) {
          m.metalness = Math.max(m.metalness, 0.55)
          m.roughness = Math.min(m.roughness, 0.34)
        } else if (mn.includes('glass')) {
          m.roughness = 0.12
          m.metalness = 0.1
          m.transparent = true
          m.opacity = 0.55
        } else if (mn.includes('wood') || mn.includes('laminate')) {
          m.roughness = 0.54
          m.metalness = 0.04
        } else if (mn.includes('leaf') || mn.includes('plant')) {
          m.roughness = 0.48
        } else if (!m.map) {
          m.roughness = Math.min(m.roughness, 0.72)
        } else {
          // Kenney colormap textures look best crisp satin-matte
          m.roughness = 0.62
          m.metalness = 0.04
        }
      }
    }
  })

  if (rotY !== 0) model.rotation.y = rotY
  model.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(model)
  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  box.getSize(size)
  box.getCenter(center)
  const scale = size.y > 0.0001 ? targetHeight / size.y : 1
  model.scale.multiplyScalar(scale)
  model.updateMatrixWorld(true)

  const scaledBox = new THREE.Box3().setFromObject(model)
  const scaledCenter = new THREE.Vector3()
  scaledBox.getCenter(scaledCenter)
  model.position.x -= scaledCenter.x
  model.position.z -= scaledCenter.z
  model.position.y -= scaledBox.min.y

  wrapper.add(model)
  return wrapper
}

/**
 * Procedural Studio PMREM Environment Map (IBL reflections & warm global fill)
 * @param {THREE.WebGLRenderer} renderer
 * @param {boolean} night
 */
function createStudioEnvTexture(renderer, night) {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(night ? 0x101730 : 0xf6efe6)

  const addPanel = (color, intensity, pos, scale, rot) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(scale[0], scale[1]),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
    )
    m.position.set(pos[0], pos[1], pos[2])
    if (rot) m.rotation.set(rot[0], rot[1], rot[2])
    envScene.add(m)
  }

  if (night) {
    addPanel(0x5274e0, 1.45, [0, 9, 0], [18, 18], [Math.PI / 2, 0, 0])
    addPanel(0xffb463, 2.2, [10, 3.5, 4], [9, 6], [0, -Math.PI / 2, 0])
    addPanel(0x60a5fa, 1.7, [-10, 4, -2], [10, 6], [0, Math.PI / 2, 0])
    addPanel(0x1f253c, 0.9, [0, -6, 0], [22, 22], [-Math.PI / 2, 0, 0])
  } else {
    addPanel(0xfff8ee, 2.3, [0, 10, 0], [18, 18], [Math.PI / 2, 0, 0])
    addPanel(0xffe6c2, 2.4, [-10, 6, 8], [12, 8], [0, Math.PI / 3, 0])
    addPanel(0xcce0ff, 1.65, [10, 5, -6], [12, 8], [0, -Math.PI / 1.5, 0])
    addPanel(0xe8d6c0, 1.0, [0, -6, 0], [22, 22], [-Math.PI / 2, 0, 0])
  }

  const rt = pmrem.fromScene(envScene, 0.04)
  pmrem.dispose()
  return rt
}

/**
 * Studio radial backdrop gradient
 * @param {boolean} night
 */
function createBackdropTexture(night) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const grad = ctx.createRadialGradient(256, 200, 40, 256, 280, 380)
  if (night) {
    grad.addColorStop(0, '#1e2646')
    grad.addColorStop(0.55, '#121629')
    grad.addColorStop(1, '#090b16')
  } else {
    grad.addColorStop(0, '#fcf8f2')
    grad.addColorStop(0.55, '#efe8df')
    grad.addColorStop(1, '#ded8e7')
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 512)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Soft radial Contact AO Shadow decal texture
 */
function createContactShadowTexture() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62)
  g.addColorStop(0, 'rgba(18, 22, 38, 0.44)')
  g.addColorStop(0.55, 'rgba(18, 22, 38, 0.16)')
  g.addColorStop(1, 'rgba(18, 22, 38, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}

/**
 * High-res Honey Oak / Walnut Parquet Floor texture
 * @param {boolean} dark
 */
function createWoodFloorTexture(dark) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1024
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = dark ? '#1c1f2e' : '#b88f64'
  ctx.fillRect(0, 0, 1024, 1024)

  const plankH = 48
  const plankW = 224
  for (let row = 0; row < Math.ceil(1024 / plankH); row++) {
    const y = row * plankH
    const offset = ((row * 73) % plankW) - plankW
    for (let x = offset; x < 1024 + plankW; x += plankW) {
      const seed = Math.abs((x * 17 + row * 31) % 23) - 11
      if (dark) {
        const r = Math.max(26, Math.min(56, 42 + seed * 0.9))
        const g = Math.max(26, Math.min(56, 40 + seed * 0.85))
        const b = Math.max(38, Math.min(68, 54 + seed * 0.85))
        ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`
      } else {
        const r = Math.max(176, Math.min(218, 200 + seed * 1.25))
        const g = Math.max(138, Math.min(182, 162 + seed * 1.15))
        const b = Math.max(100, Math.min(144, 122 + seed * 1.0))
        ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`
      }
      ctx.fillRect(x + 1.5, y + 1.5, plankW - 3, plankH - 3)
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.035)' : 'rgba(104,64,28,0.09)'
      for (let gLine = 0; gLine < 4; gLine++) {
        const gy = y + 8 + gLine * 10 + ((seed + gLine) % 3)
        ctx.fillRect(x + 6, gy, plankW - 12, 1.5)
      }
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(255,246,232,0.16)'
      ctx.fillRect(x + 2, y + 2, plankW - 4, 2)
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3.2, 2.2)
  tex.anisotropy = 8
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Woven textile area rug texture
 * @param {string} baseHex
 * @param {string} stripeHex
 * @param {string} borderHex
 */
function createWovenRugTexture(baseHex, stripeHex, borderHex) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, 512, 512)
  ctx.fillStyle = 'rgba(255,255,255,0.08)'
  for (let y = 0; y < 512; y += 6) ctx.fillRect(0, y, 512, 2)
  ctx.fillStyle = 'rgba(0,0,0,0.045)'
  for (let x = 0; x < 512; x += 8) ctx.fillRect(x, 0, 2, 512)
  ctx.fillStyle = stripeHex
  ctx.fillRect(28, 36, 456, 14)
  ctx.fillRect(28, 462, 456, 14)
  ctx.strokeStyle = borderHex
  ctx.lineWidth = 6
  ctx.strokeRect(18, 18, 476, 476)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Exterior sky + clouds (day) / starry moonlit city skyline (night)
 * @param {boolean} night
 */
function createWindowSkyTexture(night) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const ctx = c.getContext('2d')
  if (!ctx) return null

  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  if (night) {
    grad.addColorStop(0, '#0c1430')
    grad.addColorStop(0.55, '#1b2854')
    grad.addColorStop(1, '#2b396b')
  } else {
    grad.addColorStop(0, '#7ab8f5')
    grad.addColorStop(0.58, '#c2e3ff')
    grad.addColorStop(1, '#fff1db')
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 256)

  if (night) {
    ctx.fillStyle = '#fff5cc'
    ctx.beginPath()
    ctx.arc(410, 52, 16, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#121d42'
    ctx.beginPath()
    ctx.arc(418, 47, 14, 0, Math.PI * 2)
    ctx.fill()
    for (let i = 0; i < 42; i++) {
      const sx = (i * 97 + 23) % 500
      const sy = (i * 53 + 11) % 130
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,245,204,0.85)' : 'rgba(200,224,255,0.65)'
      ctx.fillRect(sx, sy, i % 4 === 0 ? 3 : 2, i % 4 === 0 ? 3 : 2)
    }
  } else {
    const drawCloud = (cx, cy, s) => {
      ctx.fillStyle = 'rgba(255, 252, 245, 0.88)'
      ctx.beginPath()
      ctx.arc(cx, cy, 22 * s, 0, Math.PI * 2)
      ctx.arc(cx + 22 * s, cy - 6 * s, 26 * s, 0, Math.PI * 2)
      ctx.arc(cx + 48 * s, cy + 2 * s, 20 * s, 0, Math.PI * 2)
      ctx.fill()
    }
    drawCloud(78, 68, 0.9)
    drawCloud(255, 52, 1.15)
    drawCloud(405, 80, 0.85)
  }

  const buildings = [
    [12, 155, 48, 105], [68, 132, 54, 128], [130, 162, 42, 98], [180, 120, 62, 140],
    [252, 148, 52, 112], [312, 126, 58, 134], [380, 154, 46, 106], [434, 138, 66, 122]
  ]
  for (const [bx, by, bw, bh] of buildings) {
    ctx.fillStyle = night ? '#141c38' : '#b7cde6'
    ctx.fillRect(bx, by, bw, bh)
    if (night) {
      for (let wy = by + 12; wy < 246; wy += 16) {
        for (let wx = bx + 8; wx < bx + bw - 10; wx += 14) {
          if ((wx * 7 + wy * 13) % 5 !== 0) {
            ctx.fillStyle = (wx + wy) % 3 === 0 ? '#ffd88a' : '#93c5fd'
            ctx.fillRect(wx, wy, 7, 8)
          }
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Framed wall art posters
 * @param {'bauhaus' | 'orca'} variant
 */
function createArtPosterTexture(variant) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 320
  const ctx = c.getContext('2d')
  if (!ctx) return null

  if (variant === 'bauhaus') {
    ctx.fillStyle = '#f8f2e8'
    ctx.fillRect(0, 0, 256, 320)
    ctx.fillStyle = '#e07a5f'
    ctx.beginPath()
    ctx.arc(136, 124, 62, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#3d405b'
    ctx.beginPath()
    ctx.moveTo(40, 260)
    ctx.lineTo(132, 148)
    ctx.lineTo(222, 260)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#81b29a'
    ctx.fillRect(42, 268, 178, 14)
  } else {
    ctx.fillStyle = '#192242'
    ctx.fillRect(0, 0, 256, 320)
    ctx.fillStyle = '#3b82f6'
    ctx.beginPath()
    ctx.arc(128, 134, 66, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#f8fafc'
    ctx.beginPath()
    ctx.ellipse(128, 144, 44, 24, -0.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#192242'
    ctx.beginPath()
    ctx.ellipse(120, 146, 26, 13, -0.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#93c5fd'
    ctx.fillRect(62, 242, 132, 8)
    ctx.fillStyle = '#64748b'
    ctx.fillRect(88, 260, 80, 6)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Wall brand sign texture
 * @param {boolean} night
 */
function createWallBrandTexture(night) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = night ? '#1b2038' : '#26293d'
  ctx.fillRect(0, 0, 512, 128)
  ctx.strokeStyle = night ? '#60a5fa' : '#d4a373'
  ctx.lineWidth = 4
  ctx.strokeRect(8, 8, 496, 112)
  ctx.fillStyle = '#4ade80'
  ctx.beginPath()
  ctx.arc(54, 64, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = night ? '#eef2ff' : '#faf6f0'
  ctx.font = '700 42px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText('ORCA STUDIO', 88, 66)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Kanban Whiteboard texture
 */
function createWhiteboardTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#fdfcf9'
  ctx.fillRect(0, 0, 512, 256)
  ctx.fillStyle = '#e5e2db'
  for (let x = 20; x < 496; x += 20) {
    for (let y = 20; y < 240; y += 20) ctx.fillRect(x, y, 2, 2)
  }
  ctx.fillStyle = '#2539e6'
  ctx.fillRect(24, 22, 126, 10)
  ctx.fillStyle = '#94a3b8'
  ctx.fillRect(24, 38, 190, 5)
  const cols = [
    { x: 24, color: '#f59e0b', bg: '#fef3c7' },
    { x: 184, color: '#10b981', bg: '#d1fae5' },
    { x: 344, color: '#3b82f6', bg: '#dbeafe' }
  ]
  for (const col of cols) {
    ctx.fillStyle = col.bg
    ctx.fillRect(col.x, 60, 144, 168)
    ctx.fillStyle = col.color
    ctx.fillRect(col.x + 12, 72, 62, 8)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(col.x + 12, 92, 120, 54)
    ctx.fillRect(col.x + 12, 158, 120, 54)
    ctx.fillStyle = '#cbd5e1'
    ctx.fillRect(col.x + 22, 106, 78, 6)
    ctx.fillRect(col.x + 22, 120, 96, 5)
    ctx.fillRect(col.x + 22, 174, 86, 6)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Live scrolling code & telemetry monitor CanvasTexture
 * @param {string} accentHex
 */
function createMonitorScreen(accentHex) {
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const ctx = canvas.getContext('2d')
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace

  const draw = (active, tick) => {
    if (!ctx) return
    ctx.fillStyle = active ? '#0b1224' : '#161c2e'
    ctx.fillRect(0, 0, 320, 180)
    if (!active) {
      ctx.fillStyle = '#28324d'
      ctx.fillRect(108, 92, 104, 10)
      ctx.fillStyle = '#4ade80'
      ctx.beginPath()
      ctx.arc(160, 68, 9, 0, Math.PI * 2)
      ctx.fill()
      tex.needsUpdate = true
      return
    }
    ctx.fillStyle = '#151f38'
    ctx.fillRect(0, 0, 320, 22)
    ctx.fillStyle = '#fb7185'
    ctx.fillRect(10, 7, 7, 7)
    ctx.fillStyle = '#fbbf24'
    ctx.fillRect(22, 7, 7, 7)
    ctx.fillStyle = '#34d399'
    ctx.fillRect(34, 7, 7, 7)
    ctx.fillStyle = '#10182e'
    ctx.fillRect(0, 22, 52, 158)
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i === 1 ? accentHex : '#334155'
      ctx.fillRect(8, 34 + i * 20, 30 + (i % 2) * 8, 6)
    }
    const offset = Math.floor(tick * 12) % 18
    const lineColors = [accentHex, '#94a3b8', '#4ade80', '#e2e8f0', '#fbbf24', '#60a5fa']
    for (let i = 0; i < 8; i++) {
      const y = 32 + i * 18 - offset
      if (y < 24 || y > 170) continue
      const indent = (i % 3) * 14
      const w = 56 + ((i * 37 + Math.floor(tick)) % 92)
      ctx.fillStyle = lineColors[i % lineColors.length]
      ctx.fillRect(62 + indent, y, Math.min(w, 160 - indent), 7)
    }
    ctx.fillStyle = '#111a31'
    ctx.fillRect(230, 22, 90, 158)
    ctx.fillStyle = '#1e293b'
    ctx.fillRect(238, 34, 74, 56)
    for (let b = 0; b < 6; b++) {
      const bh = 10 + ((Math.sin(tick * 3 + b * 1.1) + 1) * 18)
      ctx.fillStyle = b % 2 === 0 ? '#38bdf8' : '#4ade80'
      ctx.fillRect(244 + b * 11, 84 - bh, 7, bh)
    }
    ctx.fillStyle = '#34d399'
    ctx.fillRect(238, 106, 56, 6)
    ctx.fillStyle = '#64748b'
    ctx.fillRect(238, 122, 68, 5)
    ctx.fillRect(238, 136, 48, 5)
    ctx.fillRect(238, 150, 62, 5)
    tex.needsUpdate = true
  }
  draw(false, 0)
  return { tex, draw }
}

/**
 * Attach soft radial contact shadow decal
 */
function addContactShadow(parent, shadowTex, x, z, sx, sz, opacity = 0.58) {
  if (!shadowTex) return
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(sx, sz),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity, depthWrite: false })
  )
  m.rotation.x = -Math.PI / 2
  m.position.set(x, 0.06, z)
  parent.add(m)
}

/**
 * Mount the interactive 3D Isometric Miniature Studio using real CC0 Kenney GLB furniture & rigged animated characters.
 *
 * @param {{
 *   container: HTMLElement,
 *   overlayEl: HTMLElement,
 *   initialNight?: boolean,
 *   onSelectAgent: (agent: any) => void,
 *   onHoverAgent?: (agent: any | null) => void
 * }} opts
 */
export function mountOffice3D(opts) {
  const { container, overlayEl, onSelectAgent, onHoverAgent } = opts
  let destroyed = false
  let nightMode = Boolean(opts.initialNight)
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.domElement.className = 'cc-3d-canvas'
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const dayBackdropTex = createBackdropTexture(false)
  const nightBackdropTex = createBackdropTexture(true)
  const dayEnvRT = createStudioEnvTexture(renderer, false)
  const nightEnvRT = createStudioEnvTexture(renderer, true)
  const contactShadowTex = createContactShadowTexture()

  // True Orthographic Isometric Camera
  const BASE_FRUSTUM = 13.6
  const camera = new THREE.OrthographicCamera(-BASE_FRUSTUM, BASE_FRUSTUM, BASE_FRUSTUM, -BASE_FRUSTUM, 0.5, 110)

  const camState = {
    theta: CAMERA_PRESETS.overview.theta,
    phi: CAMERA_PRESETS.overview.phi,
    zoom: CAMERA_PRESETS.overview.zoom,
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
    goalTheta: CAMERA_PRESETS.overview.theta,
    goalPhi: CAMERA_PRESETS.overview.phi,
    goalZoom: CAMERA_PRESETS.overview.zoom,
    goalTarget: new THREE.Vector3(...CAMERA_PRESETS.overview.target)
  }

  // Cinematic Studio Lighting Rig
  const hemiLight = new THREE.HemisphereLight(0xfffaf2, 0xd8c3aa, 0.92)
  scene.add(hemiLight)

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.65)
  sunLight.position.set(-12, 18, 10)
  sunLight.castShadow = true
  sunLight.shadow.mapSize.set(2048, 2048)
  sunLight.shadow.camera.near = 2
  sunLight.shadow.camera.far = 48
  sunLight.shadow.camera.left = -13.5
  sunLight.shadow.camera.right = 13.5
  sunLight.shadow.camera.top = 11.5
  sunLight.shadow.camera.bottom = -11.5
  sunLight.shadow.bias = -0.0004
  sunLight.shadow.normalBias = 0.02
  scene.add(sunLight)

  const rimLight = new THREE.DirectionalLight(0xbcd6ff, 0.45)
  rimLight.position.set(13, 9, -8)
  scene.add(rimLight)

  const loungeLampLight = new THREE.PointLight(0xffb45c, 0.45, 12, 1.55)
  loungeLampLight.position.set(5.28, 2.05, 3.45)
  scene.add(loungeLampLight)

  const cafeLampLight = new THREE.PointLight(0xffbe6b, 0.35, 10, 1.6)
  cafeLampLight.position.set(7.2, 2.55, -3.5)
  scene.add(cafeLampLight)

  const deskAmbientLight = new THREE.PointLight(0xffd2a1, 0.0, 14, 1.6)
  deskAmbientLight.position.set(-2.3, 3.6, -0.3)
  scene.add(deskAmbientLight)

  const floorLampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe8be,
    emissive: 0xffb347,
    emissiveIntensity: 0.35,
    roughness: 0.3
  })
  const floorLampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), floorLampBulbMat)
  floorLampBulb.position.set(5.28, 1.98, 3.45)
  scene.add(floorLampBulb)

  const roomGroup = new THREE.Group()
  scene.add(roomGroup)

  const lightFloorTex = createWoodFloorTexture(false)
  const darkFloorTex = createWoodFloorTexture(true)
  const daySkyTex = createWindowSkyTexture(false)
  const nightSkyTex = createWindowSkyTexture(true)
  const dayBrandTex = createWallBrandTexture(false)
  const nightBrandTex = createWallBrandTexture(true)

  const floorMat = new THREE.MeshStandardMaterial({ map: lightFloorTex, roughness: 0.56, metalness: 0.03 })
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0xbba894, roughness: 0.72, metalness: 0.05 })
  const plinthTrimMat = new THREE.MeshStandardMaterial({ color: 0x353a4e, roughness: 0.48, metalness: 0.3 })
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xede5d9, roughness: 0.88 })
  const walnutMat = new THREE.MeshStandardMaterial({ color: 0x8f6241, roughness: 0.54, metalness: 0.04 })
  const frameBronzeMat = new THREE.MeshStandardMaterial({ color: 0x2d3244, roughness: 0.38, metalness: 0.55 })
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a359, roughness: 0.24, metalness: 0.85 })

  // Architectural Diorama Pedestal + Clean UV Honey-Oak Parquet Floor
  const plinthBase = new THREE.Mesh(makeRoundedBoxGeo(18.9, 0.56, 11.8, 0.32, 0.07), plinthMat)
  plinthBase.position.set(0.6, -0.36, 0.2)
  plinthBase.receiveShadow = true
  roomGroup.add(plinthBase)

  const plinthBand = new THREE.Mesh(makeRoundedBoxGeo(18.42, 0.12, 11.36, 0.24, 0.025), plinthTrimMat)
  plinthBand.position.set(0.6, -0.04, 0.2)
  roomGroup.add(plinthBand)

  const floorTop = new THREE.Mesh(new THREE.BoxGeometry(17.96, 0.06, 10.92), floorMat)
  floorTop.position.set(0.6, 0.025, 0.2)
  floorTop.receiveShadow = true
  roomGroup.add(floorTop)

  // Cutaway Architectural Back & Left Walls
  const backWall = new THREE.Mesh(makeRoundedBoxGeo(18.2, 3.9, 0.36, 0.08, 0.025), wallMat)
  backWall.position.set(0.6, 1.95, -5.28)
  backWall.receiveShadow = true
  backWall.castShadow = true
  roomGroup.add(backWall)

  const leftWall = new THREE.Mesh(makeRoundedBoxGeo(0.36, 3.9, 11.2, 0.08, 0.025), wallMat)
  leftWall.position.set(-8.4, 1.95, 0.2)
  leftWall.receiveShadow = true
  leftWall.castShadow = true
  roomGroup.add(leftWall)

  const backBaseboard = new THREE.Mesh(new THREE.BoxGeometry(17.95, 0.18, 0.06), walnutMat)
  backBaseboard.position.set(0.6, 0.12, -5.08)
  const leftBaseboard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 10.85), walnutMat)
  leftBaseboard.position.set(-8.2, 0.12, 0.2)
  roomGroup.add(backBaseboard, leftBaseboard)

  // Walnut Acoustic Slat Wall + Glowing ORCA STUDIO Plaque
  for (let i = 0; i < 16; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.11, 3.45, 0.06), walnutMat)
    slat.position.set(2.35 + i * 0.22, 1.95, -5.08)
    slat.castShadow = true
    slat.receiveShadow = true
    roomGroup.add(slat)
  }
  const brandFrame = new THREE.Mesh(makeRoundedBoxGeo(2.42, 0.62, 0.07, 0.06, 0.015), frameBronzeMat)
  brandFrame.position.set(3.95, 3.18, -5.02)
  brandFrame.castShadow = true
  const brandMat = new THREE.MeshStandardMaterial({
    map: dayBrandTex,
    emissive: new THREE.Color(0x60a5fa),
    emissiveMap: dayBrandTex,
    emissiveIntensity: 0.14,
    roughness: 0.28
  })
  const brandFace = new THREE.Mesh(new THREE.PlaneGeometry(2.26, 0.5), brandMat)
  brandFace.position.set(3.95, 3.18, -4.98)
  roomGroup.add(brandFrame, brandFace)

  // Recessed Panoramic Studio Windows (Sky+Clouds / Starry City Skyline)
  const skyPlaneMat = new THREE.MeshBasicMaterial({ map: daySkyTex })
  const glassPaneMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.22
  })

  const backSky = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.2), skyPlaneMat)
  backSky.position.set(-3.4, 2.2, -5.09)
  const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.2), glassPaneMat)
  backGlass.position.set(-3.4, 2.2, -5.05)
  const backTopBar = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.12, 0.16), frameBronzeMat)
  backTopBar.position.set(-3.4, 3.32, -5.05)
  const backSill = new THREE.Mesh(makeRoundedBoxGeo(7.92, 0.1, 0.26, 0.03, 0.01), walnutMat)
  backSill.position.set(-3.4, 1.08, -5.02)
  roomGroup.add(backSky, backGlass, backTopBar, backSill)
  for (const wx of [-7.2, -5.3, -3.4, -1.5, 0.4]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.28, 0.14), frameBronzeMat)
    m.position.set(wx, 2.2, -5.05)
    roomGroup.add(m)
  }

  const leftSky = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.2), skyPlaneMat)
  leftSky.rotation.y = Math.PI / 2
  leftSky.position.set(-8.21, 2.2, -0.6)
  const leftGlass = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.2), glassPaneMat)
  leftGlass.rotation.y = Math.PI / 2
  leftGlass.position.set(-8.17, 2.2, -0.6)
  const leftTopBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 5.8), frameBronzeMat)
  leftTopBar.position.set(-8.17, 3.32, -0.6)
  const leftSill = new THREE.Mesh(makeRoundedBoxGeo(0.26, 0.1, 5.92, 0.03, 0.01), walnutMat)
  leftSill.position.set(-8.14, 1.08, -0.6)
  roomGroup.add(leftSky, leftGlass, leftTopBar, leftSill)
  for (const wz of [-3.4, -1.53, 0.33, 2.2]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.28, 0.09), frameBronzeMat)
    m.position.set(-8.17, 2.2, wz)
    roomGroup.add(m)
  }

  // Diagonal Warm Sunlight Floor Patches
  const sunPatchMat = new THREE.MeshBasicMaterial({
    color: 0xffe4b3,
    transparent: true,
    opacity: 0.22,
    depthWrite: false
  })
  const sunPatches = []
  for (let i = 0; i < 3; i++) {
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.7), sunPatchMat)
    patch.rotation.x = -Math.PI / 2
    patch.rotation.z = -0.22
    patch.position.set(-5.7 + i * 2.15, 0.062, -3.0 + i * 0.45)
    roomGroup.add(patch)
    sunPatches.push(patch)
  }

  // Framed Art Prints on Left Wall
  const addPoster = (zPos, variant) => {
    const frame = new THREE.Mesh(makeRoundedBoxGeo(0.07, 1.18, 0.92, 0.02, 0.008), walnutMat)
    frame.position.set(-8.18, 2.25, zPos)
    frame.castShadow = true
    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 1.04),
      new THREE.MeshStandardMaterial({ map: createArtPosterTexture(variant), roughness: 0.45 })
    )
    art.rotation.y = Math.PI / 2
    art.position.set(-8.14, 2.25, zPos)
    roomGroup.add(frame, art)
  }
  addPoster(3.45, 'bauhaus')
  addPoster(4.65, 'orca')

  // Dual-Host Server Rack (Live online LEDs)
  const rackGroup = new THREE.Group()
  rackGroup.position.set(1.42, 0, -4.55)
  addContactShadow(rackGroup, contactShadowTex, 0, 0, 1.45, 1.2, 0.55)
  const rackBody = new THREE.Mesh(
    makeRoundedBoxGeo(1.06, 2.38, 0.88, 0.05, 0.015),
    new THREE.MeshStandardMaterial({ color: 0x1c2132, roughness: 0.38, metalness: 0.55 })
  )
  rackBody.position.y = 1.22
  rackBody.castShadow = true
  rackGroup.add(rackBody)
  const rackLeds = []
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(
      makeRoundedBoxGeo(0.88, 0.25, 0.06, 0.02, 0.008),
      new THREE.MeshStandardMaterial({ color: 0x2a3148, roughness: 0.35, metalness: 0.5 })
    )
    blade.position.set(0, 1.94 - i * 0.42, 0.44)
    rackGroup.add(blade)
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: i < 2 ? 1.3 : 0.05
    })
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), ledMat)
    led.position.set(-0.32, 1.94 - i * 0.42, 0.48)
    rackGroup.add(led)
    rackLeds.push(ledMat)
  }
  roomGroup.add(rackGroup)

  // Rolling Kanban Whiteboard
  const wbGroup = new THREE.Group()
  wbGroup.position.set(3.95, 0, -4.15)
  addContactShadow(wbGroup, contactShadowTex, 0, 0, 3.0, 0.7, 0.4)
  const wbFrame = new THREE.Mesh(makeRoundedBoxGeo(2.86, 1.56, 0.09, 0.05, 0.015), frameBronzeMat)
  wbFrame.position.y = 1.66
  wbFrame.castShadow = true
  const wbBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(2.68, 1.4),
    new THREE.MeshStandardMaterial({ map: createWhiteboardTexture(), roughness: 0.28 })
  )
  wbBoard.position.set(0, 1.66, 0.05)
  for (const lx of [-1.22, 1.22]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.9, 10), frameBronzeMat)
    leg.position.set(lx, 0.95, 0)
    leg.castShadow = true
    const foot = new THREE.Mesh(makeRoundedBoxGeo(0.08, 0.05, 0.56, 0.02, 0.008), frameBronzeMat)
    foot.position.set(lx, 0.05, 0)
    wbGroup.add(leg, foot)
  }
  wbGroup.add(wbFrame, wbBoard)
  roomGroup.add(wbGroup)

  // Woven Area Rugs (clean vertical separation, zero Z-fighting)
  const reviewRugDayMat = new THREE.MeshStandardMaterial({
    map: createWovenRugTexture('#f6e7c8', '#e8cf9b', '#dfb979'),
    roughness: 0.92
  })
  const reviewRugNightMat = new THREE.MeshStandardMaterial({
    map: createWovenRugTexture('#383028', '#4c3f32', '#614f3c'),
    roughness: 0.92
  })
  const reviewRug = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 0.026, 36), reviewRugDayMat)
  reviewRug.position.set(3.65, 0.072, -1.25)
  reviewRug.receiveShadow = true
  roomGroup.add(reviewRug)

  const loungeRugDayMat = new THREE.MeshStandardMaterial({
    map: createWovenRugTexture('#ebe5f2', '#d7cee6', '#c1b5d6'),
    roughness: 0.94
  })
  const loungeRugNightMat = new THREE.MeshStandardMaterial({
    map: createWovenRugTexture('#282b40', '#363b58', '#464d72'),
    roughness: 0.94
  })
  const loungeRug = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.026, 6.25), loungeRugDayMat)
  loungeRug.position.set(6.95, 0.064, 1.35)
  loungeRug.receiveShadow = true
  roomGroup.add(loungeRug)

  // Warm Hanging Brass Pendant Lamps over Espresso Bar
  const pendantShadeMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: 0xffb454,
    emissiveIntensity: 0.3,
    roughness: 0.35
  })
  for (const px of [6.65, 7.85]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.85, 6), frameBronzeMat)
    cord.position.set(px, 3.45, -3.9)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.24, 18, 1, true), brassMat)
    cap.position.set(px, 2.95, -3.9)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), pendantShadeMat)
    bulb.position.set(px, 2.84, -3.9)
    roomGroup.add(cord, cap, bulb)
  }

  // Desk Live Screen Overlays, GPU Towers & Monitor Glow Lights (mounted dynamically onto Kenney GLB desks)
  const screenAccents = ['#60a5fa', '#2dd4bf', '#a78bfa', '#fb923c', '#4ade80', '#f472b6']
  const deskUnits = DESK_SLOTS.map((slot, idx) => {
    const group = new THREE.Group()
    addContactShadow(group, contactShadowTex, slot.x, slot.z, 2.45, 1.45, 0.5)
    addContactShadow(group, contactShadowTex, slot.chairX, slot.chairZ, 1.05, 1.05, 0.45)

    // Live animated IDE code display plane sitting flush on Kenney computerScreen.glb display glass
    const screenCtrl = createMonitorScreen(screenAccents[idx % screenAccents.length])
    const screenMat = new THREE.MeshStandardMaterial({
      map: screenCtrl.tex,
      emissive: new THREE.Color(0x5274ff),
      emissiveMap: screenCtrl.tex,
      emissiveIntensity: 0.28,
      roughness: 0.18
    })
    const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.41), screenMat)
    screenPlane.position.set(slot.x, 1.305, slot.z - 0.228)
    group.add(screenPlane)

    // Tempered-glass GPU workstation PC tower (shown when a remote Windows/GPU Bot sits here)
    const gpuGroup = new THREE.Group()
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1a1f2e, roughness: 0.34, metalness: 0.55 })
    const gpuCase = new THREE.Mesh(makeRoundedBoxGeo(0.28, 0.48, 0.46, 0.035, 0.012), darkMetal)
    gpuCase.position.set(slot.x + 0.78, 1.09, slot.z - 0.12)
    gpuCase.castShadow = true
    const fanMat = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 1.35
    })
    const fan1 = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.015, 8, 16), fanMat)
    fan1.position.set(slot.x + 0.78, 1.18, slot.z + 0.115)
    const fan2 = fan1.clone()
    fan2.position.y = 1.01
    gpuGroup.add(gpuCase, fan1, fan2)
    gpuGroup.visible = false
    group.add(gpuGroup)

    const screenGlow = new THREE.PointLight(0x7aa2ff, 0, 4.4, 1.8)
    screenGlow.position.set(slot.x, 1.5, slot.z + 0.22)
    group.add(screenGlow)

    roomGroup.add(group)
    return { group, screenCtrl, screenMat, screenGlow, gpuGroup }
  })

  // Async GLB Asset Loader & Real Artist-Sculpted Studio Furniture Placement
  const gltfLoader = new GLTFLoader()
  /** @type {Map<string, any>} */
  const glbCache = new Map()
  const loadGlb = (relUrl) => {
    const resolved = assetUrl(relUrl)
    if (glbCache.has(resolved)) return glbCache.get(resolved)
    const p = gltfLoader.loadAsync(resolved).catch((err) => {
      console.warn('3D asset load skipped:', resolved, err)
      return null
    })
    glbCache.set(resolved, p)
    return p
  }

  let studioCatRoot = null
  const furnitureGroup = new THREE.Group()
  roomGroup.add(furnitureGroup)

  const placeFurniture = (gltf, targetHeight, x, y, z, rotY = 0, shadowSize = null) => {
    if (!gltf?.scene || destroyed) return null
    const clone = gltf.scene.clone(true)
    const wrapped = prepareGlbModel(clone, targetHeight, rotY)
    wrapped.position.set(x, y, z)
    furnitureGroup.add(wrapped)
    if (shadowSize) {
      addContactShadow(furnitureGroup, contactShadowTex, x, z, shadowSize[0], shadowSize[1], 0.48)
    }
    return wrapped
  }

  // Load all curated CC0 Kenney Furniture + Studio Cat in parallel!
  void Promise.all([
    loadGlb('./assets3d/furniture/desk.glb'),
    loadGlb('./assets3d/furniture/chairDesk.glb'),
    loadGlb('./assets3d/furniture/computerScreen.glb'),
    loadGlb('./assets3d/furniture/computerKeyboard.glb'),
    loadGlb('./assets3d/furniture/computerMouse.glb'),
    loadGlb('./assets3d/furniture/laptop.glb'),
    loadGlb('./assets3d/furniture/bookcaseOpen.glb'),
    loadGlb('./assets3d/furniture/books.glb'),
    loadGlb('./assets3d/furniture/kitchenBar.glb'),
    loadGlb('./assets3d/furniture/kitchenCoffeeMachine.glb'),
    loadGlb('./assets3d/furniture/kitchenFridgeSmall.glb'),
    loadGlb('./assets3d/furniture/stoolBar.glb'),
    loadGlb('./assets3d/furniture/loungeDesignSofa.glb'),
    loadGlb('./assets3d/furniture/loungeDesignChair.glb'),
    loadGlb('./assets3d/furniture/tableCoffeeGlass.glb'),
    loadGlb('./assets3d/furniture/pillow.glb'),
    loadGlb('./assets3d/furniture/pillowBlue.glb'),
    loadGlb('./assets3d/furniture/bear.glb'),
    loadGlb('./assets3d/furniture/lampRoundFloor.glb'),
    loadGlb('./assets3d/furniture/lampRoundTable.glb'),
    loadGlb('./assets3d/furniture/pottedPlant.glb'),
    loadGlb('./assets3d/furniture/plantSmall1.glb'),
    loadGlb('./assets3d/furniture/plantSmall2.glb'),
    loadGlb('./assets3d/furniture/speaker.glb'),
    loadGlb('./assets3d/furniture/trashcan.glb'),
    loadGlb('./assets3d/furniture/coatRackStanding.glb'),
    loadGlb('./assets3d/pets/animal-cat.glb')
  ]).then(
    ([
      deskG, chairG, screenG, kbdG, mouseG, laptopG,
      bookcaseG, booksG, barG, coffeeG, fridgeG, stoolG,
      sofaG, loungeChairG, coffeeTblG, pillowG, pillowBlueG, bearG,
      floorLampG, tableLampG, plantG, smallPlant1G, smallPlant2G,
      speakerG, trashG, coatRackG, catG
    ]) => {
      if (destroyed) return

      // 1. Place 6 Artist-Sculpted Coding Workstations
      DESK_SLOTS.forEach((slot, idx) => {
        placeFurniture(deskG, 0.84, slot.x, 0.055, slot.z, 0)
        placeFurniture(chairG, 0.96, slot.chairX, 0.055, slot.chairZ, Math.PI)
        placeFurniture(screenG, 0.72, slot.x, 0.88, slot.z - 0.28, 0)
        placeFurniture(kbdG, 0.065, slot.x - 0.05, 0.88, slot.z + 0.16, 0)
        placeFurniture(mouseG, 0.05, slot.x + 0.42, 0.88, slot.z + 0.18, 0)
        if (idx % 2 === 0) {
          placeFurniture(smallPlant1G, 0.34, slot.x - 0.82, 0.88, slot.z - 0.25, idx * 0.8)
        } else {
          placeFurniture(laptopG, 0.28, slot.x - 0.72, 0.88, slot.z - 0.08, 0.35)
        }
        if (idx === 0 || idx === 3) {
          placeFurniture(tableLampG, 0.44, slot.x - 0.84, 0.88, slot.z + 0.22, 0.5)
        }
        if (idx === 2 || idx === 5) {
          placeFurniture(trashG, 0.44, slot.x + 1.05, 0.055, slot.z - 0.1, 0)
        }
      })

      // 2. Bookcases & Decorative Books + Studio Coat Rack
      placeFurniture(bookcaseG, 2.35, -7.1, 0.055, -4.65, 0, [1.5, 0.8])
      placeFurniture(booksG, 0.26, -7.1, 0.85, -4.6, 0.1)
      placeFurniture(booksG, 0.26, -7.1, 1.55, -4.6, -0.15)
      placeFurniture(coatRackG, 2.1, -7.65, 0.055, 2.8, 0.4, [0.8, 0.8])

      // 3. Artisan Espresso Bar (2 modular kitchen bars + espresso machine + mini fridge + 2 bar stools)
      placeFurniture(barG, 1.02, 6.45, 0.055, -4.05, 0, [1.5, 1.0])
      placeFurniture(barG, 1.02, 7.65, 0.055, -4.05, 0, [1.5, 1.0])
      placeFurniture(coffeeG, 0.62, 6.65, 1.06, -4.08, 0)
      placeFurniture(smallPlant2G, 0.36, 7.85, 1.06, -4.08, 0.6)
      placeFurniture(fridgeG, 1.04, 8.85, 0.055, -4.15, 0, [1.0, 1.0])
      placeFurniture(stoolG, 0.72, 6.55, 0.055, -3.1, 0, [0.7, 0.7])
      placeFurniture(stoolG, 0.72, 7.65, 0.055, -3.1, 0, [0.7, 0.7])

      // 4. Designer Cozy Lounge (Sculpted Sofa + Armchair + Glass Coffee Table + Pillows + Bear + Floor Lamp + Speaker)
      placeFurniture(sofaG, 0.96, 7.1, 0.075, 3.55, Math.PI, [3.0, 1.3])
      placeFurniture(pillowG, 0.34, 6.25, 0.56, 3.68, 0.4)
      placeFurniture(pillowBlueG, 0.34, 7.9, 0.56, 3.68, -0.45)
      placeFurniture(bearG, 0.44, 7.45, 0.55, 3.62, Math.PI - 0.3)
      placeFurniture(loungeChairG, 0.92, 8.65, 0.075, 1.75, -Math.PI / 2 - 0.25, [1.2, 1.2])
      placeFurniture(coffeeTblG, 0.46, 7.05, 0.075, 1.85, 0, [1.6, 1.1])
      placeFurniture(booksG, 0.16, 6.88, 0.52, 1.85, 0.35)
      placeFurniture(floorLampG, 2.25, 5.28, 0.075, 3.45, 0.3, [0.8, 0.8])
      placeFurniture(speakerG, 0.92, 8.95, 0.075, 3.1, -Math.PI / 2 - 0.35, [0.7, 0.7])

      // 5. Lush Sculpted Potted Plants
      placeFurniture(plantG, 1.55, -7.55, 0.055, 4.35, 0.5, [1.1, 1.1])
      placeFurniture(plantG, 1.4, 8.85, 0.055, 4.25, 1.8, [1.0, 1.0])
      placeFurniture(plantG, 1.35, 5.38, 0.055, -4.52, 2.4, [0.95, 0.95])

      // 6. Adorable Textured CC0 Studio Cat lounging clearly beside the coffee table!
      studioCatRoot = placeFurniture(catG, 0.56, 7.95, 0.078, 0.52, -0.42, [0.7, 0.7])
    }
  )

  // Preload all 8 Rigged Animated CC0 Mini-Characters before spawning so every Bot gets a unique avatar
  /** @type {Array<any>} */
  const loadedCharacters = new Array(CHARACTER_MODELS.length).fill(null)
  let charactersReady = false
  let latestSyncPayload = null
  void Promise.all(
    CHARACTER_MODELS.map((url, idx) =>
      loadGlb(url).then((gltf) => {
        loadedCharacters[idx] = gltf
      })
    )
  ).then(() => {
    charactersReady = true
    if (!destroyed && latestSyncPayload) {
      sync(latestSyncPayload)
    }
  })

  // Dynamic Live Agent Entities keyed by agent.id
  /** @type {Map<string, any>} */
  const entities = new Map()
  /** @type {Map<string, number>} */
  const assignedModelIdx = new Map()
  let hoveredId = null

  // Live 3D Collaboration Handoff Arcs (Sender Bot -> Receiver Bot glowing Bezier bridges)
  const handoffArcsGroup = new THREE.Group()
  roomGroup.add(handoffArcsGroup)
  /** @type {Array<{ fromId: string, toId: string, line: THREE.Line, orb: THREE.Mesh, halo: THREE.Mesh, phase: number, isWaiting: boolean }>} */
  let handoffArcs = []

  function clearHandoffArcs() {
    for (const arc of handoffArcs) {
      handoffArcsGroup.remove(arc.line, arc.orb, arc.halo)
      arc.line.geometry.dispose()
      if (arc.line.material instanceof THREE.Material) arc.line.material.dispose()
      arc.orb.geometry.dispose()
      if (arc.orb.material instanceof THREE.Material) arc.orb.material.dispose()
      arc.halo.geometry.dispose()
      if (arc.halo.material instanceof THREE.Material) arc.halo.material.dispose()
    }
    handoffArcs = []
  }

  function rebuildHandoffArcs(workflowEdges) {
    clearHandoffArcs()
    const edges = Array.isArray(workflowEdges) ? workflowEdges : []
    /** @type {Map<string, string>} */
    const entIdByName = new Map()
    for (const ent of entities.values()) {
      if (ent.data?.name) entIdByName.set(String(ent.data.name).trim().toLowerCase(), ent.id)
    }
    const resolveEntId = (rawId, rawLabel) => {
      if (rawId && entities.has(rawId)) return rawId
      const byName = rawLabel ? entIdByName.get(String(rawLabel).trim().toLowerCase()) : null
      return byName || null
    }

    // Track per-entity handoff label hint for 3D floating nameplate bubbles
    /** @type {Map<string, string>} */
    const handoffHintByEntId = new Map()
    const seenPairs = new Set()

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]
      if (!e || e.kind !== 'handoff') continue
      if (e.status !== 'active' && e.status !== 'waiting') continue
      const fromId = resolveEntId(e.fromId, e.fromLabel)
      const toId = resolveEntId(e.toId, e.toLabel)
      if (!fromId || !toId || fromId === toId) continue

      if (!handoffHintByEntId.has(fromId) && e.toLabel) {
        handoffHintByEntId.set(fromId, `→ ${String(e.toLabel).slice(0, 10)}`)
      }
      if (!handoffHintByEntId.has(toId) && e.fromLabel) {
        handoffHintByEntId.set(toId, `← ${String(e.fromLabel).slice(0, 10)}`)
      }

      const pairKey = `${fromId}=>${toId}`
      if (seenPairs.has(pairKey)) continue
      seenPairs.add(pairKey)

      const isWaiting = e.status === 'waiting'
      const arcColor = isWaiting ? 0xf59e0b : 0x3b82f6
      const pts = Array.from({ length: 28 }, () => new THREE.Vector3())
      const geo = new THREE.BufferGeometry().setFromPoints(pts)
      const mat = new THREE.LineBasicMaterial({
        color: arcColor,
        transparent: true,
        opacity: 0.78
      })
      const line = new THREE.Line(geo, mat)
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 12, 12),
        new THREE.MeshBasicMaterial({ color: isWaiting ? 0xfbbf24 : 0x60a5fa })
      )
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 12, 12),
        new THREE.MeshBasicMaterial({ color: arcColor, transparent: true, opacity: 0.28 })
      )
      handoffArcsGroup.add(line, orb, halo)
      handoffArcs.push({ fromId, toId, line, orb, halo, phase: (i * 0.29) % 1, isWaiting })
    }

    for (const ent of entities.values()) {
      const nextHint = handoffHintByEntId.get(ent.id) || null
      if (ent.data.handoffHint !== nextHint) {
        ent.data = { ...ent.data, handoffHint: nextHint }
        updateNameplateContent(ent.labelEl, ent.data)
      }
    }
  }

  function pickUniqueCharacterIndex(agent) {
    if (assignedModelIdx.has(agent.id)) return assignedModelIdx.get(agent.id)
    const used = new Set(assignedModelIdx.values())
    const pref = hashName(agent.name) % CHARACTER_MODELS.length
    let chosen = pref
    for (let step = 0; step < CHARACTER_MODELS.length; step++) {
      const candidate = (pref + step) % CHARACTER_MODELS.length
      if (!used.has(candidate)) {
        chosen = candidate
        break
      }
    }
    assignedModelIdx.set(agent.id, chosen)
    return chosen
  }

  function createNameplateEl(agent) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cc-3d-tag'
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const ent = entities.get(agent.id)
      if (ent) onSelectAgent(ent.data)
    })
    btn.addEventListener('mouseenter', () => {
      hoveredId = agent.id
      const ent = entities.get(agent.id)
      if (onHoverAgent) onHoverAgent(ent ? ent.data : null)
    })
    btn.addEventListener('mouseleave', () => {
      if (hoveredId === agent.id) {
        hoveredId = null
        if (onHoverAgent) onHoverAgent(null)
      }
    })
    overlayEl.appendChild(btn)
    return btn
  }

  function updateNameplateContent(el, agent) {
    const dotTone =
      agent.status === 'working' ? 'is-success' : agent.status === 'attention' ? 'is-warning' : 'is-muted'
    const shortName = String(agent.name || '')
      .replace(/^Windows\s+/i, '')
      .replace(/^Mac\s+/i, '')
      .trim()
    const clipped = shortName.length > 9 ? `${shortName.slice(0, 9)}…` : shortName
    const showBubble = agent.status === 'attention' || Boolean(agent.handoffHint)
    const rawTip = agent.status === 'attention' ? (agent.taskLabel || '') : (agent.handoffHint || '')
    const bubbleText = rawTip.length > 16 ? `${rawTip.slice(0, 16)}…` : rawTip
    const bubbleCls = agent.status === 'attention' ? 'is-attention' : 'is-handoff'
    const avatarHtml = agent.avatarSrc
      ? `<span class="cc-3d-pill-avatar" style="background:${escapeHtml(agent.avatarBg || '#b3dbf4')};"><img src="${escapeHtml(agent.avatarSrc)}" alt="" /></span>`
      : `<span class="cc-dot cc-dot-sm ${dotTone}"></span>`
    el.className = `cc-3d-tag is-${agent.status}`
    el.setAttribute('aria-label', `${agent.name}（${agent.hostShort}）：${agent.taskLabel}`)
    el.innerHTML = `
      ${showBubble && bubbleText ? `<span class="cc-3d-bubble ${bubbleCls}">${escapeHtml(bubbleText)}</span>` : ''}
      <span class="cc-3d-pill">
        ${avatarHtml}
        <span>${escapeHtml(clipped)}</span>
        <span class="cc-mono cc-office-host">${escapeHtml(agent.hostShort)}</span>
      </span>
    `
  }

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  /**
   * Instantiate a real rigged Kenney CC0 animated character with AnimationMixer + Selection Halo + Amber Beacon
   * @param {any} agent
   * @param {number} modelIdx
   */
  function createRiggedAgentEntity(agent, modelIdx) {
    if (!charactersReady) return null
    const gltf = loadedCharacters[modelIdx] || loadedCharacters.find(Boolean)
    if (!gltf?.scene) return null

    const root = new THREE.Group()
    addContactShadow(root, contactShadowTex, 0, 0, 0.85, 0.85, 0.46)

    // Selection / Attention ground halo ring
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide
    })
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.48, 36), haloMat)
    halo.rotation.x = -Math.PI / 2
    halo.position.y = 0.075
    root.add(halo)

    // Properly clone SkinnedMesh skeleton with SkeletonUtils.clone!
    const cloned = SkeletonUtils.clone(gltf.scene)
    const modelWrap = prepareGlbModel(cloned, 1.26, 0)
    root.add(modelWrap)

    // Build AnimationMixer & indexed clip actions
    const mixer = new THREE.AnimationMixer(cloned)
    /** @type {Record<string, THREE.AnimationAction>} */
    const actions = {}
    for (const clip of gltf.animations || []) {
      actions[clip.name] = mixer.clipAction(clip)
    }

    // Floating 3D Golden Beacon (visible when attention)
    const beaconGroup = new THREE.Group()
    beaconGroup.position.y = 1.66
    const beaconDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13, 0),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.9,
        roughness: 0.2
      })
    )
    const beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.016, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.78 })
    )
    beaconRing.rotation.x = Math.PI / 2.2
    beaconGroup.add(beaconDiamond, beaconRing)
    beaconGroup.visible = false
    root.add(beaconGroup)

    return {
      root,
      modelWrap,
      mixer,
      actions,
      activeClip: null,
      beacon: beaconGroup,
      haloMat
    }
  }

  function playAnimation(ent, clipName, timeScale = 1) {
    const m = ent.mesh
    if (!m.actions) return
    const targetName = m.actions[clipName] ? clipName : m.actions.idle ? 'idle' : Object.keys(m.actions)[0]
    if (!targetName) return
    const nextAction = m.actions[targetName]
    if (m.activeClip === targetName) {
      nextAction.timeScale = reducedMotion ? 0 : timeScale
      return
    }
    if (m.activeClip && m.actions[m.activeClip]) {
      m.actions[m.activeClip].fadeOut(0.22)
    }
    nextAction.reset()
    nextAction.timeScale = reducedMotion ? 0 : timeScale
    nextAction.fadeIn(0.22).play()
    m.activeClip = targetName
  }

  /**
   * Synchronize live Orca snapshot agents into the 3D scene
   * @param {{ agents: any[], onlineNodes: number }} payload
   */
  function sync(payload) {
    if (destroyed) return
    latestSyncPayload = payload
    const list = Array.isArray(payload?.agents) ? payload.agents.slice(0, 11) : []
    const onlineNodes = payload?.onlineNodes ?? 1

    rackLeds.forEach((ledMat, idx) => {
      const lit = idx < onlineNodes
      ledMat.color.setHex(lit ? 0x22c55e : 0x475569)
      ledMat.emissive.setHex(lit ? 0x22c55e : 0x000000)
      ledMat.emissiveIntensity = lit ? 1.35 : 0
    })

    const nextIds = new Set(list.map((a) => a.id))
    for (const [id, ent] of entities.entries()) {
      if (!nextIds.has(id)) {
        roomGroup.remove(ent.mesh.root)
        ent.labelEl.remove()
        entities.delete(id)
      }
    }

    let deskCursor = 0
    let reviewCursor = 0
    let sofaCursor = 0
    let loungeCursor = 0
    const deskActiveState = DESK_SLOTS.map(() => ({ active: false, gpu: false }))

    for (let i = 0; i < list.length; i++) {
      const ag = list[i]
      let targetX = 6.1
      let targetZ = 1.2
      let targetFacing = 0
      let deskIdx = -1
      let seated = false

      if (ag.status === 'working' && deskCursor < DESK_SLOTS.length) {
        deskIdx = deskCursor++
        const slot = DESK_SLOTS[deskIdx]
        targetX = slot.chairX
        targetZ = slot.chairZ
        targetFacing = slot.facing
        seated = true
        deskActiveState[deskIdx] = { active: true, gpu: isRemoteGpuEnv(ag.name, ag.environment) }
      } else if (ag.status === 'attention' && reviewCursor < REVIEW_SLOTS.length) {
        const rSlot = REVIEW_SLOTS[reviewCursor++]
        targetX = rSlot.x
        targetZ = rSlot.z
        targetFacing = rSlot.facing
      } else if (ag.status === 'paused' && sofaCursor < SOFA_SLOTS.length) {
        const sSlot = SOFA_SLOTS[sofaCursor++]
        targetX = sSlot.x
        targetZ = sSlot.z
        targetFacing = sSlot.facing
        seated = true
      } else {
        const wp = LOUNGE_WAYPOINTS[(loungeCursor++ + hashName(ag.name)) % LOUNGE_WAYPOINTS.length]
        targetX = wp.x
        targetZ = wp.z
        targetFacing = 0.25
      }

      let ent = entities.get(ag.id)
      if (!ent) {
        if (!charactersReady) continue
        const modelIdx = pickUniqueCharacterIndex(ag)
        const mesh = createRiggedAgentEntity(ag, modelIdx)
        if (!mesh) continue
        mesh.root.position.set(targetX, 0.055, targetZ)
        mesh.root.rotation.y = targetFacing
        mesh.root.userData.agentId = ag.id
        roomGroup.add(mesh.root)

        const labelEl = createNameplateEl(ag)
        ent = {
          id: ag.id,
          modelIdx,
          data: ag,
          mesh,
          labelEl,
          target: new THREE.Vector3(targetX, 0.055, targetZ),
          targetFacing,
          deskIdx,
          seated,
          wanderTimer: 2.5 + (i % 4) * 1.4,
          phase: (i * 1.3) % (Math.PI * 2)
        }
        entities.set(ag.id, ent)
      } else {
        const statusChanged = ent.data.status !== ag.status
        ent.data = ag
        ent.deskIdx = deskIdx
        ent.seated = seated
        if (statusChanged || ag.status !== 'idle') {
          ent.target.set(targetX, 0.055, targetZ)
          ent.targetFacing = targetFacing
        }
      }
      updateNameplateContent(ent.labelEl, ag)
    }

    deskUnits.forEach((unit, idx) => {
      const info = deskActiveState[idx]
      unit.gpuGroup.visible = info.gpu
      unit.screenMat.emissiveIntensity = info.active ? (nightMode ? 0.85 : 0.42) : 0.05
      unit.screenGlow.intensity = info.active ? (nightMode ? 2.4 : 0.55) : 0
      unit.screenCtrl.draw(info.active, info.active ? 1.5 + idx * 0.7 : 0)
    })

    rebuildHandoffArcs(payload?.workflowEdges)
  }

  function applyLightingTheme(isNight) {
    nightMode = isNight
    scene.background = isNight ? nightBackdropTex : dayBackdropTex
    scene.environment = isNight ? nightEnvRT.texture : dayEnvRT.texture
    renderer.toneMappingExposure = isNight ? 1.12 : 0.98

    floorMat.map = isNight ? darkFloorTex : lightFloorTex
    floorMat.needsUpdate = true
    skyPlaneMat.map = isNight ? nightSkyTex : daySkyTex
    skyPlaneMat.needsUpdate = true
    brandMat.map = isNight ? nightBrandTex : dayBrandTex
    brandMat.emissiveMap = isNight ? nightBrandTex : dayBrandTex
    brandMat.emissiveIntensity = isNight ? 0.48 : 0.12
    brandMat.needsUpdate = true

    plinthMat.color.setHex(isNight ? 0x1a1f34 : 0xbba894)
    wallMat.color.setHex(isNight ? 0x1e2438 : 0xede5d9)
    reviewRug.material = isNight ? reviewRugNightMat : reviewRugDayMat
    loungeRug.material = isNight ? loungeRugNightMat : loungeRugDayMat
    pendantShadeMat.emissiveIntensity = isNight ? 1.65 : 0.3
    floorLampBulbMat.emissiveIntensity = isNight ? 2.1 : 0.35

    for (const p of sunPatches) p.visible = !isNight

    hemiLight.intensity = isNight ? 0.55 : 0.78
    hemiLight.color.setHex(isNight ? 0x8da6ff : 0xfff8ee)
    hemiLight.groundColor.setHex(isNight ? 0x1a1d2e : 0xc4ab8f)

    sunLight.intensity = isNight ? 0.65 : 1.45
    sunLight.color.setHex(isNight ? 0x88a8ff : 0xfff0d4)

    loungeLampLight.intensity = isNight ? 3.8 : 0.42
    cafeLampLight.intensity = isNight ? 2.9 : 0.32
    deskAmbientLight.intensity = isNight ? 0.95 : 0.0

    for (const unit of deskUnits) {
      const isLit = unit.screenGlow.intensity > 0
      unit.screenGlow.intensity = isLit ? (isNight ? 2.4 : 0.55) : 0
      unit.screenMat.emissiveIntensity = isLit ? (isNight ? 0.8 : 0.36) : 0.05
    }
  }

  applyLightingTheme(nightMode)

  function setCameraPreset(name) {
    const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.overview
    camState.goalTheta = p.theta
    camState.goalPhi = p.phi
    camState.goalZoom = p.zoom
    camState.goalTarget.set(p.target[0], p.target[1], p.target[2])
  }

  // Pointer Orbit + Raycast Click/Hover
  const raycaster = new THREE.Raycaster()
  const pointerNdc = new THREE.Vector2()
  let dragging = false
  let pointerMoved = false
  let downX = 0
  let downY = 0
  let lastX = 0
  let lastY = 0

  const findHitAgentId = (clientX, clientY) => {
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointerNdc, camera)
    const roots = Array.from(entities.values()).map((e) => e.mesh.root)
    const hits = raycaster.intersectObjects(roots, true)
    if (hits.length === 0) return null
    let obj = hits[0].object
    while (obj) {
      if (obj.userData && obj.userData.agentId) return obj.userData.agentId
      obj = obj.parent
    }
    return null
  }

  const onPointerDown = (e) => {
    if (e.button !== 0) return
    dragging = true
    pointerMoved = false
    downX = lastX = e.clientX
    downY = lastY = e.clientY
    renderer.domElement.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e) => {
    if (dragging) {
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      lastX = e.clientX
      lastY = e.clientY
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4) pointerMoved = true
      camState.goalTheta -= dx * 0.0075
      camState.goalPhi = Math.max(0.5, Math.min(1.25, camState.goalPhi - dy * 0.006))
      return
    }
    const hitId = findHitAgentId(e.clientX, e.clientY)
    if (hitId !== hoveredId) {
      hoveredId = hitId
      renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab'
      if (onHoverAgent) {
        const ent = hitId ? entities.get(hitId) : null
        onHoverAgent(ent ? ent.data : null)
      }
    }
  }

  const onPointerUp = (e) => {
    if (!dragging) return
    dragging = false
    try {
      renderer.domElement.releasePointerCapture(e.pointerId)
    } catch {
      // Ignore
    }
    if (!pointerMoved) {
      const hitId = findHitAgentId(e.clientX, e.clientY)
      if (hitId) {
        const ent = entities.get(hitId)
        if (ent) onSelectAgent(ent.data)
      }
    }
  }

  const onWheel = (e) => {
    e.preventDefault()
    camState.goalZoom = Math.max(0.72, Math.min(2.6, camState.goalZoom - e.deltaY * 0.0014))
  }

  renderer.domElement.style.cursor = 'grab'
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false })

  const resize = () => {
    if (destroyed) return
    const w = Math.max(300, container.clientWidth)
    const h = Math.max(260, container.clientHeight)
    const aspect = w / h
    const halfH = BASE_FRUSTUM * 0.54
    camera.left = -halfH * aspect
    camera.right = halfH * aspect
    camera.top = halfH
    camera.bottom = -halfH
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
  }
  const ro = new ResizeObserver(resize)
  ro.observe(container)
  resize()

  let rafId = 0
  let lastTime = performance.now()
  let screenAccum = 0
  const projVec = new THREE.Vector3()
  const ORBIT_DIST = 34

  const tick = (now) => {
    if (destroyed) return
    rafId = requestAnimationFrame(tick)
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now
    const t = now * 0.001

    const damp = 1 - Math.exp(-8 * dt)
    camState.theta += (camState.goalTheta - camState.theta) * damp
    camState.phi += (camState.goalPhi - camState.phi) * damp
    camState.zoom += (camState.goalZoom - camState.zoom) * damp
    camState.target.lerp(camState.goalTarget, damp)

    const sinPhi = Math.sin(camState.phi)
    camera.position.set(
      camState.target.x + ORBIT_DIST * sinPhi * Math.sin(camState.theta),
      camState.target.y + ORBIT_DIST * Math.cos(camState.phi),
      camState.target.z + ORBIT_DIST * sinPhi * Math.cos(camState.theta)
    )
    camera.zoom = camState.zoom
    camera.updateProjectionMatrix()
    camera.lookAt(camState.target)

    if (!reducedMotion && studioCatRoot) {
      studioCatRoot.scale.y = 1 + Math.sin(t * 2.4) * 0.03
    }

    screenAccum += dt
    if (!reducedMotion && screenAccum >= 0.16) {
      screenAccum = 0
      for (const ent of entities.values()) {
        if (ent.deskIdx >= 0 && ent.data.status === 'working') {
          deskUnits[ent.deskIdx].screenCtrl.draw(true, t)
        }
      }
    }

    const viewW = container.clientWidth
    const viewH = container.clientHeight

    for (const ent of entities.values()) {
      const m = ent.mesh
      const pos = m.root.position
      const dx = ent.target.x - pos.x
      const dz = ent.target.z - pos.z
      const dist = Math.hypot(dx, dz)

      if (!reducedMotion && ent.data.status === 'idle' && dist < 0.08) {
        ent.wanderTimer -= dt
        if (ent.wanderTimer <= 0) {
          ent.wanderTimer = 4.2 + Math.random() * 5.0
          const wp = LOUNGE_WAYPOINTS[Math.floor(Math.random() * LOUNGE_WAYPOINTS.length)]
          ent.target.set(wp.x + (Math.random() - 0.5) * 0.6, 0.055, wp.z + (Math.random() - 0.5) * 0.6)
        }
      }

      const isWalking = !reducedMotion && dist > 0.08
      if (isWalking) {
        const speed = ent.data.status === 'working' ? 2.4 : 1.15
        const step = Math.min(dist, speed * dt)
        pos.x += (dx / dist) * step
        pos.z += (dz / dist) * step
        const moveYaw = Math.atan2(dx, dz)
        m.root.rotation.y = lerpAngle(m.root.rotation.y, moveYaw, 10 * dt)
        m.modelWrap.position.y = 0
        playAnimation(ent, 'walk', 1.15)
        m.beacon.visible = false
      } else {
        m.root.rotation.y = lerpAngle(m.root.rotation.y, ent.targetFacing, 8 * dt)
        const st = ent.data.status
        if (st === 'working') {
          m.modelWrap.position.y = 0.22
          playAnimation(ent, 'sit', 0.85)
          m.beacon.visible = false
        } else if (st === 'attention') {
          m.modelWrap.position.y = 0
          playAnimation(ent, 'emote-yes', 1.0)
          m.beacon.visible = true
          m.beacon.position.y = 1.66 + (reducedMotion ? 0 : Math.sin(t * 4 + ent.phase) * 0.08)
          m.beacon.rotation.y = t * 2.0
        } else if (st === 'paused') {
          m.modelWrap.position.y = 0.26
          playAnimation(ent, 'sit', 0.35)
          m.beacon.visible = false
        } else {
          m.modelWrap.position.y = 0
          playAnimation(ent, 'idle', 0.9)
          m.beacon.visible = false
        }
      }

      if (m.mixer) {
        m.mixer.update(dt)
      }

      const isHover = hoveredId === ent.id
      m.haloMat.opacity = isHover ? 0.88 : ent.data.status === 'attention' ? 0.55 : 0
      m.haloMat.color.setHex(ent.data.status === 'attention' ? 0xf59e0b : 0x3b82f6)

      projVec.set(pos.x, ent.data.status === 'attention' ? 2.04 : ent.data.status === 'working' ? 1.54 : 1.6, pos.z)
      projVec.project(camera)
      const sx = (projVec.x * 0.5 + 0.5) * viewW
      const sy = (-projVec.y * 0.5 + 0.5) * viewH
      const inView = projVec.z < 1 && sx > -60 && sx < viewW + 60 && sy > -40 && sy < viewH + 40
      ent.labelEl.style.display = inView ? 'inline-flex' : 'none'
      if (inView) {
        ent.labelEl.style.transform = `translate(-50%, -100%) translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`
      }
    }

    // Update glowing 3D collaboration handoff arcs & traveling light orbs
    if (handoffArcs.length > 0) {
      const startV = new THREE.Vector3()
      const endV = new THREE.Vector3()
      const midV = new THREE.Vector3()
      const sampleV = new THREE.Vector3()
      for (const arc of handoffArcs) {
        const fromEnt = entities.get(arc.fromId)
        const toEnt = entities.get(arc.toId)
        if (!fromEnt || !toEnt) {
          arc.line.visible = false
          arc.orb.visible = false
          arc.halo.visible = false
          continue
        }
        arc.line.visible = true
        startV.copy(fromEnt.mesh.root.position).setY(1.38)
        endV.copy(toEnt.mesh.root.position).setY(1.38)
        const dist = startV.distanceTo(endV)
        midV.addVectors(startV, endV).multiplyScalar(0.5)
        midV.y = Math.min(3.8, 2.0 + dist * 0.24)
        const curve = new THREE.QuadraticBezierCurve3(startV, midV, endV)
        const posAttr = arc.line.geometry.getAttribute('position')
        const count = posAttr.count
        for (let k = 0; k < count; k++) {
          curve.getPoint(k / (count - 1), sampleV)
          posAttr.setXYZ(k, sampleV.x, sampleV.y, sampleV.z)
        }
        posAttr.needsUpdate = true

        if (reducedMotion) {
          arc.orb.visible = false
          arc.halo.visible = false
        } else {
          arc.orb.visible = true
          arc.halo.visible = true
          const u = (t * 0.42 + arc.phase) % 1
          curve.getPoint(u, sampleV)
          arc.orb.position.copy(sampleV)
          arc.halo.position.copy(sampleV)
          const pulse = 1 + Math.sin(t * 6 + arc.phase * 6) * 0.16
          arc.halo.scale.setScalar(pulse)
        }
      }
    }

    renderer.render(scene, camera)
  }

  rafId = requestAnimationFrame(tick)

  return {
    sync,
    setNightMode: applyLightingTheme,
    setCameraPreset,
    destroy() {
      if (destroyed) return
      destroyed = true
      cancelAnimationFrame(rafId)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('wheel', onWheel)
      for (const ent of entities.values()) ent.labelEl.remove()
      entities.clear()
      clearHandoffArcs()
      dayEnvRT.dispose()
      nightEnvRT.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (diff < -Math.PI) diff += Math.PI * 2
  return a + diff * Math.min(1, t)
}

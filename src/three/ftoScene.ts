import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  FACE_COLORS,
  FTOEngine,
  getMoveAxisAndAngle,
  isPointInMoveLayer,
  Move,
  STICKER_DEFS,
} from '../core/ftoEngine';

interface QueuedAnimation {
  move: Move;
  durationMs: number;
  onComplete?: () => void;
}

export class FTOScene {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;

  private rootGroup = new THREE.Group();
  private pivotGroup = new THREE.Group();
  private stickerMeshes: THREE.Mesh[] = [];

  private queue: QueuedAnimation[] = [];
  private activeAnim: {
    move: Move;
    axis: THREE.Vector3;
    targetAngle: number;
    elapsed: number;
    duration: number;
    meshes: THREE.Mesh[];
    onComplete?: () => void;
  } | null = null;

  private lastTime = performance.now();

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    const w = container.clientWidth || 600;
    const h = container.clientHeight || 500;

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    // Ángulo estilo agarre frontal (corner-in-front: U arriba, F abajo, L/R lados)
    this.camera.position.set(0, 1.55, 3.65);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 6.5;

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.78));
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.7);
    dir1.position.set(4, 6, 5);
    this.scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.35);
    dir2.position.set(-4, -3, -4);
    this.scene.add(dir2);

    this.scene.add(this.rootGroup);
    this.rootGroup.add(this.pivotGroup);

    this.buildOctahedron();

    window.addEventListener('resize', this.handleResize);
    this.animate();
  }

  private buildOctahedron(): void {
    const coreGeom = new THREE.BufferGeometry();
    const coreVerts: number[] = [];
    for (const s of STICKER_DEFS) {
      for (const v of s.vertices) {
        coreVerts.push(v.x * 0.96, v.y * 0.96, v.z * 0.96);
      }
    }
    coreGeom.setAttribute('position', new THREE.Float32BufferAttribute(coreVerts, 3));
    coreGeom.computeVertexNormals();
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.65,
      metalness: 0.1,
    });
    this.rootGroup.add(new THREE.Mesh(coreGeom, coreMat));

    for (const s of STICKER_DEFS) {
      const shrink = 0.87;
      const lift = 0.015;
      const positions: number[] = [];
      for (const v of s.vertices) {
        const px = s.centroid.x + (v.x - s.centroid.x) * shrink + s.normal.x * lift;
        const py = s.centroid.y + (v.y - s.centroid.y) * shrink + s.normal.y * lift;
        const pz = s.centroid.z + (v.z - s.centroid.z) * shrink + s.normal.z * lift;
        positions.push(px, py, pz);
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geom.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        color: FACE_COLORS[s.face],
        roughness: 0.32,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.userData = {
        stickerId: s.id,
        centroid: { x: s.centroid.x, y: s.centroid.y, z: s.centroid.z },
      };
      this.rootGroup.add(mesh);
      this.stickerMeshes.push(mesh);
    }
  }

  public syncFromEngine(engine: FTOEngine): void {
    this.cancelAnimations();
    const state = engine.getState();
    for (let i = 0; i < 72; i++) {
      const mat = this.stickerMeshes[i].material as THREE.MeshStandardMaterial;
      mat.color.set(FACE_COLORS[state[i]]);
    }
  }

  public cancelAnimations(): void {
    if (this.activeAnim) {
      for (const m of this.activeAnim.meshes) {
        this.rootGroup.attach(m);
        m.position.set(0, 0, 0);
        m.rotation.set(0, 0, 0);
        m.scale.set(1, 1, 1);
      }
      this.pivotGroup.rotation.set(0, 0, 0);
      this.activeAnim = null;
    }
    this.queue = [];
  }

  public animateMove(move: Move, engine: FTOEngine, durationMs = 240, onComplete?: () => void): void {
    this.queue.push({
      move,
      durationMs,
      onComplete: () => {
        engine.applyMove(move);
        this.syncColorsOnly(engine);
        onComplete?.();
      },
    });
  }

  private syncColorsOnly(engine: FTOEngine): void {
    const state = engine.getState();
    for (let i = 0; i < 72; i++) {
      const mat = this.stickerMeshes[i].material as THREE.MeshStandardMaterial;
      mat.color.set(FACE_COLORS[state[i]]);
    }
  }

  public isAnimating(): boolean {
    return this.activeAnim !== null || this.queue.length > 0;
  }

  private startNextAnimation(): void {
    if (this.activeAnim || this.queue.length === 0) return;
    const item = this.queue.shift()!;
    const { axis: rawAxis, angleRad } = getMoveAxisAndAngle(item.move);
    const axis = new THREE.Vector3(rawAxis.x, rawAxis.y, rawAxis.z).normalize();
    const targetAngle = angleRad;

    const layerMeshes: THREE.Mesh[] = [];
    for (const mesh of this.stickerMeshes) {
      const c = mesh.userData.centroid as { x: number; y: number; z: number };
      if (isPointInMoveLayer(c, item.move.face, item.move.layer)) {
        layerMeshes.push(mesh);
        this.pivotGroup.attach(mesh);
      }
    }

    this.activeAnim = {
      move: item.move,
      axis,
      targetAngle,
      elapsed: 0,
      duration: item.durationMs,
      meshes: layerMeshes,
      onComplete: item.onComplete,
    };
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = now - this.lastTime;
    this.lastTime = now;

    this.startNextAnimation();

    if (this.activeAnim) {
      this.activeAnim.elapsed += dt;
      const t = Math.min(1, this.activeAnim.elapsed / this.activeAnim.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.pivotGroup.setRotationFromAxisAngle(
        this.activeAnim.axis,
        this.activeAnim.targetAngle * eased
      );

      if (t >= 1) {
        const cb = this.activeAnim.onComplete;
        for (const m of this.activeAnim.meshes) {
          this.rootGroup.attach(m);
          m.position.set(0, 0, 0);
          m.rotation.set(0, 0, 0);
          m.scale.set(1, 1, 1);
        }
        this.pivotGroup.rotation.set(0, 0, 0);
        this.activeAnim = null;
        cb?.();
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || 600;
    const h = this.container.clientHeight || 500;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };
}
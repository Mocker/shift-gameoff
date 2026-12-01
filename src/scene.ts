import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ActiveGate, REDLINE_MAX, REDLINE_MIN, SECTORS, SectorPalette } from './types';

interface GateVisual {
  group: THREE.Group;
  pillarsMat: THREE.MeshStandardMaterial;
  beamMat: THREE.MeshBasicMaterial;
  signMat: THREE.SpriteMaterial;
  kind: ActiveGate['kind'];
  targetGear: number;
  lastSatisfied: boolean | null;
}

interface Spark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface TireTrail {
  mesh: THREE.Mesh;
  z: number;
  life: number;
  maxLife: number;
}

export interface SceneUpdateParams {
  dt: number;
  elapsed: number;
  speedKmh: number;
  gear: number;
  rpm: number;
  heat: number;
  curveTarget: number;
  boostPulse: number; // 0..1
  driftPulse: number; // 0..1
  damageFlash: number; // 0..1
  phaseActive: boolean;
  rivalGapMeters: number;
  sectorIndex: number;
  gates: ActiveGate[];
  playing: boolean;
  countdown: boolean;
}

export class HighwayScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;

  private readonly roadMesh: THREE.Mesh;
  private readonly roadBasePos: Float32Array;
  private readonly roadTexture: THREE.CanvasTexture;

  private readonly gridMesh: THREE.Mesh;
  private readonly gridBasePos: Float32Array;
  private readonly gridTexture: THREE.CanvasTexture;

  private readonly skyMesh: THREE.Mesh;
  private readonly pylons: { group: THREE.Group; z: number }[] = [];
  private readonly pylonMat: THREE.MeshStandardMaterial;
  private readonly skylineSlots: {
    group: THREE.Group;
    towerGroup: THREE.Group;
    natureGroup: THREE.Group;
    side: number;
    baseOffsetX: number;
    offsetX: number;
    z: number;
    seed: number;
  }[] = [];
  private readonly skylineTrimMat: THREE.MeshBasicMaterial;
  private readonly natureWireMat: THREE.MeshBasicMaterial;

  private readonly carGroup: THREE.Group;
  private readonly rivalGroup: THREE.Group;
  private readonly rivalBodyMat: THREE.MeshBasicMaterial;
  private readonly shiftLights: THREE.MeshBasicMaterial[] = [];
  private readonly flameLeft: THREE.Mesh;
  private readonly flameRight: THREE.Mesh;
  private readonly underglowMat: THREE.MeshBasicMaterial;
  private readonly tailLightMat: THREE.MeshBasicMaterial;

  private readonly speedLines: THREE.LineSegments;
  private readonly speedLineMat: THREE.LineBasicMaterial;

  private readonly gateVisuals = new Map<number, GateVisual>();
  private readonly sparks: Spark[] = [];
  private readonly tireTrails: TireTrail[] = [];
  private readonly sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.75);
  private readonly trailGeo = new THREE.PlaneGeometry(0.32, 3.2);

  private currentCurve = 0;
  private roadScroll = 0;
  private activeSector = 0;
  private cameraShake = 0;
  private wasPhaseActive = false;

  private readonly roadLength = 260;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    const initialSector = SECTORS[0];
    this.scene.background = new THREE.Color(initialSector.fog);
    this.scene.fog = new THREE.FogExp2(initialSector.fog, 0.0068);

    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 420);
    this.camera.position.set(0, 3.25, 7.6);
    this.camera.lookAt(0, 1.4, -40);

    // Post-processing bloom for true neon glow
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.56,
      0.42,
      0.36
    );
    this.composer.addPass(this.bloomPass);

    // Lighting
    const ambient = new THREE.AmbientLight(0x8866cc, 0.9);
    this.scene.add(ambient);

    const dirLight = new THREE.DirectionalLight(0xff77cc, 1.6);
    dirLight.position.set(0, 18, -40);
    this.scene.add(dirLight);

    const rearFill = new THREE.PointLight(0x00f0ff, 2.2, 24);
    rearFill.position.set(0, 3.5, 6);
    this.scene.add(rearFill);

    // Horizon sky backdrop
    this.skyMesh = this.createSkyBackdrop();
    this.scene.add(this.skyMesh);

    // Starfield
    this.scene.add(this.createStarfield());

    // Synthwave terrain grid
    this.gridTexture = this.createGridTexture(initialSector);
    const gridGeo = new THREE.PlaneGeometry(240, this.roadLength, 1, 52);
    gridGeo.rotateX(-Math.PI / 2);
    gridGeo.translate(0, -0.08, -this.roadLength / 2 + 16);
    this.gridBasePos = new Float32Array(gridGeo.attributes.position.array);
    const gridMat = new THREE.MeshBasicMaterial({
      map: this.gridTexture,
      transparent: true,
      opacity: 0.92,
    });
    this.gridMesh = new THREE.Mesh(gridGeo, gridMat);
    this.scene.add(this.gridMesh);

    // Curving neon highway ribbon
    this.roadTexture = this.createRoadTexture(initialSector);
    const roadGeo = new THREE.PlaneGeometry(13.5, this.roadLength, 1, 52);
    roadGeo.rotateX(-Math.PI / 2);
    roadGeo.translate(0, 0.0, -this.roadLength / 2 + 16);
    this.roadBasePos = new Float32Array(roadGeo.attributes.position.array);
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.roadTexture,
      roughness: 0.58,
      metalness: 0.35,
      emissive: new THREE.Color(0x120622),
      emissiveIntensity: 0.55,
    });
    this.roadMesh = new THREE.Mesh(roadGeo, roadMat);
    this.scene.add(this.roadMesh);

    // Roadside neon light pylons
    this.pylonMat = new THREE.MeshStandardMaterial({
      color: initialSector.accentB,
      emissive: new THREE.Color(initialSector.accentB),
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    this.initPylons();

    // Cyber-city & countryside procedural biome scenery
    this.skylineTrimMat = new THREE.MeshBasicMaterial({
      color: initialSector.accentA,
    });
    this.natureWireMat = new THREE.MeshBasicMaterial({
      color: initialSector.accentB,
      wireframe: true,
    });
    this.initSkyline();

    // Player cyber-coupe
    const carBundle = this.createCar();
    this.carGroup = carBundle.group;
    this.flameLeft = carBundle.flameLeft;
    this.flameRight = carBundle.flameRight;
    this.underglowMat = carBundle.underglowMat;
    this.tailLightMat = carBundle.tailLightMat;
    this.scene.add(this.carGroup);

    // 3D Rival Ghost Car ("THE PHANTOM")
    const rivalBundle = this.createRivalCar();
    this.rivalGroup = rivalBundle.group;
    this.rivalBodyMat = rivalBundle.bodyMat;
    this.rivalGroup.visible = false;
    this.scene.add(this.rivalGroup);

    this.trailGeo.rotateX(-Math.PI / 2);

    // High-speed radial lines
    const speedBundle = this.createSpeedLines();
    this.speedLines = speedBundle.lines;
    this.speedLineMat = speedBundle.mat;
    this.scene.add(this.speedLines);

    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  };

  private createSkyBackdrop(): THREE.Mesh {
    // Procedural fallback synthwave sunset while texture loads
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = 1024;
    fallbackCanvas.height = 512;
    const ctx = fallbackCanvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#070215');
    grad.addColorStop(0.55, '#1d083b');
    grad.addColorStop(0.85, '#68125b');
    grad.addColorStop(1, '#ff2a85');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    // Retro striped sun
    const sunGrad = ctx.createLinearGradient(0, 220, 0, 440);
    sunGrad.addColorStop(0, '#fff275');
    sunGrad.addColorStop(0.5, '#ff7b00');
    sunGrad.addColorStop(1, '#ff1e70');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(512, 355, 115, 0, Math.PI * 2);
    ctx.fill();

    // Horizontal slices on sun
    ctx.fillStyle = '#1d083b';
    for (let y = 355; y < 470; y += 16) {
      ctx.fillRect(380, y, 264, 5);
    }

    const fallbackTex = new THREE.CanvasTexture(fallbackCanvas);
    fallbackTex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshBasicMaterial({
      map: fallbackTex,
      fog: false,
      depthWrite: false,
    });

    // Load AI-generated synthwave skybox if present
    const loader = new THREE.TextureLoader();
    loader.load(
      './assets/sky-horizon.jpg',
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        mat.map = tex;
        mat.needsUpdate = true;
      },
      undefined,
      () => {
        // Keep clean procedural fallback
      }
    );

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(780, 320), mat);
    mesh.position.set(0, 96, -265);
    return mesh;
  }

  private createStarfield(): THREE.Points {
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 320;
      positions[i * 3 + 1] = 16 + Math.random() * 120;
      positions[i * 3 + 2] = -60 - Math.random() * 200;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.9,
      transparent: true,
      opacity: 0.75,
      fog: false,
    });
    return new THREE.Points(geo, mat);
  }

  private createRoadTexture(palette: SectorPalette): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0d0718';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle asphalt sheen lines
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let x = 40; x < 472; x += 24) {
      ctx.fillRect(x, 0, 2, 512);
    }

    // Glowing neon shoulder rails
    ctx.fillStyle = palette.roadEdge;
    ctx.fillRect(10, 0, 14, 512);
    ctx.fillRect(488, 0, 14, 512);

    // Inner accent stripe
    ctx.fillStyle = palette.roadGrid;
    ctx.fillRect(32, 0, 4, 512);
    ctx.fillRect(476, 0, 4, 512);

    // Dashed lane dividers
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    for (let y = 0; y < 512; y += 128) {
      ctx.fillRect(172, y + 16, 6, 68);
      ctx.fillRect(334, y + 16, 6, 68);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createGridTexture(palette: SectorPalette): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#090314';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = palette.roadGrid;
    ctx.lineWidth = 4;
    const step = 64;
    for (let i = 0; i <= 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(18, 22);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private initPylons(): void {
    const count = 14;
    const spacing = this.roadLength / count;
    const postGeo = new THREE.BoxGeometry(0.32, 6.2, 0.32);
    const barGeo = new THREE.BoxGeometry(1.4, 0.22, 0.22);

    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const leftPost = new THREE.Mesh(postGeo, this.pylonMat);
      leftPost.position.set(-8.6, 3.1, 0);
      const rightPost = new THREE.Mesh(postGeo, this.pylonMat);
      rightPost.position.set(8.6, 3.1, 0);

      const leftCap = new THREE.Mesh(barGeo, this.pylonMat);
      leftCap.position.set(-7.9, 6.1, 0);
      const rightCap = new THREE.Mesh(barGeo, this.pylonMat);
      rightCap.position.set(7.9, 6.1, 0);

      group.add(leftPost, rightPost, leftCap, rightCap);
      const z = 10 - i * spacing;
      group.position.set(0, 0, z);
      this.scene.add(group);
      this.pylons.push({ group, z });
    }
  }

  private initSkyline(): void {
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x090518,
      roughness: 0.7,
      metalness: 0.3,
    });
    const hillMat = new THREE.MeshStandardMaterial({
      color: 0x0b061d,
      roughness: 0.9,
    });
    const count = 28;
    const spacing = this.roadLength / count;

    for (let i = 0; i < count; i++) {
      for (const side of [-1, 1]) {
        const group = new THREE.Group();

        // City skyscraper variant
        const towerGroup = new THREE.Group();
        const w = 5 + Math.random() * 8;
        const h = 14 + Math.random() * 40;
        const d = 6 + Math.random() * 7;

        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), towerMat);
        body.position.y = h / 2;
        towerGroup.add(body);

        const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.45, d + 0.2), this.skylineTrimMat);
        roof.position.y = h + 0.22;
        towerGroup.add(roof);

        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.28, h * 0.86, 0.28), this.skylineTrimMat);
        strip.position.set(-side * (w / 2 + 0.1), h * 0.5, d / 2);
        towerGroup.add(strip);

        // Countryside / Canyon variant (wireframe neon hill/mesa + synth-pine)
        const natureGroup = new THREE.Group();
        const hillR = 9 + Math.random() * 14;
        const hillH = 8 + Math.random() * 18;
        const hillCore = new THREE.Mesh(new THREE.ConeGeometry(hillR, hillH, 5), hillMat);
        hillCore.position.y = hillH / 2;
        const hillWire = new THREE.Mesh(new THREE.ConeGeometry(hillR + 0.15, hillH + 0.15, 5), this.natureWireMat);
        hillWire.position.y = hillH / 2;
        natureGroup.add(hillCore, hillWire);

        // Sleek glowing cyber-pine near the roadside edge of the hill
        const treeH = 5.5 + Math.random() * 5;
        const tree = new THREE.Mesh(new THREE.ConeGeometry(1.6, treeH, 4), this.natureWireMat);
        tree.position.set(-side * (hillR * 0.55), treeH / 2, 1.5);
        natureGroup.add(tree);

        group.add(towerGroup, natureGroup);

        const baseOffsetX = side * (20 + Math.random() * 46);
        const z = 8 - i * spacing - Math.random() * 6;
        const seed = Math.random();
        group.position.set(baseOffsetX, -0.1, z);
        this.scene.add(group);

        const slot = {
          group,
          towerGroup,
          natureGroup,
          side,
          baseOffsetX,
          offsetX: baseOffsetX,
          z,
          seed,
        };
        this.configureScenerySlot(slot, SECTORS[0]);
        this.skylineSlots.push(slot);
      }
    }
  }

  private configureScenerySlot(
    slot: HighwayScene['skylineSlots'][number],
    palette: SectorPalette
  ): void {
    const showTower = slot.seed < palette.buildingDensity;
    const showNature = !showTower && ((slot.seed * 7.3) % 1) < palette.treeDensity;

    slot.towerGroup.visible = showTower;
    slot.natureGroup.visible = showNature;

    if (showTower) {
      slot.towerGroup.scale.y = palette.buildingHeightScale * (0.75 + ((slot.seed * 3.7) % 0.55));
      // Pull megacity/downtown slightly tighter to the highway; push outskirts wider
      const spread = palette.biome === 'outskirts' ? 1.25 : palette.biome === 'megacity' ? 0.85 : 1.0;
      slot.offsetX = slot.baseOffsetX * spread;
    } else if (showNature) {
      const hillScale = palette.biome === 'canyon' ? 1.35 : 0.85;
      slot.natureGroup.scale.set(1, hillScale, 1);
      slot.offsetX = slot.baseOffsetX * 1.15;
    }
  }

  private createRivalCar(): { group: THREE.Group; bodyMat: THREE.MeshBasicMaterial } {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshBasicMaterial({
      color: 0xff2a85,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x260838,
      transparent: true,
      opacity: 0.55,
    });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.52, 4.3), coreMat);
    chassis.position.set(0, 0.55, 0);
    const wireChassis = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.56, 4.34), bodyMat);
    wireChassis.position.set(0, 0.55, 0);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.46, 1.85), bodyMat);
    cabin.position.set(0, 1.0, 0.1);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 0.4), bodyMat);
    wing.position.set(0, 1.32, 1.92);

    const tailBar = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 0.16, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff })
    );
    tailBar.position.set(0, 0.78, 2.18);

    // Floating PHANTOM badge above rival
    const tagCanvas = document.createElement('canvas');
    tagCanvas.width = 256;
    tagCanvas.height = 64;
    const ctx = tagCanvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(12, 3, 28, 0.82)';
    ctx.strokeStyle = '#ff2a85';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(10, 10, 236, 44, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff80c0';
    ctx.font = '900 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('👻 PHANTOM', 128, 33);
    const tagTex = new THREE.CanvasTexture(tagCanvas);
    tagTex.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, transparent: true }));
    tag.scale.set(4.2, 1.05, 1);
    tag.position.set(0, 2.65, 0);

    group.add(chassis, wireChassis, cabin, wing, tailBar, tag);
    return { group, bodyMat };
  }

  private createCar(): {
    group: THREE.Group;
    flameLeft: THREE.Mesh;
    flameRight: THREE.Mesh;
    underglowMat: THREE.MeshBasicMaterial;
    tailLightMat: THREE.MeshBasicMaterial;
  } {
    const group = new THREE.Group();

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x161228,
      metalness: 0.85,
      roughness: 0.2,
    });
    const trimMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x060b18,
      metalness: 0.95,
      roughness: 0.08,
      emissive: new THREE.Color(0x091a33),
      emissiveIntensity: 0.5,
    });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x0b0b12,
      roughness: 0.7,
    });

    // Main lower wedge body
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.52, 4.4), bodyMat);
    chassis.position.set(0, 0.55, 0);
    group.add(chassis);

    // Tapered hood
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.28, 1.8), bodyMat);
    hood.position.set(0, 0.78, -1.1);
    hood.rotation.x = 0.09;
    group.add(hood);

    // Cockpit canopy
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.48, 1.95), glassMat);
    cabin.position.set(0, 1.02, 0.12);
    group.add(cabin);

    // Wide rear fenders
    const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.34, 1.35), bodyMat);
    rearDeck.position.set(0, 0.82, 1.48);
    group.add(rearDeck);

    // Side neon trim strips
    const leftTrim = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 4.1), trimMat);
    leftTrim.position.set(-1.1, 0.42, 0);
    const rightTrim = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 4.1), trimMat);
    rightTrim.position.set(1.1, 0.42, 0);
    group.add(leftTrim, rightTrim);

    // Rear spoiler wing
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.09, 0.42), bodyMat);
    wingBlade.position.set(0, 1.34, 1.98);
    const wingLeft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.32), bodyMat);
    wingLeft.position.set(-0.92, 1.12, 1.95);
    const wingRight = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.32), bodyMat);
    wingRight.position.set(0.92, 1.12, 1.95);
    group.add(wingBlade, wingLeft, wingRight);

    // Full-width cyber LED tail light bar
    const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff1e6e });
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.08), tailLightMat);
    tailBar.position.set(0, 0.78, 2.21);
    group.add(tailBar);

    // Diegetic 7-segment RPM shift lights right on the rear wing!
    const ledGeo = new THREE.BoxGeometry(0.24, 0.09, 0.08);
    for (let i = 0; i < 7; i++) {
      const ledMat = new THREE.MeshBasicMaterial({ color: 0x1a1a2e });
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(-0.96 + i * 0.32, 1.35, 2.21);
      group.add(led);
      this.shiftLights.push(ledMat);
    }

    // Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.34, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelPositions: [number, number, number][] = [
      [-1.08, 0.38, -1.35],
      [1.08, 0.38, -1.35],
      [-1.12, 0.4, 1.35],
      [1.12, 0.4, 1.35],
    ];
    for (const [wx, wy, wz] of wheelPositions) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, wy, wz);
      group.add(w);
    }

    // Dual exhaust flame cones
    const flameGeo = new THREE.ConeGeometry(0.16, 1.35, 8);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.85,
    });
    const flameLeft = new THREE.Mesh(flameGeo, flameMat);
    flameLeft.position.set(-0.52, 0.42, 2.75);
    const flameRight = new THREE.Mesh(flameGeo, flameMat);
    flameRight.position.set(0.52, 0.42, 2.75);
    group.add(flameLeft, flameRight);

    // Road underglow
    const underglowMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    const underglow = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 5.2), underglowMat);
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.set(0, 0.04, 0.1);
    group.add(underglow);

    return { group, flameLeft, flameRight, underglowMat, tailLightMat };
  }

  private createSpeedLines(): { lines: THREE.LineSegments; mat: THREE.LineBasicMaterial } {
    const count = 48;
    const positions = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.2;
      const radius = 5.5 + Math.random() * 7.5;
      const x = Math.cos(angle) * radius;
      const y = 2.6 + Math.sin(angle) * (radius * 0.52);
      const z = -12 - Math.random() * 55;
      positions[i * 6 + 0] = x;
      positions[i * 6 + 1] = y;
      positions[i * 6 + 2] = z;
      positions[i * 6 + 3] = x;
      positions[i * 6 + 4] = y;
      positions[i * 6 + 5] = z + 9;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x80f8ff,
      transparent: true,
      opacity: 0.0,
    });
    return { lines: new THREE.LineSegments(geo, mat), mat };
  }

  private curveX(z: number): number {
    // z is negative ahead of the car (0 to -240)
    const dist = Math.max(0, -z);
    const t = dist / 180;
    return this.currentCurve * t * t * 38;
  }

  private createGateVisual(gate: ActiveGate): GateVisual {
    const group = new THREE.Group();
    const isDownshift = gate.kind === 'downshift';
    const isCoolant = gate.kind === 'coolant';

    const baseColor = isDownshift ? 0xff9d00 : isCoolant ? 0x00f0ff : 0xff2a85;
    const pillarsMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      emissive: new THREE.Color(baseColor),
      emissiveIntensity: 2.5,
      roughness: 0.2,
    });

    const pillarGeo = new THREE.BoxGeometry(0.65, 8.2, 0.65);
    const leftPillar = new THREE.Mesh(pillarGeo, pillarsMat);
    leftPillar.position.set(-7.1, 4.1, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, pillarsMat);
    rightPillar.position.set(7.1, 4.1, 0);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.75, 0.75), pillarsMat);
    topBar.position.set(0, 8.1, 0);

    // Translucent holographic laser curtain / plasma ring
    const beamMat = new THREE.MeshBasicMaterial({
      color: baseColor,
      transparent: true,
      opacity: isDownshift ? 0.28 : 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 7.6), beamMat);
    beam.position.set(0, 4.0, 0);

    // Crisp overhead floating sign sprite
    const signMat = new THREE.SpriteMaterial({
      map: this.createGateSignTexture(gate.kind, gate.targetGear, false),
      transparent: true,
      depthWrite: false,
    });
    const sign = new THREE.Sprite(signMat);
    sign.scale.set(11.5, 3.1, 1);
    sign.position.set(0, 6.2, 0.4);

    group.add(leftPillar, rightPillar, topBar, beam, sign);
    this.scene.add(group);

    return {
      group,
      pillarsMat,
      beamMat,
      signMat,
      kind: gate.kind,
      targetGear: gate.targetGear,
      lastSatisfied: null,
    };
  }

  private createGateSignTexture(kind: ActiveGate['kind'], targetGear: number, satisfied: boolean): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 140;
    const ctx = canvas.getContext('2d')!;

    ctx.clearRect(0, 0, 512, 140);

    const accent = satisfied
      ? '#00ff88'
      : kind === 'downshift'
      ? '#ffae00'
      : kind === 'coolant'
      ? '#00f0ff'
      : '#ff2a85';

    // Panel background
    ctx.fillStyle = 'rgba(10, 4, 22, 0.85)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(12, 12, 488, 116, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (kind === 'downshift') {
      ctx.font = '900 44px system-ui, -apple-system, sans-serif';
      ctx.fillText(satisfied ? `✓ GEAR ≤ ${targetGear} OK` : `▼ SHIFT TO GEAR ≤ ${targetGear}`, 256, 56);
      ctx.font = '700 24px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(satisfied ? 'DRIFT LOCKED' : 'TAP LEFT SHIFT (DOWNSHIFT)', 256, 102);
    } else if (kind === 'overdrive') {
      ctx.font = '900 44px system-ui, -apple-system, sans-serif';
      ctx.fillText(satisfied ? `⚡ OVERDRIVE READY` : `▲ GEAR ${targetGear}+ GATE`, 256, 56);
      ctx.font = '700 24px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(satisfied ? 'SMASH FOR BONUS!' : 'UPSHIFT FOR BONUS', 256, 102);
    } else {
      ctx.font = '900 44px system-ui, -apple-system, sans-serif';
      ctx.fillText('❄ COOLANT VENT', 256, 56);
      ctx.font = '700 24px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('ENGINE HEAT RESET', 256, 102);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public spawnBurst(colorHex: number, count: number, spread = 8): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * 2.2,
        0.5 + Math.random() * 1.4,
        1.2 + Math.random() * 1.2
      );
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * spread,
        1.5 + Math.random() * 5.5,
        8 + Math.random() * 16
      );
      this.scene.add(mesh);
      this.sparks.push({ mesh, vel, life: 0, maxLife: 0.45 + Math.random() * 0.35 });
    }
  }

  private spawnTireTrail(colorHex: number): void {
    for (const side of [-1.06, 1.06]) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.trailGeo, mat);
      mesh.position.set(side, 0.05, 1.65);
      this.scene.add(mesh);
      this.tireTrails.push({ mesh, z: 1.65, life: 0, maxLife: 0.42 });
    }
  }

  public triggerShake(amount: number): void {
    this.cameraShake = Math.max(this.cameraShake, amount);
  }

  private applySectorPalette(index: number): void {
    const palette = SECTORS[index % SECTORS.length];
    this.scene.background = new THREE.Color(palette.fog);
    this.scene.fog = new THREE.FogExp2(palette.fog, 0.0066);

    const nextRoadTex = this.createRoadTexture(palette);
    nextRoadTex.offset.y = this.roadTexture.offset.y;
    (this.roadMesh.material as THREE.MeshStandardMaterial).map = nextRoadTex;
    this.roadTexture.dispose();
    (this as unknown as { roadTexture: THREE.CanvasTexture }).roadTexture = nextRoadTex;

    const nextGridTex = this.createGridTexture(palette);
    nextGridTex.offset.y = this.gridTexture.offset.y;
    (this.gridMesh.material as THREE.MeshBasicMaterial).map = nextGridTex;
    this.gridTexture.dispose();
    (this as unknown as { gridTexture: THREE.CanvasTexture }).gridTexture = nextGridTex;

    this.pylonMat.color.setHex(palette.accentB);
    this.pylonMat.emissive.setHex(palette.accentB);
    this.skylineTrimMat.color.setHex(palette.accentA);
    this.natureWireMat.color.setHex(palette.accentB);
    this.underglowMat.color.setHex(palette.accentB);
  }

  public update(params: SceneUpdateParams): void {
    const {
      dt,
      elapsed,
      speedKmh,
      gear,
      rpm,
      heat,
      curveTarget,
      boostPulse,
      driftPulse,
      damageFlash,
      phaseActive,
      rivalGapMeters,
      sectorIndex,
      gates,
      playing,
      countdown,
    } = params;

    if (sectorIndex !== this.activeSector) {
      this.activeSector = sectorIndex;
      this.applySectorPalette(sectorIndex);
    }

    // Hyper-Phase visual dimension shift!
    if (phaseActive !== this.wasPhaseActive) {
      this.wasPhaseActive = phaseActive;
      (this.gridMesh.material as THREE.MeshBasicMaterial).wireframe = phaseActive;
      if (phaseActive) {
        this.scene.fog = new THREE.FogExp2(0x1f0542, 0.0052);
        this.bloomPass.strength = 0.85;
        this.pylonMat.color.setHex(0xffe600);
        this.pylonMat.emissive.setHex(0xffe600);
        this.skylineTrimMat.color.setHex(0x00ffe5);
      } else {
        this.bloomPass.strength = 0.56;
        this.applySectorPalette(this.activeSector);
      }
    }

    // Smooth curve interpolation
    this.currentCurve += (curveTarget - this.currentCurve) * Math.min(1, dt * 2.4);

    // Scroll textures based on speed
    const worldSpeed = playing ? speedKmh * 0.24 : countdown ? 0 : 28;
    this.roadScroll += worldSpeed * dt;
    this.roadTexture.offset.y = (this.roadScroll * 0.055) % 1;
    this.gridTexture.offset.y = (this.roadScroll * 0.085) % 1;

    // Bend road & grid vertices dynamically for OutRun perspective
    this.deformRibbon(this.roadMesh.geometry as THREE.BufferGeometry, this.roadBasePos);
    this.deformRibbon(this.gridMesh.geometry as THREE.BufferGeometry, this.gridBasePos);

    // Move roadside pylons
    for (const p of this.pylons) {
      p.z += worldSpeed * dt;
      if (p.z > 16) {
        p.z -= this.roadLength;
      }
      p.group.position.x = this.curveX(p.z);
      p.group.position.z = p.z;
    }

    // Move outer biome scenery (smoothly transitions city <-> country as props recycle at the horizon!)
    const currentPalette = SECTORS[this.activeSector % SECTORS.length];
    for (const slot of this.skylineSlots) {
      slot.z += worldSpeed * dt;
      if (slot.z > 18) {
        slot.z -= this.roadLength;
        slot.seed = Math.random();
        this.configureScenerySlot(slot, currentPalette);
      }
      slot.group.position.x = this.curveX(slot.z) + slot.offsetX;
      slot.group.position.z = slot.z;
    }

    // Update 3D Rival Ghost Car ("THE PHANTOM")
    if (playing) {
      this.rivalGroup.visible = rivalGapMeters > -18 && rivalGapMeters < 220;
      const rz = -rivalGapMeters;
      this.rivalGroup.position.set(this.curveX(rz) + 3.15, Math.sin(elapsed * 9) * 0.08, rz);
      this.rivalGroup.rotation.y = -this.currentCurve * 0.14;
      this.rivalBodyMat.color.setHex(rivalGapMeters < 14 ? 0xffe600 : 0xff2a85);
    } else {
      this.rivalGroup.visible = false;
    }

    // Update car dynamics (suspension, drift lean, exhaust flames, diegetic shift lights)
    const targetYaw = -this.currentCurve * 0.16 + (driftPulse > 0.05 ? Math.sign(this.currentCurve || 1) * driftPulse * 0.32 : 0);
    const targetRoll = -this.currentCurve * 0.08 - driftPulse * 0.1;
    this.carGroup.rotation.y += (targetYaw - this.carGroup.rotation.y) * Math.min(1, dt * 10);
    this.carGroup.rotation.z += (targetRoll - this.carGroup.rotation.z) * Math.min(1, dt * 10);
    this.carGroup.rotation.x = boostPulse * 0.065 - driftPulse * 0.04;
    this.carGroup.position.y = Math.sin(elapsed * 26) * (0.012 + (speedKmh / 450) * 0.018);

    // Exhaust flames scale with RPM + boost
    const flameScale = playing ? 0.55 + rpm * 0.85 + boostPulse * 1.45 + Math.sin(elapsed * 65) * 0.18 : 0.35;
    this.flameLeft.scale.set(1, 1, flameScale);
    this.flameRight.scale.set(1, 1, flameScale);
    const flameMat = this.flameLeft.material as THREE.MeshBasicMaterial;
    flameMat.color.setHex(boostPulse > 0.2 ? 0xfff275 : gear >= 5 ? 0xff2a85 : 0x00f0ff);

    // Damage flash on taillights / underglow
    if (damageFlash > 0.05) {
      this.tailLightMat.color.setHex(0xffffff);
      this.underglowMat.color.setHex(0xff1e40);
    } else {
      this.tailLightMat.color.setHex(0xff1e6e);
      const pal = SECTORS[this.activeSector % SECTORS.length];
      this.underglowMat.color.setHex(boostPulse > 0.2 ? 0xfff275 : pal.accentB);
    }

    // Update diegetic 7-LED shift light bar on the car spoiler!
    const inRedline = rpm >= REDLINE_MIN && rpm <= REDLINE_MAX;
    const overheating = heat > 0.65 || rpm > 0.96;
    const blinkOn = Math.floor(elapsed * 18) % 2 === 0;
    for (let i = 0; i < this.shiftLights.length; i++) {
      const threshold = (i + 1) / this.shiftLights.length;
      const mat = this.shiftLights[i];
      if (overheating) {
        mat.color.setHex(blinkOn ? 0xff1133 : 0x33050a);
      } else if (inRedline) {
        mat.color.setHex(blinkOn ? 0xffe600 : 0xff2a85);
      } else if (rpm >= threshold * 0.95) {
        mat.color.setHex(i < 3 ? 0x00f0ff : i < 5 ? 0x00ff88 : 0xffae00);
      } else {
        mat.color.setHex(0x161224);
      }
    }

    // Drift sparks & glowing neon tire trails
    if (playing && driftPulse > 0.22) {
      if (Math.random() < 0.7) this.spawnBurst(0xffc400, 2, 5);
      this.spawnTireTrail(0xff9d00);
    } else if (playing && (boostPulse > 0.55 || phaseActive)) {
      this.spawnTireTrail(phaseActive ? 0xffe600 : 0x00f0ff);
    }

    // Update speed lines
    const speedIntensity = playing ? Math.max(0, (speedKmh - 210) / 210) : 0;
    this.speedLineMat.color.setHex(phaseActive ? 0xffe600 : 0x80f8ff);
    this.speedLineMat.opacity = Math.min(0.75, speedIntensity * 0.55 + boostPulse * 0.35 + (phaseActive ? 0.25 : 0));
    const linePos = this.speedLines.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < linePos.count; i += 2) {
      let z1 = linePos.getZ(i) + worldSpeed * 1.7 * dt;
      if (z1 > 8) z1 -= 65;
      linePos.setZ(i, z1);
      linePos.setZ(i + 1, z1 + 9);
    }
    linePos.needsUpdate = true;

    // Sync 3D Shift Gates
    this.syncGates(gates, gear, elapsed);

    // Update glowing tire trails
    for (let i = this.tireTrails.length - 1; i >= 0; i--) {
      const tr = this.tireTrails[i];
      tr.life += dt;
      if (tr.life >= tr.maxLife) {
        this.scene.remove(tr.mesh);
        (tr.mesh.material as THREE.Material).dispose();
        this.tireTrails.splice(i, 1);
        continue;
      }
      tr.z += worldSpeed * dt;
      tr.mesh.position.z = tr.z;
      (tr.mesh.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - tr.life / tr.maxLife);
    }

    // Update spark particles
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.sparks.splice(i, 1);
        continue;
      }
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      const t = 1 - s.life / s.maxLife;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = t;
      s.mesh.scale.setScalar(t);
    }

    // Dynamic camera FOV + slight chase sway + screen shake
    const targetFov = playing ? 62 + ((speedKmh - 80) / 360) * 20 + boostPulse * 8 : 58;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
    this.camera.updateProjectionMatrix();

    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);
    const shakeX = (Math.random() - 0.5) * this.cameraShake * 0.65;
    const shakeY = (Math.random() - 0.5) * this.cameraShake * 0.45;

    this.camera.position.x = -this.currentCurve * 0.55 + shakeX;
    this.camera.position.y = 3.2 - boostPulse * 0.18 + shakeY;
    this.camera.position.z = 7.5 + boostPulse * 0.4;
    this.camera.lookAt(this.currentCurve * 3.5, 1.45, -45);

    // Subtle parallax on skybox
    this.skyMesh.position.x = -this.currentCurve * 16;

    this.composer.render();
  }

  private deformRibbon(geo: THREE.BufferGeometry, basePos: Float32Array): void {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const bx = basePos[i];
      const bz = basePos[i + 2];
      arr[i] = bx + this.curveX(bz);
    }
    pos.needsUpdate = true;
  }

  private syncGates(gates: ActiveGate[], currentGear: number, elapsed: number): void {
    const activeIds = new Set<number>();

    for (const gate of gates) {
      activeIds.add(gate.id);
      let visual = this.gateVisuals.get(gate.id);
      if (!visual) {
        visual = this.createGateVisual(gate);
        this.gateVisuals.set(gate.id, visual);
      }

      const z = -gate.z;
      visual.group.position.set(this.curveX(z), 0, z);

      const satisfied =
        gate.kind === 'downshift'
          ? currentGear <= gate.targetGear
          : gate.kind === 'overdrive'
          ? currentGear >= gate.targetGear
          : true;

      if (visual.lastSatisfied !== satisfied) {
        visual.lastSatisfied = satisfied;
        const nextTex = this.createGateSignTexture(gate.kind, gate.targetGear, satisfied);
        visual.signMat.map?.dispose();
        visual.signMat.map = nextTex;
        visual.signMat.needsUpdate = true;
      }

      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 12);
      if (gate.kind === 'downshift') {
        const col = satisfied ? 0x00ff88 : 0xff9d00;
        visual.pillarsMat.color.setHex(col);
        visual.pillarsMat.emissive.setHex(col);
        visual.beamMat.color.setHex(col);
        visual.beamMat.opacity = satisfied ? 0.14 : 0.24 + pulse * 0.16;
      } else if (gate.kind === 'overdrive') {
        const col = satisfied ? 0xffe600 : 0xff2a85;
        visual.pillarsMat.color.setHex(col);
        visual.pillarsMat.emissive.setHex(col);
        visual.beamMat.color.setHex(col);
        visual.beamMat.opacity = satisfied ? 0.26 + pulse * 0.12 : 0.16;
      }
    }

    // Remove passed gates
    for (const [id, visual] of this.gateVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(visual.group);
        visual.signMat.map?.dispose();
        visual.signMat.dispose();
        visual.pillarsMat.dispose();
        visual.beamMat.dispose();
        this.gateVisuals.delete(id);
      }
    }
  }
}

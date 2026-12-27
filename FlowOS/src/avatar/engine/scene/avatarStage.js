/**
 * Inline WebView JS module: Grounded Studio Stage & Soft Contact Shadow.
 * Fixes the floating-character look with a subtle matte perspective floor disc,
 * a breathing/swaying ambient occlusion contact shadow at Box3.min.y, and bounce lighting.
 * Zero shadow-map GPU pass — silky smooth on mid-range Dimensity 6100.
 */
export const AVATAR_STAGE_JS = `
const createAvatarStage = ({ THREE, scene, cfg }) => {
  const stageCfg = (cfg && cfg.stage) || {
    floorRadius: 2.35, floorOpacity: 0.96, shadowRadiusX: 0.44, shadowRadiusZ: 0.34, shadowOpacity: 0.56, bounceIntensity: 0.48,
  };
  let group = null;
  let floorMesh = null;
  let shadowMesh = null;
  let bounceLight = null;
  let baseFloorY = 0;

  const makeRadialTexture = (stops) => {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([pos, color]) => grad.addColorStop(pos, color));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  };

  const ensureCreated = () => {
    if (group) return;
    group = new THREE.Group();

    const floorTex = makeRadialTexture([
      [0.0, "rgba(38, 56, 76, 0.92)"],
      [0.42, "rgba(22, 33, 48, 0.85)"],
      [0.75, "rgba(15, 21, 30, 0.42)"],
      [1.0, "rgba(13, 17, 23, 0.0)"],
    ]);
    const floorGeo = new THREE.CircleGeometry(stageCfg.floorRadius, 48);
    const floorMat = new THREE.MeshBasicMaterial({
      map: floorTex,
      transparent: true,
      opacity: stageCfg.floorOpacity,
      depthWrite: false,
    });
    floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    group.add(floorMesh);

    // Subtle crisp concentric horizon ring for depth cue
    const ringGeo = new THREE.RingGeometry(0.62, 0.645, 56);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.002;
    group.add(ringMesh);

    // Soft feathered ambient occlusion + contact shadow right beneath feet
    const shadowTex = makeRadialTexture([
      [0.0, "rgba(2, 6, 12, 0.88)"],
      [0.35, "rgba(3, 8, 16, 0.64)"],
      [0.70, "rgba(5, 10, 18, 0.22)"],
      [1.0, "rgba(5, 10, 18, 0.0)"],
    ]);
    const shadowGeo = new THREE.PlaneGeometry(stageCfg.shadowRadiusX * 2, stageCfg.shadowRadiusZ * 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: stageCfg.shadowOpacity,
      depthWrite: false,
    });
    shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.004;
    group.add(shadowMesh);

    // Ground bounce fill light matching cool studio floor
    bounceLight = new THREE.PointLight(0x38bdf8, stageCfg.bounceIntensity, 4.0, 1.8);
    bounceLight.position.set(0, 0.18, 0.65);
    group.add(bounceLight);

    scene.add(group);
  };

  const groundToVrm = (vrm) => {
    ensureCreated();
    try {
      vrm.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(vrm.scene);
      if (isFinite(box.min.y)) {
        baseFloorY = box.min.y;
        group.position.set((box.min.x + box.max.x) * 0.5, baseFloorY, (box.min.z + box.max.z) * 0.5);
      }
    } catch (_e) {}
  };

  const update = ({ hipsOffsetX = 0, heightOffset = 0 }) => {
    if (!shadowMesh) return;
    // Contact shadow follows weight sway & softens slightly when breathing/jumping upward
    shadowMesh.position.x = hipsOffsetX * 0.72;
    const lift = Math.max(0, heightOffset);
    const scale = Math.max(0.76, 1.0 - lift * 0.85);
    shadowMesh.scale.set(scale, scale, 1);
    shadowMesh.material.opacity = Math.max(0.24, stageCfg.shadowOpacity * (1.0 - lift * 1.4));
  };

  return { groundToVrm, update };
};
`;

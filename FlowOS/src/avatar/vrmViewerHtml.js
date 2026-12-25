import { IDLE_MOTION_ENGINE_JS } from "./engine/idleMotionEngine";
import { GESTURE_ENGINE_JS } from "./engine/gestureEngine";
import { LIP_SYNC_ENGINE_JS } from "./engine/lipSyncEngine";

/**
 * Generates self-contained HTML/CSS/JS for the 3D VRM avatar WebView.
 * Integrates modular idleMotionEngine, gestureEngine, and lipSyncEngine.
 */
export const buildVrmViewerHtml = (bgColor = "#0d1117") => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: ${bgColor};
      touch-action: none;
      -webkit-user-select: none;
      user-select: none;
    }
    canvas { display: block; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <script type="module">
    import * as THREE from "https://esm.sh/three@0.180.0";
    import { OrbitControls } from "https://esm.sh/three@0.180.0/examples/jsm/controls/OrbitControls.js";
    import { GLTFLoader } from "https://esm.sh/three@0.180.0/examples/jsm/loaders/GLTFLoader.js";
    import { VRMLoaderPlugin, VRMUtils } from "https://esm.sh/@pixiv/three-vrm@3.6.1?deps=three@0.180.0";

    const post = (type, payload = {}) => {
      try {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type, ...payload }));
        }
      } catch (_err) {}
    };

    // Forward WebView warnings/errors to Metro so nothing fails silently
    ["warn", "error"].forEach((level) => {
      const orig = console[level];
      console[level] = (...args) => {
        try {
          post("log", {
            level,
            message: args.map((a) => (typeof a === "string" ? a : (a && a.message) || String(a))).join(" "),
          });
        } catch (_e) {}
        if (typeof orig === "function") orig.apply(console, args);
      };
    });

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("${bgColor}");

    const camera = new THREE.PerspectiveCamera(34, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 25);
    const DEFAULT_CAM_POS = new THREE.Vector3(0, 0.85, 3.6);
    const DEFAULT_TARGET = new THREE.Vector3(0, 0.72, 0);
    camera.position.copy(DEFAULT_CAM_POS);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    document.body.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 0.9;
    controls.maxDistance = 6.0;
    controls.minPolarAngle = Math.PI * 0.25;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.update();

    const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, 1.45);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.55);
    keyLight.position.set(1.4, 2.4, 2.6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.75);
    rimLight.position.set(-1.6, 1.7, -2.0);
    scene.add(rimLight);

    const getBone = (vrm, name) => {
      try {
        return vrm.humanoid ? vrm.humanoid.getNormalizedBoneNode(name) : null;
      } catch (_e) {
        return null;
      }
    };

    ${IDLE_MOTION_ENGINE_JS}
    ${GESTURE_ENGINE_JS}
    ${LIP_SYNC_ENGINE_JS}

    const idleEngine = createIdleMotionEngine({ THREE, getBone });
    const gestureEngine = createGestureEngine();
    const lipSyncEngine = createLipSyncEngine();
    lipSyncEngine.setCueListener((cue) => {
      if (cue === "tilt") gestureEngine.trigger("tilt");
      else if (cue === "boost") gestureEngine.trigger("boost");
    });

    let currentVrm = null;
    let avatarMode = "idle";
    let baseCamPos = DEFAULT_CAM_POS.clone();
    let baseTarget = DEFAULT_TARGET.clone();
    let b64Chunks = [];
    let expectedChunks = 0;

    const frameCameraFullBody = (vrm) => {
      try {
        vrm.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(vrm.scene);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        if (!isFinite(size.y) || size.y < 0.2) throw new Error("Invalid VRM bounds");

        const fovDeg = 34;
        camera.fov = fovDeg;
        camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
        camera.updateProjectionMatrix();

        const fovRad = THREE.MathUtils.degToRad(fovDeg);
        const distH = (size.y * 0.5) / Math.tan(fovRad * 0.5) * 1.44;
        const distW = (size.x * 0.5) / (Math.tan(fovRad * 0.5) * Math.max(0.35, camera.aspect)) * 1.35;
        const distance = Math.max(distH, distW);

        // Shift target slightly lower so full body clears both top badge & bottom controls
        const targetY = center.y - size.y * 0.055;
        baseTarget.set(center.x, targetY, center.z);
        baseCamPos.set(center.x, targetY + size.y * 0.04, center.z + distance);

        controls.maxDistance = Math.max(4.8, distance * 1.8);
        camera.position.copy(baseCamPos);
        controls.target.copy(baseTarget);
        controls.update();
      } catch (_err) {
        camera.position.copy(DEFAULT_CAM_POS);
        controls.target.copy(DEFAULT_TARGET);
        controls.update();
      }
    };

    const base64ToArrayBuffer = (base64) => {
      const binary = atob(base64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) bytes[i] = binary.charCodeAt(i);
      return bytes.buffer;
    };

    const loadVrmArrayBuffer = (arrayBuffer) => {
      post("status", { message: "Parsing 3D model…", progress: 88 });
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));

      loader.parse(
        arrayBuffer,
        "",
        (gltf) => {
          try {
            if (currentVrm) {
              scene.remove(currentVrm.scene);
              VRMUtils.deepDispose(currentVrm.scene);
              currentVrm = null;
            }
            const vrm = gltf.userData.vrm;
            if (!vrm) {
              post("error", { message: "Invalid VRM asset: userData.vrm missing." });
              return;
            }

            const metaVersion = vrm.meta ? String(vrm.meta.metaVersion || "0") : "0";
            if (metaVersion === "0") VRMUtils.rotateVRM0(vrm);
            else vrm.scene.rotation.y = 0;

            if (typeof VRMUtils.removeUnnecessaryVertices === "function") {
              VRMUtils.removeUnnecessaryVertices(gltf.scene);
            }
            vrm.scene.traverse((obj) => { obj.frustumCulled = false; });

            scene.add(vrm.scene);
            currentVrm = vrm;
            idleEngine.init(vrm);
            frameCameraFullBody(vrm);
            gestureEngine.trigger("wave");
            post("loaded", { message: "Avatar ready", progress: 100 });
          } catch (err) {
            post("error", { message: "Setup error: " + (err && err.message ? err.message : String(err)) });
          }
        },
        (err) => {
          post("error", { message: "GLTF parse error: " + (err && err.message ? err.message : String(err)) });
        }
      );
    };

    const dispatch = (msg) => {
      if (!msg || typeof msg !== "object") return;
      switch (msg.type) {
        case "state": {
          const next = String(msg.mode || "idle").toLowerCase();
          if (["idle", "listening", "thinking", "speaking"].includes(next)) {
            avatarMode = next;
          }
          break;
        }
        case "speech": {
          lipSyncEngine.setSpeaking(Boolean(msg.speaking), msg.amplitude);
          if (msg.cues && typeof msg.cues.energy === "number") {
            gestureEngine.setEnergy(msg.cues.energy);
          }
          if (msg.speaking) avatarMode = "speaking";
          else if (avatarMode === "speaking") avatarMode = "listening";
          break;
        }
        case "viseme": {
          lipSyncEngine.setTimeline(msg.timeline || []);
          if (msg.cues && typeof msg.cues.energy === "number") {
            gestureEngine.setEnergy(msg.cues.energy);
          }
          break;
        }
        case "emotion": {
          lipSyncEngine.setEmotion(msg.name, msg.weight);
          break;
        }
        case "gesture": {
          gestureEngine.trigger(msg.name);
          break;
        }
        default:
          break;
      }
    };

    window.FlowAvatar = {
      dispatch,
      beginChunkedVrmLoad(totalChunks) {
        b64Chunks = [];
        expectedChunks = Number(totalChunks) || 0;
        post("status", { message: "Receiving avatar data…", progress: 20 });
      },
      appendVrmChunk(chunk) {
        b64Chunks.push(chunk);
        if (expectedChunks > 0) {
          post("progress", { progress: Math.min(82, 20 + Math.round((b64Chunks.length / expectedChunks) * 62)) });
        }
      },
      finalizeChunkedVrmLoad() {
        try {
          const fullB64 = b64Chunks.join("");
          b64Chunks = [];
          post("status", { message: "Decoding model…", progress: 84 });
          setTimeout(() => {
            try {
              loadVrmArrayBuffer(base64ToArrayBuffer(fullB64));
            } catch (err) {
              post("error", { message: "Decode failed: " + (err && err.message ? err.message : String(err)) });
            }
          }, 30);
        } catch (err) {
          post("error", { message: "Finalize failed: " + (err && err.message ? err.message : String(err)) });
        }
      },
      setExpression: (name, value) => lipSyncEngine.setExpression(name, value),
      setLipSyncAmplitude: (amp) => lipSyncEngine.setAmplitude(amp),
      setTalkingState: (talking) => dispatch({ type: "speech", speaking: talking }),
      setEmotion: (emotion, weight) => dispatch({ type: "emotion", name: emotion, weight }),
      resetCamera() {
        if (currentVrm) frameCameraFullBody(currentVrm);
        else {
          camera.position.copy(baseCamPos);
          controls.target.copy(baseTarget);
          controls.update();
        }
      },
    };

    const clock = new THREE.Clock();
    const animate = () => {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;

      if (currentVrm) {
        const idle = idleEngine.update({
          vrm: currentVrm,
          dt,
          t,
          mode: avatarMode,
          exprTarget: lipSyncEngine.exprTarget,
        });
        gestureEngine.update({
          dt,
          t,
          mode: avatarMode,
          idle,
          isSpeaking: lipSyncEngine.getIsSpeaking(),
          exprTarget: lipSyncEngine.exprTarget,
        });
        lipSyncEngine.update({ vrm: currentVrm, dt, t });
        currentVrm.update(dt);
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    window.addEventListener("resize", () => {
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      if (currentVrm) frameCameraFullBody(currentVrm);
    });

    post("ready", { message: "Viewer initialized" });
  </script>
</body>
</html>`;

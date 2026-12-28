import { AVATAR_CONFIG_JS } from "./engine/scene/avatarConfig";
import { AVATAR_STAGE_JS } from "./engine/scene/avatarStage";
import { IDLE_MOTION_ENGINE_JS } from "./engine/scene/idleMotionEngine";
import { GESTURE_ENGINE_JS } from "./engine/scene/gestureEngine";
import { HAND_FINGER_RIG_JS } from "./engine/scene/handFingerRig";
import { LIP_SYNC_ENGINE_JS } from "./engine/lipsync/lipSyncEngine";
import { EMOTE_PHYSICS_JS } from "./emotes/emotePhysics";
import { EMOTE_CATALOG_META_JS } from "./emotes/emoteCatalog";
import { EMOTE_SAFETY_JS } from "./emotes/emoteSafety";
import { EMOTE_RUNNER_JS } from "./emotes/emoteRunner";

/**
 * Generates self-contained HTML/CSS/JS for the 3D VRM avatar WebView.
 * Wires avatarConfig, grounded avatarStage + contact shadow, confident idleMotionEngine,
 * dynamic prosody-driven gestureEngine, and rig-probing single-clock lipSyncEngine.
 */
export const buildVrmViewerHtml = (bgColor = "#0d1117") => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%; height: 100%; overflow: hidden;
      background: ${bgColor}; touch-action: none;
      -webkit-user-select: none; user-select: none;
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
    const DEFAULT_CAM_POS = new THREE.Vector3(0, 0.90, 3.5);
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
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.update();

    const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, 1.38);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
    keyLight.position.set(1.5, 2.5, 2.7);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-1.6, 1.8, -2.0);
    scene.add(rimLight);

    const getBone = (vrm, name) => {
      try {
        return vrm.humanoid ? vrm.humanoid.getNormalizedBoneNode(name) : null;
      } catch (_e) {
        return null;
      }
    };

    ${AVATAR_CONFIG_JS}
    ${AVATAR_STAGE_JS}
    ${IDLE_MOTION_ENGINE_JS}
    ${GESTURE_ENGINE_JS}
    ${HAND_FINGER_RIG_JS}
    ${LIP_SYNC_ENGINE_JS}
    ${EMOTE_PHYSICS_JS}
    ${EMOTE_CATALOG_META_JS}
    ${EMOTE_SAFETY_JS}
    ${EMOTE_RUNNER_JS}

    const avatarStage = createAvatarStage({ THREE, scene, cfg: AVATAR_CONFIG });
    const idleEngine = createIdleMotionEngine({ THREE, getBone, cfg: AVATAR_CONFIG });
    const gestureEngine = createGestureEngine({ cfg: AVATAR_CONFIG });
    const fingerRig = createHandFingerRig({ getBone });
    const lipSyncEngine = createLipSyncEngine({ cfg: AVATAR_CONFIG, post });
    const emotePhysics = createEmotePhysics();
    const emoteRunner = createEmoteRunner({ THREE, getBone, cfg: AVATAR_CONFIG, physics: emotePhysics, post });

    lipSyncEngine.setCueListener((cue) => {
      if (cue === "tilt") gestureEngine.trigger("tilt");
      else if (cue === "boost") gestureEngine.trigger("boost");
    });
    lipSyncEngine.setPeakListener((level) => gestureEngine.onEnergyPeak(level));

    let currentVrm = null;
    let avatarMode = "idle";
    let baseCamPos = DEFAULT_CAM_POS.clone();
    let baseTarget = DEFAULT_TARGET.clone();
    let camPreviewMode = false;
    let renderPaused = false;
    let morphNanWarned = false;
    let camZoomOffset = new THREE.Vector3();
    let camTargetShift = new THREE.Vector3();
    let camAppliedShift = new THREE.Vector3();
    let camAppliedZoom = new THREE.Vector3();
    let b64Chunks = [];
    let expectedChunks = 0;

    const VALID_MODES = [
      "idle", "listening", "thinking", "speaking",
      "action_running", "success", "error", "vision_looking", "urgent",
    ];

    const frameCameraFullBody = (vrm) => {
      try {
        vrm.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(vrm.scene);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        if (!isFinite(size.y) || size.y < 0.2) throw new Error("Invalid VRM bounds");

        camera.fov = 34;
        camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
        camera.updateProjectionMatrix();

        const fovRad = THREE.MathUtils.degToRad(34);
        const distH = (size.y * 0.5) / Math.tan(fovRad * 0.5) * 1.44;
        const distW = (size.x * 0.5) / (Math.tan(fovRad * 0.5) * Math.max(0.35, camera.aspect)) * 1.35;
        const distance = Math.max(distH, distW);

        // Slight elevated hero horizon so the grounded floor & contact shadow read cleanly
        const targetY = center.y - size.y * 0.065;
        baseTarget.set(center.x, targetY, center.z);
        baseCamPos.set(center.x, targetY + size.y * 0.09, center.z + distance);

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
            vrm.scene.traverse((obj) => {
              obj.frustumCulled = false;
              if (obj.isMesh && obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                if (mats.some((m) => m && /Face_00_SKIN|EyeWhite|EyeIris/i.test(m.name || ""))) obj.renderOrder = 0;
                else if (mats.some((m) => m && /Hair/i.test(m.name || ""))) obj.renderOrder = 1;
              }
            });
            // Keep VRM lookAt disabled/neutral facing front (never fights eye gaze or snaps backward)
            if (vrm.lookAt) vrm.lookAt.target = null;

            scene.add(vrm.scene);
            currentVrm = vrm;
            const initInfo = idleEngine.init(vrm);
            fingerRig.init(vrm);
            emoteRunner.init(vrm, initInfo && initInfo.armDirSign);
            lipSyncEngine.probeRig(vrm);
            avatarStage.groundToVrm(vrm);
            frameCameraFullBody(vrm);
            gestureEngine.trigger("wave", 0.9);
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
          if (VALID_MODES.includes(next)) avatarMode = next;
          break;
        }
        case "prepare": {
          lipSyncEngine.prepare(msg);
          if (msg.energy) gestureEngine.setEnergy(msg.energy);
          break;
        }
        case "extend": {
          lipSyncEngine.extend(msg);
          break;
        }
        case "start": {
          lipSyncEngine.start(msg);
          if (msg.energy) gestureEngine.setEnergy(msg.energy);
          avatarMode = "speaking";
          break;
        }
        case "anchor": {
          lipSyncEngine.anchor(msg.positionMs);
          break;
        }
        case "stop": {
          lipSyncEngine.stop(false);
          if (avatarMode === "speaking") avatarMode = "listening";
          break;
        }
        case "barge_in": {
          lipSyncEngine.stop(true);
          avatarMode = "urgent";
          setTimeout(() => { if (avatarMode === "urgent") avatarMode = "listening"; }, 550);
          break;
        }
        case "emotion": {
          lipSyncEngine.setEmotion(msg.name, msg.weight);
          break;
        }
        case "gesture": {
          gestureEngine.trigger(msg.name, msg.intensity || 1.0);
          break;
        }
        case "PLAY_EMOTE": {
          emoteRunner.play(msg.emoteId || msg.name, msg.opts || {});
          break;
        }
        case "STOP_EMOTE": {
          emoteRunner.stop();
          break;
        }
        case "SET_AVATAR_PREFS": {
          emoteRunner.setPrefs(msg.prefs || {});
          break;
        }
        case "SET_CAMERA_PREVIEW_MODE": {
          camPreviewMode = Boolean(msg.active);
          break;
        }
        case "SET_RENDER_PAUSED": {
          renderPaused = Boolean(msg.paused);
          break;
        }
        case "renderRate": {
          const fps = Number(msg.fps);
          if (Number.isFinite(fps)) {
            targetFps = fps <= 0 ? 0 : Math.max(1, Math.min(60, fps));
          }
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
      setTalkingState: (talking) => dispatch({ type: talking ? "start" : "stop" }),
      setEmotion: (emotion, weight) => dispatch({ type: "emotion", name: emotion, weight }),
      playEmote: (emoteId, opts) => dispatch({ type: "PLAY_EMOTE", emoteId, opts }),
      stopEmote: () => dispatch({ type: "STOP_EMOTE" }),
      setAvatarPrefs: (prefs) => dispatch({ type: "SET_AVATAR_PREFS", prefs }),
      setCameraPreviewMode: (active) => dispatch({ type: "SET_CAMERA_PREVIEW_MODE", active }),
      setRenderPaused: (paused) => dispatch({ type: "SET_RENDER_PAUSED", paused }),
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
    let targetFps = 30;
    let lastRenderTs = 0;
    const animate = (nowTs) => {
      requestAnimationFrame(animate);
      if (renderPaused) { clock.getDelta(); return; }
      const effectiveFps = emoteRunner.isPhysicsActive() ? Math.max(targetFps, 45) : emoteRunner.isActive() ? Math.max(targetFps, 30) : targetFps;
      if (effectiveFps <= 0) { clock.getDelta(); return; }
      const minInterval = 1000 / effectiveFps;
      if (lastRenderTs > 0 && nowTs - lastRenderTs < minInterval) return;
      lastRenderTs = nowTs;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;

      if (currentVrm) {
        const idle = idleEngine.update({
          vrm: currentVrm,
          dt,
          t,
          mode: avatarMode,
          exprTarget: lipSyncEngine.exprTarget,
          hasBlinkLR: lipSyncEngine.getHasBlinkLR(),
          blinkLocks: emoteRunner.getBlinkLocks(),
        });
        const gRes = gestureEngine.update({
          dt,
          t,
          mode: emoteRunner.isActive() ? "idle" : avatarMode,
          idle,
          isSpeaking: lipSyncEngine.getIsSpeaking(),
          exprTarget: lipSyncEngine.exprTarget,
        });
        fingerRig.update({
          dt,
          t,
          mode: avatarMode,
          speechPulse: gestureEngine.getSpeechPulse(),
          idleBones: idle.bones,
          armDirSign: idle.armDirSign,
        });
        const eRes = emoteRunner.update({
          vrm: currentVrm,
          dt,
          t,
          mode: avatarMode,
          isSpeaking: lipSyncEngine.getIsSpeaking(),
          exprTarget: lipSyncEngine.exprTarget,
        });
        lipSyncEngine.update({ vrm: currentVrm, dt, t });
        avatarStage.update({
          hipsOffsetX: idle.hipsOffsetX || 0,
          heightOffset: (eRes && eRes.active ? eRes.hipsYOffset : (gRes && gRes.hipsYOffset)) || 0,
        });
        currentVrm.update(dt);
        currentVrm.scene.traverse((obj) => {
          if (obj.isMesh && obj.morphTargetInfluences) {
            for (let mi = 0; mi < obj.morphTargetInfluences.length; mi += 1) {
              const mv = obj.morphTargetInfluences[mi];
              if (!Number.isFinite(mv)) {
                obj.morphTargetInfluences[mi] = 0;
                if (!morphNanWarned) {
                  morphNanWarned = true;
                  post("log", { level: "warn", message: "[AvatarDiag] sanitized_nan=morph:" + (obj.name || "mesh") + ":" + mi });
                }
              }
            }
          }
        });
      }

      // Smooth camera framing shift for Emotes tray (upper ~60% clear) & generous stunt pullback
      const isStunt = emoteRunner.isPhysicsActive();
      const targetShiftY = (camPreviewMode ? -0.34 : 0) + (isStunt ? 0.24 : 0);
      const targetZoomZ = (camPreviewMode ? 0.68 : 0) + (isStunt ? 1.18 : 0);
      const camAlpha = Math.min(1, dt * 6.5);
      camTargetShift.set(0, targetShiftY, 0);
      camZoomOffset.set(0, camPreviewMode ? 0.04 : 0, targetZoomZ);
      const prevShiftY = camAppliedShift.y;
      const prevZoomY = camAppliedZoom.y;
      const prevZoomZ = camAppliedZoom.z;
      camAppliedShift.lerp(camTargetShift, camAlpha);
      camAppliedZoom.lerp(camZoomOffset, camAlpha);
      controls.target.y += camAppliedShift.y - prevShiftY;
      camera.position.y += camAppliedZoom.y - prevZoomY;
      camera.position.z += camAppliedZoom.z - prevZoomZ;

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

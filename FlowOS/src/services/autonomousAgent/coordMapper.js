/**
 * Single authoritative coordinate mapper (pure JS, zero RN deps, unit-testable).
 * Maps norm_1000 (0..1000), image_px (imgWidth x imgHeight), norm_01, or screen_px
 * directly into exact physical screen px using captureFrameAndTree() geometry
 * with zero double-scaling or status-bar/cutout Y drift.
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export const normalizeGeometry = (geo = {}) => {
  const sw = Math.max(1, Math.round(Number(geo.screenWidth || geo.width || 1080) || 1080));
  const sh = Math.max(1, Math.round(Number(geo.screenHeight || geo.height || 2400) || 2400));
  const iw = Math.max(0, Math.round(Number(geo.imgWidth || geo.frameWidth || 0) || 0));
  const ih = Math.max(0, Math.round(Number(geo.imgHeight || geo.frameHeight || 0) || 0));
  return {
    screenWidth: sw,
    screenHeight: sh,
    imgWidth: iw > 0 ? iw : sw,
    imgHeight: ih > 0 ? ih : sh,
    statusBarTop: Math.max(0, Math.round(Number(geo.statusBarTop ?? geo.insets?.top ?? 0) || 0)),
    navBarBottom: Math.max(0, Math.round(Number(geo.navBarBottom ?? geo.insets?.bottom ?? 0) || 0)),
    cutoutTop: Math.max(0, Math.round(Number(geo.cutoutTop ?? 0) || 0)),
    cutoutLeft: Math.max(0, Math.round(Number(geo.cutoutLeft ?? 0) || 0)),
    cutoutRight: Math.max(0, Math.round(Number(geo.cutoutRight ?? 0) || 0)),
    cutoutBottom: Math.max(0, Math.round(Number(geo.cutoutBottom ?? 0) || 0)),
    croppedToInsets: Boolean(geo.croppedToInsets),
  };
};

export const mapPointToScreenPx = ({ x, y, coordSpace = "norm_1000", geometry = {} } = {}) => {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
  const g = normalizeGeometry(geometry);
  const sw = g.screenWidth;
  const sh = g.screenHeight;

  if (coordSpace === "screen_px") {
    return { x: clamp(Math.round(nx), 0, sw - 1), y: clamp(Math.round(ny), 0, sh - 1), source: "screen_px" };
  }
  if (coordSpace === "image_px") {
    const offX = g.croppedToInsets ? g.cutoutLeft : 0;
    const offY = g.croppedToInsets ? Math.max(g.statusBarTop, g.cutoutTop) : 0;
    const spanW = g.croppedToInsets ? Math.max(1, sw - g.cutoutLeft - g.cutoutRight) : sw;
    const spanH = g.croppedToInsets ? Math.max(1, sh - offY - g.navBarBottom - g.cutoutBottom) : sh;
    return {
      x: clamp(Math.round(offX + (nx / Math.max(1, g.imgWidth)) * spanW), 0, sw - 1),
      y: clamp(Math.round(offY + (ny / Math.max(1, g.imgHeight)) * spanH), 0, sh - 1),
      source: "image_px",
    };
  }
  if (coordSpace === "norm_01") {
    return {
      x: clamp(Math.round(clamp(nx, 0, 1) * sw), 0, sw - 1),
      y: clamp(Math.round(clamp(ny, 0, 1) * sh), 0, sh - 1),
      source: "norm_01",
    };
  }
  return {
    x: clamp(Math.round((clamp(nx, 0, 1000) / 1000) * sw), 0, sw - 1),
    y: clamp(Math.round((clamp(ny, 0, 1000) / 1000) * sh), 0, sh - 1),
    source: "norm_1000",
  };
};

export const pixelToNorm1000 = (px, py, geometry = {}) => {
  const g = normalizeGeometry(geometry);
  return {
    x: clamp(Math.round((Number(px) / g.screenWidth) * 1000), 0, 1000),
    y: clamp(Math.round((Number(py) / g.screenHeight) * 1000), 0, 1000),
  };
};

const resolveSingleMarkOrXY = (ref = {}, nodeMap = {}, geometry = {}) => {
  const g = normalizeGeometry(geometry);
  const id = ref?.markId ?? ref?.nodeId ?? null;
  if (id !== null && id !== undefined && nodeMap?.[id]) {
    const node = nodeMap[id];
    if (Number.isFinite(Number(node.cx)) && Number.isFinite(Number(node.cy))) {
      return {
        x: clamp(Math.round(Number(node.cx)), 0, g.screenWidth - 1),
        y: clamp(Math.round(Number(node.cy)), 0, g.screenHeight - 1),
        source: "mark_exact",
        markId: Number(id),
        node,
      };
    }
  }
  const space = ref?.coordSpace || "norm_1000";
  const pt = mapPointToScreenPx({ x: ref?.x, y: ref?.y, coordSpace: space, geometry: g });
  return pt ? { ...pt, node: null } : null;
};

/** Resolves single target, batch multi_tap points, and drag from/to points cleanly. */
export const resolveStepTargets = (step = {}, nodeMap = {}, geometry = {}) => {
  const g = normalizeGeometry(geometry);
  const primary = resolveSingleMarkOrXY(
    { markId: step?.markId ?? step?.nodeId, x: step?.x, y: step?.y, coordSpace: step?.coordSpace },
    nodeMap,
    g
  );

  const batchPoints = [];
  if (Array.isArray(step?.markIds) && step.markIds.length > 0) {
    for (const mid of step.markIds) {
      const p = resolveSingleMarkOrXY({ markId: mid }, nodeMap, g);
      if (p) batchPoints.push(p);
    }
  } else if (Array.isArray(step?.points) && step.points.length > 0) {
    for (const pt of step.points) {
      const p = resolveSingleMarkOrXY(pt, nodeMap, g);
      if (p) batchPoints.push(p);
    }
  }

  const dragFrom = step?.from ? resolveSingleMarkOrXY(step.from, nodeMap, g) : null;
  const dragTo = step?.to ? resolveSingleMarkOrXY(step.to, nodeMap, g) : null;

  return { primary, batchPoints, dragFrom, dragTo, geometry: g };
};

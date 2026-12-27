const SESSION_TTL_MS = 10 * 60 * 1000; // 10 minutes idle expiry
const MAX_UNDO = 5;

let lastResults = [];
let lastTargetFile = null;
let undoStack = [];
let updatedAt = 0;

const checkExpiry = () => {
  if (updatedAt && Date.now() - updatedAt > SESSION_TTL_MS) {
    lastResults = [];
    lastTargetFile = null;
    undoStack = [];
    updatedAt = 0;
  }
};

const touch = () => {
  updatedAt = Date.now();
};

export const setLastResults = (items = []) => {
  lastResults = Array.isArray(items) ? items.slice(0, 12) : [];
  if (lastResults.length === 1) lastTargetFile = lastResults[0];
  touch();
};

export const getLastResults = () => {
  checkExpiry();
  return [...lastResults];
};

export const pickResultByIndex = (index1Based) => {
  checkExpiry();
  const idx = Number(index1Based) - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= lastResults.length) return null;
  lastTargetFile = lastResults[idx];
  touch();
  return lastTargetFile;
};

export const setLastTargetFile = (item) => {
  if (!item?.path) return;
  lastTargetFile = { ...item };
  touch();
};

export const getLastTargetFile = () => {
  checkExpiry();
  return lastTargetFile ? { ...lastTargetFile } : null;
};

export const pushUndoEntry = (entry) => {
  if (!entry?.type) return;
  checkExpiry();
  undoStack = [{ ...entry, ts: Date.now() }, ...undoStack].slice(0, MAX_UNDO);
  touch();
};

export const popUndoEntry = () => {
  checkExpiry();
  if (!undoStack.length) return null;
  const [head, ...rest] = undoStack;
  undoStack = rest;
  touch();
  return head;
};

export const peekUndoEntry = () => {
  checkExpiry();
  return undoStack[0] ? { ...undoStack[0] } : null;
};

export const clearFileSession = () => {
  lastResults = [];
  lastTargetFile = null;
  undoStack = [];
  updatedAt = 0;
};

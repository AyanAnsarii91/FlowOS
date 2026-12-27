/**
 * Concise deterministic offline Hinglish/English voice matcher for canonical FILE_ACTION.
 * Zero LLM / zero network calls.
 */
const ORDINAL_MAP = {
  first: 1, pehli: 1, pahli: 1, "1": 1, one: 1, ek: 1,
  second: 2, doosri: 2, dusri: 2, "2": 2, two: 2, do: 2,
  third: 3, teesri: 3, tisri: 3, "3": 3, three: 3, teen: 3,
  fourth: 4, chauthi: 4, "4": 4, four: 4,
  fifth: 5, paanchvi: 5, "5": 5, five: 5,
};

const FOLDER_WORDS = {
  downloads: "Downloads", download: "Downloads",
  documents: "Documents", document: "Documents",
  pictures: "Pictures", picture: "Pictures",
  dcim: "DCIM", music: "Music", movies: "Movies",
};

const parseOrdinal = (t) => {
  const m = t.match(/\b(?:number|no|file)?\s*(first|second|third|fourth|fifth|pehli|pahli|doosri|dusri|teesri|tisri|chauthi|paanchvi|[1-5])\b/i);
  if (!m) return null;
  return ORDINAL_MAP[m[1].toLowerCase()] || null;
};

const parseFolder = (t) => {
  for (const [k, v] of Object.entries(FOLDER_WORDS)) {
    if (new RegExp(`\\b${k}\\b`, "i").test(t)) return v;
  }
  return null;
};

export const matchOfflineFileIntent = (t = "") => {
  if (!t) return null;

  // Strict voice confirmation / cancel phrases (prevents loose noise triggers)
  if (/^(?:haan?\s+(?:delete|overwrite|confirm)\s*(?:karo|kar\s*do)?|confirm\s+(?:delete|overwrite|action)|yes\s+delete)$/.test(t)) {
    return { action: { type: "CONFIRM_ACTION", payload: {} }, reply: "Confirm kar raha hoon.", emotion: "focused" };
  }
  if (/^(?:nahi\s+cancel|cancel\s+delete|mat\s+delete\s+karo|nahi\s+mat\s+karo|don'?t\s+delete)$/.test(t)) {
    return { action: { type: "CANCEL_ACTION", payload: {} }, reply: "Theek hai, cancel kar diya.", emotion: "neutral" };
  }

  // Undo
  if (/\b(?:undo|wapas\s+karo|revert)\b/.test(t) && (/\b(?:file|rename|move|edit|last)\b/.test(t) || /^undo\s*(?:karo|kar\s*do)?$/.test(t))) {
    return { action: { type: "FILE_ACTION", payload: { op: "undo" } }, reply: "Last change undo kar raha hoon.", emotion: "focused" };
  }

  // Delete (always goes through confirmation!)
  const delMatch = t.match(/([a-z0-9_.-]+\.[a-z0-9]{1,8})\s+(?:delete|hatao|remove)\b/i) || t.match(/\bdelete\s+([a-z0-9_.-]+\.[a-z0-9]{1,8})/i);
  if (delMatch) {
    return { action: { type: "FILE_ACTION", payload: { op: "delete", source: delMatch[1] } }, reply: "Delete confirmation dikha raha hoon.", emotion: "curious" };
  }

  // Append / add text ("notes.txt mein add karo kal meeting hai")
  const addMatch = t.match(/([a-z0-9_.-]+\.[a-z0-9]{1,8})\s+(?:mein|me|in)\s+(?:add|likh|append)\s*(?:karo|kar\s*do)?\s+(.+)$/i);
  if (addMatch && addMatch[2]?.trim()) {
    return {
      action: { type: "FILE_ACTION", payload: { op: "append", source: addMatch[1], content: addMatch[2].trim() } },
      reply: `${addMatch[1]} mein add kar raha hoon.`,
      emotion: "focused",
    };
  }

  // Rename ("notes.txt ko todo.txt rename karo" OR "doosri file ko final rename karo")
  if (/\b(rename|naam\s+badl)\b/.test(t)) {
    const pairMatch = t.match(/([a-z0-9_.-]+\.[a-z0-9]{1,8})\s+(?:ko|to|as)\s+([a-z0-9_.-]+)\s+(?:rename|naam)/i);
    if (pairMatch) {
      return { action: { type: "FILE_ACTION", payload: { op: "rename", source: pairMatch[1], target: pairMatch[2] } }, reply: "Rename kar raha hoon.", emotion: "focused" };
    }
    const idx = parseOrdinal(t);
    const ordRename = t.match(/(?:ko|to|as)\s+([a-z0-9_.-]+)\s+(?:rename|naam)/i) || t.match(/rename\s+(?:to|as)\s+([a-z0-9_.-]+)/i);
    if (idx && ordRename) {
      return { action: { type: "FILE_ACTION", payload: { op: "rename", targetIndex: idx, target: ordRename[1] } }, reply: "Rename kar raha hoon.", emotion: "focused" };
    }
  }

  // Copy / Move ("ise Documents mein copy karo" or "file.txt copy karo Documents mein")
  if (/\b(copy|move|shift)\b/.test(t)) {
    const op = /\b(move|shift)\b/.test(t) ? "move" : "copy";
    const dest = parseFolder(t) || "Documents";
    const fileMatch = t.match(/([a-z0-9_.-]+\.[a-z0-9]{1,8})/);
    const idx = parseOrdinal(t);
    const payload = fileMatch
      ? { op, source: fileMatch[1], target: dest }
      : idx
        ? { op, targetIndex: idx, target: dest }
        : { op, source: "it", target: dest };
    return { action: { type: "FILE_ACTION", payload }, reply: `${dest} mein ${op} kar raha hoon.`, emotion: "focused" };
  }

  // Read ("notes.txt padho")
  const readMatch = t.match(/([a-z0-9_.-]+\.[a-z0-9]{1,8})\s+(?:padho|read|open|kholo)/i) || t.match(/\bread\s+([a-z0-9_.-]+\.[a-z0-9]{1,8})/i);
  if (readMatch) {
    return { action: { type: "FILE_ACTION", payload: { op: "read", source: readMatch[1] } }, reply: "File padh raha hoon.", emotion: "focused" };
  }

  // Size / stat ("file size batao" / "uska size bata")
  if (/\b(size|kitni\s+badi|info|details)\b/.test(t) && (/\b(file|uska|iska|size)\b/.test(t) || parseOrdinal(t))) {
    const idx = parseOrdinal(t);
    const f = t.match(/([a-z0-9_.-]+\.[a-z0-9]{1,8})/);
    return {
      action: { type: "FILE_ACTION", payload: f ? { op: "stat", source: f[1] } : idx ? { op: "stat", targetIndex: idx } : { op: "stat", source: "it" } },
      reply: "File details check kar raha hoon.",
      emotion: "focused",
    };
  }

  // List folder ("Downloads folder ki files dikhao")
  if (/\b(files?|folder|dikhao|list)\b/.test(t) && parseFolder(t)) {
    const folder = parseFolder(t);
    return { action: { type: "FILE_ACTION", payload: { op: "list", source: folder } }, reply: `${folder} scan kar raha hoon.`, emotion: "focused" };
  }

  // Search ("resume pdf search karo")
  const searchMatch = t.match(/^(.+?)\s+(?:search|dhoondho|dhundho|find)\s*(?:karo|kar\s*do)?$/i) || t.match(/^(?:search|find)\s+(?:file\s+)?(.+)$/i);
  if (searchMatch && !/\b(youtube|play\s*store|google|web)\b/.test(t)) {
    const q = searchMatch[1].replace(/\b(file|files|naam\s+ki)\b/gi, "").trim();
    if (q.length >= 2) {
      return { action: { type: "FILE_ACTION", payload: { op: "search", source: q } }, reply: `"${q}" dhoondh raha hoon.`, emotion: "focused" };
    }
  }

  // Select ordinal ("number 2" / "doosri wali")
  const selIdx = parseOrdinal(t);
  if (selIdx && /\b(number|no|wali|select|choose)\b/.test(t)) {
    return { action: { type: "FILE_ACTION", payload: { op: "select_index", targetIndex: selIdx } }, reply: `Number ${selIdx} select kar raha hoon.`, emotion: "focused" };
  }

  return null;
};

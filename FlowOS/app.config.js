const baseConfig = require("./app.json").expo;

const EAS_ACCOUNTS = {
  primary: {
    owner: "ayanansarii",
    projectId: "21aa1195-9564-45e4-8ac3-d8fc3be143c8",
  },
  backup: {
    owner: process.env.EAS_BACKUP_OWNER || "ayanansari01",
    projectId: process.env.EAS_BACKUP_PROJECT_ID || "f75941d7-9f4a-4204-b53b-b7a3f7a3d64f",
  },
};

module.exports = () => {
  const key = String(process.env.EAS_ACCOUNT || "backup").trim().toLowerCase();
  const selected = EAS_ACCOUNTS[key] || EAS_ACCOUNTS.backup;

  const extra = { ...(baseConfig.extra || {}) };
  if (selected.projectId) {
    extra.eas = { ...(extra.eas || {}), projectId: selected.projectId };
  } else {
    delete extra.eas;
  }

  const next = {
    ...baseConfig,
    ...(Object.keys(extra).length > 0 ? { extra } : {}),
  };

  if (selected.owner) {
    next.owner = selected.owner;
  } else {
    delete next.owner;
  }

  return next;
};

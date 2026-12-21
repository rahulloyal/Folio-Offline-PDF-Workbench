const fs = require('fs');
const path = require('path');

/**
 * Trims unused Chromium locale .pak files (keeping en-US and en-GB) to keep
 * the Windows PC installation & installer minimal while preserving full UI & PDF features.
 */
exports.default = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales');
  if (!fs.existsSync(localesDir)) return;
  const keep = new Set(['en-US.pak', 'en-GB.pak']);
  for (const file of fs.readdirSync(localesDir)) {
    if (!keep.has(file)) {
      fs.unlinkSync(path.join(localesDir, file));
    }
  }
};

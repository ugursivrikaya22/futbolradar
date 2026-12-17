"use strict";
/**
 * Vercel cron işlevi `data/` paketlemez (boyut). Betikler `require("../data/…")`
 * ile modül dosyasının yanındaki yolu arar (`/var/task/data`), oysa tohum
 * `/tmp` çalışma dizinindedir. Eksik `data/` ve `api/` isteklerini çalışma
 * dizinindeki kopyaya çevirir. Dosya duruyorsa normal çözümleme değişmez.
 */
const Module = require("module");
const fs = require("fs");
const path = require("path");

const workdir = process.env.FUTBOLRADAR_CRON_WORKDIR;
const bundleRoot = process.env.FUTBOLRADAR_BUNDLE_ROOT;
if (workdir && bundleRoot) {
  const original = Module._resolveFilename;
  Module._resolveFilename = function resolveCronPath(request, parent, isMain, options) {
    try {
      return original.call(this, request, parent, isMain, options);
    } catch (error) {
      if (!error || error.code !== "MODULE_NOT_FOUND" || !parent || !parent.filename || !request.startsWith(".")) throw error;
      const abs = path.resolve(path.dirname(parent.filename), request);
      const rel = path.relative(bundleRoot, abs);
      if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw error;
      const top = rel.split(path.sep)[0];
      if (top !== "data" && top !== "api") throw error;
      const alt = path.join(workdir, rel);
      if (!fs.existsSync(alt)) throw error;
      return original.call(this, alt, parent, isMain, options);
    }
  };
}

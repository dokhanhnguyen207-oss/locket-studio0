const http = require("http");

/* === STATELESS MULTI-USER & MOBILE PWA LAYER === */
const { AsyncLocalStorage: __ALS } = require("async_hooks");
const __crypto = require("crypto");
const __fs = require("fs");
const __path = require("path");
const __sessionStore = new __ALS();
const __sessionsMap = new Map();
const __sessionsDir = __path.join(__dirname, ".sessions");
if (!__fs.existsSync(__sessionsDir)) {
  try { __fs.mkdirSync(__sessionsDir, { recursive: true }); } catch (e) {}
}

function __parseCookies(cookieHeader) {
  const list = {};
  if (!cookieHeader) return list;
  cookieHeader.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      list[k] = decodeURIComponent(v);
    }
  });
  return list;
}

function __getOrCreateSession(req, res) {
  const cookies = __parseCookies(req.headers && req.headers.cookie);
  let sid = (req.headers && req.headers["x-locket-sid"]) || cookies.locket_sid || "";
  if (!/^[a-zA-Z0-9_-]{16,64}$/.test(sid)) {
    sid = __crypto.randomUUID ? __crypto.randomUUID() : __crypto.randomBytes(16).toString("hex");
    const cookieStr = `locket_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`;
    const prev = res.getHeader("Set-Cookie");
    if (!prev) res.setHeader("Set-Cookie", cookieStr);
    else if (Array.isArray(prev)) res.setHeader("Set-Cookie", [...prev, cookieStr]);
    else res.setHeader("Set-Cookie", [prev, cookieStr]);
  }
  let sess = __sessionsMap.get(sid);
  if (!sess) {
    sess = {
      id: sid,
      client: null,
      sessionFile: __path.join(__sessionsDir, `${sid}.json`),
      lastSyncedRaw: "",
      hadIncomingSession: false,
      lastActive: Date.now()
    };
    __sessionsMap.set(sid, sess);
  }
  sess.lastActive = Date.now();

  const incomingB64 = req.headers && req.headers["x-locket-session"];
  if (typeof incomingB64 === "string" && incomingB64.length > 0 && incomingB64.length < 32768) {
    try {
      const decoded = Buffer.from(incomingB64, "base64").toString("utf8");
      JSON.parse(decoded);
      sess.hadIncomingSession = true;
      if (decoded !== sess.lastSyncedRaw || !__fs.existsSync(sess.sessionFile)) {
        __fs.writeFileSync(sess.sessionFile, decoded, "utf8");
        sess.lastSyncedRaw = decoded;
      }
    } catch (e) {}
  } else {
    sess.hadIncomingSession = false;
  }

  let __headerInjected = false;
  const __syncSessionHeader = () => {
    if (__headerInjected || res.headersSent) return;
    __headerInjected = true;
    try {
      if (__fs.existsSync(sess.sessionFile)) {
        const latest = __fs.readFileSync(sess.sessionFile, "utf8");
        if (latest && latest !== sess.lastSyncedRaw) {
          sess.lastSyncedRaw = latest;
          res.setHeader("X-Locket-Session-Update", Buffer.from(latest, "utf8").toString("base64"));
        }
      } else if (sess.hadIncomingSession) {
        sess.lastSyncedRaw = "";
        res.setHeader("X-Locket-Session-Update", "CLEAR");
      }
    } catch (e) {}
  };
  const __origWriteHead = res.writeHead.bind(res);
  res.writeHead = function(...args) { __syncSessionHeader(); return __origWriteHead(...args); };
  const __origEnd = res.end.bind(res);
  res.end = function(...args) { __syncSessionHeader(); return __origEnd(...args); };

  return sess;
}

const __fallbackSession = {
  id: "default",
  client: null,
  sessionFile: __path.join(__sessionsDir, "default.json")
};

function __getSessionStore() {
  return __sessionStore.getStore() || __fallbackSession;
}

function __getCurrentClient() {
  return __getSessionStore().client;
}

async function __restoreSessionIfNeeded() {
  const __s = __getSessionStore();
  if (__s.client || !__fs.existsSync(__s.sessionFile)) return;
  try {
    
  } catch (e) {}
}

function __handlePwaAssets(req, res) {
  const urlPath = (req.url || "").split("?")[0];
  if (urlPath === "/manifest.json") {
    res.writeHead(200, { "Content-Type": "application/manifest+json; charset=utf-8" });
    res.end(JSON.stringify({
      name: "Locket Studio Web",
      short_name: "Locket Studio",
      start_url: "/",
      display: "standalone",
      background_color: "#0f172a",
      theme_color: "#0f172a",
      icons: [
        { src: "/icon.svg", sizes: "192x192", type: "image/svg+xml", purpose: "any maskable" },
        { src: "/icon.svg", sizes: "512x512", type: "image/svg+xml", purpose: "any maskable" }
      ]
    }));
    return true;
  }
  if (urlPath === "/icon.svg") {
    res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8" });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#ec4899"/></linearGradient></defs><rect width="512" height="512" rx="112" fill="url(#g)"/><path fill="#fff" d="M256 392c-10 0-19-4-26-10C156 314 112 272 112 214c0-46 36-82 82-82 26 0 50 12 62 31 12-19 36-31 62-31 46 0 82 36 82 82 0 58-44 100-118 168-7 6-16 10-26 10z"/></svg>');
    return true;
  }
  if (urlPath === "/sw.js") {
    res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Service-Worker-Allowed": "/" });
    res.end("self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim())); self.addEventListener('fetch', () => {});");
    return true;
  }
  return false;
}
/* === END STATELESS MULTI-USER LAYER === */
const fs = require("fs");
const os = require("os");
const path = require("path");
const sdk = require("./index.js");

const {
  LocketClient,
  NoteType,
  DeviceProfile,
  LocketError,
  AuthenticationError,
  LocketAPIError,
  StorageUploadError,
} = sdk;

const device = DeviceProfile
  ? new DeviceProfile({
      modelName: "iPhone 15 Pro Max",
      hardwareModel: "iPhone16,2",
      iosVersion: "18.1.0",
      appVersion: "2.68.0",
      buildNumber: "2523",
    })
  : undefined;

const client = new LocketClient({
  sessionPath: path.join(__dirname, "locket.js_session.json"),
  ...(device ? { device } : {}),
});

const framesDir = path.join(__dirname, "photobooth_frames");
if (!fs.existsSync(framesDir)) {
  fs.mkdirSync(framesDir, { recursive: true });
}

function formatErr(err) {
  if (AuthenticationError && err instanceof AuthenticationError) {
    return `Lỗi xác thực: ${err.message}`;
  }
  if (LocketAPIError && err instanceof LocketAPIError) {
    return `Lỗi API (HTTP ${err.statusCode || "?"}): ${err.message}`;
  }
  if (StorageUploadError && err instanceof StorageUploadError) {
    return `Lỗi tải file: ${err.message}`;
  }
  if (LocketError && err instanceof LocketError) {
    return `Lỗi SDK: ${err.message}`;
  }
  return err?.message || "Lỗi không xác định.";
}

function loadPresets() {
  try {
    const p = path.join(__dirname, "caption_presets.json");
    if (!fs.existsSync(p)) return [];
    const data = JSON.parse(fs.readFileSync(p, "utf8"));
    if (Array.isArray(data)) return data;
    if (data && typeof data === "object") {
      return Object.entries(data).map(([key, val]) =>
        typeof val === "object" && val !== null
          ? { key, ...val }
          : { key, text: String(val) }
      );
    }
  } catch (e) {}
  return [];
}

function readBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error("File vượt quá 25MB."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error("JSON không hợp lệ."));
      }
    });
    req.on("error", reject);
  });
}

function json(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => { const __reqSess = __getOrCreateSession(req, res); if (__handlePwaAssets(req, res)) return; return __sessionStore.run(__reqSess, async () => { await __restoreSessionIfNeeded();
  try {
    if (req.method === "GET" && req.url === "/") {
      const html = fs.readFileSync(path.join(__dirname, "ui.html"), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(html);
    }

    if (req.method === "GET" && req.url.startsWith("/frames/")) {
      const rawName = decodeURIComponent(req.url.replace("/frames/", ""));
      const fileName = path.basename(rawName);
      const filePath = path.join(framesDir, fileName);
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        return res.end("Frame Not Found");
      }
      const ext = path.extname(fileName).toLowerCase();
      const isJpg = ext === ".jpg" || ext === ".jpeg";
      const mime = isJpg ? "image/jpeg" : "image/png";
      res.writeHead(200, { "Content-Type": mime });
      return res.end(fs.readFileSync(filePath));
    }

    if (req.method === "GET" && req.url === "/api/booth-frames") {
      const files = fs
        .readdirSync(framesDir)
        .filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f))
        .sort()
        .reverse();
      const frames = files.map((file) => {
        const displayName = file
          .replace(/^\d+_/, "")
          .replace(/\.[^.]+$/, "")
          .replace(/_/g, " ");
        return {
          file,
          name: displayName || file,
          url: `/frames/${encodeURIComponent(file)}`,
        };
      });
      return json(res, 200, { ok: true, frames });
    }

    if (req.method === "POST" && req.url === "/api/booth-frames") {
      const { name, imageBase64 } = await readBody(req);
      if (!imageBase64) {
        return json(res, 400, { ok: false, error: "Thiếu tệp ảnh khung." });
      }
      const clean = imageBase64.replace(/^data:image\/\w+;base64,/, "");
      const safeName = (name || "Khung_Photobooth")
        .trim()
        .replace(/[\\/:*?"<>|]/g, "_")
        .replace(/\s+/g, "_");
      const fileName = `${Date.now()}_${safeName}.png`;
      fs.writeFileSync(
        path.join(framesDir, fileName),
        Buffer.from(clean, "base64")
      );
      return json(res, 200, { ok: true, file: fileName });
    }

    if (req.method === "POST" && req.url === "/api/booth-frames/delete") {
      const { file } = await readBody(req);
      if (file) {
        const target = path.join(framesDir, path.basename(file));
        if (fs.existsSync(target)) fs.unlinkSync(target);
      }
      return json(res, 200, { ok: true });
    }

    if (req.method === "GET" && req.url === "/api/status") {
      const noteTypes = Object.keys(NoteType || {});
      const presetsJson = loadPresets();
      const deviceInfo = {
        modelName: device?.modelName || "iPhone 15 Pro Max",
        iosVersion: device?.iosVersion || "18.1.0",
        appVersion: device?.appVersion || "2.68.0",
      };
      if (!client.isAuthenticated()) {
        return json(res, 200, {
          authenticated: false,
          noteTypes,
          presetsJson,
          deviceInfo,
        });
      }
      let profile = null; try { profile = await client.user.getProfile(); } catch (e) {}
      return json(res, 200, {
        authenticated: true,
        profile,
        uid: client.session?.uid || "",
        noteTypes,
        presetsJson,
        deviceInfo,
      });
    }

    if (req.method === "POST" && req.url === "/api/login") {
      const { email, password } = await readBody(req);
      await client.login(email, password);
      let profile = null; try { profile = await client.user.getProfile(); } catch (e) {}
      return json(res, 200, {
        ok: true,
        profile,
        uid: client.session?.uid || "",
      });
    }

    if (req.method === "POST" && req.url === "/api/refresh") {
      await client.session.refresh();
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && req.url === "/api/fetch-image") {
      const { url } = await readBody(req);
      if (!url) return json(res, 400, { ok: false, error: "Thiếu URL ảnh." });
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const type = r.headers.get("content-type") || "image/jpeg";
      const b64 = Buffer.from(await r.arrayBuffer()).toString("base64");
      return json(res, 200, { ok: true, dataUrl: `data:${type};base64,${b64}` });
    }

    if (req.method === "POST" && req.url === "/api/post") {
      let tempVideo = null;
      try {
        const {
          imageBase64,
          videoBase64,
          caption,
          icon,
          colors,
          noteTypeKey,
          isPrivate,
          recipients,
        } = await readBody(req);

        const hasRecip = Array.isArray(recipients) && recipients.length > 0;
        const payload = {
          isPrivate: Boolean(isPrivate),
          recipients: !isPrivate && hasRecip ? recipients : null,
        };

        if (videoBase64) {
          const cleanVid = videoBase64.replace(/^data:video\/\w+;base64,/, "");
          tempVideo = path.join(os.tmpdir(), `locket_${Date.now()}.mp4`);
          fs.writeFileSync(tempVideo, Buffer.from(cleanVid, "base64"));
          payload.video = tempVideo;
        } else if (imageBase64) {
          const cleanImg = imageBase64.replace(/^data:image\/\w+;base64,/, "");
          payload.image = Buffer.from(cleanImg, "base64");
        } else {
          return json(res, 400, {
            ok: false,
            error: "Vui lòng chọn ảnh hoặc video.",
          });
        }

        if (noteTypeKey && NoteType && NoteType[noteTypeKey]) {
          payload.noteType = NoteType[noteTypeKey];
        } else {
          if (caption && caption.trim()) payload.caption = caption.trim();
          if (icon && icon.trim()) payload.icon = icon.trim();
          if (Array.isArray(colors) && colors.length === 2) {
            payload.colors = colors;
          }
        }

        const moment = await client.moments.post(payload);
        return json(res, 200, {
          ok: true,
          id: moment?.canonical_uid || moment?.uid || "OK",
        });
      } finally {
        if (tempVideo && fs.existsSync(tempVideo)) {
          try {
            fs.unlinkSync(tempVideo);
          } catch (e) {}
        }
      }
    }

    if (req.method === "GET" && req.url === "/api/feed") {
      const feed = await client.moments.getLatest();
      return json(res, 200, { ok: true, feed });
    }

    if (req.method === "GET" && req.url === "/api/my-moments") {
      const data = await client.moments.getMoments({ limit: 20 });
      return json(res, 200, { ok: true, data });
    }

    if (req.method === "POST" && req.url === "/api/moment/react") {
      const { momentUid, emoji } = await readBody(req);
      await client.moments.react(momentUid, emoji || "❤️");
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && req.url === "/api/moment/comment") {
      const { momentUid, friendUid, text } = await readBody(req);
      await client.moments.comment(momentUid, friendUid, text);
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && req.url === "/api/moment/views") {
      const { momentUid } = await readBody(req);
      const views = await client.moments.getViews(momentUid);
      return json(res, 200, { ok: true, views });
    }

    if (req.method === "POST" && req.url === "/api/moment/delete") {
      const { momentUid } = await readBody(req);
      await client.moments.delete(momentUid);
      return json(res, 200, { ok: true });
    }

    if (req.method === "GET" && req.url === "/api/friends") {
      const friends = await client.friends.getAllFriends();
      return json(res, 200, { ok: true, friends });
    }

    if (req.method === "POST" && req.url === "/api/friends/add") {
      const { username } = await readBody(req);
      const cleanUser = username.replace(/^@/, "").trim();
      await client.friends.sendRequestByUsername(cleanUser);
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && req.url === "/api/friends/remove") {
      const { target } = await readBody(req);
      await client.friends.remove(target);
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && req.url === "/api/friends/block") {
      const { target } = await readBody(req);
      await client.friends.block(target);
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && req.url === "/api/profile/update") {
      const { firstName, lastName, birthdate, avatarBase64 } =
        await readBody(req);
      if (firstName || lastName) {
        await client.user.updateName(firstName || "", lastName || "");
      }
      if (birthdate) await client.user.updateBirthdate(birthdate);
      if (avatarBase64) {
        const clean = avatarBase64.replace(/^data:image\/\w+;base64,/, "");
        await client.user.updateAvatar(Buffer.from(clean, "base64"));
      }
      let profile = null; try { profile = await client.user.getProfile(); } catch (e) {}
      return json(res, 200, { ok: true, profile });
    }

    res.writeHead(404);
    res.end("Not Found");
  } catch (err) {
    return json(res, 400, { ok: false, error: formatErr(err) });
  }
}); });

server.listen(process.env.PORT || 3000, () => {
  console.log("Locket Studio Web dang chay tai: http://localhost:3000");
});

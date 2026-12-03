"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const dns = require("dns");
const http = require("http");
const https = require("https");
const axios = require("axios");
const kit = require("./pluginkit");
const nsfw = require("./nsfwkit");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

const fallbackResolver = new dns.Resolver();
fallbackResolver.setServers(["1.1.1.1", "8.8.8.8"]);

function lookup(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  const opts = typeof options === "number" ? { family: options } : options || {};
  dns.lookup(hostname, opts, (err, address, family) => {
    if (!err) return callback(null, address, family);
    if (!["ENOTFOUND", "EAI_AGAIN", "ETIMEOUT", "ECONNREFUSED"].includes(err.code)) return callback(err);
    fallbackResolver.resolve4(hostname, (err2, addresses) => {
      if (err2 || !addresses || !addresses.length) return callback(err);
      if (opts.all) return callback(null, addresses.map((a) => ({ address: a, family: 4 })));
      callback(null, addresses[0], 4);
    });
  });
}

const NET = { httpAgent: new http.Agent({ lookup }), httpsAgent: new https.Agent({ lookup }) };

const DEFAULT_APIS = {
  vreden: { url: "https://api.vreden.web.id", key: null },
  ootaizumi: { url: "https://api.ootaizumi.web.id", key: null },
  delirius: { url: "https://api.delirius.online", key: null },
  zenzxz: { url: "https://api.zenzxz.my.id", key: null },
  siputzx: { url: "https://app.siputzx.my.id", key: null },
  lempi: { url: "https://api.lempi.lat", key: "montekey28" },
  fare: { url: "https://fare.ink", key: null },
  tikwm: { url: "https://www.tikwm.com", key: null },
  nekolabs: { url: "https://api.nekolabs.web.id", key: null },
  deline: { url: "https://api.deline.web.id", key: null },
  ryzumi: { url: "https://api.ryzumi.vip", key: null },
  yupra: { url: "https://api.yupra.my.id", key: null }
};

function api(name) {
  const custom = (global.APIs || {})[name] || {};
  return { ...DEFAULT_APIS[name], ...custom };
}

async function getJson(url, { params, headers, timeout = 30000, method = "get", data } = {}) {
  const res = await axios({
    url,
    method,
    params,
    data,
    timeout,
    ...NET,
    headers: { "User-Agent": UA, Accept: "application/json", ...headers },
    validateStatus: (s) => s >= 200 && s < 300
  });
  return res.data;
}

async function getText(url, { headers, timeout = 30000 } = {}) {
  const res = await axios.get(url, {
    timeout,
    ...NET,
    maxRedirects: 8,
    headers: { "User-Agent": UA, ...headers },
    responseType: "text",
    transformResponse: (d) => d,
    validateStatus: () => true
  });
  return { status: res.status, body: String(res.data || ""), finalUrl: res.request?.res?.responseUrl || url };
}

async function getBuffer(url, { headers, timeout = 90000, max = 120 * 1024 * 1024 } = {}) {
  const res = await axios.get(url, {
    responseType: "arraybuffer",
    timeout,
    ...NET,
    maxContentLength: max,
    maxBodyLength: max,
    headers: { "User-Agent": UA, ...headers }
  });
  return Buffer.from(res.data);
}

function sniffAudio(buffer) {
  const head = buffer.subarray(0, 12);
  const text = head.toString("latin1");
  if (text.startsWith("ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return "mp3";
  if (text.slice(4, 8) === "ftyp") return "m4a";
  const first = String.fromCharCode(head[0] || 0);
  if (first === "<" || first === "{") return "invalid";
  return "other";
}

function convertToMp3(buffer) {
  return new Promise((resolve, reject) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const input = path.join(os.tmpdir(), `aud_${id}.bin`);
    const output = path.join(os.tmpdir(), `aud_${id}.mp3`);
    const clean = () => {
      for (const file of [input, output]) fs.rm(file, { force: true }, () => {});
    };
    fs.writeFileSync(input, buffer);
    const proc = spawn("ffmpeg", ["-y", "-i", input, "-vn", "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", "-ac", "2", output], {
      stdio: ["ignore", "ignore", "pipe"]
    });
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      clean();
      reject(new Error("ffmpeg timeout"));
    }, 120000);
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      clean();
      reject(err);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      try {
        if (code !== 0) throw new Error(stderr.split("\n").slice(-3).join(" ").trim() || `ffmpeg salió con código ${code}`);
        const result = fs.readFileSync(output);
        clean();
        resolve(result);
      } catch (err) {
        clean();
        reject(err);
      }
    });
  });
}

async function toPlayableAudio(buffer) {
  const kind = sniffAudio(buffer);
  if (kind === "invalid") throw new Error("La API devolvió un archivo que no es audio");
  if (kind === "mp3") return { buffer, mimetype: "audio/mpeg", ext: "mp3" };
  if (kind === "m4a") return { buffer, mimetype: "audio/mp4", ext: "m4a" };
  return { buffer: await convertToMp3(buffer), mimetype: "audio/mpeg", ext: "mp3" };
}

async function remoteSize(url) {
  try {
    const head = await axios.head(url, { timeout: 15000, ...NET, headers: { "User-Agent": UA }, maxRedirects: 5 });
    const n = Number(head.headers["content-length"]);
    if (Number.isFinite(n) && n > 0) return n;
  } catch {}
  try {
    const res = await axios.get(url, { timeout: 15000, ...NET, headers: { "User-Agent": UA, Range: "bytes=0-0" }, responseType: "stream", maxRedirects: 5 });
    res.data.destroy();
    const m = String(res.headers["content-range"] || "").match(/\/(\d+)$/);
    if (m) return Number(m[1]);
  } catch {}
  return null;
}

function deepFind(obj, keys) {
  const queue = [obj];
  const seen = new Set();
  const hits = {};
  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === "string" && /^https?:\/\//i.test(v) && keys.includes(k) && !hits[k]) hits[k] = v;
      else if (v && typeof v === "object") queue.push(v);
    }
  }
  for (const key of keys) if (hits[key]) return hits[key];
  return null;
}

function deepFindAll(obj, keys) {
  const queue = [obj];
  const seen = new Set();
  const hits = Object.fromEntries(keys.map((k) => [k, []]));
  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === "string" && /^https?:\/\//i.test(v) && hits[k]) hits[k].push(v);
      else if (v && typeof v === "object") queue.push(v);
    }
  }
  return [...new Set(keys.flatMap((k) => hits[k]))];
}

async function chain(providers) {
  let lastError = null;
  for (const run of providers) {
    try {
      const result = await run();
      if (result) return result;
    } catch (e) {
      lastError = e;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  if (lastError) throw lastError;
  return null;
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!n || Number.isNaN(n)) return "Desconocido";
  const units = ["B", "KB", "MB", "GB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

function parseSize(text) {
  const m = String(text || "").trim().match(/([\d.,]+)\s*(bytes?|b|kb|kib|mb|mib|gb|gib)/i);
  if (!m) return 0;
  const value = Number(m[1].replace(",", "."));
  const mult = { b: 1, byte: 1, bytes: 1, kb: 1024, kib: 1024, mb: 1048576, mib: 1048576, gb: 1073741824, gib: 1073741824 };
  return Math.round(value * (mult[m[2].toLowerCase()] || 1));
}

function youtubeId(text = "") {
  const raw = String(text).trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  const m = raw.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/)|[?&]v=)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

function cleanName(name, fallback = "archivo") {
  return String(name || fallback).replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 120) || fallback;
}

function cap(title, lines) {
  return `✦ ${title}\n\n${lines.filter(Boolean).map(([k, v]) => `❖ *${k} ›* ${v}`).join("\n")}`;
}

function sendAlbum(sock, chatId, items, quoted) {
  if (typeof sock.sendAlbumMessage === "function" && items.length > 1) {
    return sock.sendAlbumMessage(chatId, items, { quoted });
  }
  return (async () => {
    for (const item of items) {
      const content = item.type === "video" ? { video: item.data, caption: item.caption } : { image: item.data, caption: item.caption };
      await sock.sendMessage(chatId, content, { quoted });
      await new Promise((r) => setTimeout(r, 700));
    }
  })();
}

function define({ commands, description, run }) {
  const handler = async (msg, ctx = {}) => {
    const sock = ctx.conn;
    const usedPrefix = ctx.usedPrefix || global.prefix || ".";
    const command = ctx.command || commands[0];
    try {
      const args = (ctx.args || []).filter(Boolean);
      return await run({ sock, msg, ctx, usedPrefix, command, args, text: args.join(" "), chatId: msg.key.remoteJid });
    } catch (e) {
      await kit.react(sock, msg, "✖").catch(() => null);
      return kit.reply(sock, msg, kit.errorText(usedPrefix, command, e));
    }
  };
  handler.command = commands;
  handler.description = description;
  handler.category = "Descargas";
  return handler;
}

module.exports = {
  UA,
  api,
  getJson,
  getText,
  getBuffer,
  toPlayableAudio,
  remoteSize,
  deepFind,
  deepFindAll,
  chain,
  formatBytes,
  parseSize,
  youtubeId,
  cleanName,
  cap,
  sendAlbum,
  define,
  nsfw
};
      

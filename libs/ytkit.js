"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const dl = require("./dlkit");

const ANABOT_KEY = "freeApikey";
const PROVIDER_TIMEOUT_MS = Number(process.env.PLAY_PROVIDER_TIMEOUT_MS) || 25000;
const API_TIMEOUT_MS = Number(process.env.PLAY_API_AUDIO_TIMEOUT_MS) || 30000;
const YTDLP_TIMEOUT_MS = 45000;
const cooldowns = new Map();
const COOLDOWN_MS = 5 * 60 * 1000;

function loadYts() {
  try {
    return require("yt-search");
  } catch {
    throw new Error("Falta el módulo yt-search. Instálalo con: npm install yt-search");
  }
}

const SEARCH_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";

function limit(promise, ms, name) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name}: tiempo agotado`)), ms);
  });
  promise.catch(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function textOf(node) {
  if (!node) return "";
  if (node.simpleText) return node.simpleText;
  return (node.runs || []).map((run) => run.text).join("");
}

function parseVideos(json) {
  const sections = json?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  const videos = [];
  for (const section of sections) {
    for (const item of section?.itemSectionRenderer?.contents || []) {
      const v = item.videoRenderer;
      if (!v?.videoId) continue;
      videos.push({
        type: "video",
        videoId: v.videoId,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        title: textOf(v.title),
        author: { name: textOf(v.ownerText) || textOf(v.longBylineText) },
        timestamp: textOf(v.lengthText) || "Desconocido",
        views: Number(textOf(v.viewCountText).replace(/[^\d]/g, "")) || 0,
        ago: textOf(v.publishedTimeText) || "Desconocido",
        image: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`
      });
    }
  }
  return videos;
}

async function innertubeSearch(query) {
  const json = await dl.getJson(`https://www.youtube.com/youtubei/v1/search?key=${SEARCH_KEY}&prettyPrint=false`, {
    method: "post",
    data: { context: { client: { clientName: "WEB", clientVersion: "2.20260101.00.00", hl: "en", gl: "US" } }, query, params: "EgIQAQ==" },
    headers: { "Content-Type": "application/json", Origin: "https://www.youtube.com" },
    timeout: 15000
  });
  return parseVideos(json);
}

async function search(query) {
  const errors = [];
  try {
    const videos = await innertubeSearch(query);
    if (videos.length) return videos;
    errors.push("youtubei: sin resultados");
  } catch (e) {
    errors.push(`youtubei: ${describe(e)}`);
  }
  try {
    const res = await limit(loadYts()(query), 15000, "yt-search");
    const videos = (res.videos || []).filter((v) => v.videoId);
    if (videos.length) return videos;
    errors.push("yt-search: sin resultados");
  } catch (e) {
    errors.push(`yt-search: ${describe(e)}`);
  }
  throw new Error(`No se pudo buscar en YouTube (${errors.join(" | ").slice(0, 220)})`);
}

async function resolve(input) {
  const id = dl.youtubeId(input);
  if (id) {
    let info = null;
    try {
      const found = await limit(loadYts()({ videoId: id }), 12000, "yt-search");
      if (found?.videoId) info = found;
    } catch {}
    if (!info) {
      try {
        info = (await innertubeSearch(id)).find((v) => v.videoId === id) || null;
      } catch {}
    }
    return { url: `https://youtu.be/${id}`, info };
  }
  if (/^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(input)) return { url: input, info: null };
  const video = (await search(input))[0];
  if (!video) throw new Error("No se encontró un video válido de YouTube");
  return { url: video.url, info: video };
}

function lempi(kind, url) {
  return async () => {
    const lempiApi = dl.api("lempi");
    const path = kind === "audio" ? "/dl/yta" : "/dl/ytv";
    const json = await dl.getJson(`${lempiApi.url}${path}`, { params: { url, apikey: lempiApi.key } });
    if (!json?.status || !json?.descarga?.url) return null;
    return {
      url: json.descarga.url,
      name: json.descarga.archivo || null,
      quality: json.descarga.calidad || null,
      size: json.descarga.tamaño || null,
      meta: { title: json.titulo, channel: json.canal?.nombre, duration: json.duracion, views: json.vistas, thumbnail: json.miniatura }
    };
  };
}

const LINK_KEYS = ["dlink", "downloadUrl", "download_url", "downloadLink", "dl", "download", "link", "mp3", "mp4", "audio", "video", "url"];

const SOURCES = [
  {
    name: "nekolabs",
    audio: { path: "/downloader/youtube/v1", params: (url) => ({ url, format: "mp3" }) },
    video: { path: "/downloader/youtube/v1", params: (url) => ({ url, format: "360" }) }
  },
  {
    name: "deline",
    audio: { path: "/downloader/ytmp3", params: (url) => ({ url }) },
    video: { path: "/downloader/ytmp4", params: (url) => ({ url }) }
  },
  {
    name: "ryzumi",
    audio: { path: "/api/downloader/ytmp3", params: (url) => ({ url }) },
    video: { path: "/api/downloader/ytmp4", params: (url) => ({ url }) }
  },
  {
    name: "yupra",
    audio: { path: "/api/downloader/ytmp3", params: (url) => ({ url }) },
    video: { path: "/api/downloader/ytmp4", params: (url) => ({ url }) }
  },
  {
    name: "vreden",
    audio: { path: "/api/v1/download/youtube/audio", params: (url) => ({ url, quality: "128" }) },
    video: { path: "/api/v1/download/youtube/video", params: (url) => ({ url, quality: "360" }) }
  },
  {
    name: "ootaizumi",
    audio: { path: "/downloader/youtube", params: (url) => ({ url, format: "mp3" }) }
  }
];

async function probe(source, kind, url) {
  const spec = source[kind];
  const json = await dl.getJson(`${dl.api(source.name).url}${spec.path}`, { params: spec.params(url), timeout: 20000 });
  const found = dl
    .deepFindAll(json, LINK_KEYS)
    .filter((link) => !/(youtube\.com|youtu\.be|ytimg\.com)\//i.test(link) && !/\.(jpe?g|png|webp)(\?|$)/i.test(link));
  if (!found.length) throw new Error(`sin enlace: ${JSON.stringify(json).slice(0, 110)}`);
  return { url: found[0], alts: found.slice(1), name: null, quality: null, size: null, meta: null };
}

function fromSource(kind, source, url) {
  return guarded(`${source.name}-${kind}`, () => probe(source, kind, url));
}

function providers(kind, url) {
  return [lempi(kind, url), ...SOURCES.filter((source) => source[kind]).map((source) => fromSource(kind, source, url))];
}

async function fetchMedia(kind, url) {
  const result = await dl.chain(providers(kind, url));
  if (!result) throw new Error("Ninguna API devolvió un enlace de descarga");
  return result;
}

async function loadModule(name) {
  try {
    return require(name);
  } catch {
    try {
      return await import(name);
    } catch {
      return null;
    }
  }
}

function describe(error) {
  return error?.message || String(error);
}

function withTimeout(name, promise, ms = PROVIDER_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name}: tiempo agotado`)), ms);
  });
  promise.catch(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function guarded(name, run, ms) {
  return async () => {
    if (Date.now() < (cooldowns.get(name) || 0)) throw new Error(`${name}: deshabilitado temporalmente (fallos recientes)`);
    try {
      return await withTimeout(name, run(), ms);
    } catch (e) {
      cooldowns.set(name, Date.now() + COOLDOWN_MS);
      throw new Error(`${name}: ${describe(e).replace(new RegExp(`^${name}: `), "")}`);
    }
  };
}

function ytdlApi(url) {
  return async () => {
    const base = String(process.env.YTDL_API_URL || "").trim().replace(/\/+$/, "");
    const key = String(process.env.YTDL_API_KEY || "").trim();
    if (!base || !key) return null;
    const data = await dl.getJson(`${base}/api/audio`, {
      method: "post",
      data: { url, format: "mp3" },
      headers: { "x-api-key": key, "Content-Type": "application/json" },
      timeout: API_TIMEOUT_MS
    });
    if (!data?.download_url) throw new Error("La API no devolvió un archivo");
    const link = `${base}${new URL(String(data.download_url)).pathname}`;
    return { url: link, headers: { "x-api-key": key }, name: data.file_name || null, meta: { title: data.title } };
  };
}

function localYtdlp() {
  for (const file of [path.join(process.cwd(), "yt-dlp"), path.join(process.cwd(), "bin", "yt-dlp")]) {
    if (fs.existsSync(file)) {
      try {
        fs.chmodSync(file, 0o755);
      } catch {}
      return file;
    }
  }
  return null;
}

function ytdlp(url) {
  return () =>
    new Promise((resolve, reject) => {
      const bin = process.env.YTDLP_PATH || localYtdlp() || "yt-dlp";
      const prefix = `ytdlp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const dir = os.tmpdir();
      const extra = String(process.env.YTDLP_EXTRA_ARGS || "").split(/\s+/).filter(Boolean);
      const runtime = extra.includes("--js-runtimes") ? [] : ["--js-runtimes", `node:${process.execPath}`];
      const args = ["--no-playlist", "--no-warnings", "--no-mtime", ...runtime, ...extra, "-f", "ba[ext=m4a]/ba/b", "-o", path.join(dir, `${prefix}.%(ext)s`), url];
      const cleanup = () => {
        for (const name of fs.readdirSync(dir)) if (name.startsWith(prefix)) fs.rm(path.join(dir, name), { force: true }, () => {});
      };
      execFile(bin, args, { timeout: YTDLP_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 }, (err, _out, stderr) => {
        if (err) {
          cleanup();
          if (err.code === "ENOENT") return resolve(null);
          const detail = String(stderr || "").trim().split("\n").filter(Boolean).pop();
          return reject(new Error(`yt-dlp: ${(detail || err.message).slice(0, 200)}`));
        }
        try {
          const file = fs.readdirSync(dir).find((name) => name.startsWith(prefix));
          if (!file) throw new Error("yt-dlp: no se generó el archivo de salida");
          const buffer = fs.readFileSync(path.join(dir, file));
          cleanup();
          resolve({ buffer, meta: null });
        } catch (e) {
          cleanup();
          reject(e);
        }
      });
    });
}

async function vredenRaw(url) {
  const mod = await loadModule("@vreden/youtube_scraper");
  const fn = mod?.ytmp3 || mod?.default?.ytmp3;
  if (!fn) throw new Error("módulo @vreden/youtube_scraper no instalado");
  const d = await fn(url);
  if (!d?.status || !d?.download?.url) throw new Error("sin URL");
  return { url: d.download.url, meta: { title: d.metadata?.title } };
}

function vredenLib(url) {
  return guarded("vreden", () => vredenRaw(url));
}

async function btchRaw(url) {
  const mod = await loadModule("btch-downloader");
  const fn = mod?.youtube || mod?.default?.youtube;
  if (!fn) throw new Error("módulo btch-downloader no instalado");
  const d = await fn(url);
  if (!d?.status || !d?.mp3) throw new Error("sin URL");
  return { url: d.mp3, meta: { title: d.title } };
}

function btch(url) {
  return guarded("btch", () => btchRaw(url));
}

async function youtubei(url) {
  const mod = await loadModule("youtubei.js");
  const Innertube = mod?.Innertube || mod?.default?.Innertube;
  if (!Innertube?.create) throw new Error("módulo youtubei.js no instalado");
  const id = dl.youtubeId(url);
  if (!id) throw new Error("URL de YouTube no válida");
  const session = await Innertube.create({ generate_session_locally: true });
  const failures = [];
  for (const client of ["TV", "IOS", "ANDROID"]) {
    try {
      const stream = await session.download(id, { type: "audio", quality: "best", format: "mp4", client });
      const chunks = [];
      let size = 0;
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > 60 * 1024 * 1024) throw new Error("archivo demasiado grande");
        chunks.push(Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);
      if (buffer.length) return { buffer, meta: null };
      failures.push(`${client}: vacío`);
    } catch (e) {
      failures.push(`${client}: ${describe(e).slice(0, 60)}`);
    }
  }
  throw new Error(failures.join(", "));
}

function youtubeiGuarded(url) {
  return guarded("youtubei", () => youtubei(url), 60000);
}

async function ytmp3ge(url) {
  const id = dl.youtubeId(url);
  if (!id) throw new Error("URL de YouTube no válida");
  const json = await dl.getJson("https://ytmp3.ge/api/convert", {
    method: "post",
    data: new URLSearchParams({ youtube_url: `https://youtu.be/${id}`, quality: "128" }).toString(),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    timeout: 60000
  });
  if (!json?.success || !json.downloadUrl) throw new Error(`sin enlace: ${JSON.stringify(json).slice(0, 110)}`);
  return { url: json.downloadUrl, meta: { title: json.title } };
}

function ytmp3geGuarded(url) {
  return guarded("ytmp3ge", () => ytmp3ge(url), 70000);
}

function anabot(query) {
  return guarded("anabot", async () => {
    const json = await dl.getJson("https://anabot.my.id/api/download/playmusic", { params: { query, apikey: ANABOT_KEY }, timeout: 15000 });
    const result = json?.data?.result;
    if (!result?.success || !result.urls) throw new Error("sin resultado");
    return { url: result.urls, meta: { title: result.metadata?.title } };
  });
}

async function attempt(run) {
  const media = await run();
  if (!media) return null;
  const candidates = media.buffer
    ? [{ buffer: media.buffer }]
    : [media.url, ...(media.alts || [])].map((link, i) => ({ url: link, headers: i === 0 ? media.headers : undefined }));
  let lastError = null;
  for (const candidate of candidates) {
    try {
      const buffer = candidate.buffer || (await dl.getBuffer(candidate.url, { headers: candidate.headers }));
      if (!buffer.length) throw new Error("Archivo vacío");
      const audio = await dl.toPlayableAudio(buffer);
      return { media: { ...media, url: candidate.url || null }, audio };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error("sin resultado");
}

function collect(e) {
  return (e instanceof AggregateError ? e.errors : [e]).map(describe);
}

function firstOf(runs) {
  return Promise.any(
    runs.map(async (run) => {
      const result = await attempt(run);
      if (!result) throw new Error("sin resultado");
      return result;
    })
  );
}

async function fetchAudio(url, title) {
  const errors = [];

  for (const [name, run] of [["api", ytdlApi(url)], ["yt-dlp", ytdlp(url)]]) {
    try {
      const result = await attempt(run);
      if (result) return result;
      if (name === "yt-dlp") errors.push("yt-dlp: no está instalado");
    } catch (e) {
      errors.push(`${name}: ${describe(e)}`);
    }
  }

  try {
    return await firstOf([ytmp3geGuarded(url), vredenLib(url), btch(url), anabot(title || url)]);
  } catch (e) {
    errors.push(...collect(e));
  }

  const list = providers("audio", url);
  for (let i = 0; i < list.length; i += 3) {
    try {
      return await firstOf(list.slice(i, i + 3));
    } catch (e) {
      errors.push(...collect(e));
    }
  }

  try {
    const result = await attempt(youtubeiGuarded(url));
    if (result) return result;
  } catch (e) {
    errors.push(describe(e));
  }

  throw new Error(errors.length ? `Ninguna API devolvió audio válido (${[...errors.filter((m) => m.startsWith("yt-dlp")), ...errors.filter((m) => !m.startsWith("yt-dlp")).slice(-4)].map((m) => m.slice(0, 110)).join(" | ")})` : "Ninguna API devolvió un enlace de descarga");
}

module.exports = { resolve, fetchMedia, fetchAudio, sources: SOURCES, probe, lempi, ytmp3ge, search, vredenRaw, btchRaw, youtubei };
      

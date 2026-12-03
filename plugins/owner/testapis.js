"use strict";

const kit = require("../../libs/pluginkit");
const dl = require("../../libs/dlkit");
const yt = require("../../libs/ytkit");

const SAMPLE = "https://youtu.be/dQw4w9WgXcQ";

async function check(label, run) {
  const started = Date.now();
  try {
    const result = await run();
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (!result) return { ok: false, line: `✘ ${label} › sin enlace (${seconds}s)` };
    return { ok: true, line: `✔ ${label} › ${seconds}s` };
  } catch (e) {
    return { ok: false, line: `✘ ${label} › ${String(e?.message || e).replace(/https?:\/\/\S+/g, "").trim().slice(0, 130)}` };
  }
}

module.exports = dl.define({
  commands: ["testapis", "apistest"],
  description: "Probar qué APIs de YouTube responden.",
  run: async ({ sock, msg, ctx, text }) => {
    if (!(msg.key.fromMe && !ctx.isSub) && !msg.__owner && !global.isOwner(ctx.sender || "")) {
      return kit.reply(sock, msg, "《✧》 Este comando es solo para el owner.");
    }
    const sample = text || SAMPLE;
    await kit.react(sock, msg, "🕒");
    const jobs = [check("lempi audio", yt.lempi("audio", sample)), check("ytmp3.ge audio", () => yt.ytmp3ge(sample)), check("scraper vreden", () => yt.vredenRaw(sample)), check("scraper btch", () => yt.btchRaw(sample)), check("scraper youtubei", () => yt.youtubei(sample))];
    for (const source of yt.sources) {
      for (const kind of ["audio", "video"]) {
        if (source[kind]) jobs.push(check(`${source.name} ${kind}`, () => yt.probe(source, kind, sample)));
      }
    }
    const results = await Promise.all(jobs);
    const alive = results.filter((r) => r.ok).length;
    await kit.reply(sock, msg, `✦ Prueba de APIs (${alive}/${results.length} responden)\n\n${results.map((r) => r.line).join("\n")}`);
    return kit.react(sock, msg, alive ? "✔" : "✖");
  }
});

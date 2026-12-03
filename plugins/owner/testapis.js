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
    const jobs = [
      check("ytmp3.ge audio", () => yt.attempt(() => yt.ytmp3ge(sample))),
      check("ytmp3down audio", () => yt.attempt(() => yt.ytmp3down(sample))),
      check("njabulo audio", () => yt.attempt(() => yt.njabulo(sample))),
      check("scraper btch", () => yt.attempt(() => yt.btchRaw(sample))),
      check("scraper youtubei", () => yt.attempt(() => yt.youtubei(sample)))
    ];
    const results = await Promise.all(jobs);
    const alive = results.filter((r) => r.ok).length;
    await kit.reply(sock, msg, `✦ Prueba de APIs (${alive}/${results.length} responden)\n\n${results.map((r) => r.line).join("\n")}`);
    return kit.react(sock, msg, alive ? "✔" : "✖");
  }
});

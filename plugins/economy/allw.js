"use strict";

const path = require("path");
const kit = require("../../libs/pluginkit");
const eco = require("../../libs/ecokit");

const ACTIONS = [
  { file: "daily", command: "daily", cd: "daily", title: "Diario" },
  { file: "weekly", command: "weekly", cd: "weekly", title: "Semanal" },
  { file: "monthly", command: "monthly", cd: "monthly", title: "Mensual" },
  { file: "work", command: "work", cd: "work", title: "Trabajo" },
  { file: "mine", command: "mine", cd: "mine", title: "Minería" },
  { file: "fish", command: "fish", cd: "fish", title: "Pesca" },
  { file: "hunt", command: "hunt", cd: "hunt", title: "Caza" },
  { file: "adventure", command: "adventure", cd: "adventure", title: "Aventura" },
  { file: "dungeon", command: "dungeon", cd: "dungeon", title: "Mazmorra" },
  { file: "invoke", command: "ritual", cd: "invoke", title: "Ritual" },
  { file: "crime", command: "crime", cd: "crime", title: "Crimen" },
  { file: "slut", command: "slut", cd: "slut", title: "Riesgo" }
];

async function runAction(action, sock, msg, ctx) {
  const replies = [];
  const capture = Object.create(sock);
  capture.sendMessage = async (_, content) => {
    if (content?.text) replies.push(content.text);
  };
  const plugin = require(path.join(__dirname, `${action.file}.js`));
  await plugin(msg, { ...ctx, conn: capture, command: action.command, args: [], text: "" });
  return replies.join("\n").replace(/^「[^」]*」\s*/, "").trim();
}

const total = (account) => account.coins + account.bank;

module.exports = eco.define({
  commands: ["allw", "allwork"],
  description: "Ejecutar de una vez todas las acciones de economía disponibles.",
  run: async ({ sock, msg, ctx, me }) => {
    const before = total(me);
    const done = [];
    const waiting = [];

    for (const action of ACTIONS) {
      const wait = eco.remaining(me, action.cd);
      if (wait > 0) {
        waiting.push({ title: action.title, wait });
        continue;
      }
      const result = await runAction(action, sock, msg, ctx);
      if (result) done.push(`*${action.title}*\n${result}`);
    }

    const parts = ["*< ALL WORK />*"];
    if (done.length) {
      const balance = total(me) - before;
      parts.push(done.join("\n\n"));
      parts.push(`✿ Balance › *${balance < 0 ? "-" : "+"}${eco.money(Math.abs(balance))}*`);
    } else {
      parts.push("ꕥ No hay ninguna acción disponible por ahora.");
    }
    if (waiting.length) {
      waiting.sort((a, b) => a.wait - b.wait);
      parts.push(`⏱ *En espera*\n${waiting.map((item) => `» ${item.title}: ${eco.formatTime(item.wait)}`).join("\n")}`);
    }
    return kit.reply(sock, msg, parts.join("\n\n"));
  }
});

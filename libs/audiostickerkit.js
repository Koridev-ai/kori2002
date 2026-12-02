"use strict";

const fs = require("fs");
const crypto = require("crypto");
const { spawn } = require("child_process");
const sk = require("./stickerkit");

const MAX_ANIMATED = 500 * 1024;
const AUDIO_MAX_SECONDS = 30;
const MAX_INPUT = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 60000;
const NO_AUDIO = "el video no tiene audio";

const FRAME = "scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=yuva420p";

const FLUID_ATTEMPTS = [
  { fps: 25, quality: 55 },
  { fps: 25, quality: 45 },
  { fps: 25, quality: 35 },
  { fps: 25, quality: 25 },
  { fps: 20, quality: 40 },
  { fps: 20, quality: 30 },
  { fps: 20, quality: 20 },
  { fps: 20, quality: 12 },
  { fps: "50/3", quality: 25 },
  { fps: "50/3", quality: 15 },
  { fps: "50/3", quality: 10 },
  { fps: 12.5, quality: 20 },
  { fps: 12.5, quality: 8 }
];

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function encodeFluidSticker(buffer, seconds = AUDIO_MAX_SECONDS, ext = "mp4") {
  const input = sk.tmpPath(ext);
  const output = sk.tmpPath("webp");
  fs.writeFileSync(input, buffer);
  try {
    for (const attempt of FLUID_ATTEMPTS) {
      await sk.runFfmpeg([
        "-y",
        "-t", String(seconds),
        "-i", input,
        "-vf", `fps=${attempt.fps},${FRAME}`,
        "-an",
        "-c:v", "libwebp_anim",
        "-preset", "default",
        "-compression_level", "6",
        "-q:v", String(attempt.quality),
        "-loop", "0",
        output
      ]);
      const out = fs.readFileSync(output);
      if (out.length <= MAX_ANIMATED) return out;
    }
    throw new Error("el sticker pesa demasiado, prueba con un video más corto");
  } finally {
    sk.removeFiles(input, output);
  }
}

function probeSeconds(file) {
  return new Promise((resolve) => {
    const proc = spawn("ffmpeg", ["-hide_banner", "-i", file], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", () => resolve(0));
    proc.on("close", () => {
      const m = stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
      resolve(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0);
    });
  });
}

async function extractVoice(buffer, maxSeconds = AUDIO_MAX_SECONDS, ext = "mp4") {
  const input = sk.tmpPath(ext);
  const output = sk.tmpPath("ogg");
  fs.writeFileSync(input, buffer);
  try {
    try {
      await sk.runFfmpeg([
        "-y",
        "-t", String(maxSeconds),
        "-i", input,
        "-map", "0:a:0",
        "-vn",
        "-af", "aresample=48000:async=1:first_pts=0",
        "-c:a", "libopus",
        "-b:a", "48k",
        "-ac", "1",
        "-ar", "48000",
        "-application", "audio",
        "-f", "ogg",
        output
      ]);
    } catch (e) {
      if (/matches no streams|does not contain any stream/i.test(String(e?.message))) throw new Error(NO_AUDIO);
      throw e;
    }
    const audio = fs.readFileSync(output);
    if (audio.length < 200) throw new Error(NO_AUDIO);
    const seconds = await probeSeconds(output);
    return { buffer: audio, seconds: Math.max(1, Math.min(maxSeconds, Math.round(seconds || maxSeconds))) };
  } finally {
    sk.removeFiles(input, output);
  }
}

function patchProto(proto) {
  const Message = proto?.Message;
  if (!Message || Message.__audioStickerPatched) return;

  const sticker = Message.StickerMessage;

  if (sticker?.encode && Message.AudioMessage?.encode) {
    const encodeSticker = sticker.encode;

    sticker.encode = function (message, writer) {
      const audio = message?.audioMessage;
      if (audio) delete message.audioMessage;
      const result = encodeSticker.call(this, message, writer);
      if (audio) {
        message.audioMessage = audio;
        Message.AudioMessage.encode(audio, result.uint32(210).fork()).ldelim();
      }
      return result;
    };

    if (sticker.fromObject) {
      const fromSticker = sticker.fromObject;
      sticker.fromObject = function (object) {
        const result = fromSticker.call(this, object);
        if (object?.audioMessage) {
          result.audioMessage = Message.AudioMessage.fromObject ? Message.AudioMessage.fromObject(object.audioMessage) : object.audioMessage;
        }
        return result;
      };
    }
  }

  const encodeMessage = Message.encode;

  Message.encode = function (message, writer) {
    const audioSticker = message?.audioStickerMessage;
    if (audioSticker) {
      delete message.stickerMessage;
      delete message.audioStickerMessage;
    }
    const result = encodeMessage.call(this, message, writer);
    if (audioSticker && Message.FutureProofMessage) {
      message.audioStickerMessage = audioSticker;
      Message.FutureProofMessage.encode(audioSticker, result.uint32(1074).fork()).ldelim();
    }
    return result;
  };

  if (Message.fromObject) {
    const fromMessage = Message.fromObject;
    Message.fromObject = function (object) {
      const result = fromMessage.call(this, object);
      if (object?.audioStickerMessage) {
        const inner = object.audioStickerMessage.message || object.audioStickerMessage;
        result.audioStickerMessage = { message: inner };
        delete result.stickerMessage;
        if (inner) Object.setPrototypeOf(result, inner);
      }
      return result;
    };
  }

  Message.__audioStickerPatched = true;
}

async function prepareVoice(sock, voice) {
  const { prepareWAMessageMedia } = global.wa;
  const prepared = await prepareWAMessageMedia(
    { audio: voice.buffer, mimetype: "audio/ogg; codecs=opus", ptt: true },
    { upload: sock.waUploadToServer }
  );
  const node = prepared.audioMessage;
  node.seconds = voice.seconds;
  node.ptt = true;
  node.mimetype = "audio/ogg; codecs=opus";
  return node;
}

async function sendAudioSticker(sock, chatId, stickerBuffer, voice, animated = true) {
  const { prepareWAMessageMedia, proto } = global.wa;
  patchProto(proto);

  const audio = await prepareVoice(sock, voice);
  const prepared = await prepareWAMessageMedia(
    { sticker: stickerBuffer, isAnimated: animated },
    { upload: sock.waUploadToServer }
  );

  prepared.stickerMessage.isAnimated = animated;
  prepared.stickerMessage.audioMessage = audio;

  const payload = {
    __proto__: prepared,
    audioStickerMessage: { message: prepared },
    messageContextInfo: { messageSecret: crypto.randomBytes(32) }
  };

  await sock.relayMessage(chatId, payload, {});
}

module.exports = {
  AUDIO_MAX_SECONDS,
  MAX_INPUT,
  DOWNLOAD_TIMEOUT,
  NO_AUDIO,
  withTimeout,
  encodeFluidSticker,
  extractVoice,
  sendAudioSticker
};

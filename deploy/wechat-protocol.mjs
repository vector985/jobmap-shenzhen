import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function equal(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function signature(...parts) {
  return createHash('sha1').update(parts.sort().join('')).digest('hex');
}

// WeChat uses flat XML for the text and subscription messages handled here.
export function fields(xml) {
  const root = /^\s*<xml>\s*([\s\S]*?)\s*<\/xml>\s*$/.exec(xml);
  if (!root) throw Error('xml');
  const data = Object.create(null);
  const field = /\s*<([A-Za-z][A-Za-z0-9_]*)>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<>]*))<\/\1>\s*/gy;
  let end = 0;
  while (end < root[1].length) {
    const part = field.exec(root[1]);
    if (!part || Object.hasOwn(data, part[1])) throw Error('field');
    data[part[1]] = part[2] ?? part[3];
    end = field.lastIndex;
  }
  return data;
}

export function encrypt(text, key, appId) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(Buffer.byteLength(text));
  const payload = Buffer.concat([randomBytes(16), length, Buffer.from(text), Buffer.from(appId)]);
  const pad = 32 - payload.length % 32;
  const cipher = createCipheriv('aes-256-cbc', key, key.subarray(0, 16));
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(payload), cipher.update(Buffer.alloc(pad, pad)), cipher.final()]).toString('base64');
}

export function decrypt(ciphertext, key, appId) {
  const cipher = createDecipheriv('aes-256-cbc', key, key.subarray(0, 16));
  cipher.setAutoPadding(false);
  const raw = Buffer.concat([cipher.update(Buffer.from(ciphertext, 'base64')), cipher.final()]);
  const pad = raw.at(-1);
  if (!pad || pad > 32 || !raw.subarray(-pad).equals(Buffer.alloc(pad, pad))) throw Error('padding');
  const end = 20 + raw.readUInt32BE(16);
  if (end > raw.length - pad || !equal(raw.subarray(end, raw.length - pad), appId)) throw Error('recipient');
  return raw.subarray(20, end).toString('utf8');
}

export function reply(incoming, message, key, env) {
  const time = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(12).toString('hex');
  // IDs were restricted to the WeChat alphabet before generating this reply.
  const xml = '<xml><ToUserName><![CDATA[' + incoming.FromUserName + ']]></ToUserName>' +
    '<FromUserName><![CDATA[' + incoming.ToUserName + ']]></FromUserName><CreateTime>' + time +
    '</CreateTime><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[' + message + ']]></Content></xml>';
  const encrypted = encrypt(xml, key, env.WX_APP_ID);
  const sig = signature(env.WX_TOKEN, time, nonce, encrypted);
  return '<xml><Encrypt><![CDATA[' + encrypted + ']]></Encrypt><MsgSignature><![CDATA[' + sig +
    ']]></MsgSignature><TimeStamp>' + time + '</TimeStamp><Nonce><![CDATA[' + nonce + ']]></Nonce></xml>';
}

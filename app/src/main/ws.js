'use strict';

const crypto = require('node:crypto');
const net = require('node:net');
const { EventEmitter } = require('node:events');

/**
 * Tiny RFC 6455 WebSocket client — enough to talk to the Chrome DevTools
 * Protocol. No dependencies, works inside the single-file executable.
 */
class MiniWebSocket extends EventEmitter {
  constructor(url) {
    super();
    this.buffer = Buffer.alloc(0);
    this.socket = null;
    this.ready = false;
    this.closed = false;
    this.url = url;
  }

  connect(timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const parsed = new URL(this.url);
      const key = crypto.randomBytes(16).toString('base64');
      const socket = net.connect(Number(parsed.port || 80), parsed.hostname);
      this.socket = socket;
      const timer = setTimeout(() => {
        this.destroy();
        reject(new Error('WebSocket connection timed out.'));
      }, timeoutMs);

      socket.on('connect', () => {
        socket.write(
          [
            `GET ${parsed.pathname}${parsed.search} HTTP/1.1`,
            `Host: ${parsed.host}`,
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${key}`,
            'Sec-WebSocket-Version: 13',
            '',
            '',
          ].join('\r\n'),
        );
      });

      socket.once('data', (chunk) => {
        const header = chunk.toString('binary');
        if (!/^HTTP\/1\.1 101/i.test(header)) {
          clearTimeout(timer);
          this.destroy();
          reject(new Error('WebSocket handshake rejected.'));
          return;
        }
        const split = header.indexOf('\r\n\r\n');
        const rest = chunk.subarray(split + 4);
        if (rest.length) this.buffer = Buffer.concat([this.buffer, rest]);
        clearTimeout(timer);
        this.ready = true;
        socket.removeAllListeners('data');
        socket.on('data', (data) => this.onData(data));
        socket.on('close', () => {
          this.closed = true;
          this.emit('close');
        });
        socket.on('error', (error) => this.emit('error', error));
        this.flush();
        resolve(this);
      });

      socket.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  onData(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    for (;;) {
      const frame = this.readFrame();
      if (!frame) break;
      if (frame.opcode === 0x1) this.emit('message', frame.payload.toString('utf8'));
      else if (frame.opcode === 0x8) this.destroy();
      else if (frame.opcode === 0x9) this.writeFrame(0xa, frame.payload);
    }
  }

  readFrame() {
    const buffer = this.buffer;
    if (buffer.length < 2) return null;
    const first = buffer[0];
    const second = buffer[1];
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let length = second & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (buffer.length < 4) return null;
      length = buffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (buffer.length < 10) return null;
      length = Number(buffer.readBigUInt64BE(2));
      offset = 10;
    }
    const maskLength = masked ? 4 : 0;
    if (buffer.length < offset + maskLength + length) return null;
    let payload = buffer.subarray(offset + maskLength, offset + maskLength + length);
    if (masked) {
      const mask = buffer.subarray(offset, offset + 4);
      const copy = Buffer.alloc(length);
      for (let i = 0; i < length; i += 1) copy[i] = payload[i] ^ mask[i % 4];
      payload = copy;
    }
    this.buffer = buffer.subarray(offset + maskLength + length);
    return { opcode, payload };
  }

  flush() {
    if (this.pending && this.ready) {
      const payload = this.pending;
      this.pending = null;
      this.writeFrame(0x1, Buffer.from(payload, 'utf8'));
    }
  }

  send(text) {
    if (!this.ready) {
      this.pending = text;
      return;
    }
    this.writeFrame(0x1, Buffer.from(text, 'utf8'));
  }

  writeFrame(opcode, payload) {
    if (!this.socket || this.closed) return;
    const mask = crypto.randomBytes(4);
    let header;
    if (payload.length < 126) {
      header = Buffer.alloc(2);
      header[1] = 0x80 | payload.length;
    } else if (payload.length < 65536) {
      header = Buffer.alloc(4);
      header[1] = 0x80 | 126;
      header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(payload.length), 2);
    }
    header[0] = 0x80 | opcode;
    const masked = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i += 1) masked[i] = payload[i] ^ mask[i % 4];
    try {
      this.socket.write(Buffer.concat([header, mask, masked]));
    } catch { /* ignore */ }
  }

  destroy() {
    this.closed = true;
    try { this.socket?.destroy(); } catch { /* ignore */ }
  }
}

module.exports = { MiniWebSocket };

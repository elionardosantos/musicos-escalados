import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { uid } from '../src/domain.js';

function withCrypto(crypto, run) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: crypto });
  try { run(); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    else delete globalThis.crypto;
  }
}

test('uid usa randomUUID quando disponível', () => {
  withCrypto({ randomUUID: () => 'native-uuid' }, () => {
    assert.equal(uid(), 'native-uuid');
  });
});

test('uid gera UUIDs v4 distintos sem randomUUID (acesso HTTP)', () => {
  withCrypto({
    getRandomValues: bytes => webcrypto.getRandomValues(bytes),
  }, () => {
    const ids = Array.from({ length: 1000 }, () => uid());
    for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(new Set(ids).size, ids.length);
  });
});

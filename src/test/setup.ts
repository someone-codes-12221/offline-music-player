import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

if (!globalThis.structuredClone) {
  globalThis.structuredClone = ((value: unknown) => {
    if (value === null || typeof value !== 'object' || value instanceof Blob) return value;
    if (Array.isArray(value)) return value.map((item) => globalThis.structuredClone(item));
    const clone = Object.create(Object.getPrototypeOf(value)) as Record<string, unknown>;
    for (const [key, item] of Object.entries(value)) clone[key] = globalThis.structuredClone(item);
    return clone;
  }) as typeof structuredClone;
}

if (typeof Blob.prototype.arrayBuffer !== 'function') {
  Object.defineProperty(Blob.prototype, 'arrayBuffer', {
    configurable: true,
    value(this: Blob): Promise<ArrayBuffer> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error ?? new Error('Could not read Blob as an ArrayBuffer.'));
        reader.readAsArrayBuffer(this);
      });
    },
  });
}

afterEach(() => {
  cleanup();
});

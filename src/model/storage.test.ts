import { describe, expect, it } from 'vitest';
import { newDoc } from './defaults';
import { normalizeDoc } from './storage';

describe('loading saved designs', () => {
  it('fills in settings that older designs were saved without', () => {
    // A design saved before the nozzle and excess-plastic settings existed.
    const old = JSON.parse(JSON.stringify(newDoc({ name: 'Blocks – star top' }))) as Record<string, unknown>;
    const template = old.template as Record<string, unknown>;
    delete template.nozzle;
    delete template.removeExcess;
    template.bridgeWidth = 3;

    const doc = normalizeDoc(old);
    expect(doc.name).toBe('Blocks – star top');
    expect(doc.template.nozzle).toBe(0.4);
    expect(doc.template.removeExcess).toBe(true);
    expect(doc.template.bridgeWidth).toBe(3);
  });

  it('keeps a design’s own nozzle and excess-plastic choice', () => {
    const saved = newDoc();
    saved.template = { ...saved.template, nozzle: 0.6, removeExcess: false };
    const doc = normalizeDoc(JSON.parse(JSON.stringify(saved)));
    expect(doc.template.nozzle).toBe(0.6);
    expect(doc.template.removeExcess).toBe(false);
  });

  it('new designs start with a 0.4 mm nozzle and excess plastic removed', () => {
    expect(newDoc().template.nozzle).toBe(0.4);
    expect(newDoc().template.removeExcess).toBe(true);
  });
});

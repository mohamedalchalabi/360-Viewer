import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createTour, migrateTour } from '../src/core/tour';
import type { TourDoc } from '../src/core/model';

const schema = JSON.parse(readFileSync(new URL('../docs/tour.schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

function sample(): TourDoc {
  const t = createTour('Technikzentrale UG');
  t.locations.push({
    id: 's_abcd1234', slug: 'heizung', title: 'Heizungsverteiler', image: 'images/s_abcd1234.jpg', thumb: 'thumbs/s_abcd1234.jpg',
    imageWidth: 8192, imageHeight: 4096,
    source: { fileName: 'IMG_0001.jpg', width: 15520, height: 7760, capturedAt: '2026-11-30T14:03:11.000Z', poseHeading: 87.5 },
    planId: t.plans[0].id, position: { x: 100, y: 200 }, headingOffset: 87.5, startView: { yaw: 10, pitch: -5, zoom: 30 },
    hotspots: [{ id: 'h_abcd1234', yaw: 41.2, pitch: -3.5, title: 'Pumpe P-301', text: 'Wartung jährlich', link: 'https://intranet.example/p301.pdf' }],
    order: 0,
  }, {
    id: 's_efgh5678', slug: null, title: 'Lüftung', image: 'images/s_efgh5678.jpg', thumb: 'thumbs/s_efgh5678.jpg',
    imageWidth: 8192, imageHeight: 4096,
    source: { fileName: 'IMG_0002.jpg', width: 15520, height: 7760, capturedAt: null, poseHeading: null },
    planId: null, position: null, headingOffset: 0, startView: null, hotspots: [], order: 1,
  });
  t.connections.push({ id: 'c_abcd1234', a: 's_abcd1234', b: 's_efgh5678', yawOverride: { s_abcd1234: 12 }, auto: false });
  t.startLocationId = 's_abcd1234';
  return t;
}

describe('tour.json-Schema', () => {
  it('ein neuer, leerer Rundgang ist gültig', () => {
    expect(validate(createTour()), JSON.stringify(validate.errors)).toBe(true);
  });
  it('ein vollständiger Rundgang ist gültig', () => {
    expect(validate(sample()), JSON.stringify(validate.errors)).toBe(true);
  });
  it('erkennt Fehler', () => {
    const t = sample() as unknown as Record<string, unknown>;
    delete t.version;
    expect(validate(t)).toBe(false);
  });
});

describe('Migration / Import', () => {
  it('ergänzt fehlende Felder und entfernt ungültige Verbindungen', () => {
    const t = sample() as unknown as Record<string, any>;
    delete t.settings.transitionMs;
    t.connections.push({ id: 'c_dup00001', a: 's_efgh5678', b: 's_abcd1234', yawOverride: {}, auto: true });
    t.connections.push({ id: 'c_bad00001', a: 's_abcd1234', b: 's_fehlt00', yawOverride: {}, auto: true });
    const m = migrateTour(t);
    expect(m.settings.transitionMs).toBe(500);
    expect(m.connections).toHaveLength(1);
    expect(validate(m), JSON.stringify(validate.errors)).toBe(true);
  });
  it('lehnt neuere Versionen und fremde Dateien ab', () => {
    expect(() => migrateTour({ ...sample(), version: 99 })).toThrow(/neueren Programmversion/);
    expect(() => migrateTour({ hello: 1 })).toThrow();
  });
  it('ein im Browser erzeugter und exportierter Rundgang ist schemagültig', () => {
    let raw: string | null = null;
    try {
      raw = readFileSync(process.env.RG_SAMPLE_TOUR ?? '', 'utf8');
    } catch {
      return; // optional: nur wenn eine Beispieldatei angegeben ist
    }
    expect(validate(JSON.parse(raw)), JSON.stringify(validate.errors)).toBe(true);
  });
});

import { expect, test } from '@playwright/test';
import {
  computeProjectedLengthMeters,
  parseProjectedGeoJson,
  pointsToGeoJsonText,
} from '../src/live/pm/AlignmentWorkflow/AlignmentWorkflow.geojson';

test.describe('PM Geometry projected COORDINATES source contract', () => {
  test('parses valid projected XY LineString for SRID 32648 and matches C# Math.Sqrt(dx*dx+dy*dy)', () => {
    const input = JSON.stringify({
      type: 'LineString',
      coordinates: [
        [678000, 1196000],
        [678300, 1196400],
        [678300, 1196900],
      ],
    });
    const result = parseProjectedGeoJson(input, 32648);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pointCount).toBe(3);
      expect(result.sourceCrs).toBe(32648);
      // 3-4-5 triangle (500m) + 500m = 1000m exact
      expect(result.exactLengthMeters).toBe(1000);
    }
  });

  test('parses valid projected FeatureCollection for SRID 32649 without overshoot', () => {
    const coords: [number, number][] = [
      [500000.125, 1200000.25],
      [500123.456, 1200089.789],
      [500456.789, 1200321.111],
    ];
    const input = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Tuyen 49N' },
          geometry: { type: 'LineString', coordinates: coords },
        },
      ],
    });
    const result = parseProjectedGeoJson(input, 32649);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const expected =
        Math.sqrt((coords[1][0] - coords[0][0]) ** 2 + (coords[1][1] - coords[0][1]) ** 2) +
        Math.sqrt((coords[2][0] - coords[1][0]) ** 2 + (coords[2][1] - coords[1][1]) ** 2);
      expect(Math.abs(result.exactLengthMeters - expected)).toBeLessThanOrEqual(1e-12);
      expect(result.exactLengthMeters).toBeLessThanOrEqual(expected);
    }
  });

  test('rejects WGS84 4326 and unknown SRIDs (no silent conversion)', () => {
    const input = JSON.stringify({
      type: 'LineString',
      coordinates: [
        [106.62, 10.82],
        [106.63, 10.83],
      ],
    });
    expect(parseProjectedGeoJson(input, 4326).ok).toBe(false);
    expect(parseProjectedGeoJson(input, null).ok).toBe(false);
    expect(parseProjectedGeoJson(input, 3857).ok).toBe(false);
  });

  test('deduplicates adjacent vertices and rejects overflow, zero length, and non-LineString shapes', () => {
    const adjacentDup = parseProjectedGeoJson(
      JSON.stringify({
        type: 'LineString',
        coordinates: [
          [678000, 1196000],
          [678000, 1196000],
          [678500, 1196000],
        ],
      }),
      32648,
    );
    expect(adjacentDup).toMatchObject({ok: true, pointCount: 2, exactLengthMeters: 500});

    const overflow = computeProjectedLengthMeters([
      { x: 0, y: 0 },
      { x: 1e200, y: 1e200 },
    ]);
    expect(overflow).toBeNull();

    const zeroLen = computeProjectedLengthMeters([
      { x: 678000, y: 1196000 },
      { x: 678000, y: 1196000 },
    ]);
    expect(zeroLen).toBeNull();

    const polygon = parseProjectedGeoJson(
      JSON.stringify({
        type: 'Polygon',
        coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]],
      }),
      32648,
    );
    expect(polygon.ok).toBe(false);
  });

  test('roundtrips projected coordinates via pointsToGeoJsonText with exact length parity', () => {
    const pts = [
      { x: 678000.5, y: 1196000.25 },
      { x: 678250.5, y: 1196000.25 },
    ];
    const text = pointsToGeoJsonText(pts);
    const parsed = parseProjectedGeoJson(text, 32648);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.points).toEqual(pts);
      expect(parsed.exactLengthMeters).toBe(250);
    }
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyseFlashesOnFleet,
  checkVideoFlashes,
  buildFlashJobSpec,
  flashJobId,
  fleetFlashFromEnv,
  verdictFromReport,
} from '../../src/media/fleet-flash.mjs';

const SHA = 'ab'.repeat(32);
const URL_IN = 'https://cdn.example.org/clip.mp4?sig=abcdef123';

function report(exceeds, max = 5) {
  return {
    standard: 'wcag-2.3.1',
    sampleFps: 25,
    width: 64,
    durationSeconds: 4,
    generalFlashes: { count: 10, maxInAnyOneSecond: max, exceedsThreePerSecond: exceeds, intervals: [] },
    redFlashes: { count: 0, maxInAnyOneSecond: 0, exceedsThreePerSecond: false, intervals: [] },
    limitations: [],
  };
}

/** A fake fleet: `states` is the sequence of job snapshots returned by GET /v1/jobs/:id. */
function fakeFleet({ submitStatus = 202, states = [], captured = [] } = {}) {
  let i = 0;
  return async (url, opts = {}) => {
    captured.push({ url, method: opts.method ?? 'GET', headers: opts.headers ?? {}, body: opts.body });
    if (opts.method === 'POST') return { status: submitStatus, ok: submitStatus < 300 };
    const snap = states[Math.min(i, states.length - 1)];
    i++;
    return { status: 200, ok: true, json: async () => snap };
  };
}

test('the job id is derived from the content, so a retry names the same job', () => {
  assert.equal(flashJobId(SHA), flashJobId(SHA));
  assert.notEqual(flashJobId(SHA), flashJobId('cd'.repeat(32)));
  assert.match(flashJobId(SHA), /^[A-Za-z0-9._:-]{1,128}$/);
});

test('the spec asks for the built-in flash-analysis job with one inline JSON report and redacts the URL token', () => {
  const spec = buildFlashJobSpec({ sha256: SHA, inputUrl: URL_IN, redact: ['sig=abcdef123'] });
  assert.equal(spec.kind, 'batch');
  assert.equal(spec.type, 'flash-analysis');
  assert.deepEqual(spec['flash-analysis'], { standard: 'wcag-2.3.1', sampleFps: 25, width: 64 });
  assert.deepEqual(spec.inputs, [{ name: 'video', uri: URL_IN }]);
  assert.equal(spec.outputs[0].uri, 'inline:');
  assert.equal(spec.outputs[0].contentType, 'application/json');
  assert.deepEqual(spec.redact, ['sig=abcdef123']);
});

test('a report that exceeds three flashes a second is flashing, and one that does not is passed', () => {
  assert.deepEqual(verdictFromReport(report(true, 5)), { status: 'flashing', maxPerSecond: 5, source: 'fleet' });
  assert.deepEqual(verdictFromReport(report(false, 2)), { status: 'passed', maxPerSecond: 2, source: 'fleet' });
  assert.equal(verdictFromReport({}).status, 'unavailable');
});

test('a succeeded job returns the inline report verdict after polling through queued and running', async () => {
  const captured = [];
  const fetch = fakeFleet({
    captured,
    states: [
      { id: 'x', state: 'queued', outputs: [] },
      { id: 'x', state: 'running', outputs: [] },
      { id: 'x', state: 'succeeded', outputs: [{ name: 'report', uri: 'inline:', data: report(true, 4) }] },
    ],
  });
  const res = await analyseFlashesOnFleet({ url: 'https://fleet.example.org/', token: 't0k', sha256: SHA, inputUrl: URL_IN, fetch, pollMs: 1 });
  assert.equal(res.status, 'flashing');
  assert.equal(res.maxPerSecond, 4);
  const post = captured[0];
  assert.equal(post.url, 'https://fleet.example.org/v1/jobs');
  assert.equal(post.headers.authorization, 'Bearer t0k');
  assert.equal(JSON.parse(post.body).id, flashJobId(SHA));
});

test('a failed job, an output over the size limit, a conflict and an unreachable fleet are all unavailable, never a refusal', async () => {
  const failed = await analyseFlashesOnFleet({
    url: 'https://f.example.org', sha256: SHA, inputUrl: URL_IN, pollMs: 1,
    fetch: fakeFleet({ states: [{ state: 'failed', error: { code: 'OUTPUT_TOO_LARGE' }, outputs: [] }] }),
  });
  assert.equal(failed.status, 'unavailable');
  assert.match(failed.reason, /OUTPUT_TOO_LARGE/);

  const conflict = await analyseFlashesOnFleet({ url: 'https://f.example.org', sha256: SHA, inputUrl: URL_IN, fetch: fakeFleet({ submitStatus: 409 }) });
  assert.equal(conflict.status, 'unavailable');

  const down = await analyseFlashesOnFleet({
    url: 'https://f.example.org', sha256: SHA, inputUrl: URL_IN,
    fetch: async () => { throw new Error('ECONNREFUSED'); },
  });
  assert.equal(down.status, 'unavailable');
  assert.match(down.reason, /unreachable/);
});

test('without a fleet URL or an input URL nothing is sent', async () => {
  let called = false;
  const fetch = async () => { called = true; };
  assert.equal((await analyseFlashesOnFleet({ url: '', sha256: SHA, inputUrl: URL_IN, fetch })).status, 'unavailable');
  assert.equal((await analyseFlashesOnFleet({ url: 'https://f', sha256: SHA, inputUrl: '', fetch })).status, 'unavailable');
  assert.equal(called, false);
});

test('fleet settings come from FFFLEET_URL and FFFLEET_TOKEN only', () => {
  assert.equal(fleetFlashFromEnv({}), null);
  assert.deepEqual(fleetFlashFromEnv({ FFFLEET_URL: ' https://fleet.example.org ', FFFLEET_TOKEN: 'tok' }), { url: 'https://fleet.example.org', token: 'tok' });
});

test('the check uses the fleet for an https URL and falls back locally when the fleet cannot answer', async () => {
  const captured = [];
  const viaFleet = await checkVideoFlashes({
    fleet: { url: 'https://f.example.org' }, sha256: SHA, tmpPath: '/nonexistent/clip.mp4', inputUrl: URL_IN,
    fetch: fakeFleet({ captured, states: [{ state: 'succeeded', outputs: [{ name: 'report', data: report(true, 4) }] }] }),
  });
  assert.equal(viaFleet.status, 'flashing');
  assert.equal(viaFleet.source, 'fleet');
  assert.equal(captured.length >= 2, true, 'the job was submitted and polled');

  const fleetDown = await checkVideoFlashes({
    fleet: { url: 'https://f.example.org' }, sha256: SHA, tmpPath: '/nonexistent/clip.mp4', inputUrl: URL_IN,
    fetch: async () => { throw new Error('ECONNREFUSED'); },
  });
  assert.equal(fleetDown.status, 'unavailable', 'the local fallback runs; the unreadable file is unchecked');
  assert.equal(fleetDown.source, undefined);

  const httpOnly = await checkVideoFlashes({ fleet: { url: 'https://f.example.org' }, sha256: SHA, tmpPath: '/nonexistent/clip.mp4', inputUrl: 'http://localhost:3000/media/x.mp4' });
  assert.equal(httpOnly.status, 'unavailable', 'a plain http URL is not sent to the fleet');
});

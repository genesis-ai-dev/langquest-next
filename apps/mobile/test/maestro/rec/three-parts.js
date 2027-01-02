// The next version of UNIT in LANGUAGE of ORG, by EMAIL: three parts of 8.6 seconds (PASS-076). Each
// part's row says 0:09, so the version is 0:27 wherever its length shows, and
// 0:26 is the same parts added first and rounded once. The fixture's parts are
// whole seconds and a phone in the tests hears no voice, so the events are sent
// here as another phone of the same person would send them; the files are
// not, and no step plays them. Only ever the local test server.
var page = http.get('http://localhost:8787/connect').body;
var cfg = json(/const CFG = (\{[^\n]*\});/.exec(page)[1]);
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(cfg.supabaseUrl)) throw new Error('not the local test server');
var signedIn = json(http.post(cfg.supabaseUrl + '/auth/v1/token?grant_type=password', {
  headers: { apikey: cfg.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD })
}).body);
var headers = { apikey: cfg.anonKey, authorization: 'Bearer ' + signedIn.access_token, 'content-type': 'application/json' };
var rpc = function (name, args) {
  return json(http.post(cfg.supabaseUrl + '/rest/v1/rpc/' + name, { headers: headers, body: JSON.stringify(args) }).body);
};
/** The newest event of `type` in a stream that `is` holds for. */
var newest = function (orgId, streamId, type, is) {
  var found = null, after = 0, rows;
  do {
    rows = rpc('pull_events', { p_org_id: orgId, p_stream_id: streamId, p_after: after, p_limit: 500, p_client_version: 1 });
    if (!Array.isArray(rows)) throw new Error('the server answered: ' + JSON.stringify(rows));
    rows.forEach(function (r) { after = Number(r.server_seq); if (r.type === type && is(r.payload)) found = r.payload; });
  } while (rows.length === 500);
  if (!found) throw new Error('no ' + type + ' on the test server');
  return found;
};
var orgId = rpc('my_organizations_v2', {}).filter(function (o) { return o.name === ORG; })[0].org_id;
var languageId = newest(orgId, '_org', 'v1.LanguageAdded', function (p) { return p.name === LANGUAGE; }).languageId;
// The version UNIT has already, which the new one answers.
var last = newest(orgId, languageId, 'v1.TakeComposed', function (p) { return p.unitId === UNIT; });
var run = String(Date.now());
var hash = function (n) { var h = run + n; while (h.length < 64) h += 'a'; return h; };
var hashes = [hash(1), hash(2), hash(3)];
var takeId = 'take:one-length-' + run;
var specs = hashes.map(function (h, i) {
  return { type: 'v1.RecordingAdded', payload: { recordingId: 'one-length-' + run + '-' + i, unitId: UNIT, kind: 'target', cards: [{ hash: h, durationMs: 8600, format: 'wav' }] } };
});
specs.push({ type: 'v1.TakeComposed', payload: { takeId: takeId, unitId: UNIT, cardHashes: hashes, parentTakeId: last.takeId } });
specs.push({ type: 'v1.TakeSubmitted', payload: { takeId: takeId, questionSetIds: [] } });
specs.push({ type: 'v1.ResponseRecorded', payload: { takeId: takeId, respondsToTakeId: last.takeId, note: 'Recorded again' } });
var clock = function (n) { var w = run; while (w.length < 15) w = '0' + w; return w + ':00000' + n + ':one-length-' + run; };
var events = specs.map(function (s, i) {
  return { id: 'one-length-' + run + ':' + i, type: s.type, orgId: orgId, streamId: languageId, actorId: signedIn.user.id, deviceId: 'one-length-' + run, hlc: clock(i), payload: s.payload };
});
var answer = rpc('append_events', { p_events: events, p_client_version: 1 });
if (!answer.every(function (r) { return r.accepted; })) throw new Error('the server refused the three parts: ' + JSON.stringify(answer));

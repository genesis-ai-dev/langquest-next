/**
 * The films the nightly filming made on GitHub, brought into R2 and listed
 * on the ops dashboard (docs/tutorial-videos.md): server/tutorialIntakeModel.ts
 * run by the job container when the filming says it has new films, and each
 * day at 00:05 Pacific (apps/web/worker/jobsModel.ts, tutorialFilmed.ts;
 * scripts/build-jobs.mjs bundles this file). A wide film is chosen for
 * YouTube as it is listed, and the publish job follows (decisions.md 192).
 * It reads the manifests from the repository's public `tutorials` release,
 * puts each film R2 lacks through the Worker (API_URL) and records a
 * `tutorial_intake` job run: `languages`, `films`, `brought`, `listed` and
 * `failed`, `partial` when any failed. A film the frame check held and its wrong stills
 * (status-<language>.json `heldFilm`) are brought too, for the ops dashboard's card, and never listed, so
 * never put on YouTube; `held` counts them. `lost` counts connections lost and asked once more; the run's code
 * names the first one's step also when the second try worked. The log prints counts, never titles.
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... API_URL=... npx tsx server/tutorialIntake.ts
 * Run by hand it leaves no job run.
 */
import { createClient } from '@supabase/supabase-js';
import { errorClassOf, noJobRuns } from './jobRuns';
import { recordCrashes } from './jobCrash';
import { chosenOnIntake, filmName, intakeCode, languageOfAsset, manifestName, takeInFilms, TUTORIALS_RELEASE, tutorialsRelease, type Film, type IntakeReport } from './tutorialIntakeModel';

const url = process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54421';
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const apiUrl = process.env['API_URL']?.replace(/\/+$/, '');
const release = process.env['TUTORIALS_RELEASE'] ?? TUTORIALS_RELEASE;
/** A release asset of the tutorials: from its language's own release, else from the shared one (tutorialIntakeModel.ts `tutorialsTag`). */
async function fromRelease(name: string): Promise<Response> {
  const language = languageOfAsset(name);
  if (language) {
    const own = await fetch(`${tutorialsRelease(language, release)}/${name}`);
    if (own.status !== 404) return own;
  }
  return fetch(`${release}/${name}`);
}
if (!key || !apiUrl) {
  console.error('SUPABASE_SERVICE_ROLE_KEY and API_URL are required');
  process.exit(1);
}
const started = Date.now();
// In the job container an error nobody caught still leaves a run (server/jobCrash.ts).
const record = process.env['LANGQUEST_JOB'] === 'tutorial-intake' ? recordCrashes('tutorial_intake', url, key, started) : noJobRuns;
const service = createClient(url, key, { auth: { persistSession: false } });

let stopping = false;
process.once('SIGTERM', () => {
  stopping = true;
  console.error('SIGTERM: finishing the film in hand');
});
// Counted as it goes, so a run cut short still reports what it did.
const report: IntakeReport = { languages: 0, films: 0, brought: 0, listed: 0, failed: 0, firstError: null };

// A 5xx is the server's trouble, not the film's: the intake tries once again, then stops (serverFailed).
const failed = (name: string, status: number) => Object.assign(new Error(`${name} ${status}`), { name: `${name}_${status}`, server: status >= 500 });
const video = (language: string, film: Pick<Film, 'tutorial' | 'sha256'>) => `${apiUrl}/api/tutorials/${language}/${film.tutorial}/${film.sha256}.mp4`;

let error: unknown;
try {
  await takeInFilms({
    manifest: async (language) => {
      const response = await fromRelease(manifestName(language));
      if (response.status === 404) return null;
      if (!response.ok) throw failed('manifest', response.status);
      return response.json();
    },
    stored: async (language, film) => {
      const response = await fetch(video(language, film), { method: 'HEAD' });
      if (response.status === 404) return false;
      if (!response.ok) throw failed('stored', response.status);
      return true;
    },
    download: async (language, film) => {
      const response = await fromRelease(filmName(language, film.tutorial, film.sha256));
      if (!response.ok) throw failed('download', response.status);
      return new Uint8Array(await response.arrayBuffer());
    },
    put: async (language, film, bytes) => {
      const response = await fetch(video(language, film), {
        method: 'PUT', body: bytes, headers: { authorization: `Bearer ${key}`, 'content-type': 'video/mp4' }
      });
      if (!response.ok) throw failed('put', response.status);
    },
    made: async (language, film) => {
      const { data, error: e } = await service.rpc('ops_tutorial_made', {
        p_tutorial: film.tutorial, p_language: language, p_sha256: film.sha256, p_title: film.title, p_description: film.description,
        p_playlist: film.playlist, p_position: film.position, p_seconds: film.seconds, p_bytes: film.bytes, p_choose: chosenOnIntake(film)
      });
      if (e) throw Object.assign(new Error(`ops_tutorial_made: ${e.message}`), { name: `made_${e.code ?? 'error'}` });
      return data === true;
    },
    stopping: () => stopping,
    wait: () => new Promise((resolve) => setTimeout(resolve, 30_000)),
    held: {
      status: async (language) => {
        const response = await fromRelease(`status-${language}.json`);
        if (response.status === 404) return null;
        if (!response.ok) throw failed('held_status', response.status);
        return response.json();
      },
      asset: async (name) => {
        const response = await fromRelease(name);
        if (!response.ok) throw failed('held_download', response.status);
        return new Uint8Array(await response.arrayBuffer());
      },
      storedPicture: async (name) => {
        const response = await fetch(`${apiUrl}/api/tutorial-pictures/${name}`, { method: 'HEAD' });
        if (response.status === 404) return false;
        if (!response.ok) throw failed('held_stored', response.status);
        return true;
      },
      putPicture: async (name, bytes) => {
        const response = await fetch(`${apiUrl}/api/tutorial-pictures/${name}`, {
          method: 'PUT', body: bytes, headers: { authorization: `Bearer ${key}`, 'content-type': 'image/jpeg' }
        });
        if (!response.ok) throw failed('held_put', response.status);
      }
    }
  }, report);
} catch (e) {
  error = e;
}
const errorClass = error !== undefined ? errorClassOf(error) : report.firstError ?? (stopping ? 'sigterm' : report.firstLost ?? null);
await record({
  job: 'tutorial_intake', startedAt: started, ms: Date.now() - started,
  outcome: error !== undefined && report.films === 0 ? 'error' : error !== undefined || stopping || report.failed > 0 ? 'partial' : 'ok',
  n: { languages: report.languages, films: report.films, brought: report.brought, listed: report.listed, failed: report.failed, held: report.held ?? 0, lost: report.lost ?? 0 },
  ...(errorClass ? { errorClass } : {})
});
console.log(`intake: ${report.films} films in ${report.languages} languages, ${report.brought} brought, ${report.listed} newly listed, ${report.failed} failed, ${report.held ?? 0} held files brought, ${report.lost ?? 0} lost connections asked again${report.stopped ? ' (stopped: the server failed twice in a row; the next run brings the rest)' : ''}, ${Math.round((Date.now() - started) / 1000)} s`);
if (error !== undefined) {
  console.error(`failed: ${intakeCode(error)}`);
  process.exit(1);
}
if (stopping) process.exit(75);

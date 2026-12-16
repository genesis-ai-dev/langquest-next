import { describe, expect, it } from 'vitest';
import { countingFetcher, freshTally, priceOf, tallyNumbers } from '../../../server/youtubeUnits';

const API = 'https://www.googleapis.com/youtube/v3';
describe('the units a YouTube job spends', () => {
  it('prices each call as Google\'s table does', () => {
    expect(priceOf('GET', `${API}/channelSections?part=snippet&mine=true`)).toEqual({ units: 1, part: 'home' });
    expect(priceOf('PUT', `${API}/channelSections?part=snippet,contentDetails`)).toEqual({ units: 50, part: 'home' });
    expect(priceOf('POST', `${API}/playlistItems?part=snippet`)).toEqual({ units: 50, part: 'playlists' });
    expect(priceOf('DELETE', `${API}/playlistItems?id=x`)).toEqual({ units: 50, part: 'playlists' });
    expect(priceOf('PUT', `${API}/videos?part=snippet,status`)).toEqual({ units: 50, part: 'videos' });
    expect(priceOf('GET', `${API}/commentThreads?part=id`)).toEqual({ units: 1, part: 'comments' });
    expect(priceOf('POST', 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status')).toEqual({ units: 0, part: 'videos', upload: true });
    expect(priceOf('PUT', 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc')).toBeNull();
    expect(priceOf('POST', 'https://www.googleapis.com/upload/youtube/v3/channelBanners/insert?uploadType=media')).toEqual({ units: 50, part: 'channel' });
    expect(priceOf('POST', 'https://oauth2.googleapis.com/token')).toBeNull();
  });

  it('counts answered calls whole, refused ones as 1, and uploads apart', async () => {
    const tally = freshTally();
    const f = countingFetcher(async (url, init) => new Response(null, { status: url.includes('fail') ? 403 : init?.method === 'DELETE' ? 204 : 200 }), tally);
    await f(`${API}/channelSections?part=snippet,contentDetails`, { method: 'PUT' });
    await f(`${API}/playlistItems?id=fail`, { method: 'DELETE' });
    await f(`${API}/playlists?mine=true`);
    await f('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable', { method: 'POST' });
    expect(tallyNumbers(tally)).toEqual({ units: 52, uploads_started: 1, units_home: 50, units_playlists: 2 });
  });
});

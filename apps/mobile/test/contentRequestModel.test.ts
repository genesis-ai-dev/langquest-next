// A request to the LangQuest team (docs/own-content.md): what fits in one,
// which of its steps is now, and the answers to tap.
import { describe, expect, it } from 'vitest';
import { answersNow, askProblem, FILE_BYTES, REQUEST_FILES, stepsOf, type RequestMessage } from '../src/ownContent/contentRequestModel';

const file = (path: string, bytes = 1) => ({ path, bytes });

describe('what one request takes', () => {
  it('names the files that are too large', () => {
    expect(askProblem([file('a.docx'), file('film.mp4', FILE_BYTES + 1)])).toEqual({ kind: 'tooBig', names: ['film.mp4'] });
  });
  it('is a number of files and a size in all', () => {
    const many = Array.from({ length: REQUEST_FILES }, (_, i) => file(`${i}`));
    expect(askProblem(many)).toBeNull();
    expect(askProblem([...many, file('x')])).toEqual({ kind: 'tooMuch' });
    expect(askProblem(Array.from({ length: 41 }, (_, i) => file(`${i}`, FILE_BYTES)))).toEqual({ kind: 'tooMuch' });
  });
});

describe('the steps', () => {
  const at = { sentAt: 's', makingAt: null, readyAt: null, endedAt: null };
  const states = (r: Parameters<typeof stepsOf>[0]) => stepsOf(r).map((s) => s.state).join(' ');
  it('move on with the request', () => {
    expect(states({ ...at, status: 'sent' })).toBe('done now next next next');
    expect(states({ ...at, status: 'making', makingAt: 'm' })).toBe('done done now next next');
    expect(states({ ...at, status: 'ready', makingAt: 'm', readyAt: 'r' })).toBe('done done done now next');
    expect(states({ ...at, status: 'done', makingAt: 'm', readyAt: 'r', endedAt: 'e' })).toBe('done done done done done');
  });
  it('a closed request stops where it was, with nothing now', () => {
    expect(states({ ...at, status: 'closed', endedAt: 'e' })).toBe('done next next next next');
    expect(states({ ...at, status: 'closed', makingAt: 'm', endedAt: 'e' })).toBe('done done next next next');
  });
});

describe('the answers to tap', () => {
  const said = (fromTeam: boolean, answers: string[] = []): RequestMessage => ({ id: 'm', fromTeam, body: 'x', step: null, dueOn: null, answers, at: 'a' });
  it('are those of LangQuest\'s last question, until it is answered or the request ends', () => {
    const asked = said(true, ['Yes', 'No']);
    expect(answersNow({ messages: [asked], endedAt: null })).toEqual(['Yes', 'No']);
    expect(answersNow({ messages: [asked, said(false)], endedAt: null })).toEqual([]);
    expect(answersNow({ messages: [asked], endedAt: 'e' })).toEqual([]);
    expect(answersNow({ messages: [], endedAt: null })).toEqual([]);
  });
});
